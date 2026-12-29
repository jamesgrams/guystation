"""Run with python3 test/launch-transition.py after sh scripts/build-native.sh."""

import ctypes as c
import os
from contextlib import contextmanager
from pathlib import Path
from select import select
import subprocess as sp
import tempfile
import time


HELPER = Path(__file__).resolve().parents[1] / "node_modules/.guystation/launch-transition"
MENU, BLANK, GAME = 0x264D73, 0, 0xE98715


@contextmanager
def child(*args, **options):
    with sp.Popen(args, stdin=sp.PIPE, stdout=sp.PIPE, **options) as process:
        try:
            yield process
        finally:
            if process.poll() is None:
                process.terminate()
                process.wait(timeout=2)


def until(condition, message):
    deadline = time.monotonic() + 2
    while not condition():
        if time.monotonic() >= deadline:
            raise AssertionError(message)
        time.sleep(.01)


def check():
    # Only open X after Xvfb has allocated and reported a private display.
    x = c.CDLL("libX11.so.6")
    x.XOpenDisplay.restype = x.XGetImage.restype = c.c_void_p
    d = c.c_void_p(x.XOpenDisplay(None))
    assert d
    root = x.XDefaultRootWindow(d)
    pid = os.getpid()

    def atom(name):
        return x.XInternAtom(d, name, False)

    def focused():
        window, revert = c.c_ulong(), c.c_int()
        x.XGetInputFocus(d, c.byref(window), c.byref(revert))
        return window.value

    def pixel(xpos=320, ypos=240):
        # Read the displayed frame, not a backing store hidden by the cover.
        image = c.c_void_p(x.XGetImage(d, root, xpos, ypos, 1, 1, -1, 2))
        assert image
        color = x.XGetPixel(image, 0, 0)
        x.XDestroyImage(image)
        return color

    @contextmanager
    def window(title, color, transient=None, composite=False, renderer=False):
        w = x.XCreateSimpleWindow(d, root, 0, 0, 320 if renderer else 640, 240 if renderer else 480, 0, 0, color)
        if composite:
            c.CDLL("libXcomposite.so.1").XCompositeRedirectWindow(d, w, 0)
        x.XStoreName(d, w, title)
        owner = pid if title.endswith(b" - Chromium") else os.getppid()
        x.XChangeProperty(d, w, atom(b"_NET_WM_PID"), atom(b"CARDINAL"), 32, 0,
                          c.byref(c.c_ulong(owner)), 1)
        if renderer:
            x.XChangeProperty(d, w, atom(b"WM_WINDOW_ROLE"), atom(b"STRING"), 8, 0, b"renderer", 8)
        elif transient:
            x.XSetTransientForHint(d, w, transient)
        else:
            x.XChangeProperty(d, w, atom(b"_NET_WM_STATE"), atom(b"ATOM"), 32, 0,
                              c.byref(c.c_ulong(atom(b"_NET_WM_STATE_FULLSCREEN"))), 1)
        x.XMapWindow(d, w)
        try:
            until(lambda: focused() == w, "Window did not get focus: %r" % title)
            yield w
        finally:
            x.XDestroyWindow(d, w)
            x.XSync(d, False)

    with window(b"GuyStation - Chromium", MENU) as menu:
        until(lambda: pixel() == MENU, "Menu never painted")

        @contextmanager
        def transition(*mode):
            until(lambda: focused() == menu and pixel() == MENU, "Menu not restored")
            with child(HELPER, str(pid), *mode) as launch:
                assert select([launch.stdout], [], [], 1)[0]
                assert launch.stdout.readline() == b"ready\n"
                assert focused() == menu, "Transition stole focus"
                yield launch

        with child(HELPER, str(pid + 1)) as wrong:
            assert wrong.wait(timeout=1) != 0 and not wrong.stdout.read()
        x.XStoreName(d, menu, b"Unrelated tab - Chromium")
        x.XSync(d, False)
        with child(HELPER, str(pid)) as wrong:
            assert wrong.wait(timeout=1) != 0 and not wrong.stdout.read()
        x.XStoreName(d, menu, b"GuyStation - Chromium")

        with transition() as launch, window(b"Game", BLANK) as game:
            time.sleep(.06)
            assert focused() == game and pixel() == MENU, "Blank game exposed"
            x.XSetWindowBackground(d, game, GAME)
            x.XClearWindow(d, game)
            x.XSync(d, False)
            assert launch.wait(timeout=1) == 0
            assert focused() == game and pixel() == GAME, "Game was not revealed"

        # With a backing pixmap the helper can distinguish a slow first frame
        # from a fullscreen window that has finished resizing.
        manager = atom(b"_NET_WM_CM_S0")
        x.XSetSelectionOwner(d, manager, menu, 0)
        x.XSync(d, False)
        with transition() as launch, window(b"Slow game", 0xffffff, composite=True) as game:
            time.sleep(.45)
            assert launch.poll() is None and pixel() == MENU, "White startup window exposed"
            x.XSetWindowBackground(d, game, GAME)
            x.XClearWindow(d, game)
            x.XSync(d, False)
            assert launch.wait(timeout=.5) == 0 and pixel() == GAME
        x.XSetSelectionOwner(d, manager, 0, 0)

        # Dolphin maps a small renderer, remaps it fullscreen, then paints.
        # Xvfb has no compositor; the helper itself keeps the pixels available.
        with transition("dolphin") as launch, window(b"Dolphin", BLANK, renderer=True) as game:
            time.sleep(.8)
            assert launch.poll() is None and pixel() == MENU, "Small renderer exposed"
            sp.run(["wmctrl", "-ir", hex(game), "-b", "add,fullscreen"], check=True)
            time.sleep(.5)
            assert launch.poll() is None and pixel() == MENU, "Fullscreen black frame exposed"
            # Some title screens have only a small logo below the midpoint.
            x.XCreateGC.restype = c.c_void_p
            brush = c.c_void_p(x.XCreateGC(d, game, 0, None))
            x.XSetForeground(d, brush, GAME)
            x.XFillRectangle(d, game, brush, 350, 340, 100, 40)
            x.XFreeGC(d, brush)
            x.XSync(d, False)
            assert launch.wait(timeout=.8) == 0 and focused() == game
            assert pixel(375, 350) == GAME, "Dolphin logo was not revealed"

        with transition("browser") as launch, window(b"Video - Chromium", GAME) as video:
            time.sleep(.4)  # A native fullscreen game would have been revealed.
            assert focused() == video and pixel() == MENU
            launch.stdin.close()
            assert launch.wait(timeout=.5) == 0
            assert focused() == video and pixel() == GAME

        with transition() as launch, window(b"Error", GAME, transient=menu):
            assert launch.wait(timeout=.5) == 0, "Launch dialog stayed covered"

        with transition() as launch:
            started = time.monotonic()
            assert launch.wait(timeout=3.5) == 0
            assert time.monotonic() - started > 2, "Timeout fired prematurely"
            assert focused() == menu and pixel() == MENU
    x.XCloseDisplay(d)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as home, child(
            "Xvfb", "-displayfd", "1", "-nolisten", "tcp", "-screen", "0", "640x480x24",
            stderr=sp.PIPE) as server:
        assert select([server.stdout], [], [], 3)[0]
        line = server.stdout.readline()
        if not line:
            raise RuntimeError(server.stderr.read().decode())
        display = int(line)
        os.environ.update(DISPLAY=":%d" % display, HOME=home, XDG_CONFIG_HOME=home)
        ready = Path(home) / "ready"
        with child("openbox", "--sm-disable", "--startup", 'touch "' + str(ready) + '"'):
            until(ready.exists, "Openbox did not start")
            check()
    print("Launch transition checks passed")
