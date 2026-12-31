"use strict";

// One live speaker per station. A frame is 32 ms of 16 kHz mono PCM.
// Nothing is saved or replayed. Skip slow sockets instead of building a queue.
module.exports = function registerWalkie(io) {
    const listeners = new Set();
    let speaker;

    function finish(current, error) {
        if (speaker !== current) return;
        speaker = null;
        clearInterval(current.watchdog);
        if (error) current.socket.emit("walkie-ended", current.id, error);
        for (const peer of listeners) {
            if (peer !== current.socket) peer.emit("walkie-quiet");
        }
    }

    io.on("connection", socket => {
        socket.on("walkie-listen", () => {
            if (listeners.has(socket)) return;
            listeners.add(socket);
            if (speaker) socket.emit("walkie-speaking", speaker.name);
        });
        socket.on("walkie-start", (request, reply) => {
            if (typeof reply !== "function") return;
            const {id, name} = request || {};
            if (!listeners.has(socket) || typeof id !== "string" || !/^[a-f0-9]{16}$/.test(id) ||
                typeof name !== "string" || !name.trim() || name.length > 64 || /[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(name)) {
                return reply("Couldn’t start Walkie Talkie.");
            }
            if (speaker) return reply("Someone else is talking. Try again when they finish.");
            if (listeners.size < 2) return reply("Open GuyStation on another device to hear you.");
            const now = Date.now();
            const current = speaker = {socket, id, name: name.trim(), last: now, frames: 8};
            current.watchdog = setInterval(() => {
                if (Date.now() - now >= 60000) finish(current, "One minute reached. Hold again to keep talking.");
                else if (Date.now() - current.last > 4000) finish(current, "Microphone interrupted. Hold again to talk.");
            }, 1000).unref();
            for (const peer of listeners) {
                if (peer !== socket) peer.emit("walkie-speaking", current.name);
            }
            reply(null);
        });
        socket.on("walkie-voice", (id, data) => {
            if (!speaker || speaker.socket !== socket || speaker.id !== id ||
                !Buffer.isBuffer(data) || data.length !== 1024) return;
            // Allow a short burst for network jitter, not unlimited traffic.
            const now = Date.now();
            const frames = Math.min(8, speaker.frames + (now - speaker.last) / 31);
            if (frames < 1) return;
            speaker.frames = frames - 1;
            speaker.last = now;
            for (const peer of listeners) {
                if (peer !== socket) peer.volatile.emit("walkie-voice", data);
            }
        });
        socket.on("walkie-stop", id => {
            if (speaker && speaker.socket === socket && speaker.id === id) finish(speaker);
        });
        socket.on("disconnect", () => {
            listeners.delete(socket);
            if (!speaker) return;
            if (speaker.socket === socket) finish(speaker);
            else if (listeners.size < 2) finish(speaker, "No other devices are listening.");
        });
    });
};
