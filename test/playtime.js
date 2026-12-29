const assert = require("assert");
const os = require("os");
const path = require("path");
const vm = require("vm");
const fs = require("fs-extra");
const { readMetadataFile, updateMetadataFile } = require("../src/lib/game-files");

const source = fs.readFileSync(path.join(__dirname, "../src/index.js"), "utf8");

async function run() {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "guystation-playtime-"));
    const location = (system, game, parents) => path.join(root, system, ...parents, game, "metadata.json");
    const first = location("nes", "First", ["Folder"]);
    const second = location("psp", "Second", []);
    let now = 100, tick;
    const server = vm.createContext({
        players: new (require("../src/lib/players"))(),
        shadowLaunch: {conflict: () => false},
        currentSystem: "nes", currentGame: "First", currentParentsString: "Folder", currentEmulator: {},
        currentGameStart: now, currentPlaytimeInterval: null, recordCurrentPlaytime: null,
        SEPARATOR: "/", UPDATE_PLAYTIME_INTERVAL: 60000, Date: { now: () => now },
        setInterval(callback) { tick = callback; return 1; }, clearInterval() {},
        generateGameMetaDataLocation: location, updateMetadataFile, console
    });
    for( const name of ["startUpdatePlaytime", "stopUpdatePlaytime", "recordPlaytime", "updateGameMetaData", "getTotalPlaytime",
        "recordItemLaunch", "getGameDictEntry", "isInvalidGame", "isBeingPlayed", "manualQuitConflict"] ) {
        vm.runInContext(source.match(new RegExp("^ *(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], server);
    }

    try {
        await fs.outputJson(first, {rom: "first.nes", sessions: [null, [2, 8]]});
        await fs.chmod(first, 0o640);
        await fs.outputJson(second, {rom: "second.iso"});
        const alias = path.join(root, "playlist item");
        await fs.symlink(path.dirname(first), alias, "dir");

        // Queue a tick and a media update through a playlist alias. Leave the
        // first game and start the second before those writes reach the disk.
        const start = server.startUpdatePlaytime();
        now = 120;
        const timer = tick();
        const track = updateMetadataFile(path.join(alias, "metadata.json"), {track: 3});
        now = 150;
        const home = server.stopUpdatePlaytime();
        Object.assign(server, {currentSystem: "psp", currentGame: "Second", currentParentsString: "", currentGameStart: 200});
        now = 200;
        const launch = server.startUpdatePlaytime();
        now = 210;
        const quit = server.stopUpdatePlaytime();
        await Promise.all([start, timer, track, home, launch, quit]);
        assert.deepStrictEqual(await fs.readJson(first), {rom: "first.nes", sessions: [null, [2, 8], [100, 150]], track: 3, lastLaunched: 8});
        assert.deepStrictEqual(await fs.readJson(second), {rom: "second.iso", sessions: [[200, 210]], lastLaunched: 0});
        assert.strictEqual((await fs.stat(first)).mode & 0o777, 0o640);

        const routes = {};
        let launchError = false, response, actionResult, launchCalls = 0;
        Object.assign(server, {
            app: {post: (name, fn) => { routes[name] = fn; }}, sambaOn: false, requestLocked: false,
            launchGame: async () => { launchCalls++; return launchError; }, getData: async () => {},
            writeActionResponse: (req, res, error, result) => { response = error; actionResult = result; },
            MEDIA: "media", BROWSER: "browser", STATUS_DOWNLOADING: "downloading", STATUS_ROM_FAILED: "failed",
            ERROR_MESSAGES: { noGame: "missing item", gameBeingPlayed: "Please quit the current game first" }, currentSystem: "nes",
            systemsDict: {media: {games: {Album: {isPlaylist: true, games: {alias: {rom: "track.mp3"}}}}}}
        });
        for( const route of ["/launch", "/launch/check", "/recent"] ) {
            const start = source.indexOf('app.post("' + route + '"');
            vm.runInContext(source.slice(start, source.indexOf("\n});", start) + 4), server);
        }
        const post = (route, system, game, parents, extra) => routes[route]({body: {system, game, parents, ...extra}}, {});
        server.currentEmulator = {pid: 1, exitCode: 1};
        await post("/launch", "nes", "First", ["Folder"]);
        assert.strictEqual(actionResult.itemLaunched, false);
        assert.strictEqual((await fs.readJson(first)).lastLaunched, 8);
        server.currentEmulator.exitCode = null;
        launchError = "missing ROM";
        await post("/launch", "nes", "First", ["Folder"]);
        assert.strictEqual((await fs.readJson(first)).lastLaunched, 8);
        launchError = false;
        await post("/launch", "nes", "First", ["Folder"]);
        assert.strictEqual(actionResult.itemLaunched, true);
        assert.strictEqual((await fs.readJson(first)).lastLaunched, now);

        // Another client can start a game between checking the station and submitting the launch.
        const guarded = {requireManualQuit: true};
        const beforeGuard = launchCalls;
        server.currentEmulator = null;
        await post("/launch/check", "nes", "First", ["Folder"], guarded);
        assert(!response);
        Object.assign(server, {currentEmulator: {pid: 1, exitCode: null}, currentGame: "First", currentParentsString: "Elsewhere"});
        await post("/launch", "nes", "First", ["Folder"], guarded);
        assert.strictEqual(response, server.ERROR_MESSAGES.gameBeingPlayed);
        assert.strictEqual(launchCalls, beforeGuard);
        assert.strictEqual(server.requestLocked, false);
        for( const [system, title, parents, conflict] of [
            ["nes", "First", ["Elsewhere"], false],
            ["nes", "Other title", ["Elsewhere"], true],
            ["psp", "First", ["Elsewhere"], true],
            ["nes", null, [], true]
        ] ) {
            await post("/launch/check", system, title, parents, guarded);
            assert.strictEqual(Boolean(response), conflict);
        }
        await post("/launch", "nes", "First", ["Folder"]);
        assert.strictEqual(launchCalls, beforeGuard + 1);
        server.currentEmulator = null;
        await post("/launch", "nes", "First", ["Folder"], guarded);
        assert.strictEqual(launchCalls, beforeGuard + 2);

        // The album is a resume target; the mounted player can also advance from its actual track.
        const albumGames = server.systemsDict.media.games.Album.games;
        albumGames.next = {rom: "next.mp3"};
        Object.assign(server, {currentEmulator: true, currentSystem: "media", currentGame: "alias", currentParentsString: "Album"});
        await post("/launch/check", "media", "Album", [], guarded);
        assert(!response);
        await post("/launch/check", "media", "next", ["Album"], guarded);
        assert(response);
        await post("/launch/check", "media", "next", ["Album"], {...guarded, previousMediaTrack: "alias"});
        assert(!response);
        await post("/launch/check", "media", "next", ["Album"], {...guarded, previousMediaTrack: "old"});
        assert(response);
        await post("/launch/check", "media", "next", ["Another album"], {...guarded, previousMediaTrack: "alias"});
        assert(response);

        // A client's playlist track records the playlist itself. Unknown media is rejected.
        const album = location("media", "Album", []);
        await fs.outputJson(album, {isPlaylist: true});
        await post("/recent", "media", "alias", ["Album"]);
        assert.strictEqual(response, false);
        assert.strictEqual((await fs.readJson(album)).lastLaunched, now);
        await post("/recent", "media", "Missing", []);
        assert.strictEqual(response, server.ERROR_MESSAGES.noGame);
        assert.strictEqual(await fs.pathExists(location("media", "Missing", [])), false);

        // A catalog reader must always see one complete revision during writes.
        const large = "x".repeat(256 * 1024);
        const writes = [];
        for( let i = 0; i < 12; i++ ) writes.push(updateMetadataFile(first, {revision: i, large}));
        for( let i = 0; i < 20; i++ ) assert.strictEqual((await readMetadataFile(first)).rom, "first.nes");
        await Promise.all(writes);
        assert.strictEqual((await fs.readJson(first)).revision, 11);

        // Some shared libraries hard-link their metadata. Shrinking a file
        // through either name must preserve both links and remove the old tail.
        const linked = path.join(root, "linked.json");
        await fs.link(first, linked);
        await updateMetadataFile(linked, {large: null, track: "日本語"});
        const expected = await fs.readJson(first);
        assert.strictEqual(expected.track, "日本語");
        assert.strictEqual(await fs.readFile(linked, "utf8"), JSON.stringify(expected));
        assert.strictEqual((await fs.stat(first)).ino, (await fs.stat(linked)).ino);

        // A broken metadata file stays available for repair and a failed
        // write to one game does not prevent subsequent updates to another.
        await fs.writeFile(second, "{");
        await assert.rejects(updateMetadataFile(second, {track: 1}), SyntaxError);
        assert.strictEqual(await fs.readFile(second, "utf8"), "{");
        await updateMetadataFile(first, {large: null});
        assert.ok(!("large" in await fs.readJson(first)));
        await fs.unlink(second);
        await tick();
        assert.strictEqual(await fs.pathExists(second), false);
    } finally {
        await fs.remove(root);
    }
}

run().catch(err => { console.error(err); process.exitCode = 1; });
