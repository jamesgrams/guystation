"""Exercise the production guest bridge with the real encoder and a simulated guest serial port."""
import asyncio
import importlib
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
bridge = importlib.import_module("switch2-bridge")
ADDRESS = "12:34:56:78:9A:BC"


class GuestCommandTests(unittest.TestCase):
    def test_passes_only_the_reserved_usb_device(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            usb = root / "bus/usb/devices/1-1.2"
            hci = usb / "hci1"
            hci.mkdir(parents=True)
            radio_class = root / "class/bluetooth"
            radio_class.mkdir(parents=True)
            (radio_class / "hci1").symlink_to(hci)
            files = {"idVendor": "0a12", "idProduct": "0001", "bcdDevice": "8891",
                     "busnum": "1", "devnum": "9"}
            for name, value in files.items():
                (usb / name).write_text(value + "\n")
            for name in ("run-qemu", "vmlinuz", "initramfs.gz"):
                (root / name).touch(mode=0o700)
            config = {"target": {"port": "1-1.2", "address": ADDRESS, "vendor": "0a12", "product": "0001"},
                      "keep": {"port": "3-4", "address": "AA:BB:CC:DD:EE:FF"}}
            with patch.object(bridge, "GUEST", root), patch.object(bridge, "RUNTIME", root):
                args = bridge.guest_command(1, ADDRESS, root, config, root)
                self.assertEqual(args[args.index("-net") + 1], "none")
                self.assertIn("usb-host,bus=usb.0,hostbus=1,hostaddr=9,hostport=1.2,vendorid=0x0a12,productid=0x0001", args)
                self.assertIn("gs.usbid=0a12:0001:8891", args[args.index("-append") + 1])
                self.assertNotIn("-virtfs", args)
                # The assigned address selects exactly one configured adapter,
                # including when the first one's sysfs device is absent.
                other = dict(config["target"], port="1-2", address="12:34:56:78:9A:BD")
                multiple = dict(config, target=other, extraTargets=[config["target"]])
                self.assertEqual(bridge.guest_command(1, ADDRESS, root, multiple, root), args)
                with self.assertRaisesRegex(RuntimeError, "does not match"):
                    bridge.guest_command(1, ADDRESS, root, dict(config, extraTargets=[config["target"]]), root)
                (root / "persistent-bluez").touch()
                args = bridge.guest_command(1, ADDRESS, root, config, root)
                store = root / "pairings" / ADDRESS.replace(":", "")
                self.assertEqual(store.stat().st_mode & 0o777, 0o700)
                self.assertIn("path=" + str(store) + ",", args[args.index("-virtfs") + 1])
                self.assertIn("gs.store=1", args[args.index("-append") + 1])
                store.chmod(0o755)
                with self.assertRaisesRegex(RuntimeError, "private"):
                    bridge.guest_command(1, ADDRESS, root, config, root)
                (usb / "idProduct").write_text("0002")
                with self.assertRaisesRegex(RuntimeError, "adapter changed"):
                    bridge.guest_command(1, ADDRESS, root, config, root)
                config["keep"]["port"] = config["target"]["port"]
                with self.assertRaisesRegex(RuntimeError, "does not match"):
                    bridge.guest_command(1, ADDRESS, root, config, root)


class GuestBridgeTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.directory = Path(self.tmp.name)
        self.input = asyncio.StreamReader()
        self.events = []
        self.report = patch.object(bridge.hid, "report", side_effect=self.events.append)
        self.report.start()
        self.serial = asyncio.get_running_loop().create_future()
        self.incoming = asyncio.Queue()

        async def accept(reader, writer):
            self.serial.set_result(writer)
            try:
                while line := await reader.readline():
                    await self.incoming.put(line.decode().strip())
            finally:
                writer.close()

        self.server = await asyncio.start_unix_server(accept, path=str(self.directory / "input.sock"))
        fake_guest = [sys.executable, "-c", "import os,sys,time; open(sys.argv[1],'w').write(str(os.getpid())); time.sleep(60)",
                      str(self.directory / "pid")]
        self.worker = asyncio.create_task(bridge.supervise(fake_guest, self.directory, ADDRESS, self.input))
        self.writer = await asyncio.wait_for(self.serial, 3)

    async def asyncTearDown(self):
        self.input.feed_eof()
        if not self.worker.done():
            await asyncio.wait_for(self.worker, 4)
        self.server.close()
        await self.server.wait_closed()
        self.writer.close()
        self.report.stop()
        self.tmp.cleanup()

    def guest(self, line):
        self.writer.write((line + "\n").encode())

    def frame(self, *pressed, axes=(0, 0, 0, 0)):
        self.input.feed_data((json.dumps({"buttons": [i in pressed for i in range(17)], "axes": axes}) + "\n").encode())

    async def next_report(self, predicate=lambda r: True, timeout=2):
        async def read():
            while True:
                line = await self.incoming.get()
                if line.startswith("OUT interrupt "):
                    data = bytes.fromhex(line.split()[2])
                    if predicate(data):
                        return data
        return await asyncio.wait_for(read(), timeout)

    async def command(self, code, arg, channel="interrupt"):
        payload = b"\xa2\x01" + bytes(9) + bytes((code, arg))
        self.guest("IN " + channel + " " + payload.hex())
        return await self.next_report(lambda r: r[:2] == b"\xa1\x21" and r[15] == code)

    async def link(self):
        self.guest("READY")
        self.guest("LINK")
        first, second = await self.next_report(), await self.next_report()
        self.assertEqual(first[:2], b"\xa1\x30")
        self.assertEqual(second[:2], b"\xa1\x30")
        self.assertEqual(len(first), 50)

    async def test_handshake_button_edges_axes_stale_input_and_eof(self):
        await self.link()
        self.frame(0, 4, 5)
        await self.next_report(lambda r: r[4:7] == bytes((64, 0, 64)))
        self.assertNotIn("connected", self.events)
        await self.command(2, 0)
        await self.command(3, 0x30, "control")
        self.assertNotIn("connected", self.events)
        await self.command(0x30, 1)
        self.assertEqual(await asyncio.wait_for(self.incoming.get(), 1), "ASSIGNED")
        # A quick edge and release must both be observable, even within a single report interval.
        self.frame(0, 16, axes=(-1, 1, 1, -1))
        self.frame()
        pressed = await self.next_report(lambda r: r[:2] == b"\xa1\x30" and r[4:7] == bytes((4, 16, 0)))
        neutral = await self.next_report(lambda r: r[4:7] == bytes(3))
        self.assertNotEqual(pressed[7:13], neutral[7:13])
        self.assertIn("connected", self.events)
        self.frame(1)
        await self.next_report(lambda r: r[4:7] == bytes((8, 0, 0)))
        await self.next_report(lambda r: r[4:7] == bytes(3), timeout=1.6)
        self.frame(4)
        await self.next_report(lambda r: r[4:7] == bytes((0, 0, 64)))
        self.input.feed_eof()
        await self.next_report(lambda r: r[4:7] == bytes(3))
        self.assertEqual(await self.incoming.get(), "STOP")
        await asyncio.wait_for(self.worker, 3)
        pid = int((self.directory / "pid").read_text())
        with self.assertRaises(ProcessLookupError):
            os.kill(pid, 0)

    async def test_disconnect_and_retry(self):
        self.guest("RECONNECTING")
        await self.link()
        self.assertIn("reconnecting", self.events)
        self.guest("CLOSED")
        self.guest("LINK")
        await self.next_report()
        await self.next_report()
        self.assertIn("retrying", self.events)
        await self.command(2, 0)
        await self.command(0x30, 1)
        self.guest("CLOSED")
        with self.assertRaisesRegex(RuntimeError, "disconnected"):
            await asyncio.wait_for(self.worker, 3)

    async def test_remembered_console_can_assign_without_rereading_controller_info(self):
        self.guest("RECONNECTING")
        self.guest("LINK")
        await self.next_report()
        await self.next_report()
        await self.command(3, 0x30)
        self.assertNotIn("connected", self.events)
        await self.command(0x30, 1)
        self.assertEqual(await asyncio.wait_for(self.incoming.get(), 1), "ASSIGNED")
        self.frame(0)
        await self.next_report(lambda r: r[:2] == b"\xa1\x30" and r[4] == 4)

    async def test_guest_error_cleans_up(self):
        self.guest("ERROR Dedicated USB adapter unavailable.")
        with self.assertRaisesRegex(RuntimeError, "Dedicated USB adapter unavailable"):
            await asyncio.wait_for(self.worker, 3)

    async def test_stop_before_usb_ready(self):
        self.input.feed_eof()
        self.assertEqual(await asyncio.wait_for(self.incoming.get(), 1), "STOP")
        await asyncio.wait_for(self.worker, 3)
        self.assertNotIn("connected", self.events)

    async def test_supervisor_cancellation_releases_buttons(self):
        await self.link()
        self.frame(4)
        await self.next_report(lambda r: r[4:7] == bytes((0, 0, 64)))
        self.worker.cancel()
        await self.next_report(lambda r: r[4:7] == bytes(3))
        self.assertEqual(await asyncio.wait_for(self.incoming.get(), 1), "STOP")
        with self.assertRaises(asyncio.CancelledError):
            await asyncio.wait_for(self.worker, 3)


if __name__ == "__main__":
    unittest.main()
