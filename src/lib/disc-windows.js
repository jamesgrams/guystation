"use strict";

const {promises: fs, constants} = require("fs");
const path = require("path");
const os = require("os");
const {spawn} = require("child_process");
const {createHash, randomBytes} = require("crypto");
const execFile = require("util").promisify(require("child_process").execFile);

const SECTOR = 2048;
const MIB = 1024 * 1024;
const WINE_BOOT_TIMEOUT = 120000;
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
            // Hybrid Mac/PC discs store resource forks as ISO associated
            // files with the same name as the data file Windows sees.
            if (record[25] & 0x04) continue;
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

async function verifyWindowsDisc(directory, disc) {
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

    return root;
}

// Wine refuses to create a prefix in another user's home. The station can
// launch as a different account from the desktop user, including under sudo.
// Only create missing directories. Never take ownership of existing installs.
async function ensureWinePrefix(prefix) {
    try {
        await fs.mkdir(prefix, {recursive: true, mode: 0o700});
        if ((await fs.stat(prefix)).uid !== process.geteuid()) {
            fail("The Wine folder belongs to another account. Use the account that owns it to run GuyStation.");
        }
        await fs.access(prefix, constants.R_OK | constants.W_OK | constants.X_OK);
    } catch (err) {
        if (err.userMessage) throw err;
        if (err.code === "ENOSPC") fail("There isn't enough space for the Wine folder.");
        fail("GuyStation couldn't create or write to the Wine folder. Check its permissions.");
    }
}

// Never point the raw-device link (e.g. e::) at an ISO file. Wine can then
// report the host filesystem's label instead of the CD volume's. A CD-ROM
// drive plus the two .windows-* files gives it the original label and serial.
async function attachWindowsDisc({prefix, directory, disc, win95 = false, indexed = false, host = process.env}) {
    const root = await verifyWindowsDisc(directory, disc);
    const env = {...host, WINEPREFIX: prefix, WINEDEBUG: "-all"};
    if (win95) {
        env.WINEARCH = "win32";
        env.CUPS_SERVER = "/dev/null";
        env.WINEDLLOVERRIDES = ["mscoree,mshtml,winemenubuilder.exe=", env.WINEDLLOVERRIDES].filter(Boolean).join(";");
    }
    const wine = async (command, args, timeout = 20000) => {
        try { await execFile(command, args, {env, timeout}); }
        catch (err) {
            if (err.code === "ENOENT") fail("Install Wine on GuyStation to use Windows game discs.");
            if (command === "wineserver") fail("Close other Wine programs and try launching the disc again.");
            if (command === "wineboot") fail("Wine couldn't initialize the Windows installation for this disc. Check the Wine folder permissions.");
            fail("Wine couldn't configure the virtual CD drive. Check the Windows setup in GuyStation.");
        }
    };
    const registry = path.join(prefix, "system.reg");
    const devices = path.join(prefix, "dosdevices");
    const mount = path.join(prefix, ".guystation-disc");
    const marker = path.relative(devices, mount);
    try {
        await ensureWinePrefix(prefix);
        // Let Wine allocate its own real devices first, including an empty
        // drive that has a d:: entry but no d: link until media is inserted.
        try { await fs.access(registry); }
        catch (err) {
            if (err.code !== "ENOENT") throw err;
            await wine("wineboot", ["-i"], WINE_BOOT_TIMEOUT);
        }
        if (win95) {
            // Only change the version in our own per-disc prefix. Repeat
            // setup after an interrupted wineboot, but not on every launch.
            const marker = path.join(prefix, ".guystation-win95");
            try { await fs.access(marker); }
            catch (err) {
                if (err.code !== "ENOENT") throw err;
                await wine("winecfg", ["-v", "win95"]);
                // Wine's client-side surface maps 8-bit images to the
                // static system colors, losing the game's animated palette.
                for (const [name, value] of [["PrivateColorMap", "Y"], ["ClientSideGraphics", "N"], ["ClientSideWithRender", "N"]]) {
                    await wine("wine", ["reg", "add", "HKCU\\Software\\Wine\\X11 Driver", "/v", name,
                        "/t", "REG_SZ", "/d", value, "/f"]);
                }
                await wine("wineserver", ["-w"]);
                await fs.writeFile(marker, "", {flag: "wx"});
            }
        }
        const current = await symlinkTarget(mount);
        // Wine caches volume information for the life of the prefix's
        // server. Wait for a previous game to finish without killing it.
        if (current !== root || indexed) await wine("wineserver", ["-w"]);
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

// Compatibility hints come only from bounded regular files. Never run a
// disc's AutoRun program or interpret its strings as commands.
async function discProbe(file, limit) {
    const {O_RDONLY, O_NOFOLLOW, O_NONBLOCK} = require("fs").constants;
    const handle = await fs.open(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    try {
        const stat = await handle.stat();
        if (!stat.isFile() || !stat.size || stat.size > limit) return;
        const data = Buffer.alloc(stat.size);
        if ((await handle.read(data, 0, data.length, 0)).bytesRead === data.length) return data;
    } finally { await handle.close(); }
}

// Isolate Win16 setup and the game it installs from the normal 64-bit
// prefix. Keep the same prefix across renames and Samba mount changes.
async function windowsDiscProfile(prefix, disc, rom) {
    const ordinary = {prefix};
    if (!disc || !/^[0-9a-f]{8}$/.test(disc.serial) || !/\.exe$/i.test(rom.location)) return ordinary;
    const key = createHash("sha256").update(JSON.stringify([disc.label, disc.serial])).digest("hex").slice(0, 16);
    const privatePrefix = prefix + "-guystation-win95-" + key;
    const installed = path.resolve(rom.location).startsWith(path.join(privatePrefix, "drive_c") + path.sep);
    // Don't silently move existing installations (and their saves) to a
    // different prefix. A Win16 installer can also install a Win32 game.
    if (!installed && !/^disc\//i.test(rom.name)) return ordinary;
    const data = await discProbe(rom.location, 8 * MIB).catch(() => null);
    const offset = data && data.length >= 64 && data.readUInt16LE(0) === 0x5a4d && data.readUInt32LE(60);
    const win16 = offset >= 64 && offset + 64 <= data.length &&
        data.readUInt16LE(offset) === 0x454e && data[offset + 54] === 2;
    if (!win16 && !installed) return ordinary;
    // A 16-bit executable alone isn't a reason to impose a 256-color desktop.
    const indexed = win16 && /(?:must be in|requires?|only runs? in|set (?:to|for))\s+(?:an? )?256[ -]colou?rs?\b|\bpaletti[sz]ed device\b/i.test(data.toString("latin1"));
    const profile = {prefix: privatePrefix, win95: true, indexed};
    // Win16 NE import names are length-prefixed. Only the Miles streaming
    // driver needs the shorter waveOut read-ahead.
    const imports = ["MSS16", "AIL_WAVEOUTOPEN", "AIL_LOAD_SAMPLE_BUFFER"];
    if (win16 && imports.every(name => data.includes(String.fromCharCode(name.length) + name))) {
        profile.milesStreaming = true;
    }
    return profile;
}

const defaultHelpers = path.resolve(__dirname, "../../node_modules/.guystation");
async function windowsDiscEnvironment(host, profile, helpers = defaultHelpers) {
    const env = {...host, WINEPREFIX: profile.prefix};
    if (!profile.win95) return env;
    // Modern printer drivers can crash old print dialogs on startup. Keep
    // printer discovery off from wineboot onwards in the private prefix.
    env.WINEARCH = "win32";
    env.CUPS_SERVER = "/dev/null";
    function useModules(folder, names) {
        env.WINEPATH = ["Z:" + folder.replace(/\//g, "\\"), env.WINEPATH].filter(Boolean).join(";");
        env.WINEDLLOVERRIDES = [names + "=n,b", env.WINEDLLOVERRIDES].filter(Boolean).join(";");
    }
    if (profile.indexed) {
        const folder = path.join(helpers, "win16");
        try {
            await fs.access(path.join(helpers, "indexed-display"), require("fs").constants.X_OK);
            for (const name of ["gdi.exe16", "user.exe16"]) await fs.access(path.join(folder, name));
        } catch (_) { fail("This game needs 256-color support. Run sh scripts/build-native.sh and sh scripts/install-wine-legacy.sh on GuyStation."); }
        useModules(folder, "gdi.exe16,user.exe16");
    }
    if (profile.milesStreaming) {
        const audio = path.join(helpers, "win16", "audio");
        // Existing installations can still use Wine's own audio modules.
        try {
            for (const name of ["mmsystem.dll16", "gswinmm.dll"]) await fs.access(path.join(audio, name));
        } catch (_) { return env; }
        useModules(audio, "mmsystem.dll16");
    }
    return env;
}

async function peStrings(file) {
    const data = await discProbe(file, 8 * MIB);
    if (!data || data.length < 64 || data.readUInt16LE(0) !== 0x5a4d) return;
    const pe = data.readUInt32LE(0x3c);
    if (pe < 64 || pe + 26 > data.length || data.readUInt32LE(pe) !== 0x4550 ||
        data.readUInt16LE(pe + 4) !== 0x14c || data.readUInt16LE(pe + 24) !== 0x10b) return;
    const strings = data.toString("latin1").toLowerCase();
    const contains = token => strings.includes("\0" + token.toLowerCase() + "\0");
    // A PE import has a two-byte hint before its name, not always a NUL.
    const imports = token => strings.includes(token.toLowerCase() + "\0");
    const legacyGui = pe + 94 <= data.length && data.readUInt16LE(pe + 20) >= 70 &&
        data.readUInt16LE(pe + 92) === 2 && data.readUInt16LE(pe + 72) <= 4;
    return {contains, imports, legacyGui};
}

// WinG and early GDI games often copy a fixed-size bitmap into a much
// larger window. Keep modern renderers on their usual accelerated display.
function legacyBitmapGame({imports, legacyGui}) {
    const wing = ["wing32.dll", "WinGCreateDC", "WinGBitBlt"].every(imports);
    const gdi = legacyGui && imports("gdi32.dll") && imports("winmm.dll") &&
        ["SetDIBitsToDevice", "StretchDIBits", "CreateDIBSection"].some(imports) &&
        ["SelectPalette", "RealizePalette", "SetDIBColorTable"].some(imports);
    return (wing || gdi) && !["ddraw.dll", "d3dim.dll", "d3d8.dll", "d3d9.dll", "d3d10.dll", "d3d11.dll",
        "d3d12.dll", "opengl32.dll", "vulkan-1.dll", "glide2x.dll", "glide3x.dll"].some(imports);
}

// Some CD launchers start Game.exe with a data directory as the sole
// argument. Require the launcher itself to name both, and the same disc
// marker to appear at the root and in that directory.
async function cdDataGame(directory) {
    const root = path.join(directory, "disc");
    if (!(await fs.lstat(root)).isDirectory()) return;
    const entries = await fs.readdir(root, {withFileTypes: true});
    const loader = entries.find(item => item.isFile() && /^autorun\.exe$/i.test(item.name));
    if (!loader) return;
    const pe = await peStrings(path.join(root, loader.name));
    if (!pe || !pe.contains("game.exe")) return;
    const {contains} = pe;
    const dirs = new Map(entries.filter(item => item.isDirectory()).map(item => [item.name.toLowerCase(), item.name]));
    for (const item of entries) {
        if (!item.isFile() || !/^[a-z0-9][a-z0-9 _.-]*\.dat$/i.test(item.name)) continue;
        const folder = dirs.get(item.name.slice(0, -4).toLowerCase());
        if (!folder || !contains(folder + "\\CD\\")) continue;
        const inside = await fs.readdir(path.join(root, folder), {withFileTypes: true});
        const subdir = inside.find(entry => entry.isDirectory() && /^cd$/i.test(entry.name));
        if (!subdir) continue;
        const cd = path.join(root, folder, subdir.name);
        const copies = await fs.readdir(cd, {withFileTypes: true});
        const match = copies.find(entry => entry.isFile() && entry.name.toLowerCase() === item.name.toLowerCase());
        if (!match) continue;
        const marker = await discProbe(path.join(root, item.name), 64 * 1024);
        const copy = await discProbe(path.join(cd, match.name), 64 * 1024);
        if (marker && copy && marker.equals(copy)) {
            return {executable: "game.exe", dataPath: "\\" + folder + "\\" + subdir.name + "\\", marker: item.name};
        }
    }
}

async function windowsDiscGame(directory, installed) {
    try {
        // The installer monitor only needs a hint to rank new executables.
        if (!installed) {
            const game = await cdDataGame(directory);
            return game && {executable: game.executable};
        }
        if (!path.isAbsolute(installed) || !/\.exe$/i.test(installed)) return;
        const executable = path.basename(installed).toLowerCase();
        if (/^(?:setup|install|uninst|autorun|isinst|dxsetup|unwise)/.test(executable)) return;
        const pe = await peStrings(installed);
        if (!pe) return;
        if (legacyBitmapGame(pe)) return {executable, scaledDepth: 24};
        const {contains} = pe;
        if (!directory || !contains("d3d8.dll") || !contains("Direct3DCreate8")) return;
        if (["/width", "/height", "/windowed"].every(contains)) {
            const profile = {executable, wineUseDesktopSize: true};
            // The tested DirectSound engine needs a little extra buffering.
            // A DirectSound import alone doesn't identify this engine.
            if (["dsound.dll", "/lowqualitysound", "/highqualitysound"].every(contains)) profile.wineAudioLatencyMs = 60;
            return profile;
        }
        const game = await cdDataGame(directory);
        if (game && executable === game.executable && contains(game.marker)) {
            return {executable, dataPath: game.dataPath, desktop: true};
        }
    } catch (_) { return; }
}

// Use the resolved local filename for detection. On a Samba station the
// configured path may belong to a different account or fall back to setup.
async function prepareWindowsGame({prefix, directory, entry, rom, host = process.env}) {
    const profile = await windowsDiscProfile(prefix, entry.disc, rom);
    const env = await windowsDiscEnvironment(host, profile);
    const drive = entry.disc && await attachWindowsDisc({...profile, directory, disc: entry.disc, host});
    const installedDisc = entry.disc && path.isAbsolute(rom.name);
    const game = rom.name !== entry.installer && !profile.indexed &&
        await windowsDiscGame(installedDisc ? directory : null, rom.location);
    const scaledDepth = profile.indexed ? 8 : game && !entry.wineUseDesktopSize ? game.scaledDepth : undefined;
    return {
        env, indexed: !!profile.indexed, scaledDepth, desktop: !!(scaledDepth || (game && game.desktop)),
        dataPath: game && game.dataPath ? drive + game.dataPath : undefined,
        settings: {...game, ...entry}
    };
}

// Some older games switch the physical output to 640x480 and can hang before
// drawing its first frame. Give Wine a fullscreen, single-mode X display.
// The host window keeps the launch tag for Home, resume and screencast input.
async function startDiscDesktop(host, pulse = host, scaledDepth) {
    const scaled = scaledDepth === 8 || scaledDepth === 24;
    const id = randomBytes(12).toString("hex");
    const title = "GuyStation-" + id;
    const auth = path.join(os.tmpdir(), title + ".Xauthority");
    // A single FamilyWild entry with an empty display number lets Xephyr
    // allocate a free display before we know its number. Only this server
    // receives the cookie, never the user's normal X11 authentication file.
    const cookie = Buffer.concat([Buffer.from([255, 255, 0, 0, 0, 0, 0, 18]),
        Buffer.from("MIT-MAGIC-COOKIE-1"), Buffer.from([0, 16]), randomBytes(16)]);
    await fs.writeFile(auth, cookie, {flag: "wx", mode: 0o600});
    let server, manager, presenter, timer, closing;
    function stop() {
        if (closing) return closing;
        process.removeListener("exit", stop);
        clearTimeout(timer);
        if (presenter) presenter.kill();
        if (manager) manager.kill();
        if (server) server.kill();
        closing = fs.unlink(auth).catch(() => {});
        return closing;
    }
    process.once("exit", stop);
    try {
        const display = await new Promise((resolve, reject) => {
            const mode = scaled ? ["-screen", "0", scaledDepth === 8 ? "640x480x8" : "1024x768x24", "-cc", scaledDepth === 8 ? "3" : "4"] :
                ["-fullscreen", "-no-host-grab", "-title", title];
            server = spawn(scaled ? "Xvfb" : "Xephyr", ["-displayfd", "3", "-auth", auth, "-nolisten", "tcp",
                "-noreset", ...mode], {env: host, stdio: ["ignore", "ignore", "ignore", "pipe"]});
            timer = setTimeout(() => reject(new Error("Wine display timed out")), 5000);
            server.once("error", reject);
            server.once("exit", () => { stop(); reject(new Error("Wine display closed")); });
            server.stdio[3].once("error", reject);
            server.stdio[3].once("data", data => resolve(data.toString().trim()));
        });
        clearTimeout(timer);
        if (!/^\d+$/.test(display)) throw new Error("Invalid Wine display");
        const env = {...host, DISPLAY: ":" + display, XAUTHORITY: auth};
        // The nested X server has no PulseAudio properties. Under sudo Wine
        // would otherwise open the first ALSA card instead of the TV audio.
        if (!env.PULSE_SERVER && pulse.PULSE_RUNTIME_PATH) {
            env.PULSE_SERVER = "unix:" + path.join(pulse.PULSE_RUNTIME_PATH, "native");
        }
        const options = {env: host, timeout: 3000};
        if (scaled) {
            await new Promise((resolve, reject) => {
                presenter = spawn(path.join(defaultHelpers, "indexed-display"), [env.DISPLAY, auth, "GuyStation PC"],
                    {env: host, stdio: ["ignore", "pipe", "ignore"]});
                timer = setTimeout(() => reject(new Error("Scaled display timed out")), 5000);
                presenter.once("error", reject);
                presenter.once("exit", () => { stop(); reject(new Error("Scaled display closed")); });
                presenter.stdout.once("data", () => resolve());
            });
            clearTimeout(timer);
        } else {
            // Xephyr doesn't publish a PID by default. Tag only our unique window.
            const {stdout} = await execFile("xdotool", ["search", "--sync", "--onlyvisible", "--name", "^" + title + "$"], options);
            const window = stdout.trim();
            if (!/^\d+$/.test(window)) throw new Error("Missing Wine display window");
            await execFile("xprop", ["-id", window, "-f", "_NET_WM_PID", "32c", "-set", "_NET_WM_PID", String(server.pid)], options);
            await execFile("xdotool", ["set_window", "--name", "GuyStation PC", window], options);
        }
        manager = spawn("openbox", ["--sm-disable"], {env, stdio: "ignore"});
        manager.once("error", stop);
        for (let i = 0; !closing && i < 40; ++i) {
            const check = await execFile("xprop", ["-root", "_NET_SUPPORTING_WM_CHECK"], {env, timeout: 1000});
            if (!closing && /0x[0-9a-f]+/i.test(check.stdout)) return {env, stop};
            await new Promise(resolve => setTimeout(resolve, 50));
        }
        throw new Error("Wine display unavailable");
    } catch (err) {
        await stop();
        throw err;
    }
}

// Early InstallShield launchers can reject a machine with more than 2 GB
// of RAM. Identify the installer by its companion files, never by game name.
async function installerEnvironment(rom, env, helpers = defaultHelpers) {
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

module.exports = {WINE_BOOT_TIMEOUT, scanWindows, readWindows, ensureWinePrefix, verifyWindowsDisc, prepareWindowsGame, attachWindowsDisc, windowsDiscProfile, windowsDiscEnvironment,
    windowsDiscGame, startDiscDesktop, installerEnvironment};
