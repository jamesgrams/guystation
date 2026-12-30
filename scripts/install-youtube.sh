#!/bin/sh
# Standalone Linux builds work on Ubuntu 18.04 without replacing Node or Python.
set -eu
if [ "$(uname -m)" != x86_64 ]; then
    echo "GuyStation's bundled YouTube tools require x86-64 Ubuntu." >&2
    exit 1
fi
for tool in curl unzip ffmpeg ffprobe; do
    if ! command -v "$tool" >/dev/null; then
        sudo apt-get install -y --no-install-recommends curl ca-certificates unzip ffmpeg
        break
    fi
done

work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
fetch() {
    curl -fsSL --retry 3 --proto '=https' --proto-redir '=https' -o "$1" "$2"
    echo "$3  $1" | sha256sum -c -
}
fetch yt-dlp https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/yt-dlp_linux \
    57fb976d662123be366065e364f0f4a8924007c2988c7b1ca3b309201333cc7a
fetch deno.zip https://github.com/denoland/deno/releases/download/v2.9.10/deno-x86_64-unknown-linux-gnu.zip \
    8ce63c0f2940d01c56d01c24669876398f2308ace98791f0648e882e09cb2b63
unzip -q deno.zip deno
chmod 755 yt-dlp deno
./yt-dlp --ignore-config --version
./deno --version
sudo install -d /usr/local/lib/guystation
sudo install -m 755 deno yt-dlp /usr/local/lib/guystation/
