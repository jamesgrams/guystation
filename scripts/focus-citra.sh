#!/bin/sh

# Detached rendering gives the library and the game separate top-level windows.
for window in $(wmctrl -lx | awk 'tolower($3) == "citra-qt.citra" {print $1}'); do
    if xprop -id "$window" _NET_WM_STATE 2>/dev/null | grep -qw _NET_WM_STATE_FULLSCREEN; then
        wmctrl -ia "$window" && exit 0
    fi
done

# The frontend and older Citra builds can have a different class or no fullscreen window.
wmctrl -xa citra-qt.Citra || wmctrl -a Citra
