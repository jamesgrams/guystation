"use strict";

const fs = require("fs-extra");
const path = require("path");
const os = require("os");
const {randomBytes} = require("crypto");
const {fork, execFile} = require("child_process");
const run = require("util").promisify(execFile);
const {shadowPlayerCounts, shadowKeys} = require("./shadow-controls");
const {emulatorArguments} = require("./game-files");
const {WINE_BOOT_TIMEOUT, ensureWinePrefix, windowsDiscProfile} = require("./disc-windows");
const saveHistory = require("./save-history");

const supported = new Set(["gba", "snes", "nes", "sg", "n64", "nds", "3ds", "ps1", "ps2", "psp", "ngc", "wii", "browser", "media", "steam", "pc", "dos"]);
const shared = new Set(["browser", "media"]);
const dolphin = new Set(["ngc", "wii"]);
const accelerated = new Set(["ngc", "wii", "n64", "psp", "3ds", "pc", "nds", "ps2", "dos"]);
const quitHint = "Open Shadow Launch to resume or quit the game.";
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

// PC and DOS games save in the installed program or its Wine prefix, not
// in emulator save slots. Never bind an arbitrary absolute ROM's parent.
async function shadowComputer({system, metadata, directory, gamesRoot, launchRom, entry, winePrefix}) {
    const pc = system === "pc";
    const command = pc ? "wine" : "dosbox";
    if (metadata.command !== command && metadata.command !== "/usr/bin/" + command) {
        throw new Error("Use the standard " + command + " launcher for Shadow Launch.");
    }
    metadata = {...metadata, command: "/usr/bin/" + command};
    await fs.access(metadata.command, fs.constants.X_OK);
    const rom = await fs.realpath(launchRom.location);
    if (!(await fs.stat(rom)).isFile()) throw new Error("Select a game executable.");
    const spec = {system, metadata, rom, args: emulatorArguments(metadata, launchRom, directory, "", "")};
    const root = await fs.realpath(gamesRoot);
    const game = await fs.realpath(directory);
    if (!game.startsWith(root + path.sep) || path.relative(root, game) !== path.relative(gamesRoot, directory)) {
        throw new Error("Shadow Launch needs a game folder inside this system's library.");
    }
    if (rom.startsWith(game + path.sep) && !(pc && entry.disc)) {
        spec.portable = path.dirname(rom);
    }
    if (pc) {
        const {disc, installer, wineAudioLatencyMs, wineUseDesktopSize} = entry;
        const {prefix} = await windowsDiscProfile(winePrefix, disc, launchRom);
        spec.wine = {prefix, winePrefix, directory, launchRom, entry: {rom: entry.rom, disc, installer, wineAudioLatencyMs, wineUseDesktopSize}};
    }
    return spec;
}

// Give the worker its own PID namespace, devices, settings and temporary files.
// No physical/virtual pads, audio hardware or TV display credentials are inherited.
// A missing sandbox must fail the launch, never fall back to the host desktop.
function startWorker(home, save, system, account, spec) {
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
    } else if (system === "pc" || system === "dos") {
        const {portable, wine} = spec;
        if (wine) args.push("--bind", wine.prefix, wine.prefix);
        if (portable) {
            args.push("--bind", portable, portable);
            for (const name of ["metadata.json", "saves", "guystation-players"]) {
                const file = path.join(portable, name);
                if (fs.existsSync(file) && !fs.lstatSync(file).isSymbolicLink()) args.push("--ro-bind", file, file);
            }
        }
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

function createShadowSession({tvSystem, busy, resolve, authorize, recordLaunch, recordTime, onLocksChanged = () => {}, onGamesChanged = () => {}, worker = startWorker,
    browserWorker, monitorWineInstall, grace = 5 * 60 * 1000, startup = 45000, guestTimeout = 30000}) {
    // A socket can own several paused games but can only connect to one
    // stream at a time. Reserve its viewer slot before the first async launch.
    const sessions = new Map(); // public launch ID -> session
    const viewers = new Map(); // owner or guest socket -> current stream
    const find = predicate => {
        for (const session of sessions.values()) if (predicate(session)) return session;
    };
    const byToken = token => find(session => session.token === token);
    const byGame = item => find(session => sameGame(session.item, item));
    function releaseViewer(session, socket) {
        if (viewers.get(socket) === session) viewers.delete(socket);
    }
    function systemConflict(system, except) {
        for (const session of sessions.values()) {
            if (session === except) continue;
            const reason = conflict(system, session.item.system);
            if (reason) return reason + " " + quitHint;
        }
        return false;
    }

    // Locks start before the worker is ready and can cover multiple systems.
    function locks() {
        const result = {};
        for (const system of supported) {
            const reason = systemConflict(system);
            if (reason) result[system] = reason;
        }
        return result;
    }

    // Only publish catalog identity and lifecycle state. Private viewer
    // tokens, saves, player profiles and device IDs stay with the server.
    function games() {
        return Array.from(sessions.values(), session => {
            const {system, game, parents} = session.item;
            return {system, game, parents, quitId: session.quitId, sessionId: session.id,
                ready: !!session.ready && !session.closing, playing: session.started != null, paused: !!session.paused};
        });
    }
    function changed(session) {
        // A new ownership or pause cycle invalidates stale controller claims.
        if (session) session.id = randomBytes(12).toString("hex");
        onGamesChanged(games());
    }

    function send(session, type, data) {
        if (session.child && session.child.connected) session.child.send({type, data}, () => {});
    }
    function leave(session, guest, notify = false, error) {
        if (session.guests.get(guest.socket) !== guest) return;
        session.guests.delete(guest.socket);
        releaseViewer(session, guest.socket);
        clearTimeout(guest.deadline);
        // Home and Quit already release every pad and peer in one step.
        if (guest.watching && session.watching && !session.closing) send(session, "unwatch", guest.peer);
        if (notify) guest.socket.emit("shadow-ended", error ? {error} : {}, session.quitId);
    }
    function endGuests(session, error) {
        for (const guest of session.guests.values()) leave(session, guest, true, error);
    }
    function validCount(count) {
        return Number.isInteger(count) && count >= 0 && count <= 4;
    }
    // A single video connection can own several emulator ports. Never move
    // existing players, even if someone leaves a gap between two of them.
    function addControllers(session, viewer, count = 1, previous = []) {
        const limit = shadowPlayerCounts[session.item.system] || 1;
        // The first port also serves the keyboard and touch controls at 0.
        const wanted = Math.max(1, count);
        if (viewer.players.length >= wanted) return;
        const used = new Set(session.players);
        for (const guest of session.guests.values()) {
            for (const player of guest.players) used.add(player);
        }
        const free = [];
        for (let i = 0; i < limit; i++) if (!used.has(i)) free.push(i);
        if (!free.length) return;
        // Preserve each reconnecting pad's port before filling any gaps. A
        // displaced first pad must not take the second pad's available port.
        const extra = Math.min(free.length, wanted - viewer.players.length);
        const additions = Array.from({length: extra}, (_, i) => {
            const index = free.indexOf(previous[viewer.players.length + i]);
            if (index !== -1) return free.splice(index, 1)[0];
        });
        viewer.players = viewer.players.concat(additions.map(port => port === undefined ? free.shift() : port));
        if (viewer.watching) send(session, "controllers", {...viewer.peer, players: viewer.players});
    }
    function controllerReply(session, peer, count) {
        const profiles = session.controllerProfiles || [];
        const padProfile = profiles[peer.players[0]];
        const reply = padProfile ? {padProfile} : {};
        if (count !== undefined) {
            reply.players = peer.players.slice();
            reply.padProfiles = peer.players.map(player => profiles[player] || null);
        }
        return reply;
    }
    function join(session, socket, request) {
        if (!session || session.closing || session.started == null || !sameGame(session.item, request) ||
            ((request.resumeOnly || request.sessionId !== undefined) && request.sessionId !== session.id)) {
            return {error: "That shadow game is no longer playing.", missing: true};
        }
        if (socket === session.socket || request.token === session.token) return {error: "The owner is already playing."};
        const limit = shadowPlayerCounts[session.item.system] || 1;
        if (limit < 2) return {error: "This system only supports one shadow player."};
        const reply = guest => ({ok: true, player: guest.peer.player, sessionId: session.id, quitId: session.quitId,
            ...controllerReply(session, guest, request.numControllers)});
        const existing = session.guests.get(socket);
        if (existing) {
            return existing.token === request.token ? reply(existing) : {error: "This device has already joined."};
        }
        let previous = [];
        if (request.resumeOnly) {
            previous = Array.isArray(request.previousPlayers) ? request.previousPlayers : [request.previousPlayer];
        }
        for (const guest of session.guests.values()) {
            if (guest.token === request.token) {
                if (!request.resumeOnly) return {error: "This player has already joined."};
                // A replacement connection can arrive before the previous
                // socket times out. Revoke its input and stream first.
                previous = guest.players;
                leave(session, guest, true);
            }
        }
        const guest = {socket, token: request.token, players: []};
        addControllers(session, guest, request.numControllers, previous);
        if (!guest.players.length) return {error: "All shadow players are connected."};
        guest.peer = {player: guest.players[0], generation: ++session.generation};
        session.guests.set(socket, guest);
        viewers.set(socket, session);
        guest.deadline = setTimeout(() => leave(session, guest, true, "Joining the shadow game timed out."), guestTimeout);
        return reply(guest);
    }
    function input(session, guest, message) {
        if (!message) return;
        if (message.path === "/screencast/speed") {
            if (!guest && session.speedGeneration && message.body && message.body.generation === session.speedGeneration) {
                send(session, "speed", session.speedGeneration);
            }
            return;
        }
        const players = (guest || session).players;
        if (message.path === "/screencast/buttons") {
            const controllerNum = players[0];
            const {buttons, down} = message.body || {};
            if (!Array.isArray(buttons) || typeof down !== "boolean") return;
            const keys = buttons.filter(key => Number.isInteger(key) &&
                !(guest && (key === 27 || key === shadowKeys.Screenshot)));
            if (keys.length) send(session, "input", {path: message.path, body: {controllerNum, buttons: keys, down}});
            return;
        }
        if (message.path !== "/screencast/gamepad") {
            if (!guest) send(session, "input", {path: message.path, body: message.body});
            return;
        }
        // A browser sends local slot numbers. Never trust it to select an
        // absolute emulator port or address another viewer's controllers.
        const event = message.body && message.body.event;
        if (!event || !Number.isInteger(event.code)) return;
        const {controllerNum: slot = 0} = message.body;
        if (!Number.isInteger(slot) || slot < 0 || slot >= players.length) return;
        if (guest && (event.code === 0x13c || event.code === shadowKeys.Screenshot)) return;
        const body = {controllerNum: players[slot], event};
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
        changed();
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
            releaseViewer(session, session.socket);
            sessions.delete(session.quitId);
            onLocksChanged(locks());
            changed();
            if (!session.ready) session.reject(new Error(error || "Shadow Launch stopped during startup."));
            else if (session.socket) session.socket.emit("shadow-ended", error ? {error} : {}, session.quitId);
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
                changed();
                session.deadline = setTimeout(() => session.child.kill("SIGKILL"), 10000);
                send(session, "quit");
            } else session.finish(error);
        }
        return session.done;
    }
    function expire(session, ms) {
        clearTimeout(session.deadline);
        session.deadline = setTimeout(() => stop(session, "Shadow Launch timed out."), ms);
    }
    function detach(session, deliberate = false, handoff = false) {
        if (session.closing) return;
        releaseViewer(session, session.socket);
        if (session.watching) {
            session.watching = false;
            session.speedGeneration = undefined;
            endGuests(session);
            send(session, "home");
            stopClock(session);
        }
        session.players = [0];
        session.paused = deliberate;
        if (handoff) return;
        if (session.ready) {
            // Only abandoned connections expire. Closing the viewer explicitly
            // leaves this game available even after the browser disconnects.
            if (deliberate) clearTimeout(session.deadline);
            else expire(session, grace);
            changed(session);
        }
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
                let installer;
                if (spec.wine) {
                    const {prefix} = spec.wine;
                    await ensureWinePrefix(prefix);
                    if (prefix === "/" || await fs.realpath(prefix) !== prefix) throw new Error("Shadow Launch needs a local Wine prefix.");
                    // Initializing a new Wine installation can take longer
                    // than the entire normal Shadow startup allowance.
                    const fresh = !await fs.pathExists(path.join(prefix, "system.reg"));
                    if (session.closing) return;
                    if (fresh) {
                        expire(session, startup + WINE_BOOT_TIMEOUT);
                        // Disc games already wait for wineboot before starting.
                        if (!spec.wine.entry || !spec.wine.entry.disc) spec.wine.bootTimeout = WINE_BOOT_TIMEOUT;
                    }
                    if (monitorWineInstall) installer = await monitorWineInstall(session.item, spec.wine);
                    if (session.closing) return;
                }
                session.child = worker(home, spec.save, spec.system, spec.account, spec);
                if (installer && session.child.pid) installer.start(session.child);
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
                if (session.closing) return;
                if (type === "ready" && !session.ready) {
                    session.ready = true;
                    changed();
                    if (session.paused) clearTimeout(session.deadline);
                    else expire(session, session.socket ? 30000 : grace);
                    session.accept();
                } else if ((type === "signal" || type === "peer-error") && session.watching && data) {
                    const payload = signalData(data);
                    if (data.player === undefined || data.player === 0) {
                        if (payload && session.socket) session.socket.emit("shadow-signal", payload, session.quitId);
                        return;
                    }
                    for (const guest of session.guests.values()) {
                        if (!guest.watching || guest.peer.player !== data.player || guest.peer.generation !== data.generation) continue;
                        if (type === "peer-error") leave(session, guest, true, data.error);
                        else if (payload) guest.socket.emit("shadow-signal", payload, session.quitId);
                        break;
                    }
                } else if (type === "speed" && session.started != null && session.socket) {
                    session.speedGeneration = data.generation;
                    session.socket.emit("screencast-speed", data, session.quitId);
                } else if (type === "pointer" && session.watching && session.socket) {
                    (session.socket.volatile || session.socket).emit("shadow-pointer", data, session.quitId);
                } else if (type === "home" && session.watching) {
                    detach(session, true);
                    if (session.socket) session.socket.emit("shadow-home", undefined, session.quitId);
                } else if (type === "ended") stop(session, data);
            });
            send(session, "launch", spec);
        } catch (err) {
            if (session.child) stop(session, err.message);
            else session.finish(err.message);
        }
    }
    function launchError(item, except) {
        const {system, game, parents = []} = item;
        if (!validPart(system) || !validPart(game) || !Array.isArray(parents) || !parents.every(validPart)) {
            return "Select a game for Shadow Launch.";
        }
        if (busy()) return "GuyStation is busy. Try Shadow Launch again in a moment.";
        if (!supported.has(system)) return "Shadow Launch is not available for this system yet.";
        const duplicate = byGame(item);
        if (duplicate && duplicate !== except) return "This game is already running. " + quitHint;
        return conflict(system, tvSystem()) || systemConflict(system, except);
    }
    async function quit(socket, request) {
        const shared = request.quitId !== undefined;
        const session = shared ? sessions.get(request.quitId) : byToken(request.token);
        if (!session || (!shared && session.guests.has(socket))) {
            return {error: "This shadow game has ended.", missing: true};
        }
        if (request.next !== undefined) {
            // Never switch out a game taken over or resumed while the caller
            // was choosing the replacement or awaiting a network catalog.
            const next = launchItem(request.next || {});
            const expectedId = request.sessionId === undefined ? session.id : request.sessionId;
            const switchError = () => {
                if (session.closing || !session.ready || expectedId !== session.id || !session.paused ||
                    (!shared && (session.socket !== socket || session.token !== request.token)) || socket.connected === false) {
                    return "The shadow session changed. Reopen Shadow Launch to check.";
                }
                return launchError(next, session);
            };
            const error = switchError();
            if (error) return {error};
            await resolve(next);
            if (authorize) await authorize(next, next.system);
            const changed = switchError();
            if (changed) return {error: changed};
        }
        await stop(session);
        return {ok: true};
    }
    async function shutdown() {
        await Promise.all(Array.from(sessions.values(), session => stop(session)));
    }
    async function quitAll({quitIds}) {
        // Validate the complete snapshot before stopping even one worker.
        if (!Array.isArray(quitIds) || quitIds.length !== sessions.size ||
            new Set(quitIds).size !== sessions.size || !quitIds.every(id => sessions.has(id))) {
            return {error: "The list of shadow games changed. Check it before quitting all games.", missing: true};
        }
        await shutdown();
        return {ok: true};
    }
    function ownerReply(session, request) {
        return {ok: true, quitId: session.quitId, ...controllerReply(session, session, request.numControllers)};
    }
    async function start(socket, request, pending) {
        const {token, system, resumeOnly} = request;
        if (request.numControllers !== undefined && !validCount(request.numControllers)) {
            return {error: "Choose between 0 and 4 virtual controllers."};
        }
        if (typeof token !== "string" || token.length < 22 || token.length > 128 || sessions.has(token) ||
            find(session => session.id === token)) return {error: "Invalid Shadow Launch session."};
        const claim = request.claim === true;
        const joining = request.join === true;
        const existing = claim || joining ? byGame(request) : byToken(token);
        if ((claim && (!existing || !existing.ready || resumeOnly !== true || joining || request.sessionId !== existing.id)) ||
            ((resumeOnly || joining) && !existing)) {
            return {error: "That shadow game is no longer available.", missing: true};
        }
        if (existing && authorize) {
            // Reconnects must be checked against the running system. A remote
            // authorization can outlive the selected game or a change of owner.
            const id = existing.id;
            await authorize(request, existing.item.system);
            if (!pending.has(request) || existing.closing || socket.connected === false ||
                ((claim || joining) ? existing.id !== id : existing.token !== token)) {
                return {error: "The shadow session changed. Reopen Shadow Launch to check.", missing: true};
            }
        }
        const viewer = viewers.get(socket);
        if (viewer && (viewer !== existing || (!claim && !joining && viewer.guests.has(socket)))) {
            return {error: "Go Home or leave your current shadow game first."};
        }
        // Public IDs and tokens already held by other players cannot become
        // new owner credentials, even if another request raced authorization.
        if (claim || joining || !existing) {
            const used = byToken(token) || find(session => (!joining || session !== existing) &&
                Array.from(session.guests.values()).some(guest => guest.token === token));
            if (used) return {error: "This Shadow Launch token is already in use."};
        }
        if (joining) return join(existing, socket, request);
        if (existing) {
            if (existing.closing) return {error: "The shadow game is closing."};
            if (!resumeOnly && !sameGame(existing.item, request)) return {error: "Choose a new token for a different shadow game."};
            if (claim || existing.socket !== socket || !viewer) {
                const previous = existing.socket;
                const guest = existing.guests.get(socket);
                if (guest) leave(existing, guest);
                detach(existing, false, true);
                if (previous && previous !== socket) previous.emit("shadow-ended", {}, existing.quitId);
                existing.token = token;
                existing.socket = socket;
                addControllers(existing, existing, request.numControllers);
                viewers.set(socket, existing);
                if (existing.ready) expire(existing, 30000);
                changed(existing);
            }
            await existing.pending;
            if (existing.closing || existing.token !== token) return {error: "This shadow game changed.", missing: true};
            return ownerReply(existing, request);
        }
        const error = launchError(request);
        if (error) return {error};
        // Reserve before reading any files. This protects the emulator and
        // save directory from simultaneous Shadow and TV launches.
        const session = {token, socket, item: launchItem(request), quitId: randomBytes(16).toString("hex"),
            id: randomBytes(12).toString("hex"), players: [0], guests: new Map(), generation: 0};
        addControllers(session, session, request.numControllers);
        sessions.set(session.quitId, session);
        viewers.set(socket, session);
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
        changed();
        launch(session);
        await session.pending;
        return ownerReply(session, request);
    }
    function attach(socket) {
        const pending = new Set();
        // During rollout, older pages can omit their token only on their
        // original stream. Never deliver an old input packet to a new game.
        let legacyPeer;
        function current(token, allowLegacy = false) {
            const session = viewers.get(socket);
            if (!session || !session.ready || session.closing) return;
            const guest = session.guests.get(socket);
            const peer = guest || session;
            if (peer.socket !== socket) return;
            if (token !== peer.token && !(allowLegacy && token === undefined && legacyPeer &&
                legacyPeer.quitId === session.quitId && legacyPeer.token === peer.token)) return;
            return {session, guest, peer};
        }
        function handle(event, method) {
            socket.on(event, (request, ack) => {
                const reply = typeof ack === "function" ? ack : () => {};
                method(request || {}).then(reply, err => reply({error: err.message}));
            });
        }
        socket.on("shadow-start", (request, ack) => {
            if (typeof ack !== "function") return;
            if (!request) return ack({error: "Select a game for Shadow Launch."});
            pending.add(request);
            start(socket, request, pending).finally(() => pending.delete(request)).then(ack, err => ack({error: err.message}));
        });
        // Reattach a saved menu entry without taking a stream or resuming it.
        socket.on("shadow-rejoin", async (request, ack) => {
            if (typeof ack !== "function") return;
            const session = request && byToken(request.token);
            const missing = () => !session || session.closing || session.token !== request.token ||
                session.guests.has(socket) || socket.connected === false;
            if (missing()) return ack({missing: true});
            if (authorize) {
                try { await authorize(request, session.item.system); }
                catch (error) { return ack({error: error.message}); }
                if (missing()) return ack({missing: true});
            }
            if (!session.socket) {
                session.socket = socket;
                // Reopening the menu after a refresh is equivalent to Home.
                // It must offer Keep or Quit even if the old tab disconnected
                // during startup, before receiving its first video frame.
                if (!session.paused) {
                    session.paused = true;
                    changed(session);
                }
                if (!session.ready) {
                    try { await session.pending; }
                    catch (_) { return ack({missing: true}); }
                    if (missing() || session.socket !== socket) return ack({missing: true});
                }
                if (session.paused) clearTimeout(session.deadline);
            }
            ack({ok: true, quitId: session.quitId});
        });
        socket.on("shadow-watch", request => {
            if (!request) return;
            if (!viewers.has(socket)) {
                // Existing menus may directly watch their own paused game.
                const session = byToken(request.token);
                if (!session || !session.ready || session.closing || session.socket !== socket) return;
                viewers.set(socket, session);
                session.paused = false;
                changed(session);
            }
            const viewer = current(request.token);
            if (!viewer || viewer.peer.watching) return;
            const {session, guest, peer} = viewer;
            if (!legacyPeer) legacyPeer = {quitId: session.quitId, token: peer.token};
            peer.watching = true;
            const watch = {waitForVideo: true};
            if (guest) Object.assign(watch, guest.peer);
            if (peer.players.length > 1) watch.players = peer.players;
            send(session, "watch", watch);
            if (guest) return;
            clearTimeout(session.deadline);
            if (!request.waitForVideo) play(session);
        });
        socket.on("shadow-playing", request => {
            const viewer = request && current(request.token);
            if (!viewer || !viewer.peer.watching) return;
            if (viewer.guest) {
                clearTimeout(viewer.guest.deadline);
                viewer.guest.playing = true;
            } else play(viewer.session);
        });
        socket.on("shadow-signal", message => {
            const data = signalData(message);
            const viewer = data && current(message.token, true);
            if (!viewer || !viewer.peer.watching) return;
            send(viewer.session, "signal", viewer.guest ? {...viewer.guest.peer, ...data} : data);
        });
        handle("shadow-controllers", async ({token, numControllers}) => {
            const viewer = current(token);
            if (!viewer) return {error: "This shadow game is no longer connected.", missing: true};
            if (!validCount(numControllers)) return {error: "Choose between 0 and 4 virtual controllers."};
            const {session, peer} = viewer;
            addControllers(session, peer, numControllers);
            return {ok: true, ...controllerReply(session, peer, numControllers)};
        });
        socket.on("shadow-input", (message, ack) => {
            const viewer = message && current(message.token, true);
            if (viewer && (viewer.guest ? viewer.guest.playing : viewer.session.started != null)) {
                input(viewer.session, viewer.guest, message);
            }
            if (typeof ack === "function") ack();
        });
        socket.on("shadow-home", request => {
            // A player can close a pending takeover before a remote
            // authorization returns. Leave the existing owner undisturbed.
            if (!request) return;
            for (const proposal of pending) if (proposal.token === request.token) pending.delete(proposal);
            const viewer = current(request.token);
            if (!viewer) return;
            if (viewer.guest) leave(viewer.session, viewer.guest);
            else detach(viewer.session, !request.interrupted);
        });
        handle("shadow-quit", request => quit(socket, request));
        handle("shadow-quit-all", quitAll);
        socket.on("disconnect", () => {
            pending.clear();
            const viewer = viewers.get(socket);
            if (viewer && viewer.guests.has(socket)) leave(viewer, viewer.guests.get(socket));
            for (const session of sessions.values()) {
                if (session.socket !== socket) continue;
                if (!session.paused) detach(session);
                releaseViewer(session, socket);
                session.socket = null;
            }
        });
    }
    return {
        attach, locks, games, supportedSystems: Array.from(supported), playerCounts: shadowPlayerCounts,
        running: () => sessions.size > 0,
        conflict: systemConflict,
        protects(system, game, parents = []) {
            if (!game || !Array.isArray(parents)) return false;
            const path = parents.concat(game);
            return !!find(({item}) => {
                if (item.system !== system) return false;
                const current = item.parents.concat(item.game);
                return path.every((part, i) => part === current[i]);
            });
        },
        shutdown
    };
}

module.exports = {createShadowSession, conflict, startWorker, shadowComputer};
