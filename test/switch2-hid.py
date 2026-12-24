"""Run with the optional Switch 2 runtime. Uses two in-memory Bluetooth radios."""

import asyncio
import importlib
import json
import logging
import struct
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

from bumble import core, hci, l2cap, sdp
from bumble.controller import Controller
from bumble.device import Device, DeviceConfiguration
from bumble.link import LocalLink

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
worker = importlib.import_module("switch2-usb")


def virtual_device(link, name, address):
    radio = Controller(name, link=link, public_address=address)
    config = DeviceConfiguration(name=name, classic_enabled=True, le_enabled=False)
    device = Device.from_config_with_hci(config, radio, radio)
    device.host.hci_metadata["driver"] = "none"
    return device


async def early_registration_disconnects():
    pad = virtual_device(LocalLink(), "Pro Controller", "AA:BB:CC:DD:00:01")
    console = worker.Console(pad, "AA:BB:CC:DD:00:01", (1, 2, 3))
    remote = hci.HCI_REMOTE_USER_TERMINATED_CONNECTION_ERROR

    def end(peer, reason=remote, age=1, host_report=False):
        connection = Mock(peer_address=peer)
        console.link_opened(connection)
        if age is not None:
            console.attempts[connection]["opened"] = asyncio.get_running_loop().time() - age
        if host_report:
            console.hid.l2cap_ctrl_channel = SimpleNamespace(connection=connection)
            console.observe("control", bytes([0x71]))
            console.hid.l2cap_ctrl_channel = None
        console.link_closed(connection, reason)
        assert not console.attempts

    with patch.object(worker, "report") as status:
        for _ in range(2):
            end("peer", age=None)   # ACL link only
            end("peer", age=60)     # not an early disconnect
            end("peer", reason=hci.HCI_CONNECTION_TERMINATED_BY_LOCAL_HOST_ERROR)
            end("peer", host_report=True)
        assert not console.registration_failed and console.retry_peer is None
        end("one")
        status.assert_called_with("retrying")
        end("two")
        assert not console.registration_failed
        end("two", host_report=True)  # A genuine host report breaks the sequence.
        end("two")
        assert not console.registration_failed
        end("two")
        try:
            await asyncio.wait_for(console.run(asyncio.StreamReader()), 1)
        except RuntimeError as error:
            assert "closed the connection twice" in str(error)
        else:
            raise AssertionError("Repeated pre-registration disconnects did not stop the session")


async def check():
    link = LocalLink()
    pad = virtual_device(link, "Pro Controller", "AA:BB:CC:DD:00:01")
    host = virtual_device(link, "Test host", "AA:BB:CC:DD:00:02")
    await pad.power_on()
    await host.power_on()
    # A radio supporting two inquiry codes must accept both general and limited discovery.
    writes = []

    async def record(command):
        writes.append((command.op_code, command.parameters))
        return SimpleNamespace(parameters=bytes(4))

    async def supported_count(command):
        assert isinstance(command, hci.HCI_Read_Number_Of_Supported_IAC_Command)
        return SimpleNamespace(num_support_iac=2)

    mock = SimpleNamespace(host=SimpleNamespace(supports_command=lambda _: True),
                           send_sync_command=supported_count, send_sync_command_raw=record,
                           set_connectable=pad.set_connectable, set_discoverable=pad.set_discoverable)
    await worker.enable_pairing_discovery(mock)
    assert writes == [(hci.HCI_WRITE_CURRENT_IAC_LAP_COMMAND, bytes.fromhex("02 33 8b 9e 00 8b 9e"))]
    usb_id = (0x1234, 0x5678, 0x0201)
    console = worker.Console(pad, pad.public_address.to_string(False), usb_id)
    reader = asyncio.StreamReader()
    service = asyncio.create_task(console.run(reader))
    received = asyncio.Queue()

    async def next_matching(predicate):
        while True:
            report = await asyncio.wait_for(received.get(), 2)
            if predicate(report):
                return report

    try:
        connection = await host.connect_classic(pad.public_address)
        async with sdp.Client(connection) as client:
            handles = await client.search_services([core.UUID.from_16_bits(0x1124)])
            assert len(handles) == 1
            attrs = await client.get_attributes(handles[0], [(0x206, 0x206)])
            assert len(attrs[0].value.value[0].value[1].value) > 100
            pnp = await client.search_services([core.BT_PNP_INFORMATION_SERVICE])
            assert len(pnp) == 1 and pnp[0] != handles[0]
            attrs = await client.get_attributes(pnp[0], [(0x0200, 0x0205)])
            assert {a.id: a.value.value for a in attrs} == {
                0x0200: 0x0103, 0x0201: usb_id[0], 0x0202: usb_id[1],
                0x0203: usb_id[2], 0x0204: True, 0x0205: 2,
            }

        control = await connection.create_l2cap_channel(l2cap.ClassicChannelSpec(psm=17))
        opening = asyncio.create_task(connection.create_l2cap_channel(l2cap.ClassicChannelSpec(psm=19)))
        await asyncio.sleep(0)
        # The peer sends its first report as soon as channel negotiation completes.
        channels = host.l2cap_channel_manager.channels[connection.handle].values()
        next(c for c in channels if c.psm == 19).sink = received.put_nowait
        interrupt = await opening
        neutral_simple = bytes.fromhex("a1 3f 00 00 08") + bytes.fromhex("00 80") * 4
        assert await asyncio.wait_for(received.get(), 1) == neutral_simple
        # The console may wait for grip input before requesting any device info.
        buttons = [False] * 17
        for held in (True, False):
            buttons[0] = buttons[4] = buttons[5] = held
            reader.feed_data(json.dumps({"buttons": buttons, "axes": [1] * 4}).encode() + b"\n")
            grip = bytearray(neutral_simple)
            if held:
                grip[2] = 0x30
            assert await asyncio.wait_for(received.get(), 1) == grip
        for command, value in [(0x02, 0), (0x03, 0x30), (0x48, 1), (0x30, 1)]:
            if command == 0x30:
                # Grip selection must work before the console assigns player LEDs.
                buttons = [False] * 17
                buttons[0] = buttons[4] = buttons[5] = True
                reader.feed_data(json.dumps({"buttons": buttons, "axes": [1] * 4}).encode() + b"\n")
                await next_matching(lambda r: r[1] == 0x30 and r[4:7] == bytes([64, 0, 64]))
            output = b"\xa2\x01" + bytes(9) + bytes((command, value))
            if command == 0x03:
                # DATA/Output may also arrive unpadded on the HID control channel.
                control.write(output)
            else:
                interrupt.write(output.ljust(50, b"\0"))
            reply = await next_matching(lambda r: r[:2] == b"\xa1\x21" and r[15] == command)
            assert reply[14] & 0x80
            if command == 0x02:
                assert reply[20:26] == bytes.fromhex("aa bb cc dd 00 01")
        while not console.connected:
            await asyncio.sleep(0.01)

        # Three button bytes in the original Pro Controller's full input report.
        bit_masks = [(4, 0, 0), (8, 0, 0), (1, 0, 0), (2, 0, 0),
                     (0, 0, 64), (64, 0, 0), (0, 0, 128), (128, 0, 0),
                     (0, 1, 0), (0, 2, 0), (0, 8, 0), (0, 4, 0),
                     (0, 0, 2), (0, 0, 1), (0, 0, 8), (0, 0, 4), (0, 16, 0)]
        for index, mask in enumerate(bit_masks):
            buttons = [False] * 17
            buttons[index] = True
            frame = {"buttons": buttons, "axes": [-1, -1, 1, 1]}
            reader.feed_data(json.dumps(frame).encode() + b"\n")
            reply = await next_matching(lambda r: r[1] == 0x30 and r[4:7] == bytes(mask))
        x_left = reply[7] | ((reply[8] & 15) << 8)
        y_left = (reply[8] >> 4) | (reply[9] << 4)
        x_right = reply[10] | ((reply[11] & 15) << 8)
        y_right = (reply[11] >> 4) | (reply[12] << 4)
        neutral = await next_matching(lambda r: r[1] == 0x30 and r[4:7] == bytes(3))
        assert x_left < (neutral[7] | ((neutral[8] & 15) << 8))
        assert y_left > ((neutral[8] >> 4) | (neutral[9] << 4))
        assert x_right > (neutral[10] | ((neutral[11] & 15) << 8))
        assert y_right < ((neutral[11] >> 4) | (neutral[12] << 4))
        # Switching back from standard input acknowledges the subcommand, then uses
        # the descriptor's edge-triggered 0x3F report with unsigned 16-bit axes.
        interrupt.write((b"\xa2\x01" + bytes(9) + b"\x03\x3f").ljust(50, b"\0"))
        await next_matching(lambda r: r[1] == 0x21 and r[15] == 3)
        assert await asyncio.wait_for(received.get(), 1) == neutral_simple
        simple_bits = [(1 << i, 0, 8) for i in range(8)] + [
            (0, 1, 8), (0, 2, 8), (0, 4, 8), (0, 8, 8),
            (0, 0, 0), (0, 0, 4), (0, 0, 6), (0, 0, 2), (0, 16, 8)]
        for i, fields in enumerate(simple_bits):
            buttons = [False] * 17
            buttons[i] = True
            reader.feed_data(json.dumps({"buttons": buttons, "axes": [-1, 1, 1, -1]}).encode() + b"\n")
            assert await asyncio.wait_for(received.get(), 1) == (
                bytes([0xa1, 0x3f, *fields]) + struct.pack("<4H", 0, 65535, 65535, 0))
        reader.feed_eof()
        await asyncio.wait_for(service, 1)
        assert await asyncio.wait_for(received.get(), 1) == neutral_simple
    finally:
        service.cancel()
        await asyncio.gather(service, return_exceptions=True)
        await host.power_off()
        await pad.power_off()


if __name__ == "__main__":
    logging.getLogger("bumble.controller").setLevel(logging.ERROR)
    asyncio.run(early_registration_disconnects())
    asyncio.run(asyncio.wait_for(check(), 10))
    print("Switch 2 virtual HID test passed.")
