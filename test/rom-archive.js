"use strict";

const assert = require("assert");
const fs = require("fs-extra");
const os = require("os");
const path = require("path");
const {emulatorArguments} = require("../src/lib/game-files");
const vm = require("vm");
const execFile = require("util").promisify(require("child_process").execFile);
const {isBinaryFile} = require("isbinaryfile");

// Load the real upload helpers without starting a station or opening a browser.
const source = fs.readFileSync(path.join(__dirname, "../src/index.js"), "utf8");

// Browsers put UTF-8 bytes in the multipart filename without a charset.
async function checkUpload(root) {
    const app = require("express")();
    app.use(require("express").json());
    const dest = path.join(root, "requests");
    const upload = vm.runInNewContext(source.match(/^const upload = (multer\(.*\));$/m)[1],
        {multer: options => require("multer")({...options, dest})});
    let last;
    async function addGame(system, game, file) {
        last = {game, originalname: file.originalname, size: (await fs.stat(file.path)).size};
    }
    const api = vm.createContext({
        fsExtra: fs, console, requestLocked: false, ERROR_MESSAGES: {invalidFileName: "invalid"},
        addGame, updateGame: (...args) => addGame(...args.slice(3)), getData: async () => {},
        writeActionResponse: (req, res, error) => res.json(error || last),
        writeLockedResponse: (req, res) => res.json("busy")
    });
    vm.runInContext(source.match(/^async function editGame\([^]*?^\}/m)[0], api);
    app.all("/game", upload.single("file"), api.editGame);
    const server = app.listen(0, "127.0.0.1");
    try {
        await new Promise(resolve => server.once("listening", resolve));
        const url = "http://127.0.0.1:" + server.address().port + "/game";
        const data = Buffer.from(["parents", "oldParents", "playlistItems"].map(key =>
            '--gs\r\nContent-Disposition: form-data; name="' + key + '"\r\n\r\n[]\r\n').join("") +
            '--gs\r\nContent-Disposition: form-data; name="game"\r\n\r\nPokémon\r\n' +
            '--gs\r\nContent-Disposition: form-data; name="file"; filename="Pokémon 🐶.gba"\r\n' +
            'Content-Type: application/octet-stream\r\n\r\nabc\r\n--gs--\r\n');
        for (const method of ["POST", "PUT"]) {
            const send = () => require("axios")({method, url, data,
                headers: {"Content-Type": "multipart/form-data; boundary=gs"}, proxy: false});
            const response = await send();
            assert.deepStrictEqual(response.data, {game: "Pokémon", originalname: "Pokémon 🐶.gba", size: 3});
            api.requestLocked = true;
            assert.strictEqual((await send()).data, "busy");
            assert(api.requestLocked, "A rejected upload released someone else’s lock");
            api.requestLocked = false;
            const marker = path.join(root, "not-an-upload");
            await fs.writeFile(marker, "keep");
            const invalid = await require("axios")({method, url, proxy: false,
                data: {file: {path: marker, originalname: "fake.zip"}}});
            assert.strictEqual(invalid.data, "invalid");
            assert.strictEqual(await fs.readFile(marker, "utf8"), "keep");
            assert.deepStrictEqual(await fs.readdir(dest), []);
        }
    } finally { server.close(); }
}

const ctx = vm.createContext({
    fs, fsExtra: fs, path, os: {}, Buffer, execFile, isBinaryFile, console, setTimeout,
    IP_TRIES: 3, IP_WAIT: 1, SYSTEM_PS1: "ps1", MEDIA: "media",
    SYSTEM_PC: "pc", SYSTEM_DOS: "dos", METADATA_FILENAME: "metadata.json", SAVES_DIR: "saves",
    COVER_FILENAME: "cover.jpg", ERROR_MESSAGES: {invalidFileName: "Invalid filename"}
});
for( const name of ["getIp", "isInvalidFileName", "gameArchiveType", "saveUploadedRom", "unpackGetLargestFile"] ) {
    vm.runInContext(source.match(new RegExp("^(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], ctx);
}

async function check() {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "gs-archive-test-"));
    const game = path.join(root, "PC Game");
    ctx.generateGameDir = () => game;
    const metadata = {};
    ctx.updateGameMetaData = async (system, name, parents, changes) => Object.assign(metadata, changes);
    const binary = size => Buffer.alloc(size, 0);
    const archive = path.join(root, "archive upload's (1)");
    async function zip(files) {
        const folder = await fs.mkdtemp(path.join(root, "contents-"));
        for( const [file, contents] of Object.entries(files) ) await fs.outputFile(path.join(folder, file), contents);
        await execFile("python3", ["-m", "zipfile", "-c", archive, ...await fs.readdir(folder)], {cwd: folder});
    }
    // Both uploads and the HTTP downloader hand this helper a staged file.
    async function upload(system, name, error, destination) {
        const file = {originalname: name, path: archive, size: (await fs.stat(archive)).size};
        const result = await ctx.saveUploadedRom(file, system, "Game", [], destination);
        if( error ) assert.match(result, error);
        else assert.strictEqual(result, false);
        await fs.remove(archive); // The route or download job owns the staged input.
        assert(!(await fs.readdir(game)).some(name => name.startsWith(".guystation-upload-")));
    }
    try {
        await checkUpload(root);
        await fs.ensureDir(game);
        await fs.writeFile(archive, binary(257));
        await upload("dos", "Plain.com");
        assert.strictEqual(metadata.rom, "Plain.com");
        assert.deepStrictEqual(await fs.readFile(path.join(game, metadata.rom)), binary(257));

        // The wrapper directories and their only file may all have the same name.
        await zip({"Same.gba/Same.gba/Same.gba": binary(307)});
        await upload("gba", "download.zip");
        assert.strictEqual(metadata.rom, "Same.gba");
        assert.deepStrictEqual(await fs.readFile(path.join(game, metadata.rom)), binary(307));
        await zip({"Disc/game.cue": 'FILE "track.bin" BINARY', "Disc/track.bin": binary(3048)});
        const disc = await fs.readFile(archive);
        await upload("ps1", "PS1.zip");
        assert.strictEqual(metadata.rom, "PS1.zip");
        assert.deepStrictEqual(await fs.readFile(path.join(game, metadata.rom)), disc);

        await zip({"Pack/Large.nes": binary(1234), "Pack/Small.nes": binary(36),
            "readme.txt": "Text only".repeat(600), "Pack/manual.pdf": binary(4096),
            "__MACOSX/Pack/._Large.nes": binary(4321), "Pack/cover.jpg": binary(1500)});
        await upload("nes", "download");
        assert.strictEqual(metadata.rom, "Large.nes");
        assert.deepStrictEqual(await fs.readFile(path.join(game, metadata.rom)), binary(1234));
        assert(!await fs.pathExists(path.join(game, "Pack")));
        await zip({"Mario.nes": binary(1024), "Mario.gba": binary(128)});
        await upload("nes", "Move.zip", null, "gba");
        assert.strictEqual(metadata.rom, "Mario.gba");

        await zip({"Game/Play.exe": binary(231), "Game/Setup.MSI": binary(702),
            "Game/Music/song.bin": binary(3000), "Game/Data.bin": binary(801),
            "Game/metadata.json": "other", "Game/saves/default/saved.bin": "other"});
        await fs.outputFile(path.join(game, "saves/default/saved.bin"), "keep");
        await fs.writeFile(path.join(game, "metadata.json"), "keep");
        await upload("pc", "My Game.zip");
        assert.strictEqual(metadata.rom, "Setup.MSI");
        assert.deepStrictEqual([...metadata.romCandidates].sort(), ["Play.exe", "Setup.MSI"]);
        assert.strictEqual(await fs.pathExists(path.join(game, "My Game.zip")), false);
        assert.deepStrictEqual(await fs.readFile(path.join(game, "Music/song.bin")), binary(3000));
        assert.strictEqual(await fs.readFile(path.join(game, "metadata.json"), "utf8"), "keep");
        assert.strictEqual(await fs.readFile(path.join(game, "saves/default/saved.bin"), "utf8"), "keep");

        await zip({"ReadMe.txt": "Start in Install", "Install/Program Files/Setup.EXE": binary(948),
            "Install/Program Files/DISK2.CAB": binary(2401), "Tools/Check.exe": binary(100)});
        await upload("pc", "Many.ZIP");
        assert.strictEqual(metadata.rom, "Install/Program Files/Setup.EXE");
        assert.deepStrictEqual([...metadata.romCandidates].sort(), ["Install/Program Files/Setup.EXE", "Tools/Check.exe"]);
        assert.deepStrictEqual(await fs.readFile(path.join(game, "Install/Program Files/DISK2.CAB")), binary(2401));

        await zip({"Readme.txt": "Test", "DOS/Game/START.BAT": "@echo off\r\nGAME.COM\r\n",
            "DOS/Game/GAME.COM": binary(800), "DOS/Game/DATA.BIN": binary(2001)});
        await upload("dos", "Dos.zip");
        assert.strictEqual(metadata.rom, "DOS/Game/GAME.COM");
        assert.deepStrictEqual([...metadata.romCandidates].sort(), ["DOS/Game/GAME.COM", "DOS/Game/START.BAT"]);
        const location = path.join(game, metadata.rom);
        const args = emulatorArguments(require("../systems/dos/metadata.json"), {name: metadata.rom, location}, game);
        assert.deepStrictEqual(args, ["-c", 'MOUNT c "' + path.dirname(location) + '"', "-c", "C:", "-c", "GAME.COM"]);

        const previous = {...metadata};
        await zip({"notes.txt": "No installer here"});
        await upload("pc", "NoSetup.zip", /EXE or MSI/);
        await fs.writeFile(archive, "invalid ZIP");
        await upload("dos", "Corrupt.zip", /extract/);
        await execFile("python3", ["-c", "import zipfile,sys\nwith zipfile.ZipFile(sys.argv[1],'w') as z:\n" +
            " z.writestr('Play.exe', b'known contents')", archive]);
        const damaged = await fs.readFile(archive);
        damaged[damaged.indexOf("known contents")] ^= 1;
        await fs.writeFile(archive, damaged);
        await upload("pc", "BadCRC.zip", /extract/);
        await fs.writeFile(archive, binary(120));
        await upload("pc", "../outside.exe", /Invalid filename/);
        await fs.writeFile(archive, "");
        await upload("pc", "Empty.exe", /empty/);
        assert.deepStrictEqual(metadata, previous);
        assert.deepStrictEqual(await fs.readFile(location), binary(800));

        // A partially installed replacement must leave the old files usable.
        await zip({"DOS/Game/GAME.COM": binary(901), "DOS/Game/DATA.BIN": binary(2302), "Extra.txt": "new"});
        const update = ctx.updateGameMetaData;
        ctx.updateGameMetaData = async () => { throw Object.assign(new Error(), {userMessage: "test write failure"}); };
        await upload("dos", "Replace.zip", /test write failure/);
        ctx.updateGameMetaData = update;
        assert.deepStrictEqual(await fs.readFile(location), binary(800));
        assert.deepStrictEqual(await fs.readFile(path.join(game, "DOS/Game/DATA.BIN")), binary(2001));
        assert(!await fs.pathExists(path.join(game, "Extra.txt")));
        metadata.installer = "old.exe";
        metadata.percent = 44;
        metadata.status = "downloading";
        await fs.writeFile(archive, binary(912));
        await upload("pc", "Plain.exe");
        assert.deepStrictEqual(metadata, {rom: "Plain.exe", installer: null, romCandidates: null, percent: null, status: null,
            disc: null, discImport: null, discError: null});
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
