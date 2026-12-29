"use strict";

// The menu and signaling server use different ports on the same host.
// The public Apache proxy preserves Host, but its cross-port redirect can
// replace Origin with "null". In that case verify the referring page.
function menuHost(req) {
    const {origin, host, referer} = req.headers;
    if (!origin) return true; // Same-origin GET or a non-browser client.
    if (!host) return false;
    try {
        const page = new URL(origin === "null" ? referer : origin);
        return ["http:", "https:"].includes(page.protocol) &&
            page.hostname === new URL(page.protocol + "//" + host).hostname;
    } catch (_) {
        return false;
    }
}

module.exports = function createSocketServer(server) {
    return require("socket.io")(server, {
        serveClient: false, // The menu loads the matching bundle from /assets.
        allowEIO3: true, // Already-open v2 menus can reconnect after an update.
        maxHttpBufferSize: 8 * 1024 * 1024, // An RTMP MediaRecorder chunk can exceed 1 MB.
        cors(req, done) {
            done(null, {origin: menuHost(req), credentials: true});
        },
        // CORS only applies to HTTP polling. Check WebSocket handshakes too.
        allowRequest(req, done) {
            done(null, menuHost(req));
        }
    });
};
