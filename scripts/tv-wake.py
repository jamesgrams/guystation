"""Send a Wake-on-LAN packet to a sleeping TV without relying on ARP."""

import socket
import struct
import sys
import time


def checksum(data):
    # Both the IPv4 header and the fixed-length UDP datagram have even lengths.
    total = sum(word for word, in struct.iter_unpack("!H", data))
    while total >> 16:
        total = (total & 0xffff) + (total >> 16)
    return ~total & 0xffff


def udp_packet(source_ip, target_ip, magic, port):
    addresses = socket.inet_pton(socket.AF_INET, source_ip) + socket.inet_pton(socket.AF_INET, target_ip)
    udp = struct.pack("!HHHH", 46009, port, 8 + len(magic), 0) + magic
    pseudo = addresses + struct.pack("!BBH", 0, socket.IPPROTO_UDP, len(udp))
    udp = udp[:6] + struct.pack("!H", checksum(pseudo + udp) or 0xffff) + magic
    ip = struct.pack("!BBHHHBBH", 0x45, 0, 20 + len(udp), 0, 0, 64, socket.IPPROTO_UDP, 0) + addresses
    ip = ip[:10] + struct.pack("!H", checksum(ip)) + addresses
    return b"\x08\x00" + ip + udp


def wake(interface, source_ip, target_ip, target_mac):
    destination = bytes.fromhex(target_mac.replace(":", ""))
    if len(destination) != 6 or destination[0] & 1 or not any(destination):
        raise ValueError("Expected a unicast TV address")
    magic = b"\xff" * 6 + destination * 16

    # A sleeping Wi-Fi adapter may ignore broadcasts and no longer answer ARP.
    # Deliver to its known MAC directly, without editing the host's neighbor table.
    with socket.socket(socket.AF_PACKET, socket.SOCK_RAW) as sock:
        sock.bind((interface, 0))
        source = sock.getsockname()[4]
        if len(source) != 6:
            raise ValueError("Expected an Ethernet interface")
        # Standby filters differ by model. Use both conventional UDP ports
        # and the native Ethernet Wake-on-LAN frame, all to the saved TV.
        payloads = [udp_packet(source_ip, target_ip, magic, port) for port in (9, 7)]
        payloads.append(b"\x08\x42" + magic)
        for attempt in range(3):
            if attempt:
                time.sleep(1.35)
            for payload in payloads:
                sock.send(destination + source + payload)


if __name__ == "__main__":
    wake(*sys.argv[1:])
