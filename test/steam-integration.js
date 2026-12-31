const assert = require("assert");
const {EventEmitter} = require("events");
const os = require("os");
const path = require("path");
const vm = require("vm");
const axios = require("axios");
const express = require("express");
const fs = require("fs-extra");
const multer = require("multer");
const {readMetadataFile, updateMetadataFile} = require("../src/lib/game-files");
const {launchSteamSession, launchSteamLibrary} = require("../src/lib/steam-session");

const source = fs.readFileSync(path.join(__dirname, "../src/index.js"), "utf8");
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function until(check) {
    const deadline = Date.now() + 1500;
    while (!await check()) {
        if (Date.now() > deadline) throw new Error("Timed out waiting for the server state");
        await wait(10);
    }
}

// Run the production Express routes without starting the station's desktop, input devices or network services.
function loadServer(context) {
    for (const name of [
        "getData", "deleteKeyRecursive", "getTotalPlaytime", "updateGameMetaData", "recordItemLaunch",
        "writeResponse", "writeActionResponse", "writeLockedResponse", "manualQuitConflict", "isBeingPlayed",
        "isBrowserOrClone", "getGameDictEntry", "launchGame", "openGame", "launchSteam", "quitGame", "blankCurrentGame",
        "gameHasInput", "syncMenuInput", "runningTVGame", "changedTVSession",
        "startUpdatePlaytime", "stopUpdatePlaytime", "recordPlaytime", "goHome", "pauseGame", "rejectProtectedEdit",
        "setMultipleControls", "setControls"
    ]) {
        const match = source.match(new RegExp("^ *(?:async )?function " + name + "\\([^]*?^\\}", "m"));
        assert(match, name);
        vm.runInContext(match[0], context);
    }
    const routes = /^app\.(get|post|put|patch|delete|use)\("(\/[^"]+)"/gm;
    let match;
    while ((match = routes.exec(source))) {
        if (!["/data", "/launch/check", "/launch", "/quit", "/home", "/game", "/game/check-edit", "/save", "/controls", "/controls-multiple", "/recent"].includes(match[2])) continue;
        const end = match[1] === "use" ? source.indexOf(";", match.index) + 1 : source.indexOf("\n});", match.index) + 4;
        vm.runInContext(source.slice(match.index, end), context);
    }
}

async function run() {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "guystation-steam-api-"));
    const games = ["10", "20"].map(appId => ({appId, name: "Title " + appId, launcher: "native", steamRoot: dir}));
    const windows = new Set(), dispatched = [], focused = [], inputStates = [];
    let allowClose = true, rejectDispatch = false, menuFocus = 0, staleWindow, covers = 0, covered = false;
    const platform = {
        readAccount: async name => ({name, uid: 1000}),
        async inspectGame(id) {
            if (id === staleWindow && !windows.has(id)) {
                staleWindow = null;
                throw Object.assign(new Error("Command failed: wmctrl -lpGx"), {
                    stderr: "X Error of failed request:  BadWindow (invalid Window parameter)"
                });
            }
            return {alive: windows.has(id), windows: windows.has(id) ? [{id}] : []};
        },
        async inspectLibrary() {
            return {alive: windows.has("library"), windows: windows.has("library") ? [{id: "library"}] : []};
        },
        async dispatch(account, launcher, id) {
            assert.strictEqual(inputStates[inputStates.length - 1], true, "menu blocked before Steam dispatch");
            assert.deepStrictEqual([account.name, launcher], ["player", "native"]);
            if (rejectDispatch) throw new Error("Steam needs sign-in");
            dispatched.push(id);
            windows.add(id === null ? "library" : id);
            return new EventEmitter();
        },
        close: async id => { if (allowClose) windows.delete(id); },
        minimize: async id => windows.delete(id),
        activate: async id => focused.push(id),
        sleep: wait, startupTimeout: 100, quitTimeout: 35, pollInterval: 5
    };
    const app = express();
    app.use(express.json());
    const uploads = path.join(dir, "uploads");
    const systems = path.join(dir, "systems");
    const history = path.join(dir, "steam-history.json");
    const noop = () => {};
    const state = vm.createContext({
        players: new (require("../src/lib/players"))(), tvSessionId: null, randomBytes: require("crypto").randomBytes,
        shadowLaunch: {conflict: () => false, protects: () => false},
        gameEz: {defaults: write => write(fs)},
        app, fs, fsExtra: fs, upload: multer({dest: uploads}), steamHistoryPath: history, SYSTEMS_DIR_FULL: systems,
        steamLibrary: {scan: async () => games, getClient: async () => ({launcher: "native", steamRoot: dir})},
        launchSteamSession: options => launchSteamSession(options, platform),
        launchSteamLibrary: options => launchSteamLibrary(options, platform),
        readMetadataFile, updateMetadataFile, desktopAccount: {username: "player"}, desktopHome: dir,
        setInterval, clearInterval, setTimeout, pcChangeLoop: null, WATCH_FOLDERS_INTERVAL: 1, UPDATE_PLAYTIME_INTERVAL: 2000,
        currentEmulator: null, currentGame: null, currentSystem: null, currentParentsString: null, currentGameStart: null,
        stoppingGuystation: false, pendingGameLaunches: 0, needToRefocusGame: false, SYSTEM_DOS: "dos",
        currentPlaytimeInterval: null, recordCurrentPlaytime: null, steamCatalogRevision: null, systemsDict: {},
        catalogPreviewsChanged: false, clientSocketIds: [], hash: require("object-hash"), requestLocked: false,
        sambaOn: false, SEPARATOR: "/", MEDIA: "media", BROWSER: "browser", properResolution: true, dedicatedMenuWindow: true,
        fullscreenPip: false, pipWindowParent: null, IP: "127.0.0.1", SUCCESS: "success", FAILURE: "failure",
        HTTP_OK: 200, HTTP_SEMANTIC_ERROR: 422, HTTP_TEMPORARILY_UNAVAILABLE: 503,
        ERROR_MESSAGES: {gameBeingPlayed: "Quit first", genericError: "Unexpected failure", noGame: "Unknown game"},
        menuPage: {isClosed: () => false, bringToFront: async () => menuFocus++,
            evaluate: async (fn, active) => inputStates.push(active)}, menuPageIsActive: () => true,
        startLaunchCover() { covered = true; covers++; }, stopLaunchCover() { covered = false; },
        stopFullscreenChecks: noop, saveCurrentResolution: noop, ensurePipNotFullscreen: noop, updateTwitchStream: noop, updateMute: noop,
        syncPipWindow: noop, disableQuitMotionDetectGameOnIdle: noop, ensureProperResolution: noop,
        pauseRemoteMedia: noop,
        console: {log: noop, warn: noop, error: console.error}
    });
    let server;
    try {
        await fs.ensureDir(systems);
        loadServer(state);
        server = app.listen(0, "127.0.0.1");
        await new Promise((resolve, reject) => server.once("listening", resolve).once("error", reject));
        const api = axios.create({baseURL: "http://127.0.0.1:" + server.address().port, proxy: false,
            validateStatus: () => true});
        async function request(method, url, data, status = 200, headers) {
            const result = await api.request({method, url, data, headers});
            assert.strictEqual(result.status, status, method + " " + url + ": " + JSON.stringify(result.data));
            if (status === 422) {
                assert(result.data.message && result.data.message !== state.ERROR_MESSAGES.genericError, url);
                if (url === "/save" || url === "/game") assert(/Manage Steam games and saves/.test(result.data.message));
                if (url.startsWith("/controls")) assert(/Steam Input/.test(result.data.message));
            }
            return result.data;
        }
        const catalog = (await request("get", "/data")).systems;
        // The Samba client station checks both the source of a move and the
        // selected save before the storage host receives an edit or upload.
        state.shadowLaunch.protects = (system, game, parents) => system === "snes" && game === "Private" &&
            Array.isArray(parents) && parents.join("/") === "Folder";
        const selected = {system: "snes", game: "Private", parents: ["Folder"], omitSystems: true};
        const blockedSave = await request("post", "/game/check-edit", selected, 422);
        assert.match(blockedSave.message, /shadow game/);
        await request("post", "/game/check-edit", {...selected, system: "nes", oldSystem: "snes",
            oldGame: "Private", oldParents: JSON.stringify(selected.parents)}, 422);
        await request("post", "/game/check-edit", {...selected, parents: ["Another folder"]});
        const first = {system: "steam", game: "10", parents: []};
        const second = {...first, game: "20"};
        assert(catalog.steam.readOnly);
        assert.strictEqual(catalog.steam.games["10"].title, "Title 10");
        for (const game of ["", 10, "10/restart", "30"]) {
            await request("post", "/launch", {...first, game}, 422);
        }
        await request("post", "/launch", {...first, parents: ["folder"]}, 422);
        assert.deepStrictEqual(dispatched, []);
        const blocked = () => inputStates[inputStates.length - 1];
        assert.strictEqual(blocked(), false, "failed launch returns controls");

        const started = await request("post", "/launch", first);
        const tvSessionId = started.tvGame.tvSessionId;
        assert(tvSessionId && !started.tvGame.paused);
        assert.strictEqual(started.tvGame.title, "Title 10");
        assert.strictEqual(started.itemLaunched, true);
        assert.strictEqual(blocked(), true);
        const item = started.systems.steam.games["10"];
        assert(covered);
        assert(item.playing && item.lastLaunched && item.playtimeInfo.totalSessions === 1);
        await request("post", "/launch/check", second, 422);
        await request("post", "/launch", {...second, requireManualQuit: true}, 422);
        await request("post", "/launch", {system: "steam", game: null, parents: [], requireManualQuit: true}, 422);
        assert.deepStrictEqual(dispatched, ["10"]);
        let pauses = 0;
        state.currentEmulator.pause = async () => { pauses++; return true; };
        assert((await request("post", "/home", {})).didPause);
        assert(!covered, "Home releases the launch cover");
        assert.strictEqual(pauses, 1);
        assert.strictEqual(menuFocus, 1);
        const paused = await request("get", "/data?nonessential=true&systemsDictHash=" + started.systemsDictHash);
        assert(paused.tvGame.paused && paused.tvGame.tvSessionId === tvSessionId);
        assert.strictEqual(blocked(), false, "Home returns controls even when Chrome already reports focus");
        assert(windows.has("10"));
        await request("post", "/launch/check", first);
        const resumed = await request("post", "/launch", {...first, tvSessionId, requireManualQuit: true});
        assert(!resumed.tvGame.paused && resumed.tvGame.tvSessionId === tvSessionId);
        assert.strictEqual(resumed.systems.steam.games["10"].playtimeInfo.totalSessions, 2);
        assert.strictEqual(blocked(), true);
        assert.deepStrictEqual(dispatched, ["10"]);
        assert.deepStrictEqual(focused, ["10", "10"]);
        assert.strictEqual(covers, 1, "resuming a Steam game skips the launch cover");

        allowClose = false;
        await request("post", "/quit", {}, 422);
        await request("post", "/launch", second, 422);
        assert.deepStrictEqual(dispatched, ["10"]);
        assert(state.currentEmulator.running);
        assert.strictEqual(blocked(), true, "a failed switch leaves the first game in control");
        allowClose = true;
        // Home keeps the old Steam session alive. Its window can disappear
        // partway through wmctrl's first listing after the close request.
        assert((await request("post", "/home", {})).didPause);
        assert.strictEqual(pauses, 2);
        staleWindow = first.game;
        inputStates.length = 0;
        const switched = await request("post", "/launch", second);
        assert.notStrictEqual(switched.tvGame.tvSessionId, tvSessionId);
        for (const route of ["/launch/check", "/launch", "/quit"]) {
            const stale = await request("post", route, {...first, tvSessionId}, 422);
            assert.match(stale.message, /game on GuyStation changed/);
            assert.strictEqual(state.currentGame, "20");
        }
        assert(inputStates.length && inputStates.every(Boolean), "replacing a paused game never enables the menu mid-launch");
        assert.strictEqual(staleWindow, null);
        assert.deepStrictEqual(dispatched, ["10", "20"]);
        assert.strictEqual(switched.systems.steam.games["10"].playing, undefined);
        assert(switched.systems.steam.games["20"].playing);
        assert.deepStrictEqual([...windows], ["20"]);
        const stopped = await request("post", "/quit", {});
        assert.strictEqual(stopped.systems.steam.games["20"].playing, undefined);
        assert.strictEqual(state.currentEmulator, null);
        assert.strictEqual(blocked(), false, "Quit returns controls");
        assert.deepStrictEqual([...windows], []);
        rejectDispatch = true;
        const launchHistory = await fs.readJson(history);
        await request("post", "/launch", first, 422);
        assert(!covered, "failed Steam launch releases the menu");
        assert.deepStrictEqual(await fs.readJson(history), launchHistory);
        rejectDispatch = false;
        await request("post", "/launch", first);
        const focusBeforeExit = menuFocus;
        windows.delete("10"); // The game exits from its own menu.
        await until(() => menuFocus > focusBeforeExit);
        assert.strictEqual(blocked(), false, "a game that exits on its own returns controls");
        assert.strictEqual(state.currentEmulator, null);
        assert(!(await request("get", "/data")).systems.steam.games["10"].playing);

        const beforeEdit = await fs.readJson(history);
        for (const method of ["post", "put", "patch", "delete"]) {
            await request(method, "/save", first, 422);
        }
        for (const method of ["post", "put", "delete"]) {
            await request(method, "/game", first, 422);
        }
        await request("put", "/game", {...first, oldSystem: "steam", system: "nes"}, 422);
        await request("put", "/game", {...first, oldSystem: "nes"}, 422);
        const body = "--upload\r\nContent-Disposition: form-data; name=\"system\"\r\n\r\nsteam\r\n" +
            "--upload\r\nContent-Disposition: form-data; name=\"file\"; filename=\"ignored.bin\"\r\n\r\ndata\r\n--upload--\r\n";
        await request("post", "/game", body, 422, {"Content-Type": "multipart/form-data; boundary=upload"});
        await until(async () => (await fs.readdir(uploads)).length === 0);
        await request("post", "/controls", {systems: ["steam"], values: {}}, 422);
        await request("post", "/controls-multiple", {controllers: [{systems: ["steam"], values: {}, controller: 0}]}, 422);
        await request("post", "/recent", first, 422);
        assert.deepStrictEqual(await fs.readJson(history), beforeEdit);
        assert.deepStrictEqual(await fs.readdir(systems), []);

        // The system heading opens the desktop Library even with an empty shelf.
        const library = {system: "steam", game: null, parents: []};
        state.steamLibrary.scan = async () => [];
        const opened = await request("post", "/launch", library);
        assert(!covered, "the Steam Library is not a game");
        assert.strictEqual(opened.itemLaunched, false);
        assert.strictEqual(opened.systems.steam.playing, true);
        assert.deepStrictEqual(opened.systems.steam.games, {});
        assert.strictEqual(state.currentGameStart, null);
        assert.strictEqual(blocked(), true, "the Library also owns input without recording playtime");
        await request("post", "/home", {});
        assert.strictEqual(blocked(), false);
        await request("post", "/launch", {...library, requireManualQuit: true});
        assert.strictEqual(focused[focused.length - 1], "library");
        const closed = await request("post", "/quit", {});
        assert(!closed.systems.steam.playing);
        assert.deepStrictEqual(await fs.readJson(history), beforeEdit);
        state.steamLibrary.getClient = async () => null;
        await request("post", "/launch", library, 422);

        // A Samba station launches only its own Steam games, even when its storage host has Steam.
        Object.assign(state, {sambaOn: true, sambaUrl: "storage", HTTP: "http://", PORT: 8080,
            sambaCatalogHash: null, sambaSystemMetadata: null, axios: {get: async () => ({data: {
                systemsDictHash: "storage", systems: {steam: {games: {"30": {game: "30", title: "Storage only"}}}}
            }})}});
        state.steamLibrary.scan = async () => games;
        const beforeLaunch = dispatched.length;
        await request("post", "/launch", {...first, game: "30"}, 422);
        assert.strictEqual(dispatched.length, beforeLaunch);
        const sambaLaunch = await request("post", "/launch", first);
        assert.deepStrictEqual(Object.keys(sambaLaunch.systems.steam.games), ["10", "20"]);
        assert(sambaLaunch.systems.steam.games["10"].playing);
        assert.strictEqual(dispatched[beforeLaunch], "10");
        await request("post", "/quit", {});
    } finally {
        clearInterval(state.currentPlaytimeInterval);
        if (server) await new Promise(resolve => server.close(resolve));
        await fs.remove(dir);
    }
}

run().catch(err => { console.error(err); process.exitCode = 1; });
