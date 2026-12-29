"use strict";

const {randomBytes} = require("crypto");
const unsafeText = /[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/;

// The menu and signaling server use different ports on the same host.
// The public Apache proxy preserves Host, but its cross-port redirect can
// replace Origin with "null". In that case verify the referring page.
function menuHost(req) {
    const {origin, host, referer} = req.headers;
    if (!origin) return true; // Same-origin GET or a non-browser client.
    if (!host) return false;
    try {
        const page = new URL(origin === "null" ? referer : origin);
        return ["http:", "https:"].includes(page.protocol) &&
            page.hostname === new URL(page.protocol + "//" + host).hostname;
    } catch (_) {
        return false;
    }
}

// Mirror one video track and optional audio in one direction. No data channels,
// renegotiation or input forwarding are part of this signaling path.
function mirrorDescription(description, type) {
    if (!description || description.type !== type) return;
    const {sdp} = description;
    if (typeof sdp !== "string" || sdp.length > 65536 || !/^v=0\r?\n/.test(sdp)) return;
    const sections = sdp.split(/^m=/m).slice(1);
    if (!sections.length || sections.length > 2) return;
    const tracks = new Set();
    const direction = type === "offer" ? "a=sendonly" : "a=recvonly";
    for (const section of sections) {
        const media = /^(video|audio) /.exec(section);
        if (!media || tracks.has(media[1])) return;
        tracks.add(media[1]);
        const lines = section.match(/^a=(?:sendonly|recvonly|sendrecv|inactive)$/gm);
        if (!lines || lines.length !== 1 || (lines[0] !== direction && !(type === "answer" && lines[0] === "a=inactive"))) return;
    }
    if (!tracks.has("video")) return;
    return {type, sdp};
}

function mirrorCandidate(value) {
    if (!value || typeof value !== "object") return;
    const {candidate, sdpMid, sdpMLineIndex, usernameFragment} = value;
    if (typeof candidate !== "string" || candidate.length > 2048 || /[\r\n]/.test(candidate) ||
        (candidate && !candidate.startsWith("candidate:"))) return;
    if (candidate && sdpMid == null && sdpMLineIndex == null) return;
    if (sdpMLineIndex != null && ![0, 1].includes(sdpMLineIndex)) return;
    for (const field of [sdpMid, usernameFragment]) {
        if (field != null && (typeof field !== "string" || field.length > 256)) return;
    }
    return {candidate, sdpMid, sdpMLineIndex, usernameFragment};
}

function registerMirroring(io) {
    // Random addresses exist only while the page is connected. Never advertise
    // a Socket.IO ID, which is also used to address the TV's controller ports.
    const devices = new Map();
    const key = () => randomBytes(16).toString("hex");
    function changed() {
        for (const peer of devices.values()) peer.socket.emit("mirror-changed");
    }
    function end(call, reason) {
        if (call.sender.call !== call) return;
        clearTimeout(call.timer);
        for (const peer of [call.sender, call.receiver]) {
            peer.call = null;
            if (devices.has(peer.id)) peer.socket.emit("mirror-ended", {session: call.session, reason});
        }
        changed();
    }
    io.on("connection", socket => {
        let self;
        function matching(message) {
            const call = self && self.call;
            return call && message && message.session === call.session ? call : null;
        }
        socket.on("mirror-register", data => {
            if (!data || typeof data.name !== "string" || data.name.length > 48 || unsafeText.test(data.name)) return;
            const name = data.name.trim();
            if (!name || (self && self.name === name)) return;
            if (!self) {
                self = {id: key(), socket};
                devices.set(self.id, self);
            }
            self.name = name;
            changed();
        });
        socket.on("mirror-list", ack => {
            if (typeof ack !== "function") return;
            ack(!self ? [] : Array.from(devices.values()).filter(peer => peer !== self)
                .map(({id, name, call}) => ({id, name, busy: !!call})));
        });
        socket.on("mirror-invite", (data, ack) => {
            if (typeof ack !== "function") return;
            const receiver = data && devices.get(data.id);
            if (!self || !receiver || self === receiver) return ack({error: "That screen is unavailable."});
            if (self.call || receiver.call) return ack({error: "That screen is busy."});
            if (data.source !== undefined) return ack({error: "Only live mirroring is supported."});
            const call = {session: key(), sender: self, receiver};
            self.call = receiver.call = call;
            call.timer = setTimeout(() => end(call, "timeout"), 45000);
            ack({session: call.session});
            receiver.socket.emit("mirror-invite", {session: call.session, name: self.name});
            changed();
        });
        socket.on("mirror-accept", data => {
            const call = matching(data);
            if (!call || self !== call.receiver || call.accepted) return;
            clearTimeout(call.timer);
            call.accepted = true;
            for (const peer of [call.sender, call.receiver]) peer.socket.emit("mirror-accepted", {session: call.session});
        });
        socket.on("mirror-signal", data => {
            const call = matching(data);
            if (!call || !call.accepted || (data.description && data.candidate)) return;
            const sending = self === call.sender;
            const other = sending ? call.receiver : call.sender;
            const message = {session: call.session};
            if (data.description) {
                if (sending ? call.offer : !call.offer || call.answer) return;
                const type = sending ? "offer" : "answer";
                message.description = mirrorDescription(data.description, type);
                if (!message.description) return;
                call[type] = true;
            } else {
                message.candidate = mirrorCandidate(data.candidate);
                if (!message.candidate) return;
            }
            other.socket.emit("mirror-signal", message);
        });
        socket.on("mirror-stop", data => {
            const call = matching(data);
            if (call) end(call, ["busy", "declined", "failed"].includes(data.reason) ? data.reason : "ended");
        });
        socket.on("disconnect", () => {
            if (!self) return;
            devices.delete(self.id);
            if (self.call) end(self.call, "disconnected");
            else changed();
        });
    });
}

module.exports = function createSocketServer(server) {
    const io = require("socket.io")(server, {
        serveClient: false, // The menu loads the matching bundle from /assets.
        allowEIO3: true, // Already-open v2 menus can reconnect after an update.
        maxHttpBufferSize: 8 * 1024 * 1024, // An RTMP MediaRecorder chunk can exceed 1 MB.
        cors(req, done) {
            done(null, {origin: menuHost(req), credentials: true});
        },
        // CORS only applies to HTTP polling. Check WebSocket handshakes too.
        allowRequest(req, done) {
            done(null, menuHost(req));
        }
    });
    registerMirroring(io);
    return io;
};
