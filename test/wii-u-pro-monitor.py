import sys
import unittest
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import Mock, patch

from evdev import InputEvent, ecodes

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "helper"))
import wii_u_pro as helper
from wii_u_pro_devices import Device


class MonitorTest(unittest.TestCase):
    def setUp(self):
        self.first, self.second = [
            Device("AA:BB:CC:DD:EE:0" + str(i), Path("/dev/input/event" + str(i)),
                   Path("/leds/" + str(i)), i, "hci0") for i in range(2)
        ]
        self.present = [self.first, self.second]
        self.inputs = {}
        self.events = {}
        self.properties = {}
        self.endpoints = {}
        self.now = 0

        manager = Mock(spec=["GetManagedObjects"])
        manager.GetManagedObjects.return_value = self.properties
        def get_object(service, path, introspect):
            self.assertEqual(service, "org.bluez")
            return manager if path == "/" else self.endpoints[path]
        self.bus = Mock(spec=["get_object"])
        self.bus.get_object.side_effect = get_object
        self.one = self.register(self.first)
        self.two = self.register(self.second)

        def open_input(path):
            stream = Mock(spec=["active_keys", "capabilities", "read", "close"])
            stream.active_keys.return_value = []
            stream.capabilities.return_value = {}
            stream.read.side_effect = lambda: self.events.pop(path, [])
            self.inputs[path] = stream
            return stream

        patches = ExitStack()
        self.addCleanup(patches.close)
        patches.enter_context(patch.object(helper, "discover_devices", return_value=self.present))
        self.set_led = patches.enter_context(patch.object(helper, "set_player_led"))
        patches.enter_context(patch.object(helper, "InputDevice", side_effect=open_input))
        patches.enter_context(patch.object(helper.time, "monotonic", side_effect=lambda: self.now))
        patches.enter_context(patch.object(helper.dbus, "Interface", side_effect=lambda obj, name: obj))
        self.monitor = helper.Monitor(self.bus)
        self.addCleanup(self.monitor.close)

    def register(self, pad, connected=True):
        adapter = "/org/bluez/" + pad.adapter
        path = adapter + "/dev_" + pad.address.replace(":", "_")
        self.properties[path] = {"org.bluez.Device1": {
            "Address": pad.address.lower(), "Connected": connected, "Adapter": adapter,
        }}
        # A Connect call on any device fails the test immediately.
        self.endpoints[path] = Mock(spec=["Disconnect"])
        return self.endpoints[path]

    def tick(self, now):
        self.now = now
        self.assertTrue(self.monitor.tick())

    def keys(self, pad, value, *codes):
        self.events[str(pad.event_path)] = [
            InputEvent(0, 0, ecodes.EV_KEY, code, value) for code in codes
        ]

    def test_per_pad_chord_idle_and_reconnect(self):
        self.tick(0)
        self.keys(self.first, 1, ecodes.BTN_SELECT)
        self.keys(self.second, 1, ecodes.BTN_TR)
        self.tick(1)
        self.one.Disconnect.assert_not_called()
        self.two.Disconnect.assert_not_called()

        self.keys(self.first, 1, ecodes.BTN_TR)
        self.keys(self.second, 0, ecodes.BTN_TR)
        self.tick(2)
        self.one.Disconnect.assert_called_once()
        self.two.Disconnect.assert_not_called()
        self.tick(301.9)
        self.two.Disconnect.assert_not_called()
        self.tick(302)
        self.one.Disconnect.assert_called_once()
        self.two.Disconnect.assert_called_once()

        old = self.inputs[str(self.second.event_path)]
        self.present.remove(self.second)
        self.tick(303)
        old.close.assert_called_once()
        self.present.append(self.second)
        self.tick(310)
        self.tick(609.9)
        self.two.Disconnect.assert_called_once()
        self.tick(610)
        self.assertEqual(self.two.Disconnect.call_count, 2)
        self.one.Disconnect.assert_called_once()

    def test_rechecks_lights_for_connected_pads(self):
        self.tick(0)
        self.set_led.reset_mock()
        self.tick(0.5)
        self.set_led.assert_not_called()
        self.tick(1)
        self.set_led.assert_any_call(self.first, 0)
        self.set_led.assert_any_call(self.second, 1)

    def test_player_one_leaves_and_returns_while_player_two_stays_connected(self):
        self.tick(0)
        self.set_led.assert_any_call(self.first, 0)
        self.set_led.assert_any_call(self.second, 1)

        self.present.remove(self.first)
        self.set_led.reset_mock()
        self.tick(1)
        self.set_led.assert_called_once_with(self.second, 1)

        self.present.append(self.first)
        self.set_led.reset_mock()
        self.tick(2)
        self.set_led.assert_any_call(self.second, 1)
        self.set_led.assert_any_call(self.first, 0)

        # Follow the actual device node if Linux later assigns a different number.
        self.present[:] = [self.second._replace(js_index=0)]
        self.set_led.reset_mock()
        self.tick(3)
        self.set_led.assert_called_once_with(self.present[0], 0)

    def test_no_player_light_without_a_representable_linux_slot(self):
        for tick, index in enumerate((None, 4, 3)):
            pad = self.first._replace(js_index=index)
            self.present[:] = [pad]
            self.set_led.reset_mock()
            self.tick(tick)
            self.set_led.assert_called_once_with(pad, 3 if index == 3 else None)

    def test_bluetooth_identity(self):
        duplicate = self.first._replace(adapter="hci1")
        self.register(duplicate, connected=False)
        unknown_adapter = self.first._replace(adapter=None)
        self.assertIs(helper.bluetooth_device(self.bus, unknown_adapter), self.one)
        other = self.register(duplicate)
        self.assertIs(helper.bluetooth_device(self.bus, self.first), self.one)
        self.assertIs(helper.bluetooth_device(self.bus, duplicate), other)
        with self.assertRaises(ValueError):
            helper.bluetooth_device(self.bus, unknown_adapter)
        with self.assertRaises(ValueError):
            helper.bluetooth_device(self.bus, self.first._replace(adapter="hci2"))


if __name__ == "__main__":
    unittest.main()
