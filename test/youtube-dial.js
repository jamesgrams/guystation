"use strict";

const assert = require("assert");
const express = require("express");
const http = require("http");
const {EventEmitter, once} = require("events");
const createYoutubeDial = require("../src/lib/youtube-dial");

async function run() {
    const ip = "192.168.1.12", phone = "192.168.1.44";
    const target = "urn:dial-multiscreen-org:service:dial:1";
    const path = "/dial/apps/YouTube";
    const code = "08f5b46d-f027-4ce5-82dc-aae8d7ff97ea";
    const joins = [], replies = [], launches = [];
    let active = false, busy = false, udp, remote = phone, local = ip, failBind, noNetwork;
    // The only real connection is loopback. Simulate the LAN addresses on
    // the receiving socket, without connecting to any TV or multicast group.
    const app = express();
    const server = http.createServer(app);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const {port} = server.address();
    const host = ip + ":" + port;
    app.use((req, res, next) => {
        Object.defineProperties(req.socket, {
            localAddress: {value: "::ffff:" + local},
            remoteAddress: {value: "::ffff:" + remote}
        });
        next();
    });
    const receiver = createYoutubeDial({
        port, name: "Living & Kitchen <TV>",
        running: () => active,
        async launch(value) {
            if (busy) return false;
            launches.push(value);
            return active = true;
        },
        async stop() { active = false; return true; },
        networkInterfaces: () => noNetwork ? {} : {eth0: [ip, "10.10.0.12", "203.0.113.1", "::1"]
            .map(address => ({address, netmask: "255.255.255.0"}))},
        createSocket(options) {
            assert.deepStrictEqual(options, {type: "udp4", reuseAddr: true});
            const socket = udp = new EventEmitter();
            socket.bind = (port, cb) => {
                assert.strictEqual(port, 1900);
                process.nextTick(() => failBind ? socket.emit("error", new Error("Bind failed")) : cb());
            };
            socket.addMembership = (group, address) => {
                assert.strictEqual(group, "239.255.255.250");
                joins.push(address);
            };
            socket.send = (message, port, address) => replies.push({message, port, address});
            socket.close = () => { socket.closed = true; };
            return socket;
        }
    });
    app.use("/dial", receiver.router);
    function request(method, path, body = "", headers = {}) {
        return new Promise((resolve, reject) => {
            const req = http.request({host: "127.0.0.1", port, method, path, headers: {Host: host, ...headers}}, res => {
                let text = "";
                res.on("data", chunk => { text += chunk; });
                res.on("end", () => resolve({text, headers: res.headers, status: res.statusCode}));
            });
            req.on("error", reject);
            req.end(body);
        });
    }
    function search(address, st = target) {
        const message = 'M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nST: ' + st + '\r\n\r\n';
        udp.emit("message", Buffer.from(message), {address, port: 3001});
    }
    try {
        assert(!receiver.enabled());
        assert.strictEqual((await request("GET", path)).status, 404);
        await Promise.all([receiver.start(), receiver.start()]);
        assert(receiver.enabled());
        assert.deepStrictEqual(joins, [ip, "10.10.0.12"]);
        search("203.0.113.55");
        search("192.168.2.19");
        search(phone, "upnp:rootdevice");
        search(phone);
        search("10.10.0.17");
        assert.strictEqual(replies.length, 2);
        assert.strictEqual(replies[0].port, 3001);
        assert.strictEqual(replies[0].address, phone);
        assert(replies[0].message.includes("LOCATION: http://" + host + "/dial/dd.xml\r\n"));
        assert(replies[1].message.includes("LOCATION: http://10.10.0.12:"));
        const desc = await request("GET", "/dial/dd.xml");
        assert.strictEqual(desc.headers["application-url"], "http://" + host + "/dial/apps/");
        assert(desc.text.includes("<friendlyName>Living &amp; Kitchen &lt;TV&gt;</friendlyName>"));
        const uuid = /<UDN>(uuid:[a-f0-9-]+)<\/UDN>/.exec(desc.text)[1];
        assert(replies[0].message.includes("USN: " + uuid + "::" + target));
        const origin = "package:com.google.android.youtube";
        const state = await request("GET", path + "?clientDialVer=2.1", "", {Origin: origin});
        assert.strictEqual(state.headers["access-control-allow-origin"], origin);
        assert(state.text.includes("<state>stopped</state>"));
        assert.strictEqual((await request("GET", "/dial/apps/Netflix")).status, 404);
        for (const headers of [{Origin: "https://unrelated.invalid"}, {Origin: "null"}, {Host: "public.example"},
            {"X-Forwarded-For": phone}, {Via: "proxy"}, {Forwarded: "for=" + phone}]) {
            assert.strictEqual((await request("POST", path, "", headers)).status, 403);
        }
        for (remote of ["127.0.0.1", "203.0.113.2", "10.10.0.17", "192.168.2.44", ip]) {
            assert.strictEqual((await request("POST", path)).status, 403);
        }
        remote = phone;
        for (const body of ["https://example.com", "pairingCode=hello%0Axyz", "pairingCode=aa",
            "pairingCode=abcdef&pairingCode=abcdef", "theme=cl&url=http://localhost", "pairingCode=" + "x".repeat(129)]) {
            assert.strictEqual((await request("POST", path, body)).status, 400);
        }
        assert.strictEqual((await request("POST", path, "x".repeat(1025))).status, 413);
        assert.strictEqual((await request("DELETE", path + "/run")).status, 404);
        assert.deepStrictEqual(launches, []);
        const result = await request("POST", path, "pairingCode=" + code + "&theme=cl&dialLaunch=watch",
            {Origin: "package:com.google.ios.youtube", "Content-Type": "text/plain"});
        assert.strictEqual(result.status, 201);
        assert.strictEqual(result.headers.location, "http://" + host + path + "/run");
        assert.deepStrictEqual(launches, [code]);
        assert((await request("GET", path)).text.includes('<state>running</state><link rel="run" href="run"/>'));
        assert.strictEqual((await request("DELETE", path + "/run")).status, 200);
        assert(!active);
        busy = true;
        assert.strictEqual((await request("POST", path)).status, 503);
        busy = false;
        assert.strictEqual((await request("POST", "/dial/apps//YouTube")).status, 201);
        assert.deepStrictEqual(launches, [code, ""]);
        receiver.close();
        assert(udp.closed && !receiver.enabled());
        search(phone);
        assert.strictEqual(replies.length, 2);
        assert.strictEqual((await request("POST", path)).status, 404);
        failBind = true;
        await assert.rejects(receiver.start(), /Bind failed/);
        assert(udp.closed && !receiver.enabled());
        failBind = false;
        noNetwork = true;
        await assert.rejects(receiver.start(), /private network/);
        noNetwork = false;
        const starting = receiver.start();
        receiver.close();
        await assert.rejects(starting, /stopped/);
        await receiver.start();
        assert((await request("GET", "/dial/dd.xml")).text.includes(uuid));
        udp.emit("error", new Error("Network lost"));
        assert(!receiver.enabled());
        console.log("YouTube DIAL discovery, LAN restrictions, pairing, controls and shutdown passed.");
    } finally {
        receiver.close();
        server.close();
    }
}

run().catch(err => { console.error(err); process.exitCode = 1; });
