#!/usr/bin/python3
"""Assign Wii U Pro player lights and handle idle and per-controller disconnects."""
import argparse
import fcntl
import logging
import os
import sys
import time
from pathlib import Path

import dbus
from dbus.mainloop.glib import DBusGMainLoop
from evdev import InputDevice
from gi.repository import GLib

from wii_u_pro_devices import PLAYER_SLOTS, discover_devices, set_player_led
from wii_u_pro_input import PadInput


def bluetooth_device(bus, controller):
    objects = dbus.Interface(bus.get_object("org.bluez", "/", introspect=False),
                             "org.freedesktop.DBus.ObjectManager").GetManagedObjects(timeout=3)
    matches = []
    for path, interfaces in objects.items():
        device = interfaces.get("org.bluez.Device1", {})
        if not device.get("Connected") or str(device.get("Address", "")).upper() != controller.address:
            continue
        if controller.adapter and str(device.get("Adapter", "")).split("/")[-1] != controller.adapter:
            continue
        matches.append(path)
    if len(matches) != 1:
        raise ValueError("Cannot identify a single connected Bluetooth device for this controller")
    return dbus.Interface(bus.get_object("org.bluez", matches[0], introspect=False), "org.bluez.Device1")


class ConnectedPad:
    def __init__(self, controller, now):
        self.controller = controller
        self.device = InputDevice(str(controller.event_path))
        try:
            self.input = PadInput(self.device, now)
        except Exception:
            self.device.close()
            raise
        self.disconnect_after = 0


class Monitor:
    def __init__(self, bus):
        self.bus = bus
        self.pads = {}
        self.next_scan = 0
        self.warnings = set()

    def warn_once(self, key, message):
        if key not in self.warnings:
            logging.warning("%s", message)
            self.warnings.add(key)

    def scan(self, now):
        found = {device.address: device for device in discover_devices()}
        self.warnings = {key for key in self.warnings if key[0] in found}
        for address, pad in list(self.pads.items()):
            device = found.get(address)
            if not device or (pad.controller.event_path, pad.controller.led_dir) != (device.event_path, device.led_dir):
                self.pads.pop(address).device.close()
        for address, device in found.items():
            if address not in self.pads:
                try:
                    self.pads[address] = ConnectedPad(device, now)
                    self.warnings.discard((address, "input"))
                except OSError as err:
                    self.warn_once((address, "input"), "Opening Wii U Pro input: {}".format(err))
            try:
                slot = device.js_index if device.js_index in PLAYER_SLOTS else None
                set_player_led(device, slot)
                self.warnings.discard((address, "led"))
            except OSError as err:
                self.warn_once((address, "led"), "Setting Wii U Pro player lights: {}".format(err))

    def tick(self):
        now = time.monotonic()
        if now >= self.next_scan:
            self.scan(now)
            self.next_scan = now + 1
        for address, pad in list(self.pads.items()):
            try:
                chord = pad.input.read_activity(now)
            except OSError:
                self.pads.pop(address).device.close()
                continue
            if now < pad.disconnect_after or not (chord or pad.input.idle(now)):
                continue
            pad.disconnect_after = now + 5
            try:
                target = bluetooth_device(self.bus, pad.controller)
                target.Disconnect(reply_handler=lambda: None, error_handler=self.disconnect_failed, timeout=4)
                logging.info("Wii U Pro disconnect requested (%s)", "button chord" if chord else "idle timeout")
            except (dbus.DBusException, ValueError) as err:
                self.disconnect_failed(err)
        return True

    @staticmethod
    def disconnect_failed(err):
        logging.warning("Wii U Pro disconnect: %s", err)

    def close(self):
        for pad in self.pads.values():
            pad.device.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--disconnect", metavar="ADDRESS", help="disconnect one connected Wii U Pro Controller")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    DBusGMainLoop(set_as_default=True)
    bus = dbus.SystemBus()
    if args.disconnect:
        for controller in discover_devices():
            if controller.address == args.disconnect.upper():
                bluetooth_device(bus, controller).Disconnect(timeout=5)
                return
        parser.exit(1, "No connected Wii U Pro Controller has that address.\n")

    # Keep the keyboard shortcut and desktop autostart from opening a second monitor.
    runtime = Path(os.environ.get("XDG_RUNTIME_DIR") or "/run/user/{}".format(os.getuid()))
    with (runtime / "guystation-wii-u-pro.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return
        monitor = Monitor(bus)
        try:
            monitor.tick()
            GLib.timeout_add(100, monitor.tick)
            GLib.MainLoop().run()
        finally:
            monitor.close()


if __name__ == "__main__":
    try:
        main()
    except (dbus.DBusException, OSError, ValueError) as error:
        sys.exit(str(error))
