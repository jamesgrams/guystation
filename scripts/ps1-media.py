"""Prepare PS1 disc images in the launch directory supplied by GuyStation."""
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import zipfile


IMAGES = {'.iso', '.img', '.bin', '.pbp', '.chd', '.cue', '.exe'}
TRACK = re.compile(r'^(\s*FILE\s+)(?:"([^"]+)"|(\S+))(\s+.+)$', re.I)


def companion(descriptor, name, root):
    parts = Path(name.replace('\\', '/'))
    candidate = (descriptor.parent / parts).resolve()
    if parts.is_absolute() or (candidate != root and root not in candidate.parents):
        raise ValueError('Disc files must be inside the game folder: ' + name)
    if not candidate.is_file():
        raise ValueError('Missing disc file: ' + name + '. Include the descriptor and all tracks in one ZIP.')
    return candidate


def read_lines(path):
    data = path.read_bytes()
    try:
        return data.decode('utf-8-sig').splitlines()
    except UnicodeDecodeError:
        return data.decode('cp1252').splitlines()


def tracks(cue, root):
    for line in read_lines(cue):
        match = TRACK.match(line)
        yield line, match, companion(cue, match[2] or match[3], root) if match else None


def is_psx_exe(path):
    with path.open('rb') as source:
        return source.read(8) == b'PS-X EXE'


def link_subchannels(image, disc, root):
    for sidecar in image.parent.iterdir():
        extension = sidecar.suffix.lower()
        if extension in ('.sbi', '.sub') and sidecar.stem.lower() == image.stem.lower():
            (disc / ('disc' + extension)).symlink_to(companion(image, sidecar.name, root))


def prepare_iso(image, disc, root):
    # PCSX-R's 2048-byte reader returns binary sector timestamps. Games that
    # check the BCD timestamps can repeatedly seek the same sector at boot.
    # Only expand a cooked ISO 9660 image, never a raw dump named .iso.
    size = image.stat().st_size
    if size % 2048:
        return image
    with image.open('rb', buffering=1024 * 1024) as source:
        source.seek(16 * 2048)
        if source.read(7) != b'\x01CD001\x01':
            return image
        source.seek(0)
        sectors = size // 2048
        if sectors + 150 > 100 * 60 * 75:
            raise ValueError('Invalid PS1 disc size: ' + image.name)
        required = sectors * 2352
        if shutil.disk_usage(disc.parent).free < required:
            raise ValueError('Not enough temporary space for the PS1 disc ({} MiB needed).'.format(
                (required + 1048575) // 1048576))
        disc.mkdir()
        link_subchannels(image, disc, root)
        target = disc / 'disc.bin'
        # The emulator reads the Mode 2 data payload and ignores the trailing
        # error-correction bytes. This copy only lives in the launch directory.
        sync = b'\0' + b'\xff' * 10 + b'\0'
        subheader = b'\0\0\x08\0' * 2
        padding = bytes(280)
        bcd = [(n // 10) * 16 + n % 10 for n in range(100)]
        with target.open('xb', buffering=1024 * 1024) as raw:
            for sector in range(150, sectors + 150):
                data = source.read(2048)
                if len(data) != 2048:
                    raise ValueError('Incomplete PS1 disc: ' + image.name)
                minute, frame = divmod(sector, 75 * 60)
                second, frame = divmod(frame, 75)
                header = bytes((bcd[minute], bcd[second], bcd[frame], 2))
                raw.write(sync + header + subheader + data + padding)
        return target


def playable_images(files, root):
    playlists = [f for f in files if f.suffix.lower() == '.m3u']
    if len(playlists) > 1:
        raise ValueError('Include one M3U playlist per game.')
    if playlists:
        playlist = playlists[0]
        return [companion(playlist, line.strip(), root) for line in read_lines(playlist)
                if line.strip() and not line.lstrip().startswith('#')]
    images = [f for f in files if f.suffix.lower() in IMAGES
              and (f.suffix.lower() != '.exe' or is_psx_exe(f))]
    referenced = {track for cue in images if cue.suffix.lower() == '.cue'
                  for _, _, track in tracks(cue, root) if track}
    return sorted(set(images) - referenced)


def prepare(source, work):
    root = source.parent
    if source.suffix.lower() == '.zip':
        root = work / 'archive'
        root.mkdir()
        with zipfile.ZipFile(str(source)) as archive:
            for info in archive.infolist():
                member = Path(info.filename)
                if member.is_absolute() or '..' in member.parts:
                    raise ValueError('Invalid path in the disc archive.')
                if '__MACOSX' not in member.parts:
                    archive.extract(info, str(root))
        files = [p for p in root.rglob('*') if p.is_file() and not p.name.startswith('.')]
    else:
        files = [source]
    images = playable_images(files, root)
    if not images:
        raise ValueError('No PS1 disc image found.')
    result = []
    for index, image in enumerate(images):
        kind = image.suffix.lower()
        if kind not in IMAGES or (kind == '.exe' and not is_psx_exe(image)):
            raise ValueError('Unsupported PS1 image: ' + image.name)
        if kind == '.cue':
            # PCSX-Reloaded resolves CUE tracks next to the sheet.
            # Use short ASCII aliases so nested folders, spaces and legacy encodings work.
            disc = work / str(index)
            disc.mkdir()
            lines = []
            for line, match, track in tracks(image, root):
                if track:
                    alias = 'track-{}{}'.format(len(lines), track.suffix)
                    (disc / alias).symlink_to(track)
                    line = 'FILE "' + alias + '"' + match[4]
                lines.append(line)
            if not any(TRACK.match(line) for line in lines):
                raise ValueError('No tracks listed in ' + image.name)
            link_subchannels(image, disc, root)
            image = disc / 'disc.cue'
            image.write_text('\n'.join(lines) + '\n', encoding='utf-8')
        elif kind in ('.iso', '.img', '.bin'):
            image = prepare_iso(image, work / str(index), root)
        elif kind == '.chd':
            tool = shutil.which('chdman')
            if not tool:
                raise ValueError('Install mame-tools for the chdman disc converter.')
            disc = work / str(index)
            disc.mkdir()
            subprocess.run([tool, 'extractcd', '-i', str(image), '-o', 'disc.cue', '-ob', 'track.bin'],
                           cwd=str(disc), stdout=subprocess.DEVNULL, check=True)
            image = disc / 'disc.cue'
        if '\n' in str(image):
            raise ValueError('Disc paths cannot contain line breaks.')
        result.append(str(image))
    if len(result) > 1 and any(Path(p).suffix.lower() == '.exe' for p in result):
        raise ValueError('Boot a standalone PS-X EXE separately from a disc set.')
    return result


if __name__ == '__main__':
    try:
        print(json.dumps(prepare(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())))
    except (OSError, ValueError, zipfile.BadZipFile, subprocess.CalledProcessError) as error:
        sys.exit('Could not open PS1 game: ' + str(error))
