"use strict";

const assert = require("assert");
const {execFileSync} = require("child_process");
const {EventEmitter} = require("events");
const fs = require("fs-extra");
const os = require("os");
const path = require("path");
const {readMedia, scanMedia} = require("../src/lib/disc-media");

function tool(name, args, cwd) {
    return execFileSync(name, args, {cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
        env: {...process.env, VIDEO_FORMAT: "NTSC"}});
}

function checkProgress(values) {
    assert.strictEqual(values[0], 0);
    assert.strictEqual(values[values.length - 1], 100);
    assert(values.every((n, i) => Number.isInteger(n) && (!i || n > values[i - 1])));
}

async function audio(dir) {
    // Replace only the drive reader. Keep ffmpeg, ffprobe, pipe backpressure
    // and the child-process lifecycle real. The first CD track is data.
    const reader = path.join(dir, "cdparanoia");
    fs.writeFileSync(reader, `#!/usr/bin/env node
const assert = require("assert");
const args = process.argv.slice(2);
assert.strictEqual(args[0], "-d");
if (args[2] === "-Q") {
    if (args[1] === "empty") process.exit(0);
    console.error("Table of contents (audio tracks only):");
    console.error("track        length               begin        copy pre ch");
    console.error("  2.      113 [00:01.38]      150 [00:02.00]    no   no  2");
    console.error("  3.      150 [00:02.00]      263 [00:03.38]    no   no  2");
    console.error("TOTAL     263 [00:03.38]    (audio only)");
} else {
    assert.deepStrictEqual(args.slice(2), ["-q", "-X", "-r", "3", "-"]);
    if (args[1] === "stalled") setInterval(() => {}, 2000);
    if (args[1] === "failed") process.exit(1);
    process.stdout.write(Buffer.alloc(2352 * (args[1] === "short" ? 149 : 150)));
}
`, {mode: 0o755});
    const originalPath = process.env.PATH;
    process.env.PATH = dir + path.delimiter + originalPath;
    try {
        const device = "audio device", kind = "audio";
        const {tracks, label, fingerprint} = await scanMedia(device, kind);
        assert.strictEqual(label, "Audio CD");
        assert.deepStrictEqual(tracks, [{number: 2, title: "Track 2", seconds: 113 / 75},
            {number: 3, title: "Track 3", seconds: 2}]);
        assert.strictEqual(fingerprint, (await scanMedia(device, kind)).fingerprint);
        await assert.rejects(scanMedia("empty", kind), /audio CD/);
        const options = {device, kind, track: tracks[1], output: path.join(dir, "selected track.flac")};
        const values = [];
        await readMedia({...options, progress: value => values.push(value)});
        checkProgress(values);
        const streams = JSON.parse(tool("ffprobe", ["-v", "error", "-of", "json", "-show_entries",
            "stream=codec_name,sample_rate,channels,duration", options.output])).streams;
        assert.deepStrictEqual(streams.map(s => [s.codec_name, Number(s.sample_rate), s.channels, Number(s.duration)]),
            [["flac", 44100, 2, 2]]);
        await assert.rejects(readMedia(options), /already exists/);
        assert(fs.statSync(options.output).size);
        const bad = {...options, output: path.join(dir, "failed.flac")};
        for (const device of ["failed", "short"]) {
            await assert.rejects(readMedia({...bad, device}), /audio CD/);
            assert(!fs.existsSync(bad.output));
        }
        await assert.rejects(readMedia({...bad, track: {...bad.track, number: "3"}}), /valid disc track/);
        const signal = new EventEmitter();
        const stalled = readMedia({...bad, device: "stalled", signal});
        setTimeout(() => { signal.aborted = true; signal.emit("abort"); }, 180);
        await assert.rejects(stalled, /cancelled/);
        await assert.rejects(readMedia({...bad, signal}), /cancelled/);
        await assert.rejects(scanMedia(device, kind, signal), /cancelled/);
        await assert.rejects(scanMedia(device, "dvd", signal), /cancelled/);
        assert.strictEqual(signal.listenerCount("abort"), 0);
        assert(!fs.existsSync(bad.output));
    } finally {
        process.env.PATH = originalPath;
    }
}

async function dvd(dir) {
    // Author two short titles locally. The DVD path and output intentionally
    // include spaces, and both titles are below HandBrake's default cutoff.
    for (const number of [1, 2]) {
        const file = number + ".mpg";
        tool("ffmpeg", ["-nostdin", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=720x480:r=30000/1001",
            "-f", "lavfi", "-i", "anullsrc=cl=stereo:r=48000", "-t", String(3 * number),
            "-target", "ntsc-dvd", "-threads", "2", "-aspect", "4:3", file], dir);
        tool("dvdauthor", ["-o", "disc", "-t", file], dir);
    }
    tool("dvdauthor", ["-o", "disc", "-T"], dir);
    const device = path.join(dir, "test disc.iso"), kind = "dvd";
    tool("genisoimage", ["-dvd-video", "-V", "TEST_VIDEO", "-o", device, "disc"], dir);
    const {tracks, label} = await scanMedia(device, kind);
    assert.strictEqual(label, "TEST VIDEO");
    assert.deepStrictEqual(tracks.map(t => [t.title, t.number, Math.round(t.seconds), t.hasAudio]),
        [["Title 1", 1, 3, true], ["Title 2", 2, 6, true]]);
    const output = path.join(dir, "title two.mp4"), values = [];
    await readMedia({device, kind, track: tracks[1], output, progress: value => values.push(value)});
    checkProgress(values);
    const streams = JSON.parse(tool("ffprobe", ["-v", "error", "-of", "json", "-show_entries",
        "stream=codec_name,duration", output])).streams;
    assert.deepStrictEqual(streams.map(s => [s.codec_name, Math.round(s.duration)]), [["h264", 6], ["aac", 6]]);
    const mismatch = path.join(dir, "incomplete.mp4");
    await assert.rejects(readMedia({device, kind, track: {...tracks[0], seconds: 6}, output: mismatch}), /incomplete/);
    assert(!fs.existsSync(mismatch));
}

(async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "guystation-disc-media-"));
    try {
        await audio(dir);
        await dvd(dir);
        console.log("Audio CD and two-title DVD import checks passed.");
    } finally { fs.removeSync(dir); }
})().catch(error => { console.error(error); process.exitCode = 1; });
