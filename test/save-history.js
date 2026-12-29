"use strict";

const assert = require("assert");
const {EventEmitter} = require("events");
const fs = require("fs-extra");
const os = require("os");
const path = require("path");
const vm = require("vm");
const history = require("../src/lib/save-history");
const {createShadowSession} = require("../src/lib/shadow-session");

async function files(root) {
    const saves = path.join(root, "saves");
    const slot = path.join(saves, "Slot [1]");
    const storage = path.join(root, ".save-history", path.basename(slot));
    const save = path.join(slot, "card/progress.sav");
    const screenshot = path.join(slot, "screenshots/image.png");
    const resume = path.join(slot, ".guystation-resume");
    const current = path.join(saves, "current");
    await fs.outputFile(screenshot, "screen");
    await fs.outputFile(path.join(slot, "nand_tmp/format"), "format");
    await fs.writeFile(resume, "state");
    await fs.writeFile(resume + ".tmp", "pending");
    await fs.symlink("..", path.join(slot, "loop"));
    await fs.symlink(path.basename(slot), current);
    await history.capture(slot);
    assert(!await fs.pathExists(storage), "screenshots, links and housekeeping alone are not saves");
    await fs.outputFile(save, "first");
    const pinned = await history.begin(saves);
    assert.strictEqual(pinned, slot);
    const [first] = await history.list(slot);
    assert(first.current);
    assert.deepStrictEqual(await fs.readdir(path.join(storage, first.id)), ["card"]);
    await fs.writeFile(screenshot, "new screen");
    await fs.writeFile(save, "first");
    await Promise.all([history.capture(slot), history.capture(slot)]);
    assert.deepStrictEqual(await history.list(slot), [first]);

    await fs.writeFile(save, "last!");
    await fs.outputFile(path.join(slot, "new.dat"), "later");
    await fs.mkdir(path.join(saves, "Other"));
    await fs.unlink(current);
    await fs.symlink("Other", current);
    await history.record(pinned);
    const [second, older] = await history.list(slot);
    assert(second.current && older.id === first.id && !older.current);
    assert.deepStrictEqual(await history.list(path.join(saves, "Other")), []);
    const screenshotInode = (await fs.stat(screenshot)).ino;
    await assert.rejects(history.restore(slot, "../" + first.id));
    await assert.rejects(history.restore(slot, "0".repeat(13) + "-" + "0".repeat(64)));
    // Simulate an unsupported atomic directory exchange.
    const previous = process.env.PATH;
    try {
        process.env.PATH = root;
        await assert.rejects(history.restore(slot, first.id));
    } finally { process.env.PATH = previous; }
    assert.strictEqual(await fs.readFile(save, "utf8"), "last!");
    assert.strictEqual(await fs.readFile(resume, "utf8"), "state");
    assert.strictEqual((await fs.stat(screenshot)).ino, screenshotInode);
    assert.strictEqual((await fs.readdir(storage)).length, 2);
    await history.restore(slot, first.id);
    assert.strictEqual(await fs.readFile(save, "utf8"), "first");
    assert.strictEqual(await fs.readFile(path.join(slot, "nand_tmp/format"), "utf8"), "format");
    assert.strictEqual(await fs.readlink(path.join(slot, "loop")), "..");
    assert.strictEqual((await fs.stat(screenshot)).ino, screenshotInode);
    for (const file of [resume, resume + ".tmp", path.join(slot, "new.dat")]) assert(!await fs.pathExists(file));
    assert.strictEqual(await fs.readlink(current), "Other");
    await history.capture(slot);
    assert.strictEqual((await history.list(slot)).length, 2, "replaying an older version reuses its storage");
    await history.restore(slot, second.id);
    assert.strictEqual(await fs.readFile(save, "utf8"), "last!");
    assert.strictEqual(await fs.readFile(path.join(slot, "new.dat"), "utf8"), "later");
    for (let i = 0; i < 12; ++i) {
        await fs.writeFile(save, String(i));
        await history.capture(slot);
    }
    const versions = await history.list(slot);
    assert.strictEqual(versions.length, 10);
    assert(versions.every((v, i) => !i || v.time < versions[i - 1].time));
    await fs.writeFile(save, "not previously captured");
    await history.restore(slot, versions[9].id);
    assert.strictEqual(await fs.readFile(save, "utf8"), "2");
    const backup = (await history.list(slot))[0];
    await history.restore(slot, backup.id);
    assert.strictEqual(await fs.readFile(save, "utf8"), "not previously captured");
    await fs.writeFile(path.join(storage, versions[2].id, "new.dat"), "damaged");
    await assert.rejects(history.restore(slot, versions[2].id), /Damaged/);
    assert.strictEqual(await fs.readFile(save, "utf8"), "not previously captured");
    const renamed = path.join(saves, "Renamed");
    await fs.rename(slot, renamed);
    await history.rename(slot, renamed);
    assert.strictEqual((await history.list(renamed)).length, 10);
    await history.remove(renamed);
    assert.deepStrictEqual(await history.list(renamed), []);
    await fs.symlink(root, path.join(root, ".save-history/Renamed"));
    await assert.rejects(history.capture(renamed), /directory/);
}

async function api(root) {
    const gameDir = path.join(root, "snes/games/Favorites/Game");
    const slot = path.join(gameDir, "guystation-players/p1/saves/one");
    const file = path.join(slot, "game.srm");
    const item = {system: "snes", game: "Game", parents: ["Favorites"], save: "one"};
    const game = {saves: {one: {}, two: {}}};
    const source = await fs.readFile(path.join(__dirname, "../src/index.js"), "utf8");
    let playing = false, shadow = false;
    const ctx = vm.createContext({
        systemsDict: {snes: {games: {Favorites: {isFolder: true, games: {Game: game}}}}},
        SYSTEMS_DIR_FULL: root, BROWSER: "browser", MEDIA: "media", SYSTEM_DOS: "dos", SYSTEM_PC: "pc",
        CURRENT_SAVE_DIR: "current", ERROR_MESSAGES: {saveDoesNotExist: "missing", gameBeingPlayed: "running"},
        fsExtra: fs, path, saveHistory: history, console: {warn() {}}, requestLocked: false, pendingGameLaunches: 0,
        generateGameDir: () => gameDir, SEPARATOR: "/", SAVES_DIR: "saves", players: {current: {id: "p1"}},
        shadowLaunch: {protects: () => shadow}, isBeingPlayed: () => playing,
        writeActionResponse: (req, res, error, payload) => Object.assign(res, {error}, payload),
        writeLockedResponse: (req, res) => { res.error = "busy"; }
    });
    for (const name of ["generateSavesDir", "generateSaveDir", "getGameDictEntry", "handleSaveHistory"]) {
        vm.runInContext(source.match(new RegExp("^(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], ctx);
    }
    async function request(body, restore = true, view) {
        const result = {};
        await ctx.handleSaveHistory({body: {...item, ...body}, view}, result, restore);
        return result;
    }
    await fs.outputFile(file, "a");
    await history.capture(slot);
    await fs.writeFile(file, "b");
    const version = (await request({}, false)).versions[0].id;
    ctx.players.current.id = "default";
    const other = path.join(gameDir, "saves/one/game.srm");
    await fs.outputFile(other, "a different player");
    assert.deepStrictEqual((await request({}, false)).versions, []);
    assert((await request({version})).error);
    assert.strictEqual(await fs.readFile(other, "utf8"), "a different player");
    ctx.players.current.id = "p1";
    await fs.symlink(root, path.join(path.dirname(slot), "two"));
    for (const bad of [{save: ".."}, {save: "one/.."}, {save: "two"}, {game: "x"}, {save: "__proto__"},
        {parents: [".."]}, {parents: "Favorites"}, {system: "steam"}, {game: "Favorites", parents: []}]) {
        assert.strictEqual((await request({...bad, version})).error, "missing");
    }
    playing = true;
    assert.strictEqual((await request({version})).error, "running");
    playing = false;
    shadow = true;
    assert.strictEqual((await request({version})).error, "running");
    shadow = false;
    ctx.pendingGameLaunches = 1;
    assert.strictEqual((await request({version})).error, "busy");
    ctx.pendingGameLaunches = 0;
    assert.strictEqual(await fs.readFile(file, "utf8"), "b");
    assert((await request({version: "../bad"})).error);
    assert.strictEqual(ctx.requestLocked, false);
    assert.strictEqual((await request({version})).error, false);
    assert.strictEqual(await fs.readFile(file, "utf8"), "a");

    // An independent device can manage its own saves even if this game is hidden on the TV.
    const view = {player: {id: "p2"}, systems: ctx.systemsDict};
    ctx.players.current.id = "default";
    ctx.systemsDict = {};
    const routes = {};
    Object.assign(ctx, {
        app: {}, DEFAULT_SAVE_DIR: "default", SCREENSHOTS_DIR: "screenshots", NAND_TMP_DIR: "nand_tmp", sambaOn: false,
        isInvalidName: () => false, selectSaveLink: require("../src/lib/game-files").selectSaveLink,
        async getData(startup, noPlaying, nonessential, requested) {
            assert.strictEqual(requested, view);
            const slots = await ctx.generateSaves(item.system, item.game, item.parents, requested);
            game.saves = slots.savesDict;
            game.currentSave = slots.currentSave;
        }
    });
    ctx.console.log = () => {};
    for (const name of ["generateSaves", "generateScreenshotsDir", "getCurrentSave", "isInvalidGame",
        "newSave", "changeSave", "updateSave", "deleteSave"]) {
        vm.runInContext(source.match(new RegExp("^(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], ctx);
    }
    for (const method of ["post", "put", "patch", "delete"]) ctx.app[method] = (url, handler) => { routes[method] = handler; };
    vm.runInContext(source.slice(source.indexOf('app.post("/save",'), source.indexOf('app.post("/game",')), ctx);
    async function edit(method, save, oldSave) {
        const response = {};
        await routes[method]({body: {...item, save, oldSave}, view}, response);
        assert.strictEqual(response.error, false);
    }
    await ctx.getData(false, false, false, view);
    await edit("post", "one");
    await edit("patch", "one");
    const selected = path.join(gameDir, "guystation-players/p2/saves/current");
    assert.strictEqual(await fs.readlink(selected), "one");
    const progress = path.join(selected, "game.srm");
    await fs.writeFile(progress, "guest");
    await history.capture(await fs.realpath(selected));
    await fs.writeFile(progress, "changed");
    const guest = (await request({}, false, view)).versions[0].id;
    assert.strictEqual((await request({version: guest}, true, view)).error, false);
    assert.strictEqual(await fs.readFile(progress, "utf8"), "guest");
    await edit("put", "renamed", "one");
    assert.strictEqual(await fs.readlink(selected), "renamed");
    await edit("delete", "renamed");
    assert.strictEqual(await fs.readlink(selected), "default");
    assert.strictEqual(await fs.readFile(other, "utf8"), "a different player");
    assert.strictEqual(await fs.readFile(file, "utf8"), "a");
}

async function shadow(root) {
    const save = path.join(root, "saves/default");
    const file = path.join(save, "game.sav");
    await fs.outputFile(file, "before");
    const manager = createShadowSession({
        tvSystem: () => null, busy: () => false, resolve: async item => ({...item, save}),
        worker: () => {
            const child = Object.assign(new EventEmitter(), {connected: true});
            child.send = async ({type}) => {
                if (type === "launch") child.emit("message", {type: "ready"});
                if (type === "quit") {
                    await fs.writeFile(file, "flushed on quit");
                    child.emit("exit", 0);
                }
            };
            return child;
        }
    });
    const socket = new EventEmitter();
    manager.attach(socket);
    const item = {system: "gba", game: "Test", parents: [], token: "test-only-unique-private-token"};
    const result = await new Promise(resolve => socket.emit("shadow-start", item, resolve));
    assert(result.ok);
    assert.strictEqual((await history.list(save)).length, 1);
    await manager.shutdown();
    const versions = await history.list(save);
    assert.strictEqual(versions.length, 2);
    assert(versions[0].current);
}

async function wii(root) {
    // Exercise the real NAND setup with a simulated title directory. No
    // emulator or workstation NAND path is involved.
    const title = path.join(root, "Wii/title/00010000/test/data");
    const game = path.join(root, "systems/wii/games/Test");
    const saves = path.join(game, "saves");
    const slot = path.join(saves, "one");
    const other = path.join(saves, "two");
    const player = path.join(game, "guystation-players/p2/saves");
    for (const folder of [slot, other, path.join(player, "one")]) {
        await fs.ensureDir(path.join(folder, "screenshots"));
        await fs.ensureDir(path.join(folder, "nand_tmp"));
    }
    await fs.symlink("one", path.join(saves, "current"));
    await fs.symlink("one", path.join(player, "current"));
    const source = await fs.readFile(path.join(__dirname, "../src/index.js"), "utf8");
    let selected = "one", active = saves;
    const ctx = vm.createContext({
        systemsDict: {wii: {nandPathCommand: true}}, fsExtra: fs, path, saveHistory: history,
        SYSTEM_WII: "wii", SYSTEM_3DS: "3ds", WORKING_DIR: root, SYSTEMS_TMP_DIR: "systems_tmp",
        CURRENT_SAVE_DIR: "current", SEPARATOR: "/", sambaOn: false,
        getNandPath: async () => title, getGameDictEntry: () => ({currentSave: selected}),
        generateSavesDir: () => active, generateSaveDir: () => path.join(active, "current")
    });
    vm.runInContext(source.match(/^async function updateNandSymlinks\([^]*?^\}/m)[0], ctx);
    const prepare = async () => (await ctx.updateNandSymlinks("wii", "Test", null, [])).wiiSave;
    const first = await prepare();
    assert.strictEqual(first.slot, slot);
    assert.deepStrictEqual(await fs.readdir(title), []);
    await fs.writeFile(path.join(title, "banner.bin"), "first");
    await fs.outputFile(path.join(title, "folder/slot.dat"), "extra");
    await fs.unlink(path.join(saves, "current"));
    await fs.symlink("two", path.join(saves, "current"));
    selected = "two";
    await history.record(first.slot, first);
    assert.strictEqual(await fs.readFile(path.join(slot, "folder/slot.dat"), "utf8"), "extra");
    assert.strictEqual((await history.list(slot)).length, 1);
    assert(!await fs.pathExists(path.join(other, "banner.bin")));
    const second = await prepare();
    assert.notStrictEqual(first.folder, second.folder);
    // An interrupted exit leaves the new data locally. A restart must recover
    // it before rebuilding links, without exposing it to a different player.
    await fs.writeFile(path.join(title, "banner.bin"), "second");
    active = player;
    selected = "one";
    const foreign = await prepare();
    assert.notStrictEqual(foreign.folder, first.folder);
    assert.deepStrictEqual(await fs.readdir(title), []);
    active = saves;
    selected = "two";
    const recovered = await prepare();
    assert.strictEqual(await fs.readFile(path.join(other, "banner.bin"), "utf8"), "second");
    assert((await fs.lstat(path.join(title, "banner.bin"))).isSymbolicLink());
    // Dolphin can replace the link by renaming a whole file on top of it.
    await fs.writeFile(path.join(root, "replacement"), "replacement");
    await fs.rename(path.join(root, "replacement"), path.join(title, "banner.bin"));
    await history.record(recovered.slot, recovered);
    assert.strictEqual(await fs.readFile(path.join(other, "banner.bin"), "utf8"), "replacement");
    assert.strictEqual(await fs.readFile(path.join(slot, "banner.bin"), "utf8"), "first");
    assert.strictEqual((await history.list(other)).length, 2);
    assert.deepStrictEqual(await history.list(path.join(player, "one")), []);

    // Simulate the Samba first-boot formatter in a private scratch tree.
    const scratch = path.join(root, "scratch");
    const sharedTitle = path.join(root, "shared/title/test/data");
    const old = path.join(scratch, "save/unrelated");
    await fs.outputFile(old, "keep");
    await fs.outputFile(path.join(other, "screenshots/shot.png"), "screen");
    let relaunched = false, quit = false, excludedScreenshots = false;
    Object.assign(ctx, {
        os: {tmpdir: () => scratch}, sambaOn: true, SCREENSHOTS_DIR: "screenshots",
        SAMBA_SAVE_NAND_TRIES: 1, SAMBA_SAVE_NAND_TIME: 1, getNandPath: async () => sharedTitle,
        quitGame: async () => { quit = true; },
        sleep: async () => {
            const backup = (await fs.readdir(scratch)).find(name => name.startsWith("guystation-nand-"));
            excludedScreenshots = !await fs.pathExists(path.join(scratch, backup, "screenshots"));
            await fs.writeFile(path.join(other, "banner.bin"), "reformatted");
            await fs.writeFile(sharedTitle + ".metadata", "ready");
        }
    });
    const initial = await ctx.updateNandSymlinks("wii", "Test", null, [], async () => { relaunched = true; });
    await initial.promise;
    assert(quit && relaunched && excludedScreenshots);
    assert.strictEqual(await fs.readFile(path.join(other, "banner.bin"), "utf8"), "replacement");
    assert.strictEqual(await fs.readFile(old, "utf8"), "keep");
    assert.deepStrictEqual(await fs.readdir(scratch), ["save"]);
}

async function run() {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "gs-save-history-"));
    try {
        await files(path.join(root, "game"));
        await api(path.join(root, "systems"));
        await shadow(path.join(root, "shadow"));
        await wii(path.join(root, "wii"));
    } finally { await fs.remove(root); }
    console.log("Save history, restore, API, Wii NAND and Shadow checks passed");
}
run().catch(error => { console.error(error); process.exitCode = 1; });
