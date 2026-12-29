"use strict";

const assert = require("assert");
const http = require("http");
const {EventEmitter} = require("events");
const io = require("../src/lib/socket-server")(http.createServer());

// Run just the production connection listener with independent inbound and
// outbound queues. No TV sockets, capture permissions or live devices needed.
function connect(id) {
    const inbound = new EventEmitter();
    let events = [];
    const socket = {id, handshake: {address: "private"}, on: inbound.on.bind(inbound),
        emit: (type, data) => events.push({type, data})};
    for (const listener of io.listeners("connection")) listener(socket);
    function send(type, ...args) {
        let result;
        inbound.emit("mirror-" + type, ...args, value => { result = value; });
        return result;
    }
    return {send, list: () => send("list"), register: name => send("register", {name}),
        disconnect: () => inbound.emit("disconnect"), read(type) {
            const selected = events.filter(event => event.type === "mirror-" + type);
            events = events.filter(event => event.type !== "mirror-" + type);
            return selected.map(event => event.data);
        }};
}

function description(type, direction) {
    return {type, sdp: "v=0\r\n" + ["video", "audio"].map(media =>
        "m=" + media + " 9 UDP/TLS/RTP/SAVPF 96\r\na=" + direction + "\r\n").join("")};
}

function run() {
    const a = connect("first"), b = connect("second"), c = connect("third");
    a.register("  Kitchen  ");
    for (const name of ["", "  ", "abc\n", "\u202eabc", "n".repeat(49), 10, null, {}]) b.register(name);
    assert.deepStrictEqual(a.list(), []);
    assert.deepStrictEqual(c.list(), []);
    b.register("Hall");
    const [{id: target}] = a.list();
    b.register("Desk");
    assert.deepStrictEqual(a.list(), [{id: target, name: "Desk", busy: false}]);
    assert.deepStrictEqual(a.read("changed"), [undefined, undefined, undefined]);
    const [{id: sender}] = b.list();
    assert.notStrictEqual(target, "second");
    assert.notStrictEqual(sender, "first");
    assert(a.send("invite", {id: sender}).error);
    assert(c.send("invite", {id: target}).error);
    c.register("Spare");
    for (const type of ["file", "link"]) {
        assert(a.send("invite", {id: target, source: {type}}).error);
    }
    const invite = () => a.send("invite", {id: target});
    const {session} = invite();
    assert(session);
    assert.deepStrictEqual(b.read("invite"), [{session, name: "Kitchen"}]);
    assert(c.list().every(peer => peer.busy));
    assert(c.send("invite", {id: target}).error);
    assert(b.send("invite", {id: sender}).error);
    const offer = description("offer", "sendonly"), answer = description("answer", "recvonly");
    const signal = {session, description: offer};
    const ice = {session, candidate: {candidate: "candidate:1 1 UDP 1 10.0.0.1 999 typ host",
        sdpMid: "0", sdpMLineIndex: 0, usernameFragment: "test"}};
    a.send("accept", {session});
    c.send("accept", {session});
    a.send("signal", signal);
    b.send("signal", ice);
    assert.deepStrictEqual(b.read("signal"), []);
    assert.deepStrictEqual(a.read("signal"), []);
    b.send("accept", {session});
    b.send("accept", {session});
    for (const peer of [a, b]) assert.deepStrictEqual(peer.read("accepted"), [{session}]);
    c.send("stop", {session});
    c.send("signal", signal);
    a.send("signal", {session: "stale", description: offer});
    a.send("signal", {session, description: description("offer", "sendrecv")});
    a.send("signal", {session, description: {...offer, sdp: offer.sdp.replace("audio", "video")}});
    a.send("signal", {session, description: {...offer, sdp: offer.sdp + "m=application 9 SDP\r\n"}});
    a.send("signal", {session, candidate: {candidate: 10}});
    a.send("signal", {...ice, description: offer});
    a.send("signal", {session, candidate: {candidate: ice.candidate.candidate}});
    b.send("signal", {session, description: answer});
    b.send("signal", signal);
    a.send("signal", {...signal, id: "third", description: {...offer, ignored: true}});
    a.send("signal", signal);
    b.send("signal", {session, description: answer});
    b.send("signal", {session, description: answer});
    b.send("signal", ice);
    assert.deepStrictEqual(b.read("signal"), [signal]);
    assert.deepStrictEqual(a.read("signal"), [{session, description: answer}, ice]);
    assert.deepStrictEqual(c.read("signal"), []);
    a.send("stop", {session, reason: "unrecognized"});
    assert.deepStrictEqual(b.read("ended"), [{session, reason: "ended"}]);
    assert(!c.list().some(peer => peer.busy));
    const next = invite();
    assert.notStrictEqual(next.session, session);
    b.send("stop", {session});
    assert(c.list().every(peer => peer.busy));
    b.send("stop", {...next, reason: "declined"});
    assert.deepStrictEqual(b.read("ended"), [{...next, reason: "declined"}]);

    let expire, pending;
    const timer = global.setTimeout;
    try {
        global.setTimeout = (cb, ms) => { assert.strictEqual(ms, 45000); expire = cb; };
        pending = invite();
    } finally { global.setTimeout = timer; }
    expire();
    assert.deepStrictEqual(b.read("ended"), [{...pending, reason: "timeout"}]);
    b.send("accept", invite());
    expire(); // An old timer must never release a replacement session.
    assert(c.list().every(peer => peer.busy));
    a.disconnect();
    assert.strictEqual(b.read("ended")[0].reason, "disconnected");
    assert.deepStrictEqual(c.list(), [{id: target, name: "Desk", busy: false}]);
    c.send("invite", {id: target});
    b.disconnect();
    assert.strictEqual(c.read("ended")[0].reason, "disconnected");
    c.disconnect();
    console.log("Mirror discovery, consent, routing, stale messages and cleanup passed.");
}

try { run(); } finally { io.close(); }
