import errno
import struct
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

from evdev import AbsInfo, InputEvent, ecodes as e

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "helper"))
from wii_u_pro_input import PadInput


def event(kind, code, value=0):
    return InputEvent(0, 0, kind, code, value)


class Device:
    def __init__(self):
        self.keys = []
        self.axis = AbsInfo(0, -1024, 1024, 4, 100, 0)
        self.queue = []
        self.fd = 123

    def active_keys(self):
        return self.keys

    def capabilities(self):
        return {e.EV_ABS: [(e.ABS_X, self.axis)]}

    def read(self):
        if not self.queue:
            raise BlockingIOError(errno.EAGAIN, "empty")
        return self.queue.pop(0)


class PadInputTest(unittest.TestCase):
    def setUp(self):
        self.device = Device()
        self.pad = PadInput(self.device, 0)

    def feed(self, now, *events):
        self.device.queue.append(events)
        return self.pad.read_activity(now)

    def test_chord_belongs_to_one_controller_and_fires_on_each_press(self):
        other = Device()
        second = PadInput(other, 0)
        self.feed(1, event(e.EV_KEY, e.BTN_SELECT, 1))
        self.assertFalse(self.feed(1, event(e.EV_KEY, e.BTN_TL, 1)))
        self.assertFalse(self.feed(1, event(e.EV_KEY, e.BTN_TL, 0)))
        other.queue.append([event(e.EV_KEY, e.BTN_TR, 1)])
        self.assertFalse(second.read_activity(1))
        self.assertTrue(self.feed(2, event(e.EV_KEY, e.BTN_TR, 1)))
        self.assertFalse(self.feed(3, event(e.EV_KEY, e.BTN_TR, 2), event(e.EV_KEY, e.BTN_EAST, 1)))
        self.assertFalse(self.feed(4, event(e.EV_KEY, e.BTN_SELECT, 0)))
        self.assertTrue(self.feed(5, event(e.EV_KEY, e.BTN_SELECT, 1), event(e.EV_KEY, e.BTN_SELECT, 0)))

    def test_centred_noise_doesnt_keep_controller_awake(self):
        self.feed(299.9, event(e.EV_ABS, e.ABS_X, 44), event(e.EV_SYN, e.SYN_REPORT))
        self.assertFalse(self.pad.idle(299.9))
        self.assertTrue(self.pad.idle(300))

    def test_held_inputs_and_release_restart_the_deadline(self):
        self.feed(6, event(e.EV_KEY, e.BTN_EAST, 1), event(e.EV_ABS, e.ABS_X, -400))
        self.assertFalse(self.pad.idle(306))
        self.feed(307, event(e.EV_ABS, e.ABS_X, 10))
        self.assertFalse(self.pad.idle(607))
        self.feed(608, event(e.EV_KEY, e.BTN_EAST, 0))
        self.assertFalse(self.pad.idle(907.9))
        self.assertTrue(self.pad.idle(908))

    def test_dropped_packet_resyncs_bionic_axis_and_key_state(self):
        self.feed(2, event(e.EV_KEY, e.BTN_SELECT, 1))
        self.assertFalse(self.feed(3, event(e.EV_SYN, e.SYN_DROPPED), event(e.EV_KEY, e.BTN_TR, 1)))
        self.assertFalse(self.pad.idle(50))
        self.device.keys = []

        def ioctl(fd, request, buf):
            self.assertEqual((fd, request), (self.device.fd, 0x80184540 + e.ABS_X))
            struct.pack_into("i", buf, 0, 512)

        with patch("wii_u_pro_input.fcntl.ioctl", side_effect=ioctl):
            self.assertFalse(self.feed(51, event(e.EV_SYN, e.SYN_REPORT), event(e.EV_ABS, e.ABS_X, 0)))
        self.assertFalse(self.pad.idle(100))
        self.feed(101, event(e.EV_ABS, e.ABS_X, 0))
        self.assertTrue(self.pad.idle(401))

    def test_unplug_propagates_so_device_owner_can_remove_the_monitor(self):
        with patch.object(self.device, "read", side_effect=OSError(errno.ENODEV, "unplugged")):
            with self.assertRaises(OSError) as caught:
                self.pad.read_activity(1)
            self.assertEqual(caught.exception.errno, errno.ENODEV)


if __name__ == "__main__":
    unittest.main()
