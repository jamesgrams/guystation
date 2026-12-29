const assert = require("assert");
const {EventEmitter} = require("events");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

// Exercise both the initial status write and the final download metadata write.
async function check() {
    const url = "https://www.youtube.com/watch?v=abcdefghijk&tracking=example";
    const writes = [];
    const stream = new EventEmitter();
    let complete;
    let downloaded = false;
    const server = vm.createContext({
        MEDIA: "media", SYSTEM_PC: "pc", SYSTEM_DOS: "dos", SYSTEM_PS1: "ps1",
        DOWNLOAD_ROM_PREFIX: "temp-", STATUS_DOWNLOADING: "downloading",
        fs: {createWriteStream: () => ({})},
        pipeline: (source, target, callback) => { assert.strictEqual(source, stream); complete = callback; },
        fsExtra: {exists: async () => downloaded, rename: async () => {}},
        validUrl: require("valid-url"), shouldNotExtract: () => true,
        generateRomLocation: (system, game, filename) => filename,
        youtubedl: source => { assert.strictEqual(source, url); return stream; },
        updateGameMetaData: async (system, game, parents, fields) => writes.push({...fields})
    });
    const source = fs.readFileSync(path.join(__dirname, "../src/index.js"), "utf8");
    for (const name of ["downloadRom", "downloadRomBackground"]) {
        vm.runInContext(source.match(new RegExp("^async function " + name + "\\([^]*?^\\}", "m"))[0], server);
    }
    assert.strictEqual(await server.downloadRom(url, "media", "Movie", []), false);
    downloaded = true;
    stream.emit("info", {_filename: "movie.mp4"});
    await complete();
    assert.deepStrictEqual(writes, [
        {status: "downloading", percent: 0},
        {rom: "movie.mp4", status: null, percent: null}
    ]);
}

check().catch(error => { console.error(error); process.exitCode = 1; });
