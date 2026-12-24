"use strict";

// Raw face buttons are A/B/X/Y on the labeled GuyStation virtual pad and
// B/A/X/Y on hid-wiimote. Stream sends them in positional order (B/A/Y/X).
// Both raw devices place Home before the stick clicks and d-pad.
const switch2VirtualButtons = [1, 0, 3, 2, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 10];
const switch2WiiUButtons =    [0, 1, 3, 2, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 10];

function switch2ButtonOrder(pad) {
    if( pad.mapping === "standard" ) return undefined;
    if( /GuyStation Gamepad|Vendor: 0003 Product: 0003/i.test(pad.id) ) return switch2VirtualButtons;
    if( /Nintendo Wii Remote Pro Controller|Vendor: 057e Product: 0330/i.test(pad.id) ) return switch2WiiUButtons;
    return null;
}

function switch2ButtonDown(button) {
    return typeof button === "number" ? button > 0.5 : !!(button && button.pressed);
}

function switch2Shoulders(pad) {
    if( !pad || !pad.buttons || switch2ButtonOrder(pad) === null ) return null;
    // All three supported layouts put the two shoulders at positions 4 and 5.
    return Number(switch2ButtonDown(pad.buttons[4])) + 2 * Number(switch2ButtonDown(pad.buttons[5]));
}

function switch2PadState(pad) {
    const order = pad && switch2ButtonOrder(pad);
    if( pad && order === null ) return null;
    return {
        buttons: Array.from({length: 17}, (_, i) => switch2ButtonDown(pad && pad.buttons[order ? order[i] : i])),
        axes: Array.from({length: 4}, (_, i) => {
            const axis = pad && pad.axes[i];
            return Number.isFinite(axis) ? Math.max(-1, Math.min(1, axis)) : 0;
        })
    };
}

function setupSwitch2Stream() {
    if( !["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) ) return;
    const readPads = navigator.getGamepads || navigator.webkitGetGamepads;
    if( !readPads ) return;
    document.guystationSwitch2Shoulders = switch2Shoulders;
    const registrationGrip = switch2PadState(null);
    registrationGrip.buttons[4] = registrationGrip.buttons[5] = true;
    const owner = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, "0")).join("");
    const sessions = new Set();
    const joining = new Map();
    let nextSlot = 0, capacity = 0, refreshAt = 0, retryAt = 0, readingCapacity = false;
    let timer, closed = false, blurred = false;
    let heldGrips = new Map();

    async function request(action, body, keepalive = false) {
        const response = await fetch("/stream/switch2/" + action, {
            method: "POST", headers: {"Content-Type": "application/json"},
            body: JSON.stringify(body), keepalive
        });
        const data = await response.json();
        if( !response.ok ) {
            const error = new Error(data.error || "Switch 2 controller request failed.");
            error.retryAfterMs = data.retryAfterMs;
            throw error;
        }
        return data;
    }

    function updateActive() {
        document.guystationSwitch2Active = Array.from(sessions).some(s => s.index !== undefined);
    }

    function stop(current) {
        if( !sessions.delete(current) ) return;
        updateActive();
        if( current.token ) request("stop", {token: current.token}, true).catch(() => {});
    }

    function failed(current, error) {
        if( !sessions.has(current) ) return;
        if( current.index !== undefined ) joining.set(current.index, current.id);
        const retry = error && error.retryAfterMs;
        retryAt = performance.now() + (Number.isFinite(retry) ? Math.max(500, Math.min(30000, retry)) : 30000);
        stop(current);
    }

    async function readCapacity() {
        readingCapacity = true;
        try {
            const data = await request("capacity", {});
            capacity = Number.isInteger(data.capacity) ? Math.max(0, Math.min(8, data.capacity)) : 0;
        } catch(err) {
            // A running session can finish even when discovery is temporarily unavailable.
        } finally {
            refreshAt = performance.now() + 30000;
            readingCapacity = false;
        }
    }

    async function send(current) {
        if( current.sending ) return;
        current.sending = true;
        try {
            while( sessions.has(current) && current.pending.length ) {
                const state = current.pending.shift();
                const data = await request("state", {token: current.token, buttons: state.buttons, axes: state.axes,
                    homeDown: state.homeDown, joined: state.joined});
                const connected = data.status === "connected";
                if( connected !== current.connected || (connected && state.joinGrip && current.needsGrip) ) {
                    // Discard queued frames from the old mode. The next poll samples
                    // live controls after assignment, or the grip when reconnecting.
                    current.pending.length = 0;
                    current.buttons = undefined;
                    current.connected = connected;
                    if( connected && state.joinGrip ) current.needsGrip = false;
                }
                current.deadline = performance.now() + 2500;
            }
        } catch(err) {
            failed(current, err);
        } finally {
            current.sending = false;
        }
    }

    function queueInput(current, pad, now) {
        let state = switch2PadState(pad);
        if( !state ) return stop(current);
        const homeDown = state.buttons[16];
        const joinGrip = !!pad && (!current.connected || current.needsGrip);
        if( joinGrip ) {
            // Pairing may take seconds. Keep the initiating grip available until
            // the console assigns a player, even if the person already let go.
            current.heldBeforeAssignment = state.buttons;
            state = registrationGrip;
        } else if( current.heldBeforeAssignment ) {
            // Resume live shoulders immediately. Other buttons already held during
            // registration must be released before they can act in the game.
            let blocked = false;
            for( let i = 0; i < state.buttons.length; i++ ) {
                if( i === 4 || i === 5 ) continue;
                if( !state.buttons[i] ) current.heldBeforeAssignment[i] = false;
                if( current.heldBeforeAssignment[i] ) {
                    state.buttons[i] = false;
                    blocked = true;
                }
            }
            if( !blocked ) current.heldBeforeAssignment = null;
        }
        const buttons = state.buttons.join(",");
        const axes = state.axes.join(",");
        const sameButtons = buttons === current.buttons && homeDown === current.homeDown;
        if( sameButtons && axes === current.axes && now - current.lastQueued < 250 ) return;
        // Preserve button edges in order. Replace queued stick-only changes with the latest position.
        if( current.pending.length && sameButtons ) current.pending.pop();
        current.pending.push({buttons: state.buttons, axes: state.axes, homeDown, joinGrip, joined: !!pad});
        if( current.pending.length > 30 ) return failed(current);
        current.buttons = buttons;
        current.homeDown = homeDown;
        current.axes = axes;
        current.lastQueued = now;
        send(current);
    }

    async function start(current) {
        try {
            // Capture initialization can stall the renderer. Open the short
            // input lease once capture startup settles.
            await streamCaptureReady;
            if( !sessions.has(current) ) return;
            current.deadline = performance.now() + 5000;
            const data = await request("start", {owner, pad: current.slot});
            if( !sessions.has(current) ) {
                await request("stop", {token: data.token}, true);
                return;
            }
            current.token = data.token;
            current.connected = data.status === "connected";
            current.deadline = performance.now() + 2500;
        } catch(err) {
            failed(current, err);
        }
    }

    function poll() {
        timer = undefined;
        if( closed || blurred || document.hidden ) return;
        let interval = 50;
        try {
            const now = performance.now();
            const grips = new Map();
            const pads = new Map();
            for( const pad of readPads.call(navigator) ) {
                if( !pad || pad.connected === false ) continue;
                const shoulders = switch2Shoulders(pad);
                if( shoulders === null ) continue;
                pads.set(pad.index, pad);
                interval = 16;
                if( shoulders !== 3 ) continue;
                grips.set(pad.index, pad.id);
                if( heldGrips.get(pad.index) !== pad.id ) {
                    joining.set(pad.index, pad.id);
                    retryAt = 0;
                }
            }
            heldGrips = grips;
            if( pads.size && !readingCapacity && now >= refreshAt ) readCapacity();

            for( const current of sessions ) {
                const pad = pads.get(current.index);
                if( current.index !== undefined && (!pad || pad.id !== current.id) ) stop(current);
                else if( now > current.deadline ) failed(current);
            }
            // Advertise one controller per attached pad, up to the number of outgoing
            // radios. An idle pad does not reserve a player's place in the join order.
            const wanted = Math.min(pads.size, capacity);
            for( const current of sessions ) {
                if( sessions.size > wanted && current.index === undefined ) stop(current);
            }
            while( sessions.size < wanted && now >= retryAt ) {
                const current = {slot: nextSlot++, pending: [], deadline: Infinity, connected: false};
                sessions.add(current);
                start(current);
            }
            for( const [index, id] of joining ) {
                const pad = pads.get(index);
                if( pad && pad.id === id && !Array.from(sessions).some(s => s.index === index) ) {
                    const free = Array.from(sessions).find(s => s.index === undefined);
                    if( !free ) {
                        if( capacity && sessions.size >= capacity ) joining.delete(index);
                        continue;
                    }
                    free.index = index;
                    free.id = id;
                    free.needsGrip = true;
                    updateActive();
                }
                joining.delete(index);
            }
            for( const current of sessions ) {
                if( current.token ) queueInput(current, pads.get(current.index), now);
            }
        } catch(err) {
            for( const current of sessions ) stop(current);
            if( err.name === "SecurityError" ) return;
        }
        // Capture can be visible even when Chromium isn't requesting animation frames.
        timer = setTimeout(poll, interval);
    }

    function pause() {
        clearTimeout(timer);
        timer = undefined;
        joining.clear();
        for( const current of sessions ) stop(current);
    }
    function resume() {
        if( timer === undefined ) poll();
    }
    window.addEventListener("blur", () => { blurred = true; pause(); });
    window.addEventListener("focus", () => { blurred = false; resume(); });
    window.addEventListener("pagehide", () => { closed = true; pause(); });
    window.addEventListener("pageshow", () => { closed = blurred = false; resume(); });
    document.addEventListener("visibilitychange", () => { if( document.hidden ) pause(); else resume(); });
    window.addEventListener("gamepaddisconnected", ({gamepad}) => {
        for( const current of sessions ) {
            if( gamepad.index === current.index && gamepad.id === current.id ) stop(current);
        }
        if( joining.get(gamepad.index) === gamepad.id ) joining.delete(gamepad.index);
        if( heldGrips.get(gamepad.index) === gamepad.id ) heldGrips.delete(gamepad.index);
    });
    resume();
}

setupSwitch2Stream();
