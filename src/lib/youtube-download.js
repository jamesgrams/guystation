"use strict";

const {spawn, execFile} = require("child_process");
const probe = require("util").promisify(execFile);
const fs = require("fs").promises;
const path = require("path");
const readline = require("readline");

function isYoutubeUrl(url) {
    try {
        const {protocol, hostname} = new URL(url);
        return /^https?:$/.test(protocol) && /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/.test(hostname);
    } catch (_) { return false; }
}

// Submit only one canonical video ID. Discard playlist, tracking and redirect
// parameters before starting a download, including on links copied from Share.
function videoUrl(value) {
    const url = new URL(value);
    const parts = url.pathname.split("/");
    let id;
    if (/(^|\.)youtu\.be$/.test(url.hostname)) id = parts[1];
    else if (parts[1] === "watch") id = url.searchParams.get("v");
    else if (["shorts", "embed", "live", "v"].includes(parts[1])) id = parts[2];
    if (!isYoutubeUrl(url) || url.username || url.password || url.port || !id || !/^[a-zA-Z0-9_-]{11}$/.test(id)) {
        throw new Error("Choose a single YouTube video.");
    }
    return "https://www.youtube.com/watch?v=" + id;
}

async function downloadYoutube(url, directory, onPercent = () => {}) {
    // Prefer H.264 + AAC for phones and older players. Each fallback also
    // requires both sound and picture, without converting or dropping a track.
    const formats = [
        "bv[ext=mp4][vcodec^=avc1]+ba[ext=m4a]", "b[ext=mp4]",
        "bv[ext=webm][vcodec^=vp9]+ba[ext=webm]", "b[ext=webm]",
        "bv[ext=mp4]+ba[ext=m4a]", "bv[ext=webm]+ba[ext=webm]"
    ];
    const args = [
        "--ignore-config", "--no-plugin-dirs", "--no-cache-dir", "--no-playlist",
        "--match-filters", "!is_live", "--abort-on-unavailable-fragments",
        "--socket-timeout", "30", "--retries", "3", "--fragment-retries", "3",
        "--no-simulate", "--progress", "--newline", "--color", "never", "--progress-delta", "0.5",
        "--print", "before_dl:tracks=%(requested_formats.:.format_id)j",
        "--progress-template", "download:%(info.format_id)s:%(progress._percent_str)s",
        "--print", "after_move:ready=%(ext)s",
        "--format", formats.join("/"), "--output", "video.%(ext)s", "--", videoUrl(url)
    ];
    const child = spawn("yt-dlp", args, {cwd: directory, stdio: ["ignore", "pipe", "ignore"],
        env: {...process.env, PATH: "/usr/local/lib/guystation:" + process.env.PATH}});
    let tracks = [], filename, percent = 0;
    let updates = Promise.resolve();
    const lines = readline.createInterface({input: child.stdout});
    lines.on("line", line => {
        if (line.startsWith("tracks=[")) {
            try { tracks = JSON.parse(line.slice(7)); } catch (_) { /* A single progressive download */ }
        } else if (/^ready=(mp4|webm)$/.test(line)) {
            filename = "video." + line.slice(6);
        } else {
            // yt-dlp reports 0..100 independently for video and audio.
            // Reserve the final percent for ffmpeg to finish the merge.
            const match = /^([^:]+):\s*([\d.]+)%$/.exec(line);
            if (!match) return;
            const index = Math.max(0, tracks.indexOf(match[1]));
            const next = Math.min(99, Math.floor((100 * index + Number(match[2])) / (tracks.length || 1)));
            if (next > percent) {
                percent = next;
                updates = updates.then(() => onPercent(next)).catch(() => {});
            }
        }
    });
    const status = await new Promise((resolve, reject) => {
        child.once("error", reject);
        child.once("close", resolve);
    });
    await updates;
    if (status !== 0 || !filename) throw new Error("Could not download this YouTube video.");
    const file = path.join(directory, filename);
    const stat = await fs.lstat(file);
    if (!stat.isFile() || !stat.size) throw new Error("YouTube returned no video.");
    // A single-file format can skip the ffmpeg merger entirely. Validate its
    // contents as well as the downloader's exit status before replacing a game.
    const {stdout} = await probe("ffprobe", ["-v", "error", "-protocol_whitelist", "file",
        "-show_entries", "stream=codec_type", "-of", "csv=p=0", file], {timeout: 30000});
    const streams = stdout.trim().split(/\r?\n/);
    if (!streams.includes("video") || !streams.includes("audio")) throw new Error("Incomplete YouTube video.");
    return {path: file, originalname: filename};
}

module.exports = {isYoutubeUrl, downloadYoutube};
