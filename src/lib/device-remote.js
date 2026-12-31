"use strict";

const net = require("net");

// These are connection addresses, never hosts to fetch or connect to.
function deviceAddress(ip) {
    if (typeof ip !== "string" || !net.isIP(ip) || ip.includes("%")) return;
    if (net.isIPv4(ip)) return ip;
    const canonical = new URL("http://[" + ip + "]").hostname.slice(1, -1);
    const mapped = /^::ffff:([\da-f]+):([\da-f]+)$/.exec(canonical);
    if (!mapped) return canonical;
    const first = parseInt(mapped[1], 16), last = parseInt(mapped[2], 16);
    return [first >> 8, first & 255, last >> 8, last & 255].join(".");
}

function peerAddress({address, headers}) {
    const peer = deviceAddress(address);
    if (!peer) return;
    // Apache appends its actual client to the right. Never let a page choose
    // its own address via registration or a forwarded header on a direct LAN connection.
    const forwarded = headers["x-forwarded-for"];
    if (forwarded && (peer === "127.0.0.1" || peer === "::1" ||
        peer === deviceAddress(process.env.GUYSTATION_REMOTE_PROXY))) {
        return deviceAddress(forwarded.split(",").pop().trim());
    }
    return peer;
}

function deviceRemotes(io) {
    io.on("connection", socket => {
        socket.on("device-remote-register", ack => {
            socket.data.remoteAddress = peerAddress(socket.handshake);
            if (typeof ack === "function") ack(socket.data.remoteAddress);
        });
    });
    return async (ip, action, value, target) => {
        const clients = [...io.of("/").sockets.values()].filter(s => s.data.remoteAddress === ip);
        const offline = {active: false, title: "Open GuyStation on " + ip};
        if (!clients.length) return offline;
        // Send once to every matching menu. A stale tab cannot queue commands
        // for a later connection or redirect input to the station's desktop.
        const replies = await Promise.all(clients.map(socket => socket.timeout(1500)
            .emitWithAck("device-remote", {action, value, target}).catch(() => null)));
        const states = replies.filter(reply => reply && (reply.target === "menu" || reply.target === "media" || reply.sent === true));
        const result = states.find(state => state.active && state.visible) ||
            states.find(state => state.active) || states.find(state => state.visible) || states[0];
        if (result) return result;
        const error = replies.find(reply => reply && typeof reply.error === "string");
        if (error && action !== "status") throw new Error(error.error.slice(0, 180));
        return replies.some(Boolean) ? {active: false, title: "Close Remotes on " + ip} : offline;
    };
}

module.exports = {deviceAddress, deviceRemotes};
