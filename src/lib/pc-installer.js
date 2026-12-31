"use strict";

const procfs = require("fs");
const fs = procfs.promises;
const {O_RDONLY, O_NOFOLLOW, O_NONBLOCK} = require("fs").constants;
const path = require("path");
const {updateMetadataFile} = require("./game-files");

// Wine itself populates several of these on the first launch of a new prefix.
const systemFolder = /^(Common Files|InstallShield Installation Information|Windows Media Player|Internet Explorer|Windows NT)$/i;
const auxiliary = /(?:unins(?:t(?:all(?:er)?)?)?\d*|^(?:setup|install|dxsetup|vcredist|vc_redist|crashreporter|unitycrashhandler)(?:[._ -]?(?:x86|x64|32|64))?)\.exe$/i;

// Older games may switch the TV to a video mode without reliable HDMI
// audio. Only pass these switches to a game explicitly known to accept them.
function wineDisplayArgs(entry, rom, resolution) {
    if (!entry || entry.wineUseDesktopSize !== true || !rom || rom.name === entry.installer ||
        !/\.exe$/i.test(rom.name) || auxiliary.test(path.basename(rom.name))) return [];
    const size = /^(\d{3,5})x(\d{3,5})$/.exec(resolution);
    return size ? ["/width", size[1], "/height", size[2]] : [];
}

// Wine start /wait /unix can leave the game in its own session, reparented
// to init. Wine's shared services also inherit the tag on a cold start.
function signalWineGames(tag, signal, host = {root: "/proc", kill: process.kill}) {
    if (!tag || typeof tag !== "string" || !["SIGSTOP", "SIGCONT", "SIGTERM", "SIGKILL"].includes(signal)) return 0;
    const marker = "GUYSTATION_GAME_WINDOW=" + tag;
    let count = 0;
    for (const entry of procfs.readdirSync(host.root)) {
        if (!/^[1-9]\d*$/.test(entry) || +entry <= 1 || +entry === process.pid) continue;
        const dir = path.join(host.root, entry);
        try {
            const owner = procfs.statSync(dir);
            if (owner.uid !== process.getuid() || !/\/wine(?:64)?(?:-preloader)?$/.test(procfs.readlinkSync(dir + "/exe"))) continue;
            let exe = procfs.readFileSync(dir + "/cmdline", "utf8").split("\0")[0].replace(/\\/g, "/");
            // A collection's launcher can start a game by basename alone.
            if (/^[^/]+\.exe$/i.test(exe)) exe = path.join(procfs.readlinkSync(dir + "/cwd"), exe);
            if (!/^(?:[a-z]:)?\/.+\.exe$/i.test(exe) || /\/(?:windows|winnt|system32|syswow64)\//i.test(exe) ||
                /\/(?:start|services|winedevice|explorer|svchost|rpcss|plugplay|wineboot|conhost|winemenubuilder|msiexec|rundll32)\.exe$/i.test(exe)) continue;
            // Recheck identity synchronously so exiting processes and recycled
            // PIDs cannot be confused with another game between event-loop turns.
            if (!procfs.readFileSync(dir + "/environ", "utf8").split("\0").includes(marker) ||
                procfs.statSync(dir).ino !== owner.ino) continue;
            host.kill(+entry, signal);
            ++count;
        } catch (err) {
            if (!["ENOENT", "ESRCH", "EACCES"].includes(err.code)) throw err;
        }
    }
    return count;
}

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

module.exports = {preparePcInstaller, signalWineGames, wineDisplayArgs};
