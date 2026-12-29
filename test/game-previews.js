const assert = require("assert");
const fs = require("fs-extra");
const os = require("os");
const path = require("path");
const vm = require("vm");
const {readMetadataFile, updateMetadataFile} = require("../src/lib/game-files");
const {gameSearchQuery, gameFallbackQuery, selectGameMatch, preferredGamePlatform} = require("../src/lib/igdb");

const source = fs.readFileSync(path.join(__dirname, "../src/index.js"), "utf8");
const game = "New Super Mario Bros Wii";
const parents = ["Family & Friends"];
const week = 7 * 24 * 60 * 60 * 1000;
const official = {id: 2178, name: "New Super Mario Bros. Wii", platforms: [5],
    game_type: {type: "Main Game"}, summary: "Official game", first_release_date: 1257984000,
    cover: {image_id: "official", width: 500, height: 750}};
const mod = {id: 394010, name: "New Super Mario Bros. Wii: New Horizons", platforms: [5],
    game_type: {type: "Mod"}, parent_game: official.id, summary: "Fan-made game"};

async function check(root) {
    let now = Date.now();
    let results = [mod, official];
    let image = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    const searches = [], downloads = [];
    const server = vm.createContext({
        players: new (require("../src/lib/players"))(),
        WORKING_DIR: root, SYSTEMS_DIR_FULL: path.join(root, "systems"), SEPARATOR: path.sep,
        GAMES_DIR: "games", METADATA_FILENAME: "metadata.json", COVER_FILENAME: "cover.jpg",
        PLATFORM_LOOKUP: {wii: [5]}, IGDB_CLIENT_ID: "test", IGDB_CLIENT_SECRET: "test",
        GAMES_ENDPOINT: "fixture:games", ONE_WEEK_MILLISECONDS: week,
        sambaOn: false, pcUnpacking: false, catalogPreviewsChanged: false,
        gameSearchQuery, gameFallbackQuery, selectGameMatch, preferredGamePlatform, readMetadataFile, updateMetadataFile,
        Date: {now: () => now}, sleep: async () => {}, path, process, Buffer, fsExtra: fs,
        getIgdbHeaders: async () => ({}),
        axios: {
            async post(endpoint, query) {
                searches.push(query);
                if (results instanceof Error) throw results;
                return {data: typeof results === "function" ? results(query) : results};
            },
            async get(url) {
                downloads.push(url);
                return {data: image};
            }
        }
    });
    vm.runInContext(source.match(/^const IGDB_MATCH_VERSION[^]*?^let gamePreviewQueue[^\n]*/m)[0], server);
    for (const name of ["generateSystemDir", "generateGamesDir", "generateGameDir", "generateGameMetaDataLocation",
        "updateGameMetaData", "fetchGameData", "refreshGamePreview", "gamePreviewIsFresh"]) {
        vm.runInContext(source.match(new RegExp("^ *(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], server);
    }
    const filename = server.generateGameMetaDataLocation("wii", game, parents);
    const cover = path.join(path.dirname(filename), "cover.jpg");
    const fetch = metadata => server.fetchGameData("wii", game, parents, metadata);
    const legacy = {rom: "game.iso", sessions: [[10, 50]], lastFetched: now, name: mod.name,
        summary: mod.summary, releaseDate: 123, cover: {url: "/old/cover.jpg", width: 10, height: 12}};
    await fs.outputJson(filename, legacy);
    await fs.writeFile(cover, "old cover");

    // A recent lookup from the old matcher must be replaced. Two catalog scans share that lookup.
    const first = fetch(legacy);
    assert.strictEqual(typeof first.then, "function");
    assert.strictEqual(fetch(legacy), first);
    await first;
    const migrated = await fs.readJson(filename);
    assert.deepStrictEqual(searches, [gameSearchQuery(game, [5])]);
    assert.deepStrictEqual(downloads, ["https://images.igdb.com/igdb/image/upload/t_cover_big/official.jpg"]);
    assert.deepStrictEqual([migrated.name, migrated.summary, migrated.releaseDate, migrated.igdbGameId],
        [official.name, official.summary, official.first_release_date, official.id]);
    assert.deepStrictEqual(migrated.cover, {width: 500, height: 750,
        url: "/systems/wii/games/Family%20%26%20Friends/New%20Super%20Mario%20Bros%20Wii/cover.jpg?image=official"});
    assert.deepStrictEqual(await fs.readFile(cover), image);
    assert.deepStrictEqual(migrated.sessions, legacy.sessions);
    assert.strictEqual(server.catalogPreviewsChanged, true);
    assert(server.gamePreviewIsFresh(migrated));

    // Even a caller that read the old metadata before the refresh must honor the persisted version.
    await fetch(migrated);
    await fetch(legacy);
    assert.strictEqual(searches.length, 1);

    now += week + 1;
    server.catalogPreviewsChanged = false;
    results = new Error("Temporary API failure");
    await fetch(migrated);
    await fetch(migrated);
    assert.strictEqual(searches.length, 2);
    assert.deepStrictEqual(await fs.readJson(filename), migrated);
    assert.strictEqual(server.catalogPreviewsChanged, false);

    now += 6 * 60 * 1000;
    const oldImage = image;
    results = [Object.assign({}, official, {cover: Object.assign({}, official.cover, {image_id: "replacement"})})];
    image = Buffer.from("Temporary image service error");
    await fetch(migrated);
    assert.strictEqual(searches.length, 3);
    assert.strictEqual(downloads.length, 2);
    assert.deepStrictEqual(await fs.readJson(filename), migrated);
    assert.deepStrictEqual(await fs.readFile(cover), oldImage);
    assert.strictEqual(server.catalogPreviewsChanged, false);

    // A successful search with only an unrelated mod clears all obsolete preview fields.
    now += 6 * 60 * 1000;
    results = [mod];
    await fetch(migrated);
    const miss = await fs.readJson(filename);
    for (const field of ["name", "summary", "cover", "releaseDate", "igdbGameId"]) {
        assert(!Object.prototype.hasOwnProperty.call(miss, field), field);
    }
    assert.strictEqual(miss.rom, legacy.rom);
    assert.deepStrictEqual(miss.sessions, legacy.sessions);
    assert.strictEqual(miss.lastFetched, now);
    assert.strictEqual(server.catalogPreviewsChanged, true);
    assert(server.gamePreviewIsFresh(miss));
    await fetch(miss);
    assert.deepStrictEqual(searches.slice(3), [gameSearchQuery(game, [5]), gameFallbackQuery(game, [5])]);

    // A broader retrieval still ranks the candidates against the full catalog title.
    now += week + 1;
    results = query => query === gameFallbackQuery(game, [5]) ? [mod, official] : [mod];
    image = oldImage;
    await fetch(miss);
    assert.strictEqual((await fs.readJson(filename)).igdbGameId, official.id);
    assert.strictEqual(searches.length, 7);
}

async function run() {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "guystation-game-previews-"));
    try {
        await check(root);
    } finally {
        await fs.remove(root);
    }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
