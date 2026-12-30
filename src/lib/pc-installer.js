"use strict";

const fs = require("fs").promises;
const {O_RDONLY, O_NOFOLLOW, O_NONBLOCK} = require("fs").constants;
const path = require("path");
const {updateMetadataFile} = require("./game-files");

// Wine itself populates several of these on the first launch of a new prefix.
const systemFolder = /^(Common Files|InstallShield Installation Information|Windows Media Player|Internet Explorer|Windows NT)$/i;
const auxiliary = /(?:unins(?:t(?:all(?:er)?)?)?\d*|^(?:setup|install|dxsetup|vcredist|vc_redist|crashreporter|unitycrashhandler)(?:[._ -]?(?:x86|x64|32|64))?)\.exe$/i;

// Ignore symlinks, in-progress files and entries removed while scanning.
async function executable(file) {
    const handle = await fs.open(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    try {
        const magic = Buffer.alloc(2);
        await handle.read(magic, 0, magic.length, 0);
        return magic.toString() === "MZ";
    } finally { await handle.close(); }
}

async function snapshot(prefix, before) {
    const files = new Map();
    const folders = ["Program Files", "Program Files (x86)", "Games"].map(name => path.join(prefix, "drive_c", name));
    for (const folder of folders) {
        let entries;
        try {
            if (!(await fs.lstat(folder)).isDirectory()) continue;
            entries = await fs.readdir(folder, {withFileTypes: true});
        } catch (err) {
            if (err.code === "ENOENT" || err.code === "ENOTDIR") continue;
            throw err;
        }
        for (const entry of entries) {
            const file = path.join(folder, entry.name);
            if (entry.isDirectory() && !systemFolder.test(entry.name)) folders.push(file);
            else if (entry.isFile() && /\.exe$/i.test(entry.name) && !auxiliary.test(entry.name)) {
                try {
                    const stat = await fs.lstat(file);
                    const old = before && before.get(file);
                    if (old && old.size === stat.size && old.ctimeMs === stat.ctimeMs) continue;
                    if (stat.isFile() && (!before || (stat.size >= 64 && await executable(file)))) files.set(file, stat);
                } catch (err) {
                    if (!["ENOENT", "ENOTDIR", "ELOOP"].includes(err.code)) throw err;
                }
            }
        }
    }
    return files;
}

// Keep each scan tied to the launched installer, even on explicit Quit or
// when Samba falls back to the installer on a second machine.
async function preparePcInstaller({prefix, game, entry, filename, refresh, interval}) {
    const before = await snapshot(prefix);
    const installer = entry.installer || entry.rom;
    let expected = entry.rom;
    let previous, timer, stopped = false, scanning = false, deadline = Infinity;
    function stop() {
        stopped = true;
        clearTimeout(timer);
        before.clear();
    }
    const normalize = title => title.toLowerCase().replace(/[^a-z0-9]/g, "");
    const title = normalize(game);
    const matches = file => !!title && normalize(path.basename(file).slice(0, -4)) === title;
    async function update() {
        const now = await snapshot(prefix, before);
        const candidates = Array.from(now.keys()).sort((a, b) =>
            matches(b) - matches(a) || now.get(b).size - now.get(a).size || a.localeCompare(b));
        const signature = JSON.stringify(candidates);
        if (stopped || !candidates.length || signature === previous) return;
        // A reinstall may restore a specific executable chosen in Update Game.
        const rom = candidates.includes(entry.rom) ? entry.rom : candidates[0];
        let changed = false;
        await updateMetadataFile(filename, metadata => {
            if (stopped || metadata.rom !== expected || (metadata.installer && metadata.installer !== installer)) {
                stop();
                return {};
            }
            changed = true;
            return {rom, installer, romCandidates: candidates};
        });
        if (!changed) return stop(); // Game deleted or moved while an installer was closing.
        previous = signature;
        expected = rom;
        await refresh();
    }
    let polls = 0;
    async function check() {
        if (stopped || scanning) return;
        scanning = true;
        try { await update(); }
        catch (err) { console.warn("Couldn’t detect the installed PC game:", err.message); }
        scanning = false;
        const remaining = deadline - Date.now();
        if (remaining <= 0 || stopped) return stop();
        // Back off during long sessions with portable games. Closing the
        // process always triggers a scan, including a fast, silent installer.
        const delay = ++polls > 20 && !Number.isFinite(deadline) ? interval * 10 : interval;
        timer = setTimeout(check, Math.min(delay, remaining));
    }
    function start(child) {
        timer = setTimeout(check, interval);
        child.once("close", () => {
            // Some launchers leave an installer child finishing its last writes.
            deadline = Date.now() + interval * 5;
            clearTimeout(timer);
            check();
        });
    }
    return {start, stop};
}

module.exports = {preparePcInstaller};
