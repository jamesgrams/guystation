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
                await fs.outputFile(path.join(directory, "disc", "Setup.exe"), "fixture");
                return {rom: "disc/Setup.exe", romCandidates: ["disc/Setup.exe"], disc: {kind: "windows"}};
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
                await fs.writeFile(output, "complete");
                progress(100);
            }
        }
    });
    const api = vm.createContext({
        app, players, systemsDict, fsExtra: fs, path, discImports, discMessage, console, sambaOn: false,
        SYSTEM_PC: "pc", MEDIA: "media", requestLocked: false, generateGamesDir, generateGameDir,
        ERROR_MESSAGES: {invalidParents: "invalid folder", gameAlreadyExists: "duplicate"},
        getData: async () => {}, shadowLaunch: {protects: () => false},
        writeActionResponse: (req, res, error, result) => res.status(error ? 422 : 200)
            .json(error ? {message: error} : {status: "success", ...result})
    });
    for (const name of ["getGameDictEntry", "addDiscGame", "editGame", "rejectProtectedEdit"]) {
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
        physical = {data: true};
        [disc] = (await scan("pc")).discs;
        waitForImport();
        assert((await add({system: "pc", game: "Game", parents: "[]", disc: JSON.stringify({id: disc.id, track: 1})})).status);
        await published;
        assert.deepStrictEqual(await fs.readJson(path.join(root, "pc", "Game", "metadata.json")),
            {rom: "disc/Setup.exe", romCandidates: ["disc/Setup.exe"], disc: {kind: "windows"}});
        const directory = path.join(root, "pc", "Interrupted");
        const selection = {id: disc.id, track: 1};
        const starting = discImports.start("pc", selection, directory);
        await discImports.shutdown();
        await starting;
        assert.deepStrictEqual(await fs.readdir(directory), ["metadata.json"]);
        assert.match((await fs.readJson(path.join(directory, "metadata.json"))).discError, /interrupted/);
        await assert.rejects(discImports.start("pc", selection, directory), /interrupted/);
        console.log("Disc route, validation, selection, job lifecycle and staging passed.");
    } finally {
        server.close();
        await discImports.shutdown();
        await fs.remove(root);
    }
}

run().catch(err => { console.error(err); process.exitCode = 1; });
