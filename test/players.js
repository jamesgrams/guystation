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
async function fixture(root) {
    const app = express();
    app.use(express.json());
    const state = vm.createContext({
        app, console, path, fsExtra: fs, readMetadataFile, updateMetadataFile, selectSaveLink,
        players: new Players(path.join(root, "players.json")), systemsDict: {}, sambaOn: false,
        requestLocked: false, currentEmulator: null, pendingGameLaunches: 0, shadowLaunch: {running: () => false},
        SYSTEMS_DIR_FULL: path.join(root, "systems"), SEPARATOR: "/", GAMES_DIR: "games", SAVES_DIR: "saves",
        METADATA_FILENAME: "metadata.json", DEFAULT_SAVE_DIR: "default", CURRENT_SAVE_DIR: "current",
        SCREENSHOTS_DIR: "screenshots", NAND_TMP_DIR: "nand_tmp", MEDIA: "media", BROWSER: "browser",
        desktopHome: root, desktopAccount: {username: "test"}, IP: "127.0.0.1", fullscreenPip: false,
        SUCCESS: "success", FAILURE: "failure", HTTP_OK: 200, HTTP_SEMANTIC_ERROR: 422, ERROR_MESSAGES: {noGame: "Missing"},
        clientSocketIds: [], hash: require("object-hash"), isBeingPlayed: () => false, fetchGameData() {},
        steamHistoryPath: path.join(root, "steam-history.json"), steamLibrary: {scan: async () => [{appId: "10", name: "Example"}]}
    });
    for (const name of ["getData", "deleteKeyRecursive", "readSystemMetadata", "generateGames", "generateSaves",
        "getCurrentSave", "getTotalPlaytime", "generateSavesDir", "generateSaveDir", "generateScreenshotsDir",
        "generateSystemDir", "generateGameDir", "generateGamesDir", "generateMetaDataLocation", "generateGameMetaDataLocation",
        "isInvalidGame", "getGameDictEntry", "isBrowserOrClone", "updateGameMetaData", "recordPlaytime", "recordItemLaunch",
        "writeActionResponse", "writeResponse", "launchGame"]) {
        vm.runInContext(source.match(new RegExp("^ *(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], state);
    }
    vm.runInContext(source.slice(source.indexOf('app.use(["/launch"'), source.indexOf("// Endpoint to serve the basic HTML")), state);
    for (const system of ["nes", "browser"]) await fs.outputJson(state.generateMetaDataLocation(system), {});
    await fs.outputJson(state.generateGameMetaDataLocation("nes", "Game", ["Folder"]), {
        rom: "Game.nes", sessions: [[1, 501]], lastLaunched: 501, favorite: true
    });
    await state.getData();
    app.get("/data", (req, res) => state.writeActionResponse(req, res, false));
    app.get("/message", (req, res) => res.json({status: "success", messages: []}));
    app.get("/assets/socket.io.js", (req, res) => res.type("js").send("window.io={connect:()=>({on(){}})}"));
    app.use("/assets", express.static(path.join(__dirname, "../assets")));
    app.get("/", (req, res) => res.sendFile(path.resolve(__dirname, "../assets/index.html")));
    app.use((req, res) => res.json({status: "success", remotes: []}));
    return state;
}

async function browserCheck(port) {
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
        assert.deepStrictEqual(errors, []);
    } finally { await browser.close(); }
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
        const edit = {...create, action: "edit", id, pin};
        const withPhoto = await post({...edit, icon: photo});
        assert.notStrictEqual(withPhoto.systemsDictHash, guest.systemsDictHash);
        assert.strictEqual(withPhoto.player.icon, photo);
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
        state.currentEmulator = null;
        await browserCheck(port);
        assert.strictEqual(state.players.current.id, "default");
        assert.strictEqual(state.getGameDictEntry(...target).playtimeInfo.totalPlaytime, 500);
        assert.strictEqual(state.systemsDict.steam.games["10"].playtimeInfo.totalPlaytime, 0);
        assert.strictEqual(await fs.readFile(original, "utf8"), "original");
        await post({action: "switch", id});
        assert.strictEqual(await fs.readFile(slot(), "utf8"), "guest");
        assert(!state.getGameDictEntry(...target).favorite);
        assert.throws(() => saved.follow({id: "../invalid", name: "Invalid", blocked: []}));
        console.log("Player, save, PIN, Steam, Recent and Favorites checks passed.");
    } finally {
        if (server) server.close();
        await fs.remove(root);
    }
}

run().catch(err => { console.error(err.stack); process.exitCode = 1; });
