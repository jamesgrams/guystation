const axios = require("axios");
const net = require("net");
const {jpegDimensions} = require("./tmdb");

function browserIconOrigin(value) {
    try {
        const url = new URL(value);
        const host = url.hostname.replace(/\.$/, "");
        if (!["https:", "http:"].includes(url.protocol) || url.port || url.username || url.password ||
            !host.includes(".") || net.isIP(host) || host.startsWith("[") ||
            !host.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
            /\.(?:localhost|local|localdomain|home|lan|internal|intranet|corp|arpa|onion|alt|test|example|invalid)$/.test(host)) return null;
        // HTTP and HTTPS bookmarks share the same site's icon. Keep paths and queries private.
        return "https://" + host;
    } catch (err) {
        return null;
    }
}

const pngHeader = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const pngEnd = Buffer.from("0000000049454e44ae426082", "hex");

async function lookupBrowserIcon(value, get = axios.get) {
    const origin = browserIconOrigin(value);
    if (!origin) return null;
    // Only contact the fixed image service. A missing favicon returns a generic PNG with status 404.
    const response = await get("https://t2.gstatic.com/faviconV2", {
        params: {client: "SOCIAL", type: "FAVICON", fallback_opts: "TYPE,SIZE,URL", url: origin, size: 256},
        responseType: "arraybuffer", timeout: 5000, maxRedirects: 0, maxContentLength: 512 * 1024,
        validateStatus: status => status === 200 || status === 404 || status === 410
    });
    if (response.status === 404 || response.status === 410) return null;
    const image = response.data;
    if (response.status !== 200 || !Buffer.isBuffer(image)) throw new Error("Invalid favicon response");
    const type = (response.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
    let size, extension;
    if (type === "image/png" && image.length >= 57 && image.slice(0, pngHeader.length).equals(pngHeader) &&
        image.slice(-pngEnd.length).equals(pngEnd)) {
        extension = ".png";
        size = {width: image.readUInt32BE(16), height: image.readUInt32BE(20)};
    } else if (type === "image/jpeg" && image.length >= 4 && image.readUInt16BE(image.length - 2) === 0xffd9) {
        extension = ".jpg";
        size = jpegDimensions(image);
    }
    if (!size) throw new Error("Invalid favicon response");
    const {width, height} = size;
    if (width > 1024 || height > 1024) throw new Error("Invalid favicon dimensions");
    return width >= 32 && height >= 32 ? {image, width, height, extension} : null;
}

module.exports = {browserIconOrigin, lookupBrowserIcon};
