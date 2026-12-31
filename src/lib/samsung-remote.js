"use strict";

const WebSocket = require("ws");
const {randomBytes} = require("crypto");
const {request} = require("./http-remotes");
const {pairPower, controlPower, resumeTV} = require("./samsung-power");

// Samsung Tizen's local v2 remote channel. Only the TV's pairing prompt
// grants control. Older models which require PIN pairing use a different API.
const keys = new Map(Object.entries({
    up: "UP", down: "DOWN", left: "LEFT", right: "RIGHT", select: "ENTER",
    back: "RETURN", home: "HOME", menu: "MENU", input: "SOURCE",
    volumeUp: "VOLUP", volumeDown: "VOLDOWN", mute: "MUTE",
    channelUp: "CHUP", channelDown: "CHDOWN",
    play: "PLAY", pause: "PAUSE", rewind: "REWIND", forward: "FF"
}));
for( const digit of "0123456789" ) keys.set(digit, digit);
const name = Buffer.from("GuyStation").toString("base64");
const pairAgain = "Edit this remote, choose Pair Again and allow GuyStation on the Samsung TV.";
const offline = "Cannot reach the Samsung TV. Check its power, IP address and IP Remote setting.";
const sessions = new Map();
const poweringOff = new Set();
const frameWakes = new Map();
const artUnavailable = new Set();
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function isFrame(remote, info) {
    return remote.type === "frame" || !!(info && (String(info.FrameTVSupport).toLowerCase() === "true" ||
        /LS03/i.test(info.modelName) || /_FTV$/i.test(info.model)));
}

// The public status endpoint can stay online in standby. Never infer that
// the screen is on just because its WebSocket port is reachable.
async function deviceInfo(ip) {
    for( const port of [8001, 8002] ) {
        try {
            const data = JSON.parse(await request(ip, port, "/api/v2/", undefined, {}, 900));
            if( data.device && typeof data.device === "object" ) return data.device;
        } catch(err) { /* Some models expose only one endpoint. */ }
    }
}

function connect(ip, secure, token, pairing, art = false) {
    return new Promise((resolve, reject) => {
        const origin = secure ? "wss://" + ip + ":8002" : "ws://" + ip + ":8001";
        const query = new URLSearchParams({name});
        if( secure && token ) query.set("token", token);
        const channel = art ? "com.samsung.art-app" : "samsung.remote.control";
        const socket = new WebSocket(origin + "/api/v2/channels/" + channel + "?" + query,
            {rejectUnauthorized: false, perMessageDeflate: false, followRedirects: false,
                maxPayload: 65536, handshakeTimeout: 2500});
        let opened = false, finished = false, key;
        let timer = setTimeout(() => fail(pairAgain), pairing ? 45000 : 4500);
        function fail(message, fallback = false) {
            if( finished ) return;
            finished = true;
            clearTimeout(timer);
            socket.terminate();
            reject(Object.assign(new Error(message), {fallback}));
        }
        function connected(missingReady = false) {
            if( finished ) return;
            finished = true;
            clearTimeout(timer);
            socket.removeListener("message", receive);
            resolve({socket, key, missingReady});
        }
        socket.once("open", () => { opened = true; });
        socket.on("error", () => fail(offline, !opened));
        socket.once("close", () => fail(opened ? pairAgain : offline, !opened));
        socket.once("unexpected-response", (req, res) => {
            res.destroy();
            const denied = res.statusCode === 401 || res.statusCode === 403;
            fail(denied ? pairAgain : offline, !denied);
        });
        function receive(raw) {
            let reply;
            try { reply = JSON.parse(raw); }
            catch(err) { return fail("Unexpected response from the Samsung TV."); }
            if( !reply || typeof reply.event !== "string" ) return fail(pairAgain);
            if( ["ms.channel.unauthorized", "ms.channel.timeOut", "ms.error"].includes(reply.event) ) return fail(pairAgain);
            if( reply.event === "ms.channel.connect" ) {
                const next = reply.data && reply.data.token;
                if( next != null && !Number.isSafeInteger(next) &&
                    (typeof next !== "string" || !/^[!-~]{1,500}$/.test(next)) ) return fail(pairAgain);
                // A saved token is never retried over the cleartext channel.
                key = secure ? "8002:" + (next == null ? token : next) : "8001";
                if( art ) {
                    // Some Frames authorize the channel without sending ready.
                    // Give the caller a chance to read Art Mode before giving up.
                    clearTimeout(timer);
                    timer = setTimeout(() => connected(true), 1800);
                    return;
                }
            } else if( !art || !key || reply.event !== "ms.channel.ready" ) return;
            connected();
        }
        socket.on("message", receive);
    });
}

async function pair(remote) {
    const {ip, mac} = remote;
    // A fresh pairing should not compete with a cached remote still connected
    // to a TV which accepts only one remote from this host.
    const previous = sessions.get(ip);
    if( previous ) previous.socket.close();
    const {socket, key} = await connect(ip, true, "", true).catch(err => {
        if( !err.fallback ) throw err;
        return connect(ip, false, "", true);
    });
    socket.close();
    const info = await deviceInfo(ip);
    // Ethernet models can report a different, inactive Wi-Fi MAC. Let
    // GuyStation consult its neighbor table for the wired address instead.
    const detected = info && (info.macAddress || info.mac ||
        (!/^(wired|ethernet)$/i.test(info.networkType) && info.wifiMac));
    const result = {key, mac: mac || detected || ""};
    if( isFrame(remote, info) ) result.frame = true;
    return result;
}

function authorized({ip, key}, art = false) {
    if( !key || !(key === "8001" || key.startsWith("8002:")) ) throw new Error(pairAgain);
    return connect(ip, key !== "8001", key.slice(5), false, art);
}

// The Frame's art app replies asynchronously, mixed with unsolicited status
// broadcasts. Old firmware echoes id, newer firmware echoes request_id.
function artRequest(socket, value, timeout = 3500) {
    return new Promise((resolve, reject) => {
        const id = randomBytes(16).toString("hex");
        const request = value ? "set_artmode_status" : "get_artmode_status";
        const params = {event: "art_app_request", to: "host", data: JSON.stringify({request, id, request_id: id, value})};
        const timer = setTimeout(fail, timeout);
        function finish(reply) {
            clearTimeout(timer);
            socket.removeListener("message", receive);
            socket.removeListener("close", fail);
            if( reply ) resolve(reply);
            else reject(new Error("The Frame did not confirm Art Mode. Check the TV and its IP Remote setting."));
        }
        function fail() { finish(); }
        function receive(raw) {
            let reply;
            try {
                const frame = JSON.parse(raw);
                if( frame.event !== "d2d_service_message" ) return;
                reply = typeof frame.data === "string" ? JSON.parse(frame.data) : frame.data;
            } catch(err) { return; }
            if( !reply || (reply.request_id || reply.id) !== id ) return;
            if( reply.event === "error" || (!value && !["on", "off"].includes(reply.value)) ||
                (value && reply.value != null && reply.value !== value) ) return fail();
            finish(reply);
        }
        socket.on("message", receive);
        socket.once("close", fail);
        socket.send(JSON.stringify({method: "ms.channel.emit", params}), err => { if( err ) fail(); });
    });
}

async function setArt(remote, value) {
    if( artUnavailable.has(remote.ip) ) {
        throw Object.assign(new Error("Use TV / Art to switch modes on this Frame."), {noArt: true});
    }
    const {socket, key, missingReady} = await authorized(remote, true);
    try {
        const status = await artRequest(socket, undefined, missingReady ? 1200 : 3500).catch(err => {
            if( !missingReady ) throw err;
            artUnavailable.add(remote.ip);
            setTimeout(() => artUnavailable.delete(remote.ip), 60000).unref();
            throw Object.assign(new Error("Use TV / Art to switch modes on this Frame."), {noArt: true});
        });
        if( status.value !== value ) await artRequest(socket, value);
        return {key, changed: status.value !== value};
    } finally { socket.close(); }
}

async function wakePanel({ip, powerKey, mac}) {
    if( !powerKey ) return false;
    try {
        if( await controlPower(ip, powerKey) === "powerOff" ) await controlPower(ip, powerKey, "powerOn");
        return true;
    } catch(err) {
        if( !err.offline || !mac ) throw err;
        return false;
    }
}

async function wakeSamsung(remote, wake) {
    const {ip, mac, powerKey} = remote;
    let powered = await wakePanel(remote);
    if( !powered ) await wake(mac, ip);
    for( let attempt = 0; attempt < 6; attempt++ ) {
        if( attempt ) await wait(1000);
        // A confirmed IP power state is more reliable than the public REST
        // status, which may be missing or stale on recent Frame firmware.
        let info = powered ? {PowerState: "on"} : await deviceInfo(ip);
        // Waking the network interface need not wake the panel. Retry the
        // paired service when the TV responds, even if REST already says on.
        if( powerKey && !powered && (info || attempt === 1 || attempt === 5) ) {
            powered = await wakePanel(remote);
            if( powered ) info = {PowerState: "on"};
        }
        if( info && isFrame(remote, info) ) {
            if( powered ) {
                try {
                    await resumeTV(ip, powerKey);
                    return {};
                } catch(err) { /* Older Frames only support the Art app channel. */ }
            }
            // Some Frames report standby while visibly displaying art.
            // Ask the art app directly, never send a power toggle to wake.
            try {
                const result = await setArt(remote, "off");
                if( result.changed || !info.PowerState || info.PowerState === "on" ) return result;
            } catch(err) {
                // Controller wake must never guess which side of a power
                // toggle the TV is on. The panel itself may already be awake.
                if( err.noArt && info.PowerState === "on" ) return {};
                // The art app can lag behind the network when booting.
                if( !err.noArt && (attempt === 5 || (attempt && !err.fallback)) ) throw err;
            }
        } else if( info && (!info.PowerState || info.PowerState === "on") ) return {};
        if( !attempt && !powered ) await wake(mac, ip, "direct");
    }
    throw new Error("The Samsung TV stayed offline. Enable Power On with Mobile and check its MAC address.");
}

// Reuse the authorized channel during rapid remote taps, but never replay
// a key after a socket error. Samsung does not acknowledge individual clicks.
async function press(remote, button, hold = false) {
    const {ip, key} = remote;
    let session = sessions.get(ip);
    if( !session || session.key !== key || session.socket.readyState !== WebSocket.OPEN ) {
        if( session ) session.socket.close();
        session = await authorized(remote);
        // Tizen can acknowledge the handshake before its key handler is ready.
        session.nextClick = Date.now() + 200;
        sessions.set(ip, session);
        session.socket.once("close", () => {
            clearTimeout(session.idle);
            if( sessions.get(ip) === session ) sessions.delete(ip);
        });
    }
    clearTimeout(session.idle);
    function send(Cmd) {
        const params = {Cmd, DataOfCmd: "KEY_" + button, Option: "false", TypeOfRemote: "SendRemoteKey"};
        return new Promise((resolve, reject) => session.socket.send(JSON.stringify({method: "ms.remote.control", params}),
            err => err ? reject(new Error(offline)) : resolve()));
    }
    try {
        // Give the TV a short interval between queued key presses, without
        // delaying the first click or opening a connection for every button.
        const now = Date.now();
        const sendAt = Math.max(now, session.nextClick || 0);
        session.nextClick = sendAt + 100;
        if( sendAt > now ) await wait(sendAt - now);
        if( hold ) {
            // A tap (or a single Press followed by a delayed Release) only
            // changes Art Mode on recent Frames. Emulate a held IR remote.
            try {
                for( let i = 0; i < 40 && session.socket.readyState === WebSocket.OPEN; i++ ) {
                    await send("Press");
                    await wait(100);
                }
            } finally {
                if( session.socket.readyState === WebSocket.OPEN ) await send("Release");
            }
        } else await send("Click");
        return {key: session.key};
    } finally {
        clearTimeout(session.idle);
        if( button === "POWER" || button === "POWEROFF" ) session.socket.close();
        else session.idle = setTimeout(() => session.socket.close(), 15000).unref();
    }
}

async function samsungCommand(remote, action, wake) {
    // A widget configured before power pairing still labels Power On as TV.
    if( remote.type === "frame" && action === "tv" && remote.powerKey ) action = "wake";
    if( action === "wake" ) {
        if( remote.type !== "frame" ) return wakeSamsung(remote, wake);
        if( !frameWakes.has(remote.ip) ) {
            frameWakes.set(remote.ip, wakeSamsung(remote, wake).finally(() => frameWakes.delete(remote.ip)));
        }
        return frameWakes.get(remote.ip);
    }
    if( action === "pair" ) return pair(remote);
    if( remote.type === "frame" && action === "pairPower" ) return {powerKey: await pairPower(remote.ip)};
    if( remote.type === "frame" && action === "toggleArt" ) {
        // A short Power click on The Frame switches between TV and artwork.
        // Only an explicit TV / Art press can do this, never a controller wake.
        const info = remote.powerKey ? null : await deviceInfo(remote.ip);
        const on = remote.powerKey ? await controlPower(remote.ip, remote.powerKey) === "powerOn" :
            info && info.PowerState === "on";
        if( !on || poweringOff.has(remote.ip) ) throw new Error("Turn on The Frame before switching TV / Art.");
        return press(remote, "POWER");
    }
    if( remote.type === "frame" && (action === "art" || action === "tv") ) {
        try { return await setArt(remote, action === "art" ? "on" : "off"); }
        catch(err) {
            // Existing Android widgets send the manual Art button as "art".
            if( err.noArt && action === "art" ) return samsungCommand(remote, "toggleArt");
            throw err;
        }
    }
    if( action === "powerOff" ) {
        if( poweringOff.has(remote.ip) ) return {};
        poweringOff.add(remote.ip);
        let usedToggle = false;
        try {
            if( remote.powerKey ) {
                await controlPower(remote.ip, remote.powerKey, "powerOff");
                return {};
            }
            const info = await deviceInfo(remote.ip);
            if( isFrame(remote, info) ) {
                // The art channel can report a stale 'on' after real power-off.
                // Without discrete IP control, never hold Power in standby.
                if( !info || !info.PowerState ) throw new Error("Cannot confirm The Frame is on. Try Pair Power in Edit Remote.");
                if( info.PowerState !== "on" ) return {};
                usedToggle = true;
                return await press(remote, "POWER", true);
            }
            if( info && info.PowerState && info.PowerState !== "on" ) return {};
            // Modern Tizen TVs use a toggle. Only send it for confirmed
            // "on", otherwise use the discrete off key on older models.
            usedToggle = !!info && info.PowerState === "on";
            return await press(remote, usedToggle ? "POWER" : "POWEROFF");
        } finally {
            if( usedToggle ) setTimeout(() => poweringOff.delete(remote.ip), 3000).unref();
            else poweringOff.delete(remote.ip);
        }
    }
    if( !keys.has(action) ) throw new Error("Unsupported Samsung TV button.");
    return press(remote, keys.get(action));
}

module.exports = {samsungCommand};
