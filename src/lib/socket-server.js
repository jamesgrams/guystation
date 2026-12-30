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

// The server resolves a library reference to its URL and any saved script.
// A browser may never supply its own script, even for a local invitation.
function pipSource(source) {
    if (!source || typeof source !== "object" || Array.isArray(source)) return false;
    const validName = value => typeof value === "string" && value.length > 0 && value.length <= 1024;
    if ((source.playerDevice !== undefined && !validName(source.playerDevice)) ||
        (source.playerId !== undefined && !validName(source.playerId))) return false;
    const keys = Object.keys(source).filter(key => key !== "playerDevice" && key !== "playerId");
    if (typeof source.url === "string") {
        return keys.length === 1 && source.url.length > 0 && source.url.length <= 16384;
    }
    return ["browser", "media"].includes(source.system) && validName(source.game) &&
        Array.isArray(source.parents) && source.parents.length <= 128 && source.parents.every(validName) &&
        keys.every(key => ["system", "game", "parents"].includes(key));
}

function registerMirroring(io, {resolvePip, pipWorker}) {
    // Random addresses exist only while the page is connected. Never advertise
    // a Socket.IO ID, which is also used to address the TV's controller ports.
    const devices = new Map();
    const key = () => randomBytes(16).toString("hex");
    function changed() {
        for (const peer of devices.values()) peer.socket.emit("mirror-changed");
    }
    function peers(call) {
        return call.sender === call.receiver ? [call.sender] : [call.sender, call.receiver];
    }
    function end(call, reason, error) {
        if (call.sender.call !== call) return;
        clearTimeout(call.timer);
        for (const peer of peers(call)) {
            peer.call = null;
            if (!call.pending && devices.has(peer.id)) {
                peer.socket.emit(call.pip ? "pip-ended" : "mirror-ended", {session: call.session, reason});
            }
        }
        if (call.pending) call.pending({error: error || "Couldn’t reach that screen. Try again."});
        if (call.worker) {
            try { call.worker.send({type: "quit"}); }
            catch (_) { if (call.worker.kill) call.worker.kill(); }
        }
        changed();
    }
    function sendWorker(call, type, data) {
        try { call.worker.send(data === undefined ? {type} : {type, data}); }
        catch (_) { end(call, "failed"); }
    }
    function launchBrowser(call) {
        const {session, receiver, source} = call;
        const failed = () => end(call, "failed");
        try {
            const worker = call.worker = pipWorker();
            worker.on("error", failed);
            worker.once("exit", failed);
            worker.on("message", ({type, data}) => {
                if (call.sender.call !== call) return;
                if (type === "ready" && !call.ready) {
                    call.ready = true;
                    sendWorker(call, "watch");
                } else if (type === "signal" && call.ready && data) {
                    // The station's capture tab offers sendrecv tracks. Only
                    // the chosen receiver can return a receive-only answer.
                    if (!call.offer && data.description && data.description.type === "offer") {
                        call.offer = true;
                        receiver.socket.emit("pip-signal", {session, description: {type: "offer", sdp: data.description.sdp}});
                    } else {
                        const candidate = mirrorCandidate(data.candidate);
                        if (candidate) receiver.socket.emit("pip-signal", {session, candidate});
                    }
                } else if (type === "error" || type === "ended") failed();
            });
            call.timer = setTimeout(() => end(call, "timeout"), 85000);
            sendWorker(call, "launch", {siteUrl: source.siteUrl, script: source.script, pip: true});
        } catch (_) { failed(); }
    }
    io.on("connection", socket => {
        let self;
        function matching(message, pip = false) {
            const call = self && self.call;
            return call && !!call.pip === pip && message && message.session === call.session ? call : null;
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
        // Share the Cast registry and busy state. Old Cast clients never
        // register this capability and cannot be targeted by a PiP request.
        socket.on("pip-register", data => {
            if (!self || !data || typeof data.tv !== "boolean" || self.tv !== undefined) return;
            self.tv = data.tv;
            changed();
        });
        socket.on("pip-list", ack => {
            if (typeof ack !== "function") return;
            ack(!self || self.tv === undefined ? [] : Array.from(devices.values()).filter(peer => peer.tv !== undefined)
                .map(peer => ({id: peer.id, name: peer.name, busy: !!peer.call, self: peer === self, tv: peer.tv})));
        });
        socket.on("pip-invite", async (data, ack) => {
            if (typeof ack !== "function") return;
            const receiver = data && devices.get(data.id);
            if (!self || self.tv === undefined || !receiver || receiver.tv !== false || !resolvePip) {
                return ack({error: "That screen is unavailable."});
            }
            if (self.call || receiver.call) return ack({error: "That screen is busy."});
            const {source, muteMode = "game"} = data;
            if (!pipSource(source) || !["game", "browser"].includes(muteMode)) {
                return ack({error: "Choose a video or website for Picture in Picture."});
            }
            // Reserve both participants while checking the current player's
            // library. A disconnect or timeout invalidates this lookup too.
            const call = {session: key(), pip: true, sender: self, receiver, pending: ack};
            self.call = receiver.call = call;
            call.timer = setTimeout(() => end(call, "timeout"), 45000);
            try {
                call.source = await resolvePip(source);
            } catch (error) {
                return end(call, "failed", error && error.userMessage || "That video is unavailable.");
            }
            if (self.call !== call) return;
            const {kind, title} = call.source || {};
            if (kind !== "video" && !(kind === "browser" && pipWorker)) {
                return end(call, "failed", "That video is unavailable.");
            }
            clearTimeout(call.timer);
            call.timer = setTimeout(() => end(call, "timeout"), 45000);
            call.pending = null;
            ack({session: call.session});
            receiver.socket.emit("pip-invite", {session: call.session, name: self.name,
                kind, title, muteMode, self: receiver === self});
            changed();
        });
        socket.on("pip-accept", data => {
            const call = matching(data, true);
            if (!call || call.pending || self !== call.receiver || call.accepted) return;
            clearTimeout(call.timer);
            call.accepted = true;
            const {kind, url} = call.source;
            for (const peer of peers(call)) {
                const message = {session: call.session, kind};
                if (kind === "video" && peer === self) message.url = url;
                peer.socket.emit("pip-accepted", message);
            }
            if (kind === "browser") launchBrowser(call);
        });
        socket.on("pip-signal", data => {
            const call = matching(data, true);
            if (!call || self !== call.receiver || !call.ready || (data.description && data.candidate)) return;
            if (data.description) {
                const description = mirrorDescription(data.description, "answer");
                if (!description || !call.offer || call.answer) return;
                call.answer = true;
                clearTimeout(call.timer);
                sendWorker(call, "signal", {description});
            } else {
                const candidate = mirrorCandidate(data.candidate);
                if (candidate) sendWorker(call, "signal", {candidate});
            }
        });
        socket.on("pip-control", data => {
            const call = matching(data, true);
            if (!call || !call.accepted || !["play", "pause", "fullscreen", "game", "browser"].includes(data.action)) return;
            const {action} = data;
            call.receiver.socket.emit("pip-control", {session: call.session, action});
            if (call.worker && (action === "play" || action === "pause")) sendWorker(call, "pip-control", action);
        });
        socket.on("pip-stop", data => {
            const call = matching(data, true);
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

module.exports = function createSocketServer(server, options = {}) {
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
    registerMirroring(io, options);
    return io;
};
