"use strict";

const fs = require("fs");
const path = require("path");
const {createHash} = require("crypto");
const {promisify} = require("util");
const pipeline = promisify(require("stream").pipeline);
const landing = path.join(__dirname, "../../android/download.html");

// Keep the same file open for validation and download, even if a build is
// replaced in between. Read in chunks so the APK never fills the server heap.
async function checksum(file) {
    const hash = createHash("sha256");
    const buffer = Buffer.allocUnsafe(256 * 1024);
    let position = 0;
    while (true) {
        const {bytesRead} = await file.read(buffer, 0, buffer.length, position);
        if (!bytesRead) return hash.digest("hex");
        hash.update(buffer.subarray(0, bytesRead));
        position += bytesRead;
    }
}

module.exports = function androidRelease(directory) {
    const apk = path.join(directory, "GuyStation.apk");
    const manifest = path.join(directory, "GuyStation.json");
    let verified;
    async function metadata(file) {
        const stat = await file.stat();
        const {versionCode, versionName, size, sha256} = JSON.parse(await fs.promises.readFile(manifest, "utf8"));
        if (!stat.isFile() || !size || size !== stat.size || size > 256 * 1024 * 1024 ||
            !Number.isSafeInteger(versionCode) || versionCode <= 0 ||
            typeof versionName !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9.+_-]{0,47}$/.test(versionName) ||
            typeof sha256 !== "string" || !/^[0-9a-f]{64}$/.test(sha256)) return null;
        // One hash per build, shared by the HTTP and HTTPS proxy routes.
        const identity = [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join("/");
        if (!verified || verified.identity !== identity) {
            const current = verified = {identity, hash: checksum(file)};
            current.hash.catch(() => { if (verified === current) verified = null; });
        }
        if (await verified.hash !== sha256) return null;
        return {versionCode, versionName, size, sha256};
    }

    return async function serveAndroid(req, res, next) {
        res.set({"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"});
        const version = req.query.version === "1";
        const download = req.query.download === "1";
        let file, release;
        try {
            try {
                file = await fs.promises.open(apk, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
                release = await metadata(file);
            } catch (err) {
                if (err.code !== "ENOENT") console.warn("Android release unavailable:", err.message);
            }
            if (!release) {
                res.status(503);
                if (version || download) return res.json({error: "No Android build is available on this station."});
            }
            if (version) return res.json(release);
            if (download) {
                res.set({
                    "Content-Type": "application/vnd.android.package-archive",
                    "Content-Disposition": 'attachment; filename="GuyStation.apk"',
                    "Content-Length": String(release.size)
                });
                if (req.method === "HEAD") return res.end();
                await pipeline(fs.createReadStream(apk, {fd: file.fd, autoClose: false}), res);
                return;
            }
            const page = await fs.promises.readFile(landing, "utf8");
            const summary = release ? "Version " + release.versionName + " · " +
                (release.size / 1000000).toFixed(1) + " MB" : "No Android build is available on this station.";
            res.type("html").send(page.replace("{{release}}", summary)
                .replace("{{download}}", release ? 'href="/app/android?download=1" download' : 'hidden'));
        } catch (err) {
            if (!res.destroyed) next(err);
        } finally {
            if (file) await file.close().catch(() => {});
        }
    };
};
