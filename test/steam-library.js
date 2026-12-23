const assert = require("assert");
const fs = require("fs-extra");
const os = require("os");
const path = require("path");
const {createSteamLibrary} = require("../src/lib/steam-library");

function u32(n) { const data = Buffer.alloc(4); data.writeUInt32LE(n); return data; }
function string(value) { return Buffer.from(value + "\0"); }

// Build client cache entries, including a nested, unrelated "type" before common/type.
function legacy(version, apps) {
    const keys = ["appinfo", "other", "type", "common"];
    const key = value => version === 41 ? u32(keys.indexOf(value)) : string(value);
    const object = value => Buffer.concat([Buffer.from([0]), key(value)]);
    const type = value => Buffer.concat([Buffer.from([1]), key("type"), string(value)]);
    const entries = [];
    for (const [id, appType] of apps) {
        const data = Buffer.concat([Buffer.alloc(version >= 40 ? 60 : 40), object("appinfo"), object("other"),
            type("game"), Buffer.from([8]), object("common"), type(appType), Buffer.from([8, 8, 8])]);
        entries.push(u32(id), u32(data.length), data);
    }
    entries.push(u32(0));
    const body = Buffer.concat(entries);
    const header = Buffer.concat([u32(0x07564400 + version), u32(1)]);
    return version === 41 ? Buffer.concat([header, u32(16 + body.length), u32(0), body, u32(keys.length), ...keys.map(string)]) :
        Buffer.concat([header, body]);
}

async function manifest(library, id, title, flags = 4, dir = "App" + id) {
    await fs.outputFile(path.join(library, "steamapps", "appmanifest_" + id + ".acf"),
        '"AppState" { "appid" "' + id + '" "name" ' + JSON.stringify(title) + ' "installdir" ' + JSON.stringify(dir) +
        ' "StateFlags" "' + flags + '" "UserConfig" { "language" "english" } }');
    if (flags & 4) await fs.ensureDir(path.join(library, "steamapps/common", dir));
}

async function run() {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gs-steam-library-"));
    try {
        const home = path.join(dir, "home");
        const root = path.join(home, ".local/share/Steam");
        const snap = path.join(home, "snap/steam/common/.local/share/Steam");
        const drive = path.join(dir, 'Another "Drive"');
        const library = createSteamLibrary(home);
        assert.strictEqual(await library.scan(), null);
        assert.strictEqual(await library.getClient(), null);
        await fs.ensureDir(snap);
        assert.strictEqual(await library.scan(true), null);
        await fs.outputFile(path.join(snap, "steam.sh"), "", {mode: 0o755});
        assert.strictEqual(await library.scan(true), null);
        assert.strictEqual(await library.getClient(), null);
        await fs.outputFile(path.join(snap, "steamrt64/steam"), "", {mode: 0o755});
        assert.deepStrictEqual(await library.scan(true), []); // Bootstrapped at sign-in; no steamapps yet.
        assert.deepStrictEqual(await library.getClient(), {launcher: "snap", steamRoot: snap});
        assert.strictEqual(await fs.pathExists(path.join(snap, "steamapps")), false);
        await fs.ensureDir(path.join(root, "steamapps"));
        assert.deepStrictEqual(await library.scan(true), []);
        assert.deepStrictEqual(await library.getClient(), {launcher: "snap", steamRoot: snap});
        await fs.outputFile(path.join(root, "steam.sh"), "", {mode: 0o755});
        await fs.outputFile(path.join(root, "ubuntu12_32/steam"), "", {mode: 0o755});
        assert.deepStrictEqual(await library.getClient(), {launcher: "native", steamRoot: root});
        await fs.ensureSymlink(root, path.join(home, ".steam/steam"));
        await fs.outputFile(path.join(root, "steamapps/libraryfolders.vdf"),
            '"libraryfolders" { // alternate library\n "1" { "path" ' + JSON.stringify(drive) + ' "apps" { "999" "012" } } }');
        await manifest(drive, 10, "Game on external drive", 6);
        await manifest(root, 11, "Game on external drive", 4 | 2 | 1024);
        await manifest(root, 12, "Unfinished", 1026);
        await fs.ensureDir(path.join(root, "steamapps/common/App12")); // Steam may preallocate before install completes.
        await manifest(root, 13, "Arbitrary tool");
        await manifest(root, 14, "Missing directory");
        await fs.remove(path.join(root, "steamapps/common/App14"));
        await manifest(root, 15, "Missing app type");
        await manifest(root, 16, "Being removed", 2052);
        // A library installed in both clients appears once.
        await manifest(snap, 10, "Game on external drive");
        await manifest(snap, 17, "Second client");
        await fs.ensureSymlink(snap, path.join(home, ".steam/root"));
        const snapAppInfo = path.join(snap, "appcache/appinfo.vdf");
        await fs.outputFile(snapAppInfo, legacy(40, [[10, "game"], [17, "game"]]));

        const info = path.join(root, "appcache/appinfo.vdf");
        const appTypes = [[10, "game"], [11, "Demo"], [12, "game"], [13, "tool"], [14, "game"], [16, "game"]];
        const art = path.join(root, "appcache/librarycache/10", "a".repeat(40), "library_600x900.jpg");
        const jpeg = Buffer.from("ffd8ffe000084a4649460001ffd9", "hex");
        await fs.outputFile(art, jpeg);
        const hashedArt = path.join(snap, "appcache/librarycache/17", "b".repeat(40) + ".jpg");
        const portrait = Buffer.from("ffd8ffc000080801c2012c00ffd9", "hex"); // 300×450
        await fs.outputFile(hashedArt, portrait);
        const landscape = Buffer.from(portrait);
        landscape.writeUInt16BE(215, 7);
        landscape.writeUInt16BE(460, 9);
        await fs.outputFile(path.join(path.dirname(hashedArt), "a".repeat(40) + ".jpg"), landscape);
        for (const version of [39, 40, 41]) {
            await fs.outputFile(info, legacy(version, appTypes));
            const rows = await library.scan(true);
            assert.deepStrictEqual(rows.map(a => [a.appId, a.name, a.launcher]), [
                ["10", "Game on external drive (10)", "native"], ["11", "Game on external drive (11)", "native"],
                ["17", "Second client", "snap"]
            ]);
            assert.strictEqual(rows[0].coverPath, art);
            assert.deepStrictEqual(await library.readCover("10"), {type: "image/jpeg", data: jpeg});
            assert.strictEqual(rows[2].coverPath, hashedArt);
        }

        // Cache v42 stores the type in each shard's index rather than a global table.
        await fs.remove(info);
        const shard = Buffer.alloc(44);
        shard.writeUInt32LE(0x0756442a, 0);
        shard.writeUInt32LE(1, 4);
        shard.writeUInt32LE(256, 12);
        shard.writeUInt32LE(1, 16);
        shard.writeUInt32LE(80, 20);
        const record = Buffer.alloc(80);
        record.writeUInt32LE(11);
        record.writeUInt32LE(64, 12);
        record.writeUInt32LE(1, 53);
        let bucket = Math.imul(11, 0x85ebca6b);
        bucket = Math.imul(bucket ^ (bucket >>> 13), 0xc2b2ae35);
        bucket = (bucket ^ (bucket >>> 16)) & 255;
        shard.writeUInt32LE(bucket, 8);
        const shardFile = path.join(root, "appcache/appinfo", "appinfo_" + bucket.toString(16).padStart(2, "0") + ".vdf");
        await fs.outputFile(shardFile, Buffer.concat([shard, record]));
        const ids = (await library.scan(true)).map(a => a.appId);
        assert(ids.includes("11"));
        record.writeUInt32LE(4, 53);
        await fs.outputFile(shardFile, Buffer.concat([shard, record, Buffer.from([0])]));
        assert(!(await library.scan(true)).some(a => a.appId === "11"));

        // A stale cover allowlist must not follow a swapped file or directory symlink.
        await fs.remove(path.dirname(shardFile));
        await fs.outputFile(info, legacy(41, appTypes));
        await library.scan(true);
        const hidden = path.join(dir, "outside", path.basename(art));
        await fs.outputFile(hidden, jpeg);
        await fs.remove(art);
        await fs.symlink(hidden, art);
        assert.strictEqual(await library.readCover("10"), null);
        await fs.remove(path.dirname(art));
        await fs.symlink(path.dirname(hidden), path.dirname(art));
        assert.strictEqual(await library.readCover("10"), null);
        assert.strictEqual((await library.scan(true)).find(a => a.appId === "10").coverPath, null);
        assert.strictEqual(await library.readCover("../outside"), null);

        await fs.remove(path.join(drive, "steamapps/appmanifest_10.acf"));
        assert.strictEqual((await library.scan(true)).find(a => a.appId === "10").launcher, "snap");
        await fs.remove(root);
        await fs.ensureSymlink(snap, root);
        assert.deepStrictEqual((await library.scan(true)).map(a => a.launcher), ["snap", "snap"]);
        assert.deepStrictEqual(await library.getClient(), {launcher: "snap", steamRoot: snap});
    } finally { await fs.remove(dir); }
}
run().catch(err => { console.error(err); process.exitCode = 1; });
