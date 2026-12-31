"use strict";

const assert = require("assert");
const fs = require("fs-extra");
const http = require("http");
const path = require("path");
const vm = require("vm");
const os = require("os");
const {promisify} = require("util");
const execFile = promisify(require("child_process").execFile);
const {readMetadataFile, updateMetadataFile} = require("../src/lib/game-files");
const {downloadUrl, downloadFile} = require("../src/lib/game-download");
const {isYoutubeUrl} = require("../src/lib/youtube-download");
const source = fs.readFileSync(path.join(__dirname, "../src/index.js"), "utf8");

// Exercise the real Add/Update, transport, archive and publication paths. Only
// the YouTube service, menu refresh and emulator-specific side effects are fake.
async function run() {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "gs-download-test-"));
    const stage = path.join(root, "stage");
    const bytes = Buffer.alloc(50000, 12);
    const server = http.createServer((req, res) => {
        const pathname = req.url.split("?")[0];
        if (pathname === "/hang") return;
        if (pathname === "/cancel") {
            res.writeHead(200, {"Content-Length": 40000});
            res.write("partial");
            return setTimeout(() => res.destroy(), 15);
        }
        if (pathname === "/missing") return res.writeHead(404).end("Missing");
        if (pathname === "/loop") return res.writeHead(302, {Location: "/loop"}).end();
        if (pathname === "/login") return res.end("  <!DOCTYPE html><html>Log in");
        if (pathname === "/empty") return res.end();
        if (pathname === "/redirect") return res.writeHead(307, {Location: "/directory/Foo%20Bar.mp4?sig=abc"}).end();
        if (pathname === "/zip") return res.end(fs.readFileSync(path.join(root, "fixture.zip")));
        if (pathname === "/broken.zip") return res.end("Not an archive");
        if (pathname === "/bad") return res.writeHead(200, {"Content-Type": "text/html; charset=UTF-8"}).end("Login");
        if (pathname === "/file") res.setHeader("Content-Disposition", "attachment; filename*=UTF-8''..%2FCl%C3%ADp.mp4");
        if (pathname === "/missing-size") {
            res.setHeader("Content-Type", "video/webm");
            res.write(bytes.slice(0, 50));
            return res.end(bytes.slice(50));
        }
        res.setHeader("Content-Length", bytes.length);
        res.write(bytes.slice(0, 12500));
        setTimeout(() => res.end(bytes.slice(12500)), 50);
    });
    try {
        await fs.ensureDir(stage);
        await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
        const base = "http://127.0.0.1:" + server.address().port;
        for (const invalid of ["ftp://example.invalid", "file:///tmp/game", "http://host:bad", "not a link"]) {
            assert.strictEqual(downloadUrl(invalid), undefined);
        }
        for (const url of ["/hang", "/cancel", "/loop", "/missing", "/empty", "/login", "/bad"]) {
            await assert.rejects(downloadFile(base + url, root, () => {}, 250), undefined, url);
            await fs.remove(path.join(root, "download"));
        }

        const dir = (system, game, parents = []) => path.join(root, system, ...parents, game);
        const meta = (...args) => path.join(dir(...args), "metadata.json");
        const systems = {media: {games: {}}, gba: {games: {}}};
        const downloads = [];
        let youtube = 0;
        const ctx = vm.createContext({
            Buffer, console: {warn() {}}, path, os: {tmpdir: () => stage}, fs, fsExtra: fs, execFile,
            setTimeout, requestLocked: false, REQUEST_LOCKED_CHECK_TIME: 5, SEPARATOR: "/",
            isBinaryFile: require("isbinaryfile").isBinaryFile,
            MEDIA: "media", BROWSER: "browser", SYSTEM_PC: "pc", SYSTEM_DOS: "dos", SYSTEM_PS1: "ps1",
            STATUS_DOWNLOADING: "downloading", STATUS_ROM_FAILED: "failed", STRING_TYPE: "string",
            SAVES_DIR: "saves", METADATA_FILENAME: "metadata.json", COVER_FILENAME: "cover.jpg",
            ERROR_MESSAGES: {invalidUrl: "invalid", downloadRomError: "failed", invalidFileName: "reserved",
                romNotYetDownloaded: "pending"},
            systemsDict: systems, generateGameDir: dir, generateGameMetaDataLocation: meta, readMetadataFile,
            updateGameMetaData: (s, g, p, changes) => updateMetadataFile(meta(s, g, p), changes),
            getData: async () => {
                for (const [system, shelf] of Object.entries(systems)) {
                    shelf.games = {};
                    for (const game of await fs.readdir(path.join(root, system))) {
                        shelf.games[game] = {game, ...await readMetadataFile(meta(system, game))};
                    }
                }
            },
            isInvalidName: () => false, isBeingPlayed: () => false, hasSymlinksBeingPlayed: () => false,
            updateNandSymlinks: async () => {}, updatePlaylistSymlinksToItem: async () => {},
            getNandPath: async () => "", changeSave: async () => {}, fetchGameData: () => {},
            isYoutubeUrl, downloadUrl, downloadFile, downloadYoutube: async (url, folder, progress) => {
                assert(url.startsWith("https://youtu.be/"));
                ++youtube;
                progress(70);
                progress(20);
                const file = path.join(folder, "movie.mp4");
                await fs.writeFile(file, bytes);
                return {path: file, originalname: "movie.mp4"};
            }
        });
        for (const name of ["addGame", "updateGame", "deleteGame", "getGameDictEntry", "isInvalidGame", "isBrowserOrClone",
            "generateRomLocation", "hasPendingDownload", "downloadRom", "downloadRomBackground", "removeReplacedRom",
            "isInvalidFileName", "saveUploadedRom", "gameArchiveType", "unpackGetLargestFile"]) {
            vm.runInContext(source.match(new RegExp("^(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], ctx);
        }
        const background = ctx.downloadRomBackground;
        ctx.downloadRomBackground = (...args) => {
            const pending = background(...args);
            downloads.push(pending);
            return pending;
        };
        for (const key of Object.keys(systems)) await fs.ensureDir(path.join(root, key));
        const finish = async () => {
            await Promise.all(downloads.splice(0));
            assert.strictEqual(ctx.requestLocked, false);
            assert.deepStrictEqual(await fs.readdir(stage), []);
        };
        assert.strictEqual(await ctx.addGame("media", "Invalid", "file:///tmp/no"), "invalid");
        assert(!await fs.pathExists(dir("media", "Invalid")));
        ctx.requestLocked = true;
        for (const [name, link] of [["Movie", "https://youtu.be/aBcd-12_t34?tracking=test"],
            ["File", base + "/file?key=test"], ["Redirect", base + "/redirect"],
            ["No Length", base + "/missing-size"], ["Broken", base + "/cancel"]]) {
            assert.strictEqual(await ctx.addGame("media", name, link), false);
        }
        await new Promise(resolve => setTimeout(resolve, 100));
        assert.strictEqual((await readMetadataFile(meta("media", "Movie"))).percent, 70);
        assert.strictEqual((await readMetadataFile(meta("media", "File"))).percent, 99);
        assert(ctx.hasPendingDownload({isFolder: true, games: systems.media.games}));
        ctx.requestLocked = false;
        await finish();
        assert.strictEqual(youtube, 1);
        for (const [name, rom] of [["Movie", "movie.mp4"], ["File", "Clíp.mp4"], ["Redirect", "Foo Bar.mp4"],
            ["No Length", "missing-size.webm"]]) {
            assert.deepStrictEqual(await readMetadataFile(meta("media", name)), {rom});
            assert.deepStrictEqual(await fs.readFile(path.join(dir("media", name), rom)), bytes);
        }
        assert.deepStrictEqual(await readMetadataFile(meta("media", "Broken")), {status: "failed"});
        // Retrying a failed disc import with a URL starts an ordinary download.
        // Deleting it before publication would leave a transfer with no owner.
        await updateMetadataFile(meta("media", "Broken"), {discImport: "old", discError: "Unreadable CD"});
        await ctx.getData();
        ctx.requestLocked = true;
        try {
            assert.strictEqual(await ctx.updateGame("media", "Broken", [], "media", "", base + "/missing", []), false);
            assert.strictEqual(await ctx.deleteGame("media", "Broken", []), "pending");
            const pending = await readMetadataFile(meta("media", "Broken"));
            assert.strictEqual(pending.status, "downloading");
            assert(!pending.discImport && !pending.discError);
        } finally {
            ctx.requestLocked = false;
            await finish();
        }
        assert.deepStrictEqual(await readMetadataFile(meta("media", "Broken")), {status: "failed"});
        const replace = (file, name = "") => ctx.updateGame("media", "Movie", [], "media", name, file, []);
        for (const route of ["/cancel", "/login", "/broken.zip", "/missing"]) {
            assert.strictEqual(await replace(base + route), false);
            await finish();
            assert.deepStrictEqual(await readMetadataFile(meta("media", "Movie")), {rom: "movie.mp4"});
            assert.deepStrictEqual(await fs.readFile(path.join(dir("media", "Movie"), "movie.mp4")), bytes);
        }
        assert.strictEqual(await replace(base + "/file", "Renamed"), false);
        await finish();
        assert.deepStrictEqual((await fs.readdir(dir("media", "Renamed"))).sort(), ["Clíp.mp4", "metadata.json"]);
        const external = path.join(root, "External.mp4");
        await fs.writeFile(external, "external");
        assert.strictEqual(await ctx.updateGame("media", "Renamed", [], "media", "", external, []), false);
        assert.strictEqual(await ctx.updateGame("media", "Renamed", [], "media", "", base + "/redirect", []), false);
        await finish();
        assert.strictEqual(await fs.readFile(external, "utf8"), "external");

        await fs.outputFile(path.join(root, "folder", "inside.gba"), bytes);
        await execFile("python3", ["-m", "zipfile", "-c", "fixture.zip", "folder"], {cwd: root});
        assert.strictEqual(await ctx.addGame("gba", "Zip", base + "/zip"), false);
        await finish();
        assert.deepStrictEqual(await readMetadataFile(meta("gba", "Zip")), {rom: "inside.gba"});
        assert.deepStrictEqual(await fs.readFile(path.join(dir("gba", "Zip"), "inside.gba")), bytes);
        console.log("Add Game, concurrent transfers, redirects, failures, updates, ZIPs and Media source privacy passed.");
    } finally {
        server.close();
        await fs.remove(root);
    }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
