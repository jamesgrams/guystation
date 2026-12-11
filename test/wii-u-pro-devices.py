import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "helper"))
from wii_u_pro_devices import PRO_INPUT_NAME, discover_devices, set_player_led


class ProDevicesTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.input_class = self.root / "sys/class/input"
        self.dev_input = self.root / "dev/input"
        self.input_class.mkdir(parents=True)
        self.dev_input.mkdir(parents=True)

    def make_pad(self, number, js=None, adapter="hci0", name=PRO_INPUT_NAME,
                 driver="wiimote", bus="0005", address=None):
        hid_parent = self.root / "devices" / (adapter or "uhid")
        hid = hid_parent / "{}:057E:0330.{:04X}".format(bus, number)
        input_node = hid / "input" / ("input{}".format(number))
        event = input_node / ("event{}".format(number))
        event.mkdir(parents=True)
        driver_node = self.root / "drivers" / driver
        driver_node.mkdir(parents=True, exist_ok=True)
        (hid / "driver").symlink_to(driver_node)
        (hid / "uevent").write_text("HID_ID={}:0000057E:00000330\nHID_UNIQ={}\n".format(
            bus, address or "aa:bb:cc:dd:ee:{:02x}".format(number)))
        (input_node / "name").write_text(name + "\n")
        (input_node / "uniq").write_text("\n")
        (input_node / "device").symlink_to(hid)
        (event / "device").symlink_to(input_node)
        (self.input_class / event.name).symlink_to(event)
        (self.dev_input / event.name).touch()
        if js is not None:
            (input_node / ("js{}".format(js))).mkdir()
        leds = []
        for slot in range(4):
            led = hid / "leds" / ("{}:blue:p{}".format(hid.name, slot)) / "brightness"
            led.parent.mkdir(parents=True)
            led.write_text("1\n" if slot == 0 else "0\n")
            leds.append(led)
        return leds

    def scan(self):
        return discover_devices(self.input_class, self.dev_input)

    def test_identity_and_filtering(self):
        self.make_pad(2, js=1)
        self.make_pad(10, adapter=None)
        self.make_pad(20, name="Nintendo Wii Remote")
        self.make_pad(21, driver="hid-generic")
        self.make_pad(22, bus="0003")
        self.make_pad(23, address="missing")
        self.make_pad(24)
        (self.dev_input / "event24").unlink()
        first, second = self.scan()
        self.assertEqual((first.address, first.js_index, first.adapter), ("AA:BB:CC:DD:EE:02", 1, "hci0"))
        self.assertEqual(first.event_path, self.dev_input / "event2")
        self.assertEqual((second.address, second.js_index, second.adapter), ("AA:BB:CC:DD:EE:0A", None, None))

    def test_independent_idempotent_leds_and_late_nodes(self):
        one = self.make_pad(2, js=0)
        two = self.make_pad(10, js=1)
        first, second = self.scan()
        two[0].write_text("1 \n")
        two[3].unlink()
        with self.assertRaises(FileNotFoundError):
            set_player_led(second, 1)
        self.assertEqual(two[0].read_text(), "1 \n")
        two[3].write_text("0 \n")
        set_player_led(second, 1)
        self.assertEqual([p.read_text() for p in two], ["0\n", "1\n", "0\n", "0 \n"])
        # hid-wiimote reports LED_FULL (255) when the player light is on.
        two[1].write_text("255\n")
        set_player_led(second, 1)
        self.assertEqual(two[1].read_text(), "255\n")
        set_player_led(second, None)
        self.assertTrue(all(p.read_text().strip() == "0" for p in two))
        self.assertEqual([p.read_text().strip() for p in one], ["1", "0", "0", "0"])
        with self.assertRaises(ValueError):
            set_player_led(first, 4)


if __name__ == "__main__":
    unittest.main()
