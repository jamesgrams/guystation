"""Supply GuyStation's audio default when a PPSSPP profile has no buffer size."""
import os
from pathlib import Path
import re
import stat
import tempfile


def configure(path):
    path = path.resolve()
    try:
        with path.open("rb") as src:
            original = src.read()
            metadata = os.fstat(src.fileno())
    except FileNotFoundError:
        original = b""
        metadata = None

    # PPSSPP reads the first matching section, case-insensitively. Keep its
    # comments, other settings, byte order mark and line endings as written.
    newline = b"\r\n" if b"\r\n" in original else b"\n"
    header = re.search(br"(?im)^(?:\xef\xbb\xbf)?\[Sound\][^\n]*(?:\n|$)", original)
    if header:
        tail = original[header.end():]
        section = re.split(br"(?m)^\[[^\]\r\n]*\]", tail, maxsplit=1)[0]
        if re.search(br"(?im)^[ \t]*AudioBufferSize[ \t]*=", section):
            return
        prefix = original[:header.end()]
    else:
        prefix, tail = original, b""
    if prefix and not prefix.endswith(b"\n"):
        prefix += newline
    if not header:
        prefix += b"[Sound]" + newline

    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=str(path.parent)) as scratch:
        temporary = Path(scratch) / "ppsspp.ini"
        with temporary.open("wb") as out:
            out.write(prefix + b"AudioBufferSize = 4096" + newline + tail)
            if os.geteuid() == 0:
                owner = metadata or path.parent.stat()
                os.fchown(out.fileno(), owner.st_uid, owner.st_gid)
            if metadata:
                os.fchmod(out.fileno(), stat.S_IMODE(metadata.st_mode))
        os.replace(str(temporary), str(path))


if __name__ == "__main__":
    config = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config")
    configure(config / "ppsspp/PSP/SYSTEM/ppsspp.ini")
