const axios = require("axios");
const posterFile = /^\/[a-zA-Z0-9_-]+\.jpg$/;

function normalizedTitle(title) {
    // Streaming URL slugs commonly omit apostrophes and spell out an ampersand.
    return typeof title === "string" ? title.normalize("NFKC").toLowerCase()
        .replace(/['‘’ʼ]/g, "").replace(/&/g, " and ").replace(/[\p{P}\s]+/gu, " ").trim() : "";
}

async function searchType(http, token, type, title, year) {
    const params = {query: title, include_adult: false};
    if (year) params[type === "tv" ? "first_air_date_year" : "primary_release_year"] = year;
    const wanted = normalizedTitle(title);
    const withoutArticle = wanted.replace(/^the /, "");
    const matches = new Map();
    let pages = 1;
    for (let page = 1; page <= pages; page++) {
        let data;
        try {
            const response = await http.get("https://api.themoviedb.org/3/search/" + type, {
                params: Object.assign({page}, params), headers: {Authorization: "Bearer " + token},
                timeout: 6000, maxRedirects: 0, maxContentLength: 1024 * 1024
            });
            data = response.data;
        } catch (error) {
            // An Axios error contains the authorization header in its request configuration.
            throw new Error("TMDB title search unavailable");
        }
        if (!data || !Array.isArray(data.results) || !Number.isInteger(data.total_pages) || data.total_pages < 0) {
            throw new Error("Invalid TMDB search response");
        }
        pages = Math.min(data.total_pages, 3);
        for (const result of data.results) {
            if (!result || !Number.isInteger(result.id) || result.id <= 0 || result.adult) continue;
            const name = type === "tv" ? result.name : result.title;
            const original = type === "tv" ? result.original_name : result.original_title;
            const names = [normalizedTitle(name), normalizedTitle(original)];
            const exact = names.includes(wanted);
            if (!exact && !names.some(value => value.replace(/^the /, "") === withoutArticle)) continue;
            const date = type === "tv" ? result.first_air_date : result.release_date;
            if (year && (typeof date !== "string" || date.slice(0, 4) !== year)) continue;
            const timestamp = Date.parse(date);
            const summary = typeof result.overview === "string" ? result.overview.trim() : "";
            const dated = Number.isFinite(timestamp);
            const evidence = [
                Number(typeof result.poster_path === "string" && posterFile.test(result.poster_path)),
                Number(dated),
                Number.isFinite(result.vote_count) ? result.vote_count : 0,
                Number(!!summary),
                Number.isFinite(result.popularity) ? result.popularity : 0
            ];
            matches.set(result.id, {exact, evidence, posterPath: result.poster_path,
                metadata: {id: result.id, type, name: name || original, summary, releaseDate: dated ? timestamp / 1000 : null}});
        }
    }
    return Array.from(matches.values());
}

function compareEvidence(a, b) {
    for (let i = 0; i < a.evidence.length; i++) {
        const difference = b.evidence[i] - a.evidence[i];
        if (difference) return difference;
    }
    return 0;
}

// The preview uses the original image ratio to size its description.
function jpegDimensions(bytes) {
    if (!Buffer.isBuffer(bytes) || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
    let offset = 2;
    while (offset < bytes.length && bytes[offset] === 0xff) {
        while (bytes[offset] === 0xff) offset++;
        const marker = bytes[offset++];
        if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) break;
        const length = bytes.readUInt16BE(offset);
        if (length < 2 || offset + length > bytes.length) break;
        // SOF markers include baseline and progressive JPEG.
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && length >= 8) {
            const height = bytes.readUInt16BE(offset + 3);
            const width = bytes.readUInt16BE(offset + 5);
            if (width && height) return {width, height};
            break;
        }
        offset += length;
    }
    return null;
}

async function lookupTmdb(candidate, token = process.env.GUYSTATION_TMDB_READ_TOKEN, http = axios) {
    if (!token || !candidate || !["movie", "tv", "either"].includes(candidate.type) ||
        typeof candidate.title !== "string") return null;
    let title = candidate.title.trim();
    const suffix = /\s+\(([1-9]\d{3})\)$/.exec(title);
    if (suffix) title = title.slice(0, suffix.index).trim();
    const year = candidate.year == null ? (suffix ? suffix[1] : "") : String(candidate.year);
    if (!normalizedTitle(title) || (year && !/^[1-9]\d{3}$/.test(year)) || (suffix && suffix[1] !== year)) return null;

    const types = candidate.type === "either" ? ["tv", "movie"] : [candidate.type];
    const matches = [];
    for (const type of types) {
        const found = await searchType(http, token, type, title, year);
        matches.push(...found);
        if (candidate.preferSeries && type === "tv" && found.some(match => match.exact)) break;
    }
    // A literal title takes priority over one differing by a leading "The".
    const exact = matches.filter(match => match.exact);
    let eligible = exact.length ? exact : matches;
    if (candidate.preferSeries) {
        const shows = eligible.filter(match => match.metadata.type === "tv");
        if (shows.length) eligible = shows;
    }
    eligible.sort(compareEvidence);
    if (!eligible.length || (eligible.length > 1 && compareEvidence(eligible[0], eligible[1]) === 0)) return null;
    const {posterPath, metadata} = eligible[0];
    if (typeof posterPath !== "string" || !posterFile.test(posterPath)) return null;
    let poster;
    try {
        const response = await http.get("https://image.tmdb.org/t/p/w500" + posterPath, {
            responseType: "arraybuffer", timeout: 6000, maxRedirects: 0, maxContentLength: 4 * 1024 * 1024
        });
        poster = response.data;
    } catch (error) {
        throw new Error("TMDB poster download unavailable");
    }
    const size = jpegDimensions(poster);
    if (!size) throw new Error("Invalid TMDB poster");
    return Object.assign(metadata, size, {poster});
}

module.exports = {lookupTmdb, jpegDimensions};
