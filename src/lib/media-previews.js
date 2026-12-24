const fs = require("fs-extra");
const path = require("path");
const {createHash, randomBytes} = require("crypto");
const {streamingTitle, youtubeTitle, verifyYoutubeTitle} = require("./media-title");
const {lookupTmdb} = require("./tmdb");
const {browserIconOrigin, lookupBrowserIcon} = require("./browser-icon");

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
        if (!record.preview) return record;
        const cover = record.preview.cover;
        const extension = cover && cover.url && cover.url.endsWith(".png") ? ".png" : ".jpg";
        if (await fs.pathExists(filename + extension)) return record;
    } catch (err) { /* No usable cache yet. */ }
}

// Movies use catalog titles or streaming bookmarks. Ordinary websites share icons by host.
function createMediaPreviews(directory, onChange, lookup = lookupTmdb, verify = verifyYoutubeTitle, iconLookup = lookupBrowserIcon) {
    const pending = new Set();
    const retryAfter = new Map();
    const workers = {poster: Promise.resolve(), favicon: Promise.resolve()};

    return async function mediaPreview(url, itemTitle, allowFetch, system, allowIconFetch = allowFetch) {
        let candidate, identity, iconOrigin;
        if (system === "media") {
            if (typeof itemTitle !== "string") return;
            const title = itemTitle.normalize("NFKC").trim().replace(/\s+/g, " ");
            if (!title || /^workout$/i.test(title)) return;
            candidate = {type: "either", title};
            identity = ["media", title.toLowerCase()];
        } else {
            candidate = streamingTitle(url) || youtubeTitle(url);
            if (candidate) identity = [url, itemTitle];
            else {
                iconOrigin = browserIconOrigin(url);
                if (!iconOrigin) return;
                identity = ["favicon", iconOrigin];
            }
        }
        const preferSeries = system === "browser" && candidate && candidate.type === "either" && !candidate.youtubeId;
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
        if ((iconOrigin ? allowIconFetch : allowFetch) && !fresh && !pending.has(key) && !(retryAfter.get(key) > Date.now())) {
            pending.add(key);
            const queue = iconOrigin ? "favicon" : "poster";
            workers[queue] = workers[queue].then(async () => {
                let artwork, preview = null;
                if (iconOrigin) {
                    artwork = await iconLookup(iconOrigin);
                    if (artwork) preview = {favicon: true};
                } else {
                    const title = candidate.youtubeId ? await verify(candidate.youtubeId) : candidate;
                    artwork = title && await lookup({type: title.type, title: title.title || itemTitle, preferSeries});
                    if (artwork) preview = {name: artwork.name, summary: artwork.summary, releaseDate: artwork.releaseDate, tmdb: true};
                }
                await fs.ensureDir(directory);
                if (artwork) {
                    const extension = iconOrigin && artwork.extension !== ".jpg" ? ".png" : ".jpg";
                    await replaceFile(filename + extension, iconOrigin ? artwork.image : artwork.poster);
                    preview.cover = {url: "/systems/media/previews/" + key + extension, width: artwork.width, height: artwork.height};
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
