"""Exercise guest serial framing and encrypted HID channel lifecycle without Bluetooth hardware."""
from pathlib import Path
from queue import Queue
from contextlib import ExitStack
import errno
import runpy
import selectors
import socket
import tempfile
import threading
import unittest
from unittest.mock import MagicMock, Mock, patch

guest = runpy.run_path(str(Path(__file__).resolve().parents[1] / "scripts/switch2-guest.py"))


class TestChannel:
    def __init__(self, sock, security):
        self.sock = sock
        self.security = security

    def getsockopt(self, level, option, length):
        assert (level, option, length) == (274, 4, 2)
        return bytes([self.security, 0])

    def __getattr__(self, attr):
        return getattr(self.sock, attr)


class TestListener:
    def __init__(self):
        self.pending = Queue()
        self.trigger, self.receiver = socket.socketpair()

    def offer(self, peer, security=2):
        client, server = socket.socketpair(socket.AF_UNIX, socket.SOCK_SEQPACKET)
        client.settimeout(2)
        self.pending.put((TestChannel(server, security), (peer, 0)))
        self.trigger.send(b"x")
        return client

    def accept(self):
        self.receiver.recv(1)
        return self.pending.get_nowait()

    def fileno(self):
        return self.receiver.fileno()

    def close(self):
        self.trigger.close()
        self.receiver.close()


class TestAgent:
    adapter = "/org/bluez/hci0"
    peer = None
    select = guest["PairingAgent"].select


class TestProps:
    def __init__(self):
        self.changes = []

    def Set(self, interface, name, value):
        self.changes.append((name, bool(value)))


class GuestTests(unittest.TestCase):
    def test_registration_requires_assignment_and_paired_peer_on_this_adapter(self):
        address = "11:22:33:44:55:66"
        peer = "AA:BB:CC:DD:EE:11"
        device = "/org/bluez/hci0/dev_" + peer.replace(":", "_")
        properties = {"Paired": False, "Trusted": False, "Address": peer, "Adapter": "/org/bluez/hci0"}
        props = Mock()
        props.GetAll.return_value = properties
        bus = Mock()
        with tempfile.TemporaryDirectory() as directory, patch.object(guest["dbus"], "Interface", return_value=props):
            def load(local=address):
                return guest["ConsoleRegistration"](bus, "/org/bluez/hci0", local, Path(directory))
            registration = load()
            self.assertIsNone(registration.peer)
            self.assertFalse(registration.assigned(device))
            self.assertFalse(registration.file.exists())
            properties["Paired"] = True
            # A paired device, by itself, has never been assigned a player.
            self.assertIsNone(load().peer)
            self.assertTrue(registration.assigned(device))
            props.Set.assert_called_once_with(guest["DEVICE"], "Trusted", True)
            properties["Trusted"] = True
            self.assertEqual(load().peer, peer)
            with self.assertRaisesRegex(RuntimeError, "selected console"):
                load().assigned(device[:-1] + "2")
            with self.assertRaisesRegex(RuntimeError, "adapter"):
                load("11:22:33:44:55:67")
            for override in ({"Bonded": False}, {"Trusted": False}, {"Address": address}, {"Adapter": "/org/bluez/hci9"}):
                props.GetAll.return_value = dict(properties, **override)
                self.assertFalse(load().device(peer)[1])
                self.assertEqual(load().peer, peer)

    def test_boot_opens_encrypted_reconnect_even_before_bluez_loads_its_device(self):
        address, peer = "11:22:33:44:55:66", "AA:BB:CC:DD:EE:11"
        registration = Mock(peer=peer)
        registration.device.return_value = None, False
        agent = Mock()
        reconnect = Mock(return_value={})
        events = []
        replacements = dict(DBusGMainLoop=Mock(), guest_radio=Mock(return_value=("/org/bluez/hci0", Mock(), Mock())),
                            PairingAgent=Mock(return_value=agent), ConsoleRegistration=Mock(return_value=registration),
                            hold_usb_awake=MagicMock(), publish_hid=MagicMock(), reconnect_channels=reconnect,
                            serve=Mock(), emit=lambda serial, event: events.append(event), discovery=Mock())
        with ExitStack() as contexts:
            contexts.enter_context(patch.dict(guest["run"].__globals__, replacements))
            contexts.enter_context(patch.object(guest["dbus"], "SystemBus"))
            contexts.enter_context(patch.object(guest["dbus"], "Interface"))
            contexts.enter_context(patch.object(guest["socket"], "socket"))
            contexts.enter_context(patch.object(guest["selectors"], "DefaultSelector"))
            guest["run"](99, address, "0000:0000:0000")
        agent.select.assert_called_once_with(registration.device_path(peer))
        self.assertEqual(reconnect.call_args[0][:3], (99, address, peer))
        self.assertEqual(events[0], "RECONNECTING")
        self.assertEqual(events[-1], "READY")

    def test_outgoing_uses_secure_registered_peer_and_closes_partial_links(self):
        local, peer = "11:22:33:44:55:66", "AA:BB:CC:DD:EE:11"
        for security in (1, 2):
            control, interrupt = Mock(), Mock()
            for ch in (control, interrupt):
                ch.connect_ex.return_value = 0
                ch.getsockopt.return_value = bytes((2, 0))
            interrupt.getsockopt.return_value = bytes((security, 0))
            with patch.object(guest["socket"], "socket", side_effect=[control, interrupt]):
                channels = guest["reconnect_channels"](0, local, peer, Mock())
            for ch, psm in ((control, 17), (interrupt, 19)):
                ch.bind.assert_called_once_with((local, 0))
                ch.connect_ex.assert_called_once_with((peer, psm))
                ch.setsockopt.assert_called_once_with(274, 4, bytes((2, 0)))
            if security == 2:
                self.assertEqual(channels, {"control": control, "interrupt": interrupt})
                control.close.assert_not_called()
            else:
                self.assertEqual(channels, {})
                control.close.assert_called_once()
                interrupt.close.assert_called_once()

    def test_can_stop_during_outgoing_connection(self):
        pending = Mock()
        pending.connect_ex.return_value = errno.EINPROGRESS
        reader, writer = socket.socketpair()
        with reader, writer, patch.object(guest["socket"], "socket", return_value=pending), \
                patch.object(guest["select"], "select", return_value=([reader.fileno()], [], [])):
            writer.sendall(b"STOP\n")
            self.assertIsNone(guest["reconnect_channels"](reader.fileno(), "11:22:33:44:55:66", "AA:BB:CC:DD:EE:11", Mock()))
        pending.close.assert_called_once()

    def test_framing(self):
        buf = bytearray()
        self.assertEqual(list(guest["host_frames"](buf, b"OUT inter")), [])
        frames = list(guest["host_frames"](buf, b"rupt a130\nASSIGNED\nSTOP\n"))
        self.assertEqual(frames, [("OUT", "interrupt", b"\xa1\x30"),
                                  ("ASSIGNED", None, None), ("STOP", None, None)])
        for bad in (b"OUT bogus a1\n", b"OUT control 0\n", b"STOP bad\n", b"z" * 2101):
            with self.assertRaises(ValueError):
                list(guest["host_frames"](bytearray(), bad))

    def test_public_service(self):
        check = guest["advertises_hid"]
        self.assertTrue(check(bytes.fromhex("05030000241100")))
        self.assertTrue(check(bytes.fromhex("05052411000000")))
        self.assertFalse(check(bytes.fromhex("0309000000")))
        self.assertFalse(check(bytes.fromhex("05032411")))

    def test_pair_and_exchange(self):
        listeners = {k: TestListener() for k in ("control", "interrupt")}
        for listener in listeners.values():
            self.addCleanup(listener.close)
        with selectors.DefaultSelector() as selector:
            host, serial = socket.socketpair()
            self.addCleanup(host.close)
            self.addCleanup(serial.close)
            host.settimeout(2)
            lines = host.makefile("rb")
            self.addCleanup(lines.close)
            selector.register(serial.fileno(), selectors.EVENT_READ, None)
            for label, listener in listeners.items():
                selector.register(listener, selectors.EVENT_READ, label)
            props = TestProps()
            registration = Mock()
            errors = []
            def serve():
                try:
                    guest["serve"](serial.fileno(), props, TestAgent(), selector, listeners, registration)
                except BaseException as error:
                    errors.append(error)
            thread = threading.Thread(target=serve, daemon=True)
            thread.start()
            try:
                name = "AA:BB:CC:DD:EE:22"
                with listeners["control"].offer(name, security=1) as insecure:
                    self.assertEqual(insecure.recv(1), b"")
                with listeners["control"].offer(name) as control:
                    control.send(b"\x52\x01")
                    with listeners["interrupt"].offer("AA:BB:CC:DD:EE:33") as unrelated:
                        self.assertEqual(unrelated.recv(1), b"")
                    with listeners["interrupt"].offer(name) as interrupt:
                        self.assertEqual(lines.readline(), b"LINK\n")
                        registration.assigned.assert_not_called()
                        self.assertEqual(lines.readline(), b"IN control 5201\n")
                        interrupt.send(b"\xa2\x01")
                        self.assertEqual(lines.readline(), b"IN interrupt a201\n")
                        host.sendall(b"ASSIGNED\nOUT interrupt a130\nOUT control 00\n")
                        self.assertEqual(interrupt.recv(2), b"\xa1\x30")
                        self.assertEqual(control.recv(2), b"\x00")
                    self.assertEqual(lines.readline(), b"CLOSED\n")
                self.assertEqual(props.changes, [("Discoverable", False), ("Pairable", False)])
                registration.assigned.assert_called_once_with("/org/bluez/hci0/dev_AA_BB_CC_DD_EE_22")
            finally:
                host.sendall(b"STOP\n")
                thread.join(3)
            self.assertFalse(thread.is_alive())
            self.assertEqual(errors, [])

    def test_failed_reconnect_returns_to_pairing_and_stop_still_works(self):
        with selectors.DefaultSelector() as selector:
            host, serial = socket.socketpair()
            control, guest_control = socket.socketpair()
            interrupt, guest_interrupt = socket.socketpair()
            self.addCleanup(control.close)
            self.addCleanup(interrupt.close)
            self.addCleanup(host.close)
            self.addCleanup(serial.close)
            host.settimeout(2)
            lines = host.makefile("rb")
            self.addCleanup(lines.close)
            selector.register(serial.fileno(), selectors.EVENT_READ)
            pair = threading.Event()
            registration = Mock()
            listeners = {"control": None, "interrupt": None}
            channels = {"control": guest_control, "interrupt": guest_interrupt}
            def run():
                guest["serve"](serial.fileno(), TestProps(), TestAgent(), selector, listeners,
                               registration, channels, pair.set)
            thread = threading.Thread(target=run, daemon=True)
            thread.start()
            try:
                self.assertEqual(lines.readline(), b"LINK\n")
                control.sendall(b"one")
                self.assertEqual(lines.readline(), b"IN control 6f6e65\n")
                interrupt.close()
                self.assertEqual(lines.readline(), b"CLOSED\n")
                self.assertTrue(pair.wait(2))
                registration.assigned.assert_not_called()
            finally:
                host.sendall(b"STOP\n")
                thread.join(3)
            self.assertFalse(thread.is_alive())
            self.assertEqual(control.recv(1), b"")


if __name__ == "__main__":
    unittest.main()
