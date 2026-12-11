"""Fullscreen the X11 game window belonging to this GuyStation launch."""

import ctypes
import os
import re
import subprocess
import sys
import time
from collections import namedtuple
from pathlib import Path

Window = namedtuple("Window", "id focused dialog console area fullscreen size_limited")


def output(*args):
    return subprocess.check_output(args, env={**os.environ, "LC_ALL": "C"},
                                   universal_newlines=True, errors="replace").strip()


def allow_dos_resize(window):
    # Mutter caches SDL's fixed dimensions when WM_NORMAL_HINTS is deleted.
    # Publishing a valid, unrestricted set of hints enables managed fullscreen.
    x11 = ctypes.CDLL("libX11.so.6")
    x11.XOpenDisplay.argtypes = [ctypes.c_char_p]
    x11.XOpenDisplay.restype = ctypes.c_void_p
    x11.XAllocSizeHints.restype = ctypes.c_void_p
    x11.XSetWMNormalHints.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_void_p]
    x11.XFree.argtypes = [ctypes.c_void_p]
    x11.XCloseDisplay.argtypes = [ctypes.c_void_p]
    display = x11.XOpenDisplay(None)
    if not display:
        raise RuntimeError("Could not open the DOSBox display")
    try:
        hints = x11.XAllocSizeHints()
        if not hints:
            raise MemoryError("Could not allocate X11 size hints")
        x11.XSetWMNormalHints(display, int(window, 16), hints)
        x11.XFree(hints)
    finally:
        x11.XCloseDisplay(display)


def center_dos_surface(window):
    # SDL 1.2 renders into a child of the managed window and routes mouse input
    # relative to that child. Move the drawable together with its input area.
    for _ in range(12):
        info = output("xwininfo", "-id", window, "-stats", "-children", "-wm")
        if "Fullscreen" in info:
            break
        time.sleep(0.05)
    else:
        return
    width = re.search(r"^\s*Width: (\d+)", info, re.MULTILINE)
    height = re.search(r"^\s*Height: (\d+)", info, re.MULTILINE)
    child = re.search(r"1 child:\s*\n\s*(0x[\da-f]+).*?\s(\d+)x(\d+)([+-]\d+)([+-]\d+)", info)
    if width and height and child:
        xid, cw, ch, x, y = child.groups()
        center = (max(0, (int(width[1]) - int(cw)) // 2), max(0, (int(height[1]) - int(ch)) // 2))
        if (int(x), int(y)) != center:
            subprocess.check_call(["xdotool", "windowmove", xid, str(center[0]), str(center[1])])


def main():
    active_only = "--active" in sys.argv
    dosbox = "--dosbox" in sys.argv
    tag = b"GUYSTATION_GAME_WINDOW=" + os.environ["GUYSTATION_GAME_WINDOW"].encode()
    active = output("xprop", "-root", "_NET_ACTIVE_WINDOW").split()[-1]
    active = int(active, 16) if active.startswith("0x") else 0
    windows = []
    for row in output("wmctrl", "-lpG").splitlines():
        fields = row.split(None, 8)
        if len(fields) < 8:
            continue
        window, pid = fields[0], fields[2]
        focused = int(window, 16) == active
        try:
            if tag not in (Path("/proc") / pid / "environ").read_bytes().split(b"\0"):
                continue
            props = output("xprop", "-id", window, "WM_CLASS", "WM_TRANSIENT_FOR", "WM_NORMAL_HINTS", "_NET_WM_WINDOW_TYPE", "_NET_WM_STATE")
        except (OSError, subprocess.CalledProcessError):
            continue  # A splash or dialog may disappear while X11 is enumerating windows.
        if "_NET_WM_WINDOW_TYPE_SPLASH" in props or "_NET_WM_WINDOW_TYPE_TOOLTIP" in props:
            continue
        if dosbox and fields[-1] == "DOSBox":
            continue  # SDL replaces the startup logo's window when the DOS session opens.
        dialog = "WM_TRANSIENT_FOR(WINDOW)" in props or "_NET_WM_WINDOW_TYPE_DIALOG" in props
        console = '"conhost.exe"' in props.lower() or '"wineconsole.exe"' in props.lower()
        windows.append(Window(window, focused, dialog, console, int(fields[5]) * int(fields[6]),
                              "_NET_WM_STATE_FULLSCREEN" in props, "maximum size:" in props))

    if not windows:
        return 0 if active_only else 1
    focused = next((w for w in windows if w.focused), None)
    if active_only and (not focused or focused.dialog):
        return 0
    # A Wine console launcher may stay open behind the game it started.
    main_window = max(windows, key=lambda w: (not w.dialog, not w.console, w.focused, w.area))
    if not main_window.dialog and not main_window.fullscreen:
        release_size_limit = main_window.size_limited and not dosbox
        if dosbox and main_window.size_limited:
            allow_dos_resize(main_window.id)
        elif release_size_limit:
            # Wine can advertise its windowed size as a hard limit even in fullscreen.
            subprocess.check_call(["xprop", "-id", main_window.id, "-remove", "WM_NORMAL_HINTS"])
        subprocess.check_call(["wmctrl", "-ir", main_window.id, "-b", "add,fullscreen"])
        if release_size_limit:
            # Some games set the limit again while Wine recalculates its menu height.
            for _ in range(10):
                time.sleep(0.05)
                props = output("xprop", "-id", main_window.id, "_NET_WM_STATE", "WM_NORMAL_HINTS")
                if "_NET_WM_STATE_FULLSCREEN" in props and "maximum size:" in props:
                    subprocess.check_call(["xprop", "-id", main_window.id, "-remove", "WM_NORMAL_HINTS"])
                    break
    target = focused if focused and focused.dialog else main_window
    if not target.focused and (not active_only or int(output("xdotool", "getactivewindow")) == active):
        subprocess.check_call(["wmctrl", "-ia", target.id])
    if dosbox:
        center_dos_surface(main_window.id)
    return 0


if __name__ == "__main__":
    sys.exit(main())
