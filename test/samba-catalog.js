const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const os = require("os");
const fsExtra = require("fs-extra");
const { selectSaveLink } = require("../src/lib/game-files");

const source = fs.readFileSync(path.join(__dirname, "../src/index.js"), "utf8");
const games = { Example: { rom: "replacement.sfc" } };
const server = vm.createContext({
    sambaOn: true, sambaSystemMetadata: null, sambaCatalogHash: null, sambaUrl: "storage", HTTP: "http://", PORT: 8080,
    desktopHome: "/srv/player home", desktopAccount: { username: "player" },
    generateMetaDataLocation: system => path.join(__dirname, "../systems", system, "metadata.json"),
    fsExtra: { readFile: fs.promises.readFile },
    axios: { get: async () => ({ data: { systemsDictHash: "server-revision", systems: {
        snes: { config: { files: ["/srv/storage/.config/snes9x/snes9x.conf"] }, games },
        ps2: { command: "/srv/storage/pcsx2/bin/PCSX2", games: {} }
    } } }) },
    currentSystem: null, systemsDict: {}, hash: JSON.stringify
});
for( const name of ["getData", "readSystemMetadata", "deleteKeyRecursive", "getGameDictEntry", "generateSaves", "getCurrentSave"] ) {
    const fn = source.match(new RegExp("^(?:async )?function " + name + "\\([^]*?^\\}", "m"));
    vm.runInContext(fn[0], server);
}

async function run() {
    await server.getData();
    assert.strictEqual(server.systemsDict.snes.config.files[0], "/srv/player home/.config/snes9x/snes9x.conf");
    assert.strictEqual(server.systemsDict.ps2.command, "/srv/player home/pcsx2/bin/PCSX2");
    assert.strictEqual(server.systemsDict.snes.games.Example.rom, "replacement.sfc");
    assert.deepStrictEqual(Object.keys(server.systemsDict), ["snes", "ps2"]);
    assert.strictEqual(server.sambaCatalogHash, "server-revision");

    // The storage station can rename or remove the current game between refreshes.
    server.fsExtra.readFile = () => { throw new Error("Unchanged metadata was read again"); };
    server.currentSystem = "snes";
    server.currentGame = "Removed";
    server.currentParentsString = "OldFolder";
    server.SEPARATOR = "/";
    await server.getData();
    assert.strictEqual(server.systemsDict.snes.games.Example.playing, undefined);
    // A client may still have the old folder open after storage replaced it with a ROM.
    server.currentParentsString = "Example";
    await server.getData();
    assert.strictEqual(server.getGameDictEntry("snes", "Removed", ["Example"]), null);
    assert.strictEqual(server.systemsDict.snes.games.Example.playing, undefined);
    server.currentSystem = "removed-system";
    await server.getData();
    assert(!server.systemsDict["removed-system"]);

    server.CURRENT_SAVE_DIR = "current";
    server.path = path;
    server.generateSaveDir = () => "/game/saves/current";
    server.fsExtra.readlink = () => "Player save";
    server.fsExtra.exists = file => file === "/game/saves/current";
    assert.strictEqual(await server.getCurrentSave("snes", "Example", []), "Player save");

    // On CIFS, a server-side symlink may look like a directory. Scanning an
    // existing share must never repair its save links or create directories.
    Object.assign(server, {
        SCREENSHOTS_DIR: "screenshots", NAND_TMP_DIR: "nand-tmp", CURRENT_SAVE_DIR: "current",
        generateSavesDir: () => "/saves", generateScreenshotsDir: () => "/screenshots", getCurrentSave: () => false
    });
    server.fsExtra.readdir = name => {
        if( name === "/screenshots" ) throw new Error("The save has no screenshots yet");
        return ["current", "Player save"].map(name => ({ name, isDirectory: () => true }));
    };
    const saves = await server.generateSaves("snes", "Example", []);
    assert.deepStrictEqual(Object.keys(saves.savesDict), ["Player save"]);
    assert.strictEqual(saves.currentSave, "Player save");
    server.fsExtra.readdir = () => { throw new Error("There is no saves directory"); };
    assert.deepStrictEqual(Object.keys((await server.generateSaves("snes", "Example", [])).savesDict), []);
}

async function checkSaveLinks() {
    const root = await fsExtra.mkdtemp(path.join(os.tmpdir(), "guystation-save-links-"));
    try {
        const original = path.join(root, "Old game");
        const moved = path.join(root, "Moved game");
        const slots = ["default", "Player two"];
        for( const slot of slots ) await fsExtra.ensureDir(path.join(original, slot));
        await fsExtra.symlink(path.join(original, slots[1]), path.join(original, "current"));
        await fsExtra.rename(original, moved);
        const current = path.join(moved, "current");
        const repair = () => selectSaveLink(current, slots[0], slots);
        assert.deepStrictEqual(await Promise.all([repair(), repair()]), [slots[1], slots[1]]);
        assert.strictEqual(await fsExtra.readlink(current), slots[1]);

        // The refresh collected its list before the player created and selected a new slot.
        await fsExtra.mkdir(path.join(moved, "New slot"));
        await Promise.all([selectSaveLink(current, "New slot"), repair()]);
        assert.strictEqual(await fsExtra.realpath(current), path.join(moved, "New slot"));
        await fsExtra.unlink(current);
        await fsExtra.mkdir(current);
        assert.strictEqual(await repair(), false);
        assert((await fsExtra.lstat(current)).isDirectory());
    } finally {
        await fsExtra.remove(root);
    }
}

Promise.all([run(), checkSaveLinks()]).catch(err => { console.error(err); process.exitCode = 1; });
