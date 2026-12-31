"use strict";

// Exercise the station routes, real filesystem and catalog metadata. Only
// the optical drive and its readers are replaced by a controlled test drive.
const assert = require("assert");
const axios = require("axios");
const express = require("express");
const fs = require("fs-extra");
const path = require("path");
const os = require("os");
const vm = require("vm");
const {createDiscImporter, message: discMessage} = require("../src/lib/disc-import");
const {findLaunchRom, updateMetadataFile} = require("../src/lib/game-files");
const source = fs.readFileSync(require.resolve("../src/index.js"), "utf8");

async function run() {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "gs-disc-routes-"));
    const app = express();
    const players = {current: {blocked: []}};
    const systemsDict = {pc: {games: {}}, media: {games: {Albums: {isFolder: true, games: {}}}}};
    const generateGamesDir = system => path.join(root, system);
    const generateGameDir = (s, g, p) => path.join(root, s, ...p, g);
    await fs.ensureDir(path.join(root, "pc"));
    await fs.ensureDir(path.join(root, "media", "Albums"));
    let physical = {audio: true}, signature = "one", release, fail = false, complete, published;
    let recording = "complete", installer = "fixture";
    const windowsDisc = {kind: "windows", label: "Game", serial: "01234567"};
    const drives = ["sr0"];
    const tracks = [{number: 1, title: "Track 1", seconds: 2}, {number: 3, title: "Track 3", seconds: 1}];
    const calls = [];
    const discImports = createDiscImporter({
        names: async () => drives,
        info: async device => { assert.strictEqual(device, "/dev/sr0"); return physical; },
        refresh() { complete(); },
        readers: {
            scanMedia: async () => ({label: "Audio CD", tracks, fingerprint: signature}),
            scanWindows: async () => ({label: "Windows Game", tracks: [tracks[0]], fingerprint: signature}),
            async readWindows({device, directory, fingerprint}) {
                assert.strictEqual(device, "/dev/sr0");
                assert.strictEqual(fingerprint, signature);
                const copy = path.join(directory, "disc");
                await fs.outputFile(path.join(copy, "Setup.exe"), installer);
                if (fail) throw new Error("Installer read failed");
                await fs.writeFile(path.join(copy, ".windows-label"), windowsDisc.label);
                await fs.writeFile(path.join(copy, ".windows-serial"), windowsDisc.serial);
                return {rom: "disc/Setup.exe", romCandidates: ["disc/Setup.exe"], disc: windowsDisc};
            },
            async readMedia({device, kind, track, output, progress, signal}) {
                calls.push([device, kind, track.number]);
                await fs.writeFile(output, "incomplete");
                progress(35);
                progress(15);
                await new Promise(resolve => {
                    release = resolve;
                    signal.once("abort", resolve);
                });
                if (fail) throw new Error("Read failed");
                await fs.writeFile(output, recording);
                progress(100);
            }
        }
    });
    const api = vm.createContext({
        app, players, systemsDict, fsExtra: fs, path, discImports, discMessage, console, sambaOn: false,
        SYSTEM_PC: "pc", MEDIA: "media", requestLocked: false, generateGamesDir, generateGameDir,
        ERROR_MESSAGES: {invalidParents: "invalid folder", gameAlreadyExists: "duplicate",
            romNotYetDownloaded: "in progress", gameBeingPlayed: "running", symlinkToItemBeingPlayed: "playing via playlist"},
        getData: async () => {}, shadowLaunch: {protects: () => false}, STATUS_DOWNLOADING: "downloading",
        isBeingPlayed: () => false, hasSymlinksBeingPlayed: () => false,
        writeActionResponse: (req, res, error, result) => res.status(error ? 422 : 200)
            .json(error ? {message: error} : {status: "success", ...result})
    });
    for (const name of ["getGameDictEntry", "hasPendingDownload", "addDiscGame", "editGame", "rejectProtectedEdit"]) {
        vm.runInContext(source.match(new RegExp("^(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], api);
    }
    vm.runInContext(source.match(/^app\.get\("\/disc"[^]*?^\}\);/m)[0], api);
    app.all("/game", require("multer")({dest: path.join(root, "uploads")}).single("file"), api.rejectProtectedEdit, api.editGame);
    const server = app.listen(0, "127.0.0.1");
    try {
        await new Promise(resolve => server.once("listening", resolve));
        const station = axios.create({baseURL: "http://127.0.0.1:" + server.address().port, proxy: false,
            validateStatus: status => status === 200 || status === 422});
        const scan = async system => (await station.get("/disc", {params: {system}})).data;
        let disc;
        const add = async (extra = {}, method = "POST") => {
            const fields = {game: "Song", parents: '["Albums"]', system: "media",
                disc: JSON.stringify({id: disc.id, track: 3}), ...extra};
            const data = Object.keys(fields).map(key => '--gs\r\nContent-Disposition: form-data; name="' + key +
                '"\r\n\r\n' + fields[key] + '\r\n').join("") + '--gs--\r\n';
            const response = await station({method, url: "/game", data,
                headers: {"Content-Type": "multipart/form-data; boundary=gs"}});
            assert.strictEqual(api.requestLocked, false);
            return response.data;
        };
        function waitForImport() { published = new Promise(resolve => { complete = resolve; }); }
        const folder = name => path.join(root, "media", "Albums", name);
        const metadata = name => fs.readJson(path.join(folder(name), "metadata.json"));
        async function started(name) {
            for (let i = 0; i < 100; i++) {
                await new Promise(resolve => setTimeout(resolve, 10));
                if ((await metadata(name)).percent === 35) return;
            }
            assert.fail("Missing disc progress");
        }
        players.current.blocked.push("pc");
        assert.match((await scan("media")).message, /unrestricted/);
        players.current.blocked = [];
        drives.pop();
        assert.match((await scan("media")).message, /No optical/);
        drives.push("sr0");
        physical = null;
        assert.match((await scan("media")).message, /Insert/);
        physical = {audio: true};
        assert.match((await scan("pc")).message, /Media/);
        assert.match((await scan("nes")).message, /Windows/);
        [disc] = (await scan("media")).discs;
        assert(!disc.device && !disc.fingerprint);
        assert.deepStrictEqual(disc.tracks, tracks);
        for (const bad of [{disc: "../sr0"}, {disc: JSON.stringify({id: "/dev/sr0", track: 1})},
            {disc: JSON.stringify({id: disc.id, track: 2})}, {system: "pc"}, {file: "http://example.org"},
            {parents: '[".."]'}, {game: ".."}, {game: "a/b"}, {isPlaylist: "true"}, {isFolder: "true"}]) {
            assert((await add(bad)).message, JSON.stringify(bad));
        }
        assert((await add({}, "PUT")).message);
        assert.deepStrictEqual(await fs.readdir(path.join(root, "media", "Albums")), []);
        waitForImport();
        assert((await add()).status);
        await started("Song");
        assert.deepStrictEqual(calls, [["/dev/sr0", "audio", 3]]);
        assert.match((await add({game: "Another"})).message, /already reading/);
        assert.match((await scan("media")).message, /already reading/);
        assert.strictEqual((await metadata("Song")).status, "downloading");
        assert(!await fs.pathExists(path.join(folder("Song"), "Track 3.flac")));
        await fs.ensureDir(path.join(folder("Song"), "saves"));
        release();
        await published;
        assert.deepStrictEqual(await metadata("Song"), {rom: "Track 3.flac"});
        assert.strictEqual(await fs.readFile(path.join(folder("Song"), "Track 3.flac"), "utf8"), "complete");
        assert(await fs.pathExists(path.join(folder("Song"), "saves")));
        assert.strictEqual((await add()).message, "duplicate");
        signature = "two";
        waitForImport();
        assert((await add({game: "Swapped"})).status);
        await published;
        assert.match((await metadata("Swapped")).discError, /changed/);
        assert.strictEqual(calls.length, 1);
        [disc] = (await scan("media")).discs;
        for (const name of ["Failed", "Cancelled"]) {
            fail = name === "Failed";
            waitForImport();
            assert((await add({game: name})).status);
            await started(name);
            if (fail) release();
            else await discImports.cancel(folder(name));
            await published;
            assert.deepStrictEqual(await fs.readdir(folder(name)), ["metadata.json"]);
            assert.strictEqual((await metadata(name)).status, "failed");
            assert.match((await metadata(name)).discError, fail ? /Read failed/ : /interrupted/);
        }

        // The Update Game form leaves the new name blank for an in-place copy.
        const song = folder("Song");
        const original = path.join(song, "Track 3.flac");
        const changed = path.join(song, "Track 1.flac");
        const saved = path.join(song, "saves", "slot", "position");
        const progress = {favorite: true, lastLaunched: 123, players: {two: {favorite: true}}};
        await fs.outputFile(saved, "12:34");
        await fs.writeFile(path.join(song, "notes.txt"), "user notes");
        await updateMetadataFile(path.join(song, "metadata.json"), progress);
        systemsDict.media.games.Albums.games.Song = await metadata("Song");
        const update = {oldSystem: "media", oldGame: "Song", oldParents: '["Albums"]',
            game: "", parents: '["Albums"]', system: "media"};
        assert((await add({...update, game: "Renamed"}, "PUT")).message);
        assert((await add({...update, parents: "[]"}, "PUT")).message);
        api.isBeingPlayed = () => true;
        assert.strictEqual((await add(update, "PUT")).message, "running");
        api.isBeingPlayed = () => false;
        api.hasSymlinksBeingPlayed = () => true;
        assert.strictEqual((await add(update, "PUT")).message, "playing via playlist");
        api.hasSymlinksBeingPlayed = () => false;
        systemsDict.media.games.Albums.games.Song.status = "downloading";
        assert.strictEqual((await add(update, "PUT")).message, "in progress");
        delete systemsDict.media.games.Albums.games.Song.status;
        recording = "new recording";
        waitForImport();
        assert.strictEqual((await add(update, "PUT")).status, "success");
        await started("Song");
        assert.strictEqual(await fs.readFile(original, "utf8"), "complete");
        release();
        await published;
        assert.strictEqual(await fs.readFile(original, "utf8"), recording);
        assert.deepStrictEqual(await metadata("Song"), {...progress, rom: "Track 3.flac"});

        async function replaceMedia(track) {
            waitForImport();
            await discImports.start("media", {id: disc.id, track}, song, {replace: true});
            await started("Song");
            release();
            await published;
        }
        // Read errors must leave the previous copy launchable, including when
        // the staged file has the very same name as the previous track.
        fail = true;
        await replaceMedia(3);
        fail = false;
        const restored = await metadata("Song");
        assert.strictEqual(restored.status, undefined);
        assert(!restored.discImport);
        assert.match(restored.discError, /Read failed/);
        assert.strictEqual(restored.rom, "Track 3.flac");
        assert.strictEqual((await findLaunchRom(restored, name => path.join(song, name))).location, original);
        assert.strictEqual(await fs.readFile(original, "utf8"), recording);
        recording = "first track";
        await replaceMedia(1);
        assert.deepStrictEqual(await metadata("Song"), {...progress, rom: "Track 1.flac"});
        assert.strictEqual(await fs.readFile(changed, "utf8"), recording);
        assert(!await fs.pathExists(original));
        assert.strictEqual(await fs.readFile(saved, "utf8"), "12:34");
        assert.strictEqual(await fs.readFile(path.join(song, "notes.txt"), "utf8"), "user notes");

        // A track-shaped filename alone does not make an unrelated file ours.
        await fs.writeFile(original, "separate recording");
        await replaceMedia(3);
        assert.strictEqual((await metadata("Song")).rom, "Track 1.flac");
        assert.strictEqual(await fs.readFile(changed, "utf8"), recording);
        assert.strictEqual(await fs.readFile(original, "utf8"), "separate recording");
        assert.deepStrictEqual((await fs.readdir(song)).sort(),
            ["Track 1.flac", "Track 3.flac", "metadata.json", "notes.txt", "saves"]);

        systemsDict.media.games.Albums.games.Failed = await metadata("Failed");
        waitForImport();
        assert.strictEqual((await add({...update, oldGame: "Failed"}, "PUT")).status, "success");
        await started("Failed");
        release();
        await published;
        assert.deepStrictEqual(await metadata("Failed"), {rom: "Track 3.flac"});

        physical = {data: true};
        [disc] = (await scan("pc")).discs;
        waitForImport();
        assert((await add({system: "pc", game: "Game", parents: "[]", disc: JSON.stringify({id: disc.id, track: 1})})).status);
        await published;
        const game = path.join(root, "pc", "Game");
        const gameInfo = path.join(game, "metadata.json");
        const setup = path.join(game, "disc", "Setup.exe");
        assert.deepStrictEqual(await fs.readJson(gameInfo),
            {rom: "disc/Setup.exe", romCandidates: ["disc/Setup.exe"], disc: windowsDisc});
        const selection = {id: disc.id, track: 1};
        async function replaceWindows(directory) {
            waitForImport();
            await discImports.start("pc", selection, directory, {replace: true});
            await published;
        }
        // An installed game uses its local executable first, with a fallback
        // installer on the copied disc for other GuyStations.
        const installed = path.join(root, "wine", "Game.exe");
        await fs.outputFile(installed, "installed game");
        await fs.writeFile(path.join(game, "disc", "old.bin"), "old disc data");
        await fs.outputFile(path.join(game, "saves", "one"), "level 5");
        const compatibility = {wineUseDesktopSize: true, wineAudioLatencyMs: 75};
        await updateMetadataFile(gameInfo, {...progress, ...compatibility, rom: installed, installer: "disc/Setup.exe", romCandidates: null});
        const gameLaunch = entry => findLaunchRom(entry, name => path.resolve(game, name));
        installer = "new setup";
        fail = true;
        await replaceWindows(game);
        fail = false;
        assert.strictEqual((await fs.readJson(gameInfo)).status, undefined);
        assert.strictEqual((await gameLaunch(await fs.readJson(gameInfo))).location, installed);
        assert.strictEqual(await fs.readFile(setup, "utf8"), "fixture");
        assert(await fs.pathExists(path.join(game, "disc", "old.bin")));
        await replaceWindows(game);
        const updated = await fs.readJson(gameInfo);
        assert.strictEqual(updated.rom, installed);
        assert.strictEqual(updated.installer, "disc/Setup.exe");
        assert.deepStrictEqual(updated.disc, windowsDisc);
        assert.strictEqual(updated.wineUseDesktopSize, compatibility.wineUseDesktopSize);
        assert.strictEqual(updated.wineAudioLatencyMs, compatibility.wineAudioLatencyMs);
        assert.deepStrictEqual(updated.players, progress.players);
        assert.strictEqual(await fs.readFile(setup, "utf8"), installer);
        assert(!await fs.pathExists(path.join(game, "disc", "old.bin")));
        assert.strictEqual(await fs.readFile(path.join(game, "saves", "one"), "utf8"), "level 5");
        assert.strictEqual(await fs.readFile(installed, "utf8"), "installed game");
        assert.strictEqual((await gameLaunch({...updated, rom: "missing.exe"})).location, setup);

        windowsDisc.serial = "2468ace0";
        fail = true;
        await replaceWindows(game);
        fail = false;
        const retry = await fs.readJson(gameInfo);
        assert.deepStrictEqual(retry.disc, updated.disc);
        assert.strictEqual(retry.wineUseDesktopSize, compatibility.wineUseDesktopSize);
        assert.strictEqual(retry.wineAudioLatencyMs, compatibility.wineAudioLatencyMs);
        await replaceWindows(game);
        const different = await fs.readJson(gameInfo);
        assert.strictEqual(different.rom, "disc/Setup.exe");
        assert(!different.installer);
        assert.strictEqual(different.disc.serial, windowsDisc.serial);
        assert.strictEqual(different.wineUseDesktopSize, undefined);
        assert.strictEqual(different.wineAudioLatencyMs, undefined);
        assert.strictEqual(await fs.readFile(installed, "utf8"), "installed game");
        assert.deepStrictEqual(different.players, progress.players);

        const unrelated = path.join(root, "pc", "Other");
        await fs.outputFile(path.join(unrelated, "disc", "important.txt"), "not a copied disc");
        await fs.writeFile(path.join(unrelated, "Other.exe"), "other game");
        await fs.writeJson(path.join(unrelated, "metadata.json"), {rom: "Other.exe"});
        await replaceWindows(unrelated);
        const other = await fs.readJson(path.join(unrelated, "metadata.json"));
        assert.strictEqual(other.status, undefined);
        assert.strictEqual(other.rom, "Other.exe");
        assert.strictEqual(await fs.readFile(path.join(unrelated, "Other.exe"), "utf8"), "other game");
        assert.deepStrictEqual(await fs.readdir(path.join(unrelated, "disc")), ["important.txt"]);
        assert.strictEqual(await fs.readFile(path.join(unrelated, "disc", "important.txt"), "utf8"), "not a copied disc");

        const directory = path.join(root, "pc", "Interrupted");
        const starting = discImports.start("pc", selection, directory);
        await discImports.shutdown();
        await starting;
        assert.deepStrictEqual(await fs.readdir(directory), ["metadata.json"]);
        assert.match((await fs.readJson(path.join(directory, "metadata.json"))).discError, /interrupted/);
        await assert.rejects(discImports.start("pc", selection, directory), /interrupted/);
        console.log("Disc routes, validation, staging, replacement and job lifecycle passed.");
    } finally {
        server.close();
        await discImports.shutdown();
        await fs.remove(root);
    }
}

run().catch(err => { console.error(err); process.exitCode = 1; });
