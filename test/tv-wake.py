from pathlib import Path
import runpy
import socket
import struct
import unittest
from unittest.mock import patch


HELPER = Path(__file__).resolve().parents[1] / "scripts" / "tv-wake.py"


class TvWakeTest(unittest.TestCase):
    def assert_checksum(self, data):
        # Including the transmitted checksum, the one's-complement sum is all ones.
        words = struct.iter_unpack("!H", data)
        self.assertEqual(sum(word for word, in words) % 0xffff, 0)

    def test_unicast_wake_frames(self):
        source_ip, target_ip = "192.168.5.10", "192.168.5.60"
        source_mac = bytes.fromhex("020102030405")
        target_mac = "02:AB:CD:00:11:FF"
        destination = bytes.fromhex(target_mac.replace(":", ""))
        with patch("socket.socket") as create_socket, patch("time.sleep"):
            sock = create_socket.return_value
            sock.__enter__.return_value = sock
            sock.getsockname.return_value = ("eth0", 0, 0, 1, source_mac)
            sock.send.side_effect = len
            helper = runpy.run_path(str(HELPER))
            helper["wake"]("eth0", source_ip, target_ip, target_mac)

        create_socket.assert_called_once_with(socket.AF_PACKET, socket.SOCK_RAW)
        sock.bind.assert_called_once_with(("eth0", 0))
        self.assertEqual(sock.send.call_count, 9)
        for index, (args, _) in enumerate(sock.send.call_args_list):
            with self.subTest(frame=index):
                frame, = args
                if index % 3 == 2:
                    self.assertEqual(frame, destination + source_mac + b"\x08\x42" + b"\xff" * 6 + destination * 16)
                    continue
                self.assertEqual(frame[:14], destination + source_mac + b"\x08\x00")
                ip = frame[14:]
                self.assertEqual(ip[0] >> 4, 4)
                header_size = (ip[0] & 0x0f) * 4
                self.assertGreaterEqual(header_size, 20)
                self.assertEqual(struct.unpack_from("!H", ip, 2)[0], len(ip))
                self.assertEqual(ip[9], socket.IPPROTO_UDP)
                self.assertEqual(ip[12:16], socket.inet_aton(source_ip))
                self.assertEqual(ip[16:20], socket.inet_aton(target_ip))
                self.assert_checksum(ip[:header_size])

                udp = ip[header_size:]
                _, port, length, checksum = struct.unpack_from("!HHHH", udp)
                self.assertEqual(port, (9, 7)[index % 3])
                self.assertEqual(length, len(udp))
                self.assertNotEqual(checksum, 0)
                pseudo_header = ip[12:20] + struct.pack("!BBH", 0, socket.IPPROTO_UDP, length)
                self.assert_checksum(pseudo_header + udp)
                self.assertEqual(udp[8:], b"\xff" * 6 + destination * 16)


if __name__ == "__main__":
    unittest.main()
