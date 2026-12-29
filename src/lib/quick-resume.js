"use strict";

const fs = require("fs-extra");
const path = require("path");
const os = require("os");
const {createHash, randomBytes} = require("crypto");
const {createGunzip} = require("zlib");
const {promisify} = require("util");
const {readEzNativeIni} = require("./ez-config-files");
const sleep = promisify(setTimeout);
const filename = ".guystation-resume";
const maxSize = 32 * 1024 * 1024;
const formats = {
    snes: ["snes9x-gtk", /\.(smc|sfc)$/i],
    gba: ["visualboyadvance-m", /\.gba$/i],
    n64: ["mupen64plus", /\.(z64|n64|v64)$/i]
};

function supports(system, command, rom) {
    const format = formats[system];
    return Array.isArray(format) && path.basename(command || "") === format[0] && format[1].test(rom);
}

function digest(data) {
    return createHash("sha256").update(data).digest("hex");
}

// Bind the exact snapshot bytes to their target console and cartridge.
async function stateHash(system, rom, state) {
    const hash = createHash("sha256").update(system).update(digest(state));
    for await (const data of fs.createReadStream(rom)) hash.update(data);
    return hash.digest("hex");
}

// Refuse symlinks, incomplete writes and unbounded input from a shared drive.
async function readFile(file) {
    const fd = await fs.promises.open(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    try {
        const stat = await fd.stat();
        if (!stat.isFile() || stat.size > maxSize) throw new Error("Invalid Quick Resume file.");
        return await fd.readFile();
    } finally { await fd.close(); }
}

// The three forks write gzip streams. Reading to EOF also checks the trailer
// and CRC, which matters for Mupen's asynchronous background writer.
async function validState(system, state, rom) {
    if (state.length < 18) return false;
    const stream = createGunzip();
    stream.end(state);
    let size = 0, first;
    try {
        for await (const chunk of stream) {
            if (!first) first = chunk;
            size += chunk.length;
            if (size > maxSize) return false;
        }
    } catch (_) { return false; }
    if (size < 128 * 1024) return false;
    if (system === "snes") return first.toString("ascii", 0, 9) === "#!s9xsnp:";
    if (system === "n64") return first.toString("ascii", 0, 8) === "M64+SAVE";
    const file = await fs.promises.open(rom, "r");
    try {
        const header = Buffer.alloc(16);
        const {bytesRead} = await file.read(header, 0, 16, 0xa0);
        return bytesRead === 16 && first.slice(4, 20).equals(header);
    } finally { await file.close(); }
}

// Include the physical player/save path so a stale modal cannot restore or
// discard a different player's snapshot, even for an identically named save.
async function info(save) {
    const stat = await fs.lstat(path.join(save, filename)).catch(err => {
        if (err.code !== "ENOENT") throw err;
    });
    if (!stat || !stat.isFile()) return null;
    return {savedAt: stat.mtimeMs, token: digest(JSON.stringify([await fs.realpath(save), stat.ino, stat.mtimeMs, stat.size]))};
}

async function checkedFile(save, token) {
    const current = await info(save);
    if (!current || current.token !== token) throw new Error("Quick Resume changed. Reopen Quick Resume.");
    return path.join(save, filename);
}

async function discard(save, token) {
    await fs.unlink(await checkedFile(save, token));
}

async function load(save, token, system, rom) {
    const bytes = await readFile(await checkedFile(save, token));
    const state = bytes.slice(64);
    if (bytes.slice(0, 64).toString() !== await stateHash(system, rom, state) || !await validState(system, state, rom)) {
        throw new Error("This Quick Resume is damaged or belongs to a different ROM.");
    }
    return state;
}

async function publish(save, system, rom, state) {
    const target = path.join(save, filename);
    const temp = target + "." + randomBytes(10).toString("hex");
    const bytes = Buffer.concat([Buffer.from(await stateHash(system, rom, state)), state]);
    const file = await fs.promises.open(temp, "wx", 0o600);
    try {
        try {
            await file.writeFile(bytes);
            await file.sync();
        } finally { await file.close(); }
        if (!(await readFile(temp)).equals(bytes)) throw new Error("Could not verify the suspended game.");
        await fs.rename(temp, target);
    } finally { await fs.unlink(temp).catch(() => {}); }
}

// Use the emulator's normal state directory. Never claim an occupied slot,
// replace a user's custom binding, or replace their live EZ Config profile.
async function prepare({system, rom, save, home, state}) {
    const config = process.env.XDG_CONFIG_HOME || path.join(home, ".config");
    const folder = path.dirname(rom);
    const stem = path.parse(rom).name;
    const original = await fs.stat(rom);
    const session = {id: randomBytes(12).toString("hex"), system, save, rom, args: [], env: {}};
    let temp, staged;
    session.close = async () => {
        if (staged) await removeUnchanged(staged, state);
        if (temp) await fs.remove(temp);
    };
    try {
        const privateDir = async () => temp || (temp = await fs.mkdtemp(path.join(os.tmpdir(), "guystation-resume-")));
        const read = async name => readEzNativeIni(await fs.readFile(path.join(config, name), "utf8").catch(err => {
            if (err.code !== "ENOENT") throw err;
            return "";
        }), false, " = ");
        if (system === "snes") {
            const ini = await read("snes9x/snes9x.conf");
            const shortcuts = ini.values.Shortcuts || (ini.values.Shortcuts = {});
            if ((shortcuts.QuickSave009 && shortcuts.QuickSave009 !== "Unset") ||
                Object.values(shortcuts).includes("Keyboard Ctrl+Shift+F9")) {
                throw new Error("Snes9x already uses the Quick Resume shortcut or slot.");
            }
            shortcuts.QuickSave009 = "Keyboard Ctrl+Shift+F9";
            session.env.XDG_CONFIG_HOME = await privateDir();
            await fs.outputFile(path.join(temp, "snes9x/snes9x.conf"), ini.stringify());
            session.directory = ini.values.Files && ini.values.Files.SaveStateDirectory || folder;
            session.slot = stem + ".009";
            session.keys = ["ctrl+shift+F9"];
        } else if (system === "gba") {
            const name = "visualboyadvance-m/vbam.ini";
            const ini = await read(name);
            const keyboard = ini.values.Keyboard || {};
            if (keyboard.SaveGame10 || Object.values(keyboard).some(value => /shift\+f10/i.test(value))) {
                throw new Error("VBA-M slot 10 has a custom shortcut.");
            }
            session.directory = ini.values.General && ini.values.General.StateDir || folder;
            if (!path.isAbsolute(session.directory)) throw new Error("Quick Resume needs an absolute state directory.");
            session.slot = stem + "-10.sgm";
            session.keys = ["shift+F10"];
            if (state) {
                // VBA-M only autoloads the newest slot. Stage a new file
                // exclusively, keeping the original profile and slots intact.
                const cfg = path.join(await privateDir(), "vbam.ini");
                await fs.writeFile(cfg, ini.stringify());
                session.args.push("--config", cfg, "General/AutoLoadLastState=1");
                const file = path.join(session.directory, stem + "-09.sgm");
                await fs.writeFile(file, state, {flag: "wx", mode: 0o600});
                staged = file;
                const stagedTime = (await fs.stat(file)).mtimeMs;
                for (let i = 1; i <= 10; i++) {
                    if (i === 9) continue;
                    const other = path.join(session.directory, stem + "-" + String(i).padStart(2, "0") + ".sgm");
                    if (await fs.pathExists(other) && (await fs.stat(other)).mtimeMs >= stagedTime - 1000) {
                        throw new Error("Another VBA-M state is newer. Quick Resume won't load the wrong slot.");
                    }
                }
            }
        } else {
            const {values} = await read("mupen64plus/mupen64plus.cfg");
            const core = values.Core || {}, events = values.CoreEvents || {};
            if (/true|1/i.test(core.AutoStateSlotIncrement || "") ||
                (events["Kbd Mapping Slot 9"] || "57") !== "57" || (events["Kbd Mapping Save State"] || "286") !== "286") {
                throw new Error("Quick Resume requires the default N64 save shortcuts and fixed slots.");
            }
            session.directory = (core.SaveStatePath || "").replace(/^"|"$/g, "") ||
                path.join(process.env.XDG_DATA_HOME || path.join(home, ".local/share"), "mupen64plus/save");
            session.keys = ["9", "F5"];
        }
        if (!path.isAbsolute(session.directory)) throw new Error("Quick Resume needs an absolute state directory.");
        if (state && system !== "gba") {
            const file = path.join(await privateDir(), "resume");
            await fs.writeFile(file, state);
            session.args.push(system === "snes" ? "-snapshot" : "--savestate", file);
        }
        session.unchanged = async () => {
            const current = await fs.stat(rom);
            return original.ino === current.ino && original.size === current.size && original.mtimeMs === current.mtimeMs;
        };
        return session;
    } catch (err) {
        await session.close();
        throw err;
    }
}

async function removeUnchanged(file, bytes) {
    try {
        if ((await readFile(file)).equals(bytes)) await fs.unlink(file);
    } catch (_) { /* An emulator may have moved or replaced the slot. */ }
}

async function suspend(session, send, stillPlaying) {
    const {directory, slot, system, save, rom} = session;
    async function files() {
        try {
            // Mupen derives its filename from the cartridge header or an entry
            // in its ROM database. Do not guess which existing file it may use.
            return (await fs.readdir(directory)).filter(name => slot ? name === slot : /\.st\d$/i.test(name));
        } catch (err) {
            if (err.code === "ENOENT" && system === "n64") return []; // Created on first save.
            throw err;
        }
    }
    if (!await session.unchanged() || !stillPlaying()) throw new Error("The running game changed.");
    if ((await files()).length) throw new Error("An emulator save slot is in use. Quick Resume won't overwrite it.");
    await send(session.keys);
    for (let attempt = 0; attempt < 60 && stillPlaying(); attempt++) {
        await sleep(100);
        const names = await files();
        if (names.length !== 1 || (!slot && !/\.st9$/i.test(names[0]))) continue;
        const file = path.join(directory, names[0]);
        const state = await readFile(file);
        if (!await validState(system, state, rom)) continue;
        if (!stillPlaying() || !await session.unchanged()) throw new Error("The running game changed.");
        await publish(save, system, rom, state);
        await removeUnchanged(file, state);
        return;
    }
    throw new Error("The emulator didn't write a complete state. The game hasn't been closed.");
}

module.exports = {supports, info, discard, load, prepare, suspend};
