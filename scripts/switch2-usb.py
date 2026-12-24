#!/usr/bin/env python3
"""Original Pro Controller profile on a single, reserved Linux Bluetooth radio."""

import argparse
import asyncio
import importlib.metadata
import json
import math
import os
import signal
import socket
import struct
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

NUXBT_VERSION = "3.3.8"
# W3C face buttons use physical positions: south, east, west, north.
# NUXBT 3.3.8's direct encoder reverses PLUS and MINUS in its input report.
BUTTONS = ("B", "A", "Y", "X", "L", "R", "ZL", "ZR", "PLUS", "MINUS",
           None, None, "DPAD_UP", "DPAD_DOWN", "DPAD_LEFT", "DPAD_RIGHT", "HOME")


def report(status, message=None):
    event = {"status": status}
    if message:
        event["message"] = message
    print(json.dumps(event), flush=True)


def phase(name):
    print("Switch controller: " + name, file=sys.stderr, flush=True)


def input_packet(template, frame):
    buttons, axes = frame["buttons"], frame["axes"]
    if (not isinstance(buttons, list) or len(buttons) != 17 or
            not all(type(value) is bool for value in buttons) or
            not isinstance(axes, list) or len(axes) != 4 or
            not all(type(v) in (int, float) and -1 <= v <= 1 and math.isfinite(v) for v in axes)):
        raise ValueError("Invalid controller input.")
    packet = template.copy()
    for index, name in enumerate(BUTTONS):
        if name:
            packet[name] = buttons[index]
    for side, name in enumerate(("L_STICK", "R_STICK")):
        stick = packet[name] = template[name].copy()
        stick["PRESSED"] = buttons[10 + side]
        stick["X_VALUE"] = round(axes[2 * side] * 100)
        # Browsers report up as negative. NUXBT reports up as positive.
        stick["Y_VALUE"] = round(-axes[2 * side + 1] * 100)
    return packet


def simple_input_report(packet):
    # Layout of the Pro Controller's 0x3F report, also decoded by SDL's Switch HID driver.
    faces = ("B", "A", "Y", "X", "L", "R", "ZL", "ZR")
    buttons = sum(1 << bit for bit, name in enumerate(faces) if packet[name])
    # The NUXBT input packet names for Minus and Plus are reversed (see BUTTONS).
    meta = (packet["PLUS"], packet["MINUS"], packet["L_STICK"]["PRESSED"],
            packet["R_STICK"]["PRESSED"], packet["HOME"], packet["CAPTURE"])
    menu = sum(1 << bit for bit, pressed in enumerate(meta) if pressed)
    dx = packet["DPAD_RIGHT"] - packet["DPAD_LEFT"]
    dy = packet["DPAD_DOWN"] - packet["DPAD_UP"]
    hat = ((7, 0, 1), (6, 8, 2), (5, 4, 3))[dy + 1][dx + 1]
    axes = []
    for name in ("L_STICK", "R_STICK"):
        stick = packet[name]
        for value in (stick["X_VALUE"], -stick["Y_VALUE"]):
            axes.append(round((value + 100) * 65535 / 200))
    return struct.pack("<5B4H", 0xA1, 0x3F, buttons, menu, hat, *axes)


def radio_usb_id(index):
    radio = Path("/sys/class/bluetooth/hci{}".format(index)).resolve(strict=True)
    for parent in radio.parents:
        if (parent / "idVendor").is_file():
            return tuple(int((parent / name).read_text().strip(), 16)
                         for name in ("idVendor", "idProduct", "bcdDevice"))
    raise RuntimeError("Could not read the selected Bluetooth radio's USB device descriptors.")


def controller_service_records(nuxbt_root, usb_id):
    """Publish the controller's HID profile and the radio's USB Device ID."""
    from bumble.core import BT_PNP_INFORMATION_SERVICE, UUID
    from bumble.sdp import DataElement, SDP_PUBLIC_BROWSE_ROOT, ServiceAttribute

    def element(node):
        value = node.get("value", "")
        if node.tag == "sequence":
            return DataElement.sequence([element(child) for child in node])
        if node.tag == "uuid":
            return DataElement.uuid(UUID.from_16_bits(int(value, 0)))
        if node.tag in ("uint8", "uint16", "uint32"):
            return DataElement.unsigned_integer(int(value, 0), int(node.tag[4:]) // 8)
        if node.tag == "boolean":
            return DataElement.boolean(value == "true")
        if node.tag == "text":
            data = bytes.fromhex(value) if node.get("encoding") == "hex" else value.encode()
            return DataElement.text_string(data)
        raise ValueError("Unsupported SDP element in the installed controller profile.")

    record = ET.parse(nuxbt_root / "controller/sdp/switch-controller.xml")
    handle = 0x10001
    attributes = [ServiceAttribute(0, DataElement.unsigned_integer_32(handle))]
    attributes.extend(ServiceAttribute(int(node.attrib["id"], 0), element(node[0]))
                      for node in record.getroot())
    vendor, product, revision = usb_id
    pnp_handle = 0x10002
    pnp_uuid = DataElement.uuid(BT_PNP_INFORMATION_SERVICE)
    version = DataElement.unsigned_integer_16(0x0103)
    pnp = [
        ServiceAttribute(0x0000, DataElement.unsigned_integer_32(pnp_handle)),
        ServiceAttribute(0x0001, DataElement.sequence([pnp_uuid])),
        ServiceAttribute(0x0005, DataElement.sequence([DataElement.uuid(SDP_PUBLIC_BROWSE_ROOT)])),
        ServiceAttribute(0x0009, DataElement.sequence([DataElement.sequence([pnp_uuid, version])])),
        ServiceAttribute(0x0200, version),
        ServiceAttribute(0x0201, DataElement.unsigned_integer_16(vendor)),
        ServiceAttribute(0x0202, DataElement.unsigned_integer_16(product)),
        ServiceAttribute(0x0203, DataElement.unsigned_integer_16(revision)),
        ServiceAttribute(0x0204, DataElement.boolean(True)),
        ServiceAttribute(0x0205, DataElement.unsigned_integer_16(2)),  # USB Implementers Forum
    ]
    return {handle: attributes, pnp_handle: pnp}


async def enable_pairing_discovery(device):
    from bumble import hci

    # Our HID profile uses the limited-discoverable device class. Listen for
    # general (0x9E8B33) and limited (0x9E8B00) inquiry on radios that can do both.
    if (device.host.supports_command(hci.HCI_READ_NUMBER_OF_SUPPORTED_IAC_COMMAND) and
            device.host.supports_command(hci.HCI_WRITE_CURRENT_IAC_LAP_COMMAND)):
        try:
            response = await device.send_sync_command(hci.HCI_Read_Number_Of_Supported_IAC_Command())
            count = response.num_support_iac
        except hci.HCI_Error:
            count = 1
        if count >= 2:
            codes = b"\x02\x33\x8b\x9e\x00\x8b\x9e"
            command = hci.HCI_Command(codes, op_code=hci.HCI_WRITE_CURRENT_IAC_LAP_COMMAND)
            result = await device.send_sync_command_raw(command)
            if result.parameters[3] == 0:
                phase("general and limited discovery enabled")
    await device.set_connectable(True)
    await device.set_discoverable(True)


class Console:
    def __init__(self, device, address, usb_id):
        import nuxbt
        from bumble import hid
        from nuxbt.controller.input import DIRECT_INPUT_IDLE_PACKET, InputParser

        self.device = device
        console = self
        class ControllerHID(hid.Device):
            def on_l2cap_channel_open(self, channel):
                super().on_l2cap_channel_open(channel)
                phase("HID control channel open" if channel.psm == hid.HID_CONTROL_PSM else
                      "HID interrupt channel open")
                if (self.l2cap_ctrl_channel and self.l2cap_intr_channel and
                        self.l2cap_ctrl_channel.connection is self.l2cap_intr_channel.connection):
                    console.attempts[channel.connection]["opened"] = asyncio.get_running_loop().time()
                    if not console.connected:
                        report("registering")
                    console.protocol = nuxbt.ControllerProtocol(nuxbt.PRO_CONTROLLER, address)
                    console.parser = InputParser(console.protocol)
                    console.saw_command = False
                    console.last_simple = None
                    console.write()
                    phase("initial Pro Controller input report sent")

            def on_ctrl_pdu(self, data):
                console.observe("control", data)
                if data:
                    super().on_ctrl_pdu(data)

            def on_intr_pdu(self, data):
                console.observe("interrupt", data)
                if data:
                    super().on_intr_pdu(data)

        self.hid = ControllerHID(device)
        self.protocol = nuxbt.ControllerProtocol(nuxbt.PRO_CONTROLLER, address)
        self.parser = InputParser(self.protocol)
        self.template = DIRECT_INPUT_IDLE_PACKET
        self.packet = self.template
        self.connected = False
        self.saw_command = False
        self.attempts = {}
        self.retry_peer = None
        self.registration_failed = False
        self.last_simple = None
        self.hid.on(self.hid.EVENT_INTERRUPT_DATA, self.receive)
        self.hid.on(self.hid.EVENT_CONTROL_DATA, self.receive)
        self.had_connection = False
        device.on(device.EVENT_CONNECTION, self.link_opened)
        device.sdp_service_records = controller_service_records(Path(nuxbt.__file__).parent, usb_id)

    def link_opened(self, connection):
        from bumble.hci import HCI_Constant
        self.had_connection = True
        self.attempts[connection] = {"opened": None, "seen": set()}
        phase("Bluetooth ACL connected")
        connection.once(connection.EVENT_CONNECTION_ENCRYPTION_CHANGE,
                        lambda: phase("Bluetooth link encrypted") if connection.encryption else None)
        connection.once(connection.EVENT_PAIRING_FAILURE,
                        lambda reason: phase("Bluetooth pairing failed: " + str(reason)))
        def disconnected(reason):
            phase("Bluetooth disconnected: " + HCI_Constant.error_name(reason))
            self.link_closed(connection, reason)
        connection.once(connection.EVENT_DISCONNECTION, disconnected)

    def link_closed(self, connection, reason):
        from bumble.hci import HCI_REMOTE_USER_TERMINATED_CONNECTION_ERROR
        attempt = self.attempts.pop(connection)
        if self.connected or attempt["opened"] is None:
            return
        peer = connection.peer_address
        if (reason == HCI_REMOTE_USER_TERMINATED_CONNECTION_ERROR and not attempt["seen"] and
                asyncio.get_running_loop().time() - attempt["opened"] <= 15):
            if self.retry_peer == peer:
                self.registration_failed = True
            else:
                self.retry_peer = peer
                report("retrying")
        else:
            if self.retry_peer == peer:
                self.retry_peer = None
            report("pairing")

    def observe(self, channel, data):
        link = self.hid.l2cap_ctrl_channel if channel == "control" else self.hid.l2cap_intr_channel
        attempt = self.attempts.get(link.connection) if link else None
        if not attempt or channel in attempt["seen"] or not data:
            return
        attempt["seen"].add(channel)
        transaction = data[0] >> 4
        report_id = data[1] if transaction in (4, 5, 10) and len(data) > 1 else None
        phase("first HID {} transaction={:#x} report={} length={}".format(
            channel, transaction, hex(report_id) if report_id is not None else "-", len(data)))

    def write(self, command=None):
        if not self.hid.l2cap_intr_channel or not self.hid.l2cap_ctrl_channel:
            return
        if command is None and self.protocol.mode in (None, "simpleHID"):
            # Simple mode sends the initial controller state and subsequent changes.
            # In particular, L+R must reach Change Grip/Order before any host subcommands.
            payload = simple_input_report(self.packet)
            if payload != self.last_simple:
                self.hid.send_pdu_on_intr(payload)
                self.last_simple = payload
            return
        previous_mode = self.protocol.mode
        self.protocol.process_commands(command)
        if self.protocol.device_info_queried or self.protocol.mode == "standard":
            self.parser.parse_controller_input(self.packet)
        self.hid.send_pdu_on_intr(self.protocol.get_report())
        if self.protocol.mode != previous_mode:
            self.last_simple = None

    def receive(self, data):
        # The HID transaction header and report ID precede a Pro output subcommand.
        # Pure rumble reports have no command and need no reply.
        if len(data) >= 12 and data[:2] == b"\xa2\x01":
            if not self.saw_command:
                phase("first Pro Controller command received")
                self.saw_command = True
            self.write(data.ljust(50, b"\0"))

    async def run(self, reader):
        loop = asyncio.get_running_loop()
        start = last_frame = loop.time()
        line = asyncio.create_task(reader.readline())
        report("pairing")
        try:
            while True:
                now = loop.time()
                if self.registration_failed:
                    raise RuntimeError("The Switch 2 closed the connection twice before registering this controller. "
                                       "Reopen Change Grip/Order and press L + R in Stream to try again.")
                if self.connected:
                    if self.hid.l2cap_intr_channel is None or self.hid.connection is None:
                        raise RuntimeError("The Switch controller disconnected.")
                elif self.protocol.player_number and self.protocol.device_info_queried:
                    self.connected = True
                    phase("Switch assigned a player")
                    await self.device.set_discoverable(False)
                    await self.device.set_connectable(False)
                    report("connected")
                elif now - start > 240:
                    if self.had_connection:
                        raise RuntimeError("Bluetooth connected, but the console did not finish registering the controller.")
                    raise RuntimeError("No Bluetooth connection. Open Change Grip/Order on the Switch 2 and try again.")
                if now - last_frame > 5:
                    raise RuntimeError("Controller input connection timed out.")
                if now - last_frame > 1:
                    self.packet = self.template
                self.write()
                done, _ = await asyncio.wait([line], timeout=1 / (60 if self.connected else 15))
                if line in done:
                    data = line.result()
                    if not data:
                        return
                    packet = input_packet(self.template, json.loads(data))
                    last_frame = loop.time()
                    if self.connected:
                        self.packet = packet
                    else:
                        # Change Grip/Order can ask for shoulders before assigning a player.
                        self.packet = dict(self.template, L=packet["L"], R=packet["R"])
                    line = asyncio.create_task(reader.readline())
        finally:
            line.cancel()
            await asyncio.gather(line, return_exceptions=True)
            if self.hid.l2cap_intr_channel:
                self.packet = self.template
                self.write()
                await asyncio.sleep(0.05)


async def run(index, expected):
    from bumble.device import Device, DeviceConfiguration
    from bumble.transport import open_transport
    from bumble import core, data_types

    if importlib.metadata.version("bumble") != "0.0.236" or importlib.metadata.version("nuxbt") != NUXBT_VERSION:
        raise RuntimeError("Install Bumble 0.0.236 and NUXBT " + NUXBT_VERSION + " in the Switch controller runtime.")
    # The wrapper resolves the reserved physical USB port immediately before
    # launch. Older kernels do not export /sys/class/bluetooth/hciN/address.
    # Verify the public address through HCI before making the controller visible.
    config = DeviceConfiguration(name="Pro Controller", class_of_device=0x2508, classic_enabled=True,
                                 le_enabled=False, discoverable=False, connectable=False, keystore="JsonKeyStore")
    # Some standalone CPython builds omit the Linux Bluetooth header constants.
    # Bumble binds its own sockaddr_hci via libc. Python only needs these stable
    # Linux socket ABI values to open the descriptor.
    if not hasattr(socket, "AF_BLUETOOTH"):
        socket.AF_BLUETOOTH = 31
    if not hasattr(socket, "BTPROTO_HCI"):
        socket.BTPROTO_HCI = 1
    usb_id = radio_usb_id(index)
    async with await open_transport("hci-socket:" + str(index)) as transport:
        device = Device.from_config_with_hci(config, transport.source, transport.sink)
        device.inquiry_response = bytes(core.AdvertisingData([
            data_types.CompleteLocalName(config.name),
            data_types.CompleteListOf16BitServiceUUIDs([core.BT_HUMAN_INTERFACE_DEVICE_SERVICE]),
        ]))
        # Linux already loaded the radio's firmware. Bumble only needs its HCI transport.
        device.host.hci_metadata["driver"] = "none"
        try:
            await asyncio.wait_for(device.power_on(), 10)
            actual = device.public_address.to_string(False).upper()
            if actual != expected:
                raise RuntimeError("The radio's hardware address does not match the reserved adapter.")
            console = Console(device, actual, usb_id)
            await enable_pairing_discovery(device)
            phase("radio ready for Bluetooth Classic HID pairing")
            reader = asyncio.StreamReader(limit=2048)
            pipe, _ = await asyncio.get_running_loop().connect_read_pipe(
                lambda: asyncio.StreamReaderProtocol(reader), sys.stdin.buffer)
            try:
                await console.run(reader)
            finally:
                pipe.close()
        finally:
            await asyncio.wait_for(device.power_off(), 2)


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--hci", required=True, type=int)
    parser.add_argument("--address", required=True)
    args = parser.parse_args()
    task = asyncio.current_task()
    loop = asyncio.get_running_loop()
    loop.add_signal_handler(signal.SIGTERM, task.cancel)
    loop.add_signal_handler(signal.SIGHUP, task.cancel)
    os.umask(0o077)
    await run(args.hci, args.address.upper())


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except (KeyboardInterrupt, asyncio.CancelledError):
        pass
    except Exception as error:
        report("error", str(error) or type(error).__name__)
        sys.exit(1)
