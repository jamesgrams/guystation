"use strict";

const fs = require("fs-extra");
const path = require("path");
const os = require("os");
const {randomBytes} = require("crypto");
const {fork, execFile} = require("child_process");
const run = require("util").promisify(execFile);
const {shadowPlayerCounts, shadowKeys} = require("./shadow-controls");
const saveHistory = require("./save-history");

const supported = new Set(["gba", "snes", "nes", "sg", "n64", "nds", "3ds", "ps1", "ps2", "psp", "ngc", "wii", "browser", "media", "steam"]);
const shared = new Set(["browser", "media"]);
const dolphin = new Set(["ngc", "wii"]);
const accelerated = new Set(["ngc", "wii", "n64", "psp", "3ds"]);
const validPart = value => typeof value === "string" && value && value !== "." && value !== ".." && !/[\/\0]/.test(value);

function conflict(system, other) {
    if (!other || shared.has(system)) return false;
    if (dolphin.has(system) && dolphin.has(other)) return "GameCube and Wii share Dolphin. Quit the other Dolphin game first.";
    return system === other && "This system is already running in the other session.";
}

function sameGame(item, {system, game, parents = []}) {
    return system === item.system && game === item.game && Array.isArray(parents) &&
        parents.length === item.parents.length && item.parents.every((part, i) => part === parents[i]);
}

function launchItem({system, game, parents = [], playerDevice, playerId}) {
    const item = {system, game, parents};
    if (playerDevice !== undefined) item.playerDevice = playerDevice;
    if (playerId !== undefined) item.playerId = playerId;
    return item;
}

// Only the server can choose a signaling peer. Never forward routing fields
// supplied by a browser, even when that browser owns the game.
function signalData(message) {
    if (message && message.description) return {description: message.description};
    if (message && message.candidate) return {candidate: message.candidate};
}

// Xvfb normally renders OpenGL on the CPU. Expose only rendering devices
// to supported emulators, never the TV's X socket or display control nodes.
function shadowGraphics(system, env, args) {
    const runtime = path.resolve(__dirname, "../../node_modules/.guystation/virtualgl");
    if (!accelerated.has(system) || !fs.existsSync(path.join(runtime, "opt/VirtualGL/bin/vglrun"))) return;
    const present = name => {
        try { return fs.lstatSync(name).isCharacterDevice(); } catch (_) { return false; }
    };
    const devices = [];
    if (present("/dev/nvidiactl") && present("/dev/nvidia0")) {
        devices.push("/dev/nvidiactl", "/dev/nvidia0");
    } else if (present("/dev/dri/renderD128")) {
        devices.push("/dev/dri/renderD128");
    }
    if (!devices.length) return;
    for (const device of devices) args.push("--dev-bind", device, device);
    env.GUYSTATION_VIRTUALGL = runtime;
    // Keep compiled shaders between launches. Each system has a separate
    // cache and the normal desktop's profile stays read-only.
    const cache = path.join(path.dirname(runtime), "shadow-cache", system);
    try {
        fs.mkdirSync(cache, {recursive: true, mode: 0o700});
        args.push("--bind", cache, path.join(env.HOME, "graphics-cache"));
    } catch (_) { /* A read-only install can still use a temporary cache. */ }
}

// Give the worker its own PID namespace, devices, settings and temporary files.
// No physical/virtual pads, audio hardware or TV display credentials are inherited.
// A missing sandbox must fail the launch, never fall back to the host desktop.
function startWorker(home, save, system, account) {
    const env = {
        PATH: process.env.PATH, LANG: process.env.LANG || "C.UTF-8",
        HOME: home, TMPDIR: home, XDG_RUNTIME_DIR: home,
        XDG_CONFIG_HOME: path.join(home, ".config"), XDG_DATA_HOME: path.join(home, ".local/share"),
        XDG_CACHE_HOME: path.join(home, ".cache"), NO_AT_BRIDGE: "1", GTK_USE_PORTAL: "0", GIO_USE_VFS: "local"
    };
    const args = ["--die-with-parent", "--unshare-pid", "--unshare-ipc", "--ro-bind", "/", "/",
        "--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp", "--bind", home, home, "--chdir", home];
    shadowGraphics(system, env, args);
    const credentials = {};
    if (system === "steam") {
        // Steam's games and libraries are user-writable. Drop privileges
        // before entering the sandbox or loading anything from the library.
        if (!account || !Number.isInteger(account.uid) || account.uid <= 0 || !Number.isInteger(account.gid)) {
            throw new Error("Steam needs the desktop user's account.");
        }
        if (process.getuid() !== account.uid) Object.assign(credentials, {uid: account.uid, gid: account.gid});
        args.push("--bind", save, path.join(home, "steam-save"));
    } else if (save) args.push("--bind", save, save);
    if (save && (system === "wii" || system === "3ds")) {
        // The console sees the same persistent files through a second mount.
        // Hide GuyStation's screenshots and housekeeping from its filesystem
        // quota and any recursive operations such as formatting a 3DS archive.
        const nand = path.join(home, "nand-data");
        args.push("--bind", save, nand, "--tmpfs", path.join(nand, "screenshots"),
            "--tmpfs", path.join(nand, "nand_tmp"));
    }
    args.push(process.execPath);
    return fork(path.join(__dirname, "shadow-worker.js"), [], {
        env, ...credentials, execPath: "/usr/bin/bwrap", execArgv: args, stdio: ["ignore", "ignore", "inherit", "ipc"]
    });
}

function createShadowSession({tvSystem, busy, resolve, authorize, recordLaunch, recordTime, onLocksChanged = () => {}, onGameChanged = () => {}, worker = startWorker,
    browserWorker, grace = 5 * 60 * 1000, startup = 45000, guestTimeout = 30000}) {
    let active;

    // Locks start before the worker is ready and can cover multiple systems.
    function locks() {
        const result = {};
        if (active) {
            for (const system of supported) {
                const reason = conflict(system, active.item.system);
                if (reason) result[system] = reason;
            }
        }
        return result;
    }

    // Advertise a handoff only after an explicit Home. The owner token and
    // controller settings never go into the public game marker.
    function currentGame() {
        if (!active || !active.ready) return null;
        const {system, game, parents} = active.item;
        const gameInfo = {system, game, parents};
        if (active.available) Object.assign(gameInfo, {available: true, sessionId: active.id});
        return gameInfo;
    }
    function setAvailable(session, available) {
        if (!!session.available === available) return;
        session.available = available;
        // Discard stale claims and guest reconnects from the last time this
        // game was played, even when the same owner resumes multiple times.
        if (available) session.id = randomBytes(12).toString("hex");
        onGameChanged(currentGame());
    }

    function send(session, type, data) {
        if (session.child && session.child.connected) session.child.send({type, data}, () => {});
    }
    function leave(session, guest, notify = false, error) {
        if (session.guests.get(guest.socket) !== guest) return;
        session.guests.delete(guest.socket);
        clearTimeout(guest.deadline);
        // Home and Quit already release every pad and peer in one step.
        if (guest.watching && session.watching && !session.closing) send(session, "unwatch", guest.peer);
        if (notify) guest.socket.emit("shadow-ended", error ? {error} : {});
    }
    function endGuests(session, error) {
        for (const guest of session.guests.values()) leave(session, guest, true, error);
    }
    function playerProfile(session, player) {
        const padProfile = session.controllerProfiles && session.controllerProfiles[player];
        return padProfile ? {padProfile} : {};
    }
    function join(socket, request) {
        const session = active;
        if (!session || session.closing || session.started == null || !sameGame(session.item, request) ||
            (request.resumeOnly && request.sessionId !== session.id)) {
            return {error: "That shadow game is no longer playing.", missing: true};
        }
        if (socket === session.socket || request.token === session.token) return {error: "The owner is already playing."};
        const limit = shadowPlayerCounts[session.item.system] || 1;
        if (limit < 2) return {error: "This system only supports one shadow player."};
        const reply = player => ({ok: true, player, sessionId: session.id, ...playerProfile(session, player)});
        const existing = session.guests.get(socket);
        if (existing) {
            return existing.token === request.token ? reply(existing.peer.player) : {error: "This device has already joined."};
        }
        const taken = new Set();
        for (const guest of session.guests.values()) {
            if (guest.token === request.token) {
                if (!request.resumeOnly) return {error: "This player has already joined."};
                // A replacement connection can arrive before the previous
                // socket times out. Revoke its input and stream first.
                leave(session, guest, true);
            } else {
                taken.add(guest.peer.player);
            }
        }
        const previous = request.previousPlayer;
        let player = request.resumeOnly && Number.isInteger(previous) && previous > 0 &&
            previous < limit && !taken.has(previous) ? previous : 1;
        while (taken.has(player)) player++;
        if (player >= limit) return {error: "All shadow players are connected."};
        const guest = {socket, token: request.token, peer: {player, generation: ++session.generation}};
        session.guests.set(socket, guest);
        guest.deadline = setTimeout(() => leave(session, guest, true, "Joining the shadow game timed out."), guestTimeout);
        return reply(player);
    }
    function input(session, guest, message) {
        if (!message) return;
        if (message.path === "/screencast/speed") {
            if (!guest && session.speedGeneration && message.body && message.body.generation === session.speedGeneration) {
                send(session, "speed", session.speedGeneration);
            }
            return;
        }
        const controllerNum = guest ? guest.peer.player : 0;
        if (message.path === "/screencast/buttons") {
            const {buttons, down} = message.body || {};
            if (!Array.isArray(buttons) || typeof down !== "boolean") return;
            const keys = buttons.filter(key => Number.isInteger(key) &&
                !(guest && (key === 27 || key === shadowKeys.Screenshot)));
            if (keys.length) send(session, "input", {path: message.path, body: {controllerNum, buttons: keys, down}});
            return;
        }
        if (message.path !== "/screencast/gamepad") {
            if (!guest) send(session, "input", message);
            return;
        }
        // Each device controls one pad. Only the owner has access to Home,
        // screenshots and non-controller input.
        const event = message.body && message.body.event;
        if (!event || !Number.isInteger(event.code)) return;
        if (guest && (event.code === 0x13c || event.code === shadowKeys.Screenshot)) return;
        const body = {controllerNum, event};
        if (message.body.profileMapped === true) body.profileMapped = true;
        send(session, "input", {path: message.path, body});
    }
    function stopClock(session) {
        clearInterval(session.tick);
        if (session.started != null) {
            const {item, started} = session;
            session.started = null;
            session.recording = recordTime(item, started, Date.now()).catch(console.error);
        }
    }
    function play(session) {
        if (session.started != null) return;
        session.started = Date.now();
        send(session, "play");
        recordLaunch(session.item).catch(console.error);
        session.tick = setInterval(() => {
            recordTime(session.item, session.started, Date.now()).catch(console.error);
        }, 60000);
    }
    function release(session, error) {
        if (session.releasing) return session.releasing;
        clearTimeout(session.deadline);
        stopClock(session);
        session.closing = true;
        endGuests(session, error);
        session.releasing = (async () => {
            if (session.recording) await session.recording;
            // The worker has exited and flushed its save. Keep the slot
            // protected until the backup is complete.
            if (session.saveSlot && session.child) await saveHistory.record(session.saveSlot);
            if (session.home) await fs.remove(session.home).catch(console.error);
            if (active === session) {
                active = null;
                onLocksChanged(locks());
                if (session.ready) onGameChanged(null);
            }
            if (!session.ready) session.reject(new Error(error || "Shadow Launch stopped during startup."));
            else if (session.socket) session.socket.emit("shadow-ended", error ? {error} : {});
        })();
        return session.releasing;
    }
    function stop(session, error) {
        if (!session.closing) {
            session.closing = true;
            endGuests(session, error);
            session.error = error;
            stopClock(session);
            clearTimeout(session.deadline);
            if (session.child) {
                send(session, "quit");
                session.deadline = setTimeout(() => session.child.kill("SIGKILL"), 10000);
            } else session.finish(error);
        }
        return session.done;
    }
    function expire(session, ms) {
        clearTimeout(session.deadline);
        session.deadline = setTimeout(() => stop(session, "Shadow Launch timed out."), ms);
    }
    function detach(session, offer = false) {
        if (session.closing) return;
        if (session.watching) {
            session.watching = false;
            session.speedGeneration = undefined;
            endGuests(session);
            send(session, "home");
            stopClock(session);
        }
        if (offer) setAvailable(session, true);
        // Home can stay paused while the owner's menu remains connected.
        if (!session.socket) expire(session, grace);
        else if (session.ready) clearTimeout(session.deadline);
    }
    async function launch(session) {
        try {
            // The resolver pins the save owner on the item. Only the resolved
            // game settings belong in the worker, even after a P1 handoff.
            const {playerDevice, playerId, ...spec} = await resolve(session.item);
            delete session.item.playerDevice;
            if (session.closing) return;
            if (spec.save && spec.system !== "steam" && path.basename(spec.save) !== "current") {
                session.saveSlot = spec.save;
                await saveHistory.record(spec.save);
                if (session.closing) return;
            }
            session.controllerProfiles = spec.controllerProfiles;
            if (spec.system === "browser") {
                if (!browserWorker) throw new Error("The station's Chrome window is unavailable.");
                session.child = browserWorker();
            } else {
                const home = await fs.mkdtemp(path.join(os.tmpdir(), "guystation-shadow-"));
                if (session.closing) return fs.remove(home).catch(console.error);
                session.home = home;
                if (spec.system === "steam") {
                    const {uid, gid} = spec.account;
                    if (!Number.isInteger(uid) || uid <= 0) throw new Error("Invalid Steam account.");
                    if (process.getuid() !== uid) await fs.chown(home, uid, gid);
                    await run("/bin/mkdir", ["-p", "--", spec.save], {uid, gid, timeout: 3000});
                    if ((await fs.realpath(spec.save)) !== spec.save) throw new Error("Steam needs a local save directory.");
                    if (session.closing) return;
                }
                session.child = worker(home, spec.save, spec.system, spec.account);
            }
            const child = session.child;
            child.on("error", err => {
                if (!child.pid) session.finish(err.code === "ENOENT" ?
                    "Install bubblewrap on the GuyStation server to use Shadow Launch." : err.message);
                else stop(session, err.message);
            });
            child.once("exit", (code, signal) => session.finish(session.error ||
                (!session.closing && (code || signal) ? "The shadow game stopped unexpectedly." : null)));
            child.on("message", ({type, data}) => {
                if (active !== session || session.closing) return;
                if (type === "ready" && !session.ready) {
                    session.ready = true;
                    onGameChanged(currentGame());
                    if (session.socket && session.rejoined) clearTimeout(session.deadline);
                    else expire(session, session.socket ? 30000 : grace);
                    session.accept();
                } else if ((type === "signal" || type === "peer-error") && session.watching && data) {
                    const payload = signalData(data);
                    if (data.player === undefined || data.player === 0) {
                        if (payload && session.socket) session.socket.emit("shadow-signal", payload);
                        return;
                    }
                    for (const guest of session.guests.values()) {
                        if (!guest.watching || guest.peer.player !== data.player || guest.peer.generation !== data.generation) continue;
                        if (type === "peer-error") leave(session, guest, true, data.error);
                        else if (payload) guest.socket.emit("shadow-signal", payload);
                        break;
                    }
                } else if (type === "speed" && session.started != null && session.socket) {
                    session.speedGeneration = data.generation;
                    session.socket.emit("screencast-speed", data);
                } else if (type === "pointer" && session.watching && session.socket) {
                    (session.socket.volatile || session.socket).emit("shadow-pointer", data);
                } else if (type === "home" && session.watching) {
                    detach(session, true);
                    if (session.socket) session.socket.emit("shadow-home");
                } else if (type === "ended") stop(session, data);
            });
            send(session, "launch", spec);
        } catch (err) {
            if (session.child) stop(session, err.message);
            else session.finish(err.message);
        }
    }
    function launchError({system, game, parents = []}) {
        if (!validPart(system) || !validPart(game) || !Array.isArray(parents) || !parents.every(validPart)) {
            return "Select a game for Shadow Launch.";
        }
        if (busy()) return "GuyStation is busy. Try Shadow Launch again in a moment.";
        if (!supported.has(system)) return "Shadow Launch is not available for this system yet.";
        return conflict(system, tvSystem());
    }
    async function quit(socket, request) {
        const session = active;
        if (!session || !request || session.token !== request.token || session.guests.has(socket)) {
            return {error: "This shadow game has ended.", missing: true};
        }
        if (request.next !== undefined) {
            // Check the new game before closing the paused one. In particular,
            // a busy TV emulator or a missing ROM should leave Resume available.
            const next = launchItem(request.next || {});
            const switchError = () => {
                if (active !== session || session.socket !== socket || session.token !== request.token ||
                    !session.ready || session.closing || session.watching) {
                    return "The shadow session changed. Reopen Shadow Launch to check.";
                }
                return launchError(next);
            };
            const error = switchError();
            if (error) return {error};
            await resolve(next);
            if (authorize) await authorize(next, next.system);
            // Reading a mounted catalog can take long enough for a different
            // viewer to take over, or for the TV to start using this emulator.
            const changed = switchError();
            if (changed) return {error: changed};
        }
        await stop(session);
        return {ok: true};
    }
    async function start(socket, request) {
        const {token, system, resumeOnly} = request;
        if (typeof token !== "string" || token.length < 22 || token.length > 128) return {error: "Invalid Shadow Launch session."};
        const claim = request.claim === true;
        if (active && authorize && (claim || request.join === true || token === active.token)) {
            // Check the viewer against the running system, never a system
            // supplied by a reconnect. A remote check may outlive this offer.
            const session = active, id = session.id, owner = session.token;
            await authorize(request, session.item.system);
            if (session !== active || session.closing || session.id !== id || session.token !== owner || socket.connected === false) {
                return {error: "The shadow session changed. Reopen Shadow Launch to check.", missing: true};
            }
        }
        if (claim && (!active || !active.available || active.closing || resumeOnly !== true || request.join ||
            request.sessionId !== active.id || token === active.id || !sameGame(active.item, request))) {
            return {error: "This shadow game is no longer available to resume.", missing: true};
        }
        if (request.join === true) return join(socket, request);
        if (active && active.guests.has(socket)) return {error: "Leave the shadow game first."};
        if (!claim && resumeOnly && (!active || active.token !== token)) return {error: "This shadow game has ended.", missing: true};
        if (active) {
            const session = active;
            if (!claim && session.token !== token) return {error: "Another player is using Shadow Launch."};
            if (session.closing) return {error: "The shadow game is closing."};
            if (!resumeOnly && !sameGame(session.item, request)) return {error: "Quit your shadow game first."};
            if (session.socket && session.socket !== socket) {
                detach(session);
                session.socket.emit("shadow-ended");
            }
            // Reserve P1 before any await. A racing resume cannot take this
            // slot, and the old owner's token can no longer quit the game.
            session.token = token;
            session.socket = socket;
            session.rejoined = false;
            setAvailable(session, false);
            if (session.ready && !session.watching) expire(session, 30000);
            await session.pending;
            return {ok: true, ...playerProfile(session, 0)};
        }
        const error = launchError(request);
        if (error) return {error};
        // Reserve the system before reading any files so a simultaneous TV launch
        // cannot take its emulator or change its save directory.
        const session = active = {token, socket, item: launchItem(request),
            id: randomBytes(12).toString("hex"), guests: new Map(), generation: 0};
        if (system === "wii" && ["Nunchuk", "Classic", "None"].includes(request.extension)) {
            session.item.extension = request.extension;
        }
        if (Array.isArray(request.gameProfiles)) {
            session.item.gameProfiles = request.gameProfiles.slice(0, shadowPlayerCounts[system] || 1)
                .map(pad => pad && ({
                    name: typeof pad.name === "string" ? pad.name : null,
                    extension: system === "wii" && ["Nunchuk", "Classic", "None"].includes(pad.extension) ? pad.extension : null
                }));
        }
        if (Array.isArray(request.profileNames)) {
            session.item.profileNames = request.profileNames.slice(0, shadowPlayerCounts[system] || 1)
                .map(name => typeof name === "string" ? name : null);
        }
        session.pending = new Promise((accept, reject) => Object.assign(session, {accept, reject}));
        session.done = new Promise(done => {
            session.finish = reason => release(session, reason).then(done);
        });
        expire(session, startup);
        onLocksChanged(locks());
        launch(session);
        await session.pending;
        return {ok: true, ...playerProfile(session, 0)};
    }
    function attach(socket) {
        const owns = () => active && active.socket === socket && active.ready && !active.closing;
        const joined = () => active && active.guests.get(socket);
        socket.on("shadow-start", (request, ack) => {
            if (typeof ack !== "function") return;
            start(socket, request || {}).then(ack, err => ack({error: err.message}));
        });
        // A tab that was on the menu during a network interruption still owns
        // its paused game. Rejoin without resuming or stealing another viewer.
        socket.on("shadow-rejoin", async (request, ack) => {
            if (typeof ack !== "function") return;
            if (!active || !request || active.token !== request.token || active.closing || joined()) return ack({missing: true});
            if (authorize) {
                const session = active;
                try { await authorize(request, session.item.system); }
                catch (error) { return ack({error: error.message}); }
                if (session !== active || session.closing || session.token !== request.token || joined() || socket.connected === false) {
                    return ack({missing: true});
                }
            }
            if (!active.socket) {
                active.socket = socket;
                if (!active.ready) {
                    active.rejoined = true;
                    // The original start acknowledgment is going to the tab
                    // that reloaded. Report any boot failure to its replacement.
                    active.pending.then(() => ack({ok: true}), () => ack({missing: true}));
                    return;
                }
                clearTimeout(active.deadline);
            }
            ack({ok: true});
        });
        socket.on("shadow-watch", request => {
            const guest = joined();
            if (guest && request && guest.token === request.token && !guest.watching) {
                guest.watching = true;
                send(active, "watch", {...guest.peer, waitForVideo: true});
                return;
            }
            if (!owns() || active.watching || !request || request.token !== active.token) return;
            const session = active;
            clearTimeout(session.deadline);
            setAvailable(session, false);
            session.watching = true;
            send(session, "watch", {waitForVideo: true});
            // Already-open clients from before the video acknowledgment.
            if (!request.waitForVideo) play(session);
        });
        socket.on("shadow-playing", request => {
            const guest = joined();
            if (guest && guest.watching && request && guest.token === request.token) {
                clearTimeout(guest.deadline);
                guest.playing = true;
                return;
            }
            if (owns() && active.watching && request && request.token === active.token) play(active);
        });
        socket.on("shadow-signal", message => {
            const data = signalData(message);
            if (!data) return;
            const guest = joined();
            if (guest && guest.watching) send(active, "signal", {...guest.peer, ...data});
            else if (owns() && active.watching) send(active, "signal", data);
        });
        socket.on("shadow-input", (message, ack) => {
            const guest = joined();
            if (guest ? guest.playing : owns() && active.started != null) input(active, guest, message);
            if (typeof ack === "function") ack();
        });
        socket.on("shadow-home", request => {
            const guest = joined();
            if (guest && request && guest.token === request.token) leave(active, guest);
            else if (owns() && request && request.token === active.token) detach(active, !request.interrupted);
        });
        socket.on("shadow-quit", (request, ack) => {
            const reply = typeof ack === "function" ? ack : () => {};
            quit(socket, request).then(reply, err => reply({error: err.message}));
        });
        socket.on("disconnect", () => {
            const guest = joined();
            if (guest) leave(active, guest);
            else if (active && active.socket === socket) {
                active.socket = null;
                detach(active);
            }
        });
    }
    return {
        attach, locks, currentGame, supportedSystems: Array.from(supported), playerCounts: shadowPlayerCounts,
        running: () => Boolean(active),
        conflict: system => conflict(system, active && active.item.system),
        protects(system, game, parents = []) {
            if (!active || active.item.system !== system || !game || !Array.isArray(parents)) return false;
            const current = active.item.parents.concat(active.item.game);
            return parents.concat(game).every((part, i) => part === current[i]);
        },
        shutdown: () => active ? stop(active) : Promise.resolve()
    };
}

module.exports = {createShadowSession, conflict, startWorker};
