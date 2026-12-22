const fs = require("fs-extra");
const path = require("path");
const {createHash, randomBytes} = require("crypto");
const {streamingTitle, youtubeTitle, verifyYoutubeTitle} = require("./media-title");
const {lookupTmdb} = require("./tmdb");

const week = 7 * 24 * 60 * 60 * 1000;
const matchVersion = 3;

async function replaceFile(filename, content) {
    const temp = filename + "." + randomBytes(8).toString("hex") + ".tmp";
    try {
        await fs.writeFile(temp, content);
        await fs.rename(temp, filename);
    } finally {
        await fs.remove(temp);
    }
}

async function readRecord(filename) {
    try {
        const record = await fs.readJson(filename + ".json");
        if (!record.preview || await fs.pathExists(filename + ".jpg")) return record;
    } catch (err) { /* No usable cache yet. */ }
}

// Media shares artwork by catalog name. Browser keeps a separate record for each bookmark.
function createMediaPreviews(directory, onChange, lookup = lookupTmdb, verify = verifyYoutubeTitle) {
    const pending = new Set();
    const retryAfter = new Map();
    let worker = Promise.resolve();

    return async function mediaPreview(url, itemTitle, allowFetch, system) {
        let candidate, identity;
        if (system === "media") {
            if (typeof itemTitle !== "string") return;
            const title = itemTitle.normalize("NFKC").trim().replace(/\s+/g, " ");
            if (!title) return;
            candidate = {type: "either", title};
            identity = ["media", title.toLowerCase()];
        } else {
            candidate = streamingTitle(url) || youtubeTitle(url);
            if (!candidate) return;
            identity = [url, itemTitle];
        }
        const preferSeries = system === "browser" && candidate.type === "either" && !candidate.youtubeId;
        const baseKey = createHash("sha256").update(JSON.stringify(identity)).digest("hex");
        const key = preferSeries ? baseKey + "-tv" : baseKey;
        const filename = path.join(directory, key);
        let record = await readRecord(filename);
        if (!record && preferSeries) {
            // Legacy shared hits were unique across movies and shows.
            const previous = await readRecord(path.join(directory, baseKey));
            if (previous && previous.matchVersion === undefined && previous.preview) record = previous;
        }
        const fresh = record && record.matchVersion === matchVersion && record.checked > Date.now() - week;
        if (allowFetch && !fresh && !pending.has(key) && !(retryAfter.get(key) > Date.now())) {
            pending.add(key);
            worker = worker.then(async () => {
                const title = candidate.youtubeId ? await verify(candidate.youtubeId) : candidate;
                const match = title && await lookup({type: title.type, title: title.title || itemTitle, preferSeries});
                let preview = null;
                await fs.ensureDir(directory);
                if (match) {
                    await replaceFile(filename + ".jpg", match.poster);
                    preview = {name: match.name, summary: match.summary, releaseDate: match.releaseDate,
                        tmdb: true, cover: {url: "/systems/media/previews/" + key + ".jpg",
                            width: match.width, height: match.height}};
                }
                const next = {checked: Date.now(), matchVersion, preview};
                await replaceFile(filename + ".json", JSON.stringify(next));
                retryAfter.delete(key);
                if (preview || (record && record.preview)) onChange();
            }).catch(() => {
                // Keep existing artwork during temporary service or disk failures.
                retryAfter.set(key, Date.now() + 15 * 60 * 1000);
            }).finally(() => pending.delete(key));
        }
        return record && record.preview;
    };
}

module.exports = {createMediaPreviews};
