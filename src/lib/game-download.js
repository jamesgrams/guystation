"use strict";

const fs = require("fs");
const path = require("path");
const http = require("http");
const https = require("https");
const {promisify} = require("util");
const {pipeline} = require("stream");
const disposition = require("content-disposition");
const pump = promisify(pipeline);

function downloadUrl(value, base) {
    if (typeof value !== "string" || !value.trim()) return;
    try {
        const url = new URL(value, base);
        if (/^https?:$/.test(url.protocol) && !url.username && !url.password) return url;
    } catch (_) { /* Invalid links never start a download. */ }
}

function pathName(url) {
    const part = url.pathname.split("/").pop();
    try { return decodeURIComponent(part); } catch (_) { return part; }
}

function fileName(headers, final, original) {
    let name;
    if (headers["content-disposition"]) {
        try { name = disposition.parse(headers["content-disposition"]).parameters.filename; }
        catch (_) { /* Fall back to the URL for malformed attachment headers. */ }
    }
    if (!name) {
        name = pathName(final);
        const initial = pathName(original);
        if (!path.extname(name) && path.extname(initial)) name = initial;
    }
    // A server may return an entire Windows path in Content-Disposition.
    name = (name || "").split(/[\\/]/).pop().replace(/[\x00-\x1f\x7f]/g, "").trim();
    if (!name || name === "." || name === "..") name = "download";
    if (!path.extname(name)) {
        const types = {"video/mp4": ".mp4", "video/webm": ".webm", "audio/mpeg": ".mp3",
            "audio/mp4": ".m4a", "audio/ogg": ".ogg", "application/zip": ".zip", "application/x-zip-compressed": ".zip"};
        name += types[(headers["content-type"] || "").split(";")[0].trim().toLowerCase()] || "";
    }
    return name;
}

function responseFor(url, timeout) {
    return new Promise((resolve, reject) => {
        const client = url.protocol === "https:" ? https : http;
        const request = client.get(url, {headers: {"Accept-Encoding": "identity", "User-Agent": "GuyStation"}});
        const abort = () => request.destroy(new Error("Download timed out"));
        const timer = setTimeout(abort, timeout);
        request.setTimeout(timeout, abort);
        request.once("response", response => {
            clearTimeout(timer);
            resolve(response);
        });
        request.once("error", error => {
            clearTimeout(timer);
            reject(error);
        });
    });
}

// The caller owns the staging directory. A failed request must never publish
// a partial file, a login page, or a link's query string as a game filename.
async function downloadFile(link, directory, progress = () => {}, timeout = 60000) {
    const original = downloadUrl(link);
    let url = original;
    if (!url) throw new Error("Invalid file URL");
    for (let redirects = 0; redirects <= 8; redirects++) {
        const response = await responseFor(url, timeout);
        const {statusCode, headers} = response;
        if ([301, 302, 303, 307, 308].includes(statusCode)) {
            response.destroy();
            const next = downloadUrl(headers.location, url);
            if (!next || (url.protocol === "https:" && next.protocol !== "https:")) throw new Error("Invalid download redirect");
            url = next;
            continue;
        }
        if (statusCode !== 200 || /^(?:text\/html|application\/(?:xhtml\+xml|json))(?:;|$)/i.test(headers["content-type"] || "") ||
            (headers["content-encoding"] && headers["content-encoding"] !== "identity")) {
            response.destroy();
            throw new Error("Expected a direct file download");
        }
        const length = Number(headers["content-length"]);
        const file = path.join(directory, "download");
        let bytes = 0, percent = 0, start = Buffer.alloc(0);
        response.on("data", chunk => {
            bytes += chunk.length;
            if (start.length < 512) start = Buffer.concat([start, chunk.slice(0, 512 - start.length)]);
            if (length > 0) {
                const next = Math.min(99, Math.floor(100 * bytes / length));
                if (next > percent) progress(percent = next);
            }
        });
        await pump(response, fs.createWriteStream(file, {flags: "wx"}));
        if (!response.complete || !bytes || (Number.isFinite(length) && length !== bytes) ||
            /^\s*<(?:!doctype\s+html|html\b|head\b|body\b)/i.test(start.toString("utf8"))) {
            throw new Error("Incomplete or invalid download");
        }
        return {path: file, originalname: fileName(headers, url, original)};
    }
    throw new Error("Too many redirects");
}

module.exports = {downloadUrl, downloadFile};
