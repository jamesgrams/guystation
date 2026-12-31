const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const os = require("os");
const fsExtra = require("fs-extra");
const { findLaunchRom, readMetadataFile, selectSaveLink, updateMetadataFile } = require("../src/lib/game-files");
const { rollbackDisc, interrupted: interruptedDisc } = require("../src/lib/disc-import");

const source = fs.readFileSync(path.join(__dirname, "../src/index.js"), "utf8");
const games = { Example: { rom: "replacement.sfc", playing: true } };
const localSystems = {
    snes: { config: { files: ["/home/james/.config/snes9x/snes9x.conf"] } },
    ps2: { command: "/home/james/emulator previews/PCSX2" }
};
const server = vm.createContext({
    players: new (require("../src/lib/players"))(),
    sambaOn: true, sambaSystemMetadata: null, sambaCatalogHash: null, sambaUrl: "storage", HTTP: "http://", PORT: 8080,
    desktopHome: "/srv/player home", desktopAccount: { username: "player" },
    generateMetaDataLocation: system => system,
    fsExtra: { readFile: async system => JSON.stringify(localSystems[system]) },
    axios: { get: async () => ({ data: { systemsDictHash: "server-revision", systems: {
        snes: { config: { files: ["/srv/storage/.config/snes9x/snes9x.conf"] }, games },
        ps2: { command: "/srv/storage/pcsx2/bin/PCSX2", games: {} }
    } } }) },
    currentSystem: null, systemsDict: {}, hash: JSON.stringify,
    steamLibrary: {scan: async () => null}, steamCatalogRevision: undefined
});
for( const name of ["getData", "readSystemMetadata", "deleteKeyRecursive", "getGameDictEntry", "generateSaves", "getCurrentSave"] ) {
    const fn = source.match(new RegExp("^(?:async )?function " + name + "\\([^]*?^\\}", "m"));
    vm.runInContext(fn[0], server);
}

async function run() {
    await server.getData();
    assert.strictEqual(server.systemsDict.snes.config.files[0], "/srv/player home/.config/snes9x/snes9x.conf");
    assert.strictEqual(server.systemsDict.ps2.command, "/srv/player home/emulator previews/PCSX2");
    assert.strictEqual(server.systemsDict.snes.games.Example.rom, "replacement.sfc");
    assert(!server.systemsDict.snes.games.Example.playing); // the storage station's active game
    assert.deepStrictEqual(Object.keys(server.systemsDict), ["snes", "ps2"]);
    assert.strictEqual(server.sambaCatalogHash, "server-revision");

    const remoteCatalog = server.axios.get;
    // Progress changes redraw a shared transfer without a library change
    // notification. A cast must not freeze the wheel when storage finishes.
    let transfer = {discImport: true, status: "downloading", percent: 5};
    server.axios.get = async () => {
        const result = await remoteCatalog();
        result.data.systems.ps2.games = {Folder: {isFolder: true, games: {Title: {...transfer}}}};
        return result;
    };
    await server.getData();
    const initial = server.systemsDictHash;
    const menu = server.systemsDictHashNoPlaytimeInfo;
    server.clientSocketIds = ["viewer"];
    transfer.percent = 63;
    await server.getData(false, false, true);
    assert.strictEqual(server.systemsDict.ps2.games.Folder.games.Title.percent, 63);
    assert.notStrictEqual(server.systemsDictHash, initial);
    assert.strictEqual(server.systemsDictHashNoPlaytimeInfo, menu);
    transfer = {rom: "movie.mp4"};
    await server.getData(false, false, true);
    assert.strictEqual(server.systemsDict.ps2.games.Folder.games.Title.status, undefined);
    assert.notStrictEqual(server.systemsDictHashNoPlaytimeInfo, menu);
    server.clientSocketIds = [];

    // The storage machine's Steam games must never appear on a different player.
    server.axios.get = async () => {
        const result = await remoteCatalog();
        result.data.systems.steam = {readOnly: true, games: {"100": {game: "100", title: "Storage only"}}};
        return result;
    };
    server.steamLibrary.scan = async () => [{appId: "101", name: "Installed here", launcher: "snap", coverPath: "/private/cache/art.jpg"}];
    Object.assign(server, {readMetadataFile: async () => ({"101": {lastLaunched: 789}}), steamHistoryPath: "history",
        getTotalPlaytime: () => ({}), isBeingPlayed: () => false});
    await server.getData();
    assert.strictEqual(server.systemsDict.steam.readOnly, true);
    assert.deepStrictEqual(Object.keys(server.systemsDict.steam.games), ["101"]);
    const installed = server.systemsDict.steam.games["101"];
    assert.strictEqual(installed.title, "Installed here");
    assert.strictEqual(installed.lastLaunched, 789);
    assert.strictEqual(installed.cover.url, "/steam/art/101");
    assert(!JSON.stringify(installed).includes("/private/"));
    // Steam installs and removals still reach viewers while the larger share scan is paused.
    const withStorageSteam = server.axios.get;
    let storageRequests = 0;
    server.axios.get = async () => { storageRequests++; throw new Error("Storage unavailable"); };
    server.clientSocketIds = ["viewer"];
    server.steamLibrary.scan = async () => [{appId: "102", name: "New installation"}];
    const previousHash = server.systemsDictHash;
    await server.getData(false, false, true);
    assert.deepStrictEqual(Object.keys(server.systemsDict.steam.games), ["102"]);
    assert.notStrictEqual(server.systemsDictHash, previousHash);
    server.steamLibrary.scan = async () => null;
    await server.getData(false, false, true);
    assert(!server.systemsDict.steam);
    assert.strictEqual(storageRequests, 0);
    assert(server.systemsDict.snes.games.Example);

    server.SYSTEMS_DIR_FULL = "/unavailable/share";
    server.fsExtra.readdir = async () => { throw new Error("Mount unavailable"); };
    server.clientSocketIds = [];
    server.steamLibrary.scan = async () => [{appId: "103", name: "Local offline game"}];
    await server.getData();
    assert.strictEqual(storageRequests, 1);
    assert.deepStrictEqual(Object.keys(server.systemsDict.steam.games), ["103"]);
    assert(server.systemsDict.snes.games.Example);

    server.steamLibrary.scan = async () => null;
    server.axios.get = withStorageSteam;
    await server.getData();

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
        if( name === "/saves/Player save/screenshots" ) throw new Error("The save has no screenshots yet");
        return ["current", "Player save"].map(name => ({ name, isDirectory: () => true }));
    };
    const saves = await server.generateSaves("snes", "Example", []);
    assert.deepStrictEqual(Object.keys(saves.savesDict), ["Player save"]);
    assert.strictEqual(saves.currentSave, "Player save");
    server.fsExtra.readdir = () => { throw new Error("There is no saves directory"); };
    assert.deepStrictEqual(Object.keys((await server.generateSaves("snes", "Example", [])).savesDict), []);
}

function checkMenuAfterStorageEdit() {
    const code = fs.readFileSync(path.join(__dirname, "../assets/index.js"), "utf8");
    const calls = [];
    class XMLHttpRequest {
        open(method, url) { calls.push(this); this.method = method; this.url = url; }
        setRequestHeader() {}
        send(body) { this.body = body && JSON.parse(body); }
        finish(status, data) {
            this.status = status;
            this.responseText = JSON.stringify(data);
            this.readyState = 4;
            this.onreadystatechange();
        }
    }
    const noop = () => {};
    const player = {steam: {games: {"101": {game: "101", title: "Installed here", lastLaunched: 1}}}};
    const storage = {steam: {games: {"100": {game: "100", title: "Storage only", lastLaunched: 2}}}};
    const menu = vm.createContext({XMLHttpRequest, socket: null, sambaUrl: "storage", window: {location: new URL("http://player")},
        systemsDict: player, systemsDictHash: "player-initial", fullscreenPip: true, redraw: noop, alertSuccess: noop,
        endRequest: noop, closeModal: noop, updateTVGame: noop, RECENT_LIMIT: 20});
    for( const name of ["makeRequest", "changeSave", "standardSuccess", "getRecentGames"] ) {
        vm.runInContext(code.match(new RegExp("^function " + name + "\\([^]*?^\\}", "m"))[0], menu);
    }
    function checkEdit() {
        const request = calls.shift();
        assert.strictEqual(request.url, "http://player:8080/game/check-edit");
        assert.strictEqual(request.method, "POST");
        assert.strictEqual(request.body.system, "snes");
        assert.strictEqual(request.body.game, "Example");
        assert(!("file" in request.body));
        return request;
    }
    let rejected;
    menu.makeRequest("PUT", "/game", {system: "snes", game: "Example", oldGame: "Playing", file: "upload"},
        () => assert.fail("Blocked edit reached storage"), error => { rejected = JSON.parse(error); }, true, true);
    const blocked = checkEdit();
    assert.strictEqual(blocked.body.oldGame, "Playing");
    blocked.finish(422, {status: "failure", message: "Quit the shadow game first"});
    assert.strictEqual(rejected.status, "failure");
    assert.deepStrictEqual(calls, []);
    function editSave() {
        menu.changeSave("snes", "Example", "New save", []);
        checkEdit().finish(200, {status: "success"});
        const edit = calls.shift();
        assert.strictEqual(edit.url, "http://storage:8080/save");
        assert.strictEqual(edit.body.omitSystems, true);
        // Older storage hosts can still include their whole library.
        edit.finish(200, {status: "success", systems: storage, systemsDictHash: "storage", fullscreenPip: false});
        const refresh = calls.shift();
        assert.strictEqual(refresh.method, "GET");
        assert.strictEqual(new URL(refresh.url).host, "player:8080");
        assert.strictEqual(new URL(refresh.url).pathname, "/data");
        return refresh;
    }
    editSave().finish(200, {status: "success", systems: {...player, snes: {games: {Example: {game: "Example"}}}},
        systemsDictHash: "player-edited", systemsDictHashNoPlaytimeInfo: "player-shape", fullscreenPip: true});
    assert.deepStrictEqual(Object.keys(menu.systemsDict.steam.games), ["101"]);
    assert(menu.systemsDict.snes.games.Example);
    assert.deepStrictEqual(Array.from(menu.getRecentGames(menu.systemsDict), entry => entry.game.game), ["101"]);
    assert.strictEqual(menu.systemsDictHash, "player-edited");
    assert.strictEqual(menu.systemsDictHashNoPlaytimeInfo, "player-shape");
    const before = menu.systemsDict;
    editSave().finish(503, {status: "failure"});
    assert.strictEqual(menu.systemsDict, before);
    assert.strictEqual(menu.systemsDictHash, "player-edited");
    assert.strictEqual(menu.fullscreenPip, true);
    assert.deepStrictEqual(calls, []);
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

async function checkLocalCatalog() {
    const root = await fsExtra.mkdtemp(path.join(os.tmpdir(), "guystation-catalog-"));
    const directory = (system, game, parents) => path.join(root, ...parents, game);
    const deleted = [], warnings = [];
    const catalog = vm.createContext({
        systemsDict: {},
        players: new (require("../src/lib/players"))(),
        fsExtra, readMetadataFile, findLaunchRom, rollbackDisc, interruptedDisc,
        generateGameDir: directory, sambaOn: false, MEDIA: "media", SYSTEM_PC: "pc", METADATA_FILENAME: "metadata.json",
        SEPARATOR: path.sep, desktopHome: root, eligibleMediaVideo: async () => false,
        generateGameMetaDataLocation: (...args) => path.join(directory(...args), "metadata.json"),
        console: {warn: (...args) => warnings.push(args)}, fetchGameData() {},
        generateSaves: async () => ({savesDict: {}}), deleteGame: async (system, game) => deleted.push(game)
    });
    for( const name of ["generateGames", "getTotalPlaytime", "openGame", "generateRomLocation", "launchRomLocation"] ) {
        vm.runInContext(source.match(new RegExp("^ *(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], catalog);
    }
    try {
        const meta = (...names) => path.join(root, ...names, "metadata.json");
        await fsExtra.outputFile(meta("Broken"), "{");
        await fsExtra.outputFile(meta("Wrong format"), "null");
        await fsExtra.outputFile(path.join(root, "Folder", "notes.txt"), "notes");
        await fsExtra.outputJson(meta("Folder", "Good"), {rom: "good.mp3", sessions: [null, ["100", "120"]], lastLaunched: 0});
        for( const playlist of ["Mixed", "Unavailable", "Empty"] ) await fsExtra.outputJson(meta(playlist), {isPlaylist: true});
        await fsExtra.symlink("../Folder/Good", path.join(root, "Mixed", "1"));
        await fsExtra.symlink("../Broken", path.join(root, "Mixed", "2"));
        await fsExtra.symlink("../Missing", path.join(root, "Unavailable", "1"));
        const scan = () => catalog.generateGames("media", ["Broken", "Wrong format", "Folder", "Mixed", "Unavailable", "Empty"], [], false, true);
        const games = await scan();
        assert.deepStrictEqual(Object.keys(games), ["Folder", "Mixed"]);
        assert.deepStrictEqual(Object.keys(games.Folder.games), ["Good"]);
        assert.strictEqual(games.Folder.playtimeInfo.totalPlaytime, 20);
        assert.strictEqual(games.Folder.games.Good.lastLaunched, 0);
        assert.deepStrictEqual(Object.keys(games.Mixed.games), ["1"]);
        assert.deepStrictEqual(deleted, ["Empty"]);
        assert.ok(warnings.some(args => args.includes(path.join(root, "Broken"))));
        assert.strictEqual(await fsExtra.readFile(meta("Broken"), "utf8"), "{");
        // The saved index can point past the last surviving track.
        const launchPlaylist = catalog.openGame;
        Object.assign(catalog, {
            isInvalidGame: () => false, getGameDictEntry: () => games.Mixed, isBeingPlayed: () => false,
            isBrowserOrClone: () => false, menuPage: {isClosed: () => false}, SYSTEM_PS1: "ps1",
            STATUS_DOWNLOADING: "downloading", STATUS_ROM_FAILED: "failed", launchGame: (system, track) => track
        });
        games.Mixed.track = 1;
        assert.strictEqual(await launchPlaylist("media", "Mixed"), "1");
        await fsExtra.outputJson(meta("Missing"), {rom: "back.mp3"});
        assert.strictEqual((await scan()).Unavailable.games["1"].rom, "back.mp3");

        const previews = [], probed = [];
        const separator = "__playlist__";
        const folder = "Local files", title = "Film (1987)", playlist = "My playlist";
        const feature = path.join(root, folder, title, "recording");
        const external = path.join(root, "External movie.mp4");
        await fsExtra.outputFile(feature, "");
        await fsExtra.outputFile(external, "");
        Object.assign(catalog, {
            PLAYLIST_SEPERATOR: separator, isBrowserOrClone: system => system === "browser",
            process: {env: {GUYSTATION_TMDB_READ_TOKEN: "test"}},
            eligibleMediaVideo: async filename => {
                probed.push(filename);
                const actual = await fsExtra.realpath(filename).catch(() => null);
                return actual === feature || actual === external;
            },
            updateGameMetaData: (system, game, parents, changes) => updateMetadataFile(meta(...parents, game), changes),
            mediaPreview: async (url, title, fetch, system) => {
                previews.push([url, title, fetch, system]);
                return {tmdb: true, name: title};
            }
        });
        // A power loss after swapping the files must restore the old copy
        // before checking whether the title can be launched again.
        const token = "a".repeat(32);
        const pending = {status: "downloading", percent: 99, discImport: token};
        const interrupted = path.join(root, "Interrupted");
        const stage = path.join(interrupted, ".guystation-disc-" + token);
        const name = "Track 2.flac";
        await fsExtra.outputFile(path.join(stage, "previous"), "original");
        await fsExtra.writeFile(path.join(interrupted, name), "new");
        await fsExtra.writeJson(path.join(stage, "publishing.json"), {name, ino: (await fsExtra.stat(path.join(interrupted, name))).ino});
        await fsExtra.writeJson(meta("Interrupted"), {...pending, rom: name, favorite: true});
        await fsExtra.outputJson(meta("No copy"), pending);
        const recovered = await catalog.generateGames("media", ["Interrupted", "No copy"], [], true, true);
        assert.strictEqual(await fsExtra.readFile(path.join(interrupted, name), "utf8"), "original");
        assert(!await fsExtra.pathExists(stage));
        assert.deepStrictEqual(await fsExtra.readJson(meta("Interrupted")), {rom: name, favorite: true, discError: interruptedDisc});
        assert(!recovered.Interrupted.discImport && !recovered.Interrupted.status);
        assert.strictEqual(recovered["No copy"].status, "failed");
        assert(recovered["No copy"].discImport);
        const mediaMetadata = {rom: "recording", seconds: 10, sessions: [[100, 120]]};
        const previousSource = "https://www.youtube.com/results?search_query=Another+Film";
        await fsExtra.outputJson(meta(folder, title), {...mediaMetadata, mediaSourceUrl: previousSource});
        await fsExtra.outputJson(meta("Other item"), {rom: "track.mp3"});
        await fsExtra.outputJson(meta("Clips", title), {rom: "short.mp4"});
        await fsExtra.outputJson(meta("External"), {rom: external});
        await fsExtra.outputJson(meta("In progress"), {rom: "incomplete.mp4", status: "downloading"});
        await fsExtra.outputJson(meta(playlist), {isPlaylist: true});
        const alias = ["1", folder, title].join(separator);
        await fsExtra.symlink(path.join(root, folder, title), path.join(root, playlist, alias));
        const media = await catalog.generateGames("media", [folder, playlist, "Other item", "Clips", "External", "In progress"], [], false, true);
        assert.deepStrictEqual(previews.splice(0), [
            [null, title, true, "media"], [null, title, true, "media"], [null, "External", true, "media"]
        ]);
        assert.deepStrictEqual(probed.splice(0), [
            feature, path.join(root, playlist, alias, "recording"), path.join(root, "Other item", "track.mp3"),
            path.join(root, "Clips", title, "short.mp4"), external
        ]);
        assert.strictEqual(media[folder].games[title].rom, "recording");
        assert.strictEqual(media[playlist].games[alias].name, title);
        assert.strictEqual(media.Clips.games[title].tmdb, undefined);
        assert.strictEqual(media["Other item"].tmdb, undefined);
        assert.deepStrictEqual(await fsExtra.readJson(meta(folder, title)), mediaMetadata);

        const siteUrl = "https://www.netflix.com/title/80057281";
        await fsExtra.outputJson(meta("Browser bookmark"), {siteUrl});
        await catalog.generateGames("browser", ["Browser bookmark", "Other item"], [], false, true);
        assert.deepStrictEqual(previews.splice(0), [[siteUrl, "Browser bookmark", true, "browser"]]);
        assert.deepStrictEqual(probed, []);
        assert.deepStrictEqual(await fsExtra.readJson(meta("Browser bookmark")), {siteUrl});

        const titlePreview = catalog.mediaPreview;
        const site = "https://watch.pbs.org/live";
        const siteIcon = {url: "/systems/media/previews/site.png", width: 32, height: 32};
        const cover = {url: "/systems/browser/games/Own%20cover/cover.jpg", width: 500, height: 750};
        const iconCalls = [];
        catalog.mediaPreview = async (url, title, fetchTitle, system, fetchIcon) => {
            iconCalls.push({url, fetchTitle, fetchIcon});
            return {favicon: true, cover: siteIcon};
        };
        delete catalog.process.env.GUYSTATION_TMDB_READ_TOKEN;
        await fsExtra.outputJson(meta("Station"), {siteUrl: site});
        await fsExtra.outputJson(meta("Own cover"), {siteUrl: site, cover});
        const bookmarks = await catalog.generateGames("browser", ["Station", "Own cover"], [], false, true);
        assert.deepStrictEqual(iconCalls[0], {url: site, fetchTitle: false, fetchIcon: true});
        assert.strictEqual(bookmarks.Station.favicon, true);
        assert.deepStrictEqual(bookmarks.Station.cover, siteIcon);
        assert.deepStrictEqual(bookmarks["Own cover"].cover, cover);
        assert(!bookmarks["Own cover"].favicon);
        assert.deepStrictEqual(await fsExtra.readJson(meta("Station")), {siteUrl: site});
        catalog.mediaPreview = titlePreview;
        catalog.process.env.GUYSTATION_TMDB_READ_TOKEN = "test";

        const sharedRom = "/home/other/External movie.mp4";
        await fsExtra.outputJson(meta("Read only"), {rom: sharedRom, mediaSourceUrl: previousSource});
        catalog.sambaOn = true;
        let shared = await catalog.generateGames("media", ["Read only"], [], false, true);
        assert.strictEqual(shared["Read only"].rom, sharedRom);
        assert.deepStrictEqual(probed.splice(0), [external]);
        assert.deepStrictEqual(previews.splice(0), [[null, "Read only", false, "media"]]);
        assert.strictEqual((await fsExtra.readJson(meta("Read only"))).mediaSourceUrl, previousSource);

        catalog.sambaOn = false;
        catalog.updateGameMetaData = async () => { throw new Error("Permission denied"); };
        shared = await catalog.generateGames("media", ["Read only"], [], false, true);
        assert.strictEqual(shared["Read only"].rom, sharedRom);
        assert.ok(warnings.some(args => args.includes(path.join(root, "Read only"))));
    } finally {
        await fsExtra.remove(root);
    }
}

checkMenuAfterStorageEdit();
Promise.all([run(), checkSaveLinks(), checkLocalCatalog()]).catch(err => { console.error(err); process.exitCode = 1; });
