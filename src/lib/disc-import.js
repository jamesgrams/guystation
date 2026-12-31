"use strict";

const fs = require("fs-extra");
const path = require("path");
const {EventEmitter} = require("events");
const {createHash, randomBytes} = require("crypto");
const execFile = require("util").promisify(require("child_process").execFile);
const {updateMetadataFile} = require("./game-files");
const media = require("./disc-media");
const windows = require("./disc-windows");

const changed = "The disc changed. Scan the drive again and choose a disc.";
const busy = "This drive is already reading a disc.";
const interrupted = "Disc import was interrupted. Use Update Game to try again.";

async function fileInfo(file) {
    try { return await fs.lstat(file); }
    catch (err) { if (err.code !== "ENOENT") throw err; }
}

// The reader produces exactly one file or one Windows disc tree. Keep the
// old copy alongside it until metadata points at the complete new copy.
async function publish(directory, stage, name, previous) {
    const target = path.join(directory, name);
    const source = path.join(stage, name);
    const existing = await fileInfo(target);
    if (existing) {
        if (name === "disc") {
            if (!previous || !previous.disc) throw new Error("The game already contains an unrelated disc folder.");
            await windows.verifyWindowsDisc(directory, previous.disc);
        } else if (!previous || previous.rom !== name || !existing.isFile()) {
            throw new Error("A file already exists in the game folder.");
        }
    }
    const {ino} = await fs.lstat(source);
    const receipt = path.join(stage, "publishing.json");
    await fs.writeJson(receipt + ".tmp", {name, ino});
    await fs.rename(receipt + ".tmp", receipt);
    if (existing) await fs.rename(target, path.join(stage, "previous"));
    await fs.rename(source, target);
}

// Also called at startup if the server stopped between the two renames
// or before the metadata commit. Only undo the file we actually published.
async function rollbackDisc(directory, token) {
    if (!/^[a-f0-9]{32}$/.test(token)) return;
    const stage = path.join(directory, ".guystation-disc-" + token);
    const info = await fileInfo(stage);
    if (!info || !info.isDirectory()) return;
    const receipt = path.join(stage, "publishing.json");
    if (await fileInfo(receipt)) {
        const {name, ino} = await fs.readJson(receipt);
        if (!/^(disc|Track [0-9]+\.flac|Title [0-9]+\.mp4)$/.test(name)) throw new Error("Invalid disc import file.");
        const target = path.join(directory, name);
        const current = await fileInfo(target);
        const previous = path.join(stage, "previous");
        if (current && current.ino === ino) await fs.rename(target, path.join(stage, name));
        if (await fileInfo(previous)) {
            if (await fileInfo(target)) throw new Error("Could not restore the previous disc over a different file.");
            await fs.rename(previous, target);
        }
    }
    await fs.remove(stage);
}

function windowsReplacement(previous, fields) {
    const old = previous && previous.disc;
    if (old && old.serial && old.serial === fields.disc.serial && old.label === fields.disc.label) {
        // Installed executables live in each station's Wine prefix. Keep
        // the user's launch choice when refreshing the same physical disc.
        if (previous.installer && previous.rom && path.isAbsolute(previous.rom)) {
            const installer = fields.romCandidates.includes(previous.installer) ? previous.installer : fields.rom;
            return {disc: fields.disc, installer};
        }
        if (fields.romCandidates.includes(previous.rom)) fields.rom = previous.rom;
    } else if (old) {
        // These switches belong to the previous game's executable. Clear
        // them only when the replacement disc is successfully published.
        return {wineUseDesktopSize: null, wineAudioLatencyMs: null, ...fields, installer: null};
    }
    return {...fields, installer: null};
}

// Only enumerate kernel optical drives. A browser never supplies a device,
// source filename, extraction command, or output path.
async function driveNames() {
    return (await fs.readdir("/sys/class/block")).filter(name => /^sr\d+$/.test(name)).sort();
}

async function describe(device) {
    const {stdout} = await execFile("udevadm", ["info", "--query=property", "--name", device], {timeout: 5000});
    const properties = {};
    for (const line of stdout.split("\n")) {
        const at = line.indexOf("=");
        if (at > 0) properties[line.slice(0, at)] = line.slice(at + 1);
    }
    if (!properties.ID_CDROM_MEDIA) return null;
    const audio = Number(properties.ID_CDROM_MEDIA_TRACK_COUNT_AUDIO) > 0;
    const data = Number(properties.ID_CDROM_MEDIA_TRACK_COUNT_DATA) > 0 || !!properties.ID_FS_TYPE;
    const dvd = Object.keys(properties).some(key => /^ID_CDROM_MEDIA_DVD(?:_|$)/.test(key) && properties[key] === "1");
    return {audio, data, dvd, uuid: properties.ID_FS_UUID,
        label: (properties.ID_FS_LABEL || "").replace(/_/g, " ").trim()};
}

function message(error) {
    if (error.code === "ENOSPC") return "There is not enough free space for this disc.";
    if (error.code === "EACCES" || error.code === "EPERM") return "GuyStation needs permission to read the drive and write to the game folder.";
    return error.userMessage || (!error.code && error.message && error.message.length <= 200 ?
        error.message : "Could not read the disc. Check the disc and try again.");
}

async function checkMediaSpace(directory, kind, track) {
    const {stdout} = await execFile("df", ["-B1", "--output=avail", directory], {timeout: 5000});
    const bytes = Number(stdout.trim().split(/\s+/).pop());
    // Reserve room for CD PCM or a typical video encode, plus a safety margin.
    const estimate = track.seconds * (kind === "audio" ? 176400 : 350000);
    if (!Number.isFinite(bytes) || bytes < estimate + 64 * 1024 * 1024) throw new Error("There is not enough free space for this track.");
}

function createDiscImporter({names = driveNames, info = describe, refresh, progressChanged, readers = {...media, ...windows}} = {}) {
    const scans = new Map();
    const jobs = new Map();
    const scanning = new Set();
    let stopping = false;
    async function inspect(drive, system, signal) {
        const device = "/dev/" + drive;
        const disc = await info(device);
        if (!disc) return null;
        let kind = "windows";
        if (system === "media") {
            if (disc.audio) kind = "audio";
            else if (disc.dvd) kind = "dvd";
            else throw new Error("Insert an audio CD or DVD-Video disc for Media. Choose Windows for a game disc.");
        } else if (disc.audio && !disc.data) throw new Error("Choose Media to import tracks from an audio CD.");
        const result = kind === "windows" ? await readers.scanWindows(device) : await readers.scanMedia(device, kind, signal);
        if (!result.tracks.length) throw new Error("No tracks were found on the disc.");
        const id = createHash("sha256").update(JSON.stringify([drive, kind, disc, result.fingerprint, result.tracks])).digest("hex");
        const label = disc.label || result.label;
        return {id, drive, kind, system, device, label, tracks: result.tracks, fingerprint: result.fingerprint};
    }

    async function scan(system) {
        if (!["pc", "media"].includes(system)) throw new Error("Choose Windows or Media to import a disc.");
        const drives = await names();
        if (!drives.length) throw new Error("No optical drive found on GuyStation.");
        const errors = [];
        const discs = [];
        for (const drive of drives) {
            if (jobs.has(drive) || scanning.has(drive)) {
                errors.push(busy);
                continue;
            }
            scanning.add(drive);
            scans.delete(system + drive);
            try {
                const disc = await inspect(drive, system);
                if (!disc) continue;
                scans.set(system + drive, disc);
                const {id, kind, label, tracks} = disc;
                discs.push({id, kind, drive, label, tracks: tracks.map(({number, title, seconds}) => ({number, title, seconds}))});
            } catch (err) {
                errors.push(message(err));
            } finally { scanning.delete(drive); }
        }
        if (!discs.length) throw new Error(errors[0] || "Insert a disc into GuyStation and scan again.");
        return discs;
    }

    async function start(system, selection, directory, {replace = false} = {}) {
        if (stopping) throw new Error(interrupted);
        const disc = Array.from(scans.values()).find(item => item.system === system && selection && item.id === selection.id);
        if (!disc) throw new Error(changed);
        if (jobs.has(disc.drive) || scanning.has(disc.drive) ||
            Array.from(jobs.values()).some(job => job.directory === directory)) throw new Error(busy);
        if (!disc.tracks.some(t => t.number === selection.track)) throw new Error("Choose a track on the selected disc.");
        const job = {directory, token: randomBytes(16).toString("hex"), signal: new EventEmitter()};
        jobs.set(disc.drive, job);
        // Register completion before yielding. Shutdown can race the very
        // first mkdir, before a reader or its abort listener even exists.
        const ready = (async () => {
            const metadata = path.join(directory, "metadata.json");
            const pending = {status: "downloading", percent: 0, discImport: job.token, discError: null};
            if (replace) {
                if (!(await fs.lstat(directory)).isDirectory() || !(await fs.lstat(metadata)).isFile()) {
                    throw new Error("Select an existing game folder without links.");
                }
                await updateMetadataFile(metadata, current => {
                    if (current.isPlaylist || current.status === "downloading") throw new Error("This item cannot be replaced right now.");
                    job.previous = {...current};
                    return pending;
                });
                if (!job.previous) throw new Error("The game no longer exists.");
                return;
            }
            await fs.mkdir(directory);
            try {
                await updateMetadataFile(metadata, pending);
            } catch (err) {
                await fs.remove(directory);
                throw err;
            }
        })();
        job.done = ready.then(() => importTrack(job, disc, selection.track).catch(err => {
            console.warn("Could not finish importing the disc:", err.message);
        }), () => {}).finally(() => jobs.delete(disc.drive));
        await ready;
        if (refresh && !stopping) job.done.then(refresh).catch(err => console.warn("Could not refresh the library:", err.message));
    }

    async function importTrack({directory, signal, token, previous}, disc, number) {
        const stage = path.join(directory, ".guystation-disc-" + token);
        const metadata = path.join(directory, "metadata.json");
        async function update(fields) {
            let owned = false;
            await updateMetadataFile(metadata, current => {
                owned = current.discImport === token && current.status === "downloading";
                return owned ? fields : {};
            });
            if (!owned) throw new Error("The game changed during the disc import.");
        }
        let updates = Promise.resolve(), last = 0;
        function progress(value) {
            const percent = Math.min(99, Math.floor(value));
            if (!Number.isFinite(percent) || percent <= last || signal.aborted) return;
            last = percent;
            updates = updates.then(() => update({percent})).then(progressChanged).catch(() => {});
        }
        let created = false, fields;
        try {
            if (signal.aborted) throw new Error(interrupted);
            await fs.mkdir(stage, {mode: 0o700});
            created = true;
            // Re-read the drive after the user has finished filling out the form.
            const current = await inspect(disc.drive, disc.system, signal);
            if (signal.aborted) throw new Error(interrupted);
            if (!current || current.id !== disc.id) throw new Error(changed);
            const {device, kind, fingerprint} = current;
            const track = current.tracks.find(item => item.number === number);
            if (kind === "windows") {
                fields = await readers.readWindows({device, directory: stage, fingerprint, progress, signal});
                fields = windowsReplacement(previous, fields);
            } else {
                await checkMediaSpace(stage, kind, track);
                const rom = kind === "audio" ? "Track " + number + ".flac" : "Title " + number + ".mp4";
                await readers.readMedia({device, kind, track, output: path.join(stage, rom), progress, signal});
                fields = {rom, installer: null, disc: null, romCandidates: null};
            }
            await updates;
            if (signal.aborted) throw new Error(interrupted);
            await publish(directory, stage, kind === "windows" ? "disc" : fields.rom, previous);
            if (signal.aborted) throw new Error(interrupted);
            await update({...fields, status: null, percent: null, discImport: null, discError: null});
        } catch (err) {
            await updates;
            if (created) await rollbackDisc(directory, token);
            const restored = previous && previous.rom && !previous.status;
            await update({status: restored ? null : "failed", percent: null, discImport: restored ? null : token,
                discError: signal.aborted ? interrupted : message(err)});
            return;
        }
        // Cleanup after commit must never roll back a successful replacement.
        await fs.remove(stage);
        if (disc.system === "media" && previous && previous.rom !== fields.rom &&
            /^(Track [0-9]+\.flac|Title [0-9]+\.mp4)$/.test(previous.rom)) {
            const old = path.join(directory, previous.rom);
            const info = await fileInfo(old);
            if (info && info.isFile()) await fs.unlink(old);
        }
    }

    function cancel(directory) {
        const job = Array.from(jobs.values()).find(item => item.directory === directory);
        if (!job) return;
        job.signal.aborted = true;
        job.signal.emit("abort");
        return job.done;
    }
    function shutdown() {
        stopping = true;
        return Promise.all(Array.from(jobs.values(), job => cancel(job.directory)));
    }
    return {scan, start, cancel, shutdown};
}

module.exports = {createDiscImporter, rollbackDisc, interrupted, message};
