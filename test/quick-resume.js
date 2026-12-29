"use strict";

const assert = require("assert");
const path = require("path");
const os = require("os");
const vm = require("vm");
const fs = require("fs-extra");
const {gzipSync} = require("zlib");
const resume = require("../src/lib/quick-resume");
const source = fs.readFileSync(require.resolve("../src/index.js"), "utf8");

// These fixtures exercise the actual suspend gate, including focus ownership,
// without starting the station or sending input to the desktop.
async function run(root) {
    const config = path.join(root, ".config");
    process.env.XDG_CONFIG_HOME = config;
    process.env.XDG_DATA_HOME = path.join(root, ".local/share");
    const saves = path.join(root, "saves");
    const save = path.join(saves, "one");
    const slot = path.join(save, ".guystation-resume");
    const snesConfig = path.join(config, "snes9x/snes9x.conf");
    const snesText = "[Joypad 0]\nA = Keyboard z\n[Shortcuts]\nQuickSave009 = Unset\n";
    await fs.outputFile(snesConfig, snesText);
    await fs.outputFile(path.join(config, "visualboyadvance-m/vbam.ini"), "[General]\nStateDir=\n");
    await fs.ensureDir(save);
    await fs.ensureDir(path.join(saves, "two"));
    await fs.symlink("one", path.join(saves, "current"));
    const rom = path.join(root, "Game & Friends.sfc");
    await fs.writeFile(rom, "first ROM");
    const state = gzipSync(Buffer.concat([Buffer.from("#!s9xsnp:0012\n"), Buffer.alloc(150000)]));
    const session = await resume.prepare({system: "snes", save, home: root, rom});
    const staging = path.join(root, session.slot);
    assert.strictEqual(await fs.readFile(snesConfig, "utf8"), snesText);
    assert((await fs.readFile(path.join(session.env.XDG_CONFIG_HOME, "snes9x/snes9x.conf"), "utf8")).includes("A = Keyboard z"));
    const emulator = {pid: 47, exitCode: null, menuRequested: true, quickResume: session, kill: signal => signals.push(signal)};
    let sends = 0, quits = 0, focus = false;
    const signals = [];
    const games = {Folder: {isFolder: true, games: {Example: {currentSave: "one", rom}}}};
    const owner = {id: "owner", blocked: []}, guest = {id: "guest", blocked: []};
    const otherSaves = path.join(root, "other", "saves");
    const savesFor = view => (view ? view.player : server.players.current).id === owner.id ? saves : otherSaves;
    const server = vm.createContext({
        fsExtra: fs, path, currentSystem: "snes", currentGame: "Example", currentParentsString: "Folder",
        saveHistory: require("../src/lib/save-history"),
        currentEmulator: emulator, quickResume: resume, CURRENT_SAVE_DIR: "current", SEPARATOR: "/",
        players: {current: owner}, systemsDict: {snes: {command: "/bin/snes9x-gtk", games}},
        pendingGameLaunches: 0, syncMenuInput: async () => {}, activeGameWindow: async () => focus,
        menuPage: {bringToFront: async () => {}}, generateSavesDir: (system, game, parents, view) => savesFor(view),
        generateSaveDir: (system, game, name, parents, view) => path.join(savesFor(view), name),
        app: {post: (route, handler) => { server.request = handler; }},
        requestLocked: false, getData: async () => {},
        writeActionResponse: (req, res, error, result) => ({error, ...result}),
        async execFile(name, args) {
            if (name === "wmctrl") return {stdout: "0x123 0 47 Test Emulator\n"};
            if (args[0] !== "key") return;
            ++sends;
            assert.strictEqual(args[args.length - 1], "ctrl+shift+F9");
            await fs.writeFile(staging, state.slice(0, -4)); // Still being compressed.
            setTimeout(() => fs.writeFileSync(staging, state), 150);
        },
        async quitGame() {
            assert((await fs.readFile(slot)).slice(64).equals(state));
            ++quits;
            return false;
        }
    });
    for (const name of ["activeResumeSave", "suspendedGames", "suspendCurrentGame", "getGameDictEntry", "isInvalidGame"]) {
        vm.runInContext(source.match(new RegExp("^(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], server);
    }
    vm.runInContext(source.match(/^app\.post\("\/quick-resume"[^]*?^\}\);/m)[0], server);
    const device = {player: guest, systems: server.systemsDict};
    const request = (action, token, view, follow = false) =>
        server.request({body: {action, token}, view, query: follow ? {playerDevice: "a".repeat(32)} : {}}, {});
    try {
        assert.strictEqual((await request("list", null, device)).running, null);
        assert((await request("suspend", session.id, device)).error);
        assert.deepStrictEqual(signals, []);
        assert(await server.suspendCurrentGame("stale"));
        await assert.rejects(server.suspendCurrentGame(session.id), /focus/);
        assert.deepStrictEqual(signals, ["SIGCONT", "SIGSTOP"]);
        focus = true;
        await fs.writeFile(staging, "a manual save");
        await assert.rejects(server.suspendCurrentGame(session.id), /overwrite/);
        assert.strictEqual(await fs.readFile(staging, "utf8"), "a manual save");
        await fs.unlink(staging);
        assert.strictEqual(sends + quits, 0);
        // The TV can suspend a remote launch, but it must write to the actual owner's slot.
        server.players.playing = {player: owner, systems: server.systemsDict};
        server.players.current = guest;
        assert.strictEqual((await request("list", null, undefined, true)).running, null);
        assert((await request("suspend", session.id, undefined, true)).error);
        assert.strictEqual((await request("list", null, server.players.playing)).running.id, session.id);
        assert.strictEqual((await request("suspend", session.id)).error, false);
        server.players.playing = undefined;
        server.players.current = owner;
        assert.strictEqual(quits, 1);
        assert.strictEqual(server.pendingGameLaunches, 0);
        assert(!await fs.pathExists(staging));
        const items = await server.suspendedGames();
        assert.strictEqual(items.length, 1);
        assert.strictEqual(items[0].parents[0], "Folder");
        const {token} = items[0];
        assert.strictEqual((await request("list", null, device)).items.length, 0);
        await fs.copy(slot, path.join(otherSaves, "one/.guystation-resume"));
        await fs.symlink("one", path.join(otherSaves, "current"));
        const guestItem = (await request("list", null, device)).items[0];
        assert.notStrictEqual(guestItem.token, token);
        assert((await request("discard", token, device)).error);
        assert.strictEqual((await request("discard", guestItem.token, device)).error, false);
        assert.strictEqual(await resume.info(path.join(otherSaves, "one")), null);
        assert.strictEqual((await resume.info(save)).token, token);
        server.players.current.blocked = ["snes"];
        assert.strictEqual((await server.suspendedGames()).length, 0);
        server.players.current.blocked = [];
        const bytes = await resume.load(save, token, "snes", rom);
        const restored = await resume.prepare({system: "snes", save, home: root, rom, state: bytes});
        try {
            assert.strictEqual(restored.args[0], "-snapshot");
            assert((await fs.readFile(restored.args[1])).equals(state));
        } finally { await restored.close(); }
        assert((await resume.info(save)).token === token);
        await fs.writeFile(rom, "replacement ROM");
        await assert.rejects(resume.load(save, token, "snes", rom), /different ROM/);
        await assert.rejects(server.suspendCurrentGame(session.id), /changed/);
        assert.strictEqual(quits, 1);
        await fs.copyFile(slot, path.join(saves, "two/.guystation-resume"));
        await assert.rejects(resume.discard(path.join(saves, "two"), token), /changed/);
        await resume.discard(save, token);
        assert.strictEqual(await resume.info(save), null);
    } finally { await session.close(); }

    for (const system of ["gba", "n64"]) {
        const rom = path.join(root, "Example." + system);
        const cartridge = Buffer.alloc(512, 65);
        await fs.writeFile(rom, cartridge);
        const data = Buffer.alloc(160000, 1);
        if (system === "gba") cartridge.copy(data, 4, 0xa0, 0xb0);
        else data.write("M64+SAVE");
        const state = gzipSync(data);
        const session = await resume.prepare({system, rom, save, home: root});
        await fs.ensureDir(session.directory);
        const file = path.join(session.directory, session.slot || "Example.st9");
        try {
            await resume.suspend(session, async () => fs.writeFile(file, state), () => true);
            const {token} = await resume.info(save);
            const bytes = await resume.load(save, token, system, rom);
            const options = {system, rom, save, home: root, state: bytes};
            const restored = await resume.prepare(options);
            try {
                assert.deepStrictEqual(restored.keys, system === "gba" ? ["shift+F10"] : ["9", "F5"]);
                if (system === "gba") {
                    assert(restored.args.includes("General/AutoLoadLastState=1"));
                    const staged = path.join(root, "Example-09.sgm");
                    assert((await fs.readFile(staged)).equals(state));
                    await fs.writeFile(staged, "manual replacement");
                    await assert.rejects(resume.prepare(options), {code: "EEXIST"});
                } else assert.strictEqual(restored.args[0], "--savestate");
            } finally { await restored.close(); }
            if (system === "gba") assert.strictEqual(await fs.readFile(path.join(root, "Example-09.sgm"), "utf8"), "manual replacement");
            await fs.truncate(slot, 75);
            await assert.rejects(resume.load(save, (await resume.info(save)).token, system, rom), /damaged/);
        } finally { await session.close(); }
    }
    assert(!resume.supports("steam", null, "A"));
    assert(!resume.supports("gba", "visualboyadvance-m", "A.gb"));
    assert(!resume.supports("snes", "another-emulator", "A.sfc"));
}

(async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "guystation-quick-resume-test-"));
    try { await run(root); }
    finally { await fs.remove(root); }
    console.log("Quick Resume checks passed");
})().catch(err => { console.error(err); process.exitCode = 1; });
