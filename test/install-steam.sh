#!/bin/bash
set -eu

fixture=$(mktemp -d)
trap 'rm -rf -- "$fixture"' EXIT
cp -- "$(dirname -- "$0")/../scripts/install-steam.sh" "$fixture"
cat > "$fixture/steam-controller-settings.py" <<'PY'
import os
import sys

with open(os.environ["STEAM_TEST_EVENTS"], "a") as events:
    print("preferences", os.geteuid(), *sys.argv[1:], file=events)
if os.environ["STEAM_TEST_CASE"] == "preference-error":
    sys.exit(23)
PY

# Exercise the real user guard and observe the helper's actual effective user,
# including when the test runner itself is root.
desktop_uid=$(id -u)
run_as=()
if [[ $desktop_uid == 0 ]]; then
    desktop_uid=$(id -u nobody)
    chmod 711 "$fixture"
    chmod a+r "$fixture/install-steam.sh" "$fixture/steam-controller-settings.py"
    run_as=(runuser -u nobody --)
fi

check() {
    local scenario=$1 expected_status=$2 expected=$3 actual_status=0 events
    events=$("${run_as[@]}" bash -c '
        source "$1/install-steam.sh"
        STEAM_TEST_EVENTS=$(mktemp)
        export STEAM_TEST_EVENTS STEAM_TEST_CASE="$2"
        exec 3>&1
        trap '\''cat "$STEAM_TEST_EVENTS" >&3; rm -f -- "$STEAM_TEST_EVENTS"'\'' EXIT
        record() { echo "$*" >> "$STEAM_TEST_EVENTS"; }
        native_steam_installed() { [[ $STEAM_TEST_CASE == native || $STEAM_TEST_CASE == preference-error ]]; }
        dpkg() {
            case $1 in
                --print-architecture) if [[ $STEAM_TEST_CASE == unsupported ]]; then echo arm64; else echo amd64; fi ;;
                --compare-versions) [[ $2 == 2.70 && $3 == ge && $4 == 2.62 ]] ;;
                *) exit 90 ;;
            esac
        }
        snap() {
            case "$*" in
                "list steam") [[ $STEAM_TEST_CASE == existing-snap ]] ;;
                "version") echo "snapd 2.70" ;;
                *) exit 91 ;;
            esac
        }
        sudo() {
            case "$*" in
                "snap wait system seed.loaded") record wait ;;
                "snap install steam --stable") record install; [[ $STEAM_TEST_CASE != install-error ]] ;;
                *) exit 92 ;;
            esac
        }
        prepare_legacy_snap() {
            [[ $1 == "$HOME/snap/steam/common/.local/share/Steam" && $2 == /snap/steam/current ]]
            record bootstrap
            [[ $STEAM_TEST_CASE != bootstrap-error ]]
        }
        if [[ $STEAM_TEST_CASE == root ]]; then id() { echo 0; }; fi
        main >&2
    ' -- "$fixture" "$scenario" 2>"$fixture/$scenario.out") || actual_status=$?

    if [[ $actual_status != "$expected_status" || $events != "$expected" ]]; then
        echo "$scenario returned $actual_status (expected $expected_status). Recorded calls: $events" >&2
        cat "$fixture/$scenario.out" >&2
        return 1
    fi
}

preferences="preferences $desktop_uid --setup"
check native 0 "$preferences"
check new-snap 0 $'wait\ninstall\nbootstrap\n'"$preferences"
check existing-snap 0 $'bootstrap\n'"$preferences"
check unsupported 0 ''
check root 1 ''
check install-error 1 $'wait\ninstall'
check bootstrap-error 1 $'wait\ninstall\nbootstrap'
check preference-error 23 "$preferences"
echo 'Steam installer tests passed.'
