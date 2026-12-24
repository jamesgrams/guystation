#!/usr/bin/env python3
"""Apply GuyStation's three local Steam controller preferences between client sessions."""
import fcntl
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import tempfile


ROOT = (b"userlocalconfigstore",)
SYSTEM = ROOT + (b"system",)
SETTINGS = {ROOT: (b"Controller_CheckGuideButton",),
            SYSTEM: (b"ControllerConnectNotificationToast", b"ControllerConnectNotificationSound")}
TOKEN = re.compile(rb'//[^\r\n]*|"(?:\\.|[^"\\])*"|[{}]|[^\s{}"]+|\S', re.DOTALL)


def controller_settings(data):
    # Only splice the affected values. Steam's other VDF fields can contain
    # escaped paths, multi-line strings, duplicate names and arbitrary bytes.
    scope, key, openings, found, edits = (), None, {}, set(), []
    for token in TOKEN.finditer(data):
        value = token.group()
        if value.startswith(b"//"):
            continue
        if value == b"{":
            if key is None:
                raise ValueError("unexpected object")
            if key in (setting.lower() for setting in SETTINGS.get(scope, ())):
                raise ValueError("expected a controller setting value")
            scope += (key,)
            if scope in SETTINGS:
                if scope in openings:
                    raise ValueError("ambiguous settings section")
                openings[scope] = token.end()
            key = None
        elif value == b"}":
            if key is not None or not scope:
                raise ValueError("unexpected end of object")
            scope = scope[:-1]
        else:
            if value == b'"':
                raise ValueError("unterminated string")
            name = (value[1:-1] if value.startswith(b'"') else value).lower()
            if key is None:
                key = name
                continue
            if key in (setting.lower() for setting in SETTINGS.get(scope, ())):
                found.add((scope, key))
                if name != b"0":
                    edits.append((token.start(), token.end(), b'"0"'))
            elif scope + (key,) in SETTINGS:
                raise ValueError("expected settings section")
            key = None
    if scope or key is not None or ROOT not in openings:
        raise ValueError("invalid localconfig.vdf")
    newline = b"\r\n" if b"\r\n" in data else b"\n"
    for section, keys in SETTINGS.items():
        lines = [b"\t" * len(section) + b'"' + k + b'"\t\t"0"'
                 for k in keys if (section, k.lower()) not in found]
        if not lines:
            continue
        if section not in openings:
            lines = [b'\t"system"', b'\t{'] + lines + [b'\t}']
        offset = openings.get(section, openings[ROOT])
        edits.append((offset, offset, newline + newline.join(lines)))
    for start, end, replacement in sorted(edits, reverse=True):
        data = data[:start] + replacement + data[end:]
    return data


def steam_running():
    status = subprocess.run(["pgrep", "-u", str(os.getuid()), "-x", "steam"],
                            stdout=subprocess.DEVNULL).returncode
    if status not in (0, 1):
        raise RuntimeError("could not check whether Steam is running")
    return status == 0


def configure(file):
    # Serialize GuyStation launches on the parent directory across atomic renames.
    directory = os.open(str(file.parent), os.O_RDONLY | os.O_DIRECTORY)
    try:
        fcntl.flock(directory, fcntl.LOCK_EX)
        before = file.lstat()
        if not stat.S_ISREG(before.st_mode) or before.st_uid != os.getuid():
            raise ValueError("expected a regular file owned by the desktop user")
        data = file.read_bytes()
        updated = controller_settings(data)
        if updated == data:
            return True
        if steam_running():
            return False
        with tempfile.NamedTemporaryFile(dir=str(file.parent), delete=False) as tmp:
            try:
                tmp.write(updated)
                tmp.flush()
                if os.fstat(tmp.fileno()).st_gid != before.st_gid:
                    os.fchown(tmp.fileno(), -1, before.st_gid)
                os.fchmod(tmp.fileno(), stat.S_IMODE(before.st_mode))
                os.fsync(tmp.fileno())
                current = file.lstat()
                if (before.st_ino, before.st_mtime_ns, before.st_size) != (
                        current.st_ino, current.st_mtime_ns, current.st_size):
                    raise RuntimeError("settings changed during update")
                if steam_running():
                    return False
                os.replace(tmp.name, str(file))
            finally:
                if os.path.exists(tmp.name):
                    os.unlink(tmp.name)
        return True
    finally:
        os.close(directory)


def main(setup=False):
    if os.getuid() == 0:
        sys.exit("Apply Steam preferences as the desktop user.")
    if steam_running():
        if setup:
            print("Steam is running. Choose Steam > Exit. GuyStation will apply the controller settings "
                  "the next time it starts Steam.")
        return
    roots = (".local/share/Steam", ".steam/steam", ".steam/root", "snap/steam/common/.local/share/Steam")
    seen = set()
    deferred = False
    failed = False
    for root in roots:
        for file in (Path.home() / root / "userdata").glob("*/config/localconfig.vdf"):
            if not file.parent.parent.name.isdigit() or file.parent.resolve() in seen:
                continue
            seen.add(file.parent.resolve())
            try:
                if not configure(file):
                    deferred = True
            except (OSError, RuntimeError, ValueError) as error:
                failed = True
                print("Could not apply Steam controller preferences in {}: {}".format(file, error), file=sys.stderr)
    if setup:
        if not seen:
            print("Sign in to Steam, then choose Steam > Exit. GuyStation will apply the controller settings "
                  "the next time it starts Steam.")
        elif deferred:
            print("Steam opened during setup. Choose Steam > Exit for GuyStation to apply the remaining settings "
                  "on its next Steam launch.")
        elif not failed:
            print("Steam controller connection and disconnection pop-ups, their sounds, and Guide button focus are off.")


if __name__ == "__main__":
    main(setup="--setup" in sys.argv[1:])
