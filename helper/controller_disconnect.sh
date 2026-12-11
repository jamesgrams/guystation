#!/bin/sh
# An AntiMicro keyboard shortcut carries no controller identity. The monitor
# handles Minus + R directly from the individual controller instead.
if [ "$#" -eq 0 ]; then
    exit 0
fi
if [ "$#" -ne 1 ]; then
    echo "Usage: $0 BLUETOOTH_ADDRESS" >&2
    exit 2
fi
exec "$(dirname "$(readlink -f "$0")")/controller_connect.sh" --disconnect "$1"
