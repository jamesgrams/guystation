#!/usr/bin/env python3
"""Carry Stream gamepad input to the reserved USB adapter in a private BlueZ guest."""
import argparse
import asyncio
import ctypes
import importlib
import importlib.metadata
import json
import os
from pathlib import Path
import re
import signal
import stat
import sys
import tempfile
import time

import nuxbt
from nuxbt.controller.input import DIRECT_INPUT_IDLE_PACKET as NEUTRAL, InputParser

hid = importlib.import_module("switch2-usb")
ROOT = Path(__file__).resolve().parent.parent
RUNTIME = ROOT / "node_modules/.guystation/switch2"
GUEST = RUNTIME / "guest"


def guest_command(index, address, directory, config, sysfs=Path("/sys")):
    keep = config["keep"]
    matches = [radio for radio in (config["target"], *config.get("extraTargets", [])) if radio["address"] == address]
    if len(matches) != 1:
        raise RuntimeError("The reserved Bluetooth adapter does not match the guest configuration.")
    target = matches[0]
    if not (index >= 0 and re.fullmatch(r"(?:[0-9A-F]{2}:){5}[0-9A-F]{2}", address) and
            address != keep["address"] and
            re.fullmatch(r"\d+-\d+(?:\.\d+)*", target["port"]) and target["port"] != keep["port"]):
        raise RuntimeError("The reserved Bluetooth adapter does not match the guest configuration.")
    usb = (sysfs / "bus/usb/devices" / target["port"]).resolve(strict=True)
    radio = (sysfs / "class/bluetooth" / ("hci" + str(index))).resolve(strict=True)
    vendor, product, revision = [(usb / key).read_text().strip().lower()
                                 for key in ("idVendor", "idProduct", "bcdDevice")]
    if (usb not in radio.parents or (vendor, product) != (target["vendor"], target["product"]) or
            not all(re.fullmatch(r"[0-9a-f]{4}", v) for v in (vendor, product, revision))):
        raise RuntimeError("The selected USB adapter changed before the controller guest started.")
    bus, device = [int((usb / key).read_text()) for key in ("busnum", "devnum")]
    kernel, image, qemu = GUEST / "vmlinuz", GUEST / "initramfs.gz", GUEST / "run-qemu"
    if not (kernel.is_file() and image.is_file() and os.access(qemu, os.X_OK)):
        raise RuntimeError("Install the Switch controller guest using scripts/setup-switch2.sh.")
    accel = ["-enable-kvm", "-cpu", "host"] if os.access("/dev/kvm", os.R_OK | os.W_OK) else ["-accel", "tcg"]
    physical_port = target["port"].split("-", 1)[1]
    usb_arg = (f"usb-host,bus=usb.0,hostbus={bus},hostaddr={device},hostport={physical_port},"
               f"vendorid=0x{vendor},productid=0x{product}")
    boot = (f"console=ttyS0,115200n8 quiet panic=1 gs.live=1 gs.usb_awake=1 "
            f"gs.addr={address} gs.usbid={vendor}:{product}:{revision}")
    storage = []
    # Old guest images have no persistent filesystem driver.
    if (GUEST / "persistent-bluez").is_file():
        private = RUNTIME / "pairings"
        store = private / address.replace(":", "")
        for path in (private, store):
            path.mkdir(mode=0o700, exist_ok=True)
            info = path.lstat()
            if not stat.S_ISDIR(info.st_mode) or info.st_mode & 0o077 or info.st_uid != os.geteuid():
                raise RuntimeError("The Switch controller pairing directory must be private to the service user.")
        storage = ["-virtfs", "local,id=gspair,path=" + str(store).replace(",", ",,") +
                   ",security_model=mapped-xattr,mount_tag=gspair"]
        boot += " gs.store=1"
    return [str(qemu), *accel, "-machine", "pc", "-m", "384", "-smp", "1", "-nodefaults", "-no-user-config",
            "-display", "none", "-monitor", "none", "-net", "none", "-no-reboot", "-kernel", str(kernel),
            "-initrd", str(image), "-append", boot, "-serial", "file:" + str(directory / "console.log"),
            "-serial", "unix:" + str(directory / "input.sock") + ",server,nowait", "-device", "qemu-xhci,id=usb",
            "-device", usb_arg, *storage]


class Bridge:
    def __init__(self, address):
        self.address = address
        self.writer = self.protocol = self.parser = None
        self.packet = NEUTRAL
        self.connected = False
        self.reconnecting = False
        self.heard_host = False
        self.last_simple = None
        self.next_report = float("inf")

    async def write(self, data):
        self.writer.write(data + b"\n")
        await asyncio.wait_for(self.writer.drain(), 1)

    async def send_report(self, command=None):
        if self.protocol is None:
            return
        if command is None and self.protocol.mode == "simpleHID":
            payload = hid.simple_input_report(self.packet)
            if payload == self.last_simple:
                self.next_report = float("inf")
                return
            self.last_simple = payload
        else:
            self.protocol.process_commands(command)
            if self.connected or self.protocol.device_info_queried or self.packet["L"] or self.packet["R"]:
                self.parser.parse_controller_input(self.packet)
            payload = self.protocol.get_report()
            self.last_simple = None
        rate = 60 if self.connected else (15 if self.heard_host else 1)
        self.next_report = time.monotonic() + 1 / rate
        await self.write(b"OUT interrupt " + payload.hex().encode("ascii"))

    async def set_input(self, packet):
        if not self.connected:
            packet = dict(NEUTRAL, L=packet["L"], R=packet["R"])
        if packet != self.packet:
            self.packet = packet
            await self.send_report()

    async def read_input(self, stream):
        stale = False
        while True:
            try:
                line = await asyncio.wait_for(stream.readline(), 4 if stale else 1)
            except asyncio.TimeoutError:
                if stale:
                    raise RuntimeError("Controller input connection timed out.")
                await self.set_input(NEUTRAL)
                stale = True
                continue
            if not line:
                return
            stale = False
            await self.set_input(hid.input_packet(NEUTRAL, json.loads(line)))

    async def guest_line(self, raw):
        line = raw.decode("ascii").strip()
        if line == "READY":
            self.reconnecting = False
            hid.report("pairing")
        elif line == "RECONNECTING":
            self.reconnecting = True
            hid.report("reconnecting")
        elif line.startswith("INFO "):
            print("Switch controller: " + line[5:], file=sys.stderr, flush=True)
        elif line == "LINK":
            self.protocol = nuxbt.ControllerProtocol(nuxbt.PRO_CONTROLLER, self.address)
            self.parser = InputParser(self.protocol)
            self.heard_host = False
            self.last_simple = None
            hid.report("registering")
            # NUXBT sends two ordinary startup reports before waiting for a host command.
            await self.send_report()
            await self.send_report()
        elif line == "CLOSED":
            self.protocol = self.parser = None
            self.next_report = float("inf")
            if self.connected:
                raise RuntimeError("The Switch controller disconnected.")
            hid.report("retrying")
        elif line.startswith("ERROR "):
            raise RuntimeError(line[6:])
        elif self.protocol and line.startswith("IN "):
            _, channel, packet = line.split()
            if channel not in ("control", "interrupt"):
                raise ValueError("Invalid controller channel.")
            data = bytes.fromhex(packet)
            self.heard_host = True
            if len(data) >= 12 and data[:2] == b"\xa2\x01":
                await self.send_report(data.ljust(50, b"\x00"))
                # A registered console can assign a player using cached device info.
                if (not self.connected and self.protocol.player_number and
                        (self.protocol.device_info_queried or self.reconnecting)):
                    await self.write(b"ASSIGNED")
                    self.connected = True
                    hid.report("connected")
                    self.next_report = time.monotonic()

    async def serve_guest(self, guest, sock):
        boot_deadline = time.monotonic() + 70
        while True:
            if guest.returncode is not None or time.monotonic() >= boot_deadline:
                raise RuntimeError("The Bluetooth guest did not start. Check its setup and USB adapter.")
            try:
                reader, self.writer = await asyncio.open_unix_connection(str(sock), limit=8192)
                break
            except (ConnectionRefusedError, FileNotFoundError):
                await asyncio.sleep(.1)
        deadline = boot_deadline
        while True:
            now = time.monotonic()
            if not self.connected and now >= deadline:
                raise RuntimeError("The Switch 2 did not register a controller. Open Change Grip/Order and try again.")
            wake = min(self.next_report, deadline if not self.connected else float("inf"))
            try:
                raw = await asyncio.wait_for(reader.readline(), max(.001, wake - now))
            except asyncio.TimeoutError:
                if self.protocol and time.monotonic() >= self.next_report:
                    await self.send_report()
                continue
            if not raw:
                raise RuntimeError("The Switch controller guest stopped.")
            if raw.strip() == b"READY":
                deadline = time.monotonic() + 250
            await self.guest_line(raw)

    async def close(self, guest):
        try:
            if self.writer:
                self.packet = NEUTRAL
                await self.send_report()
                await self.write(b"STOP")
                await asyncio.wait_for(guest.wait(), .4)
        except (OSError, asyncio.TimeoutError):
            pass
        finally:
            if self.writer:
                self.writer.close()
            if guest.returncode is None:
                try:
                    guest.terminate()
                    await asyncio.wait_for(guest.wait(), 2)
                except asyncio.TimeoutError:
                    guest.kill()
                except ProcessLookupError:
                    pass
            await guest.wait()


async def supervise(command, directory, address, stream):
    # Linux also releases the spare adapter if the outer supervisor must kill us.
    parent = os.getpid()
    prctl = ctypes.CDLL(None, use_errno=True).prctl
    def stop_with_parent():
        if prctl(1, signal.SIGTERM, 0, 0, 0) != 0 or os.getppid() != parent:
            os._exit(1)
    bridge = Bridge(address)
    guest = await asyncio.create_subprocess_exec(*command, stdin=asyncio.subprocess.DEVNULL,
                                                 stdout=sys.stderr, preexec_fn=stop_with_parent)
    tasks = [asyncio.create_task(bridge.read_input(stream)),
             asyncio.create_task(bridge.serve_guest(guest, directory / "input.sock"))]
    try:
        done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for task in done:
            task.result()
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        await bridge.close(guest)


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--hci", type=int, required=True)
    parser.add_argument("--address", required=True)
    args = parser.parse_args()
    if importlib.metadata.version("nuxbt") != hid.NUXBT_VERSION:
        raise RuntimeError("Install the pinned Switch controller input runtime using scripts/setup-switch2.sh.")
    loop = asyncio.get_running_loop()
    task = asyncio.current_task()
    for sig in (signal.SIGTERM, signal.SIGHUP):
        loop.add_signal_handler(sig, task.cancel)
    reader = asyncio.StreamReader(limit=2048)
    pipe, _ = await loop.connect_read_pipe(lambda: asyncio.StreamReaderProtocol(reader), sys.stdin.buffer)
    try:
        with tempfile.TemporaryDirectory(prefix="gs-switch2-") as temp:
            directory = Path(temp)
            address = args.address.upper()
            command = guest_command(args.hci, address, directory, json.loads((RUNTIME / "adapter.json").read_text()))
            await supervise(command, directory, address, reader)
    finally:
        pipe.close()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except (KeyboardInterrupt, asyncio.CancelledError):
        pass
    except Exception as error:
        hid.report("error", str(error) or type(error).__name__)
        sys.exit(1)
