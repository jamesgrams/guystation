"use strict";

const assert = require("assert");
const {EventEmitter} = require("events");
const {spawn, execFileSync} = require("child_process");
const fs = require("fs-extra");
const http = require("http");
const os = require("os");
const path = require("path");
const {PassThrough} = require("stream");
const vm = require("vm");

// Never send a real YouTube request from the tests, even on an installed station.
function fixture(spawn, execFile = require("child_process").execFile) {
    const context = vm.createContext({module: {}, URL, process,
        require: name => name === "child_process" ? {spawn, execFile} : require(name)});
    vm.runInContext(fs.readFileSync(require.resolve("../src/lib/youtube-download"), "utf8"), context);
    return context.module.exports;
}

const watch = "https://www.youtube.com/watch?v=aBcd-12_t34";
async function check(dir) {
    let result = 0, output = "", calls = 0, streams = "audio\nvideo\n";
    const {isYoutubeUrl, downloadYoutube} = fixture((command, args, options) => {
        calls++;
        assert.strictEqual(command, "yt-dlp");
        assert.deepStrictEqual([...args.slice(-2)], ["--", watch]);
        assert(args.includes("--no-playlist") && args.includes("--ignore-config"));
        assert.strictEqual(options.cwd, dir);
        const child = new EventEmitter();
        child.stdout = new PassThrough();
        setImmediate(() => {
            child.stdout.end(output);
            child.emit("close", result);
        });
        return child;
    }, (command, args, options, callback) => callback(null, {stdout: streams}));
    for (const url of ["not a URL", "https://notyoutube.com/watch", "https://youtube.com.example.org/",
        "ftp://youtube.com/file.mp4", "https://videos.example.org/youtube.com"]) assert(!isYoutubeUrl(url));
    for (const url of ["https://youtube.com/playlist?list=abc", "https://youtube.com/@user", "https://youtu.be/short",
        "https://user:secret@youtube.com/watch?v=aBcd-12_t34", "https://site.invalid/watch?v=aBcd-12_t34"]) {
        await assert.rejects(downloadYoutube(url, dir));
    }
    assert.strictEqual(calls, 0);
    fs.writeFileSync(path.join(dir, "video.webm"), "fixture");
    output = 'tracks=["v", "a"]\nv: 40.0%\nv:100.0%\na:  5.1%\na:  1.0%\na:100.0%\nready=webm\n';
    for (const url of [watch + "&list=abc&tracking=x", "https://youtu.be/aBcd-12_t34?si=x",
        "https://m.youtube.com/shorts/aBcd-12_t34", "https://www.youtube-nocookie.com/embed/aBcd-12_t34",
        "https://youtube.com/live/aBcd-12_t34?feature=shared"]) {
        assert(isYoutubeUrl(url));
        const progress = [];
        const file = await downloadYoutube(url, dir, async percent => {
            await new Promise(resolve => setImmediate(resolve));
            progress.push(percent);
        });
        assert.deepStrictEqual(progress, [20, 50, 52, 99]);
        assert.strictEqual(file.originalname, "video.webm");
        assert.strictEqual(file.path, path.join(dir, file.originalname));
    }
    result = 1;
    await assert.rejects(downloadYoutube(watch, dir));
    result = 0;
    for (output of ["", "ready=../other\n", "ready=mp4\n"]) await assert.rejects(downloadYoutube(watch, dir));
    output = "ready=webm\n";
    streams = "video\n";
    await assert.rejects(downloadYoutube(watch, dir), /Incomplete/);
    fs.truncateSync(path.join(dir, "video.webm"));
    await assert.rejects(downloadYoutube(watch, dir));
}

// Exercise the installed standalone tools when available. Replace the URL
// with locally generated input metadata for a silent MP4 and separate AAC.
async function merge(dir, binary) {
    const server = http.createServer((req, res) => {
        const file = path.join(dir, req.url === "/v" ? "v.mp4" : "a.m4a");
        res.setHeader("Content-Length", fs.statSync(file).size);
        fs.createReadStream(file).pipe(res);
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    try {
        execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-f", "lavfi", "-i", "color=s=128x96:r=10",
            "-f", "lavfi", "-i", "anullsrc", "-map", "0:v", "-t", "2", "-c:v", "libx264", "-threads", "1",
            path.join(dir, "v.mp4"), "-map", "1:a", "-t", "2", "-c:a", "aac", path.join(dir, "a.m4a")]);
        const origin = "http://127.0.0.1:" + server.address().port;
        fs.writeJsonSync(path.join(dir, "input.json"), {id: "fixture", title: "Fixture", is_live: false,
            extractor: "fixture", extractor_key: "Fixture", formats: [
                {format_id: "3", url: origin + "/v", ext: "mp4", vcodec: "avc1", acodec: "none"},
                {format_id: "4", url: origin + "/a", ext: "m4a", vcodec: "none", acodec: "mp4a"}
            ]});
        const {downloadYoutube} = fixture((command, args, options) => {
            assert.deepStrictEqual([...args.slice(-2)], ["--", watch]);
            return spawn(binary, [...args.slice(0, -2), "--load-info-json", "input.json"], options);
        });
        const progress = [];
        const file = await downloadYoutube(watch, dir, value => progress.push(value));
        assert.strictEqual(file.originalname, "video.mp4");
        assert(progress.includes(50) && progress.includes(99));
        const streams = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type",
            "-of", "csv=p=0", file.path], {encoding: "utf8"});
        assert.deepStrictEqual(streams.trim().split("\n").sort(), ["audio", "video"]);
    } finally { server.close(); }
}

async function run() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gs-youtube-"));
    try {
        await check(dir);
        const binary = process.env.GS_TEST_YTDLP || "/usr/local/lib/guystation/yt-dlp";
        if (fs.existsSync(binary)) await merge(dir, binary);
        else console.log("Set GS_TEST_YTDLP to a standalone yt-dlp path to also run the local ffmpeg merge.");
        console.log("YouTube URL, progress and completion checks passed.");
    } finally { fs.removeSync(dir); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
