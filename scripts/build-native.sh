#!/bin/sh
set -eu

out=node_modules/.guystation
mkdir -p "$out"
cc -O2 -shared -fPIC src/lib/fceux-display.c -o "$out/libguystation-fceux.so" -ldl -lX11 -lXinerama -lXrandr

# Use the headers shipped with the running Node installation.
headers=$(node -p 'require("path").resolve(process.execPath, "../../include/node")')
cc -O2 -shared -fPIC -I"$headers" -I/usr/include/node src/lib/screencast-pointer.c \
    -o "$out/screencast-pointer.node.tmp" -lXtst -lX11
mv "$out/screencast-pointer.node.tmp" "$out/screencast-pointer.node"
