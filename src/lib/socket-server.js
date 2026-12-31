"use strict";

const {randomBytes} = require("crypto");
const {isPipVideoMessage} = require("./pip-video");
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

function registerMirroring(io, {resolvePip, pipWorker, isLocalGame}) {
    // Random addresses exist only while the page is connected. Never advertise
    // a Socket.IO ID, which is also used to address the TV's controller ports.
    const devices = new Map();
    const key = () => randomBytes(16).toString("hex");
    function changed() {
        // Home can dismiss a viewer even when there is no game to stop.
        // Only share whether one is open, never a viewer ID.
        const viewing = Array.from(devices.values()).some(peer => peer.home &&
            (peer.socket.screencastViewerId || (peer.call &&
                peer.call.accepted && peer.call.receiver === peer)));
        for (const peer of devices.values()) peer.socket.emit("mirror-changed", viewing);
    }
    function publishLocalGames() {
        const games = Array.from(devices.values()).filter(peer => peer.local)
            .map(peer => ({...peer.local, deviceId: peer.id, deviceName: peer.name}));
        for (const peer of devices.values()) if (peer.home) peer.socket.emit("local-games", games);
    }
    const valid = name => typeof name === "string" && name.length > 0 && name.length <= 1024 &&
        name !== "." && name !== ".." && !name.includes("/") && !unsafeText.test(name);
    function peers(call) {
        return call.sender === call.receiver ? [call.sender] : [call.sender, call.receiver];
    }
    function end(call, reason, error) {
        const slot = call.pip ? "picture" : "call";
        if (call.sender[slot] !== call) return;
        clearTimeout(call.timer);
        for (const peer of peers(call)) {
            peer[slot] = null;
            if (!call.pending && devices.has(peer.id)) {
                const result = {session: call.session, reason};
                // Worker errors may include a private URL or browser details.
                // Share only known player messages with the two participants.
                if (call.pip && isPipVideoMessage(error)) result.error = error;
                peer.socket.emit(call.pip ? "pip-ended" : "mirror-ended", result);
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
                if (call.sender.picture !== call) return;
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
                } else if (type === "error" || type === "ended") end(call, "failed", data);
            });
            call.timer = setTimeout(() => end(call, "timeout"), 85000);
            sendWorker(call, "launch", {siteUrl: source.siteUrl, script: source.script, pip: true});
        } catch (_) { failed(); }
    }
    io.on("connection", socket => {
        let self;
        socket.notifyViewerChange = changed;
        function matching(message, pip = false) {
            const call = self && (pip ? self.picture : self.call);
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
            if (self.local) publishLocalGames();
        });
        socket.on("mirror-list", ack => {
            if (typeof ack !== "function") return;
            ack(!self ? [] : Array.from(devices.values()).filter(peer => peer !== self)
                .map(({id, name, call}) => ({id, name, busy: !!call})));
        });
        // Forward only a library path and launch mode. Each screen resolves
        // the entry under its own player and applies its own controller setup.
        socket.on("launch-register", capabilities => {
            if (!self || self.launchable || self.tv === undefined) return;
            self.launchable = true;
            self.home = !!capabilities && capabilities.home === true;
            if (capabilities && typeof capabilities.fullscreen === "boolean") self.fullscreen = capabilities.fullscreen;
            changed();
            if (self.home) publishLocalGames();
        });
        socket.on("power-state", fullscreen => {
            if (!self || self.fullscreen === undefined || typeof fullscreen !== "boolean" || self.fullscreen === fullscreen) return;
            self.fullscreen = fullscreen;
            changed();
        });
        socket.on("power-list", ack => {
            if (typeof ack !== "function") return;
            ack(!self ? [] : Array.from(devices.values()).filter(peer => peer.fullscreen !== undefined)
                .map(peer => ({id: peer.id, name: peer.name, tv: peer.tv, self: peer === self, fullscreen: peer.fullscreen})));
        });
        // Machine operations use the existing station endpoints. The browser
        // channel can only refresh a particular client or set its display mode.
        socket.on("power-on", (request, ack) => {
            if (typeof ack !== "function") return;
            const peer = request && devices.get(request.id);
            if (!self || self.fullscreen === undefined || !peer || peer === self || peer.tv ||
                peer.fullscreen === undefined || !["enter", "exit", "refresh"].includes(request.action)) return ack("unavailable");
            peer.socket.timeout(5000).emit("power-on", request.action, (error, result) => {
                if (error) return ack("unconfirmed");
                ack(["done", "gesture", "unsupported", "unavailable"].includes(result) ? result : "failed");
            });
        });
        socket.on("local-game", item => {
            if (!self || !self.home || self.tv) return;
            if (item === null) {
                if (!self.local) return;
                self.local = null;
            } else {
                if (!item || typeof item !== "object") return;
                const {system, game, parents, localId, paused} = item;
                if (!["browser", "media"].includes(system) ||
                    !valid(game) || !Array.isArray(parents) || parents.length > 128 || !parents.every(valid) ||
                    typeof localId !== "string" || !/^[0-9a-f]{24}$/.test(localId) || typeof paused !== "boolean") return;
                try { if (isLocalGame && !isLocalGame({system, game, parents})) return; }
                catch (_) { return; }
                self.local = {system, game, parents, localId, paused};
            }
            publishLocalGames();
        });
        socket.on("launch-list", ack => {
            if (typeof ack !== "function") return;
            ack(!self ? [] : Array.from(devices.values()).filter(peer => peer.launchable && peer !== self)
                .map(peer => ({id: peer.id, name: peer.name, tv: peer.tv, home: peer.home,
                    busy: !!(peer.launching || peer.goingHome)})));
        });
        // The destination decides how to leave its own viewer. A screen with an
        // active cast can still go Home, and the sender cannot supply commands.
        function routeHome(id, localId, ack) {
            if (typeof ack !== "function") return;
            const peer = devices.get(id);
            if (!self || !self.home || !peer || !peer.home) return ack("unavailable");
            if (localId === null ? peer === self : !peer.local || peer.local.localId !== localId) return ack("unavailable");
            if (peer.launching || peer.goingHome) return ack("busy");
            peer.goingHome = true;
            changed();
            peer.socket.timeout(15000).emit("home-on", localId, (error, result) => {
                peer.goingHome = false;
                changed();
                if (error) return ack("unconfirmed");
                ack(["home", "busy", "form", "unavailable"].includes(result) ? result : "failed");
            });
        }
        socket.on("home-on", (id, ack) => routeHome(id, null, ack));
        socket.on("local-quit", (item, ack) => {
            if (typeof ack !== "function") return;
            if (!item || typeof item.localId !== "string") return ack("unavailable");
            routeHome(item.deviceId, item.localId, ack);
        });
        socket.on("launch-on", (request, ack) => {
            if (typeof ack !== "function") return;
            const peer = request && devices.get(request.id);
            if (!self || !peer || !peer.launchable || peer === self) return ack("unavailable");
            const {system, game, parents, mode} = request;
            if (!valid(system) || !valid(game) || !Array.isArray(parents) || parents.length > 128 ||
                !parents.every(valid) || !["default", "shadow", "screencast"].includes(mode) || (peer.tv && mode !== "screencast")) {
                return ack("unavailable");
            }
            // Playing a game, watching a cast or using PiP doesn't reserve the
            // menu. Only serialize actual transitions on the same screen.
            if (peer.launching || peer.goingHome) return ack("busy");
            peer.launching = true;
            changed();
            peer.socket.timeout(60000).emit("launch-on", {system, game, parents, mode}, (error, result) => {
                peer.launching = false;
                changed();
                if (error) return ack("unconfirmed");
                ack(["started", "choice", "busy", "unavailable", "locked", "blocked", "requireQuit", "form"].includes(result) ? result : "failed");
            });
        });
        socket.on("mirror-invite", (data, ack) => {
            if (typeof ack !== "function") return;
            const receiver = data && devices.get(data.id);
            if (!self || !receiver || self === receiver) return ack({error: "That screen is unavailable."});
            if (self.call || receiver.call) return ack({error: "End the existing Cast session before starting another."});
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
            changed();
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
            if (call) end(call, ["busy", "declined", "failed", "form", "hidden", "starting", "unsupported"].includes(data.reason) ? data.reason : "ended");
        });
        // A floating picture can play over a live Cast. Keep its session,
        // signaling, and disconnect cleanup independent of the main viewer.
        socket.on("pip-register", data => {
            if (!self || !data || typeof data.tv !== "boolean" || self.tv !== undefined) return;
            self.tv = data.tv;
            changed();
        });
        socket.on("pip-list", ack => {
            if (typeof ack !== "function") return;
            ack(!self || self.tv === undefined ? [] : Array.from(devices.values()).filter(peer => peer.tv !== undefined)
                .map(peer => ({id: peer.id, name: peer.name, busy: !!peer.picture, self: peer === self, tv: peer.tv})));
        });
        socket.on("pip-invite", async (data, ack) => {
            if (typeof ack !== "function") return;
            const receiver = data && devices.get(data.id);
            if (!self || self.tv === undefined || !receiver || receiver.tv !== false || !resolvePip) {
                return ack({error: "That screen is unavailable."});
            }
            if (self.picture || receiver.picture) return ack({error: "Stop the existing Picture in Picture session first."});
            const {source, muteMode = "game"} = data;
            if (!pipSource(source) || !["game", "browser"].includes(muteMode)) {
                return ack({error: "Choose a video or website for Picture in Picture."});
            }
            // Reserve both participants while checking the current player's
            // library. A disconnect or timeout invalidates this lookup too.
            const call = {session: key(), pip: true, sender: self, receiver, pending: ack};
            self.picture = receiver.picture = call;
            call.timer = setTimeout(() => end(call, "timeout"), 45000);
            try {
                call.source = await resolvePip(source);
            } catch (error) {
                return end(call, "failed", error && error.userMessage || "That video is unavailable.");
            }
            if (self.picture !== call) return;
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
            if (call) end(call, ["busy", "declined", "failed", "unsupported", "unavailable", "occupied"].includes(data.reason) ? data.reason : "ended");
        });
        socket.on("disconnect", () => {
            if (!self) return;
            devices.delete(self.id);
            if (self.local) publishLocalGames();
            if (self.picture) end(self.picture, "disconnected");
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
    require("./walkie")(io);
    return io;
};
