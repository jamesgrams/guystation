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

module.exports = { findLaunchRom, selectSaveLink };
