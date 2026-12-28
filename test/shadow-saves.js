"use strict";

const assert = require("assert");
const fs = require("fs-extra");
const os = require("os");
const path = require("path");
const {prepareShadowControls} = require("../src/lib/shadow-controls");
const {citraSaveMetadataPath} = require("../src/lib/game-files");

async function check() {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "gs-shadow-saves-"));
    const sourceHome = path.join(root, "tv");
    const location = path.join(".local/share/citra-emu/sdmc/Nintendo 3DS", "0".repeat(32), "0".repeat(32),
        "title/00040000/12345678/data/00000001");
    const hostMetadata = path.join(sourceHome, location) + ".metadata";
    const metadata = {...require("../systems/3ds/metadata.json"), command: path.join(root, "citra-qt")};
    async function launch(save) {
        const home = await fs.mkdtemp(path.join(root, "profile-"));
        const target = path.join(home, location);
        const env = {HOME: home, TEST_TITLE: target};
        await prepareShadowControls({system: "3ds", save, home, sourceHome, env, metadata, rom: "/test/game"});
        assert.strictEqual(await fs.readlink(target), path.join(home, "nand-data"));
        assert.strictEqual(await fs.readlink(target + ".metadata"), citraSaveMetadataPath(save, target));
        return target + ".metadata";
    }
    try {
        await fs.writeFile(path.join(root, "citra"), '#!/bin/sh\necho "$TEST_TITLE"\n', {mode: 0o700});
        const existing = path.join(root, "existing");
        await fs.outputFile(path.join(existing, "folder", "progress.bin"), "save");
        await fs.outputFile(path.join(existing, "screenshots", "image.png"), "image");
        const sidecar = await launch(existing);
        const backup = path.join(path.dirname(await fs.readlink(sidecar)), "before-format");
        assert.deepStrictEqual(await fs.readdir(backup), ["folder"]);
        assert.strictEqual(await fs.readFile(path.join(backup, "folder", "progress.bin"), "utf8"), "save");
        // Citra creates its metadata on the first format. It must survive
        // disposal of this browser profile and a brand new private launch.
        await fs.writeFile(sidecar, Buffer.alloc(16, 1));
        await fs.outputFile(hostMetadata, Buffer.alloc(16, 2));
        assert.deepStrictEqual(await fs.readFile(await launch(existing)), Buffer.alloc(16, 1));
        const other = path.join(root, "other");
        await fs.outputFile(path.join(other, "progress.bin"), "other");
        const copied = await launch(other);
        assert.deepStrictEqual(await fs.readFile(copied), Buffer.alloc(16, 2));
        assert(!await fs.pathExists(path.join(path.dirname(await fs.readlink(copied)), "before-format")));
        await fs.writeFile(copied, Buffer.alloc(16, 3));
        assert.deepStrictEqual(await fs.readFile(hostMetadata), Buffer.alloc(16, 2));
        // An incomplete initial write must not bypass the backup.
        await fs.writeFile(hostMetadata, "");
        const interrupted = path.join(root, "interrupted");
        await fs.outputFile(path.join(interrupted, "progress.bin"), "progress");
        const blank = await launch(interrupted);
        const copy = path.join(path.dirname(await fs.readlink(blank)), "before-format", "progress.bin");
        assert.strictEqual(await fs.readFile(copy, "utf8"), "progress");
    } finally {
        await fs.remove(root);
    }
}

check().catch(err => {
    console.error(err);
    process.exitCode = 1;
});
