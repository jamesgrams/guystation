"use strict";

const WebSocket = require("ws");
const net = require("net");

const buttons = new Map(Object.entries({
    up: "UP", down: "DOWN", left: "LEFT", right: "RIGHT", select: "ENTER",
    back: "BACK", home: "HOME", menu: "MENU", input: "INPUT_HUB",
    volumeUp: "VOLUMEUP", volumeDown: "VOLUMEDOWN", mute: "MUTE",
    channelUp: "CHANNELUP", channelDown: "CHANNELDOWN",
    play: "PLAY", pause: "PAUSE", rewind: "REWIND", forward: "FASTFORWARD"
}));
for( const digit of "0123456789" ) buttons.set(digit, digit);

const manifest = {
    manifestVersion: 1, appVersion: "1.0",
    permissions: ["CONTROL_POWER", "CONTROL_AUDIO", "CONTROL_INPUT_TV", "CONTROL_INPUT_JOYSTICK",
        "CONTROL_INPUT_MEDIA_PLAYBACK", "CONTROL_MOUSE_AND_KEYBOARD", "READ_NETWORK_STATE"]
};
const unavailable = "Cannot reach the LG TV. Check its power, IP address and LG Connect Apps setting.";
const pairAgain = "Pair this remote again and accept the prompt on the LG TV.";
const inputs = new Map();
const waking = new Map();

function openSocket(url) {
    return new Promise((resolve, reject) => {
        // LG issues a self-signed certificate for the TV's local control service.
        const socket = new WebSocket(url, {rejectUnauthorized: false, perMessageDeflate: false,
            maxPayload: 65536, followRedirects: false, handshakeTimeout: 2000});
        const timer = setTimeout(() => socket.terminate(), 2500);
        socket.on("error", () => reject(new Error(unavailable)));
        socket.once("close", () => {
            clearTimeout(timer);
            reject(new Error(unavailable));
        });
        socket.once("open", () => {
            clearTimeout(timer);
            resolve(socket);
        });
    });
}

function send(socket, message, pairing = false) {
    return new Promise((resolve, reject) => {
        const registration = message.type === "register";
        let shuttingDown = false;
        const timer = setTimeout(() => {
            if( shuttingDown ) finish();
            else finish(new Error(pairing ? pairAgain : "The LG TV did not respond."));
        }, pairing ? 45000 : 3500);
        function finish(error, value) {
            clearTimeout(timer);
            socket.removeListener("close", disconnected);
            socket.removeListener("message", received);
            if( error ) reject(error);
            else resolve(value);
        }
        function disconnected() { finish(shuttingDown ? null : new Error(unavailable)); }
        function received(raw) {
            let reply;
            try { reply = JSON.parse(raw); }
            catch(err) { return finish(new Error("Unexpected response from the LG TV.")); }
            if( !reply || reply.id !== message.id ) return;
            const payload = reply.payload || {};
            if( reply.type === "error" || payload.returnValue === false ) {
                return finish(new Error(registration ? pairAgain : "The LG TV declined this command."));
            }
            // A pairing prompt is an intermediate response. The TV sends
            // 'registered' and its client key after the viewer approves it.
            if( registration && reply.type !== "registered" ) {
                if( !pairing ) finish(new Error(pairAgain));
                return;
            }
            finish(null, payload);
        }
        socket.once("close", disconnected);
        if( typeof message === "string" ) {
            // The pointer socket accepts text frames and sends no acknowledgement.
            socket.send(message, err => err ? disconnected() : finish());
        } else {
            socket.on("message", received);
            socket.send(JSON.stringify(message), err => {
                if( err ) return disconnected();
                // Some models close the socket as soon as they accept turnOff.
                // Only tolerate a missing reply after the frame was written.
                shuttingDown = message.uri === "ssap://system/turnOff";
            });
        }
    });
}

async function readMac(socket, ip) {
    // Older models omit network information. Pairing still works with a manual MAC.
    const info = await send(socket, {type: "request", id: "network",
        uri: "ssap://com.webos.service.connectionmanager/getinfo", payload: {}});
    const interfaces = [info.wiredInfo, info.wifiInfo].filter(item => item && item.macAddress);
    const active = interfaces.find(item => item.ipAddress === ip) ||
        interfaces.find(item => item.state === "connected") || (interfaces.length === 1 && interfaces[0]);
    if( !active || typeof active.macAddress !== "string" ) return "";
    const mac = active.macAddress.replace(/[:-]/g, "").toUpperCase();
    return /^[0-9A-F]{12}$/.test(mac) && !/^(0{12}|F{12})$/.test(mac) ? mac.match(/../g).join(":") : "";
}

function rememberInput(id, socket, pointer) {
    // Reuse the two handshakes during a burst of button presses from this pairing.
    let timer;
    function close() {
        clearTimeout(timer);
        if( inputs.get(id) === input ) inputs.delete(id);
        pointer.close();
        socket.close();
    }
    const input = {
        close,
        async press(button) {
            clearTimeout(timer);
            try {
                await send(pointer, "type:button\nname:" + button + "\n\n");
                timer = setTimeout(close, 15000);
            } catch(err) {
                close();
                throw err;
            }
        }
    };
    pointer.once("close", close);
    socket.once("close", close);
    if( inputs.has(id) ) inputs.get(id).close();
    inputs.set(id, input);
    return input;
}

// Wake-on-LAN has no acknowledgement. Wait for the control service to come
// online without registering another client or displaying a pairing prompt.
function lgPortReady(ip, port) {
    return new Promise(resolve => {
        const socket = net.createConnection({host: ip, port, timeout: 900});
        function finish(ready) {
            socket.destroy();
            resolve(ready);
        }
        socket.once("connect", () => finish(true));
        socket.once("error", () => finish(false));
        socket.once("timeout", () => finish(false));
    });
}

async function wakeWebOS(ip, mac, wake) {
    await wake(mac, ip);
    for( let attempt = 0; attempt < 12; attempt++ ) {
        if( attempt ) await new Promise(resolve => setTimeout(resolve, 1000));
        const ready = await Promise.all([3001, 3000].map(port => lgPortReady(ip, port)));
        if( ready.some(Boolean) ) return {};
        // A late round covers sleeping Wi-Fi adapters and TVs that are
        // still entering standby when the first few packets arrive.
        if( attempt === 0 || attempt === 4 ) {
            if( attempt ) await wake(mac, ip);
            await wake(mac, ip, "direct");
        }
    }
    throw new Error("The LG TV stayed offline. Check Turn On via Wi-Fi under Mobile TV On or TV On With Mobile, and verify the TV’s MAC address.");
}

async function webosCommand(remote, action, wake) {
    const {ip, key, mac} = remote;
    if( action === "wake" ) {
        // A controller and a phone can request wake at the same time.
        const target = ip + ":" + mac;
        if( !waking.has(target) ) {
            waking.set(target, wakeWebOS(ip, mac, wake).finally(() => waking.delete(target)));
        }
        return waking.get(target);
    }
    const pairing = action === "pair";
    if( !pairing && !key ) throw new Error(pairAgain);
    if( !pairing && action !== "powerOff" && !buttons.has(action) ) throw new Error("Unsupported LG TV command.");
    const id = ip + ":" + key;
    const existing = inputs.get(id);
    if( existing && buttons.has(action) ) {
        await existing.press(buttons.get(action));
        return {};
    }
    if( existing ) existing.close();

    // Some older webOS releases expose only the unencrypted local endpoint.
    const socket = await openSocket("wss://" + ip + ":3001").catch(() => openSocket("ws://" + ip + ":3000"));
    let input;
    try {
        const payload = {pairingType: "PROMPT", forcePairing: false, manifest};
        if( key ) payload["client-key"] = key;
        const registration = await send(socket, {type: "register", id: "register", payload}, pairing);
        if( pairing ) {
            const clientKey = registration["client-key"] || key;
            if( typeof clientKey !== "string" || !clientKey || clientKey.length > 512 ) throw new Error(pairAgain);
            return {key: clientKey, mac: mac || await readMac(socket, ip).catch(() => "")};
        }
        if( action === "powerOff" ) {
            await send(socket, {type: "request", id: "off", uri: "ssap://system/turnOff", payload: {}});
            return {};
        }

        const result = await send(socket, {type: "request", id: "input",
            uri: "ssap://com.webos.service.networkinput/getPointerInputSocket", payload: {}});
        // Only the resource path is dynamic. Never let a TV redirect this connection.
        const origin = new URL(socket.url).origin;
        if( typeof result.socketPath !== "string" || !result.socketPath.startsWith(origin + "/resources/") ) {
            throw new Error("The LG TV did not provide a valid remote input channel.");
        }
        input = rememberInput(id, socket, await openSocket(result.socketPath));
        await input.press(buttons.get(action));
        return {};
    } finally {
        if( !input ) socket.close();
    }
}

module.exports = {webosCommand};
