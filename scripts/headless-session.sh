#!/bin/sh
set -eu

# xvfb-run supplies a private DISPLAY and Xauthority directory for this session.
export GUYSTATION_HEADLESS=1 LIBGL_ALWAYS_SOFTWARE=1 XDG_SESSION_TYPE=x11
unset WAYLAND_DISPLAY SESSION_MANAGER
xrandr --output screen --primary
openbox --sm-disable &
wm_pid=$!

# Give emulators a playback device and Chrome a microphone that carries that playback.
PULSE_RUNTIME_PATH="$(dirname "$XAUTHORITY")/pulse"
export PULSE_RUNTIME_PATH PULSE_SERVER="unix:$PULSE_RUNTIME_PATH/native"
export PULSE_STATE_PATH="$PULSE_RUNTIME_PATH" PULSE_COOKIE="$PULSE_RUNTIME_PATH/cookie"
export PULSE_SINK=guystation PULSE_SOURCE=guystation_audio
mkdir -m 700 "$PULSE_RUNTIME_PATH"
pulseaudio -n --daemonize=no --exit-idle-time=-1 \
    --load="module-native-protocol-unix auth-cookie=$PULSE_COOKIE" --load=module-cli-protocol-unix \
    --load="module-null-sink sink_name=$PULSE_SINK" \
    --load="module-remap-source master=$PULSE_SINK.monitor source_name=$PULSE_SOURCE" &
audio_pid=$!
cursor_pid=
stop_desktop() {
    if [ -n "$cursor_pid" ]; then
        kill "$cursor_pid" 2>/dev/null || true
        wait "$cursor_pid" 2>/dev/null || true
    fi
    kill "$audio_pid" "$wm_pid" 2>/dev/null || true
    wait "$audio_pid" "$wm_pid" 2>/dev/null || true
}
trap stop_desktop EXIT

tries=0
until pactl info >/dev/null 2>&1 && wmctrl -m >/dev/null 2>&1; do
    if ! kill -0 "$audio_pid" "$wm_pid" 2>/dev/null || [ "$tries" -ge 100 ]; then
        echo "Could not start the virtual desktop and audio server." >&2
        exit 1
    fi
    tries=$((tries + 1))
    sleep 0.1
done

# Only the private Xvfb desktop needs its own idle pointer.
cursor="$(dirname "$0")/../node_modules/.guystation/idle-cursor"
if [ -x "$cursor" ]; then
    "$cursor" &
    cursor_pid=$!
fi

if [ "${1:-}" = "--shadow-desktop" ]; then
    # The shadow worker owns this desktop. Closing its pipe (including on a
    # worker crash) tears down Xvfb, Openbox and PulseAudio without touching TV.
    node -e 'console.log(JSON.stringify(process.env))' >&3
    read -r stop || true
else
    node src/index.js "$@"
fi
