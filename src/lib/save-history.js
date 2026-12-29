"use strict";

const fs = require("fs-extra");
const path = require("path");
const {createHash, randomBytes} = require("crypto");
const run = require("util").promisify(require("child_process").execFile);

const LIMIT = 10;
const VERSION = /^([0-9]{13})-([a-f0-9]{64})$/;
const pending = new Map();
const historyRoot = slot => path.join(path.dirname(path.dirname(slot)), ".save-history");
const historyDir = slot => path.join(historyRoot(slot), path.basename(slot));

// Include the player directory in the key. A native exit event can overlap
// the next launch, a rename or a restore, even on a single station.
async function ordered(slot, operation) {
    const key = historyRoot(slot);
    const before = pending.get(key) || Promise.resolve();
    const result = before.then(operation, operation);
    pending.set(key, result);
    try { return await result; }
    finally { if (pending.get(key) === result) pending.delete(key); }
}

async function directory(file, create = false) {
    if (create) {
        try { await fs.mkdir(file); }
        catch (err) { if (err.code !== "EEXIST") throw err; }
    }
    try {
        if ((await fs.lstat(file)).isDirectory()) return true;
        throw new Error("Expected a save directory, not a link or file.");
    } catch (err) {
        if (err.code === "ENOENT" && !create) return false;
        throw err;
    }
}

async function versions(slot) {
    const folder = historyDir(slot);
    if (!await directory(historyRoot(slot)) || !await directory(folder)) return [];
    const entries = await fs.readdir(folder, {withFileTypes: true});
    return entries.filter(entry => entry.isDirectory() && VERSION.test(entry.name))
        .map(entry => entry.name).sort().reverse();
}

// Hash paths, lengths and contents in a stable order. Neither mtime changes
// nor taking a screenshot should create a new version. Never follow links.
async function inspect(root) {
    if (!await directory(root)) throw new Error("Save not found.");
    const hash = createHash("sha256");
    const files = [], directories = [], keep = [];
    let bytes = 0;
    async function visit(relative) {
        const folder = path.join(root, relative);
        for (const name of (await fs.readdir(folder)).sort()) {
            const file = path.join(folder, name);
            const key = path.join(relative, name);
            if (!relative && (name === "screenshots" || name === "nand_tmp")) {
                keep.push(key);
                continue;
            }
            // Old resume states must not overwrite a restored save.
            if (!relative && /^\.guystation-resume(?:\.|$)/.test(name)) continue;
            const stat = await fs.lstat(file);
            if (stat.isDirectory()) {
                directories.push(key);
                hash.update(JSON.stringify([key, "dir"]));
                await visit(key);
            } else if (stat.isFile()) {
                files.push(key);
                bytes += stat.size;
                hash.update(JSON.stringify([key, stat.size]));
                const stream = fs.createReadStream(file, {flags: fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW});
                for await (const chunk of stream) hash.update(chunk);
            } else keep.push(key);
        }
    }
    await visit("");
    return {files, directories, keep, digest: bytes ? hash.digest("hex") : null};
}

async function stage(source, tree, parent) {
    const temporary = await fs.mkdtemp(path.join(parent, ".stage-"));
    try {
        for (const dir of tree.directories) await fs.mkdir(path.join(temporary, dir));
        for (const key of tree.files) {
            await fs.copyFile(path.join(source, key), path.join(temporary, key), fs.constants.COPYFILE_FICLONE);
        }
        if ((await inspect(temporary)).digest !== tree.digest) throw new Error("The save changed during backup.");
        return temporary;
    } catch (err) {
        await fs.remove(temporary);
        throw err;
    }
}

async function prune(slot) {
    for (const old of (await versions(slot)).slice(LIMIT)) await fs.remove(path.join(historyDir(slot), old));
}

async function backup(slot, tree, restoring = false) {
    if (!tree.digest) return;
    const folder = historyDir(slot);
    const ids = await versions(slot);
    const duplicate = ids.find(id => id.endsWith(tree.digest));
    if (restoring && duplicate) {
        if ((await inspect(path.join(folder, duplicate))).digest !== tree.digest) {
            throw new Error("Could not verify the backup of your current save.");
        }
        return;
    }
    if (duplicate && duplicate === ids[0]) return;
    await directory(historyRoot(slot), true);
    await directory(folder, true);
    const now = Math.max(Date.now(), ids.length ? Number(ids[0].slice(0, 13)) + 1 : 0);
    const target = path.join(folder, now + "-" + tree.digest);
    // Bring an older version back to the top without storing a second copy.
    if (duplicate) await fs.rename(path.join(folder, duplicate), target);
    else {
        const temporary = await stage(slot, tree, folder);
        try { await fs.rename(temporary, target); }
        catch (err) { await fs.remove(temporary); throw err; }
    }
    // A failed restore must not evict the requested version from a full history.
    if (restoring) return target;
    await prune(slot);
}

function capture(slot) {
    return ordered(slot, async () => backup(slot, await inspect(slot)));
}

// Resolve the link once before launch. Never follow a newly selected slot
// when a different game's delayed exit event arrives.
async function activeSlot(saves, selected) {
    const root = await fs.realpath(saves);
    let slot = await fs.realpath(path.join(root, "current"));
    // CIFS can expose the server's current link as a real directory.
    if (path.basename(slot) === "current" && selected) slot = path.join(root, selected);
    if (path.dirname(slot) !== root || path.basename(slot) === "current" || !await directory(slot)) {
        throw new Error("Select a valid save.");
    }
    return slot;
}

async function begin(saves, selected) {
    try {
        const slot = await activeSlot(saves, selected);
        await record(slot);
        return slot;
    } catch (err) { console.warn("Could not locate the active save:", err.message); }
}

// Dolphin writes through links for existing entries. New files and atomic
// replacements are real entries in the local NAND view, even on Samba.
async function writeWiiFiles(slot, folder) {
    const tree = await inspect(folder);
    if (!tree.files.length && !tree.directories.length) return;
    // Preserve the previous contents before replacing any files, including
    // recovery after an interrupted shutdown. Never mirror deletions.
    await backup(slot, await inspect(slot), true);
    for (const key of tree.directories) await directory(path.join(slot, key), true);
    for (const key of tree.files) {
        const source = path.join(folder, key);
        const destination = path.join(slot, key);
        const existing = await fs.lstat(destination).catch(err => {
            if (err.code !== "ENOENT") throw err;
        });
        if (existing && !existing.isFile()) throw new Error("Cannot replace a linked Wii save.");
        const temp = path.join(path.dirname(destination), ".wii-" + randomBytes(12).toString("hex"));
        try {
            await fs.copyFile(source, temp, fs.constants.COPYFILE_EXCL);
            await fs.rename(temp, destination);
        } finally { await fs.remove(temp); }
        // A failed copy leaves the source in place for recovery on next launch.
        await fs.unlink(source);
    }
    for (const key of tree.directories.reverse()) await fs.rmdir(path.join(folder, key));
}

async function prepareWii(saves, selected, tempRoot) {
    const slot = await activeSlot(saves, selected);
    const folder = path.join(tempRoot, "wii-" + createHash("sha256").update(slot).digest("hex"));
    return ordered(slot, async () => {
        await directory(tempRoot, true);
        await directory(folder, true);
        await writeWiiFiles(slot, folder);
        for (const entry of await fs.readdir(folder, {withFileTypes: true})) {
            if (entry.isSymbolicLink()) await fs.unlink(path.join(folder, entry.name));
        }
        for (const entry of await fs.readdir(slot, {withFileTypes: true})) {
            if (entry.name === "screenshots" || entry.name === "nand_tmp" || entry.name.startsWith(".guystation-resume")) continue;
            if (entry.isFile() || entry.isDirectory()) await fs.symlink(path.join(slot, entry.name), path.join(folder, entry.name));
        }
        return {slot, folder};
    });
}

// A failed backup must never prevent gameplay or keep a session locked.
async function record(slot, wii) {
    try {
        if (!wii) return await capture(slot);
        await ordered(slot, async () => {
            await writeWiiFiles(slot, wii.folder);
            await backup(slot, await inspect(slot));
        });
    }
    catch (err) { console.warn("Could not back up the save:", err.message); }
}

function list(slot) {
    return ordered(slot, async () => {
        const ids = await versions(slot);
        if (!ids.length) return [];
        const {digest} = await inspect(slot);
        return ids.map(id => ({id, time: Number(id.slice(0, 13)), current: !!digest && id.endsWith(digest)}));
    });
}

// Linux can exchange two nonempty directories in a single operation. Node's
// rename cannot. Leave the live slot untouched if the filesystem lacks it.
const exchange = `
import ctypes, os, sys
libc = ctypes.CDLL(None, use_errno=True)
args = (-100, os.fsencode(sys.argv[1]), -100, os.fsencode(sys.argv[2]), 2)
if hasattr(libc, "renameat2"):
    result = libc.renameat2(*args)
else:
    # Ubuntu 18.04 predates the glibc wrapper. Its Linux kernel supports it.
    syscall = {"x86_64": 316, "aarch64": 276}[os.uname().machine]
    result = libc.syscall(syscall, *args)
if result:
    raise OSError(ctypes.get_errno(), "Could not exchange save directories")
`;

function restore(slot, id) {
    return ordered(slot, async () => {
        if (typeof id !== "string" || !VERSION.test(id) || !(await versions(slot)).includes(id)) {
            throw new Error("That save version is no longer available.");
        }
        const source = path.join(historyDir(slot), id);
        const tree = await inspect(source);
        if (!tree.digest || !id.endsWith(tree.digest) || tree.keep.length) throw new Error("Damaged save version.");
        const live = await inspect(slot);
        const temporary = await stage(source, tree, historyDir(slot));
        const moved = [];
        let newlyBackedUp;
        try {
            newlyBackedUp = await backup(slot, live, true);
            const owner = await fs.stat(slot);
            if (process.getuid() === 0) await fs.chown(temporary, owner.uid, owner.gid);
            await fs.chmod(temporary, owner.mode & 0o777);
            // Keep screenshots, NAND metadata and any links in place by moving
            // them within this filesystem. Do not traverse or duplicate them.
            for (const key of live.keep) {
                const destination = path.join(temporary, key);
                await fs.ensureDir(path.dirname(destination));
                if (await fs.pathExists(destination)) throw new Error("Save contains a conflicting link.");
                await fs.rename(path.join(slot, key), destination);
                moved.push(key);
            }
            await run("python3", ["-c", exchange, slot, temporary]);
        } catch (err) {
            // On rollback failure retain the staging directory for recovery.
            for (const key of moved.reverse()) await fs.rename(path.join(temporary, key), path.join(slot, key));
            if (newlyBackedUp) await fs.remove(newlyBackedUp);
            await fs.remove(temporary);
            throw err;
        }
        // The new save is committed. Cleanup failure must not undo it.
        await fs.remove(temporary).catch(err => console.warn("Old save cleanup failed:", err.message));
        await prune(slot).catch(err => console.warn("Save history cleanup failed:", err.message));
    });
}

function rename(slot, next) {
    return ordered(slot, async () => {
        if (!await directory(historyRoot(slot)) || !await directory(historyDir(slot))) return;
        if (historyRoot(slot) !== historyRoot(next) || await directory(historyDir(next))) {
            throw new Error("Save history already exists.");
        }
        await fs.rename(historyDir(slot), historyDir(next));
    });
}

function remove(slot) {
    return ordered(slot, async () => {
        if (await directory(historyRoot(slot)) && await directory(historyDir(slot))) await fs.remove(historyDir(slot));
    });
}

module.exports = {capture, activeSlot, begin, record, list, restore, rename, remove, prepareWii};
