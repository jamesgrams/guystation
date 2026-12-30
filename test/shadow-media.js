"use strict";

// Two real media workers with disposable homes, local test clips and private
// displays. Inspect each worker from its own process, never through TV Chrome.
const assert = require("assert");
const fs = require("fs-extra");
const os = require("os");
const path = require("path");
const {fork, execFileSync} = require("child_process");
const {promisify} = require("util");
const desktop = require("../src/lib/shadow-desktop");
const wait = promisify(setTimeout);

if (process.argv[2] === "worker") {
    const create = desktop.createShadowDesktop;
    desktop.createShadowDesktop = async options => {
        const result = await create(options);
        const {browser, env} = result;
        const capture = (await browser.pages()).find(p => p.url() === "http://localhost/shadow-capture");
        await capture.evaluate(() => {
            // Do not contact an external ICE server.
            const Peer = window.RTCPeerConnection;
            window.RTCPeerConnection = class extends Peer { constructor() { super(); } };
        });
        process.on("message", async ({type}) => {
            if (type !== "sample") return;
            const player = (await browser.pages()).find(p => p.url().startsWith("file:"));
            const playback = await player.evaluate(() => {
                const video = document.querySelector("video");
                return {time: video.currentTime, paused: video.paused, url: location.href};
            });
            process.send({type, data: {...playback, display: env.DISPLAY, auth: env.XAUTHORITY, pulse: env.PULSE_SERVER}});
        });
        return result;
    };
    require("../src/lib/shadow-worker");
} else {
    main().then(() => console.log("Concurrent Shadow Media checks passed"), err => {
        console.error(err);
        process.exitCode = 1;
    });
}

function start(home, color) {
    fs.ensureDirSync(home);
    const rom = path.join(home, color + ".webm");
    execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "color=" + color + ":size=160x90:rate=5",
        "-t", "30", "-an", "-threads", "1", "-c:v", "libvpx", rom]);
    const child = fork(__filename, ["worker"], {cwd: home, env: {
        PATH: process.env.PATH, HOME: home, TMPDIR: home, XDG_RUNTIME_DIR: home,
        XDG_CONFIG_HOME: path.join(home, ".config"), XDG_DATA_HOME: path.join(home, ".local/share"),
        XDG_CACHE_HOME: path.join(home, ".cache")
    }, stdio: ["ignore", "ignore", "inherit", "ipc"]});
    const exited = new Promise(resolve => child.once("exit", resolve));
    const send = (type, data) => child.send({type, data});
    const read = type => new Promise((resolve, reject) => {
        function message(reply) {
            if (reply.type !== type && reply.type !== "ended") return;
            child.removeListener("message", message);
            if (reply.type === type) resolve(reply.data);
            else reject(new Error(reply.data || "Worker ended early"));
        }
        child.on("message", message);
    });
    const ready = read("ready");
    send("launch", {system: "media", rom});
    return {ready, send, sample() {
        const reply = read("sample");
        send("sample");
        return desktop.timeout(reply, 3000, "Worker stopped responding");
    }, async quit() {
        if (child.connected) send("quit");
        await desktop.timeout(exited, 9000, "Worker did not quit");
    }};
}

async function main() {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gs-media-"));
    const children = [];
    try {
        for (const color of ["red", "green"]) children.push(start(path.join(dir, color), color));
        const [a, b] = children;
        await desktop.timeout(Promise.all([a.ready, b.ready]), 35000, "Workers did not start");
        const first = await a.sample(), second = await b.sample();
        assert(first.paused && second.paused && first.url.endsWith("/red.webm") && second.url.endsWith("/green.webm"));
        for (const key of ["auth", "display", "pulse"]) assert.notStrictEqual(first[key], second[key], key);
        for (const player of children) player.send("watch");
        async function until(player, predicate) {
            for (let i = 0; i < 50; i++) {
                const state = await player.sample();
                if (predicate(state)) return state;
                await wait(100);
            }
            assert.fail("Media did not reach the expected playback state");
        }
        for (const player of children) await until(player, state => !state.paused && state.time > .2);
        a.send("home");
        await until(a, state => state.paused);
        const before = await b.sample();
        await until(b, state => !state.paused && state.time > before.time + .2);
        await a.quit();
        for (const down of [true, false]) b.send("input", {path: "/screencast/buttons", body: {buttons: [32], down}});
        await until(b, state => state.paused);
    } finally {
        await Promise.all(children.map(child => child.quit()));
        await fs.remove(dir);
    }
}
