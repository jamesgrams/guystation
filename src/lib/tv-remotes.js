"use strict";

const dgram = require("dgram");
const childProcess = require("child_process");
const express = require("express");
const runCommand = require("util").promisify(childProcess.execFile);
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");
const {randomBytes} = require("crypto");
const {rokuCommand, braviaCommand} = require("./http-remotes");
const {webosCommand} = require("./webos-remote");
const {samsungCommand} = require("./samsung-remote");
const {findVideo} = require("./pip-video");
const {deviceAddress, deviceRemotes} = require("./device-remote");

const commands = new Map([["roku", rokuCommand], ["webos", webosCommand], ["samsung", samsungCommand],
    ["frame", samsungCommand], ["bravia", braviaCommand]]);
const navigationKeys = new Map([["up", "ArrowUp"], ["left", "ArrowLeft"], ["select", "Enter"],
    ["right", "ArrowRight"], ["down", "ArrowDown"]]);
const mediaCommands = new Set([...navigationKeys.keys(), "playPause", "status", "previous", "next", "rewind", "forward", "volumeDown", "mute", "volumeUp"]);
// Only these named keys and individual printable characters are accepted from the remote.
const remoteKeys = new Map([["ArrowUp", "Up"], ["ArrowLeft", "Left"], ["ArrowRight", "Right"], ["ArrowDown", "Down"],
    ["Enter", "Return"], ["Space", "space"], ["Tab", "Tab"], ["Backspace", "BackSpace"], ["Delete", "Delete"],
    ["Home", "Home"], ["End", "End"], ["PageUp", "Page_Up"], ["PageDown", "Page_Down"]]);

function remoteGameKeyArgs(window, key) {
    // xdotool key parses '+' as a chord separator. Type punctuation and letters literally.
    return [remoteKeys.has(key) ? "key" : "type", "--window", window, "--delay", "80", "--", remoteKeys.get(key) || key];
}

// Only click inside the active client. Openbox reports its decoration frame
// under the mouse, so also check that the point is inside the actual content.
async function remotePointerWindow(x, y, run = runCommand) {
    const {stdout} = await run("xdotool", ["getactivewindow", "getwindowgeometry", "--shell", "getmouselocation", "--shell"]);
    const hit = /^WINDOW=([1-9]\d*)\nX=-?\d+\nY=-?\d+\nWIDTH=\d+\nHEIGHT=\d+\nSCREEN=(\d+)\nX=(-?\d+)\nY=(-?\d+)\nSCREEN=\2\nWINDOW=([1-9]\d*)\s*$/.exec(stdout);
    if( !hit || Number(hit[3]) !== x || Number(hit[4]) !== y ) return;
    const window = hit[1];
    if( hit[5] === window ) return window;
    const info = await run("xwininfo", ["-id", window, "-tree", "-stats"]);
    const parent = /Parent window id:\s*(0x[\da-f]+)/i.exec(info.stdout);
    if( !parent || Number(parent[1]) !== Number(hit[5]) ) return;
    const bounds = /Absolute upper-left X:\s*(-?\d+)\s+Absolute upper-left Y:\s*(-?\d+)[\s\S]*?\bWidth:\s*(\d+)\s+Height:\s*(\d+)/.exec(info.stdout);
    if( !bounds ) return;
    const [left, top, width, height] = bounds.slice(1).map(Number);
    if( x >= left && x < left + width && y >= top && y < top + height ) return window;
}

// A streaming site can use keyboard navigation even before it creates a video.
// Keep keys scoped to the active tab. Never use system-wide media key events.
async function controlBrowserMedia(page, title, action, stillActive, remoteKey) {
    const state = {active: true, title: title || "Browser"};
    const player = await findVideo(page, Date.now() + 300);
    try {
        if( !await stillActive() ) return {active: false};
        const key = action === "key" ? remoteKey : action === "playPause" ? "Space" : navigationKeys.get(action);
        if( key ) {
            // Native controls need focus. Leave a site's own focused controls
            // alone so Enter and the arrows can navigate its menus.
            if( player && await page.evaluate(() => document.activeElement === document.body) ) await player.el.evaluate(video => {
                if( document.activeElement !== document.body ) return;
                if( video.controls ) video.focus({preventScroll: true});
                else if( window !== window.top ) window.focus(); // Embedded player with its own keyboard shortcuts.
            });
            if( !await stillActive() ) return {active: false};
            await page.keyboard.press(key);
        }
        if( !player ) return state;
        // These buttons promise exact steps, independent of site shortcuts.
        const info = await player.el.evaluate((video, command) => {
            if( !video.isConnected ) return null;
            if( command === "mute" ) {
                if( video.volume === 0 ) { video.volume = 1; video.muted = false; }
                else video.muted = !video.muted;
            } else if( command === "volumeUp" || command === "volumeDown" ) {
                const volume = Math.round(video.volume * 100) + (command === "volumeUp" ? 5 : -5);
                video.volume = Math.max(0, Math.min(100, volume)) / 100;
                video.muted = false;
            } else if( (command === "rewind" || command === "forward") && Number.isFinite(video.duration) ) {
                video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + (command === "forward" ? 10 : -10)));
            }
            return {paused: video.paused, currentTime: video.currentTime, duration: video.duration,
                volume: video.volume, muted: video.muted};
        }, action).catch(err => {
            // OK can replace the player or navigate to a new page.
            if( !key ) throw err;
        });
        return Object.assign(state, info);
    } finally {
        if( player ) await player.el.dispose().catch(() => {});
    }
}

function localTV(ip) {
    if( typeof ip !== "string" || !net.isIPv4(ip) || ip.split(".").map(Number).join(".") !== ip ) return false;
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

function normalizeMac(value) {
    if( typeof value !== "string" || !/^(?:[0-9a-f]{2}[:-]?){5}[0-9a-f]{2}$/i.test(value) ) return "";
    const hex = value.replace(/[:-]/g, "").toUpperCase();
    if( hex === "000000000000" || (parseInt(hex.slice(0, 2), 16) & 1) ) return "";
    return hex.match(/../g).join(":");
}

async function learnedMac(ip) {
    // Some TVs omit the active interface's MAC. After a successful pairing
    // the Linux neighbor table may have it for this exact local address.
    try {
        const table = await fs.promises.readFile("/proc/net/arp", "utf8");
        for( const line of table.split("\n") ) {
            const [address, , flags, mac] = line.split(/\s+/);
            if( address === ip && (Number(flags) & 2) ) return normalizeMac(mac);
        }
    } catch(err) { /* The TV's MAC can also be entered by hand. */ }
    return "";
}

async function wakeTV(mac, ip, method = "broadcast") {
    if( !mac ) throw new Error("Edit this remote and add the TV’s MAC address to enable wake.");
    const target = ip.split(".").map(Number);
    const interfaces = Object.entries(os.networkInterfaces()).flatMap(([name, addresses]) =>
        addresses.map(nic => ({...nic, name})));
    for( const nic of interfaces ) {
        if( nic.internal || !net.isIPv4(nic.address) ) continue;
        const host = nic.address.split(".").map(Number);
        const mask = nic.netmask.split(".").map(Number);
        if( !target.every((octet, i) => (octet & mask[i]) === (host[i] & mask[i])) ) continue;
        if( method === "direct" && process.platform === "linux" ) {
            // Use the selected interface and saved remote only. The TV may have
            // stopped answering ARP, so an ordinary UDP send can silently fail.
            const script = path.resolve(__dirname, "../../scripts/tv-wake.py");
            const sent = await new Promise(resolve => {
                childProcess.execFile("/usr/bin/python3", ["-I", script, nic.name, nic.address, ip, mac],
                    {timeout: 4500}, error => resolve(!error));
            });
            if( sent ) return;
            // Without raw socket access, try normal unicast using the OS cache.
        }
        const broadcast = target.map((octet, i) => octet | (255 ^ mask[i])).join(".");
        const bytes = Buffer.from(mac.replace(/:/g, ""), "hex");
        const packet = Buffer.concat([Buffer.alloc(6, 255), ...Array(16).fill(bytes)]);
        return new Promise((resolve, reject) => {
            const socket = dgram.createSocket("udp4");
            const addresses = method === "direct" ? [ip] : [broadcast, "255.255.255.255"];
            const targets = [9, 7].flatMap(port => addresses.map(address => ({port, address})));
            let timer, attempts = 0, sent = false, finished = false;
            function finish(error) {
                if( finished ) return;
                finished = true;
                clearTimeout(timer);
                try { socket.close(); } catch(err) { /* bind failed before opening the socket */ }
                if( error && !sent ) reject(new Error("GuyStation could not send the TV wake packet."));
                else resolve();
            }
            // Sleeping network adapters may miss the first broadcast. Send
            // three short rounds on the TV's local interface.
            function transmit() {
                if( finished ) return;
                try {
                    const {port, address} = targets[attempts % targets.length];
                    socket.send(packet, port, address, error => {
                        if( finished ) return;
                        if( !error ) sent = true;
                        attempts++;
                        if( attempts === 3 * targets.length ) finish(error);
                        else if( attempts % targets.length ) transmit();
                        else timer = setTimeout(transmit, 100);
                    });
                } catch(err) { finish(err); }
            }
            socket.once("error", finish);
            socket.bind(0, nic.address, () => {
                try { socket.setBroadcast(true); }
                catch(err) { return finish(err); }
                transmit();
            });
        });
    }
    throw new Error("Wake-on-LAN requires the TV and GuyStation server to share a local network.");
}

function fromMenu(req) {
    const site = req.get("Sec-Fetch-Site");
    if( site && site !== "same-origin" ) return false;
    const source = req.get("Origin") || req.get("Referer");
    if( !source ) return site === "same-origin";
    try {
        // helper/public.conf terminates HTTPS and preserves Host on the HTTP hop.
        // Use the browser's scheme when normalizing default ports on that host.
        const page = new URL(source);
        if( !req.get("host") || !["https:", "http:"].includes(page.protocol) ) return false;
        return page.origin === new URL(page.protocol + "//" + req.get("host")).origin;
    } catch(err) { return false; }
}

function checkRequest(req, res, next) {
    res.set("Cache-Control", "no-store");
    if( !fromMenu(req) ) {
        return res.status(403).json({error: "The remote request did not match this GuyStation address. Reload the menu and try again."});
    }
    if( !req.is("application/json") ) return res.status(415).json({error: "Expected JSON."});
    next();
}

function invalid(message, status = 400) {
    throw Object.assign(new Error(message), {status});
}

function profile({name, type, ip, mac = "", key = ""}) {
    if( type === "media" ) {
        if( typeof name !== "string" || !name.trim() || name.trim().length > 48 ) invalid("Enter a remote name.");
        const address = deviceAddress(ip);
        if( !address ) invalid("Enter the device’s IP address.");
        return {name: name.trim(), type, ip: address};
    }
    if( !commands.has(type) || typeof key !== "string" || key.length > 512 ) invalid("Invalid TV type or key.");
    if( typeof name !== "string" || !name.trim() || name.trim().length > 48 ) invalid("Enter a TV name.");
    if( !localTV(ip) ) invalid("Enter the TV’s local IPv4 address.");
    const address = normalizeMac(mac);
    if( mac !== "" && !address ) invalid("Check the TV’s MAC address.");
    return {name: name.trim(), type, ip, mac: address, key: type === "roku" ? "" : key};
}

function sendCommand(remote, action) {
    return commands.get(remote.type)(remote, action, wakeTV);
}

function createTvRemoteRouter(file, onChange = () => {}, send = sendCommand, sendMedia, io) {
    const router = express.Router();
    const sendToDevice = io && deviceRemotes(io);
    let saved;

    function load() {
        if( saved ) return;
        try {
            const records = JSON.parse(fs.readFileSync(file, "utf8"));
            saved = records.map(record => {
                if( typeof record.id !== "string" || !record.id ) invalid("Missing remote ID.");
                const remote = {id: record.id, ...profile(record)};
                if( remote.type === "frame" && typeof record.powerKey === "string" && record.powerKey ) {
                    remote.powerKey = record.powerKey;
                }
                return remote;
            });
        } catch(err) {
            if( err.code !== "ENOENT" ) invalid("Could not read the saved TV remotes.", 500);
            saved = [];
        }
    }

    function list() {
        return saved.map(({id, name, type, ip, mac, powerKey}) => ({
            id, name, type, ip, mac, ...(powerKey ? {powerPaired: true} : {})
        }));
    }

    // Commit the small list in one synchronous step. Pairing runs outside this
    // step so another browser can use or edit a different TV during the prompt.
    function commit(records) {
        const temp = file + "." + randomBytes(12).toString("hex");
        try {
            fs.mkdirSync(path.dirname(file), {recursive: true, mode: 0o700});
            fs.writeFileSync(temp, JSON.stringify(records), {mode: 0o600, flag: "wx"});
            fs.renameSync(temp, file);
        } catch(err) {
            try { fs.unlinkSync(temp); } catch(ignore) { /* No temporary file. */ }
            invalid("Could not save the TV remotes.", 500);
        }
        saved = records;
        onChange();
    }

    async function handle(body, cancelled) {
        const {id, action} = body;
        if( typeof action !== "string" || action === "pair" ) invalid("Invalid TV remote command.");
        // The station player is always available, independent of the saved TVs.
        if( id !== "guystation" ) load();
        const device = id !== "guystation" && saved.find(r => r.id === id && r.type === "media");
        if( id === "guystation" || (device && !["save", "remove", "list", "import"].includes(action)) ) {
            const control = device ? sendToDevice && sendToDevice.bind(null, device.ip) : sendMedia;
            if( !control ) invalid("The GuyStation player is unavailable.", 503);
            if( device && body.target !== undefined && !["menu", "media"].includes(body.target) ) invalid("Invalid device target.");
            if( action === "pointer" ) {
                const {target, dx, dy, click} = body;
                if( typeof target !== "string" || !/^(?:menu|media|pip|browser:\d{1,16}|game:[a-z0-9]{1,24})$/.test(target) ||
                    !Number.isInteger(dx) || !Number.isInteger(dy) || Math.abs(dx) > 384 || Math.abs(dy) > 384 ||
                    (click !== undefined && click !== "left" && click !== "right") ) invalid("Invalid pointer input.");
                return control(action, {dx, dy, click}, target, cancelled);
            }
            if( action === "key" ) {
                if( typeof body.key !== "string" || (!remoteKeys.has(body.key) && !/^[!-~]$/.test(body.key)) ) {
                    invalid("Invalid keyboard key.");
                }
                return control(action, body.key, body.target);
            }
            if( action === "text" ) {
                if( typeof body.text !== "string" || !body.text.length || body.text.length > 512 ||
                    /[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(body.text) ) {
                    invalid("Enter up to 512 characters on one line.");
                }
                return control(action, body.text, body.target);
            }
            if( !mediaCommands.has(action) ) invalid("Invalid media command.");
            return control(action);
        }
        if( action === "pointer" ) invalid("Pointer input is only available on GuyStation Media.");
        if( action === "key" || action === "text" ) invalid("Keyboard input is only available on GuyStation Media.");
        if( action === "list" ) return {remotes: list()};
        const importing = action === "import";
        const previous = !importing && saved.find(r => r.id === id);
        if( !previous && !importing && (id !== undefined || action !== "save") ) {
            invalid("This TV remote is no longer available.", 404);
        }
        if( action === "remove" ) {
            commit(saved.filter(r => r !== previous));
            return {remotes: list()};
        }
        if( action === "pairPower" ) {
            if( previous.type !== "frame" ) invalid("Power pairing is only available on Samsung The Frame.");
            const {powerKey} = await send(previous, action);
            if( cancelled() ) return;
            if( !saved.includes(previous) ) invalid("This TV remote changed during pairing. Reload the remotes and try again.", 409);
            commit(saved.map(r => r === previous ? {...r, powerKey} : r));
            return {id: previous.id, remotes: list()};
        }
        if( !importing && action !== "save" ) {
            const result = await send(previous, action);
            // Tizen may renew the pairing token when an approved client reconnects.
            if( commands.get(previous.type) === samsungCommand && result && result.key && result.key !== previous.key && saved.includes(previous) ) {
                commit(saved.map(r => r === previous ? {...r, key: result.key} : r));
            }
            return {};
        }

        const remote = profile(body);
        if( importing && commands.get(remote.type) === samsungCommand ) invalid("Add this Samsung TV and accept the pairing request.");
        const duplicate = () => saved.find(r => r.ip === remote.ip && r !== previous && (r.type === "media") === (remote.type === "media"));
        const existing = duplicate();
        if( existing && importing ) return {id: existing.id, remotes: list()};
        if( existing ) invalid(remote.type === "media" ? "That device address is already saved." : "That TV address is already saved.", 409);
        remote.id = previous ? previous.id : randomBytes(16).toString("hex");
        if( remote.type === "media" ) {
            commit(previous ? saved.map(r => r === previous ? remote : r) : [...saved, remote]);
            return {id: remote.id, remotes: list()};
        }
        const sameTV = previous && previous.ip === remote.ip && previous.type === remote.type;
        if( sameTV && previous.powerKey ) remote.powerKey = previous.powerKey;
        const newKey = remote.type === "bravia" && remote.key && (!sameTV || remote.key !== previous.key);
        if( !importing && !newKey ) {
            const keepKey = sameTV && !(["webos", "samsung", "frame"].includes(remote.type) && body.pairAgain);
            remote.key = keepKey ? previous.key : "";
        }
        if( remote.type === "bravia" && !/^[\x20-\x7e]{1,128}$/.test(remote.key) ) invalid("Enter the BRAVIA pre-shared key.");
        if( !importing && (!sameTV || newKey || body.pairAgain) ) {
            const result = await send(remote, "pair");
            if( result.key ) remote.key = result.key;
            if( remote.type === "samsung" && result.frame ) remote.type = "frame";
            remote.mac = remote.mac || normalizeMac(result.mac) || await learnedMac(remote.ip);
            if( cancelled() ) return;
            if( (previous && !saved.includes(previous)) || duplicate() ) {
                invalid("This TV remote changed during pairing. Reload the remotes and try again.", 409);
            }
        }
        commit(previous ? saved.map(r => r === previous ? remote : r) : [...saved, remote]);
        return {id: remote.id, remotes: list()};
    }

    // Keep this route ahead of general CORS, including browser preflight requests.
    router.options("/", (req, res) => res.sendStatus(403));
    router.post("/", checkRequest, express.json({limit: "2kb"}), async (req, res) => {
        let closed = false;
        res.once("close", () => { closed = true; });
        try {
            const result = await handle(req.body || {}, () => closed || res.destroyed);
            if( result ) res.json(result);
        } catch(err) {
            if( !closed ) res.status(err.status || 502).json({error: err.message});
        }
    });
    router.use((err, req, res, next) => {
        res.status(err.status === 413 ? 413 : 400).json({error: "Invalid TV remote request."});
    });
    return router;
}

module.exports = {createTvRemoteRouter, controlBrowserMedia, navigationKeys, remoteGameKeyArgs, remotePointerWindow};
