#!/usr/bin/python3
"""Serve an encrypted Bluetooth HID controller from the isolated guest's USB adapter."""
import argparse
from collections import deque
from contextlib import contextmanager, ExitStack
import ctypes
import errno
import os
from pathlib import Path
import re
import select
import selectors
import socket
import subprocess
import sys
import tempfile
import termios
import time
import tty

import dbus
import dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

ADAPTER = "org.bluez.Adapter1"
DEVICE = "org.bluez.Device1"
AGENT = "org.bluez.Agent1"
ADDRESS = r"(?:[0-9A-F]{2}:){5}[0-9A-F]{2}"
HID_UUID = "00001124-0000-1000-8000-00805f9b34fb"
PSMS = {"control": 17, "interrupt": 19}
PAIRING_SECONDS = 225
SOL_BLUETOOTH, BT_SECURITY, BT_SECURITY_MEDIUM = 274, 4, 2


class Rejected(dbus.DBusException):
    _dbus_error_name = "org.bluez.Error.Rejected"


class PairingAgent(dbus.service.Object):
    """A gamepad has no display or keypad. Accept one peer for the HID service."""
    path = "/com/guystation/pairing"

    def __init__(self, bus, adapter):
        self.adapter = adapter
        self.peer = None
        super().__init__(bus, self.path)

    def select(self, device):
        path = str(device)
        if not re.fullmatch(re.escape(self.adapter) + "/dev_[0-9A-F]{2}(?:_[0-9A-F]{2}){5}", path):
            raise Rejected()
        if self.peer is not None and self.peer != path:
            raise Rejected()
        self.peer = path

    @dbus.service.method(AGENT, in_signature="o", out_signature="")
    def RequestAuthorization(self, device):
        self.select(device)

    @dbus.service.method(AGENT, in_signature="os", out_signature="")
    def AuthorizeService(self, device, uuid):
        if str(uuid).lower() != HID_UUID:
            raise Rejected()
        self.select(device)

    @dbus.service.method(AGENT, in_signature="o", out_signature="s")
    def RequestPinCode(self, device):
        raise Rejected()

    @dbus.service.method(AGENT, in_signature="o", out_signature="u")
    def RequestPasskey(self, device):
        raise Rejected()

    @dbus.service.method(AGENT, in_signature="ou", out_signature="")
    def RequestConfirmation(self, device, passkey):
        raise Rejected()

    @dbus.service.method(AGENT, in_signature="", out_signature="")
    def Release(self):
        pass

    @dbus.service.method(AGENT, in_signature="", out_signature="")
    def Cancel(self):
        pass


def guest_radio(bus, address, usb_id):
    if not re.fullmatch(r"(?:[0-9A-F]{2}:){5}[0-9A-F]{2}", address) or address in (
            "00:00:00:00:00:00", "FF:FF:FF:FF:FF:FF"):
        raise ValueError("Invalid dedicated Bluetooth address.")
    if not re.fullmatch(r"[0-9a-f]{4}:[0-9a-f]{4}:[0-9a-f]{4}", usb_id):
        raise ValueError("Invalid dedicated USB identifier.")
    deadline = time.monotonic() + 20
    while time.monotonic() < deadline:
        radios = [p for p in Path("/sys/class/bluetooth").glob("hci*") if re.fullmatch(r"hci\d+", p.name)]
        if len(radios) > 1:
            raise RuntimeError("The Switch controller guest must have exactly one Bluetooth adapter.")
        if radios:
            radio = radios[0]
            usb = next((p for p in radio.resolve().parents if (p / "idVendor").exists()), None)
            if usb is None or ":".join((usb / f).read_text().strip().lower()
                                       for f in ("idVendor", "idProduct", "bcdDevice")) != usb_id:
                raise RuntimeError("The guest received a different USB adapter.")
            path = "/org/bluez/" + radio.name
            try:
                props = dbus.Interface(bus.get_object("org.bluez", path), "org.freedesktop.DBus.Properties")
                actual = str(props.Get(ADAPTER, "Address", timeout=2)).upper()
            except dbus.DBusException:
                actual = ""
            if actual and actual != "00:00:00:00:00:00":
                if actual != address:
                    raise RuntimeError("The guest Bluetooth address differs from the reserved adapter.")
                return path, props, usb
        time.sleep(.1)
    raise RuntimeError("The dedicated Bluetooth adapter did not appear in the guest.")


@contextmanager
def hold_usb_awake(usb):
    # Changed via the verified device's original file descriptor, including on restoration.
    with (usb / "power/control").open("r+") as control:
        previous = control.read().strip()
        if previous not in ("auto", "on"):
            raise RuntimeError("Cannot determine the guest USB power setting.")
        try:
            if previous == "auto":
                control.seek(0)
                control.write("on\n")
                control.flush()
            yield
        finally:
            if previous == "auto":
                control.seek(0)
                control.write("auto\n")
                control.flush()


@contextmanager
def publish_hid(address):
    record = Path(__file__).with_name("hid_service.bin").read_bytes()
    lib = ctypes.CDLL("libbluetooth.so.3", use_errno=True)
    lib.sdp_connect.argtypes = (ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint32)
    lib.sdp_connect.restype = ctypes.c_void_p
    lib.sdp_close.argtypes = (ctypes.c_void_p,)
    lib.sdp_device_record_register_binary.argtypes = (
        ctypes.c_void_p, ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint32,
        ctypes.c_uint8, ctypes.POINTER(ctypes.c_uint32))
    # BDADDR_ANY and BDADDR_LOCAL open the guest daemon's local SDP socket.
    session = lib.sdp_connect(bytes(6), bytes.fromhex("000000ffffff"), 0)
    if not session:
        raise RuntimeError("The guest Bluetooth service directory is unavailable.")
    try:
        handle = ctypes.c_uint32()
        radio = bytes.fromhex(address.replace(":", ""))[::-1]
        if lib.sdp_device_record_register_binary(session, radio, record, len(record), 0, ctypes.byref(handle)) < 0:
            raise RuntimeError("The guest could not register its Bluetooth HID service.")
        yield
    finally:
        lib.sdp_close(session)


def advertises_hid(data):
    pos = 0
    widths = {2: 2, 3: 2, 4: 4, 5: 4, 6: 16, 7: 16}
    hid = {2: bytes.fromhex("2411"), 4: bytes.fromhex("24110000"),
           16: bytes.fromhex(HID_UUID.replace("-", ""))[::-1]}
    while pos < len(data) and data[pos]:
        end = pos + 1 + data[pos]
        if end > len(data):
            return False
        width = widths.get(data[pos + 1])
        if width and any(data[i:i + width] == hid[width] for i in range(pos + 2, end - width + 1, width)):
            return True
        pos = end
    return False


def has_public_hid(index):
    lib = ctypes.CDLL("libbluetooth.so.3", use_errno=True)
    fd = lib.hci_open_dev(index)
    if fd < 0:
        raise RuntimeError("Could not inspect the guest radio's public advertisement.")
    try:
        data = (ctypes.c_uint8 * 240)()
        fec = ctypes.c_uint8()
        if lib.hci_read_ext_inquiry_response(fd, ctypes.byref(fec), data, 1000) < 0:
            raise RuntimeError("Could not read the guest radio's public advertisement.")
        return advertises_hid(bytes(data))
    finally:
        os.close(fd)


def discovery(props, index):
    def manage(*args):
        subprocess.run(["/usr/bin/btmgmt", "--index", str(index), *args], stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL, timeout=5, check=True)

    props.Set(ADAPTER, "Discoverable", dbus.Boolean(True))
    manage("discov", "limited", str(PAIRING_SECONDS))
    # SDP registration via the daemon's socket does not always update the public UUID list.
    if not has_public_hid(index):
        manage("add-uuid", HID_UUID, "0")
        if not has_public_hid(index):
            raise RuntimeError("The guest radio failed to advertise its registered HID service.")


def emit(serial, message):
    remaining = memoryview((message + "\n").encode("ascii", errors="replace"))
    while remaining:
        remaining = remaining[os.write(serial, remaining):]


def host_frames(buffer, chunk):
    buffer.extend(chunk)
    while True:
        end = buffer.find(b"\n")
        if end < 0:
            if len(buffer) > 2100:
                raise ValueError("Incomplete Switch controller serial command.")
            return
        if end > 2100:
            raise ValueError("Oversized Switch controller serial command.")
        fields = bytes(buffer[:end]).split()
        del buffer[:end + 1]
        if fields in ([b"STOP"], [b"ASSIGNED"]):
            yield fields[0].decode(), None, None
            continue
        if (len(fields) != 3 or fields[0] != b"OUT" or fields[1] not in (b"control", b"interrupt")
                or not re.fullmatch(b"(?:[0-9a-fA-F]{2}){1,1024}", fields[2])):
            raise ValueError("Invalid Switch controller serial command.")
        yield "OUT", fields[1].decode(), bytes.fromhex(fields[2].decode())


class ConsoleRegistration:
    """Keep the assigned public addresses. BlueZ alone manages Bluetooth bonds."""
    def __init__(self, bus, adapter, address, directory=Path("/var/lib/bluetooth")):
        self.bus = bus
        self.adapter = adapter
        self.address = address
        self.file = directory / ".guystation-console"
        self.peer = None
        try:
            fields = self.file.read_text().split()
        except FileNotFoundError:
            return
        if len(fields) != 2 or fields[0] != address or not re.fullmatch(ADDRESS, fields[1]) or fields[1] == address:
            raise RuntimeError("The saved Switch console registration does not match this Bluetooth adapter.")
        self.peer = fields[1]

    def device_path(self, peer):
        return self.adapter + "/dev_" + peer.replace(":", "_")

    def device(self, peer):
        try:
            props = dbus.Interface(self.bus.get_object("org.bluez", self.device_path(peer)),
                                   "org.freedesktop.DBus.Properties")
            values = props.GetAll(DEVICE)
        except dbus.DBusException as error:
            if error.get_dbus_name() not in ("org.freedesktop.DBus.Error.UnknownObject",
                                              "org.freedesktop.DBus.Error.UnknownMethod",
                                              "org.bluez.Error.DoesNotExist"):
                raise
            return None, False
        if (str(values.get("Adapter")) == self.adapter and str(values.get("Address")) == peer and
                values.get("Paired") and values.get("Bonded", True)):
            return props, bool(values.get("Trusted"))
        return None, False

    def assigned(self, device):
        if not device:
            return False
        peer = device.rsplit("/dev_", 1)[-1].replace("_", ":")
        if (not re.fullmatch(ADDRESS, peer) or device != self.device_path(peer) or peer == self.address or
                self.peer not in (None, peer)):
            raise RuntimeError("The assigned controller link does not match the selected console.")
        props, trusted = self.device(peer)
        if props is None:
            return False
        if not trusted:
            props.Set(DEVICE, "Trusted", dbus.Boolean(True))
        if self.peer is None:
            with tempfile.NamedTemporaryFile(mode="w", dir=str(self.file.parent), delete=False) as tmp:
                tmp.write(self.address + " " + peer + "\n")
            try:
                os.replace(tmp.name, str(self.file))
            finally:
                if os.path.exists(tmp.name):
                    os.unlink(tmp.name)
            self.peer = peer
        return True


def reconnect_channels(serial, address, peer, note):
    """Open the control channel first, then interrupt, with one cancellable time budget."""
    deadline = time.monotonic() + 12
    channels = {}
    buffer = bytearray()
    try:
        for label, psm in PSMS.items():
            channel = socket.socket(socket.AF_BLUETOOTH, socket.SOCK_SEQPACKET, socket.BTPROTO_L2CAP)
            channels[label] = channel
            channel.setsockopt(SOL_BLUETOOTH, BT_SECURITY, bytes((BT_SECURITY_MEDIUM, 0)))
            channel.setblocking(False)
            channel.bind((address, 0))
            result = channel.connect_ex((peer, psm))
            while result in (errno.EINPROGRESS, errno.EWOULDBLOCK, errno.EALREADY):
                if time.monotonic() >= deadline:
                    note(label + " channel timed out")
                    return {}
                context = GLib.MainContext.default()
                while context.pending():
                    context.iteration(False)
                readable, writable, _ = select.select([serial], [channel], [], .05)
                if readable:
                    chunk = os.read(serial, 8192)
                    if not chunk or any(cmd == "STOP" for cmd, _, _ in host_frames(buffer, chunk)):
                        return None
                if writable:
                    result = channel.getsockopt(socket.SOL_SOCKET, socket.SO_ERROR)
            if result:
                note(label + " channel failed: " + errno.errorcode.get(result, str(result)))
                return {}
            if channel.getsockopt(SOL_BLUETOOTH, BT_SECURITY, 2)[0] < BT_SECURITY_MEDIUM:
                note(label + " channel did not negotiate the required security")
                return {}
            channel.settimeout(.5)
            note(label + " channel connected")
        connected, channels = channels, {}
        return connected
    except OSError as error:
        note(label + " channel failed: " + errno.errorcode.get(error.errno, str(error.errno)))
        return {}
    finally:
        for channel in channels.values():
            channel.close()


def serve(serial, props, agent, selector, listeners, registration=None, outgoing=None, pair=None):
    context = GLib.MainContext.default()
    channels = {}
    partial_since = None
    assigned = False
    attempts = 0
    buffer = bytearray()
    early_input = deque()
    deadline = time.monotonic() + PAIRING_SECONDS
    linking_until = None
    remember_at = None
    remember_until = None

    def close_channels():
        for channel in channels.values():
            selector.unregister(channel)
            channel.close()
        channels.clear()
        early_input.clear()

    try:
        if outgoing:
            channels.update(outgoing)
            for label, channel in channels.items():
                selector.register(channel, selectors.EVENT_READ, label)
            emit(serial, "LINK")
            linking_until = time.monotonic() + 12
        while assigned or time.monotonic() < deadline:
            while context.pending():
                context.iteration(False)
            if remember_at is not None and time.monotonic() >= remember_at:
                if time.monotonic() >= remember_until or registration.assigned(agent.peer):
                    remember_at = None
                else:
                    remember_at = time.monotonic() + 1
            lost = False
            for event, _ in selector.select(.02):
                fd = event.fileobj
                label = event.data
                if fd == serial:
                    chunk = os.read(serial, 8192)
                    if not chunk:
                        return
                    for command, name, payload in host_frames(buffer, chunk):
                        if command == "STOP":
                            return
                        if command == "ASSIGNED" and len(channels) == 2 and not assigned:
                            assigned = True
                            linking_until = None
                            if registration and not registration.assigned(agent.peer):
                                remember_at = time.monotonic() + 1
                                remember_until = remember_at + 15
                            props.Set(ADAPTER, "Discoverable", dbus.Boolean(False))
                            props.Set(ADAPTER, "Pairable", dbus.Boolean(False))
                        if command == "OUT" and len(channels) == 2:
                            try:
                                if channels[name].send(payload) != len(payload):
                                    raise OSError("Incomplete HID report.")
                            except OSError:
                                lost = True
                                break
                elif fd is listeners[label]:
                    channel, origin = fd.accept()
                    try:
                        if label in channels or channel.getsockopt(SOL_BLUETOOTH, BT_SECURITY, 2)[0] < BT_SECURITY_MEDIUM:
                            continue
                        agent.select(agent.adapter + "/dev_" + origin[0].replace(":", "_").upper())
                        channel.settimeout(.5)
                        selector.register(channel, selectors.EVENT_READ, label)
                        channels[label] = channel
                        channel = None
                        if len(channels) == 1:
                            partial_since = time.monotonic()
                        else:
                            emit(serial, "LINK")
                            while early_input:
                                emit(serial, early_input.popleft())
                    except Rejected:
                        pass
                    finally:
                        if channel is not None:
                            channel.close()
                else:
                    try:
                        data = fd.recv(2048)
                    except OSError:
                        data = b""
                    if not data:
                        lost = True
                        break
                    report = "IN " + label + " " + data.hex()
                    if len(channels) == 2:
                        emit(serial, report)
                    elif len(early_input) < 32:
                        early_input.append(report)
                    else:
                        lost = True
                        break
            if len(channels) == 1 and time.monotonic() - partial_since > 6:
                lost = True
            if linking_until is not None and time.monotonic() >= linking_until:
                lost = True
            if lost:
                close_channels()
                emit(serial, "CLOSED")
                if assigned:
                    return
                if linking_until is not None:
                    linking_until = None
                    pair()
                attempts += 1
                if attempts >= 4:
                    raise RuntimeError("The console repeatedly disconnected before assigning a player.")
        raise RuntimeError("No player assigned. Open Change Grip/Order on the Switch 2 and try again.")
    finally:
        close_channels()


def run(serial, address, usb_id):
    DBusGMainLoop(set_as_default=True)
    bus = dbus.SystemBus()
    path, props, usb = guest_radio(bus, address, usb_id)
    agent = PairingAgent(bus, path)
    registration = ConsoleRegistration(bus, path, address)
    if registration.peer:
        agent.select(registration.device_path(registration.peer))
    manager = dbus.Interface(bus.get_object("org.bluez", "/org/bluez"), "org.bluez.AgentManager1")
    with ExitStack() as stack:
        stack.enter_context(hold_usb_awake(usb))
        manager.RegisterAgent(agent.path, "NoInputNoOutput")
        stack.callback(manager.UnregisterAgent, agent.path)
        manager.RequestDefaultAgent(agent.path)
        props.Set(ADAPTER, "Powered", dbus.Boolean(True))
        # BlueZ can accept reconnects from a bonded peer with pairing disabled.
        props.Set(ADAPTER, "Pairable", dbus.Boolean(False))
        props.Set(ADAPTER, "Alias", dbus.String("Pro Controller"))
        props.Set(ADAPTER, "DiscoverableTimeout", dbus.UInt32(PAIRING_SECONDS))
        props.Set(ADAPTER, "PairableTimeout", dbus.UInt32(PAIRING_SECONDS))
        stack.callback(props.Set, ADAPTER, "Pairable", dbus.Boolean(False))
        stack.enter_context(publish_hid(address))
        selector = stack.enter_context(selectors.DefaultSelector())
        selector.register(serial, selectors.EVENT_READ, None)
        listeners = {}
        for label, psm in PSMS.items():
            listener = stack.enter_context(socket.socket(socket.AF_BLUETOOTH, socket.SOCK_SEQPACKET, socket.BTPROTO_L2CAP))
            listener.setsockopt(SOL_BLUETOOTH, BT_SECURITY, bytes((BT_SECURITY_MEDIUM, 0)))
            listener.bind((address, psm))
            listener.listen(1)
            selector.register(listener, selectors.EVENT_READ, label)
            listeners[label] = listener
        stack.callback(props.Set, ADAPTER, "Discoverable", dbus.Boolean(False))
        def pair():
            props.Set(ADAPTER, "Pairable", dbus.Boolean(True))
            discovery(props, int(path.rsplit("/hci", 1)[1]))
            emit(serial, "READY")

        outgoing = {}
        def note(message):
            emit(serial, "INFO " + message)

        if registration.peer:
            # The assignment records the user's selected console. BlueZ may
            # publish its cached Device1 later, after the link comes up.
            props.Set(ADAPTER, "Discoverable", dbus.Boolean(False))
            emit(serial, "RECONNECTING")
            try:
                device, trusted = registration.device(registration.peer)
                state = "paired and trusted" if trusted else ("paired" if device is not None else "not yet available")
                note("saved console found; BlueZ paired device " + state)
            except dbus.DBusException:
                note("saved console found; BlueZ paired device lookup unavailable")
            outgoing = reconnect_channels(serial, address, registration.peer, note)
            if outgoing is None:
                return
        else:
            note("no console assignment in this guest store")
        if not outgoing:
            pair()
        serve(serial, props, agent, selector, listeners, registration, outgoing, pair)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--address", required=True)
    parser.add_argument("--usb-id", required=True)
    args = parser.parse_args()
    if Path("/sys/class/dmi/id/sys_vendor").read_text().strip().lower() not in ("qemu", "bochs"):
        raise RuntimeError("The Switch controller helper must run inside its QEMU guest.")
    serial = os.open("/dev/ttyS1", os.O_RDWR | os.O_NOCTTY)
    try:
        tty.setraw(serial, termios.TCSANOW)
        attrs = termios.tcgetattr(serial)
        attrs[4:6] = [termios.B115200, termios.B115200]
        termios.tcsetattr(serial, termios.TCSANOW, attrs)
        try:
            run(serial, args.address.upper(), args.usb_id.lower())
        except Exception as error:
            message = " ".join(str(error).splitlines()) or type(error).__name__
            emit(serial, "ERROR " + message[:300])
            return 1
    finally:
        os.close(serial)
    return 0


if __name__ == "__main__":
    sys.exit(main())
