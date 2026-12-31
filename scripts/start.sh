#!/bin/sh
set -eu

# npm 6 can skip the project's install script during a root-owned update.
helpers=node_modules/.guystation
if [ ! -x "$helpers/escape-monitor" ] || [ src/lib/escape-monitor.c -nt "$helpers/escape-monitor" ] ||
    [ scripts/indexed-display.c -nt "$helpers/indexed-display" ] ||
    [ ! -f "$helpers/screencast-pointer.node" ] || [ src/lib/screencast-pointer.c -nt "$helpers/screencast-pointer.node" ]; then
    sh scripts/build-native.sh
fi

headless=false
for arg do
    if [ "$arg" = "--headless" ]; then headless=true; fi
done

if [ "$headless" = false ] && [ -n "${DISPLAY:-}" ] &&
    xrandr --current 2>/dev/null | grep -Eq ' connected (primary )?[0-9]+x[0-9]+[+-][0-9]+[+-][0-9]+'; then
    exec node src/index.js "$@"
fi

for cmd in Xvfb xvfb-run xauth xrandr openbox wmctrl pulseaudio pactl dbus-run-session; do
    if ! command -v "$cmd" >/dev/null; then
        echo "Headless startup requires $cmd. See 'Screen sharing without a monitor' in README.md." >&2
        exit 1
    fi
done

echo "Starting GuyStation on a 1280x720 virtual display with software rendering."
if [ "$headless" = false ]; then set -- "$@" --headless; fi
exec xvfb-run -a -s '-screen 0 1280x720x24 -noreset' dbus-run-session -- sh scripts/headless-session.sh "$@"
