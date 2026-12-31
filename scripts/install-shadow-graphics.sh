#!/bin/sh
# Keep VirtualGL local to GuyStation's private displays.
set -eu

cd "$(dirname "$0")/.."
dest=node_modules/.guystation/virtualgl
if [ "$(dpkg --print-architecture)" != amd64 ]; then
    echo "Shadow Launch will use software rendering on this architecture."
    exit 0
fi
version=3.1.5
mkdir -p "$(dirname "$dest")"
work=$(mktemp -d "$dest.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
install_virtualgl_runtime() {
    arch=$1
    directory=$2
    checksum=$3
    if [ -x "$directory/opt/VirtualGL/bin/vglrun" ] && [ -f "$directory/usr/lib/libvglfaker.so" ]; then
        return 0
    fi
    curl -fsSL --retry 2 --max-time 60 -o "$work/virtualgl.deb" \
        "https://github.com/VirtualGL/virtualgl/releases/download/$version/virtualgl_${version}_$arch.deb"
    printf '%s  %s\n' "$checksum" "$work/virtualgl.deb" | sha256sum -c -
    dpkg-deb -x "$work/virtualgl.deb" "$work/runtime"
    chmod 755 "$work/runtime"
    mv -T "$work/runtime" "$directory"
}
install_virtualgl_runtime amd64 "$dest" df3f7788ce41b182a47c0d298e5cd6d2d63579522cb41825970b7726e825485e
install_virtualgl_runtime i386 "$dest-i386" a68148b1b83735252b3597d13c9b97b3d46669e60d9cc76bd6063f179174b374
