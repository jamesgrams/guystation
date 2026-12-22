const assert = require("assert");
const fs = require("fs-extra");
const path = require("path");
const os = require("os");
const {execFileSync} = require("child_process");
const {eligibleMediaVideo} = require("../src/lib/media-video");

async function check() {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "guystation-media-video-"));
    const fixture = name => path.join(dir, name);
    const ffmpeg = (...args) => execFileSync("ffmpeg", ["-nostdin", "-v", "error", ...args], {cwd: dir});
    try {
        function video(name, seconds) {
            ffmpeg("-f", "lavfi", "-i", "color=s=16x16:r=1", "-t", String(seconds), "-c:v", "mpeg4", name);
        }
        video("ten minutes.mp4", 600);
        video("feature.mp4", 601);
        await fs.rename(fixture("feature.mp4"), fixture("no extension"));
        await fs.symlink(fixture("no extension"), fixture("playlist alias"));
        assert.strictEqual(await eligibleMediaVideo(fixture("ten minutes.mp4")), false);
        assert.strictEqual(await eligibleMediaVideo(fixture("no extension")), true);

        const searchPath = process.env.PATH;
        try {
            // A repeated scan or playlist alias can use the result without launching ffprobe again.
            process.env.PATH = dir;
            assert.strictEqual(await eligibleMediaVideo(fixture("no extension")), true);
            assert.strictEqual(await eligibleMediaVideo(fixture("playlist alias")), true);
        } finally {
            process.env.PATH = searchPath;
        }

        ffmpeg("-f", "lavfi", "-i", "anullsrc=r=8000:cl=mono", "-t", "602", "-c:a", "libmp3lame", "long.mp3");
        ffmpeg("-f", "lavfi", "-i", "color=s=16x16", "-frames:v", "1", "cover.jpg");
        ffmpeg("-i", "long.mp3", "-i", "cover.jpg", "-map", "0:a", "-map", "1:v", "-c", "copy",
            "-id3v2_version", "3", "album.mp3");
        const album = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-of", "json",
            fixture("album.mp3")], {encoding: "utf8"}));
        assert.ok(album.streams.some(stream => stream.disposition.attached_pic));
        await fs.rename(fixture("album.mp3"), fixture("misleading.mp4"));
        assert.strictEqual(await eligibleMediaVideo(fixture("long.mp3")), false);
        assert.strictEqual(await eligibleMediaVideo(fixture("misleading.mp4")), false);

        video("short.mp4", 1);
        ffmpeg("-i", "short.mp4", "-i", "long.mp3", "-map", "0:v", "-map", "1:a", "-c", "copy", "long audio.mkv");
        assert.strictEqual(await eligibleMediaVideo(fixture("long audio.mkv")), false);
        await fs.copyFile(fixture("short.mp4"), fixture("no extension"));
        assert.strictEqual(await eligibleMediaVideo(fixture("playlist alias")), false, "replaced file is rechecked");
        await fs.writeFile(fixture("broken.mp4"), "not a playable file");
        assert.strictEqual(await eligibleMediaVideo(fixture("broken.mp4")), false);
        assert.strictEqual(await eligibleMediaVideo(fixture("missing")), false);
    } finally {
        await fs.remove(dir);
    }
}

check().catch(error => { console.error(error); process.exitCode = 1; });
