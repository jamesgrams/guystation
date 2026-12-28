"use strict";

const assert = require("assert");
const fs = require("fs-extra");
const path = require("path");
const vm = require("vm");
const os = require("os");
const {EventEmitter} = require("events");
const {promisify} = require("util");
const wait = promisify(setTimeout);
const {createShadowSession, conflict} = require("../src/lib/shadow-session");
const {emulatorArguments, findLaunchRom} = require("../src/lib/game-files");

const token = "private-session-token-one";
const target = {system: "wii", game: "Game", parents: ["Folder"], token, extension: "Nunchuk"};
function connect(manager) {
    const requests = new EventEmitter();
    const events = [];
    manager.attach({on: requests.on.bind(requests), emit: (...args) => events.push(args)});
    return {
        events, send: requests.emit.bind(requests),
        request: (name, data) => new Promise(resolve => requests.emit(name, data, resolve))
    };
}

async function sessions() {
    const workers = [], times = [], launches = [], locks = [], markers = [];
    const marker = {system: "wii", game: "Game", parents: ["Folder"]};
    let tv = "gba", busy = false, boot = true;
    const manager = createShadowSession({
        tvSystem: () => tv, busy: () => busy,
        resolve: async item => {
            if (item.game === "missing") throw new Error("No ROM");
            if (item.game === "pending") return new Promise(() => {});
            return item;
        },
        recordTime: async (...args) => times.push(args),
        onLocksChanged: update => locks.push(update),
        onGameChanged: game => markers.push(game),
        recordLaunch: async item => launches.push(item),
        grace: 50, startup: 3000,
        worker: home => {
            const child = Object.assign(new EventEmitter(), {connected: true, home, messages: []});
            child.send = message => {
                child.messages.push(message);
                if (message.type === "launch" && boot) setImmediate(() => child.emit("message", {type: "ready"}));
                if (message.type === "quit") setImmediate(() => child.emit("exit", 0));
            };
            workers.push(child);
            return child;
        }
    });
    const first = connect(manager), other = connect(manager);
    const start = item => first.request("shadow-start", {...target, ...item});
    try {
        assert(conflict("wii", "ngc") && conflict("ngc", "wii"));
        assert(conflict("gba", "gba"));
        assert(!conflict("browser", "browser") && !conflict("media", "media"));
        assert(!conflict("gba", "snes"));
        assert((await start({parents: [".."]})).error);
        assert((await start({game: "a/b"})).error);
        assert((await start({system: "dos"})).error);
        assert(manager.supportedSystems.includes("steam"));
        assert(conflict("steam", "steam") && !conflict("steam", "snes"));
        assert((await start({system: "gba"})).error);
        tv = "ngc";
        assert.match((await start()).error, /Dolphin/);
        tv = "gba";
        busy = true;
        assert.match((await start()).error, /busy/);
        busy = false;
        assert.match((await start({game: "missing"})).error, /No ROM/);
        assert(!manager.conflict("wii"));
        const ready = start();
        assert.strictEqual(manager.currentGame(), null);
        assert.deepStrictEqual(markers, [], "failed and pending launches have no icon");
        assert.deepStrictEqual(Object.keys(locks[locks.length - 1]).sort(), ["ngc", "wii"]);
        assert.deepStrictEqual(locks[locks.length - 1], manager.locks());
        assert(manager.conflict("ngc") && manager.conflict("wii") && !manager.conflict("gba"));
        assert(manager.protects("wii", "Folder"));
        assert(manager.protects("wii", "Game", ["Folder"]));
        assert(!manager.protects("wii", "Other", ["Folder"]));
        assert((await other.request("shadow-start", {...target, token: token + "2"})).error);
        assert((await ready).ok);
        assert.deepStrictEqual(markers, [marker], "publish only the catalog identity");
        assert.deepStrictEqual(manager.currentGame(), marker, "new menus get the same marker");
        const child = workers[0];
        assert.deepStrictEqual(child.messages[0].data, targetWithoutToken());
        const message = type => child.messages.filter(m => m.type === type);
        other.send("shadow-watch", {token});
        first.send("shadow-watch", {token: "wrong"});
        assert.strictEqual(launches.length, 0);
        first.send("shadow-watch", {token, waitForVideo: true});
        first.send("shadow-watch", {token, waitForVideo: true});
        first.send("shadow-input", {body: "too early"});
        first.send("shadow-playing", {token: "wrong"});
        other.send("shadow-playing", {token});
        assert.strictEqual(message("watch").length, 1);
        assert.strictEqual(message("input").length, 0);
        assert.strictEqual(message("play").length, 0);
        assert.strictEqual(launches.length, 0);
        first.send("shadow-playing", {token});
        first.send("shadow-playing", {token});
        assert.strictEqual(message("play").length, 1);
        first.send("shadow-input", {body: "pad"});
        other.send("shadow-input", {body: "stray input"});
        other.send("shadow-signal", {candidate: "stray signal"});
        first.send("shadow-signal", {candidate: "ice"});
        child.emit("message", {type: "signal", data: {description: "offer"}});
        assert.strictEqual(message("input").length, 1);
        assert.strictEqual(message("signal").length, 1);
        assert.strictEqual(other.events.length, 0);
        assert.strictEqual(first.events[0][0], "shadow-signal");
        first.send("shadow-home", {token});
        assert.deepStrictEqual(manager.currentGame(), marker, "Home keeps the marker");
        assert(manager.locks().ngc && manager.locks().wii);
        first.send("shadow-input", {body: "paused"});
        assert.strictEqual(message("input").length, 1);
        assert.strictEqual(message("home").length, 1);
        assert.strictEqual(times.length, 1);
        assert.deepStrictEqual(times[0][0], targetWithoutToken());
        assert(times[0][2] >= times[0][1]);
        assert(manager.conflict("ngc"));
        first.send("disconnect");
        assert((await other.request("shadow-rejoin", {token: "wrong"})).missing);
        assert((await first.request("shadow-rejoin", {token})).ok);
        await wait(80);
        assert(manager.conflict("wii"));
        assert.strictEqual(message("play").length, 1);
        assert.strictEqual(launches.length, 1);
        assert((await start({resumeOnly: true})).ok);
        first.send("shadow-watch", {token});
        first.send("disconnect");
        assert.strictEqual(message("home").length, 2);
        assert((await other.request("shadow-start", {token, resumeOnly: true})).ok);
        other.send("shadow-watch", {token});
        assert.strictEqual(workers.length, 1);
        first.send("shadow-input", {body: "stale"});
        assert.strictEqual(message("input").length, 1);
        child.emit("message", {type: "home"});
        assert.strictEqual(other.events[0][0], "shadow-home");
        assert.strictEqual(times.length, 3);
        assert.strictEqual(launches.length, 3);
        assert((await first.request("shadow-quit", {token: "wrong"})).missing);
        assert((await other.request("shadow-quit", {token})).ok);
        assert.deepStrictEqual(markers, [marker, null], "resuming does not duplicate the marker");
        assert.strictEqual(manager.currentGame(), null);
        assert.deepStrictEqual(locks[locks.length - 1], {});
        assert(!(await fs.pathExists(child.home)));
        assert(!manager.conflict("ngc"));
        assert((await start({resumeOnly: true})).missing);
        assert((await start({system: "snes"})).ok);
        first.send("shadow-watch", {token, waitForVideo: true});
        first.send("shadow-home", {token});
        first.send("shadow-playing", {token});
        assert.strictEqual(times.length, 3);
        assert.strictEqual(launches.length, 3);
        first.send("disconnect");
        for (let i = 0; manager.conflict("snes") && i < 100; i++) await wait(10);
        assert(!manager.conflict("snes"));
        assert.strictEqual(markers[markers.length - 1], null, "disconnect timeout removes the marker");
        assert((await first.request("shadow-rejoin", {token})).missing);
        assert.strictEqual(workers[1].messages.slice(-1)[0].type, "quit");
        const pending = start({game: "pending"});
        await manager.shutdown();
        assert((await pending).error);
        boot = false;
        const cancelled = start();
        while (workers.length < 3) await wait(1);
        await first.request("shadow-quit", {token});
        assert((await cancelled).error);
        assert(!manager.conflict("wii"));

        // A page reload while the emulator boots can rejoin the pending
        // session. The replacement menu owns it, without advancing gameplay.
        const loading = start();
        while (workers.length < 4) await wait(1);
        first.send("disconnect");
        const restored = other.request("shadow-rejoin", {token});
        workers[3].emit("message", {type: "ready"});
        assert((await loading).ok && (await restored).ok);
        await wait(80);
        assert(manager.running());
        assert.deepStrictEqual(workers[3].messages.map(message => message.type), ["launch"]);
        assert((await other.request("shadow-start", {token, resumeOnly: true})).ok);
        other.send("shadow-watch", {token});
        assert(workers[3].messages.some(message => message.type === "play"));
        workers[3].emit("exit", null, "SIGKILL");
        await manager.shutdown();
        assert.deepStrictEqual(manager.locks(), {});
        assert.strictEqual(markers[markers.length - 1], null, "worker exit removes the marker");
        assert(other.events.some(([name, result]) => name === "shadow-ended" && result && /unexpectedly/.test(result.error)));
    } finally {
        await manager.shutdown();
    }
}

function targetWithoutToken() {
    const {token, ...item} = target;
    return item;
}

async function switchGames() {
    const next = {token: token + "-next", system: "ngc", game: "Other", parents: []};
    const workers = [], markers = [], launches = [];
    let tv = "gba", busy = false, holdCheck = false, finishCheck, holdExit = false;
    const manager = createShadowSession({
        tvSystem: () => tv, busy: () => busy,
        async resolve(item) {
            if (item.game === "Missing") throw new Error("No ROM");
            if (holdCheck) await new Promise(resolve => { finishCheck = resolve; });
            return item;
        },
        recordLaunch: async item => launches.push(item), recordTime: async () => {},
        onGameChanged: item => markers.push(item),
        worker() {
            const child = Object.assign(new EventEmitter(), {connected: true, messages: []});
            child.send = ({type}) => {
                child.messages.push(type);
                if (type === "launch") setImmediate(() => child.emit("message", {type: "ready"}));
                if (type === "quit" && !holdExit) setImmediate(() => child.emit("exit", 0));
            };
            workers.push(child);
            return child;
        }
    });
    const first = connect(manager), other = connect(manager);
    const replace = (client, item = next) => client.request("shadow-quit", {token, next: item});
    async function duringCheck(change, item = next) {
        holdCheck = true;
        finishCheck = null;
        const result = replace(first, item);
        await new Promise(resolve => setImmediate(resolve));
        assert(finishCheck, "check the requested game before closing the previous one");
        await change();
        holdCheck = false;
        finishCheck();
        assert((await result).error, "a stale preflight must not stop the game");
    }
    try {
        assert((await first.request("shadow-start", target)).ok);
        first.send("shadow-watch", {token});
        assert((await replace(first)).error, "only a paused game can be replaced");
        first.send("shadow-home", {token});
        const original = manager.currentGame();
        assert((await first.request("shadow-quit", {token: next.token, next})).error);
        assert((await replace(other)).error, "a different socket cannot replace the owner's game");
        for (const invalid of [{parents: [".."]}, {game: "Missing"}, {system: "dos"}, {system: tv}]) {
            assert((await replace(first, {...next, ...invalid})).error);
        }
        busy = true;
        assert((await replace(first)).error);
        busy = false;
        await duringCheck(() => { tv = "nes"; }, {...next, system: "nes"});
        tv = "gba";
        await duringCheck(() => { busy = true; });
        busy = false;
        await duringCheck(async () => {
            first.send("disconnect");
            assert((await other.request("shadow-rejoin", {token})).ok);
        });
        assert.deepStrictEqual(manager.currentGame(), original);
        assert.deepStrictEqual(workers[0].messages, ["launch", "watch", "play", "home"]);
        assert.deepStrictEqual(markers, [original]);
        assert.deepStrictEqual(launches, [targetWithoutToken()]);

        // Switching from Wii to GameCube is safe once the old Dolphin exits.
        holdExit = true;
        let acknowledged = false;
        const stopped = replace(other).then(reply => { acknowledged = true; return reply; });
        await new Promise(resolve => setImmediate(resolve));
        assert.strictEqual(acknowledged, false);
        assert.strictEqual(workers.length, 1);
        assert.strictEqual(workers[0].messages.slice(-1)[0], "quit");
        assert(manager.conflict("ngc"));
        assert.deepStrictEqual(manager.currentGame(), original);
        workers[0].emit("exit", 0);
        holdExit = false;
        assert((await stopped).ok);
        assert(!manager.running());
        assert((await other.request("shadow-start", next)).ok);
        const replacement = {system: next.system, game: next.game, parents: next.parents};
        assert.deepStrictEqual(markers, [original, null, replacement]);
        assert.deepStrictEqual(workers[1].messages, ["launch"]);
        assert((await first.request("shadow-quit", {token})).missing);
        assert.deepStrictEqual(manager.currentGame(), replacement);
        assert((await other.request("shadow-quit", {token: next.token})).ok);
    } finally {
        if (holdExit && workers[0].messages.includes("quit")) workers[0].emit("exit", 0);
        holdExit = false;
        await manager.shutdown();
    }
}

async function resolveCatalog() {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "shadow-catalog-"));
    const source = await fs.readFile(path.join(__dirname, "../src/index.js"), "utf8");
    const entries = {
        snes: {games: {Game: {rom: "game.sfc"}}},
        browser: {games: {Site: {siteUrl: "https://example.org/"}, Stream: {siteUrl: "http://localhost/assets/stream.html"}}}
    };
    const state = vm.createContext({
        URL, path, fsExtra: fs, fs, systemsDict: entries, desktopHome: root,
        sambaOn: false, MEDIA: "media", BROWSER: "browser", CURRENT_SAVE_DIR: "current",
        SCREENSHOTS_DIR: "screenshots", STATUS_DOWNLOADING: "downloading", STATUS_ROM_FAILED: "failed",
        ERROR_MESSAGES: {noGame: "Missing game", noRomFile: "Missing ROM"},
        readSystemMetadata: async () => ({command: process.execPath, saveDirFlag: "-sramdir", saveDirArgType: " ",
            screenshotsDirFlag: "-sshotdir", screenshotsDirArgType: " ", argsFirst: true, extraFlags: ["-fullscreen"]}),
        generateGameDir: () => root, generateSavesDir: () => path.join(root, "saves"),
        launchRomLocation: (system, game, file) => path.join(root, file),
        emulatorArguments, findLaunchRom
    });
    for (const name of ["getGameDictEntry", "isInvalidGame", "resolveShadowGame"]) {
        vm.runInContext(source.match(new RegExp("^ *(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], state);
    }
    try {
        const save = path.join(root, "saves", "Slot 2");
        await fs.ensureDir(save);
        await fs.ensureFile(path.join(root, "game.sfc"));
        const selected = path.join(root, "saves", "current");
        await fs.symlink("Slot 2", selected);
        const request = {system: "snes", game: "Game", parents: [], command: "untrusted", save: "/tmp"};
        const spec = await state.resolveShadowGame(request);
        assert.strictEqual(spec.metadata.command, process.execPath);
        assert.strictEqual(spec.save, save);
        assert.deepStrictEqual(spec.args, ["-sramdir", save, "-sshotdir", save + "/screenshots/", "-fullscreen", spec.rom]);
        await fs.unlink(selected);
        await fs.symlink(root, selected);
        await assert.rejects(state.resolveShadowGame(request), /valid save/);
        await assert.rejects(state.resolveShadowGame({...request, game: "Absent"}), /Missing game/);
        const site = await state.resolveShadowGame({system: "browser", game: "Site", parents: []});
        assert.strictEqual(site.siteUrl, "https://example.org/");
        await assert.rejects(state.resolveShadowGame({system: "browser", game: "Stream", parents: []}), /regular launcher/);
        const dolphin = {optionPrefix: "-C", saveDirFlag: "GC", saveDirArgType: "=", extraFlags: ["-C", "Fullscreen=True"], argsFirst: true};
        assert.deepStrictEqual(emulatorArguments(dolphin, {location: "file"}, root, save), ["-C", "GC=" + save, "-C", "Fullscreen=True", "file"]);
    } finally {
        await fs.remove(root);
    }
}

sessions().then(switchGames).then(resolveCatalog).then(() => console.log("Shadow session checks passed")).catch(error => {
    console.error(error);
    process.exitCode = 1;
});
