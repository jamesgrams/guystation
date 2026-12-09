const fs = require("fs-extra");
const path = require("path");
const { randomBytes } = require("crypto");

const pending = new Map();

// A catalog refresh can repair the same save link as another refresh or a
// player's selection. Recheck the link once earlier updates have finished.
module.exports = async function selectSaveLink(current, save, available) {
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
    const previous = pending.get(current);
    const operation = previous ? previous.then(update, update) : update();
    pending.set(current, operation);
    try {
        return await operation;
    } finally {
        if( pending.get(current) === operation ) pending.delete(current);
    }
};
