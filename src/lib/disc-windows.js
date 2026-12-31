"use strict";

const fs = require("fs").promises;
const path = require("path");
const {createHash, randomBytes} = require("crypto");
const execFile = require("util").promisify(require("child_process").execFile);

const SECTOR = 2048;
const MIB = 1024 * 1024;
const invalid = "This disc doesn't have a readable ISO 9660 or Joliet Windows filesystem.";
const changed = "The disc changed. Scan the drive again.";
const noSpace = "There isn't enough free space for this Windows disc.";

function fail(message) {
    throw Object.assign(new Error(message), {userMessage: message});
}

function check(signal) {
    if (signal && signal.aborted) fail("Disc import cancelled.");
}

async function readAt(handle, buffer, offset, signal) {
    let done = 0, retries = 0, block = MIB;
    while (done < buffer.length) {
        check(signal);
        try {
            const length = Math.min(buffer.length - done, block);
            const result = await handle.read(buffer, done, length, offset + done);
            if (!result.bytesRead) fail("The disc ended before all the files could be read.");
            done += result.bytesRead;
            retries = 0;
            block = Math.min(block * 2, MIB);
        } catch (err) {
            // A large read can fail at any sector. Retry from the first byte
            // we still need and never silently zero-fill a damaged file.
            if (err.code !== "EIO" || ++retries > 2) throw err;
            block = SECTOR;
        }
    }
    return buffer;
}

async function withDisc(device, action) {
    let handle;
    try {
        handle = await fs.open(device, "r");
        return await action(handle);
    } catch (err) {
        if (err.userMessage) throw err;
        if (err.code === "ENOSPC" || err.code === "EDQUOT") fail(noSpace);
        if (err.code === "ENOMEDIUM") fail("Insert a Windows game disc and scan again.");
        if (err.code === "EACCES") fail("GuyStation needs permission to read the drive and write to the game folder.");
        if (err.code === "EIO") fail("Couldn't read the entire disc. Check for scratches or dirt and try again.");
        fail("Couldn't read the Windows disc or save its files.");
    } finally {
        if (handle) await handle.close();
    }
}

function decode(bytes, joliet) {
    if (!joliet) return bytes.toString("latin1");
    if (bytes.length % 2) fail(invalid);
    return Buffer.from(bytes).swap16().toString("utf16le");
}

// Windows sees Joliet's original long names, even on discs that also have
// Unix Rock Ridge entries. Only read ISO directory records and file data,
// never the Unix symlink, ownership or special-device extensions.
async function volume(handle, signal) {
    const hash = createHash("sha256");
    let primary, joliet;
    for (let i = 16; i < 48; ++i) {
        const block = await readAt(handle, Buffer.alloc(SECTOR), i * SECTOR, signal);
        if (block.toString("ascii", 1, 6) !== "CD001") fail(invalid);
        hash.update(block);
        if (block[0] === 255) break;
        if (block[0] === 1) primary = block;
        if (block[0] === 2 && /^%\/[CE@]$/.test(block.toString("ascii", 88, 91))) joliet = block;
    }
    const block = joliet || primary;
    if (!primary || block.readUInt16LE(128) !== SECTOR) fail(invalid);
    const size = block.readUInt32LE(80) * SECTOR;
    if (!size || size > 9 * 1024 * MIB || size !== block.readUInt32BE(84) * SECTOR) fail(invalid);
    const label = decode(block.slice(40, 72), joliet).split("\0")[0].trim();
    // ISO volume serial as reported by Windows NT and Wine for a CD.
    const serial = Buffer.alloc(4);
    block.forEach((v, i) => { serial[i % 4] += v; });
    const root = extent(block.slice(156), size);
    if (!root.folder || root.size < SECTOR) fail(invalid);
    hash.update(await readAt(handle, Buffer.alloc(SECTOR), root.offset, signal));
    return {label, serial: serial.toString("hex"), size, root, joliet, fingerprint: hash.digest("hex")};
}

function extent(record, total) {
    const offset = (record.readUInt32LE(2) + record[1]) * SECTOR;
    const size = record.readUInt32LE(10);
    if (offset + size > total || record[26] || record[27] || (record[25] & 128)) fail(invalid);
    return {offset, size, folder: !!(record[25] & 2)};
}

async function scanWindows(device) {
    const {label, fingerprint} = await withDisc(device, handle => volume(handle));
    return {label, fingerprint, tracks: [{number: 1, title: label || "Windows game", seconds: 0}]};
}

async function contents(handle, info, signal) {
    const folders = [{...info.root, name: ""}];
    const files = [], visited = new Set();
    let size = 0, directoryBytes = 0;
    for (const folder of folders) {
        directoryBytes += folder.size;
        if (visited.has(folder.offset) || directoryBytes > 32 * MIB || folder.size > 8 * MIB) fail(invalid);
        visited.add(folder.offset);
        const data = await readAt(handle, Buffer.alloc(folder.size), folder.offset, signal);
        const names = new Set();
        for (let at = 0; at < data.length;) {
            const length = data[at];
            if (!length) { at += SECTOR - at % SECTOR; continue; }
            if (length < 34 || at + length > data.length) fail(invalid);
            const record = data.slice(at, at + length);
            at += length;
            if (record[32] === 1 && record[33] <= 1) continue; // Self and parent
            if (!record[32] || 33 + record[32] > length) fail(invalid);
            const entry = extent(record, info.size);
            const name = decode(record.slice(33, 33 + record[32]), info.joliet).replace(/\.?;\d+$/, "");
            const lower = name.toLowerCase();
            if (!name || /[\x00-\x1f\\/:*?"<>|]|[. ]$/.test(name) || names.has(lower) ||
                (!folder.name && [".windows-label", ".windows-serial"].includes(lower))) fail(invalid);
            names.add(lower);
            entry.name = path.join(folder.name, name);
            if (entry.name.length > 2048 || folders.length + files.length >= 100000) fail(invalid);
            if (entry.folder) folders.push(entry);
            else {
                size += entry.size;
                if (size > info.size * 2) fail(invalid);
                files.push(entry);
            }
        }
    }
    // Reading in sector order avoids a seek for every file on a slow drive.
    files.sort((a, b) => a.offset - b.offset);
    return {folders, files, size};
}

// Prefer the main installer to a much larger bundled runtime, game binary
// or PDF reader. Keep the other programs available under Update Game.
function programs(files) {
    function score({name}) {
        if (/(^|\/)(?:redist|directx\d*|drivers?|extras?|manuals?|support|demos?|patches)(\/|$)/i.test(name)) return 0;
        const base = path.basename(name);
        if (/^(setup|install)\.(exe|msi)$/i.test(base)) return 5;
        if (/^(autorun|launch|launcher|start|browse)\.exe$/i.test(base)) return 4;
        if (/\.msi$/i.test(base) || /(?:setup|install).*\.exe$/i.test(base)) return 3;
        return name.includes("/") ? 1 : 2;
    }
    return files.filter(file => file.size && /\.(?:exe|msi)$/i.test(file.name))
        .sort((a, b) => score(b) - score(a) || a.name.split("/").length - b.name.split("/").length || b.size - a.size)
        .map(file => path.join("disc", file.name));
}

async function readWindows({device, directory, fingerprint, progress = () => {}, signal}) {
    return withDisc(device, async handle => {
        const info = await volume(handle, signal);
        if (fingerprint && fingerprint !== info.fingerprint) fail(changed);
        const {folders, files, size} = await contents(handle, info, signal);
        const romCandidates = programs(files);
        if (!romCandidates.length) fail("No Windows installer or game (.exe or .msi) found on this disc.");
        const {stdout} = await execFile("df", ["-B1", "--output=avail", "--", directory], {timeout: 10000});
        const free = Number(stdout.trim().split("\n").pop());
        if (!Number.isFinite(free) || free < size + 64 * MIB + (files.length + folders.length) * 4096) fail(noSpace);

        const root = path.join(directory, "disc");
        for (const folder of folders) {
            check(signal);
            await fs.mkdir(path.join(root, folder.name));
        }
        const buffer = Buffer.alloc(MIB);
        let written = 0, percent = -1;
        for (const file of files) {
            check(signal);
            const out = await fs.open(path.join(root, file.name), "wx", 0o444);
            try {
                for (let pos = 0; pos < file.size;) {
                    const chunk = buffer.slice(0, Math.min(buffer.length, file.size - pos));
                    try { await readAt(handle, chunk, file.offset + pos, signal); }
                    catch (err) {
                        if (err.code !== "EIO") throw err;
                        const name = file.name.length > 100 ? "…" + file.name.slice(-99) : file.name;
                        fail("Couldn't read “" + name + "” from the disc. Check for scratches or dirt and try again.");
                    }
                    await out.writeFile(chunk);
                    pos += chunk.length;
                    written += chunk.length;
                    const next = Math.floor(written * 99 / size);
                    if (next !== percent) progress(percent = next);
                }
            } finally { await out.close(); }
        }
        if ((await volume(handle, signal)).fingerprint !== info.fingerprint) fail(changed);
        await fs.writeFile(path.join(root, ".windows-label"), info.label, {flag: "wx", mode: 0o444});
        await fs.writeFile(path.join(root, ".windows-serial"), info.serial, {flag: "wx", mode: 0o444});
        progress(100);
        return {rom: romCandidates[0], romCandidates, disc: {kind: "windows", label: info.label, serial: info.serial}};
    });
}

async function symlinkTarget(file) {
    try { return await fs.readlink(file); }
    catch (err) {
        if (err.code === "ENOENT") return null;
        if (err.code === "EINVAL") return false; // A user-owned regular file or directory.
        throw err;
    }
}

// Never point the raw-device link (e.g. e::) at an ISO file. Wine can then
// report the host filesystem's label instead of the CD volume's. A CD-ROM
// drive plus the two .windows-* files gives it the original label and serial.
async function attachWindowsDisc({prefix, directory, disc}) {
    const root = path.resolve(directory, "disc");
    const missing = "The saved Windows disc is missing or incomplete. Import it again.";
    if (!disc || disc.kind !== "windows" || typeof disc.label !== "string" || !/^[0-9a-f]{8}$/.test(disc.serial)) fail(missing);
    try {
        if (!(await fs.lstat(root)).isDirectory()) fail(missing);
        for (const key of ["label", "serial"]) {
            const filename = path.join(root, ".windows-" + key);
            const stat = await fs.lstat(filename);
            if (!stat.isFile() || stat.size > 128 || await fs.readFile(filename, "utf8") !== disc[key]) fail(missing);
        }
    } catch (err) { fail(missing); }

    const env = {...process.env, WINEPREFIX: prefix, WINEDEBUG: "-all"};
    const wine = async (command, args, timeout = 20000) => {
        try { await execFile(command, args, {env, timeout}); }
        catch (err) {
            if (err.code === "ENOENT") fail("Install Wine on GuyStation to use Windows game discs.");
            if (command === "wineserver") fail("Close other Wine programs and try launching the disc again.");
            fail("Wine couldn't configure the virtual CD drive. Check the Windows setup in GuyStation.");
        }
    };
    const registry = path.join(prefix, "system.reg");
    const devices = path.join(prefix, "dosdevices");
    const mount = path.join(prefix, ".guystation-disc");
    const marker = path.relative(devices, mount);
    try {
        // Let Wine allocate its own real devices first, including an empty
        // drive that has a d:: entry but no d: link until media is inserted.
        try { await fs.access(registry); }
        catch (err) {
            if (err.code !== "ENOENT") throw err;
            await wine("wineboot", ["-i"], 120000);
        }
        const current = await symlinkTarget(mount);
        // Wine caches volume information for the life of the prefix's
        // server. Wait for a previous game to finish without killing it.
        if (current !== root) await wine("wineserver", ["-w"]);
        const config = await fs.readFile(registry, "utf8");
        const drives = config.split(/^\[/m).find(key => /^Software\\\\Wine\\\\Drives\]/i.test(key)) || "";
        const links = await fs.readdir(devices);
        const letters = "defghijklmnopqrstuvwxy".split("").map(letter => letter + ":");
        let drive;
        for (const letter of letters) {
            if (links.includes(letter) && await symlinkTarget(path.join(devices, letter)) === marker) {
                drive = letter;
                break;
            }
        }
        const conflict = "Wine's GuyStation CD drive is in use. Check the drive mappings in winecfg.";
        if (drive) {
            if (links.includes(drive + ":") || current === false) fail(conflict);
        } else {
            if (current !== null) fail(conflict);
            drive = letters.find(letter => !links.includes(letter) && !links.includes(letter + ":") &&
                !drives.toLowerCase().includes('"' + letter + '"='));
            if (!drive) fail("There is no free Wine drive letter for this game disc.");
            await fs.symlink(marker, path.join(devices, drive));
        }
        if (!drives.toLowerCase().includes('"' + drive + '"="cdrom"')) {
            const view = /^#arch=win64$/m.test(config) ? "/reg:64" : "/reg:32";
            await wine("wine", ["reg", "add", "HKLM\\Software\\Wine\\Drives", "/v", drive,
                "/t", "REG_SZ", "/d", "cdrom", "/f", view]);
            await wine("wineserver", ["-w"]);
        }
        if (current !== root) {
            const temp = mount + "-" + randomBytes(8).toString("hex");
            await fs.symlink(root, temp);
            try {
                if (await symlinkTarget(mount) !== current) fail(conflict);
                await fs.rename(temp, mount);
            } catch (err) {
                await fs.unlink(temp);
                throw err;
            }
        }
        return drive.toUpperCase();
    } catch (err) {
        if (err.userMessage) throw err;
        fail("Couldn't set up the saved disc in Wine. Check the Wine prefix and its permissions.");
    }
}

// Early InstallShield launchers can reject a machine with more than 2 GB
// of RAM. Identify the installer by its companion files, never by game name.
async function installerEnvironment(rom, env, helpers = path.resolve("node_modules/.guystation")) {
    if (!/^disc\//i.test(rom.name) || !/^setup\.exe$/i.test(path.basename(rom.name))) return env;
    const names = (await fs.readdir(path.dirname(rom.location))).map(name => name.toLowerCase());
    if (!names.includes("ikernel.ex_") || !names.includes("setup.inx")) return env;
    for (const arch of ["i386", "x86_64"]) {
        try { await fs.access(path.join(helpers, "lib", arch + "-linux-gnu", "installer-memory.so")); }
        catch (_) { return env; } // Other architectures can still run their usual Wine installer.
    }
    const helper = path.join(helpers, "$LIB", "installer-memory.so");
    return {...env, LD_PRELOAD: [helper, env.LD_PRELOAD].filter(Boolean).join(":")};
}

module.exports = {scanWindows, readWindows, attachWindowsDisc, installerEnvironment};
