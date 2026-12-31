"use strict";

const crypto = require("crypto");
const fs = require("fs-extra");
const path = require("path");
const {jpegDimensions} = require("./tmdb");
const scrypt = require("util").promisify(crypto.scrypt);
const progressFields = ["sessions", "lastLaunched", "favorite", "seconds", "track"];
const animalIcons = new Set(fs.readdirSync(path.join(__dirname, "../../assets/animals"), {withFileTypes: true})
    .filter(file => file.isFile() && /^[a-z-]+\.svg$/.test(file.name)).map(file => file.name.slice(0, -4)));
const jpegPrefix = "data:image/jpeg;base64,";

// Photos are cropped by the browser. Store only the small thumbnail itself,
// never the original file, a user-supplied path or a URL to fetch later.
function validIcon(icon) {
    if (icon === undefined || icon === "") return true;
    if (typeof icon !== "string" || icon.length > 48 * 1024) return false;
    if (!icon.startsWith(jpegPrefix)) return animalIcons.has(icon);
    const encoded = icon.slice(jpegPrefix.length);
    const jpeg = Buffer.from(encoded, "base64");
    const size = jpegDimensions(jpeg);
    if (!size || size.width !== 160 || size.height !== 160 || jpeg.toString("base64") !== encoded) return false;
    // A frame header alone can report dimensions even if the scan was truncated.
    const scan = jpeg.indexOf("\xff\xda", "latin1");
    if (scan < 0 || scan + 4 > jpeg.length) return false;
    const header = jpeg.readUInt16BE(scan + 2);
    return header >= 8 && scan + 2 + header < jpeg.length - 2 && jpeg.readUInt16BE(jpeg.length - 2) === 0xffd9;
}

function validId(id) {
    return typeof id === "string" && (id === "default" || /^[a-f0-9]{24}$/.test(id));
}

function validDevice(device) {
    return typeof device === "string" && /^[a-f0-9]{32}$/.test(device);
}

// A profile explicitly selected on a device stays selected even when it
// happens to match the TV. A missing or stale selection follows the TV.
function deviceProfile({devices, profiles}, device) {
    if (devices && validDevice(device)) return profiles.find(p => p.id === devices[device]);
}

// Leave the original player's games and save locations intact. Each additional
// player gets an opaque ID so a rename never moves files or changes history.
class Players {
    constructor(file) {
        this.file = file;
        this.state = {active: "default", profiles: [{id: "default", name: "Default", blocked: []}]};
        // Keep one catalog per player, shared by all browsers using it.
        // Device keys and running session handles stay out of these snapshots.
        this.catalogs = new Map();
        this.systems = [];
        this.failed = 0;
        this.retryAt = 0;
    }

    async load() {
        let data;
        try { data = await fs.readJson(this.file); }
        catch(err) { if (err.code === "ENOENT") return; throw err; }
        if (!Array.isArray(data.profiles) || !data.profiles.some(p => p.id === data.active) ||
            !data.profiles.every(p => validId(p.id) && typeof p.name === "string" && Array.isArray(p.blocked))) {
            throw new Error("Invalid player profiles in " + this.file);
        }
        // An older station may not have the same set of animal icons.
        for (const profile of data.profiles) if (!validIcon(profile.icon)) delete profile.icon;
        this.state = data;
    }

    get current() {
        return this.shared || this.state.profiles.find(p => p.id === this.state.active);
    }

    forDevice(device) {
        return deviceProfile(this.state, device) || this.current;
    }

    // A Samba player uses the storage station's catalog and save links. Never
    // accept a filesystem segment from the network without checking its format.
    follow(profile) {
        if (!profile) profile = {id: "default", name: "Default", blocked: []};
        if (!validId(profile.id) || typeof profile.name !== "string" || !Array.isArray(profile.blocked)) {
            throw new Error("Invalid player from the shared library");
        }
        this.shared = {id: profile.id, name: profile.name, blocked: profile.blocked};
        if (profile.icon && validIcon(profile.icon)) this.shared.icon = profile.icon;
    }

    catalog(systems) {
        this.published = this.current;
        this.systems = Object.keys(systems);
        for (const system of this.current.blocked) delete systems[system];
    }

    list(device) {
        const {profiles, pin} = this.state;
        const selected = deviceProfile(this.state, device);
        const tv = this.current.id;
        // Keep a way to lift a restriction if a system is temporarily offline.
        const systems = [...new Set([...this.systems, ...profiles.flatMap(p => p.blocked)])];
        return {active: selected ? selected.id : tv, tv, independent: !!selected, profiles, hasPin: !!pin, systems};
    }

    async authorize(pin) {
        if (!this.state.pin) return;
        if (Date.now() < this.retryAt) throw new Error("Wait a minute before trying the PIN again.");
        const {salt, digest} = this.state.pin;
        if (typeof pin !== "string" || !/^\d{4,8}$/.test(pin) ||
            !crypto.timingSafeEqual(await scrypt(pin, salt, 32), Buffer.from(digest, "hex"))) {
            if (++this.failed >= 5) {
                this.retryAt = Date.now() + 60000;
                this.failed = 0;
            }
            throw new Error("Enter the correct parent PIN.");
        }
        this.failed = 0;
    }

    async change({action, id, name, blocked, icon, pin, newPin}, device) {
        if (device !== undefined && !validDevice(device)) throw new Error("Invalid player device.");
        const next = {...this.state, profiles: this.state.profiles.slice()};
        const index = next.profiles.findIndex(p => p.id === id);
        const select = playerId => {
            if (device) next.devices = {...next.devices, [device]: playerId};
            else next.active = playerId;
        };
        if ((action !== "switch" && action !== "follow") || this.forDevice(device).blocked.length) await this.authorize(pin);
        if (action === "switch") {
            if (index < 0) throw new Error("Choose an existing player.");
            select(id);
        } else if (action === "follow") {
            if (!device) throw new Error("Choose a device to follow GuyStation.");
            next.devices = {...next.devices};
            delete next.devices[device];
            if (!Object.keys(next.devices).length) delete next.devices;
        } else if (action === "pin") {
            if (newPin === "" && next.pin) {
                if (next.profiles.some(p => p.blocked.length)) throw new Error("Allow all systems for every player before removing the PIN.");
                delete next.pin;
            } else {
                if (typeof newPin !== "string" || !/^\d{4,8}$/.test(newPin)) throw new Error("Choose a PIN of 4 to 8 digits.");
                const salt = crypto.randomBytes(16).toString("hex");
                next.pin = {salt, digest: (await scrypt(newPin, salt, 32)).toString("hex")};
            }
        } else if (action === "create" || action === "edit") {
            if (action === "edit" && index < 0) throw new Error("Choose an existing player.");
            name = typeof name === "string" ? name.trim() : "";
            if (!name || name.length > 32) throw new Error("Use a player name of 1 to 32 characters.");
            if (next.profiles.some(p => (action === "create" || p.id !== id) && p.name.toLowerCase() === name.toLowerCase())) {
                throw new Error("That player name is already in use.");
            }
            const available = this.list().systems;
            if (!Array.isArray(blocked) || !blocked.every(key => available.includes(key))) throw new Error("Choose valid systems.");
            if (blocked.length && !next.pin) throw new Error("Set a parent PIN before blocking systems.");
            if (this.systems.length && this.systems.every(key => blocked.includes(key))) throw new Error("Leave at least one system available.");
            if (action === "edit" && icon === undefined) icon = next.profiles[index].icon;
            if (!validIcon(icon)) throw new Error("Choose an animal or upload a valid profile picture.");
            const picture = icon ? {icon} : {};
            if (action === "create") {
                const created = crypto.randomBytes(12).toString("hex");
                next.profiles.push({id: created, name, blocked, ...picture});
                select(created);
            } else {
                next.profiles[index] = {id, name, blocked: [...new Set(blocked)], ...picture};
            }
        } else throw new Error("Unknown player action.");

        const tmp = this.file + "." + crypto.randomBytes(8).toString("hex");
        try {
            await fs.writeJson(tmp, next, {mode: 0o600, flag: "wx"});
            await fs.rename(tmp, this.file);
        } finally {
            await fs.remove(tmp);
        }
        this.state = next;
    }

    progress(metadata, profile = this.current) {
        const id = profile.id;
        return id === "default" ? metadata : (metadata.players && metadata.players[id]) || {};
    }

    // Capture the owner before queuing a metadata write. A final playtime tick
    // or a delayed artwork lookup may finish after the menu switches player.
    changes(update, profile = this.current) {
        const id = profile.id;
        if (id === "default") return update;
        const merge = metadata => {
            const previous = (metadata.players && metadata.players[id]) || {};
            const view = {...metadata};
            for (const key of progressFields) delete view[key];
            const changes = {...(typeof update === "function" ? update(Object.assign(view, previous)) : update)};
            const progress = {...previous};
            let changed = false;
            for (const key of progressFields) {
                if (!Object.prototype.hasOwnProperty.call(changes, key)) continue;
                if (changes[key] == null) delete progress[key];
                else progress[key] = changes[key];
                delete changes[key];
                changed = true;
            }
            if (changed) changes.players = {...metadata.players, [id]: progress};
            return changes;
        };
        // Plain objects create new game metadata. Keep that behavior intact.
        if (typeof update !== "function" && !progressFields.some(key => Object.prototype.hasOwnProperty.call(update, key))) return update;
        return merge;
    }
}

module.exports = Players;
