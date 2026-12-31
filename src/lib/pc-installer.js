"use strict";

const procfs = require("fs");
const fs = procfs.promises;
const {O_RDONLY, O_NOFOLLOW, O_NONBLOCK} = require("fs").constants;
const path = require("path");
const {updateMetadataFile} = require("./game-files");
const {windowsDiscGame} = require("./disc-windows");

// Wine itself populates several of these on the first launch of a new prefix.
const systemFolder = /^(Common Files|InstallShield Installation Information|Windows Media Player|Internet Explorer|Windows NT|Windows|WinNT|System32|SysWOW64|Microsoft Shared|WindowsApps)$/i;
const reservedRoot = /^(Documents and Settings|ProgramData|System|System Volume Information|Recovery|PerfLogs|Recycled|Recycler|Temp|Tmp|Config\.Msi|MSOCache|Drivers|Tools|Utilities)$/i;
const auxiliary = /(?:unins(?:t(?:all(?:er)?)?)?\d*|^(?:setup|install|dxsetup|vcredist|vc_redist|crashreporter|unitycrashhandler|unwise|register|registration|regwiz|ereg|regsvr32)(?:[._ -]?(?:x86|x64|32|64))?)\.exe$/i;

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
            const args = procfs.readFileSync(dir + "/cmdline", "utf8").split("\0", 3);
            let exe = args[0].replace(/\\/g, "/");
            // Wine runs 16-bit NE programs inside winevdm. Only its explicit
            // application path identifies the game, never a later argument.
            if (/^(?:[a-z]:\/windows\/(?:system32|syswow64)\/)?winevdm\.exe$/i.test(exe)) {
                if (args[1] !== "--app-name" || !/^[a-z]:[\\/]/i.test(args[2] || "")) continue;
                exe = path.posix.normalize(args[2].replace(/\\/g, "/"));
            }
            // A collection's launcher can start a game by basename alone.
            if (/^[^/]+\.exe$/i.test(exe)) exe = path.join(procfs.readlinkSync(dir + "/cwd"), exe);
            if (!/^(?:[a-z]:)?\/.+\.exe$/i.test(exe) || /\/(?:windows|winnt|system32|syswow64)\//i.test(exe) ||
                /\/(?:start|services|winedevice|explorer|svchost|rpcss|plugplay|wineboot|winevdm|conhost|winemenubuilder|msiexec|rundll32)\.exe$/i.test(exe)) continue;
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
        // Both 16-bit NE and newer PE executables begin with an MZ stub.
        const magic = Buffer.alloc(2);
        await handle.read(magic, 0, magic.length, 0);
        return magic.toString() === "MZ";
    } finally { await handle.close(); }
}

// Read only the local path from the Shell Link header and LinkInfo block.
// A shortcut is a hint for ranking existing candidates. Never run it, use
// its arguments or open a path supplied by the shortcut.
async function shortcutTarget(file, size) {
    if (size < 0x4c + 28 || size > 256 * 1024) return;
    const handle = await fs.open(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    const data = Buffer.alloc(size);
    try {
        if ((await handle.read(data, 0, size, 0)).bytesRead !== size) return;
    } finally { await handle.close(); }
    if (data.toString("hex", 0, 20) !== "4c0000000114020000000000c000000000000046") return;
    const flags = data.readUInt32LE(20);
    if (!(flags & 2)) return;
    const start = 0x4c + (flags & 1 ? 2 + data.readUInt16LE(0x4c) : 0);
    if (start + 28 > size) return;
    const length = data.readUInt32LE(start);
    const header = data.readUInt32LE(start + 4);
    if (length > size - start || header > length || (header !== 28 && header < 36) ||
        !(data.readUInt32LE(start + 8) & 1)) return;
    const info = data.slice(start, start + length);
    function text(ansi, unicode) {
        const wide = header >= 36 && info.readUInt32LE(unicode);
        const offset = wide || info.readUInt32LE(ansi);
        if (offset < header || offset >= length) return;
        const value = info.toString(wide ? "utf16le" : "latin1", offset);
        const end = value.indexOf("\0");
        if (end >= 0) return value.slice(0, end);
    }
    const base = text(16, 28);
    const suffix = text(24, 32);
    if (base && suffix !== undefined) return (base + suffix).toLowerCase();
}

const normalize = title => title.toLowerCase().replace(/[^a-z0-9]/g, "");
function shortcutRank(name, folder, title) {
    const description = name.slice(0, -4).replace(/^(?:play|launch|start)\s+/i, "");
    const label = normalize(description);
    // A game title may include the publisher while both its Start Menu
    // folder and shortcut use only the shorter name.
    if (title && (label === title ||
        (label.length >= 5 && title.endsWith(label) && normalize(path.basename(folder)) === label))) return 1;
    // Older games and bundled demos can have equally opaque DOS filenames.
    return /\b(?:demo|trial|register|registration|uninstall(?:er)?|remove|setup|support)\b/i.test(description) ? -1 : 0;
}

async function snapshot(prefix, title, before) {
    const files = new Map();
    const targets = new Map();
    const drive = path.join(prefix, "drive_c");
    // Many Win95 installers create C:\Publisher\Game instead of using
    // Program Files. Inside user profiles, look only for menu/desktop links.
    const folders = [{folder: drive}];
    const menu = (...parts) => folders.push({folder: path.join(...parts, "Start Menu"), shortcuts: true});
    menu(drive, "ProgramData", "Microsoft", "Windows");
    for (const {folder, shortcuts, desktop, profiles} of folders) {
        let entries;
        try {
            if (!(await fs.lstat(folder)).isDirectory()) continue;
            if (shortcuts && await fs.realpath(folder) !== path.resolve(folder)) continue;
            entries = await fs.readdir(folder, {withFileTypes: true});
        } catch (err) {
            if (shortcuts || ["ENOENT", "ENOTDIR", "EACCES", "EPERM"].includes(err.code)) continue;
            throw err;
        }
        for (const entry of entries) {
            const file = path.join(folder, entry.name);
            if (profiles) {
                if (!entry.isDirectory()) continue;
                menu(file);
                menu(file, "AppData", "Roaming", "Microsoft", "Windows");
                folders.push({folder: path.join(file, "Desktop"), shortcuts: true, desktop: true});
                continue;
            }
            if (folder === drive && entry.isDirectory() && /^users$/i.test(entry.name)) {
                folders.push({folder: file, profiles: true});
                continue;
            }
            if (folder === drive && (/^[.$]/.test(entry.name) || reservedRoot.test(entry.name))) continue;
            if (!desktop && entry.isDirectory() && !systemFolder.test(entry.name)) folders.push({folder: file, shortcuts});
            else if (entry.isFile() && (shortcuts ? /\.lnk$/i.test(entry.name) :
                /\.exe$/i.test(entry.name) && !auxiliary.test(entry.name))) {
                try {
                    const rank = shortcuts && shortcutRank(entry.name, folder, title);
                    if (shortcuts && !rank) continue;
                    const stat = await fs.lstat(file);
                    const old = before && before.get(file);
                    if (old && old.size === stat.size && old.ctimeMs === stat.ctimeMs) continue;
                    if (!stat.isFile()) continue;
                    if (before && shortcuts) {
                        const target = await shortcutTarget(file, stat.size);
                        if (target && (!targets.has(target) || rank > targets.get(target))) targets.set(target, rank);
                    } else if (!before || (stat.size >= 64 && await executable(file))) files.set(file, stat);
                } catch (err) {
                    if (!shortcuts && !["ENOENT", "ENOTDIR", "ELOOP", "EACCES", "EPERM"].includes(err.code)) throw err;
                }
            }
        }
    }
    return {files, targets};
}

// Keep each scan tied to the launched installer, even on explicit Quit or
// when Samba falls back to the installer on a second machine.
async function preparePcInstaller({prefix, game, entry, filename, refresh, interval}) {
    const title = normalize(game);
    const discGame = entry.disc && await windowsDiscGame(path.dirname(filename));
    const {files: before} = await snapshot(prefix, title);
    const original = entry.rom;
    const installer = entry.installer || original;
    let expected = original;
    let previous, timer, stopped = false, scanning = false, deadline = Infinity;
    function stop() {
        stopped = true;
        clearTimeout(timer);
        before.clear();
    }
    const matches = file => !!title && normalize(path.basename(file).slice(0, -4)) === title;
    const discTarget = file => !!discGame && path.basename(file).toLowerCase() === discGame.executable;
    const helper = file => /(?:^|[\\/])(?:support|redist|directx|prerequisites|demos?)[\\/]|(?:config(?:uration)?|settings|register|registration|demo|crashreporter|updater|patcher|_code)\.exe$/i.test(file);
    async function update() {
        const {files: now, targets} = await snapshot(prefix, title, before);
        function linked(file) {
            if (!targets.size) return 0;
            const relative = path.relative(path.join(prefix, "drive_c"), file).replace(/\//g, "\\");
            return targets.get("c:\\" + relative.toLowerCase()) || 0;
        }
        const candidates = Array.from(now.keys()).sort((a, b) =>
            discTarget(b) - discTarget(a) || linked(b) - linked(a) || matches(b) - matches(a) ||
            helper(a) - helper(b) || now.get(b).size - now.get(a).size || a.localeCompare(b));
        const signature = JSON.stringify(candidates);
        if (stopped || !candidates.length || signature === previous) return;
        // A reinstall may restore a specific executable chosen in Update Game.
        const rom = candidates.includes(original) ? original : candidates[0];
        let changed = false;
        await updateMetadataFile(filename, metadata => {
            if (stopped || metadata.discImport || metadata.rom !== expected || (metadata.installer && metadata.installer !== installer)) {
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
