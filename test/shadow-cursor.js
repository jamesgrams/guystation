"use strict";

// Inspect the actual outgoing tracks on a disposable Shadow desktop.
const assert = require("assert");
const fs = require("fs-extra");
const os = require("os");
const path = require("path");
const {promisify} = require("util");
const {createShadowDesktop, timeout} = require("../src/lib/shadow-desktop");
const run = promisify(require("child_process").execFile), wait = promisify(setTimeout);

// A live track and increasing RTP byte counts can still be seconds behind
// the game. Send a short sound through the actual private playback device.
async function checkAudio(game, capture) {
    const heard = capture.evaluate(async () => {
        const reader = new MediaStreamTrackProcessor({track: window.shadowAudio}).readable.getReader();
        try {
            while (true) {
                const {value, done} = await reader.read();
                if (done) throw new Error("Shadow audio stopped");
                const samples = new Float32Array(value.numberOfFrames);
                value.copyTo(samples, {planeIndex: 0, format: "f32-planar"});
                value.close();
                if (samples.some(sample => Math.abs(sample) > 0.05)) return;
            }
        } finally {
            await reader.cancel();
        }
    });
    const play = game.evaluate(async () => {
        const audio = new AudioContext();
        const tone = audio.createOscillator();
        tone.connect(audio.destination);
        tone.start();
        tone.stop(audio.currentTime + 0.15);
        await new Promise(resolve => { tone.onended = resolve; });
        await audio.close();
    });
    await timeout(Promise.all([heard, play]), 750, "Shadow audio was silent or delayed");
}

async function check({env, browser, watch}) {
    const capture = (await browser.pages()).find(page => page.url() === "http://localhost/shadow-capture");
    await capture.evaluate(() => {
        const Peer = window.RTCPeerConnection;
        window.RTCPeerConnection = class extends Peer {
            constructor() { super(); }
            addTrack(track, ...streams) {
                if (track.kind === "video") window.shadowFrames = new ImageCapture(track);
                if (track.kind === "audio") window.shadowAudio = track;
                return super.addTrack(track, ...streams);
            }
        };
    });
    await watch();
    const game = await browser.newPage();
    await game.bringToFront();
    await game.waitForFunction(() => document.hasFocus());
    await checkAudio(game, capture);
    await game.evaluate(() => {
        document.body.style.background = "#808080";
        window.addEventListener("blur", () => { window.blurred = true; });
        window.addEventListener("click", e => { window.clicked = e.screenX; });
        window.addEventListener("mousemove", e => { if (e.buttons === 1) window.dragged = e.screenX; });
        window.addEventListener("mouseup", e => { window.released = e.screenX; });
    });
    const mouse = (...args) => run("xdotool", args, {env});
    const move = x => mouse("mousemove", String(x), "360");
    // Only the cursor should introduce dark or light pixels near the target.
    async function visible(x) {
        return capture.evaluate(async x => {
            const frame = await window.shadowFrames.grabFrame();
            const ctx = document.createElement("canvas").getContext("2d");
            ctx.drawImage(frame, x - 24, 336, 48, 48, 0, 0, 48, 48);
            frame.close();
            const rgba = ctx.getImageData(0, 0, 48, 48).data;
            if (Math.abs(rgba[0] - 128) > 12) throw new Error("Test window missing from video");
            return rgba.some((p, i) => i % 4 === 0 && Math.abs(p - 128) > 60);
        }, x);
    }
    await move(520);
    await wait(400);
    assert(await visible(520), "The moving cursor was missing from the stream");
    // Moving again resets the deadline. The first deadline will have elapsed
    // when we check that the second location still has a visible cursor.
    await wait(1700);
    await move(640);
    await wait(4200);
    assert(await visible(640), "The cursor disappeared too soon");
    await wait(1800);
    assert(!await visible(640), "The idle cursor was still in the stream");
    await move(760);
    await wait(400);
    assert(await visible(760), "Movement did not bring back the cursor");
    // Click without moving. The first click must still reach the game.
    await wait(5200);
    assert(!await visible(760), "The cursor did not hide a second time");
    await mouse("click", "1");
    assert.strictEqual(await game.evaluate(() => window.clicked), 760, "Lost the first click after idle");
    // An unmoving pointer with the mouse button down is still in use.
    await mouse("mousedown", "1");
    await wait(5600);
    assert(await visible(760), "Cursor disappeared during a drag");
    await move(840);
    await wait(150);
    await mouse("mouseup", "1");
    await wait(150);
    assert.deepStrictEqual(await game.evaluate(() => [window.dragged, window.released]), [840, 840]);
    assert(await game.evaluate(() => document.hasFocus() && !window.blurred), "The game lost focus");
    await checkAudio(game, capture);
}

async function main() {
    const home = await fs.mkdtemp(path.join(os.tmpdir(), "gs-shadow-cursor-"));
    process.env = {HOME: home, TMPDIR: home, XDG_RUNTIME_DIR: home, PATH: process.env.PATH};
    let desktop;
    try {
        desktop = await createShadowDesktop({onSignal() {}, onExit() {}});
        await timeout(check(desktop), 30000, "Desktop capture timed out");
    } finally {
        if (desktop) await desktop.close();
        await fs.remove(home);
    }
}

main().then(() => console.log("Shadow cursor and audio checks passed")).catch(error => {
    console.error(error);
    process.exitCode = 1;
});
