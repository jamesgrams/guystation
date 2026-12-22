const fs = require("fs-extra");
const path = require("path");
const execFile = require("util").promisify(require("child_process").execFile);

const minimumSeconds = 10 * 60;
const cache = new Map();
const day = 24 * 60 * 60 * 1000;
let nextCleanup = 0;

function videoDuration(stream, containerDuration) {
    if (stream.duration && Number.isFinite(Number(stream.duration))) return Number(stream.duration);
    // Matroska commonly reports per-track duration as HH:MM:SS.ns in its tags.
    const tags = stream.tags || {};
    const clock = /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(tags.DURATION || tags.duration || "");
    if (clock) return Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3]);
    return Number(containerDuration);
}

async function probeVideo(filename) {
    // Uppercase V excludes attached artwork, cover art and video thumbnails.
    const {stdout} = await execFile("ffprobe", ["-v", "error", "-protocol_whitelist", "file",
        "-select_streams", "V", "-show_entries", "stream=codec_type,duration:stream_tags=duration:format=duration",
        "-of", "json", "-i", filename], {timeout: 8000, maxBuffer: 256 * 1024});
    const {streams, format} = JSON.parse(stdout);
    return streams.some(stream => {
        const seconds = videoDuration(stream, format && format.duration);
        return stream.codec_type === "video" && Number.isFinite(seconds) && seconds > minimumSeconds;
    });
}

async function eligibleMediaVideo(filename) {
    if (typeof filename !== "string" || !filename) return false;
    filename = path.resolve(filename);
    let stat;
    try { stat = await fs.stat(filename); } catch (error) { return false; }
    if (!stat.isFile() || !stat.size) return false;

    const now = Date.now();
    if (now >= nextCleanup) {
        for (const [key, entry] of cache) if (entry.used < now - day) cache.delete(key);
        nextCleanup = now + day;
    }
    // Playlist aliases and concurrent catalog scans can reference the same physical file.
    const key = stat.ino ? stat.dev + ":" + stat.ino : filename;
    const stamp = [stat.size, stat.mtimeMs, stat.ctimeMs].join(":");
    let entry = cache.get(key);
    if (!entry || entry.stamp !== stamp || now >= entry.retryAt) {
        entry = {stamp, retryAt: Infinity};
        entry.result = probeVideo(filename).catch(() => {
            entry.retryAt = Date.now() + 60000;
            return false;
        });
        cache.set(key, entry);
    }
    entry.used = now;
    return entry.result;
}

module.exports = {eligibleMediaVideo};
