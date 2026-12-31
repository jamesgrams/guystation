"use strict";

const assert = require("assert");
const childProcess = require("child_process");
const dgram = require("dgram");
const express = require("express");
const fs = require("fs");
const http = require("http");
const net = require("net");
const os = require("os");
const path = require("path");
const {EventEmitter, once} = require("events");
const {createTvRemoteRouter} = require("../src/lib/tv-remotes");

async function run() {
    const app = express();
    app.set("env", "test");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "guystation-tvs-"));
    const file = path.join(dir, "remotes.json");
    let changes = 0;
    const mediaCalls = [], mediaInputs = [], pointers = [];
    const mediaState = {title: "Film", paused: true, volume: 0.6};
    let mediaError;
    const launch = () => createTvRemoteRouter(file, () => { changes++; }, undefined, async (action, value, target) => {
        if( action === "pointer" ) {
            pointers.push({target, ...value});
            return {sent: true};
        }
        mediaCalls.push(action);
        if( action === "key" || action === "text" ) mediaInputs.push([action, value]);
        if( mediaError ) throw mediaError;
        return mediaState;
    });
    let router = launch();
    app.use("/tv-remote", (req, res, next) => router(req, res, next));
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = "http://127.0.0.1:" + server.address().port;
    const request = http.request;
    const createSocket = dgram.createSocket;
    const execFile = childProcess.execFile;
    const connect = net.createConnection;
    const interfaces = os.networkInterfaces;
    const readFile = fs.promises.readFile;
    const tv = {type: "webos", name: "LG", ip: "192.168.5.60", mac: "02-ab-cd-00-11-ff", action: "import",
        id: "legacy-id", key: "private-lg-key"};
    const packets = [], upstream = [];
    const probes = [], helpers = [];
    let offlineProbes = 0, helperError;
    childProcess.execFile = (command, args, options, done) => {
        helpers.push({command, args});
        process.nextTick(done, helperError);
    };
    net.createConnection = options => {
        assert.strictEqual(options.host, tv.ip);
        probes.push(options.port);
        const socket = new EventEmitter();
        socket.destroy = () => {};
        const online = offlineProbes === 0;
        if( !online ) offlineProbes--;
        process.nextTick(() => socket.emit(online && options.port === 3001 ? "connect" : "error"));
        return socket;
    };
    let closed = 0, sendError = null, bindError = null, holdPair;

    function post(data, from = origin, contentType = "application/json", headers = {}) {
        return new Promise((resolve, reject) => {
            const req = request(origin + "/tv-remote", {
                method: "POST", headers: {"Content-Type": contentType, ...(from ? {Origin: from} : {}), ...headers}
            }, res => {
                let text = "";
                res.on("data", chunk => { text += chunk; });
                res.on("end", () => resolve({code: res.statusCode, text, headers: res.headers}));
            });
            req.on("error", reject);
            req.end(typeof data === "string" ? data : JSON.stringify(data));
        });
    }

    // The router and browser request use real loopback HTTP. Replace TV and
    // Wake-on-LAN traffic at the network boundary, including ARP fallback.
    http.request = (options, onResponse) => {
        upstream.push(options);
        const req = new EventEmitter();
        req.end = () => {
            const reply = () => {
                const response = new EventEmitter();
                response.statusCode = 200;
                response.setEncoding = () => {};
                onResponse(response);
                response.emit("data", options.port === 80 ? '{"result":[{"model":"BRAVIA"}]}' :
                    "<device-info><network-type>wifi</network-type></device-info>");
                response.emit("end");
                req.emit("close");
            };
            if( holdPair && options.path === "/query/device-info" ) holdPair(reply);
            else process.nextTick(reply);
        };
        return req;
    };
    fs.promises.readFile = async filename => {
        assert.strictEqual(filename, "/proc/net/arp");
        return "192.168.5.61 0x1 0x2 02:11:22:33:44:55 * eth0\n" +
            "192.168.5.60 0x1 0x0 00:00:00:00:00:00 * eth0\n" +
            "192.168.5.60 0x1 0x2 02:aa:bb:cc:dd:ff * eth0\n";
    };
    os.networkInterfaces = () => ({
        other: [{address: "10.0.1.2", netmask: "255.255.255.0"}],
        local: [{address: "fe80::1"}, {address: "192.168.4.10", netmask: "255.255.254.0"}]
    });
    dgram.createSocket = type => {
        const socket = new EventEmitter();
        const record = {type};
        socket.bind = (port, address, ready) => {
            record.bind = [port, address];
            if( bindError ) process.nextTick(() => socket.emit("error", bindError));
            else process.nextTick(ready);
        };
        socket.setBroadcast = enabled => { record.enabled = enabled; };
        socket.close = () => {
            closed++;
            if( bindError ) throw new Error("Socket was never opened");
        };
        socket.send = (packet, port, address, done) => {
            packets.push({...record, packet, port, address});
            process.nextTick(done, sendError);
        };
        return socket;
    };

    try {
        assert.strictEqual((await post(tv, "https://example.org")).code, 403);
        const proxy = {Host: "station.example", "Sec-Fetch-Site": "same-origin"};
        const viaProxy = data => post(data, "https://station.example", "application/json", proxy);

        // The built-in player is available even before the first TV is paired.
        const media = action => ({id: "guystation", action});
        assert.strictEqual((await post(media("playPause"), "https://example.org")).code, 403);
        for( const action of ["wake", "powerOff", "save", "remove", "constructor", "Escape", "Tab", "Enter", "key"] ) {
            assert.strictEqual((await post(media(action))).code, 400);
        }
        const actions = ["status", "playPause", "rewind", "forward", "previous", "next", "mute", "volumeUp", "volumeDown",
            "up", "down", "left", "right", "select"];
        for( const action of actions ) {
            const response = await viaProxy(media(action));
            assert.strictEqual(response.code, 200);
            assert.deepStrictEqual(JSON.parse(response.text), mediaState);
        }
        assert.deepStrictEqual(mediaCalls, actions);
        const pointer = {...media("pointer"), target: "menu", dx: 0, dy: 0};
        assert.strictEqual((await post(pointer, "https://example.org")).code, 403);
        assert.strictEqual((await post({...pointer, id: "tv"})).code, 400);
        for( const target of [undefined, null, 0, [], {}, "", "  ", "shadow", "browser:", "menu\\n", "game:1/2"] ) {
            assert.strictEqual((await post({...pointer, target})).code, 400);
        }
        for( const delta of [undefined, null, "1", [1], {}, false, 0.5, 385, -385] ) {
            for( const axis of ["dx", "dy"] ) assert.strictEqual((await post({...pointer, [axis]: delta})).code, 400);
        }
        for( const click of [null, false, 1, ["left"], "middle", "LEFT", "", "left\\n"] ) {
            assert.strictEqual((await post({...pointer, click})).code, 400);
        }
        assert.deepStrictEqual(pointers, [], "Never pass invalid or cross-origin motion to the desktop");
        for( const [target, click] of [["menu"], ["media", "left"], ["browser:123", "right"], ["pip"], ["game:42"], ["game:steam"]] ) {
            const movement = {target, dx: -384, dy: 384, click};
            const reply = await viaProxy({...pointer, ...movement});
            assert.strictEqual(reply.code, 200);
            assert.deepStrictEqual(JSON.parse(reply.text), {sent: true});
            assert.deepStrictEqual(pointers.pop(), movement);
        }
        const keyboard = (action, value) => ({...media(action), [action]: value});
        assert.strictEqual((await post(keyboard("key", "m"), "https://example.org")).code, 403);
        for( const key of [undefined, null, false, 77, ["m"], {}, "", " ", "\r", "m\n", "é", "Escape", "Control",
            "Meta", "F11", "Control+w", "constructor", "__proto__", "not a key"] ) {
            assert.strictEqual((await post(keyboard("key", key))).code, 400, "Invalid remote key " + JSON.stringify(key));
        }
        for( const text of [undefined, null, 1, ["abc"], "", "a\tb", "a\nb", "a\rb", "\0", "a\x7f", "\x80", "a\x85b",
            "\x9f", "a\u2028b", "a\u2029b", "x".repeat(511) + "🐾"] ) {
            assert.strictEqual((await post(keyboard("text", text))).code, 400, "Invalid remote text " + JSON.stringify(text));
        }
        assert.deepStrictEqual(mediaCalls, actions, "rejected input must never reach the station");
        const printable = Array.from({length: 94}, (_, i) => String.fromCharCode(33 + i));
        const keys = [...printable, "Space", "Enter", "Tab", "Backspace", "Delete", "Home", "End", "PageUp", "PageDown",
            "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
        const texts = ["m", "  Café 🎬  ", "x".repeat(510) + "🐾"];
        for( const [action, values] of [["key", keys], ["text", texts]] ) {
            for( const value of values ) {
                const reply = await viaProxy(keyboard(action, value));
                assert.strictEqual(reply.code, 200, "Remote " + action + " " + JSON.stringify(value));
                assert.deepStrictEqual(JSON.parse(reply.text), mediaState);
            }
        }
        assert.deepStrictEqual(mediaInputs, [...keys.map(key => ["key", key]), ...texts.map(text => ["text", text])]);
        assert.deepStrictEqual(JSON.parse((await post({action: "list"})).text), {remotes: []});
        assert.strictEqual(fs.existsSync(file), false);
        assert.strictEqual(changes, 0);

        const invalid = {...tv, ip: ""};
        // Reach address validation through an HTTPS-to-HTTP proxy without sending anything to a TV.
        assert.strictEqual((await post(invalid, "https://station.example", "application/json", proxy)).code, 400);
        assert.strictEqual((await post(invalid, "https://station.example", "application/json", {Host: "STATION.example:443"})).code, 400);
        assert.strictEqual((await post(invalid, null, "application/json", {Referer: origin + "/?is_server="})).code, 400);
        assert.strictEqual((await post(invalid, null, "application/json", proxy)).code, 400);
        assert.strictEqual((await post(invalid, null)).code, 403);
        assert.strictEqual((await post(invalid, "null", "application/json", {Referer: origin})).code, 403);
        assert.strictEqual((await post(invalid, "https://elsewhere.example", "application/json", proxy)).code, 403);
        assert.strictEqual((await post(invalid, "https://station.example:8443", "application/json", proxy)).code, 403);
        assert.strictEqual((await post(invalid, origin, "application/json", {"Sec-Fetch-Site": "cross-site"})).code, 403);
        assert.strictEqual((await post(tv, origin, "text/plain")).code, 415);
        const malformed = await post('{"key":"secret",');
        assert.strictEqual(malformed.code, 400);
        assert(JSON.parse(malformed.text).error && !malformed.text.includes("secret"));
        const oversized = await post({...tv, key: "x".repeat(3000)});
        assert.strictEqual(oversized.code, 413);
        assert(JSON.parse(oversized.text).error);
        for( const ip of ["8.8.8.8", "127.0.0.1", "169.254.169.254", "172.32.1.1", "192.168.5.60:80",
            "http://192.168.5.60/", "localhost", "192.168.005.60", "::1", null] ) {
            assert.strictEqual((await post({...tv, ip})).code, 400);
        }
        for( const mac of ["ff:ff:ff:ff:ff:ff", "00:00:00:00:00:00", "03:11:22:33:44:55", "abc"] ) {
            assert.strictEqual((await post({...tv, mac})).code, 400);
        }
        assert.strictEqual((await post({...tv, type: "constructor"})).code, 400);
        assert.strictEqual((await post({...tv, action: "wake"})).code, 404);
        const initial = await post(tv);
        assert.strictEqual(initial.code, 200);
        const {id} = JSON.parse(initial.text);
        assert(id && id !== tv.id);
        assert.strictEqual((await post({id, action: "key", key: "m"})).code, 400);
        assert.strictEqual((await post({id, action: "text", text: "hello"})).code, 400);
        assert(!initial.text.includes(tv.key));
        assert.strictEqual(changes, 1);
        const duplicate = await post({...tv, name: "Another LG", key: "other-key"});
        assert.strictEqual(duplicate.text, initial.text);
        assert.strictEqual(changes, 1);
        assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
        assert.strictEqual(JSON.parse(fs.readFileSync(file))[0].key, tv.key);
        router = launch();
        const reopened = JSON.parse((await post({action: "list"})).text);
        assert.deepStrictEqual(reopened, {remotes: [{
            id, name: tv.name, ip: tv.ip, type: tv.type, mac: "02:AB:CD:00:11:FF"
        }]});
        mediaError = new Error("No media is playing");
        const idle = await post(media("playPause"));
        assert.strictEqual(idle.code, 502);
        assert.strictEqual(JSON.parse(idle.text).error, mediaError.message);
        mediaError = null;
        assert.deepStrictEqual(JSON.parse((await post(media("status"))).text), mediaState);
        assert.deepStrictEqual(JSON.parse((await post({action: "list"})).text), reopened);
        assert.strictEqual(changes, 1);
        assert.strictEqual((await post({action: "pair", id})).code, 400);
        const edit = {id, action: "save", name: "Bedroom", ip: tv.ip, type: tv.type, mac: ""};
        assert.strictEqual((await post(edit)).code, 200);
        assert.strictEqual(JSON.parse(fs.readFileSync(file))[0].key, tv.key);
        const wake = {id, action: "wake"};
        assert.strictEqual((await post(wake)).code, 502);
        assert.strictEqual((await post({...edit, mac: tv.mac})).code, 200);
        const other = await post({...tv, ip: "192.168.7.60"});
        const otherId = JSON.parse(other.text).id;
        assert.strictEqual((await post({action: "wake", id: otherId})).code, 502);
        assert.strictEqual((await post({action: "remove", id: otherId})).code, 200);
        assert.strictEqual(packets.length, 0);
        assert.strictEqual(upstream.length, 0);

        const result = await viaProxy({...wake, ip: "192.168.4.11", mac: "02:12:34:56:78:90"});
        assert.strictEqual(result.code, 200);
        assert.strictEqual(result.headers["cache-control"], "no-store");
        assert.deepStrictEqual(probes, [3001, 3000]);
        assert.deepStrictEqual(helpers, [], "no direct helper for an already responsive LG");
        assert.strictEqual(packets.length, 12);
        packets.forEach((entry, i) => {
            assert.deepStrictEqual(entry, {
                type: "udp4", bind: [0, "192.168.4.10"], enabled: true, port: i % 4 < 2 ? 9 : 7,
                address: i % 2 ? "255.255.255.255" : "192.168.5.255",
                packet: Buffer.from("ff".repeat(6) + "02abcd0011ff".repeat(16), "hex")
            });
        });
        assert.strictEqual(closed, 1);
        sendError = new Error("mock send failure");
        const failed = await post(wake);
        assert.strictEqual(failed.code, 502);
        assert(!failed.text.includes(sendError.message));
        assert.strictEqual(closed, 2);
        bindError = new Error("mock bind failure");
        assert.strictEqual((await post(wake)).code, 502);
        assert.strictEqual(closed, 3);
        assert.strictEqual(packets.length, 24);
        bindError = sendError = null;

        // The sleeping TV ignores both control ports after broadcast. An untrusted
        // client cannot override either address or the server's local interface.
        offlineProbes = 2;
        const asleep = await viaProxy({...wake, ip: "192.168.4.11", mac: "02:12:34:56:78:90", interface: "other"});
        assert.strictEqual(asleep.code, 200);
        assert.deepStrictEqual(helpers, [{
            command: "/usr/bin/python3",
            args: ["-I", path.resolve(__dirname, "../scripts/tv-wake.py"), "local", "192.168.4.10",
                tv.ip, "02:AB:CD:00:11:FF"]
        }]);
        assert.strictEqual(packets.length, 36);
        offlineProbes = 2;
        helperError = new Error("no raw socket permission");
        assert.strictEqual((await post(wake)).code, 200);
        assert.strictEqual(helpers.length, 2);
        assert.strictEqual(packets.length, 54);
        assert(packets.slice(-6).every((p, i) => p.address === tv.ip && p.port === (i % 2 ? 7 : 9) &&
            p.packet.equals(packets[0].packet)), "fall back to normal UDP unicast without raw socket access");

        assert.strictEqual((await post({id, action: "remove"})).code, 200);
        assert.strictEqual((await post(wake)).code, 404);
        const pair = {type: "roku", name: "TCL", ip: tv.ip, action: "save"};
        const learned = await viaProxy(pair);
        assert.strictEqual(learned.code, 200);
        const rokuId = JSON.parse(learned.text).id;
        assert.strictEqual(JSON.parse(learned.text).remotes[0].mac, "02:AA:BB:CC:DD:FF");
        const manual = await post({...pair, id: rokuId, mac: tv.mac});
        assert.strictEqual(JSON.parse(manual.text).remotes[0].mac, "02:AB:CD:00:11:FF");
        assert.strictEqual((await post(pair)).code, 409);
        assert.strictEqual(upstream.length, 1);
        assert.strictEqual(upstream[0].path, "/query/device-info");
        assert.strictEqual((await viaProxy({action: "volumeUp", id: rokuId, ip: "192.168.4.2"})).code, 200);
        assert.deepStrictEqual([upstream[1].method, upstream[1].host, upstream[1].port, upstream[1].path],
            ["POST", tv.ip, 8060, "/keypress/VolumeUp"]);

        const sony = {action: "save", type: "bravia", name: "Office", ip: "192.168.4.21", key: "secret-psk"};
        const paired = await post(sony);
        assert.strictEqual(paired.code, 200);
        assert(!paired.text.includes(sony.key));
        const sonyId = JSON.parse(paired.text).id;
        assert.strictEqual((await post({...sony, id: sonyId, name: "Sony", key: ""})).code, 200);
        assert.strictEqual((await post({...sony, id: sonyId, ip: "192.168.4.22", key: ""})).code, 400);
        assert.strictEqual(upstream.length, 3, "no pairing on rename and no saved key sent to another IP");
        assert.strictEqual((await viaProxy({action: "select", id: sonyId})).code, 200);
        assert.strictEqual(upstream[3].headers["X-Auth-PSK"], sony.key);
        assert.strictEqual(upstream[3].host, sony.ip);

        // Saving changes on one TV during another TV's pairing must not lose edits
        // or allow a late response to resurrect a removed profile.
        const waiting = new Promise(resolve => { holdPair = resolve; });
        const pending = post({...pair, id: rokuId, pairAgain: true});
        const finishPair = await waiting;
        holdPair = null;
        assert.strictEqual((await post({action: "remove", id: rokuId})).code, 200);
        finishPair();
        assert.strictEqual((await pending).code, 409);
        const final = JSON.parse((await post({action: "list"})).text);
        assert.deepStrictEqual(final.remotes.map(r => r.name), ["Sony"]);

        const delayed = new Promise(resolve => { holdPair = resolve; });
        const connection = once(server, "connection");
        const aborted = request(origin + "/tv-remote", {
            method: "POST", headers: {"Content-Type": "application/json", Origin: origin}
        });
        aborted.on("error", () => {});
        aborted.end(JSON.stringify(pair));
        const reply = await delayed;
        const disconnected = once((await connection)[0], "close");
        aborted.destroy();
        await disconnected;
        reply();
        holdPair = null;
        assert.deepStrictEqual(JSON.parse((await post({action: "list"})).text), final);

        fs.writeFileSync(file, "corrupt-file-with-secret");
        router = launch();
        const broken = await post(pair);
        assert.strictEqual(broken.code, 500);
        assert(!broken.text.includes("secret"));
        assert.strictEqual(fs.readFileSync(file, "utf8"), "corrupt-file-with-secret");
    } finally {
        childProcess.execFile = execFile;
        net.createConnection = connect;
        fs.promises.readFile = readFile;
        http.request = request;
        dgram.createSocket = createSocket;
        os.networkInterfaces = interfaces;
        server.close();
        if( fs.existsSync(file) ) fs.unlinkSync(file);
        fs.rmdirSync(dir);
    }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
