"""Keep GuyStation's floating Chrome video visible over its focused fullscreen window."""

import ctypes
import subprocess
import sys


def output(*args):
    return subprocess.check_output(args, universal_newlines=True).strip()


def sync_parent(browser_pid, previous_parent):
    windows = [line.split(None, 4) for line in output("wmctrl", "-lp").splitlines()]
    overlay = next((int(row[0], 16) for row in windows if len(row) == 5 and
                    row[2] == browser_pid and row[4].casefold() == "picture in picture"), None)
    if not overlay:
        return 0

    active = int(output("xdotool", "getactivewindow"))
    if active == overlay:
        return previous_parent
    fullscreen = "_NET_WM_STATE_FULLSCREEN" in output("xprop", "-id", str(active), "_NET_WM_STATE")
    if not fullscreen and not previous_parent:
        return 0

    # Openbox stacks its focused fullscreen window above ordinary always-on-top windows.
    # A transient follows its parent without taking keyboard focus away from the game.
    x11 = ctypes.CDLL("libX11.so.6")
    display_type, window_type = ctypes.c_void_p, ctypes.c_ulong
    x11.XOpenDisplay.argtypes = [ctypes.c_char_p]
    x11.XOpenDisplay.restype = display_type
    x11.XGetTransientForHint.argtypes = [display_type, window_type, ctypes.POINTER(window_type)]
    x11.XSetTransientForHint.argtypes = [display_type, window_type, window_type]
    x11.XCloseDisplay.argtypes = [display_type]
    display = x11.XOpenDisplay(None)
    if not display:
        return 0
    try:
        parent = window_type()
        x11.XGetTransientForHint(display, overlay, ctypes.byref(parent))
        if parent.value and parent.value != previous_parent:
            return 0
        if fullscreen:
            x11.XSetTransientForHint(display, overlay, active)
            return active
        if parent.value:
            subprocess.check_call(["xprop", "-id", str(overlay), "-remove", "WM_TRANSIENT_FOR"])
        return 0
    finally:
        x11.XCloseDisplay(display)


if __name__ == "__main__":
    print(sync_parent(sys.argv[1], int(sys.argv[2])))
