"""Match hid-wiimote gamepads to their Bluetooth identities and player LEDs."""

import re
from collections import namedtuple
from pathlib import Path


Device = namedtuple("Device", "address event_path led_dir js_index adapter")
PRO_INPUT_NAME = "Nintendo Wii Remote Pro Controller"
ADDRESS = re.compile(r"(?:[0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}")
PLAYER_SLOTS = range(4)


def discover_devices(input_class=Path("/sys/class/input"), dev_input=Path("/dev/input")):
    """Return one entry for each available Pro Controller event device.

    A kernel HIDP device has an hciN parent. Userspace HID devices may have
    no adapter in their sysfs path, in which case adapter is None.
    """
    devices = []
    events = (p for p in Path(input_class).glob("event*") if p.name[5:].isdigit())
    for event in sorted(events, key=lambda p: int(p.name[5:])):
        input_node = event / "device"
        try:
            if (input_node / "name").read_text(errors="replace").strip() != PRO_INPUT_NAME:
                continue
            hid = (input_node / "device").resolve(strict=True)
            if (hid / "driver").resolve(strict=True).name != "wiimote":
                continue
            info = dict(line.split("=", 1) for line in (hid / "uevent").read_text().splitlines() if "=" in line)
            if info.get("HID_ID", "").split(":", 1)[0] != "0005":
                continue
            address = info.get("HID_UNIQ", "")
            if not ADDRESS.fullmatch(address):
                continue
            event_path = Path(dev_input) / event.name
            if not event_path.exists():
                continue
            indices = [int(p.name[2:]) for p in input_node.glob("js*") if p.name[2:].isdigit()]
            adapter = next((p.name for p in hid.parents if re.fullmatch(r"hci[0-9]+", p.name)), None)
            devices.append(Device(address.upper(), event_path, hid / "leds",
                                  min(indices) if indices else None, adapter))
        except OSError:
            # A disconnect can remove any one of these nodes during enumeration.
            continue
    return devices


def set_player_led(device, slot):
    """Set this pad's LED pattern. Callers can retry OSError during hotplug."""
    if slot is not None and slot not in PLAYER_SLOTS:
        raise ValueError("Player LED must be between zero and three")
    changes = []
    for index in PLAYER_SLOTS:
        led = device.led_dir / "{}:blue:p{}".format(device.led_dir.parent.name, index) / "brightness"
        lit = int(led.read_text()) > 0
        if lit != (index == slot):
            changes.append((led, "1" if index == slot else "0"))
    for led, value in changes:
        led.write_text(value + "\n")
