"use strict";

const assert = require("assert");
const http = require("http");
const {EventEmitter} = require("events");
const video = {kind: "video", title: "Clip", url: "/systems/media/clip.mp4"};
const browser = {kind: "browser", title: "Live TV", siteUrl: "https://example.test/watch", script: ["trusted()"]};
const clip = {system: "media", game: "Clip", parents: ["My Videos"], playerId: "default"};
const link = {url: browser.siteUrl, playerDevice: "device", playerId: "default"};
const workers = [];
const resolved = [];
let release;
const io = require("../src/lib/socket-server")(http.createServer(), {
    resolvePip(source) {
        resolved.push(source);
        if (source.game === "pending") return new Promise(resolve => { release = resolve; });
        if (source.game === "missing") throw new Error("Private catalog path");
        if (source.game === "blocked") throw Object.assign(new Error(), {userMessage: "Restricted"});
        return source.system === "media" ? video : browser;
    },
    pipWorker() {
        const worker = new EventEmitter();
        worker.commands = [];
        worker.send = message => worker.commands.push(message);
        workers.push(worker);
        return worker;
    }
});

// Run the same handlers as a real client, with a controllable resolver and
// capture worker. Outgoing messages cannot accidentally feed back into them.
function connect(name, tv = false) {
    const input = new EventEmitter(), messages = [];
    const socket = {id: name, on: input.on.bind(input), emit: (type, data) => messages.push({type, data})};
    for (const handler of io.listeners("connection")) handler(socket);
    const send = (type, ...args) => input.emit(type, ...args);
    const request = (type, ...args) => new Promise(resolve => send(type, ...args, resolve));
    send("mirror-register", {name});
    if (tv !== null) send("pip-register", {tv});
    return {send, request, list: () => request("pip-list"),
        invite: (id, source = clip) => request("pip-invite", {id, source, muteMode: "browser"}),
        read(type) { return messages.filter(message => message.type === type).map(message => message.data); }};
}

async function run() {
    const a = connect("A"), b = connect("B"), tv = connect("TV", true), old = connect("Old", null);
    const screens = await a.list();
    const [{id: sender}, {id: target}, {id: desktop}] = screens;
    assert.deepStrictEqual(screens.map(({name, self, tv}) => [name, self, tv]),
        [["A", true, false], ["B", false, false], ["TV", false, true]]);
    assert.notStrictEqual(target, "B");
    const legacy = (await a.request("mirror-list")).find(item => item.name === "Old");
    assert((await a.invite(legacy.id)).error);
    assert((await old.invite(target)).error);
    assert((await a.invite(desktop)).error);
    for (const source of [{...link, script: ["untrusted()"]}, {...clip, script: []}, {...clip, url: link.url},
        {...clip, system: "dos"}, {...clip, parents: [5]}, null]) assert((await a.invite(target, source)).error);
    assert.strictEqual(resolved.length, 0);
    assert.strictEqual((await a.invite(target, {...clip, game: "blocked"})).error, "Restricted");
    assert(!(await a.invite(target, {...clip, game: "missing"})).error.includes("Private"));

    const pending = await a.invite(target);
    assert.deepStrictEqual(b.read("pip-invite"), [{...pending, name: "A", kind: "video", title: "Clip",
        muteMode: "browser", self: false}]);
    assert(!(await tv.request("mirror-list")).find(item => item.id === target).busy);
    const cast = await tv.request("mirror-invite", {id: target});
    assert(cast.session && cast.session !== pending.session);
    b.send("mirror-accept", cast);
    assert((await tv.request("mirror-list")).find(item => item.id === target).busy);
    assert((await tv.invite(target)).error);
    a.send("pip-accept", pending);
    tv.send("pip-accept", pending);
    b.send("mirror-accept", pending);
    b.send("mirror-stop", pending);
    a.send("pip-control", {...pending, action: "play"});
    assert.deepStrictEqual(b.read("pip-control"), []);
    assert.deepStrictEqual(b.read("pip-accepted"), []);
    b.send("pip-accept", pending);
    b.send("pip-accept", pending);
    assert.deepStrictEqual(a.read("pip-accepted"), [{...pending, kind: "video"}]);
    assert.deepStrictEqual(b.read("pip-accepted"), [{...pending, kind: "video", url: video.url}]);
    tv.send("pip-control", {...pending, action: "pause"});
    a.send("pip-control", {...pending, action: "quit"});
    a.send("pip-control", {...pending, action: "pause", extra: true});
    b.send("pip-control", {...pending, action: "game"});
    assert.deepStrictEqual(b.read("pip-control"), [{...pending, action: "pause"}, {...pending, action: "game"}]);
    b.send("pip-stop", pending);
    assert.deepStrictEqual(a.read("pip-ended"), [{...pending, reason: "ended"}]);
    assert.deepStrictEqual(tv.read("mirror-ended"), []);
    assert((await tv.request("mirror-list")).find(item => item.id === target).busy);
    tv.send("mirror-stop", cast);
    assert.deepStrictEqual(b.read("mirror-ended"), [{...cast, reason: "ended"}]);
    assert.strictEqual(workers.length, 0);

    const own = await a.invite(sender, link);
    assert.deepStrictEqual(a.read("pip-invite"), [{...own, name: "A", kind: "browser",
        title: browser.title, muteMode: "browser", self: true}]);
    a.send("pip-stop", {...own, reason: "declined"});
    a.send("pip-accept", own);
    assert.strictEqual(workers.length, 0);
    assert.strictEqual(a.read("pip-ended").length, 2);
    const current = await a.invite(target, {system: "browser", game: "TV", parents: []});
    b.send("pip-accept", current);
    assert.strictEqual(workers.length, 1);
    const [worker] = workers;
    const report = (type, data) => worker.emit("message", {type, data});
    report("ready");
    report("ready");
    assert.deepStrictEqual(worker.commands, [{type: "launch", data: {
        siteUrl: browser.siteUrl, script: browser.script, pip: true}}, {type: "watch"}]);
    assert.deepStrictEqual(b.read("pip-accepted")[1], {...current, kind: "browser"});
    const offer = {type: "offer", sdp: "v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=sendrecv\r\n"};
    const answer = {type: "answer", sdp: offer.sdp.replace("sendrecv", "recvonly")};
    const candidate = {candidate: "candidate:1 1 UDP 1 10.0.0.1 999 typ host", sdpMid: "0",
        sdpMLineIndex: 0, usernameFragment: "test"};
    report("signal", {description: offer, ignored: true});
    report("signal", {candidate});
    assert.deepStrictEqual(a.read("pip-signal"), []);
    assert.deepStrictEqual(b.read("pip-signal"), [{...current, description: offer}, {...current, candidate}]);
    a.send("pip-signal", {...current, description: answer});
    b.send("pip-signal", {...pending, description: answer});
    b.send("pip-signal", {...current, description: {...offer, type: "answer"}});
    b.send("pip-signal", {...current, candidate: {candidate: "bad"}});
    b.send("pip-signal", {...current, description: answer, candidate});
    b.send("pip-signal", {...current, description: answer, player: 3});
    b.send("pip-signal", {...current, description: answer});
    b.send("pip-signal", {...current, candidate});
    a.send("pip-control", {...current, action: "fullscreen"});
    a.send("pip-control", {...current, action: "play"});
    tv.send("pip-stop", current);
    a.send("pip-stop", pending);
    assert.deepStrictEqual(worker.commands.slice(2), [{type: "signal", data: {description: answer}},
        {type: "signal", data: {candidate}}, {type: "pip-control", data: "play"}]);
    report("ended", "private browser error");
    assert.deepStrictEqual(worker.commands.pop(), {type: "quit"});
    assert.deepStrictEqual(a.read("pip-ended")[2], {...current, reason: "failed"});

    // Neither an unanswered invitation nor a launch stuck before its answer
    // should keep the device busy forever.
    const timer = global.setTimeout;
    try {
        let expire, delay;
        global.setTimeout = (fn, ms) => { expire = fn; delay = ms; };
        const waiting = await a.invite(target);
        assert.strictEqual(delay, 45000);
        expire();
        assert.deepStrictEqual(b.read("pip-ended").pop(), {...waiting, reason: "timeout"});
        const slow = await a.invite(target, link);
        b.send("pip-accept", slow);
        assert.strictEqual(delay, 85000);
        expire();
        assert.deepStrictEqual(b.read("pip-ended").pop(), {...slow, reason: "timeout"});
        assert.deepStrictEqual(workers[1].commands.pop(), {type: "quit"});
    } finally { global.setTimeout = timer; }

    const next = await b.invite(target, link);
    b.send("pip-accept", next);
    assert.deepStrictEqual(b.read("pip-accepted").slice(3), [{...next, kind: "browser"}]);
    worker.emit("exit");
    assert((await b.list()).find(item => item.self).busy);
    const simultaneous = await tv.request("mirror-invite", {id: target});
    assert(simultaneous.session);
    b.send("disconnect");
    assert.deepStrictEqual(workers[2].commands.pop(), {type: "quit"});
    assert.deepStrictEqual(tv.read("mirror-ended").pop(), {...simultaneous, reason: "disconnected"});
    assert((await tv.invite(target)).error);
    const denied = await tv.invite(sender, link);
    a.send("pip-accept", denied);
    const error = "This video player has disabled Picture-in-Picture.";
    workers[3].emit("message", {type: "ended", data: error});
    for (const peer of [tv, a]) {
        assert.deepStrictEqual(peer.read("pip-ended").pop(), {...denied, reason: "failed", error});
    }
    const lookup = tv.invite(sender, {...clip, game: "pending"});
    a.send("disconnect");
    assert((await lookup).error);
    release(video);
    assert(!(await tv.list()).some(screen => screen.busy));
    assert.strictEqual(a.read("pip-invite").length, 2);
    console.log("PiP discovery, acceptance, privacy, controls, signaling and cleanup passed.");
}

run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => io.close());
