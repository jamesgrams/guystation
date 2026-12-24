#!/usr/bin/python3
"""Lend a dedicated USB radio to the Switch controller and restore its power."""

import argparse
from contextlib import contextmanager
import errno
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time


ROOT = Path(__file__).resolve().parent.parent
RUNTIME = ROOT / "node_modules/.guystation/switch2"
CONFIG = RUNTIME / "adapter.json"
ADAPTER = "org.bluez.Adapter1"
DEVICE = "org.bluez.Device1"
POWER_REPLY_TIMEOUT = 5
POWER_SETTLE_TIMEOUT = 2
MAX_CONTROLLERS = 8


def usb_identity(name, sysfs=Path("/sys/class/bluetooth")):
    for parent in (sysfs / name).resolve().parents:
        if (parent / "idVendor").is_file() and (parent / "idProduct").is_file():
            return {"port": parent.name, "vendor": (parent / "idVendor").read_text().strip(),
                    "product": (parent / "idProduct").read_text().strip()}
    return None


class Radios:
    def __init__(self):
        import dbus
        self.dbus = dbus
        self.bus = dbus.SystemBus()
        self.pending_power = None
        self.objects = dbus.Interface(self.bus.get_object("org.bluez", "/"),
                                      "org.freedesktop.DBus.ObjectManager")

    def snapshot(self):
        objects = self.objects.GetManagedObjects(timeout=2)
        result = {}
        for path, info in objects.items():
            if ADAPTER not in info:
                continue
            name = str(path).rsplit("/", 1)[-1]
            identity = usb_identity(name)
            if not identity or not re.fullmatch(r"hci[0-9]+", name):
                continue
            props = info[ADAPTER]
            identity["address"] = str(props["Address"]).upper()
            connected = any(str(v.get(DEVICE, {}).get("Adapter")) == str(path) and
                            v[DEVICE].get("Connected") for v in objects.values())
            result[identity["port"]] = {"id": identity, "name": name, "powered": bool(props["Powered"]),
                                        "busy": bool(connected or props["Discovering"])}
        return result

    @staticmethod
    def management(radio, action):
        try:
            result = subprocess.run(["btmgmt", "--index", radio["name"][3:], action],
                                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=2)
        except subprocess.TimeoutExpired:
            return None
        output = result.stdout.decode()
        if re.search(r"invalid index|not ready|not powered|no controller available|busy", output, re.I):
            return None
        result.check_returncode()
        return output

    def check_controller(self, radio):
        info = self.management(radio, "info")
        if info is None:
            return False
        supported = re.search(r"^[ \t]*supported settings:[ \t]*(.*)$", info, re.M)
        address = re.search(r"\baddr ([0-9a-f:]{17}) version (\d+)", info, re.I)
        if address and address[1].upper() not in ("00:00:00:00:00:00", "FF:FF:FF:FF:FF:FF"):
            if address[1].upper() != radio["id"]["address"]:
                raise RuntimeError("The management address does not match the selected USB adapter.")
        else:
            address = None
        if radio["powered"]:
            connected = self.management(radio, "con")
            if connected is None:
                return False
            if connected.strip():
                raise RuntimeError("The selected USB radio has an active Bluetooth connection.")
        return bool(address and int(address[2]) > 0 and supported and "br/edr" in supported[1].split())

    def settle_pending_power(self):
        if self.pending_power is None:
            return
        expected, on = self.pending_power
        deadline = time.monotonic() + POWER_SETTLE_TIMEOUT
        while True:
            if identify(self.snapshot(), expected)["powered"] == on:
                self.pending_power = None
                return
            if time.monotonic() >= deadline:
                raise RuntimeError("BlueZ did not confirm the dedicated radio powered " +
                                   ("on." if on else "off."))
            time.sleep(0.1)

    def power(self, expected, on, keep=None):
        # A timed-out Set may still be running. BlueZ can acknowledge a
        # restore to its old value immediately while that change is pending.
        self.settle_pending_power()
        # Re-resolve both the USB path and address just before writing Powered.
        available = self.snapshot()
        radio = identify(available, expected)
        if keep is not None and not identify(available, keep)["powered"]:
            raise RuntimeError("The normal Bluetooth radio must remain powered.")
        if radio["powered"] == on:
            return
        if radio["busy"] and not on:
            raise RuntimeError("The selected USB radio is busy.")
        obj = self.bus.get_object("org.bluez", "/org/bluez/" + radio["name"])
        props = self.dbus.Interface(obj, "org.freedesktop.DBus.Properties")
        if str(props.Get(ADAPTER, "Address", timeout=2)).upper() != expected["address"]:
            raise RuntimeError("The USB radio changed before its power could be set.")
        try:
            props.Set(ADAPTER, "Powered", self.dbus.Boolean(on), timeout=POWER_REPLY_TIMEOUT)
        except self.dbus.DBusException as err:
            if err.get_dbus_name() not in ("org.freedesktop.DBus.Error.NoReply",
                                           "org.freedesktop.DBus.Error.Timeout",
                                           "org.freedesktop.DBus.Error.TimedOut"):
                raise
            self.pending_power = (expected.copy(), on)
            self.settle_pending_power()


def identify(radios, identity):
    radio = radios.get(identity["port"])
    if not radio or radio["id"] != identity:
        raise RuntimeError("USB radio at {} is missing or has changed.".format(identity["port"]))
    return radio


def reattach_target(available, config, usb_bus=Path("/sys/bus/usb")):
    # Some QEMU/libusb versions release the device without reattaching btusb.
    # Reattach only its Bluetooth control interface. The public address must
    # still match when BlueZ enumerates it, before any power change or claim.
    target, keep = config["target"], config["keep"]
    identify(available, keep)
    port = target["port"]
    if (not re.fullmatch(r"\d+-\d+(?:\.\d+)*", port) or port == keep["port"] or
            target["address"] == keep["address"]):
        raise RuntimeError("The normal and dedicated Bluetooth radios must be separate.")
    usb = usb_bus / "devices" / port
    if (not usb.is_dir() or
            any((usb / key).read_text().strip() != target[field]
                for key, field in (("idVendor", "vendor"), ("idProduct", "product")))):
        raise RuntimeError("USB radio at {} is missing or has changed.".format(port))
    control = [p for p in usb.glob(port + ":*") if (p / "bInterfaceNumber").read_text().strip() == "00"
               and (p / "bInterfaceClass").read_text().strip() in ("e0", "ff")]
    if len(control) != 1:
        raise RuntimeError("The reserved USB device has no unique Bluetooth control interface.")
    interface = control[0]
    driver = interface / "driver"
    if driver.is_symlink():
        if driver.resolve().name != "btusb":
            raise RuntimeError("The reserved USB radio is in use by another driver.")
        return
    try:
        (usb_bus / "drivers/btusb/bind").write_text(interface.name)
    except OSError as err:
        # A simultaneous kernel reprobe may win between the check and write.
        if err.errno not in (errno.EBUSY, errno.ENODEV) or driver.resolve().name != "btusb":
            raise


def selected_target(radios, config, recover=False):
    available = radios.snapshot()
    host = identify(available, config["keep"])
    if recover and config["target"]["port"] not in available and host["powered"]:
        reattach_target(available, config)
        return None
    target = identify(available, config["target"])
    if target["id"]["address"] == host["id"]["address"] or not host["powered"]:
        raise RuntimeError("The normal Bluetooth radio must be separate, present and powered on.")
    if target["busy"]:
        raise RuntimeError("The selected USB radio is connected to a device or is discovering devices.")
    return target


def checked(radios, config, stopping=lambda: False):
    deadline = time.monotonic() + 6
    while not stopping():
        target = selected_target(radios, config, recover=True)
        if target and radios.check_controller(target):
            return target
        # On return from HCI user mode, BlueZ may expose the correct adapter
        # before kernel management reports its address, firmware and features.
        if time.monotonic() >= deadline:
            if not target:
                raise RuntimeError("The reserved USB radio did not appear in BlueZ after attaching its driver.")
            raise RuntimeError("The selected USB radio did not report ready Bluetooth Classic firmware and its public address.")
        time.sleep(0.25)
    return None


def configured_targets(config):
    targets = [config["target"], *config.get("extraTargets", [])]
    identities = [config["keep"], *targets]
    if len(targets) > MAX_CONTROLLERS:
        raise RuntimeError("Configure at most eight Switch controller adapters.")
    for field in ("port", "address"):
        if len({radio[field] for radio in identities}) != len(identities):
            raise RuntimeError("Each Switch controller and the normal Bluetooth radio need separate USB ports and addresses.")
    return targets


def radio_lockfile(filename, index):
    # Setup holds the exclusive launcher lock when replacing this config or
    # preparing the extra locks. Existing one-radio installs already have it.
    return filename if index == 0 else filename.with_name("adapter-{}.lock".format(index + 1))


def configure(radios, port, keep, filename, extra_ports=()):
    ports = [port, *extra_ports]
    if len(ports) > MAX_CONTROLLERS or len(set(ports)) != len(ports) or keep in ports:
        raise RuntimeError("Specify one normal USB port and up to eight distinct Switch controller ports.")
    available = radios.snapshot()
    saved = json.loads(filename.read_text()) if filename.exists() else None
    if keep not in available:
        raise RuntimeError("The normal Bluetooth radio must be present.")
    if saved:
        if saved["keep"] != available[keep]["id"]:
            raise RuntimeError("The configured normal Bluetooth radio cannot be reassigned.")
        for old in configured_targets(saved):
            if old["port"] in ports and old["port"] not in available:
                checked(radios, {"target": old, "keep": saved["keep"]})
                available = radios.snapshot()
    if any(selected not in available for selected in ports):
        raise RuntimeError("Specify the USB ports of the attached Bluetooth radios.")
    config = {"target": available[port]["id"], "keep": available[keep]["id"]}
    if extra_ports:
        config["extraTargets"] = [available[p]["id"] for p in extra_ports]
    for target in configured_targets(config):
        checked(radios, {"target": target, "keep": config["keep"]})
    filename.parent.mkdir(parents=True, exist_ok=True)
    for index in range(1, len(ports)):
        with radio_lockfile(filename, index).open("a") as lock:
            os.fchmod(lock.fileno(), 0o644)
    with tempfile.NamedTemporaryFile(dir=str(filename.parent), mode="w", delete=False) as tmp:
        json.dump(config, tmp)
        os.fchmod(tmp.fileno(), 0o644)
    os.replace(tmp.name, str(filename))


@contextmanager
def reserve_radio(radios, config, filename, stopping, port=None):
    available = [(i, target) for i, target in enumerate(configured_targets(config))
                 if port is None or target["port"] == port]
    if not available:
        raise RuntimeError("GUYSTATION_SWITCH2_USB_PORT differs from the configured dedicated adapters.")
    errors = []
    for index, identity in available:
        with radio_lockfile(filename, index).open("rb") as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                continue
            selected = {"target": identity, "keep": config["keep"]}
            try:
                target = checked(radios, selected, stopping)
            except RuntimeError as error:
                errors.append(str(error))
                continue
            except OSError as error:
                if error.errno not in (errno.ENODEV, errno.ENOENT):
                    raise
                errors.append("USB radio at {} disappeared.".format(identity["port"]))
                continue
            yield selected, target
            return
    raise RuntimeError(" ".join(errors) if errors else "All configured Switch controller adapters are in use.")


def supervise(radios, config, launch, stopping, target=None):
    if target is None:
        target = checked(radios, config, stopping)
    if not target or stopping():
        return
    previous = target["powered"]
    child = None
    try:
        if previous:
            radios.power(config["target"], False, keep=config["keep"])
        # Resolve again immediately before passing the HCI index to the worker.
        target = selected_target(radios, config)
        if target["powered"]:
            raise RuntimeError("The dedicated Bluetooth radio is still in use by the system.")
        if stopping():
            return
        child = launch(target)
        while child.poll() is None and not stopping():
            # The controller session temporarily owns the spare USB adapter.
            if not identify(radios.snapshot(), config["keep"])["powered"]:
                raise RuntimeError("The normal Bluetooth radio lost power. Stopping the Switch controller.")
            time.sleep(0.5)
        if child.returncode and not stopping():
            raise RuntimeError("The local Switch controller helper exited unexpectedly.")
    finally:
        if child is not None and child.poll() is None:
            child.terminate()
            try:
                child.wait(timeout=6)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()
        # A USB adapter returned by QEMU must reappear in BlueZ before restoring power.
        end = time.monotonic() + 5
        while True:
            try:
                available = radios.snapshot()
                if config["target"]["port"] not in available:
                    reattach_target(available, config)
                radios.power(config["target"], previous)
                break
            except Exception as err:
                if time.monotonic() >= end:
                    raise RuntimeError("Could not restore the dedicated USB radio: {}".format(err)) from err
                time.sleep(0.1)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--configure", metavar="CONTROLLER_USB_PORT", nargs="+")
    parser.add_argument("--keep", metavar="NORMAL_USB_PORT")
    args = parser.parse_args()
    if args.configure or args.keep:
        if not (args.configure and args.keep):
            parser.error("configuration needs both --configure and --keep")
        with open(__file__, "rb") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            configure(Radios(), args.configure[0], args.keep, CONFIG, args.configure[1:])
        print("Saved Switch controller USB ports " + ", ".join(args.configure) + ".")
        return
    if not CONFIG.is_file():
        raise RuntimeError("Configure the dedicated Bluetooth adapter with scripts/setup-switch2.sh.")
    python = shutil.which(os.environ.get("GUYSTATION_SWITCH2_PYTHON") or str(RUNTIME / "venv/bin/python3"))
    guest = RUNTIME / "guest"
    if guest.exists():
        if not ((guest / "vmlinuz").is_file() and (guest / "initramfs.gz").is_file() and
                os.access(str(guest / "run-qemu"), os.X_OK)):
            raise RuntimeError("The Switch controller runtime is incomplete. Run scripts/setup-switch2.sh again.")
        script = str(ROOT / "scripts/switch2-bridge.py")
    else:
        # Keep previously installed controller runtimes usable until setup is rerun.
        script = str(ROOT / "scripts/switch2-usb.py")
    if not python or not os.path.isfile(script):
        raise RuntimeError("Install the Switch controller runtime with scripts/setup-switch2.sh.")
    with open(__file__, "rb") as lock:
        # Shared by concurrent controller sessions; excludes configuration,
        # guest cleanup and older single-session launchers taking LOCK_EX.
        fcntl.flock(lock, fcntl.LOCK_SH | fcntl.LOCK_NB)
        config = json.loads(CONFIG.read_text())
        stopping = []
        for sig in (signal.SIGTERM, signal.SIGHUP, signal.SIGINT):
            signal.signal(sig, lambda signum, frame: stopping.append(True))

        def launch(target):
            return subprocess.Popen([python, "-B", "-u", script, "--hci", target["name"][3:],
                                     "--address", target["id"]["address"]])

        def should_stop():
            return bool(stopping)

        radios = Radios()
        port = os.environ.get("GUYSTATION_SWITCH2_USB_PORT")
        with reserve_radio(radios, config, CONFIG, should_stop, port) as reserved:
            selected, target = reserved
            supervise(radios, selected, launch, should_stop, target)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(json.dumps({"status": "error", "message": str(error)}), flush=True)
        sys.exit(1)
