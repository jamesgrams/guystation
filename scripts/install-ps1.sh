#!/bin/sh
# Build GuyStation's PCSX-Reloaded frontend and plugins from the emulator fork.
set -eu
sudo apt-get -y install --no-install-recommends \
    pcsxr python3 mame-tools wmctrl xdotool \
    build-essential dpkg-dev autoconf automake libtool intltool gettext pkg-config nasm \
    libgtk-3-dev libsdl2-dev libx11-dev libxtst-dev libxv-dev libxrandr-dev libxxf86vm-dev libgl1-mesa-dev zlib1g-dev \
    git ca-certificates patch
build_dir=$(mktemp -d)
trap 'rm -rf -- "$build_dir"' EXIT

git clone --quiet --branch master --single-branch https://github.com/jamesgrams/PCSX-Reloaded.git "$build_dir/source"
sh "$build_dir/source/guystation/build.sh" "$build_dir/bin"

sudo install -d /usr/local/lib/guystation
sudo install -m755 "$build_dir/bin/pcsxr" "$build_dir/bin/libDFInput.so" \
    "$build_dir/bin/libDFXVideo.so" "$build_dir/bin/libpeopsxgl.so" /usr/local/lib/guystation/
