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
if cc -O2 scripts/indexed-display.c -o "$out/indexed-display.tmp" -lSDL2 -lXtst -lXfixes -lX11; then
    mv "$out/indexed-display.tmp" "$out/indexed-display"
else
    echo "Install libsdl2-dev, libxtst-dev and libxfixes-dev for scaling older Windows games." >&2
fi
cc -O2 -shared -fPIC src/lib/fceux-display.c -o "$out/libguystation-fceux.so.tmp" -ldl -lX11 -lXinerama -lXrandr
mv "$out/libguystation-fceux.so.tmp" "$out/libguystation-fceux.so"

# Wine starts both 64-bit and 32-bit processes for legacy InstallShield CDs.
# The dynamic loader selects the correct library through its $LIB token.
if [ "$(uname -m)" = x86_64 ]; then
    for arch in x86_64 i386; do
        bits=64
        if [ "$arch" = i386 ]; then bits=32; fi
        dest="$out/lib/$arch-linux-gnu"
        mkdir -p "$dest"
        if cc -m"$bits" -O2 -shared -fPIC src/lib/installer-memory.c -o "$dest/installer-memory.so.tmp" -ldl; then
            mv "$dest/installer-memory.so.tmp" "$dest/installer-memory.so"
        else
            echo "Install gcc-multilib for $bits-bit InstallShield compatibility." >&2
        fi
    done
fi

# Use the headers shipped with the running Node installation.
headers=$(node -p 'require("path").resolve(process.execPath, "../../include/node")')
cc -O2 -shared -fPIC -I"$headers" -I/usr/include/node src/lib/screencast-pointer.c \
    -o "$out/screencast-pointer.node.tmp" -lXtst -lX11
mv "$out/screencast-pointer.node.tmp" "$out/screencast-pointer.node"
