import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import zipfile


MEDIA = Path(__file__).resolve().parents[1] / 'scripts' / 'ps1-media.py'


class Ps1MediaTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        self.work = self.base / 'launch'
        self.work.mkdir()

    def prepare(self, image):
        return subprocess.run([sys.executable, str(MEDIA), str(image), str(self.work)],
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE, universal_newlines=True)

    def test_multidisc_upload(self):
        source = self.base / 'Game.zip'
        with zipfile.ZipFile(str(source), 'w') as archive:
            archive.writestr('game/play.m3u', '#EXTM3U\nDisc B.CUE\nDisc A.iso\n')
            archive.writestr('game/Disc B.CUE', 'FILE "tracks/data.bin" BINARY\n TRACK 01 MODE2/2352\n'
                             'FILE "tracks/music.bin" BINARY\n TRACK 02 AUDIO\n')
            archive.writestr('game/Disc B.SBI', b'patch')
            archive.writestr('game/tracks/data.bin', b'data')
            archive.writestr('game/tracks/music.bin', b'audio')
            archive.writestr('game/Disc A.iso', b'next')
        result = self.prepare(source)
        self.assertEqual(result.returncode, 0, result.stderr)
        cue, other = map(Path, json.loads(result.stdout))
        tracks = [cue.parent / line.split('"')[1] for line in cue.read_text().splitlines() if line.startswith('FILE')]
        self.assertEqual([track.read_bytes() for track in tracks], [b'data', b'audio'])
        self.assertEqual(cue.with_suffix('.sbi').read_bytes(), b'patch')
        self.assertEqual(other.read_bytes(), b'next')

    def test_archive_ignores_tracks_and_windows_utilities_as_discs(self):
        source = self.base / 'Game.zip'
        with zipfile.ZipFile(str(source), 'w') as archive:
            archive.writestr('Disc.cue', 'FILE "Disc.bin" BINARY\n')
            archive.writestr('Disc.bin', b'data')
            archive.writestr('utility.exe', b'MZ')
        result = self.prepare(source)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(len(json.loads(result.stdout)), 1)

    def test_missing_track_diagnostic(self):
        cue = self.base / 'Game.cue'
        cue.write_text('FILE "missing.bin" BINARY\n')
        self.assertIn('Missing disc file: missing.bin', self.prepare(cue).stderr)

    def test_standalone_executable(self):
        exe = self.base / 'Homebrew.EXE'
        exe.write_bytes(b'PS-X EXE')
        self.assertEqual(json.loads(self.prepare(exe).stdout), [str(exe)])

    def test_iso_sector_addresses_are_bcd_and_source_is_untouched(self):
        image = self.base / 'Game.iso'
        data = bytearray(76 * 2048)
        data[16 * 2048:16 * 2048 + 7] = b'\x01CD001\x01'
        image.write_bytes(data)
        image.with_suffix('.SBI').write_bytes(b'patch')
        result = self.prepare(image)
        self.assertEqual(result.returncode, 0, result.stderr)
        disc = Path(json.loads(result.stdout)[0])
        self.assertEqual(disc.parent.parent, self.work)
        self.assertEqual(disc.with_suffix('.sbi').read_bytes(), b'patch')
        self.assertEqual(image.read_bytes(), data)
        raw = disc.read_bytes()
        self.assertEqual(len(raw), 76 * 2352)
        for sector, address in [(0, b'\x00\x02\x00'), (16, b'\x00\x02\x16'), (75, b'\x00\x03\x00')]:
            start = sector * 2352
            self.assertEqual(raw[start + 12:start + 16], address + b'\x02')
            self.assertEqual(raw[start + 24:start + 24 + 2048], data[sector * 2048:(sector + 1) * 2048])

    def test_raw_disc_named_iso_needs_no_copy(self):
        image = self.base / 'Game.iso'
        # The file size happens to be a multiple of both sector sizes.
        data = bytearray(128 * 2352)
        data[16 * 2352 + 24:16 * 2352 + 31] = b'\x01CD001\x01'
        image.write_bytes(data)
        self.assertEqual(json.loads(self.prepare(image).stdout), [str(image)])
        self.assertEqual(list(self.work.iterdir()), [])


if __name__ == '__main__':
    unittest.main()
