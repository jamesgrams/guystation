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


if __name__ == '__main__':
    unittest.main()
