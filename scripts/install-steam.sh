#!/bin/bash
# Install Steam and configure the desktop user's Steam controller preferences.
set -eu

native_steam_installed() {
    [[ -x /usr/bin/steam || -x /usr/games/steam ]]
}

snapd_ready() {
    local version
    version=$(LC_ALL=C snap version | awk '$1 == "snapd" {print $2}')
    [[ $version == [0-9]* ]] && dpkg --compare-versions "$version" ge 2.62
}

install_snap() {
    if ! command -v snap >/dev/null; then
        sudo apt-get -y install snapd
    fi
    if snap list steam >/dev/null 2>&1; then return; fi

    sudo snap wait system seed.loaded
    if ! snapd_ready; then
        # Bionic's apt package can bootstrap a newer daemon from the Snap Store.
        if snap list snapd >/dev/null 2>&1; then
            sudo snap refresh snapd
        else
            sudo snap install snapd --stable
        fi
        local attempt
        for attempt in {1..20}; do
            if snapd_ready; then break; fi
            sleep 1
        done
        if ! snapd_ready; then
            echo 'Steam requires snapd 2.62 or later. Check snap version and rerun this installer.' >&2
            return 1
        fi
    fi
    sudo snap install steam --stable
}

prepare_legacy_snap() (
    local client=$1 snap_dir=$2 kernel work runtime archive
    kernel=$(uname -r)
    dpkg --compare-versions "${kernel%%-*}" lt 5.6 || return 0
    grep -qx 'base: core26' "$snap_dir/meta/snap.yaml" || return 0
    umask 077
    mkdir -p -- "$client"
    exec 9<"$client"
    flock 9
    # New Steam clients intentionally replace the Scout runtime with stub symlinks.
    if [[ -x $client/steamrt64/steam || -f $client/config/loginusers.vdf ]]; then return 0; fi
    runtime="$client/ubuntu12_32/steam-runtime"
    archive="$runtime.tar.xz"
    if [[ -x $client/steam.sh && -x $client/ubuntu12_32/steam && -x $runtime/setup.sh ]]; then
        if [[ ! -f $archive ]] || cmp -s "$archive.checksum" "$runtime/checksum"; then return 0; fi
    fi
    if pgrep -u "$(id -u)" -x steam >/dev/null; then
        echo 'Close Steam before rerunning the Steam installer.' >&2
        return 1
    fi

    # core26's tar cannot create files on the older Ubuntu 18.04 kernel.
    # Stage with the host's tar, as the desktop user, on the destination filesystem.
    work=$(mktemp -d "$client/.guystation-steam.XXXXXXXX")
    cleanup() {
        if [[ -d $work/previous && ! -e $runtime ]]; then
            mv -T -- "$work/previous" "$runtime" || return 1
        fi
        rm -rf -- "$work"
    }
    trap cleanup EXIT
    if [[ ! -x $client/steam.sh || ! -x $client/ubuntu12_32/steam || ( ! -x $runtime/setup.sh && ! -f $archive ) ]]; then
        mkdir "$work/bootstrap"
        tar --no-same-owner -xJf "$snap_dir/usr/lib/steam/bootstraplinux_ubuntu12_32.tar.xz" -C "$work/bootstrap"
        [[ -x $work/bootstrap/steam.sh && -x $work/bootstrap/ubuntu12_32/steam ]]
        cp -an -- "$work/bootstrap/." "$client/"
        if [[ ! -x $client/steam.sh || ! -x $client/ubuntu12_32/steam || ( ! -x $runtime/setup.sh && ! -f $archive ) ]]; then
            echo "Existing files in $client prevented Steam's bootstrap from being installed." >&2
            return 1
        fi
    fi

    # The first Steam update supplies the full Scout archive. A rerun after that
    # download uses Valve's own checksum marker, just as steam.sh does.
    if [[ ! -f $archive ]]; then return 0; fi
    cd -- "$client/ubuntu12_32"
    if [[ ! -f $archive.checksum ]] || [[ $(md5sum steam-runtime.tar.xz) != "$(cat "$archive.checksum")" ]]; then
        echo 'The downloaded Steam runtime does not match its checksum. Reopen Steam to finish the update.' >&2
        return 1
    fi
    tar --no-same-owner -xJf "$archive" -C "$work"
    [[ -x $work/steam-runtime/setup.sh ]]
    cp -- "$archive.checksum" "$work/steam-runtime/checksum"
    if [[ -d $runtime ]]; then mv -T -- "$runtime" "$work/previous"; fi
    mv -T -- "$work/steam-runtime" "$runtime"
)

main() {
    if [[ $(id -u) == 0 ]]; then
        echo 'Run the Steam installer as your desktop user.' >&2
        return 1
    fi
    if native_steam_installed; then
        echo 'Using the existing native Steam installation.'
    elif [[ $(dpkg --print-architecture) != amd64 ]]; then
        echo "Skipping Steam. Canonical's Steam Snap requires amd64."
        return
    else
        install_snap
        prepare_legacy_snap "$HOME/snap/steam/common/.local/share/Steam" /snap/steam/current
    fi
    /usr/bin/python3 "$(dirname -- "${BASH_SOURCE[0]}")/steam-controller-settings.py" --setup
}

if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
    main
fi
