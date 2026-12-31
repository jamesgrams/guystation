"use strict";

const assert = require("assert");
const {once} = require("events");
const WebSocket = require("ws");
const net = require("net");
const {EventEmitter} = require("events");

async function run() {
    let legacyOnly = false, dropOffReply = false, denyOff = false;
    const tv = new WebSocket.Server({host: "127.0.0.1", port: 0,
        verifyClient: ({req}) => !(legacyOnly && req.headers["x-endpoint"] === "wss:")});
    await once(tv, "listening");
    const remote = {ip: "192.168.50.20", key: "", mac: ""};
    const origin = "wss://" + remote.ip + ":3001";
    let path = origin + "/resources/abc/netinput.pointer.sock";
    const connections = [], messages = [], presses = [];
    // Exercise real WebSocket frames against a loopback TV on an ephemeral port.
    const wsModule = require.cache[require.resolve("ws")];
    wsModule.exports = class LocalSocket extends WebSocket {
        constructor(url, options) {
            connections.push(url);
            super("ws://127.0.0.1:" + tv.address().port + new URL(url).pathname,
                {...options, headers: {"x-endpoint": new URL(url).protocol}});
            Object.defineProperty(this, "url", {value: url});
        }
    };
    const {webosCommand} = require("../src/lib/webos-remote");
    wsModule.exports = WebSocket;
    tv.on("connection", (ws, req) => {
        ws.on("message", raw => {
            if( req.url !== "/" ) return presses.push(String(raw));
            const message = JSON.parse(raw);
            messages.push(message);
            const reply = (type, payload) => ws.send(JSON.stringify({id: message.id, type, payload}));
            if( message.type === "register" ) {
                assert.strictEqual(message.payload.pairingType, "PROMPT");
                assert(message.payload.manifest.permissions.includes("CONTROL_MOUSE_AND_KEYBOARD"));
                assert.strictEqual(message.payload.manifest.signed, undefined);
                const key = message.payload["client-key"];
                if( key === "revoked" ) return reply("error", {});
                if( !key ) reply("response", {pairingType: "PROMPT"});
                reply("registered", {"client-key": "saved"});
            } else if( message.uri.endsWith("/getinfo") ) {
                reply("response", {wiredInfo: {macAddress: "00:00:00:00:00:00"},
                    wifiInfo: {ipAddress: remote.ip, macAddress: "ab:cd:12:34:56:78"}});
            } else if( message.uri.endsWith("/getPointerInputSocket") ) {
                reply("response", {socketPath: path});
            } else if( message.uri === "ssap://system/turnOff" ) {
                if( dropOffReply ) return ws.close();
                reply("response", {returnValue: !denyOff});
            }
            else reply("error", {});
        });
    });
    try {
        const sent = [];
        const createConnection = net.createConnection;
        const delay = global.setTimeout;
        let attempts = 0;
        try {
            global.setTimeout = (callback, ms) => {
                assert.strictEqual(ms, 1000);
                return setImmediate(callback);
            };
            net.createConnection = ({host, port}) => {
                assert.strictEqual(host, remote.ip);
                const probe = new EventEmitter();
                probe.destroy = () => {};
                const ready = ++attempts >= 3 && port === 3000;
                process.nextTick(() => probe.emit(ready ? "connect" : "timeout"));
                return probe;
            };
            await webosCommand({...remote, mac: "AA:BB:CC:DD:EE:FF"}, "wake", (...args) => sent.push(args));
            assert.strictEqual(attempts, 4, "wake waits for the legacy-only TV to come online");
            const requests = [], tryAgain = () => webosCommand({...remote, mac: "AA:BB:CC:DD:EE:FF"}, "wake",
                (...args) => requests.push(args));
            attempts = -8;
            await Promise.all([tryAgain(), tryAgain()]);
            assert.deepStrictEqual(requests, [...sent, ...sent], "Concurrent callers share both rounds for a slow TV");
            attempts = -100;
            await assert.rejects(webosCommand(remote, "wake", () => {}), /stayed offline/);
        } finally {
            net.createConnection = createConnection;
            global.setTimeout = delay;
        }
        assert.deepStrictEqual(sent, [
            ["AA:BB:CC:DD:EE:FF", remote.ip],
            ["AA:BB:CC:DD:EE:FF", remote.ip, "direct"]
        ], "a sleeping LG gets a direct wake after the broadcast, even if it stopped answering ARP");
        await assert.rejects(webosCommand(remote, "home"), /Pair this remote/);
        assert.deepStrictEqual(connections, [], "Wake and unpaired commands never prompt");
        const saved = await webosCommand(remote, "pair");
        assert.deepStrictEqual(saved, {key: "saved", mac: "AB:CD:12:34:56:78"});
        Object.assign(remote, saved);
        await webosCommand(remote, "select");
        await webosCommand(remote, "input");
        await webosCommand(remote, "0");
        await webosCommand(remote, "powerOff");
        assert.deepStrictEqual(connections, [origin, origin, path, origin]);
        assert.strictEqual(messages[2].payload["client-key"], "saved");
        assert.deepStrictEqual(presses, ["ENTER", "INPUT_HUB", "0"].map(key => "type:button\nname:" + key + "\n\n"));
        assert.strictEqual(messages[messages.length - 1].uri, "ssap://system/turnOff");
        await assert.rejects(webosCommand({...remote, key: "revoked"}, "home"), /Pair this remote/);
        path = "wss://192.168.50.99:3001/resources/abc/netinput.pointer.sock";
        await assert.rejects(webosCommand(remote, "left"), /valid remote input/);
        assert(!connections.includes(path));
        legacyOnly = true;
        const legacy = "ws://" + remote.ip + ":3000";
        path = legacy + "/resources/abc/netinput.pointer.sock";
        await webosCommand(remote, "back");
        assert.deepStrictEqual(connections.slice(-3), [origin, legacy, path]);
        await webosCommand(remote, "powerOff");
        assert.strictEqual(presses.pop(), "type:button\nname:BACK\n\n");
        dropOffReply = true;
        await webosCommand(remote, "powerOff");
        dropOffReply = false;
        denyOff = true;
        await assert.rejects(webosCommand(remote, "powerOff"), /declined/);
    } finally {
        tv.clients.forEach(client => client.terminate());
        await new Promise(resolve => tv.close(resolve));
    }
}

run().catch(err => { console.error(err); process.exitCode = 1; });
