const axios = require("axios");

// Provider title routes. Generic product pages, live channels, and searches can share
// titles with movies, so they must not trigger a metadata lookup.
const uuid = "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}";
const primeId = "(?:[A-Z0-9]{26}|B[A-Z0-9]{9})";
const locale = "(?:/[a-z]{2}(?:-[a-z]{2})?)?";
const titleRoutes = {
    "disneyplus.com": [
        [new RegExp("^" + locale + "/browse/entity-" + uuid + "$", "i"), "either"],
        [new RegExp("^" + locale + "/series/([^/]+)/[a-z0-9]{10,16}$", "i"), "tv"],
        [new RegExp("^" + locale + "/movies/([^/]+)/[a-z0-9]{10,16}$", "i"), "movie"]
    ],
    "primevideo.com": [
        [new RegExp("^" + locale + "/detail/(?:[^/]+/)?" + primeId + "(?:/ref=[\\w-]+)?$", "i"), "either"]
    ],
    "amazon.com": [
        [new RegExp("^/gp/video/detail/" + primeId + "(?:/ref=[\\w-]+)?$", "i"), "either"]
    ],
    "netflix.com": [[new RegExp("^" + locale + "/title/[0-9]+$", "i"), "either"]],
    "hulu.com": [
        [new RegExp("^/series/([^/]+)-" + uuid + "$", "i"), "tv"],
        [new RegExp("^/movie/([^/]+)-" + uuid + "$", "i"), "movie"]
    ],
    "tv.apple.com": [
        [/^\/[a-z]{2}\/show\/([^/]+)\/umc\.cmc\.[a-z0-9]+$/i, "tv"],
        [/^\/[a-z]{2}\/movie\/([^/]+)\/umc\.cmc\.[a-z0-9]+$/i, "movie"]
    ],
    "pbs.org": [[/^\/show\/([a-z0-9-]+)$/i, "tv"]],
    "pbskids.org": [
        [/^\/videos\/playlist\/([a-z0-9-]+)-full-episodes\/\d+$/i, "tv"],
        [/^\/videos\/(?!all(?:-shows)?$|channels?$|episodes?$|full-episodes$|live(?:-?tv|-?stream)?$|movies?$|playlists?$|search$|shows?$)([a-z0-9-]+)$/i, "tv"]
    ]
};

function providerUrl(value) {
    try {
        const url = new URL(value);
        if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password && !url.port) return url;
    } catch (err) { /* A media file or ordinary catalog item may have no URL. */ }
    return null;
}

function streamingTitle(value) {
    const url = providerUrl(value);
    if (!url) return null;
    const host = url.hostname.replace(/^www\./, "");
    if (!Object.prototype.hasOwnProperty.call(titleRoutes, host)) return null;
    const path = url.pathname.replace(/\/$/, "");
    for (const [route, type] of titleRoutes[host]) {
        const match = route.exec(path);
        if (!match) continue;
        if (!match[1]) return {type};
        try {
            const title = decodeURIComponent(match[1]).replace(/-/g, " ").trim();
            if (title && !/[\/\\]/.test(title)) return {type, title};
        } catch (err) { /* Malformed title slug. */ }
        return null;
    }
    return null;
}

const videoIdPattern = /^[\w-]{11}$/;
const youtubeHosts = ["www.youtube.com", "youtube.com", "m.youtube.com"];

function youtubeTitle(source) {
    const url = providerUrl(source);
    if (!url) return null;
    const path = url.pathname.replace(/\/$/, "");
    const standardHost = youtubeHosts.includes(url.hostname);
    let id;
    if (url.hostname === "youtu.be") {
        id = path.slice(1);
    } else if (standardHost && path === "/results") {
        const queries = url.searchParams.getAll("search_query");
        if (queries.length !== 1) return null;
        const title = queries[0].trim();
        return title ? {type: "either", title} : null;
    } else if (standardHost && path === "/watch") {
        if (url.searchParams.getAll("v").length === 1) id = url.searchParams.get("v");
    } else if (standardHost && path === "/playlist") {
        // YouTube's Movies & TV storefront assigns EL playlists to individual TV seasons.
        const lists = url.searchParams.getAll("list");
        return lists.length === 1 && /^EL(?:[\w-]{11}|[\w-]{22})$/.test(lists[0]) ? {type: "tv"} : null;
    } else if ((standardHost || url.hostname === "www.youtube-nocookie.com") && path.startsWith("/embed/")) {
        id = path.slice("/embed/".length);
    }
    return id && videoIdPattern.test(id) ? {type: "either", youtubeId: id} : null;
}

// Ordinary uploads, trailers and storefront films have identical watch URLs. Only a
// public film listing with this exact video ID establishes that it is a catalog title.
async function verifyYoutubeTitle(id, get = axios.get) {
    if (typeof id !== "string" || !videoIdPattern.test(id)) return null;
    const response = await get("https://play.google.com/store/movies/details", {
        params: {id}, timeout: 7000, maxContentLength: 2 * 1024 * 1024, maxRedirects: 0,
        responseType: "text", validateStatus: status => status === 200 || status === 404 || status === 410
    });
    if (response.status !== 200 || typeof response.data !== "string") return null;
    const head = /<head\b[^>]*>([\s\S]*?)<\/head\s*>/i.exec(response.data);
    if (!head) return null;
    const metadata = head[1].replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
    for (const link of metadata.match(/<link\b[^>]*>/gi) || []) {
        if (!/\srel\s*=\s*(["'])canonical\1/i.test(link)) continue;
        const href = /\shref\s*=\s*(["'])([^"']+)\1/i.exec(link);
        if (!href) continue;
        try {
            const canonical = new URL(href[2].replace(/&amp;/gi, "&"));
            const movie = /^\/store\/movies\/details\/([^/]+)$/.exec(canonical.pathname);
            if (canonical.origin === "https://play.google.com" && movie &&
                canonical.searchParams.getAll("id").length === 1 && canonical.searchParams.get("id") === id) {
                const title = decodeURIComponent(movie[1]).replace(/_/g, " ").trim();
                if (title) return {type: "movie", title};
            }
        } catch (error) { /* A missing or malformed canonical title cannot identify a film. */ }
    }
    return null;
}

module.exports = {streamingTitle, youtubeTitle, verifyYoutubeTitle};
