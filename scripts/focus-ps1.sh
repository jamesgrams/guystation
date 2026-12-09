#!/bin/sh
set -eu

# Include minimized windows so that resuming a game can unminimize it.
window=$(xdotool search --name '^PCSXR - GuyStation PS1$' | head -n 1)
[ -n "$window" ]
wmctrl -ir "$window" -b add,fullscreen
timeout 2 xdotool windowactivate --sync "$window"
xdotool windowfocus "$window"
