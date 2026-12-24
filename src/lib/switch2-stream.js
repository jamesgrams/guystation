const express = require("express");
const {spawn} = require("child_process");
const {randomBytes} = require("crypto");
const {createInterface} = require("readline");
const {performance} = require("perf_hooks");
const fs = require("fs");
const path = require("path");

const script = path.resolve(__dirname, "../../scripts/switch2-local.py");
const adapterConfig = path.resolve(__dirname, "../../node_modules/.guystation/switch2/adapter.json");
const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
const loopbackPeers = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const leaseMs = 2000;
const neutral = {buttons: Array(17).fill(false), axes: Array(4).fill(0)};
const pipeError = "The Switch 2 controller helper stopped accepting input.";
const homeTapMs = 500;
const mappedEscapeLeadMs = 250;
const mappedEscapeTailMs = 60;

function fromLocalStream(req) {
    if( !loopbackPeers.has(req.socket.remoteAddress) ) return false;
    try {
        const target = new URL("http://" + req.get("host"));
        const source = new URL(req.get("origin") || req.get("referer"));
        return loopbackHosts.has(target.hostname) && source.origin === target.origin;
    } catch(err) { return false; }
}

function validState(buttons, axes) {
    return Array.isArray(buttons) && buttons.length === 17 && buttons.every(b => typeof b === "boolean") &&
        Array.isArray(axes) && axes.length === 4 && axes.every(v => Number.isFinite(v) && v >= -1 && v <= 1);
}

function newHomeState() {
    return {down: false, forwarded: false, changedAt: -Infinity};
}

function launchHelper() {
    return spawn("/usr/bin/python3", ["-B", "-u", script], {stdio: ["pipe", "pipe", "inherit"]});
}

function configuredCapacity() {
    try {
        const config = JSON.parse(fs.readFileSync(adapterConfig, "utf8"));
        if( !config.target || !config.keep ) return 0;
        const targets = [config.target, ...(config.extraTargets || [])];
        const ports = new Set(targets.map(t => t.port).filter(port => port && port !== config.keep.port));
        const pinnedPort = process.env.GUYSTATION_SWITCH2_USB_PORT;
        return pinnedPort ? Number(ports.has(pinnedPort)) : Math.min(8, ports.size);
    } catch(err) { return 0; }
}

function createSwitch2Stream(onActiveChange = () => {}, startHelper = launchHelper, onHome = () => {}, capacity = configuredCapacity) {
    const router = express.Router();
    const sessions = new Map();
    let active = false;
    let shuttingDown = false;

    function updateActive() {
        const next = Array.from(sessions.values()).some(s => s.joined && !s.finished && !s.closing);
        if( active === next ) return;
        active = next;
        onActiveChange(active);
    }

    function stop(s, message) {
        if( !s || s.closing || s.finished ) return s && s.done;
        s.closing = true;
        updateActive();
        s.error = message;
        clearTimeout(s.lease);
        clearTimeout(s.home.timer);
        clearTimeout(s.home.pulse);
        // EOF asks the worker to release the console and restore Bluetooth configuration.
        if( !s.child.stdin.destroyed ) s.child.stdin.end(JSON.stringify(neutral) + "\n");
        s.terminate = setTimeout(() => s.child.kill("SIGTERM"), 2500);
        // BlueZ may still be completing a USB power change after the worker exits.
        s.kill = setTimeout(() => s.child.kill("SIGKILL"), 20000);
        return s.done;
    }

    function renew(s) {
        clearTimeout(s.lease);
        s.lease = setTimeout(() => stop(s, "The Stream page stopped sending controller input."), leaseMs);
    }

    function writeInput(s) {
        if( s.finished || s.closing ) return false;
        const buttons = s.input.buttons.slice();
        buttons[16] = s.home.forwarded;
        if( s.child.stdin.write(JSON.stringify({buttons, axes: s.input.axes}) + "\n") ) return true;
        stop(s, "The Switch 2 controller helper stopped reading input.");
        return false;
    }

    function homeEdge(s, pressed) {
        const home = s.home;
        if( pressed === home.down ) return;
        home.down = pressed;
        home.changedAt = performance.now();
        if( pressed ) {
            // Resolve the first tap before sending HOME, so a double tap can
            // return to GuyStation without opening the console's HOME menu.
            home.secondTap = !!home.timer;
            const canForward = s.status === "connected" && s.input.buttons[16];
            clearTimeout(home.timer);
            home.timer = setTimeout(() => {
                home.timer = null;
                home.secondTap = false;
                home.forwarded = canForward && s.status === "connected";
                if( !home.forwarded || !writeInput(s) || home.down ) return;
                // A released single tap still needs a complete press on the console.
                home.pulse = setTimeout(() => {
                    home.forwarded = false;
                    writeInput(s);
                }, 70);
            }, homeTapMs);
        } else if( home.secondTap ) {
            home.returned = true;
            for( const player of sessions.values() ) stop(player);
            Promise.resolve().then(onHome).catch(err => console.error("Stream Home:", err.message));
        } else {
            home.forwarded = false;
        }
    }

    router.use((req, res, next) => {
        res.set("Cache-Control", "no-store");
        if( !fromLocalStream(req) ) return res.status(403).json({error: "Open Stream on the GuyStation server to control the Switch 2."});
        if( !req.is("application/json") ) return res.status(415).json({error: "Expected JSON."});
        next();
    }, express.json({limit: "2kb"}));

    router.post("/capacity", (req, res) => res.json({capacity: capacity()}));
    router.post("/start", (req, res) => {
        if( shuttingDown ) return res.status(503).json({error: "GuyStation is shutting down."});
        const {owner, pad} = req.body || {};
        const legacy = owner === undefined && pad === undefined;
        if( !legacy && (typeof owner !== "string" || !/^[a-f0-9]{32}$/.test(owner) || !Number.isSafeInteger(pad) || pad < 0) ) {
            return res.status(400).json({error: "Invalid Stream page or controller."});
        }
        for( const player of sessions.values() ) if( player.finished ) sessions.delete(player.token);
        const workers = Array.from(sessions.values());
        const conflicts = workers.filter(player => legacy || player.owner !== owner || player.pad === pad);
        if( conflicts.length ) {
            const error = {error: "A Switch 2 controller session is already open."};
            if( conflicts.every(player => player.closing) ) error.retryAfterMs = 750;
            return res.status(409).json(error);
        }
        const limit = legacy ? 1 : capacity();
        if( workers.length >= limit ) {
            const error = {error: "All configured Switch controller adapters are in use or unavailable."};
            if( workers.filter(player => !player.closing).length < limit ) error.retryAfterMs = 750;
            return res.status(409).json(error);
        }
        let child;
        try { child = startHelper(); }
        catch(err) { return res.status(503).json({error: "Could not start the Switch 2 controller helper: " + err.message}); }
        const s = {child, owner, pad, joined: legacy, token: randomBytes(24).toString("hex"), status: "pairing",
            input: neutral, home: newHomeState()};
        sessions.set(s.token, s);
        s.done = new Promise(resolve => child.once("close", () => {
            clearTimeout(s.lease);
            clearTimeout(s.terminate);
            clearTimeout(s.kill);
            s.finished = true;
            updateActive();
            clearTimeout(s.home.timer);
            clearTimeout(s.home.pulse);
            resolve();
        }));
        child.once("error", err => stop(s, "Could not start the Switch 2 controller helper: " + err.message));
        child.stdin.on("error", () => stop(s, pipeError));
        const lines = createInterface({input: child.stdout});
        lines.on("line", line => {
            let update;
            try { update = JSON.parse(line); }
            catch(err) { return; }
            if( !update ) return;
            if( update.status === "error" ) {
                const message = update.message || "The Switch 2 controller helper failed.";
                if( !s.closing ) stop(s, message);
                else if( s.error === pipeError ) s.error = message;
            } else if( !s.closing && ["connected", "pairing", "registering", "retrying", "reconnecting"].includes(update.status) ) s.status = update.status;
        });
        renew(s);
        updateActive();
        res.json({token: s.token, status: s.status});
    });

    router.use((req, res, next) => {
        const s = req.body && sessions.get(req.body.token);
        if( !s ) {
            return res.status(403).json({error: "This page does not own the Switch 2 controller session."});
        }
        res.locals.player = s;
        next();
    });
    router.post("/stop", (req, res) => {
        stop(res.locals.player);
        res.json({status: "stopped"});
    });
    router.use((req, res, next) => {
        const s = res.locals.player;
        if( s.closing || s.finished ) return res.status(409).json({error: s.error || "The Switch 2 controller session ended."});
        next();
    });
    router.post("/status", (req, res) => res.json({status: res.locals.player.status}));
    router.post("/state", (req, res) => {
        const session = res.locals.player;
        const {buttons, axes, homeDown = buttons && buttons[16], joined = session.joined} = req.body;
        if( !validState(buttons, axes) || typeof homeDown !== "boolean" || typeof joined !== "boolean" ) {
            return res.status(400).json({error: "Invalid controller state."});
        }
        if( session.owner && joined !== session.joined ) {
            session.joined = joined;
            if( !joined ) {
                clearTimeout(session.home.timer);
                clearTimeout(session.home.pulse);
                session.home = newHomeState();
            }
            updateActive();
        }
        session.input = session.joined ? {buttons, axes} : neutral;
        if( session.joined ) homeEdge(session, homeDown);
        if( session.closing ) return res.status(409).json({error: "Stream returned to the menu."});
        if( !writeInput(session) ) return res.status(503).json({error: session.error});
        renew(session);
        res.json({status: session.status});
    });

    return {
        router,
        isActive: () => active,
        async consumesMappedEscape() {
            const now = performance.now();
            const players = Array.from(sessions.values()).filter(s => s.joined);
            if( players.some(s => (s.finished || s.closing) ? s.home.returned && now - s.home.changedAt <= mappedEscapeTailMs :
                s.home.down || now - s.home.changedAt <= mappedEscapeTailMs) ) return true;
            if( !active ) return false;
            // AntiMicro can emit Escape before Chromium samples the same Home press.
            // Give the gamepads one short input window to identify that key.
            await new Promise(resolve => setTimeout(resolve, mappedEscapeLeadMs));
            return players.some(s => s.home.changedAt >= now);
        },
        stop() {
            shuttingDown = true;
            return Promise.all(Array.from(sessions.values(), s => stop(s)));
        }
    };
}

module.exports = {createSwitch2Stream};
