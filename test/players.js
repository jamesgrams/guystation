"use strict";

const assert = require("assert");
const fs = require("fs-extra");
const path = require("path");
const os = require("os");
const vm = require("vm");
const express = require("express");
const axios = require("axios");
const puppeteer = require("puppeteer");
const Players = require("../src/lib/players");
const {readMetadataFile, updateMetadataFile, selectSaveLink} = require("../src/lib/game-files");
const source = fs.readFileSync(require.resolve("../src/index.js"), "utf8");
// A common four-digit test PIN triggers Chrome's password warning over the menu.
const pin = "80739416";

// Exercise the real routes and save links with no desktop, library or controller access.
async function fixture(root, storagePort) {
    const app = express();
    app.use(express.json());
    const state = vm.createContext({
        app, console, path, fsExtra: fs, readMetadataFile, updateMetadataFile, selectSaveLink,
        Buffer, chat: new (require("../src/lib/message-files"))(path.join(root, "messages")),
        Players, players: new Players(path.join(root, "players.json")), systemsDict: {},
        sambaOn: !!storagePort, sambaUrl: "127.0.0.1", HTTP: "http://", PORT: storagePort,
        axios: axios.create({proxy: false}), sambaSystemMetadata: null, sambaCatalogHash: null,
        requestLocked: false, currentEmulator: null, pendingGameLaunches: 0, tvSessionId: null, randomBytes: require("crypto").randomBytes,
        shadowLaunch: {running: () => false, protects: () => false, conflict: () => false},
        SYSTEM_PS1: "ps1", SYSTEM_N64: "n64", SYSTEM_PSP: "psp", SYSTEM_PC: "pc", STARTUP_ACTIVATE_TRIES: 1,
        syncMenuInput() {}, startLaunchCover() {}, stopLaunchCover() {}, toggleSoundCardProfile() {}, updateMute() {},
        launchBrowseTab: url => assert.strictEqual(url, "https://example.org/"),
        SYSTEMS_DIR_FULL: path.join(root, "systems"), SEPARATOR: "/", GAMES_DIR: "games", SAVES_DIR: "saves",
        METADATA_FILENAME: "metadata.json", DEFAULT_SAVE_DIR: "default", CURRENT_SAVE_DIR: "current",
        SCREENSHOTS_DIR: "screenshots", NAND_TMP_DIR: "nand_tmp", MEDIA: "media", BROWSER: "browser",
        desktopHome: root, desktopAccount: {username: "test"}, IP: "127.0.0.1", fullscreenPip: false,
        SUCCESS: "success", FAILURE: "failure", HTTP_OK: 200, HTTP_SEMANTIC_ERROR: 422, ERROR_MESSAGES: {noGame: "Missing"},
        clientSocketIds: [], hash: require("object-hash"), fetchGameData() {}, currentSystem: null,
        currentGame: null, currentParentsString: null, currentGameStart: null, recordCurrentPlaytime: null,
        currentPlaytimeInterval: null, clearInterval, setInterval, UPDATE_PLAYTIME_INTERVAL: 60000,
        steamHistoryPath: path.join(root, "steam-history.json"), steamLibrary: {scan: async () => [{appId: "10", name: "Example"}]}
    });
    for (const name of ["sendMessage", "serveMessageIcon", "getData", "deleteKeyRecursive", "readSystemMetadata", "generateGames", "generateSaves",
        "getCurrentSave", "getTotalPlaytime", "generateSavesDir", "generateSaveDir", "generateScreenshotsDir",
        "generateSystemDir", "generateGameDir", "generateGamesDir", "generateMetaDataLocation", "generateGameMetaDataLocation",
        "isInvalidGame", "getGameDictEntry", "isBrowserOrClone", "updateGameMetaData", "recordPlaytime", "recordItemLaunch",
        "writeActionResponse", "writeResponse", "runningTVGame", "changedTVSession", "launchGame", "openGame", "startBrowserSession", "isInvalidName", "newSave", "changeSave", "isBeingPlayed",
        "authorizeShadowPlayer", "updateWatchPosition", "updateTrackPosition", "startUpdatePlaytime", "stopUpdatePlaytime"]) {
        vm.runInContext(source.match(new RegExp("^ *(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], state);
    }
    vm.runInContext(source.slice(source.indexOf("async function playerList("), source.indexOf("// Endpoint to serve the basic HTML")), state);
    for (const route of ['get("/message"', 'post("/message"', 'get("/data"', 'post("/recent"', 'post("/launch"', 'post("/media/timestamp"', 'post("/media/track"', 'all(["/save"', 'post("/save"', 'patch("/save"']) {
        const start = source.indexOf("app." + route);
        vm.runInContext(source.slice(start, source.indexOf("\n});", start) + 4), state);
    }
    state.INVALID_CHARACTERS = ["/"];
    state.STATUS_DOWNLOADING = "downloading";
    state.STATUS_ROM_FAILED = "failed";
    for (const system of ["nes", "browser", "media"]) await fs.outputJson(state.generateMetaDataLocation(system), {});
    if (!storagePort) {
        await fs.outputJson(state.generateGameMetaDataLocation("media", "Video", []), {rom: "clip.mp4", seconds: 42});
        await fs.outputJson(state.generateGameMetaDataLocation("browser", "Site", []), {siteUrl: "https://example.org/"});
        await fs.outputJson(state.generateGameMetaDataLocation("nes", "Game", ["Folder"]), {
            rom: "Game.nes", sessions: [[1, 501]], lastLaunched: 501, favorite: true
        });
    }
    await state.getData();
    app.get("/message-icon/:key", state.serveMessageIcon);
    app.get("/assets/socket.io.js", (req, res) => res.type("js").send("window.io={connect:()=>({on(){}})}"));
    app.use("/assets", express.static(path.join(__dirname, "../assets")));
    app.get("/", (req, res) => res.sendFile(path.resolve(__dirname, "../assets/index.html")));
    app.use((req, res) => res.json({status: "success", remotes: []}));
    return state;
}

async function browserCheck(port, state) {
    const browser = await puppeteer.launch({executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
        args: ["--no-sandbox", "--no-proxy-server", "--disable-background-networking",
            "--host-resolver-rules=MAP players.invalid 127.0.0.1:" + port]});
    try {
        const page = await browser.newPage();
        page.setDefaultTimeout(5000);
        await page.setViewport({width: 390, height: 844, isMobile: true, hasTouch: true});
        const errors = [];
        page.on("pageerror", err => errors.push(err.message));
        await page.evaluateOnNewDocument(() => {
            Object.defineProperty(Navigator.prototype, "getGamepads", {value: () => []});
            localStorage.guystationStartSystem = JSON.stringify({system: "recent"});
        });
        await page.goto("http://players.invalid:8080/");
        await page.waitForSelector("[data-is-favorites] .game[data-game=Game]");
        const controls = await page.evaluate(() => {
            socket = null; // Direct the fixture's subsequent GET requests through HTTP.
            document.getElementById("favorite-game").click();
            return [playerProfiles.id(), !!document.querySelector("[data-system=browser]")];
        });
        assert.strictEqual(controls[1], false);
        await page.waitForFunction(() => !makingRequest && !document.querySelector("[data-is-favorites]"));
        const open = async () => {
            await page.waitForFunction(() => !makingRequest && !disableMenuControls);
            await page.tap("#open-players");
            await page.waitForSelector(".modal #player-select");
        };
        const press = async title => {
            const [button] = await page.$x(`//div[contains(concat(" ", @class, " "), " modal ")]//button[normalize-space()="${title}"]`);
            assert(button, title);
            await button.tap();
        };
        assert.strictEqual(await page.$eval("#open-players", button => button.title), "Players · Guest");
        await open();
        await page.select(".modal #player-select", "default");
        await page.type(".modal #player-pin", pin);
        await page.evaluate(() => document.querySelector(".modal #player-profiles button").click());
        await page.waitForFunction(() => !makingRequest && playerProfiles.id() === "default");
        assert.strictEqual(state.players.current.id, controls[0], "Choosing on a phone should leave the TV on Guest");
        const device = await page.evaluate(() => playerProfiles.device());
        assert.strictEqual(state.players.list(device).active, "default");
        assert(state.players.list(device).independent);
        assert(await page.$("[data-system=browser]"));
        assert(await page.$("[data-is-favorites] [data-source-system=nes]"));
        await open();
        await press("Edit Player");
        await press("Choose Icon");
        assert.strictEqual(await page.$$eval(".modal #player-icons button", buttons => buttons.length), 51);
        assert(await page.$eval(".modal", modal => modal.scrollWidth === modal.clientWidth));
        await page.tap('.modal [data-animal="red-panda"]');
        assert(await page.$('.modal .player-avatar img[src="/assets/animals/red-panda.svg"]'));
        assert(await page.$("#open-players .fa-user-circle"), "Preview should not update the header until saved");
        await page.type(".modal #player-pin", pin);
        await press("Update");
        await page.waitForSelector('#open-players img[src="/assets/animals/red-panda.svg"]');
        await open();
        assert(await page.$(".modal #player-profiles .player-animal"));
        await press("Edit Player");
        const file = await page.$('.modal input[type="file"]');
        await file.uploadFile(path.resolve(__dirname, "../assets/logo.png"));
        await page.waitForFunction(() => {
            const img = document.querySelector(".modal .player-photo");
            return img && img.naturalWidth === 160 && img.naturalHeight === 160;
        });
        await page.type(".modal #player-pin", pin);
        await press("Update");
        await page.waitForSelector("#open-players .player-photo");
        await page.reload();
        await page.waitForSelector("#open-players .player-photo");
        assert(await page.$eval("#open-players img", image => image.src.startsWith("data:image/jpeg;base64,")));
        await page.evaluate(() => { socket = null; });
        await open();
        await press("Follow GuyStation");
        await page.waitForFunction(id => !makingRequest && playerProfiles.id() === id, {}, controls[0]);
        assert.strictEqual(await page.evaluate(() => playerProfiles.device()), "");
        assert(!state.players.list(device).independent);
        assert(!await page.$("[data-system=browser]"));
        assert.deepStrictEqual(errors, []);
    } finally { await browser.close(); }
}

async function independentSessions(api, state, guest) {
    const device = "a".repeat(32);
    const tablet = {params: {playerDevice: device}};
    const phone = {params: {playerDevice: "b".repeat(32)}};
    const load = async params => (await api.get("/data", params)).data;
    const switchTo = (id, config) => api.post("/players", {action: "switch", id, pin}, config);
    const game = {system: "nes", game: "Game", parents: ["Folder"], playerId: "default"};
    const item = data => data.systems.nes.games.Folder.games.Game;
    const media = {system: "media", game: "Video", parents: "[]", seconds: 111, playerId: "default"};
    const choose = await switchTo("default", tablet);
    assert.strictEqual(choose.data.player.id, "default");
    const [tv, chosen, following] = await Promise.all([load(), load(tablet), load(phone)]);
    assert.strictEqual(tv.player.id, guest);
    assert.strictEqual(following.player.id, guest);
    assert.strictEqual(tv.systemsDictHash, following.systemsDictHash);
    assert.notStrictEqual(chosen.systemsDictHash, tv.systemsDictHash);
    assert.strictEqual(item(chosen).playtimeInfo.totalPlaytime, 500);
    assert.strictEqual(item(tv).playtimeInfo.totalPlaytime, 50);
    assert.strictEqual(item(tv).saveOwner, guest);
    assert.strictEqual(item(chosen).saveOwner, undefined);
    assert(chosen.systems.browser && !tv.systems.browser);
    assert.strictEqual((await load({params: {playerDevice: device, nonessential: "1", systemsDictHash: chosen.systemsDictHash}})).systems, null);
    const stale = err => err.response.status === 422 && err.response.data.message.includes("active player changed");
    const note = {omitSystems: true, playerId: "default", message: {user: {id: "tablet"}, content: "Hello"}};
    await assert.rejects(api.post("/message", note, phone), stale);
    await api.post("/message", note, tablet);
    await api.post("/message", {...note, playerId: guest}, phone);
    const recent = (await api.get("/message?omitSystems=true")).data.messages.slice(-2);
    assert.deepStrictEqual(recent.map(m => m.user.name), [chosen.player.name, tv.player.name]);
    await assert.rejects(api.post("/favorite", {...game, favorite: false}, phone), stale);
    await api.post("/favorite", {...game, favorite: false}, tablet);
    await api.post("/save", {...game, save: "Tablet"}, tablet);
    await api.patch("/save", {...game, save: "Tablet"}, tablet);
    await api.post("/media/timestamp", media, tablet);
    await api.post("/recent", {system: "browser", game: "Site", parents: [], playerId: "default"}, tablet);
    const updated = await load(tablet);
    const other = await load();
    assert.strictEqual(item(updated).currentSave, "Tablet");
    assert.strictEqual(item(other).currentSave, "default");
    assert(!item(other).saves.Tablet);
    assert(updated.systems.browser.games.Site.lastLaunched);
    assert.strictEqual(updated.systems.media.games.Video.seconds, 111);
    assert.strictEqual(other.systems.media.games.Video.seconds, undefined);
    assert.strictEqual(other.systemsDictHash, tv.systemsDictHash);
    await assert.rejects(state.authorizeShadowPlayer({playerDevice: device, playerId: guest}, "nes"), /active player changed/);
    await assert.rejects(state.authorizeShadowPlayer({playerId: guest}, "browser"), /blocked/);
    const owner = await state.authorizeShadowPlayer({playerDevice: device, playerId: "default"}, "browser");
    assert.strictEqual(owner.player.id, "default");
    // The remote player can launch a system hidden from the TV menu. Only
    // creating the native browser tab is stubbed out of this launch.
    try {
        const launched = await api.post("/launch", {system: "browser", game: "Site", parents: [], playerId: "default"}, tablet);
        assert(launched.data.itemLaunched);
        assert.strictEqual(state.players.playing.player.id, "default");
        assert.strictEqual(state.players.current.id, guest);
        assert(!state.systemsDict.browser);
        assert(launched.data.systems.browser.games.Site.playing);
    } finally {
        await state.stopUpdatePlaytime();
        state.currentEmulator = state.currentSystem = state.currentGame = state.currentParentsString = state.currentGameStart = null;
        state.players.playing = undefined;
    }
    // A game can exit from the TV while another device still has a cast.
    // Its next lightweight poll must clear the playing badge even if the TV
    // profile cannot see the system that was running.
    state.clientSocketIds.push("viewer");
    try {
        await state.getData();
        const poll = await load({params: {playerDevice: device, nonessential: "1"}});
        assert(!poll.systems.browser.games.Site.playing);
    } finally {
        state.clientSocketIds.length = 0;
    }

    // A TV game launched by the tablet keeps its owner through a later
    // browser switch. A concurrent Shadow session belongs to Guest.
    Object.assign(state, {currentEmulator: true, currentSystem: "media", currentGame: "Video",
        currentParentsString: "", currentGameStart: Date.now() - 500});
    state.players.playing = owner;
    await state.startUpdatePlaytime();
    try {
        await switchTo(guest, tablet);
        await assert.rejects(api.post("/media/timestamp", media, tablet), stale);
        await api.post("/media/timestamp", {...media, tvPlayback: true, seconds: 222});
        await state.recordPlaytime("media", "Video", [], 100, 125, {id: guest});
    } finally {
        await state.stopUpdatePlaytime();
        state.currentEmulator = state.currentSystem = state.currentGame = state.currentParentsString = null;
        state.players.playing = undefined;
    }
    const watched = await fs.readJson(state.generateGameMetaDataLocation("media", "Video", []));
    assert.strictEqual(watched.seconds, 222);
    assert.strictEqual(watched.sessions.length, 1);
    assert.deepStrictEqual(watched.players[guest], {sessions: [[100, 125]], lastLaunched: 0});
    await switchTo("default");
    assert.strictEqual((await load(phone)).player.id, "default");
    assert.strictEqual((await load(tablet)).player.id, guest, "Explicitly selecting the TV player must still pin it");
    await api.post("/players", {action: "follow", pin}, tablet);
    assert.strictEqual((await load(tablet)).player.id, "default");
}

async function sharedStation(root, port, storage, guest) {
    const station = await fixture(path.join(root, "station"), port);
    const server = station.app.listen(0, "127.0.0.1");
    try {
        await new Promise(resolve => server.once("listening", resolve));
        const api = axios.create({baseURL: "http://127.0.0.1:" + server.address().port, proxy: false});
        const device = {params: {playerDevice: "c".repeat(32)}};
        const changed = await api.post("/players", {action: "switch", id: guest, playerId: "default"}, device);
        assert.strictEqual(changed.data.player.id, guest);
        assert(!changed.data.systems.browser);
        assert.strictEqual(storage.players.current.id, "default");
        assert.strictEqual(station.players.current.id, "default");
        await api.post("/message", {omitSystems: true, playerId: guest, message: {user: {id: "phone"}, content: "Hello"}}, device);
        assert.strictEqual((await api.get("/message?omitSystems=true")).data.messages[0].user.name, changed.data.player.name);
        const save = {playerId: guest, system: "nes", game: "Game", parents: ["Folder"], save: "Shared"};
        await api.post("/save", save, device);
        await api.patch("/save", save, device);
        const entry = reply => reply.data.systems.nes.games.Folder.games.Game;
        assert.strictEqual(entry(await api.get("/data", device)).currentSave, "Shared");
        assert.strictEqual(entry(await api.get("/data")).currentSave, "Tablet");
        assert.strictEqual(entry(await api.get("/data", device)).saveOwner, guest);
        assert.strictEqual(storage.players.current.id, "default");
        assert.strictEqual(station.players.current.id, "default");
        await api.post("/players", {action: "follow", playerId: guest, pin}, device);
        assert.strictEqual(entry(await api.get("/data", device)).currentSave, "Tablet");
    } finally { server.close(); }
}

async function run() {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "gs-players-"));
    let server;
    try {
        const state = await fixture(root);
        server = state.app.listen(0, "127.0.0.1");
        await new Promise(resolve => server.once("listening", resolve));
        const port = server.address().port;
        const api = axios.create({baseURL: "http://127.0.0.1:" + port, proxy: false});
        const post = body => api.post("/players", body).then(r => r.data);
        const target = ["nes", "Game", ["Folder"]];
        const slot = () => path.join(state.generateSavesDir(...target), "current", "game.sav");
        await fs.writeFile(slot(), "original");
        const original = slot();
        // A blank 160 x 160 JPEG. Exercise real image headers without requiring an image converter.
        const jpeg = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAkGBwgHBgkIBwgKCgkLDRYPDQwMDRsUFRAWIB0iIiAdHx8kKDQsJCYxJx8f" +
            "LT0tMTU3Ojo6Iys/RD84QzQ5Ojf/wAALCACgAKABAREA/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA" +
            "/9oACAEBAAA/ALi" + "A".repeat(133) + "/9k=";
        const prefix = "data:image/jpeg;base64,";
        const photo = prefix + jpeg;
        const wrongSize = Buffer.from(jpeg, "base64");
        wrongSize.writeUInt16BE(161, wrongSize.indexOf(Buffer.from([0xff, 0xc0])) + 7);
        const noScan = Buffer.from(jpeg, "base64");
        noScan.writeUInt16BE(0xffff, noScan.indexOf(Buffer.from([0xff, 0xda])) + 2);
        for (const icon of [null, 1, ["dog"], "../dog", "dog.svg", "unknown", "https://example.org/photo.jpg",
            "data:image/svg+xml;base64," + jpeg, prefix + "dGVzdA==", photo + "!", photo.slice(0, -4),
            prefix + wrongSize.toString("base64"), prefix + noScan.toString("base64"), prefix + "A".repeat(48 * 1024)]) {
            await assert.rejects(post({action: "create", name: "Bad picture", blocked: [], icon}),
                err => err.response.status === 422 && /profile picture/.test(err.response.data.message));
        }
        assert.strictEqual(state.players.list().profiles.length, 1);
        await post({action: "pin", newPin: pin});
        const create = {action: "create", name: "Guest", blocked: ["browser"]};
        await assert.rejects(post(create), err => err.response.status === 422);
        const guest = await post({...create, pin, icon: "cheetah"});
        const id = guest.player.id;
        assert.strictEqual(guest.player.icon, "cheetah");
        const chat = async name => api.post("/message", {omitSystems: true, playerId: id,
            message: {content: "Hi", user: {id: "device", name, icon: "https://example.org/ignored"}}});
        const history = async () => (await api.get("/message?omitSystems=true")).data.messages;
        await chat(" ");
        assert.deepStrictEqual((await history())[0].user, {id: "device", name: "Guest", icon: "cheetah"});
        const edit = {...create, action: "edit", id, pin};
        const withPhoto = await post({...edit, icon: photo});
        assert.notStrictEqual(withPhoto.systemsDictHash, guest.systemsDictHash);
        assert.strictEqual(withPhoto.player.icon, photo);
        await chat(" Temp ");
        const snapshot = await history();
        assert.strictEqual(snapshot[0].user.icon, "cheetah");
        assert.strictEqual(snapshot[1].user.name, "Temp");
        assert(!JSON.stringify(snapshot).includes(jpeg));
        const avatar = snapshot[1].user.icon;
        assert.match(avatar, /^\/message-icon\/[a-f0-9]{40}$/);
        assert.strictEqual((await api.get(avatar, {responseType: "arraybuffer"})).data.toString("base64"), jpeg);
        assert.strictEqual((await post({...edit, name: "Guest 2"})).player.icon, photo);
        assert.strictEqual((await api.get("/players")).data.players.profiles.find(p => p.id === id).icon, photo);
        const reloaded = new Players(state.players.file);
        await reloaded.load();
        assert.strictEqual(reloaded.current.icon, photo);
        const follower = new Players();
        follower.follow(reloaded.current);
        assert.strictEqual(follower.current.icon, photo);
        follower.follow({...guest.player, icon: "../dog"});
        assert.strictEqual(follower.current.icon, undefined);
        assert.strictEqual((await post({...edit, icon: ""})).player.icon, undefined);
        await chat();
        assert.deepStrictEqual((await history())[2].user, {id: "device", name: "Guest"});
        await chat();
        await chat();
        assert.strictEqual((await history()).length, 5);
        assert.strictEqual((await api.get(avatar, {responseType: "arraybuffer"})).data.toString("base64"), jpeg);
        await state.chat.clear();
        await assert.rejects(api.get(avatar), err => err.response.status === 404);
        assert(!guest.systems.browser);
        assert.match(await state.launchGame("browser", null), /blocked/);
        assert.strictEqual(state.getGameDictEntry(...target).playtimeInfo.totalPlaytime, 0);
        assert(!state.getGameDictEntry(...target).favorite);
        assert(!await fs.pathExists(slot()));
        await fs.writeFile(slot(), "guest");
        await state.recordPlaytime(...target, 200, 250);
        await state.recordItemLaunch(...target);
        await state.recordPlaytime("steam", "10", [], 200, 225);
        await state.updateGameMetaData(...target, {cover: {url: "/assets/logo.png"}});
        const favorite = {system: "nes", game: "Game", parents: ["Folder"], favorite: true};
        await assert.rejects(api.post("/favorite", {...favorite, playerId: "default"}));
        await api.post("/favorite", {...favorite, playerId: id});
        assert.strictEqual(state.getGameDictEntry(...target).playtimeInfo.totalPlaytime, 50);
        assert.strictEqual(state.systemsDict.steam.games["10"].playtimeInfo.totalPlaytime, 25);
        assert(state.getGameDictEntry(...target).favorite);
        const saved = new Players(state.players.file);
        await saved.load();
        assert.strictEqual(saved.current.id, id);
        assert(!JSON.stringify((await api.get("/players")).data).includes("digest"));
        assert(!JSON.stringify(saved.state).includes('"pin":"' + pin + '"'));
        const leave = {action: "switch", id: "default"};
        await assert.rejects(post(leave));
        state.currentEmulator = {};
        await assert.rejects(post({...leave, pin}));
        await browserCheck(port, state);
        assert.strictEqual(state.players.current.id, id);
        state.currentEmulator = null;
        state.shadowLaunch.running = () => true;
        await post({...leave, pin});
        assert.strictEqual(state.players.current.id, "default");
        assert.strictEqual(state.getGameDictEntry(...target).playtimeInfo.totalPlaytime, 500);
        assert.strictEqual(state.systemsDict.steam.games["10"].playtimeInfo.totalPlaytime, 0);
        assert.strictEqual(await fs.readFile(original, "utf8"), "original");
        await post({action: "switch", id});
        assert.strictEqual(await fs.readFile(slot(), "utf8"), "guest");
        assert(!state.getGameDictEntry(...target).favorite);
        await independentSessions(api, state, id);
        await sharedStation(root, port, state, id);
        assert.throws(() => saved.follow({id: "../invalid", name: "Invalid", blocked: []}));
        console.log("Player, save, PIN, Steam, Recent and Favorites checks passed.");
    } finally {
        if (server) server.close();
        await fs.remove(root);
    }
}

run().catch(err => { console.error(err.stack); process.exitCode = 1; });
