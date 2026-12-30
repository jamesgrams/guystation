const fs = require("fs-extra");
const path = require("path");
const { randomBytes } = require("crypto");
const sleep = require("util").promisify(setTimeout);

const SAMBA_ROM_WAIT_MS = 2000;
const SAMBA_ROM_POLL_MS = 200;

// Try the configured ROM first, then the installer for games installed separately on each host.
async function findLaunchRom(entry, locationForName, sharedRoot) {
    const candidates = [entry.rom, entry.installer].filter(Boolean).map(name => {
        const location = locationForName(name);
        const shared = sharedRoot && path.resolve(location).startsWith(sharedRoot + path.sep);
        return {name, location, shared};
    });
    const deadline = Date.now() + SAMBA_ROM_WAIT_MS;
    while( true ) {
        let waitingForShare = false;
        for( const file of candidates ) {
            if( !file.shared ) {
                if( await fs.pathExists(file.location) ) return file;
                continue;
            }
            // CIFS can still report that a removed file exists. Check that the emulator can open it.
            let fd;
            try {
                fd = await fs.open(file.location, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
            } catch(err) {
                if( err.code === "ENOENT" || err.code === "ESTALE" ) waitingForShare = true;
                continue;
            }
            await fs.close(fd);
            return file;
        }
        const remaining = deadline - Date.now();
        if( !waitingForShare || remaining <= 0 ) return null;
        await sleep(Math.min(SAMBA_ROM_POLL_MS, remaining));
    }
}

const pendingSaveLinks = new Map();

// A catalog refresh can repair the same save link as another refresh or a
// player's selection. Recheck the link once earlier updates have finished.
async function selectSaveLink(current, save, available) {
    async function update() {
        if( available ) {
            let previous;
            try {
                previous = path.basename(await fs.readlink(current));
            } catch(err) {
                // A scan must leave a real file or directory in the reserved slot alone.
                if( err.code === "EINVAL" ) return false;
                if( err.code !== "ENOENT" ) throw err;
            }
            if( previous && await fs.pathExists(current) ) return previous;
            if( available.includes(previous) ) save = previous;
        }

        // A relative target keeps the slot selected when a game folder moves.
        // Rename atomically so an emulator always sees a complete link.
        const temporary = current + "-" + randomBytes(12).toString("hex");
        await fs.symlink(save, temporary, "dir");
        try {
            await fs.rename(temporary, current);
        } catch(err) {
            await fs.unlink(temporary);
            throw err;
        }
        return save;
    }
    const previous = pendingSaveLinks.get(current);
    const operation = previous ? previous.then(update, update) : update();
    pendingSaveLinks.set(current, operation);
    try {
        return await operation;
    } finally {
        if( pendingSaveLinks.get(current) === operation ) pendingSaveLinks.delete(current);
    }
}

// A remote reader can get a cached length while another station changes the file.
async function readMetadataFile(filename) {
    for( let attempt = 0; ; attempt++ ) {
        try {
            const metadata = JSON.parse(await fs.readFile(filename, "utf8"));
            if( !metadata || typeof metadata !== "object" || Array.isArray(metadata) ) {
                throw new TypeError("Expected a game metadata object");
            }
            return metadata;
        } catch(err) {
            const transient = err instanceof SyntaxError || ["EBUSY", "ESTALE", "EINVAL"].includes(err.code);
            if( !transient || attempt === 3 ) throw err;
            await sleep(25 * (attempt + 1));
        }
    }
}

// Replacing a file on CIFS can drop its server-side permissions and briefly
// hide its name from other clients. Keep the inode, ACLs and hard links intact.
async function writeExistingMetadata(target, content) {
    const handle = await fs.promises.open(target, "r+");
    try {
        const size = (await handle.stat()).size;
        const bytes = Buffer.from(content);
        // JSON permits trailing space while a shorter replacement is truncated.
        const padded = bytes.length < size ? Buffer.alloc(size, 0x20) : bytes;
        if( padded !== bytes ) bytes.copy(padded);
        await handle.writeFile(padded);
        if( padded !== bytes ) await handle.truncate(bytes.length);
    } finally {
        await handle.close();
    }
}

// Playlist entries can link to the same game by several paths. Keep the whole
// read/modify/write operation ordered, including updates through those aliases.
let lastMetadataWrite = Promise.resolve();

function updateMetadataFile(filename, changes, createIfMissing = false) {
    const operation = lastMetadataWrite.then(async () => {
        let existing = true;
        let metadata = {};
        try {
            metadata = await readMetadataFile(filename);
        } catch(err) {
            if( err.code !== "ENOENT" ) throw err;
            // A playtime tick must not recreate a game that was removed.
            if( typeof changes === "function" && !createIfMissing ) return false;
            existing = false;
        }
        Object.assign(metadata, typeof changes === "function" ? changes(metadata) : changes);
        for( const key of Object.keys(metadata) ) {
            if( metadata[key] == null ) delete metadata[key];
        }

        const content = JSON.stringify(metadata);
        if( existing ) await writeExistingMetadata(filename, content);
        else await fs.writeFile(filename, content);
        return false;
    });
    lastMetadataWrite = operation.catch(() => {});
    return operation;
}

// Citra stores the archive's format beside the save directory. A private SD
// card disappears at Quit, so keep a copy with the corresponding save slot.
function citraSaveMetadataPath(save, target) {
    const title = path.basename(path.dirname(path.dirname(target)));
    return path.join(save, "nand_tmp", "3ds-" + title, "00000001.metadata");
}

async function restoreCitraMetadata(save, target) {
    const source = citraSaveMetadataPath(save, target);
    try {
        if (!(await fs.stat(source)).size) return false;
        await fs.copyFile(source, target + ".metadata", fs.constants.COPYFILE_EXCL);
        return true;
    } catch (err) {
        if (err.code === "ENOENT" || err.code === "EEXIST") return false;
        throw err;
    }
}

// Super Monkey Ball Jr. includes signatures for three save chips. VBA-M
// picks SRAM even though both cartridges use EEPROM. Let the emulator match
// the cartridge ID, including for renamed ROMs and existing blank SRAM files.
async function ensureVbamSaveOverrides(directory) {
    await fs.ensureDir(directory);
    const {O_APPEND, O_CREAT, O_NOFOLLOW, O_RDWR} = fs.constants;
    const file = await fs.promises.open(path.join(directory, "vba-over.ini"), O_APPEND | O_CREAT | O_NOFOLLOW | O_RDWR);
    try {
        const existing = await file.readFile("utf8");
        const sections = ["ALUE", "ALUP"].filter(id => !new RegExp("^\\s*\\[" + id + "\\]", "m").test(existing));
        // The wx frontend reads coreOptions.saveType, while its editor and
        // older versions use saveType. Preserve any user-defined sections.
        if (sections.length) await file.appendFile((existing ? "\n" : "") + sections.map(id =>
            "# Super Monkey Ball Jr.\n[" + id + "]\nsaveType=1\ncoreOptions.saveType=1\nmirroringEnabled=0\n").join("\n"));
    } finally {
        await file.close();
    }
}

// Use the same fork-specific flags for normal and private launches. Only the
// selected save and screenshot destinations differ between desktops.
function emulatorArguments(metadata, launchRom, gameDir, saveDir, screenshotsDir) {
    const args = [];
    let rom = metadata.romOnly ? launchRom.name : launchRom.location;
    if (metadata.romOnly && path.basename(metadata.command || "") === "dosbox" && path.dirname(rom) !== ".") {
        // DOSBox runs the final -c command on its mounted C: drive. A
        // nested executable needs its own working directory for data files.
        gameDir = path.dirname(launchRom.location);
        rom = path.basename(rom);
    }
    for (const [flag, separator, value] of [
        [metadata.saveDirFlag, metadata.saveDirArgType, saveDir],
        [metadata.screenshotsDirFlag, metadata.screenshotsDirArgType, screenshotsDir + path.sep]
    ]) {
        if (!flag) continue;
        if (metadata.optionPrefix) args.push(metadata.optionPrefix);
        if (separator === " ") args.push(flag, value);
        else args.push(flag + separator + value);
    }
    for (const flag of metadata.extraFlags || []) {
        args.push(flag.replace("GAME_DIRECTORY_PLACEHOLDER", () => gameDir));
    }
    if (metadata.argsFirst) args.push(rom);
    else args.unshift(rom);
    return args;
}

module.exports = { findLaunchRom, selectSaveLink, readMetadataFile, updateMetadataFile, emulatorArguments, ensureVbamSaveOverrides,
    citraSaveMetadataPath, restoreCitraMetadata };
