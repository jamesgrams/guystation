const assert = require("assert");
const fs = require("fs-extra");
const os = require("os");
const path = require("path");
const { findLaunchRom, citraSaveMetadataPath, restoreCitraMetadata } = require("../src/lib/game-files");

async function test() {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "guystation-launch-"));
    const share = path.join(root, "systems");
    const locate = name => path.resolve(share, name);
    const entry = {rom: "updated.rom", installer: "setup.exe"};
    try {
        await fs.mkdir(share);
        const target = path.join(root, "title/00040000/000abc00/data/00000001");
        const slot = path.join(root, "saves/default");
        await fs.ensureDir(path.dirname(target));
        assert.strictEqual(await restoreCitraMetadata(slot, target), false);
        const metadata = citraSaveMetadataPath(slot, target);
        assert.strictEqual(metadata, path.join(slot, "nand_tmp/3ds-000abc00/00000001.metadata"));
        await fs.ensureFile(metadata);
        assert.strictEqual(await restoreCitraMetadata(slot, target), false);
        assert(!await fs.pathExists(target + ".metadata"));
        await fs.outputFile(metadata, "shadow format");
        assert.strictEqual(await restoreCitraMetadata(slot, target), true);
        assert.strictEqual(await fs.readFile(target + ".metadata", "utf8"), "shadow format");
        await fs.writeFile(target + ".metadata", "existing TV format");
        assert.strictEqual(await restoreCitraMetadata(slot, target), false);
        assert.strictEqual(await fs.readFile(target + ".metadata", "utf8"), "existing TV format");
        await fs.writeFile(locate(entry.installer), "installer");
        assert.strictEqual((await findLaunchRom(entry, locate, share)).name, entry.installer);
        await fs.writeFile(locate(entry.rom), "rom");
        assert.strictEqual((await findLaunchRom(entry, locate, share)).name, entry.rom);

        // The remote catalog already contains the new name while the mount still lacks the file.
        const delayed = {rom: "still-arriving.rom"};
        const launch = findLaunchRom(delayed, locate, share);
        await new Promise(resolve => setTimeout(resolve, 50));
        await fs.writeFile(locate(delayed.rom), "rom");
        assert.strictEqual((await launch).location, locate(delayed.rom));

        // A stale positive CIFS existence check must not launch a file that cannot be opened.
        const pathExists = fs.pathExists;
        try {
            fs.pathExists = async file => file === locate("removed.rom") || pathExists(file);
            assert.strictEqual(await findLaunchRom({rom: "removed.rom"}, locate, share), null);
        } finally {
            fs.pathExists = pathExists;
        }
        const localExe = path.join(root, "local.exe");
        assert.strictEqual(await findLaunchRom({rom: localExe}, locate, share), null);
        await fs.writeFile(localExe, "installed program");
        assert.strictEqual((await findLaunchRom({rom: localExe, installer: entry.installer}, locate, share)).location, localExe);
        assert.strictEqual(await findLaunchRom({}, locate, null), null);
    } finally {
        await fs.remove(root);
    }
}

test().catch(err => { console.error(err); process.exitCode = 1; });
