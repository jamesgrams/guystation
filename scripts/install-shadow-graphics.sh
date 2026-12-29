#!/bin/sh
# Keep VirtualGL local to Shadow Launch. No system package or X11 setup is needed.
set -eu

cd "$(dirname "$0")/.."
dest=node_modules/.guystation/virtualgl
if [ "$(dpkg --print-architecture)" != amd64 ]; then
    echo "Shadow Launch will use software rendering on this architecture."
    exit 0
fi
if [ -x "$dest/opt/VirtualGL/bin/vglrun" ] && [ -f "$dest/usr/lib/libvglfaker.so" ]; then
    exit 0
fi

version=3.1.5
checksum=df3f7788ce41b182a47c0d298e5cd6d2d63579522cb41825970b7726e825485e
mkdir -p "$(dirname "$dest")"
work=$(mktemp -d "$dest.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
curl -fsSL --retry 2 --max-time 60 -o "$work/virtualgl.deb" \
    "https://github.com/VirtualGL/virtualgl/releases/download/$version/virtualgl_${version}_amd64.deb"
printf '%s  %s\n' "$checksum" "$work/virtualgl.deb" | sha256sum -c -
dpkg-deb -x "$work/virtualgl.deb" "$work/runtime"
chmod 755 "$work/runtime"
mv -T "$work/runtime" "$dest"
