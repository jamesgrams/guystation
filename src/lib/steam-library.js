const fs = require("fs");
const path = require("path");
const {jpegDimensions} = require("./tmdb");
const fsp = fs.promises;

// Steam writes its own KeyValues files. Only read them; catalog changes never go to Steam.
async function readVdf(file) {
    const handle = await fsp.open(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
    let text;
    try {
        const stat = await handle.stat();
        if (!stat.isFile()) throw new Error("Expected a Steam metadata file");
        text = (await readBytes(handle, 0, stat.size)).toString("utf8");
    } finally { await handle.close(); }
    const tokens = text.match(/"(?:\\.|[^"\\])*"|\/\/[^\r\n]*|[{}]|[^\s{}"]+/g) || [];
    const root = Object.create(null);
    const stack = [root];
    let key = null;
    for (const token of tokens) {
        if (token.startsWith("//")) continue;
        const current = stack[stack.length - 1];
        if (token === "{") {
            if (key === null) throw new Error("Invalid VDF object");
            current[key] = Object.create(null);
            stack.push(current[key]);
            key = null;
        } else if (token === "}") {
            if (key !== null || stack.length < 2) throw new Error("Invalid VDF end");
            stack.pop();
        } else {
            const value = token[0] === '"' ? token.slice(1, -1).replace(/\\(["\\])/g, "$1") : token;
            if (key === null) key = value.toLowerCase();
            else { current[key] = value; key = null; }
        }
    }
    if (key !== null || stack.length !== 1) throw new Error("Incomplete VDF");
    return root;
}

async function installedApps(root) {
    const libraries = new Set([root]);
    for (const location of ["steamapps", "config"]) {
        const file = await readVdf(path.join(root, location, "libraryfolders.vdf")).catch(() => ({}));
        for (const [key, entry] of Object.entries(file.libraryfolders || {})) {
            const dir = typeof entry === "string" ? entry : entry.path;
            if (/^\d+$/.test(key) && typeof dir === "string" && path.isAbsolute(dir) && entry.mounted !== "0") libraries.add(dir);
        }
    }
    const apps = new Map();
    for (const library of libraries) {
        const dir = path.join(library, "steamapps");
        const files = await fsp.readdir(dir).catch(() => []);
        for (const file of files) {
            const match = /^appmanifest_([1-9]\d*)\.acf$/.exec(file);
            if (!match || apps.has(match[1]) || Number(match[1]) > 0xffffffff) continue;
            const {appstate} = await readVdf(path.join(dir, file)).catch(() => ({}));
            if (!appstate || appstate.appid !== match[1] || typeof appstate.name !== "string" || !appstate.name.trim()) continue;
            // FullyInstalled can coexist with UpdateRequired or AppRunning.
            const state = Number(appstate.stateflags);
            if (!(state & 4) || (state & (1 | 32 | 128 | 2048))) continue;
            const install = appstate.installdir;
            if (typeof install !== "string" || !install || install === "." || install === ".." || path.basename(install) !== install) continue;
            const directory = path.join(dir, "common", install);
            const stat = await fsp.stat(directory).catch(() => null);
            if (stat && stat.isDirectory()) apps.set(match[1], {name: appstate.name.trim(), directory, running: !!(state & 64)});
        }
    }
    return apps;
}

// appcache/appinfo formats: https://github.com/xPaw/SteamAppInfo#appinfovdf
// Read just the index of a current shard. Its per-app summary includes Steam's app type.
async function readBytes(handle, offset, size) {
    if (!Number.isSafeInteger(size) || size < 0 || size > 64 * 1024 * 1024) throw new Error("Invalid appinfo block size");
    const bytes = Buffer.alloc(size);
    let loaded = 0;
    while (loaded < size) {
        const result = await handle.read(bytes, loaded, size - loaded, offset + loaded);
        if (!result.bytesRead) throw new Error("Incomplete appinfo block");
        loaded += result.bytesRead;
    }
    return bytes;
}

async function shardGameIds(handle) {
    const header = await readBytes(handle, 0, 44);
    if (header.readUInt32LE(0) !== 0x0756442a) return [];
    const index = await readBytes(handle, 44, header.readUInt32LE(20));
    const games = [];
    let pos = 0;
    for (let i = 0; i < header.readUInt32LE(16); i++) {
        const id = index.readUInt32LE(pos);
        const end = pos + 16 + index.readUInt32LE(pos + 12);
        if (end > index.length || pos + 57 > end) break;
        const type = index.readUInt32LE(pos + 53);
        if (type === 1 || type === 8) games.push(String(id)); // Game or playable demo.
        pos = end;
    }
    return games;
}

// Older clients keep a single appinfo.vdf. Inspect common/type only for installed apps.
function readLegacyType(data, keys) {
    const stack = [];
    let pos = 0;
    function string() {
        const end = data.indexOf(0, pos);
        if (end < 0) throw new Error("Incomplete appinfo string");
        const value = data.toString("utf8", pos, end);
        pos = end + 1;
        return value;
    }
    while (pos < data.length) {
        const type = data[pos++];
        if (type === 8) { stack.pop(); continue; }
        let key;
        if (keys) {
            key = keys[data.readUInt32LE(pos)];
            pos += 4;
        } else key = string();
        if (type === 0) stack.push(key);
        else if (type === 1) {
            const value = string();
            if (stack.length === 2 && stack[0] === "appinfo" && stack[1] === "common" && key === "type") return value.toLowerCase();
        } else if (type === 5) {
            while (pos + 2 <= data.length && data.readUInt16LE(pos)) pos += 2;
            pos += 2;
        } else if ([2, 3, 4, 6].includes(type)) pos += 4;
        else if (type === 7 || type === 10) pos += 8;
        else return null;
    }
    return null;
}

async function legacyGameIds(handle, size, installed) {
    const header = await readBytes(handle, 0, 16);
    const magic = header.readUInt32LE(0);
    if (magic < 0x07564427 || magic > 0x07564429) return [];
    let end = size, pos = 8, keys;
    if (magic === 0x07564429) {
        end = header.readUInt32LE(8) + header.readUInt32LE(12) * 0x100000000;
        if (end < 16 || end > size - 4) return [];
        const table = await readBytes(handle, end, size - end);
        keys = table.toString("utf8", 4).split("\0");
        pos = 16;
    }
    const games = [];
    let block = Buffer.alloc(0), start = 0;
    // Buffer sequential headers, skipping the bulk of large records for uninstalled games.
    while (pos + 8 <= end) {
        if (pos + 8 > start + block.length) {
            start = pos;
            block = await readBytes(handle, pos, Math.min(65536, end - pos));
        }
        const id = block.readUInt32LE(pos - start);
        if (!id) break;
        const length = block.readUInt32LE(pos + 4 - start);
        const prefix = magic === 0x07564427 ? 40 : 60;
        if (length <= prefix || pos + 8 + length > end) break;
        if (installed.has(String(id))) {
            const data = await readBytes(handle, pos + 8 + prefix, length - prefix);
            const type = readLegacyType(data, keys);
            if (type === "game" || type === "demo") games.push(String(id));
        }
        pos += 8 + length;
    }
    return games;
}

async function gameIds(root, installed, cache) {
    const appcache = path.join(root, "appcache");
    const shardDir = path.join(appcache, "appinfo");
    const shards = (await fsp.readdir(shardDir).catch(() => [])).filter(file => /^appinfo_[\da-f]{2}\.vdf$/i.test(file));
    // The low byte of the MurmurHash3 finalizer selects the app's shard.
    const needed = new Set();
    for (const id of installed.keys()) {
        let hash = Number(id);
        hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
        hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
        needed.add((hash ^ (hash >>> 16)) & 255);
    }
    const files = shards.length
        ? shards.filter(file => needed.has(parseInt(file.slice(8, 10), 16))).map(file => path.join(shardDir, file))
        : [path.join(appcache, "appinfo.vdf")];
    const installedKey = shards.length ? "" : Array.from(installed.keys()).sort().join(",");
    const games = new Set();
    for (const file of files) {
        const stat = await fsp.stat(file).catch(() => null);
        if (!stat || !stat.isFile()) continue;
        const revision = [stat.ino, stat.mtimeMs, stat.ctimeMs, stat.size, installedKey].join(":");
        let item = cache.get(file);
        if (!item || item.revision !== revision) {
            const handle = await fsp.open(file, "r").catch(() => null);
            if (!handle) continue;
            try {
                const ids = shards.length ? await shardGameIds(handle) : await legacyGameIds(handle, stat.size, installed);
                item = {revision, ids};
                cache.set(file, item);
            } catch (_) { continue; } // Steam may be replacing its cache. Retry on the next scan.
            finally { await handle.close(); }
        }
        for (const id of item.ids) if (installed.has(id)) games.add(id);
    }
    return games;
}

async function portrait(cacheDir, id, flatFiles) {
    const dir = path.join(cacheDir, id);
    const entries = await fsp.readdir(dir, {withFileTypes: true}).catch(() => []);
    const files = entries.filter(entry => entry.isFile()).map(entry => entry.name);
    const groups = [[dir, files, ""]];
    for (const entry of entries) {
        if (entry.isDirectory() && /^[a-f\d]{40}$/i.test(entry.name)) {
            const subdir = path.join(dir, entry.name);
            groups.push([subdir, await fsp.readdir(subdir).catch(() => []), ""]);
        }
    }
    groups.push([cacheDir, flatFiles, id + "_"]);
    for (const [folder, names, prefix] of groups) {
        for (const name of names) {
            if (!name.startsWith(prefix) || !/^library_(?:600x900|capsule)(?:_2x)?\.(?:jpg|jpeg|png|webp)$/i.test(name.slice(prefix.length))) continue;
            const file = path.join(folder, name);
            if (await fsp.realpath(file).catch(() => null) === file) return file;
        }
    }
    // Some Steam revisions use the content hash itself as the image filename.
    // Select portrait artwork by its dimensions; icon and header art sit alongside it.
    for (const name of files) {
        if (!/^[a-f\d]{40}\.jpe?g$/i.test(name)) continue;
        const file = path.join(dir, name);
        if (await fsp.realpath(file).catch(() => null) !== file) continue;
        const handle = await fsp.open(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK).catch(() => null);
        if (!handle) continue;
        try {
            const stat = await handle.stat();
            if (!stat.isFile() || stat.size > 16 * 1024 * 1024) continue;
            const size = jpegDimensions(await readBytes(handle, 0, Math.min(65536, stat.size)));
            if (size && size.width >= 150 && size.width * 3 === size.height * 2) return file;
        } catch (_) { /* A cache image can disappear during discovery. */ }
        finally { await handle.close(); }
    }
    return null;
}

async function installedClient(root) {
    async function executable(relative) {
        const file = await fsp.stat(path.join(root, relative)).catch(() => null);
        return !!(file && file.isFile() && (file.mode & 0o111));
    }
    return await executable("steam.sh") &&
        (await executable("steamrt64/steam") || await executable("ubuntu12_32/steam"));
}

async function initializedSteam(root) {
    const apps = await fsp.stat(path.join(root, "steamapps")).catch(() => null);
    // steamapps is created after first sign-in. The downloaded client can already launch.
    return !!(apps && apps.isDirectory()) || installedClient(root);
}

function createSteamLibrary(home) {
    const candidates = [
        [".local/share/Steam", "native"], [".steam/steam", "native"], [".steam/root", "native"],
        ["snap/steam/common/.local/share/Steam", "snap"]
    ];
    const types = new Map();
    let result = null, lastScan = 0, pending, covers = new Map();

    async function findRoots(accept) {
        const roots = new Map();
        for (const [relative, launcher] of candidates) {
            const root = await fsp.realpath(path.join(home, relative)).catch(() => null);
            if (!root) continue;
            if (!await accept(root)) continue;
            // A native-looking ~/.steam alias can point at Snap's private installation.
            // Keep separate native clients first when both own the same installed app.
            if (launcher === "snap") roots.delete(root);
            roots.set(root, launcher);
        }
        return roots;
    }

    async function getClient() {
        // A stale steamapps directory alone cannot open the desktop Library.
        for (const [steamRoot, launcher] of await findRoots(installedClient)) return {steamRoot, launcher};
        return null;
    }

    async function refresh() {
        const roots = await findRoots(initializedSteam);
        const apps = new Map(), images = new Map();
        for (const [root, launcher] of roots) {
            const installed = await installedApps(root);
            if (!installed.size) continue;
            const games = await gameIds(root, installed, types);
            const cacheDir = path.join(root, "appcache", "librarycache");
            const names = await fsp.readdir(cacheDir).catch(() => []);
            const flat = new Map();
            for (const name of names) {
                const match = /^(\d+)_library_/i.exec(name);
                if (!match) continue;
                if (!flat.has(match[1])) flat.set(match[1], []);
                flat.get(match[1]).push(name);
            }
            for (const appId of games) {
                if (apps.has(appId)) continue;
                const coverPath = await portrait(cacheDir, appId, flat.get(appId) || []);
                if (coverPath) images.set(appId, coverPath);
                apps.set(appId, {appId, name: installed.get(appId).name, launcher, steamRoot: root, coverPath});
            }
        }
        covers = images;
        result = roots.size ? Array.from(apps.values()).sort((a, b) => a.name.localeCompare(b.name) || Number(a.appId) - Number(b.appId)) : null;
        if (result) {
            const counts = new Map();
            for (const app of result) counts.set(app.name, (counts.get(app.name) || 0) + 1);
            for (const app of result) if (counts.get(app.name) > 1) app.name += " (" + app.appId + ")";
        }
        lastScan = Date.now();
        return result;
    }
    function scan(force = false) {
        if (pending) return pending;
        if (!force && Date.now() - lastScan < 5000) return Promise.resolve(result);
        pending = refresh().finally(() => { pending = null; });
        return pending;
    }
    async function readCover(appId) {
        const file = covers.get(String(appId));
        if (!file) return null;
        // The server can be root. Recheck the opened descriptor, including parent directories,
        // in case Steam's user-writable artwork cache changed since discovery.
        const handle = await fsp.open(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK).catch(() => null);
        if (!handle) return null;
        try {
            if (await fsp.readlink("/proc/self/fd/" + handle.fd) !== file) return null;
            const stat = await handle.stat();
            if (!stat.isFile() || stat.size < 12 || stat.size > 16 * 1024 * 1024) return null;
            const data = await readBytes(handle, 0, stat.size);
            if (data.readUInt16BE(0) === 0xffd8 && data.readUInt16BE(data.length - 2) === 0xffd9) return {data, type: "image/jpeg"};
            if (data.slice(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return {data, type: "image/png"};
            if (data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP") return {data, type: "image/webp"};
            return null;
        } catch (_) { return null; }
        finally { await handle.close(); }
    }
    // Steam's running client dispatches ordinary launches on its own desktop.
    // Only start known standalone Linux layouts on the private display.
    async function shadowGame(appId) {
        const game = (await scan(true) || []).find(entry => entry.appId === appId);
        if (!game) throw new Error("This Steam game is no longer installed on this station.");
        const installed = await installedApps(game.steamRoot);
        const app = installed.get(appId);
        if (!app || app.running) throw new Error("Check that the game is installed and closed in Steam.");
        const root = await fsp.realpath(app.directory);
        const scout = installed.get("1070560");
        const runtime = path.join(scout ? scout.directory : path.join(path.dirname(app.directory), "SteamLinuxRuntime"), "steam-runtime");
        const scumm = path.join(root, "ScummVM_Linux");
        const executable = file => fsp.lstat(file).then(stat => stat.isFile() && (stat.mode & 0o111), () => false);
        if (await executable(path.join(scumm, "scummvm"))) {
            return {engine: "scummvm", directory: scumm, runtime, save: path.join(root, "Saves")};
        }
        if (appId === "391540" && await executable(path.join(root, "runner"))) {
            const profile = game.launcher === "snap" ? path.join(home, "snap/steam/common") : home;
            return {engine: "undertale", directory: root, runtime, save: path.join(profile, ".config/UNDERTALE")};
        }
        throw new Error("This Steam game needs the regular launcher. Use the rocket to play it on GuyStation.");
    }
    return {scan, readCover, getClient, shadowGame};
}

module.exports = {createSteamLibrary};
