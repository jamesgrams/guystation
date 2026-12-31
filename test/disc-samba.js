"use strict";

const assert = require("assert");
const axios = require("axios");
const express = require("express");
const fs = require("fs-extra");
const os = require("os");
const path = require("path");
const vm = require("vm");

// A phone opens the player station without ?smb=. Exercise both Express
// servers, including the multipart form and storage station's JSON request.
const source = fs.readFileSync(require.resolve("../src/index.js"), "utf8");
const device = "a".repeat(32);
const track = {number: 3, title: "Track 3", seconds: 110};
const disc = {id: "storage-disc", drive: "sr0", label: "Audio CD", kind: "audio", tracks: [track]};
const item = {system: "media", game: "Recording", parents: ["Music"]};
const folder = {isFolder: true, games: {}};

async function station(root, storage) {
    const app = express();
    const calls = [];
    const view = {player: {blocked: []}, systems: {media: {games: {Music: {...folder, games: {}}}}}};
    const generateGamesDir = system => path.join(root, system);
    const generateGameDir = (system, game, parents) => path.join(root, system, ...parents, game);
    const api = vm.createContext({
        app, path, fsExtra: fs, console: {log() {}}, axios: axios.create({proxy: false}),
        sambaOn: !!storage, sambaUrl: "127.0.0.1", PORT: storage && storage.server.address().port, HTTP: "http://",
        SUCCESS: "success", MEDIA: "media", SYSTEM_PC: "pc", STATUS_DOWNLOADING: "downloading", requestLocked: false,
        // The TV profile does not include Media. The phone has its own unrestricted view.
        systemsDict: {}, players: {current: {blocked: ["media"]}}, generateGameDir, generateGamesDir,
        shadowLaunch: {protects: () => false}, isBeingPlayed: () => false, hasSymlinksBeingPlayed: () => false,
        getNandPath: async () => "", getAllSymlinksToItem: () => [], isInvalidName: () => false,
        ERROR_MESSAGES: {genericError: "Unexpected error", invalidParents: "invalid folder", gameBeingPlayed: "playing",
            romNotYetDownloaded: "pending"},
        discMessage: err => err.message, discImports: {
            async scan(system) {
                calls.push(["scan", system]);
                if (system !== "media") throw new Error("Insert a game disc.");
                return [disc];
            },
            async start(system, selection, directory, {replace}) {
                calls.push([replace ? "replace" : "start", system, selection.id, selection.track]);
                if (replace) assert((await fs.lstat(directory)).isDirectory());
                else await fs.mkdir(directory);
                view.systems.media.games.Music.games.Recording = {discImport: true, status: "downloading"};
            },
            async cancel(directory) {
                calls.push(["cancel", directory]);
                delete view.systems.media.games.Music.games.Recording;
            }
        },
        getData: async (_startup, _noPlaying, _nonessential, target) => {
            if (storage && target) target.systems = JSON.parse(JSON.stringify(storage.view.systems));
        },
        writeActionResponse: (req, res, error, result) => res.status(error ? 422 : 200)
            .json(error ? {message: error} : {status: "success", station: storage ? "player" : "storage", ...result})
    });
    app.use(express.json());
    app.use((req, res, next) => {
        if (req.query.playerDevice === device) req.view = view;
        next();
    });
    for (const name of ["getGameDictEntry", "storageDiscRequest", "addDiscGame", "editGame", "rejectProtectedEdit",
        "deleteGame", "isInvalidGame", "hasPendingDownload"]) {
        vm.runInContext(source.match(new RegExp("^(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], api);
    }
    vm.runInContext(source.match(/^app\.get\("\/disc"[^]*?^\}\);/m)[0], api);
    vm.runInContext(source.match(/^app\.delete\("\/game"[^]*?^\}\);/m)[0], api);
    app.post("/game", require("multer")({dest: root}).single("file"), api.rejectProtectedEdit, api.editGame);
    app.put("/game", require("multer")({dest: root}).single("file"), api.rejectProtectedEdit, api.editGame);
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    return {server, view, api, calls};
}

async function run() {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "gs-disc-samba-"));
    const saved = path.join(root, "storage", "media", "Music", item.game);
    let storage, player;
    try {
        await fs.ensureDir(path.dirname(saved));
        storage = await station(path.join(root, "storage"));
        player = await station(path.join(root, "player"), storage);
        const phone = axios.create({baseURL: "http://127.0.0.1:" + player.server.address().port,
            params: {playerDevice: device}, proxy: false, validateStatus: status => [200, 422].includes(status)});
        const scan = async system => (await phone.get("/disc", {params: {system}})).data;
        player.view.player.blocked = ["media"];
        assert.match((await scan("media")).message, /unrestricted/);
        assert.deepStrictEqual(storage.calls, []);
        player.view.player.blocked = [];
        assert.match((await scan("pc")).message, /Insert a game disc/);
        assert.deepStrictEqual(await scan("media"), {status: "success", station: "player", discs: [disc]});
        const form = {...item, parents: JSON.stringify(item.parents), disc: JSON.stringify({id: disc.id, track: 3})};
        const body = Object.keys(form).map(key => '--gs\r\nContent-Disposition: form-data; name="' + key +
            '"\r\n\r\n' + form[key] + '\r\n').join("") + '--gs--\r\n';
        const add = async () => (await phone.post("/game", body, {headers: {"Content-Type": "multipart/form-data; boundary=gs"}})).data;
        player.api.shadowLaunch.protects = () => true;
        assert.match((await add()).message, /shadow game/);
        player.api.shadowLaunch.protects = () => false;
        assert.deepStrictEqual(await add(), {status: "success", station: "player"});
        assert(await fs.pathExists(saved));
        assert(player.view.systems.media.games.Music.games.Recording.discImport);
        const replace = async () => (await phone.put("/game", {...form, oldSystem: item.system,
            oldGame: item.game, oldParents: form.parents, game: ""})).data;
        assert.strictEqual((await replace()).message, "pending");
        for (const host of [storage, player]) host.view.systems.media.games.Music.games.Recording = {rom: "Track 3.flac"};
        for (const host of [storage, player]) {
            host.api.isBeingPlayed = () => true;
            assert.strictEqual((await replace()).message, "playing");
            host.api.isBeingPlayed = () => false;
        }
        assert.deepStrictEqual(await replace(), {status: "success", station: "player"});
        assert(player.view.systems.media.games.Music.games.Recording.discImport);
        const remove = async () => (await phone.delete("/game", {data: item})).data;
        player.api.isBeingPlayed = () => true;
        assert.strictEqual((await remove()).message, "playing");
        player.api.isBeingPlayed = () => false;
        storage.view.player.blocked = ["media"];
        assert.match((await remove()).message, /unrestricted/);
        assert(await fs.pathExists(saved));
        storage.view.player.blocked = [];
        assert.strictEqual((await remove()).status, "success");
        assert(!await fs.pathExists(saved));
        assert(!player.view.systems.media.games.Music.games.Recording);
        assert.deepStrictEqual(storage.calls, [["scan", "pc"], ["scan", "media"],
            ["start", "media", "storage-disc", 3], ["replace", "media", "storage-disc", 3], ["cancel", saved]]);
        await new Promise(resolve => storage.server.close(resolve));
        assert.match((await scan("media")).message, /storage station/);
        assert.match((await add()).message, /storage station/);
        assert.strictEqual(player.api.requestLocked, false);
        assert.deepStrictEqual(player.calls, [], "A failed remote request must never use the player's optical drive");
    } finally {
        if (player) player.server.close();
        if (storage && storage.server.listening) storage.server.close();
        await fs.remove(root);
    }
}

run().catch(err => { console.error(err); process.exitCode = 1; });
