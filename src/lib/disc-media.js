"use strict";

const {spawn} = require("child_process");
const fs = require("fs").promises;
const crypto = require("crypto");

const audioError = "Could not read this audio CD. Check the disc and try again.";
const dvdError = "Could not read this DVD. Use an unprotected DVD-Video disc.";
const cancelled = "Disc import cancelled.";

// Run the tool directly. Audio CD reads pipe PCM to ffmpeg so even a whole
// concert on one track needs no temporary WAV file. Reap both processes on
// failure or cancellation before the caller can discard the staging directory.
function run(program, args, {message, signal, timeout = 45000, stderr, consume, encode}) {
    return new Promise((resolve, reject) => {
        if (signal && signal.aborted) return reject(new Error(cancelled));
        const children = new Set();
        let failure, result = "";
        const abort = () => stop(cancelled);
        const timer = setTimeout(() => stop("The disc drive timed out. Check the disc and try again."), timeout);
        if (signal) signal.on("abort", abort);
        function stop(reason) {
            if (!failure) failure = new Error(reason);
            for (const child of children) child.kill("SIGKILL");
        }
        function start(name, params, stdio) {
            const child = spawn(name, params, {stdio, env: {...process.env, LC_ALL: "C"}});
            children.add(child);
            child.once("error", error => stop(error.code === "ENOENT" ?
                name + " is missing. Run GuyStation setup on the server." : message));
            child.once("close", code => {
                children.delete(child);
                if (code !== 0) stop(message);
                if (children.size) return;
                clearTimeout(timer);
                if (signal) signal.removeListener("abort", abort);
                if (failure) reject(failure);
                else resolve(result);
            });
            return child;
        }
        const reader = start(program, args, ["ignore", "pipe", stderr ? "pipe" : "ignore"]);
        if (encode) {
            const writer = start("ffmpeg", encode, ["pipe", "ignore", "ignore"]);
            writer.stdin.on("error", () => stop(message));
            reader.stdout.pipe(writer.stdin);
        }
        function read(data) {
            if (failure) return;
            if (consume) {
                try { consume(data); } catch (_) { stop(message); }
            }
            else if (result.length + data.length > 1024 * 1024) stop(message);
            else result += data;
        }
        reader.stdout.on("data", read);
        if (stderr) reader.stderr.on("data", read);
    });
}

async function scanMedia(device, kind, signal) {
    let label, fingerprint;
    const tracks = [];
    if (kind === "audio") {
        // -Q reports audio tracks only, on stderr. Keep the physical numbers
        // so a mixed-mode disc's first data track doesn't offset the selection.
        const toc = await run("cdparanoia", ["-d", device, "-Q"], {message: audioError, signal, stderr: true});
        const offsets = [];
        for (const line of toc.split(/\r?\n/)) {
            const row = /^\s*(\d{1,2})\.\s+(\d+)\s+\[\d+:\d+\.\d+\]\s+(-?\d+)\s+\[/.exec(line);
            if (!row) continue;
            const [, number, sectors, offset] = row.map(Number);
            offsets.push([number, sectors, offset]);
            if (number && sectors > 0) tracks.push({number, title: "Track " + number, seconds: sectors / 75});
        }
        if (!tracks.length) throw new Error(audioError);
        label = "Audio CD";
        fingerprint = JSON.stringify(offsets);
    } else if (kind === "dvd") {
        const xml = await run("lsdvd", ["-Ox", "-a", device], {message: dvdError, signal});
        const title = /<title>([^<]*)<\/title>/.exec(xml);
        label = title && title[1].replace(/_/g, " ").trim() || "DVD";
        for (const block of xml.match(/<track>[\s\S]*?<\/track>/g) || []) {
            const data = /<ix>(\d{1,2})<\/ix>\s*<length>([\d.]+)<\/length>/.exec(block);
            if (!data || !Number(data[1]) || !(Number(data[2]) > 0)) continue;
            tracks.push({number: Number(data[1]), title: "Title " + Number(data[1]),
                seconds: Number(data[2]), hasAudio: block.includes("<audio>")});
        }
        if (!tracks.length) throw new Error(dvdError);
        fingerprint = xml;
    } else throw new Error("Choose an audio CD or DVD.");
    return {label, tracks, fingerprint: crypto.createHash("sha256").update(fingerprint).digest("hex")};
}

async function verifyMedia(output, kind, track, signal) {
    const message = "The selected disc track was incomplete. Check the disc and try again.";
    const raw = await run("ffprobe", ["-v", "error", "-protocol_whitelist", "file", "-show_entries",
        "stream=codec_name,duration", "-of", "json", output], {message, signal, timeout: 30000});
    let streams;
    try { streams = JSON.parse(raw).streams; } catch (_) { throw new Error(message); }
    const audio = kind === "audio";
    const stream = Array.isArray(streams) && streams.find(s => s.codec_name === (audio ? "flac" : "h264"));
    // DVD navigation and encoded video can differ by a few frames. Some
    // readers report success even after they stop at an unreadable sector.
    const tolerance = audio ? 0.001 : Math.max(0.5, Math.min(10, track.seconds * 0.01));
    if (!stream || !(Number(stream.duration) > 0) || Math.abs(Number(stream.duration) - track.seconds) > tolerance ||
        (!audio && track.hasAudio && !streams.some(s => s.codec_name === "aac"))) throw new Error(message);
}

async function readMedia({device, kind, track, output, progress = () => {}, signal}) {
    if (!track || !Number.isInteger(track.number) || track.number < 1 || track.number > 99 ||
        !Number.isFinite(track.seconds) || track.seconds <= 0) throw new Error("Choose a valid disc track.");
    if (kind !== "audio" && kind !== "dvd") throw new Error("Choose an audio CD or DVD.");
    if (signal && signal.aborted) throw new Error(cancelled);
    // The caller provides a private staging directory. Never let an error
    // during validation remove a previous result in a reused workspace.
    const occupied = await fs.lstat(output).catch(error => {
        if (error.code !== "ENOENT") throw new Error("Could not access the disc import folder.");
    });
    if (occupied) throw new Error("The disc import file already exists.");
    let last = -1;
    function report(value) {
        const percent = Math.min(99, Math.floor(value));
        if (percent <= last) return;
        last = percent;
        progress(percent);
    }
    report(0);
    try {
        if (kind === "audio") {
            // CD-DA has 75 sectors per second and 2,352 bytes per sector.
            const expected = Math.round(track.seconds * 75) * 2352;
            let bytes = 0;
            await run("cdparanoia", ["-d", device, "-q", "-X", "-r", String(track.number), "-"], {
                message: audioError, signal, timeout: 2 * 60 * 60 * 1000,
                consume(chunk) { bytes += chunk.length; report(100 * bytes / expected); },
                encode: ["-nostdin", "-v", "error", "-n", "-f", "s16le", "-ar", "44100", "-ac", "2",
                    "-i", "pipe:0", "-c:a", "flac", "-f", "flac", output]
            });
            if (bytes !== expected) throw new Error(audioError);
        } else {
            // Use the same DVD title numbering as lsdvd and include short
            // extras that HandBrake would otherwise drop during its scan.
            let tail = "";
            await run("HandBrakeCLI", ["--no-dvdnav", "-i", device, "-t", String(track.number),
                "--min-duration", "0", "-o", output, "-f", "av_mp4", "-e", "x264", "--encoder-preset",
                "veryfast", "-q", "20", "-E", "av_aac", "-O"], {
                message: dvdError, signal, timeout: 12 * 60 * 60 * 1000,
                consume(chunk) {
                    const text = tail + chunk;
                    const matches = text.match(/\d+(?:\.\d+)?\s*%/g);
                    if (matches) report(parseFloat(matches[matches.length - 1]));
                    tail = text.slice(-16);
                }
            });
        }
        await verifyMedia(output, kind, track, signal);
        progress(100);
    } catch (error) {
        await fs.unlink(output).catch(() => {});
        throw error;
    }
}

module.exports = {scanMedia, readMedia};
