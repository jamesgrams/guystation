"use strict";

const assert = require("assert");
const {createHash} = require("crypto");
const {once} = require("events");
const http = require("http");
const fs = require("fs").promises;
const path = require("path");
const os = require("os");
const express = require("express");
const androidRelease = require("../src/lib/android-release");

function request(server, query = "", method = "GET") {
    return new Promise((resolve, reject) => {
        const req = http.request({
            host: "127.0.0.1", port: server.address().port, method, path: "/app/android" + query,
            headers: {Host: "untrusted.invalid"}
        }, res => {
            const chunks = [];
            res.on("data", data => chunks.push(data));
            res.on("end", () => resolve({status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks)}));
            res.on("error", reject);
        });
        req.on("error", reject);
        req.end();
    });
}

async function run() {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "guystation-android-"));
    const apk = path.join(directory, "GuyStation.apk");
    const manifest = path.join(directory, "GuyStation.json");
    const handler = androidRelease(directory);
    const app = express();
    app.get("/app/android", handler);
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
        const empty = await request(server);
        assert.strictEqual(empty.status, 503);
        assert(!empty.body.includes("href=\"/app/android?download=1\""));
        const payload = Buffer.alloc(1000000, "apk");
        const sha = data => createHash("sha256").update(data).digest("hex");
        const metadata = {versionCode: 2, versionName: "1.1", size: payload.length, sha256: sha(payload)};
        const publish = obj => fs.writeFile(manifest, JSON.stringify(obj));
        await publish({...metadata, privatePath: directory});
        assert.strictEqual((await request(server, "?download=1")).status, 503);
        await fs.writeFile(apk, payload);
        const [page, info, download, head] = await Promise.all([
            request(server), request(server, "?version=1"), request(server, "?download=1"),
            request(server, "?download=1", "HEAD")
        ]);
        assert.strictEqual(page.status, 200);
        assert.match(page.headers["content-type"], /^text\/html/);
        const html = page.body.toString();
        assert(html.includes("Version 1.1 · 1.0 MB") && html.includes("Download APK"));
        assert(html.includes('href="/app/android?download=1"') && html.includes("textContent = location.origin"));
        assert(!html.includes("untrusted.invalid"));
        assert.deepStrictEqual(JSON.parse(info.body), metadata);
        assert.strictEqual(download.status, 200);
        assert.strictEqual(download.headers["content-type"], "application/vnd.android.package-archive");
        assert.strictEqual(download.headers["content-disposition"], 'attachment; filename="GuyStation.apk"');
        assert.strictEqual(download.headers["cache-control"], "no-store");
        assert(download.body.equals(payload));
        assert.strictEqual(head.status, 200);
        assert.strictEqual(Number(head.headers["content-length"]), payload.length);
        assert.strictEqual(head.body.length, 0);
        // A build can replace the APK just before publishing the matching sidecar.
        const next = Buffer.alloc(payload.length, "new");
        await fs.writeFile(apk + ".new", next);
        await fs.rename(apk + ".new", apk);
        for (const query of ["", "?version=1", "?download=1"]) {
            assert.strictEqual((await request(server, query)).status, 503);
        }
        await publish({...metadata, sha256: sha(next), versionName: "<script>"});
        assert.strictEqual((await request(server)).status, 503);
        await publish({...metadata, sha256: sha(next), versionCode: 3, versionName: "1.2"});
        assert.strictEqual(JSON.parse((await request(server, "?version=1")).body).versionCode, 3);
        assert((await request(server, "?download=1")).body.equals(next));
        await fs.unlink(manifest);
        assert.strictEqual((await request(server, "?download=1")).status, 503);
        console.log("Android installer page, update manifest, APK transfer and stale build checks passed.");
    } finally {
        server.close();
        await fs.rmdir(directory, {recursive: true});
    }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
