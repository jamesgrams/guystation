"use strict";

const assert = require("assert");
const fs = require("fs-extra");
const os = require("os");
const path = require("path");
const {pipeline} = require("stream");
const vm = require("vm");
const execFile = require("util").promisify(require("child_process").execFile);
const {isBinaryFile} = require("isbinaryfile");

// Load the real upload helpers without starting a station or opening a browser.
const source = fs.readFileSync(path.join(__dirname, "../src/index.js"), "utf8");

// Browsers put UTF-8 bytes in the multipart filename without a charset.
async function checkUpload(root) {
    const app = require("express")();
    const upload = vm.runInNewContext(source.match(/^const upload = (multer\(.*\));$/m)[1],
        {multer: options => require("multer")({...options, dest: root})});
    app.all("/game", upload.single("file"), (req, res) => res.json({
        game: req.body.game, originalname: req.file.originalname, size: req.file.size
    }));
    const server = app.listen(0, "127.0.0.1");
    try {
        await new Promise(resolve => server.once("listening", resolve));
        const data = Buffer.from('--gs\r\nContent-Disposition: form-data; name="game"\r\n\r\nPokémon\r\n' +
            '--gs\r\nContent-Disposition: form-data; name="file"; filename="Pokémon 🐶.gba"\r\n' +
            'Content-Type: application/octet-stream\r\n\r\nabc\r\n--gs--\r\n');
        for (const method of ["POST", "PUT"]) {
            const response = await require("axios")({method, url: "http://127.0.0.1:" + server.address().port + "/game",
                data, headers: {"Content-Type": "multipart/form-data; boundary=gs"}, proxy: false});
            assert.deepStrictEqual(response.data, {game: "Pokémon", originalname: "Pokémon 🐶.gba", size: 3});
        }
    } finally { server.close(); }
}

const ctx = vm.createContext({
    fs, fsExtra: fs, path, os: {}, urlLib: require("url"), execFile, isBinaryFile, console, setTimeout,
    IP_TRIES: 3, IP_WAIT: 1, SYSTEM_PS1: "ps1", MEDIA: "media",
    SYSTEM_PC: "pc", SYSTEM_DOS: "dos", METADATA_FILENAME: "metadata.json", SAVES_DIR: "saves",
    pcUnpacking: false, COVER_FILENAME: "cover.jpg", ERROR_MESSAGES: {invalidFileName: "Invalid filename"}
});
for( const name of ["getIp", "isInvalidFileName", "shouldNotExtract", "saveUploadedRom",
    "downloadRomBackground", "unpackGetLargestFile"] ) {
    vm.runInContext(source.match(new RegExp("^(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], ctx);
}

async function check() {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "gs-archive-test-"));
    const game = path.join(root, "PC Game");
    const tmp = path.join(root, "scratch");
    ctx.os.tmpdir = () => tmp;
    ctx.generateGameDir = () => game;
    ctx.generateRomLocation = (system, name, file) => path.join(game, file);
    const metadata = {};
    ctx.updateGameMetaData = async (system, name, parents, changes) => Object.assign(metadata, changes);
    const binary = size => Buffer.alloc(size, 0);
    const archive = path.join(root, "archive upload's (1)");
    async function zip(files) {
        const folder = await fs.mkdtemp(path.join(root, "contents-"));
        for( const [file, contents] of Object.entries(files) ) await fs.outputFile(path.join(folder, file), contents);
        await execFile("python3", ["-m", "zipfile", "-c", archive, ...await fs.readdir(folder)], {cwd: folder});
    }
    async function upload(name) {
        assert.strictEqual(await ctx.saveUploadedRom({originalname: name, path: archive}, "dos", "Game", []), false);
        for( let i = 0; ctx.pcUnpacking && i < 500; i++ ) await new Promise(resolve => setTimeout(resolve, 10));
        assert(!ctx.pcUnpacking, "Unpacking did not complete");
        assert.deepStrictEqual(await fs.readdir(tmp), []);
    }
    async function download(system, name) {
        ctx.DOWNLOAD_ROM_PREFIX = path.join(tmp, "download-");
        ctx.miniget = () => fs.createReadStream(archive);
        let finished;
        ctx.pipeline = (source, target, done) => {
            finished = new Promise(resolve => pipeline(source, target, error => resolve(done(error))));
        };
        await ctx.downloadRomBackground("https://example.com/" + name, system, "Game", []);
        await finished;
        assert.deepStrictEqual(await fs.readdir(tmp), []);
    }
    try {
        await checkUpload(root);
        await fs.ensureDir(tmp);
        await fs.ensureDir(game);
        await fs.writeFile(archive, binary(257));
        await upload("Plain.com");
        assert.strictEqual(metadata.rom, "Plain.com");
        assert.deepStrictEqual(await fs.readFile(path.join(game, metadata.rom)), binary(257));

        // The wrapper directories and their only file may all have the same name.
        await zip({"Same.gba/Same.gba/Same.gba": binary(307)});
        await download("gba", "download.zip");
        assert.strictEqual(metadata.rom, "Same.gba");
        assert.deepStrictEqual(await fs.readFile(path.join(game, metadata.rom)), binary(307));
        await download("ps1", "PS1.zip");
        assert.strictEqual(metadata.rom, "PS1.zip");
        assert.deepStrictEqual(await fs.readFile(path.join(game, metadata.rom)), await fs.readFile(archive));

        await zip({"Pack/Large.nes": binary(1234), "Pack/Small.nes": binary(36),
            "Pack/readme.txt": "Text only".repeat(600), "Pack/cover.jpg": binary(1500)});
        const result = await ctx.unpackGetLargestFile(archive);
        assert.strictEqual(result.filename, "Large.nes");
        assert.deepStrictEqual([...result.candidates].sort(), ["Large.nes", "Small.nes"]);
        assert.deepStrictEqual(await fs.readFile(archive), binary(1234));

        await zip({"Game/Play.exe": binary(231), "Game/Setup.MSI": binary(702),
            "Game/Music/song.bin": binary(3000), "Game/Data.bin": binary(801),
            "Game/metadata.json": "other", "Game/saves/default/saved.bin": "other"});
        await fs.outputFile(path.join(game, "saves/default/saved.bin"), "keep");
        await fs.writeFile(path.join(game, "metadata.json"), "keep");
        await upload("My Game.zip");
        assert.strictEqual(metadata.rom, "Setup.MSI");
        assert.deepStrictEqual([...metadata.romCandidates].sort(), ["Play.exe", "Setup.MSI"]);
        assert.strictEqual(await fs.pathExists(path.join(game, "My Game.zip")), false);
        assert.deepStrictEqual(await fs.readFile(path.join(game, "Music/song.bin")), binary(3000));
        assert.strictEqual(await fs.readFile(path.join(game, "metadata.json"), "utf8"), "keep");
        assert.strictEqual(await fs.readFile(path.join(game, "saves/default/saved.bin"), "utf8"), "keep");

        await zip({"notes.txt": "No installer here"});
        const original = await fs.readFile(archive);
        await download("pc", "NoSetup.zip");
        assert.strictEqual(metadata.rom, "NoSetup.zip");
        assert.deepStrictEqual(await fs.readFile(path.join(game, metadata.rom)), original);
        await upload("Notes.zip");
        assert.strictEqual(metadata.rom, "Notes.zip");
        assert.deepStrictEqual(await fs.readFile(path.join(game, metadata.rom)), original);
    } finally {
        await fs.remove(root);
    }

    let polls = 0;
    ctx.os.networkInterfaces = () => ({
        lo: [{address: "127.0.0.1", family: "IPv4", internal: true}],
        eth0: [{address: "::1", family: "IPv6"}, ...(++polls === 2 ? [{address: "192.0.2.1", family: 4}] : [])]
    });
    assert.strictEqual(await ctx.getIp(), "192.0.2.1");
    assert.strictEqual(await ctx.getIp(), "");
    ctx.os.networkInterfaces = () => ({wlan0: [{address: "192.0.2.2", family: "IPv4", internal: false}]});
    assert.strictEqual(await ctx.getIp(), "192.0.2.2");
    console.log("ROM archive and station address checks passed");
}

check().catch(error => { console.error(error); process.exitCode = 1; });
