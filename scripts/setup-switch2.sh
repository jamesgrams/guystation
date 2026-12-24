#!/bin/sh
# Optional runtime for dedicated Switch controller Bluetooth adapters.
set -eu
cd "$(dirname "$0")/.."
if [ "$#" -lt 2 ] || [ "$#" -gt 9 ]; then
    echo "Usage: sh scripts/setup-switch2.sh FIRST_SWITCH_USB_PORT NORMAL_USB_PORT [MORE_SWITCH_USB_PORTS ...]" >&2
    echo "Find their physical ports with ls -l /sys/class/bluetooth" >&2
    exit 2
fi
runtime="$PWD/node_modules/.guystation/switch2"
python="$runtime/venv/bin/python3"
if [ ! -x "$python" ]; then
    if command -v python3.11 >/dev/null; then
        python3.11 -m venv "$runtime/venv"
    elif command -v uv >/dev/null; then
        UV_PYTHON_INSTALL_DIR="$runtime/python" uv venv --seed --python 3.11 "$runtime/venv"
    else
        echo "Install Python 3.11 with venv support, or install uv so it can supply Python 3.11." >&2
        exit 1
    fi
fi
"$python" -m ensurepip --upgrade
"$python" -m pip install 'setuptools==70.3.0' 'wheel==0.45.1' 'pycairo==1.23.0'
"$python" -m pip install --no-build-isolation 'PyGObject==3.42.2'
"$python" -m pip install 'dbus-python==1.3.2' 'bumble==0.0.236'
# The USB worker imports the Pro Controller report encoder. NUXBT's desktop,
# web server and service-management tools aren't part of this runtime.
"$python" -m pip install --no-deps 'nuxbt==3.3.8'
"$python" -c 'from nuxbt import ControllerProtocol; from bumble.hid import Device'
first_port=$1
normal_port=$2
shift 2
/usr/bin/python3 scripts/switch2-local.py --configure "$first_port" "$@" --keep "$normal_port"
/usr/bin/python3 scripts/setup-switch2-guest.py
