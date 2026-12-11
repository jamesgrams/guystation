"""Track physical activity and the disconnect chord on one Wii U Pro Controller."""

import fcntl
import struct

from evdev import ecodes


IDLE_SECONDS = 5 * 60
DISCONNECT_KEYS = {ecodes.BTN_SELECT, ecodes.BTN_TR}
STICKS = {ecodes.ABS_X, ecodes.ABS_Y, ecodes.ABS_RX, ecodes.ABS_RY}


def _current_axis(device, code):
    if hasattr(device, "absinfo"):
        return device.absinfo(code).value
    # Bionic's evdev caches capabilities() at open. EVIOCGABS reads the
    # current input_absinfo (six native ints) from this same file descriptor.
    info = bytearray(24)
    fcntl.ioctl(device.fd, 0x80184540 + code, info)
    return struct.unpack_from("i", info)[0]


class PadInput:
    def __init__(self, device, now):
        self.device = device
        self.last_activity = now
        self.keys = set(device.active_keys())
        self.axis_limits = {}
        self.held_axes = set()
        self.dropped = False
        for code, info in device.capabilities().get(ecodes.EV_ABS, ()):
            if code in STICKS:
                center = (info.max + info.min) / 2
                deadzone = max(info.flat, (info.max - info.min) * 0.06)
                self.axis_limits[code] = (center - deadzone, center + deadzone)
                self._set_axis(code, info.value)

    def _set_axis(self, code, value):
        low, high = self.axis_limits[code]
        if low <= value <= high:
            self.held_axes.discard(code)
        else:
            self.held_axes.add(code)

    def _handle_control(self, event, now):
        if event.type == ecodes.EV_KEY:
            down = event.code in self.keys
            if event.value == 1 and not down:
                self.keys.add(event.code)
                self.last_activity = now
                return event.code in DISCONNECT_KEYS and DISCONNECT_KEYS <= self.keys
            if event.value == 0 and down:
                self.keys.remove(event.code)
                self.last_activity = now
        elif event.type == ecodes.EV_ABS and event.code in self.axis_limits:
            was_held = event.code in self.held_axes
            self._set_axis(event.code, event.value)
            if was_held or event.code in self.held_axes:
                self.last_activity = now
        return False

    def read_activity(self, now):
        """Drain available events. Unplug errors propagate to the device owner."""
        chord_pressed = False
        resync = False
        try:
            while True:
                events = list(self.device.read())
                if not events:
                    break
                for event in events:
                    if event.type == ecodes.EV_SYN:
                        if event.code == ecodes.SYN_DROPPED:
                            self.dropped = True
                        elif self.dropped and event.code == ecodes.SYN_REPORT:
                            self.dropped = False
                            resync = True
                    elif not self.dropped and not resync:
                        if self._handle_control(event, now):
                            chord_pressed = True
        except BlockingIOError:
            pass
        if resync and not self.dropped:
            # Ignore the incomplete packet and query current hardware state
            # after draining the queue. Later queued events can already be
            # reflected in the state returned by the kernel.
            was_held = DISCONNECT_KEYS <= self.keys
            self.keys = set(self.device.active_keys())
            for code in self.axis_limits:
                self._set_axis(code, _current_axis(self.device, code))
            self.last_activity = now
            chord_pressed |= not was_held and DISCONNECT_KEYS <= self.keys
        return chord_pressed

    def idle(self, now):
        return (not self.dropped and not self.keys and not self.held_axes
                and now - self.last_activity >= IDLE_SECONDS)
