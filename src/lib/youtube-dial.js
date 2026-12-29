"use strict";

const dgram = require("dgram");
const express = require("express");
const os = require("os");
const {isIPv4} = require("net");
const {createHash} = require("crypto");

const group = "239.255.255.250";
const service = "urn:dial-multiscreen-org:service:dial:1";
const origins = new Set(["https://www.youtube.com", "https://youtube.com", "https://m.youtube.com",
    "package:com.google.android.youtube", "package:com.google.ios.youtube"]);

function deviceId() {
    // Keep the public identifier stable without advertising a MAC or machine ID.
    let machine = os.hostname();
    try { machine = require("fs").readFileSync("/etc/machine-id", "utf8").trim() || machine; }
    catch (_) { /* A hostname is sufficient on systems without a machine ID. */ }
    const id = createHash("sha256").update("GuyStation YouTube DIAL:" + machine).digest("hex");
    return [id.slice(0, 8), id.slice(8, 12), "8" + id.slice(13, 16), "a" + id.slice(17, 20), id.slice(20, 32)].join("-");
}

function privateAddress(ip) {
    return isIPv4(ip) && /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(ip);
}

function asNumber(ip) {
    return ip.split(".").reduce((n, octet) => (n << 8) | Number(octet), 0);
}

function pairingCode(body) {
    if (!body) return "";
    const params = new URLSearchParams(body);
    for (const [key, value] of params) {
        if (key === "pairingCode" || (key === "theme" && value === "cl") ||
            (key === "dialLaunch" && ["watch", "browse"].includes(value))) continue;
        return null;
    }
    const codes = params.getAll("pairingCode");
    if (!codes.length && params.has("theme")) return "";
    return codes.length === 1 && /^[a-zA-Z0-9_-]{6,128}$/.test(codes[0]) ? codes[0] : null;
}

// The native YouTube app discovers the TV over SSDP. After launch YouTube
// handles the playback session itself. DIAL only starts and stops its player.
module.exports = function createYoutubeDial({port, launch, running, stop, name = "GuyStation",
    createSocket = dgram.createSocket, networkInterfaces = os.networkInterfaces}) {
    const router = express.Router({caseSensitive: true});
    const uuid = "uuid:" + deviceId();
    const friendlyName = name.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const networks = new Map();
    let socket, starting, refresh, pending = false;
    const enabled = () => !!socket && networks.size > 0;
    const base = ip => "http://" + ip + ":" + port + "/dial";

    function localInterface(remote, local) {
        if (!privateAddress(remote)) return;
        for (const [ip, mask] of networks) {
            if ((!local || local === ip) && remote !== ip && !((asNumber(remote) ^ asNumber(ip)) & mask)) return ip;
        }
    }

    function join() {
        const interfaces = Object.values(networkInterfaces()).flat().filter(i =>
            !i.internal && privateAddress(i.address) && isIPv4(i.netmask) && asNumber(i.netmask));
        for (const ip of networks.keys()) {
            if (!interfaces.some(i => i.address === ip)) {
                networks.delete(ip);
                try { socket.dropMembership(group, ip); } catch (_) { /* Already gone. */ }
            }
        }
        for (const {address, netmask} of interfaces) {
            if (!networks.has(address)) {
                try { socket.addMembership(group, address); } catch (_) { continue; }
            }
            networks.set(address, asNumber(netmask));
        }
    }

    function discover(message, remote) {
        if (message.length > 2048 || !remote.port) return;
        const text = message.toString("latin1");
        if (!/^M-SEARCH \* HTTP\/1\.1\r?\n/i.test(text) || !/^man:\s*"ssdp:discover"\s*$/im.test(text)) return;
        const target = /^st:[ \t]*([^\s]+)[ \t]*\r?$/im.exec(text);
        if (!target || ![service, "ssdp:all"].includes(target[1].toLowerCase())) return;
        const local = localInterface(remote.address);
        if (!local) return;
        const response = ["HTTP/1.1 200 OK", "CACHE-CONTROL: max-age=60", "EXT:",
            "LOCATION: " + base(local) + "/dd.xml", "SERVER: Linux/1.0 UPnP/1.0 GuyStation/1.0",
            "ST: " + service, "USN: " + uuid + "::" + service, "", ""].join("\r\n");
        socket.send(response, remote.port, remote.address, () => {});
    }

    function close(error) {
        clearInterval(refresh);
        networks.clear();
        if (!socket) return;
        const old = socket;
        socket = null;
        if (starting) starting.reject(error || new Error("YouTube discovery stopped."));
        starting = null;
        try { old.close(); } catch (_) { /* Socket failed before binding. */ }
    }

    async function start() {
        if (starting) return starting.promise;
        if (socket) return;
        const udp = socket = createSocket({type: "udp4", reuseAddr: true});
        const ready = new Promise((resolve, reject) => {
            starting = {resolve, reject};
        });
        starting.promise = ready;
        udp.on("error", err => { if (socket === udp) close(err); });
        udp.on("message", (packet, remote) => { if (socket === udp) discover(packet, remote); });
        function refreshMembership() {
            if (socket !== udp) return;
            try { join(); } catch (err) { close(err); }
        }
        try {
            udp.bind(1900, () => {
                refreshMembership();
                if (socket !== udp) return;
                if (!enabled()) return close(new Error("No private network available for YouTube Cast."));
                refresh = setInterval(refreshMembership, 30000).unref();
                starting.resolve();
                starting = null;
            });
        } catch (err) { close(err); }
        return ready;
    }

    router.use((req, res, next) => {
        if (!enabled()) return res.sendStatus(404);
        const local = req.socket.localAddress.replace(/^::ffff:/, "");
        const remote = req.socket.remoteAddress.replace(/^::ffff:/, "");
        const {origin, host} = req.headers;
        // Never accept this service through the public web proxy or use
        // request headers to decide where to send the phone.
        if (!localInterface(remote, local) || host !== local + ":" + port ||
            Object.keys(req.headers).some(key => /^(forwarded$|x-forwarded-|x-real-ip$|via$)/.test(key)) ||
            (origin !== undefined && !origins.has(origin))) return res.sendStatus(403);
        if (origin) res.set("Access-Control-Allow-Origin", origin);
        res.set("Cache-Control", "no-store");
        res.locals.base = base(local);
        res.locals.receiver = socket;
        next();
    });
    router.get("/dd.xml", (req, res) => {
        res.set("Application-URL", res.locals.base + "/apps/").type("text/xml").send(
            '<?xml version="1.0"?><root xmlns="urn:schemas-upnp-org:device-1-0">' +
            '<specVersion><major>1</major><minor>0</minor></specVersion><device>' +
            '<deviceType>urn:dial-multiscreen-org:device:dial:1</deviceType>' +
            '<friendlyName>' + friendlyName + '</friendlyName><manufacturer>GuyStation</manufacturer>' +
            '<modelName>GuyStation</modelName><UDN>' + uuid + '</UDN></device></root>');
    });
    const appPath = /^\/apps\/+YouTube\/?$/;
    router.get(appPath, (req, res) => {
        const state = running() ? '<state>running</state><link rel="run" href="run"/>' : '<state>stopped</state>';
        res.type("text/xml").send('<?xml version="1.0" encoding="UTF-8"?>' +
            '<service xmlns="urn:dial-multiscreen-org:schemas:dial" dialVer="2.1">' +
            '<name>YouTube</name><options allowStop="true"/>' + state + '</service>');
    });
    async function change(res, action, success) {
        if (res.locals.receiver !== socket || !enabled()) return res.sendStatus(404);
        if (pending) return res.sendStatus(503);
        pending = true;
        try {
            if (await action()) success();
            else res.sendStatus(503);
        } catch (_) { res.sendStatus(503); }
        finally { pending = false; }
    }
    router.post(appPath, express.raw({type: () => true, limit: 1024, inflate: false}), (req, res) => {
        const code = pairingCode(Buffer.isBuffer(req.body) ? req.body.toString() : "");
        if (code === null) return res.sendStatus(400);
        change(res, () => launch(code), () => res.location(res.locals.base + "/apps/YouTube/run").sendStatus(201));
    });
    router.delete(/^\/apps\/+YouTube\/run\/?$/, (req, res) => {
        if (!running()) return res.sendStatus(404);
        change(res, stop, () => res.sendStatus(200));
    });
    router.use((err, req, res, next) => res.sendStatus(err.status === 413 ? 413 : 400));
    router.use((req, res) => res.sendStatus(404));
    return {router, start, close, enabled};
};
