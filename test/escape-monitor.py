"""Exercise the passive Escape monitor on a private display, including a game grab."""
import ctypes as c
import os
from pathlib import Path
from select import select
import subprocess as sp
import tempfile


def check(helper):
    x = c.CDLL("libX11.so.6")
    x.XOpenDisplay.restype = c.c_void_p
    display = c.c_void_p(x.XOpenDisplay(None))
    assert display
    root = x.XDefaultRootWindow(display)
    with sp.Popen([helper], stdin=sp.PIPE, stdout=sp.PIPE, bufsize=0) as monitor:
        def expect(transitions):
            for expected in transitions:
                assert select([monitor.stdout], [], [], 2)[0], "Missing Escape transition"
                assert monitor.stdout.read(1) == bytes([expected])
            assert not select([monitor.stdout], [], [], .05)[0], "Unexpected extra transition"

        try:
            # Establish readiness with an XTEST press instead of a startup sleep.
            for _ in range(30):
                sp.check_call(["xdotool", "key", "Escape"])
                if select([monitor.stdout], [], [], .05)[0]:
                    break
            expect([1, 0])
            sp.check_call(["xdotool", "key", "a", "key", "Return", "key", "F1"])
            expect([])

            # A focused game can receive and grab Escape itself. GuyStation
            # should still see its two edges, even with auto-repeat enabled.
            sp.check_call(["xset", "r", "rate", "100", "25"])
            assert x.XGrabKeyboard(display, root, False, 1, 1, 0) == 0
            sp.check_call(["xdotool", "keydown", "Escape", "sleep", ".45", "keyup", "Escape"])
            expect([1, 0])
            event = (c.c_long * 24)()
            assert x.XCheckMaskEvent(display, 1, event), "Game lost its Escape press"
            assert x.XCheckMaskEvent(display, 2, event), "Game lost its Escape release"
            x.XUngrabKeyboard(display, 0)
            x.XSync(display, False)
            sp.check_call(["xdotool", "key", "--repeat", "2", "--delay", "50", "Escape"])
            expect([1, 0, 1, 0])
        finally:
            monitor.stdin.close()
            try:
                assert monitor.wait(timeout=2) == 0, "Monitor did not exit cleanly"
            finally:
                if monitor.poll() is None:
                    monitor.kill()
            x.XCloseDisplay(display)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        helper = os.path.join(tmp, "escape-monitor")
        source = Path(__file__).resolve().parents[1] / "src/lib/escape-monitor.c"
        sp.check_call(["cc", "-O2", "-Wall", "-Wextra", "-Werror", str(source), "-o", helper, "-lXi", "-lX11"])
        with sp.Popen(["Xvfb", "-displayfd", "1", "-screen", "0", "640x480x24", "-nolisten", "tcp"],
                      stdout=sp.PIPE, stderr=sp.PIPE) as server:
            try:
                assert select([server.stdout], [], [], 3)[0], "Xvfb did not start"
                number = server.stdout.readline()
                if not number:
                    raise RuntimeError(server.stderr.read().decode())
                os.environ["DISPLAY"] = ":" + str(int(number))
                check(helper)
            finally:
                server.terminate()
    print("X11 Escape monitor checks passed")
