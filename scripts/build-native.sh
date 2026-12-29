#!/bin/sh
set -eu

out=node_modules/.guystation
mkdir -p "$out"
cc -O2 src/lib/escape-monitor.c -o "$out/escape-monitor.tmp" -lXi -lX11
mv "$out/escape-monitor.tmp" "$out/escape-monitor"
cc -O2 src/lib/launch-transition.c -o "$out/launch-transition.tmp" -lXcomposite -lXext -lX11
mv "$out/launch-transition.tmp" "$out/launch-transition"
cc -O2 src/lib/idle-cursor.c -o "$out/idle-cursor.tmp" -lX11
mv "$out/idle-cursor.tmp" "$out/idle-cursor"
cc -O2 -shared -fPIC src/lib/fceux-display.c -o "$out/libguystation-fceux.so.tmp" -ldl -lX11 -lXinerama -lXrandr
mv "$out/libguystation-fceux.so.tmp" "$out/libguystation-fceux.so"

# Use the headers shipped with the running Node installation.
headers=$(node -p 'require("path").resolve(process.execPath, "../../include/node")')
cc -O2 -shared -fPIC -I"$headers" -I/usr/include/node src/lib/screencast-pointer.c \
    -o "$out/screencast-pointer.node.tmp" -lXtst -lX11
mv "$out/screencast-pointer.node.tmp" "$out/screencast-pointer.node"
