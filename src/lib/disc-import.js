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
const interrupted = "Disc import was interrupted. Delete this item and add it again.";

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

    async function start(system, selection, directory) {
        if (stopping) throw new Error(interrupted);
        const disc = Array.from(scans.values()).find(item => item.system === system && selection && item.id === selection.id);
        if (!disc) throw new Error(changed);
        if (jobs.has(disc.drive) || scanning.has(disc.drive)) throw new Error(busy);
        if (!disc.tracks.some(t => t.number === selection.track)) throw new Error("Choose a track on the selected disc.");
        const job = {directory, token: randomBytes(16).toString("hex"), signal: new EventEmitter()};
        jobs.set(disc.drive, job);
        // Register completion before yielding. Shutdown can race the very
        // first mkdir, before a reader or its abort listener even exists.
        const ready = (async () => {
            await fs.mkdir(directory);
            try {
                await updateMetadataFile(path.join(directory, "metadata.json"),
                    {status: "downloading", percent: 0, discImport: job.token});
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

    async function importTrack({directory, signal, token}, disc, number) {
        const stage = path.join(directory, ".guystation-disc-" + token);
        const metadata = path.join(directory, "metadata.json");
        const update = fields => updateMetadataFile(metadata, current =>
            current.discImport === token && current.status === "downloading" ? fields : {});
        let updates = Promise.resolve(), last = 0;
        function progress(value) {
            const percent = Math.min(99, Math.floor(value));
            if (!Number.isFinite(percent) || percent <= last || signal.aborted) return;
            last = percent;
            updates = updates.then(() => update({percent})).then(progressChanged).catch(() => {});
        }
        const installed = [];
        try {
            if (signal.aborted) throw new Error(interrupted);
            await fs.mkdir(stage, {mode: 0o700});
            // Re-read the drive after the user has finished filling out the form.
            const current = await inspect(disc.drive, disc.system, signal);
            if (signal.aborted) throw new Error(interrupted);
            if (!current || current.id !== disc.id) throw new Error(changed);
            const {device, kind, fingerprint} = current;
            const track = current.tracks.find(item => item.number === number);
            let fields;
            if (kind === "windows") {
                fields = await readers.readWindows({device, directory: stage, fingerprint, progress, signal});
            } else {
                await checkMediaSpace(stage, kind, track);
                const rom = kind === "audio" ? "Track " + number + ".flac" : "Title " + number + ".mp4";
                await readers.readMedia({device, kind, track, output: path.join(stage, rom), progress, signal});
                fields = {rom};
            }
            await updates;
            if (signal.aborted) throw new Error(interrupted);
            // Publish only complete output. Save data may already have been
            // created in the new game directory during the first catalog scan.
            for (const name of await fs.readdir(stage)) {
                const target = path.join(directory, name);
                if (await fs.pathExists(target)) throw new Error("A file already exists in the game folder.");
                await fs.rename(path.join(stage, name), target);
                installed.push(target);
            }
            if (signal.aborted) throw new Error(interrupted);
            await update({...fields, status: null, percent: null, discImport: null, discError: null});
        } catch (err) {
            await updates;
            for (const file of installed) await fs.remove(file);
            await update({status: "failed", percent: null, discError: signal.aborted ? interrupted : message(err)});
        } finally {
            await fs.remove(stage);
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

module.exports = {createDiscImporter, interrupted, message};
