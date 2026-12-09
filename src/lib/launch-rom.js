const fs = require("fs-extra");
const path = require("path");
const sleep = require("util").promisify(setTimeout);

const SAMBA_ROM_WAIT_MS = 2000;
const SAMBA_ROM_POLL_MS = 200;

// Try the configured ROM first, then the installer for games installed separately on each host.
module.exports = async function findLaunchRom(entry, locationForName, sharedRoot) {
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
};
