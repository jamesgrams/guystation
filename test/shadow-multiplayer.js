"use strict";

// Exercise the capture code with four actual WebRTC receivers. The only
// media sources are a moving canvas and a tone routed to a private stream.
const assert = require("assert");
const puppeteer = require("puppeteer");
const {captureShadow, timeout} = require("../src/lib/shadow-desktop");

function fixture() {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    let frame = 0;
    setInterval(() => {
        ctx.fillStyle = ++frame % 2 ? "#b11" : "#d22";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
    }, 40);
    const audio = new AudioContext(), tone = audio.createOscillator();
    const dest = audio.createMediaStreamDestination();
    tone.connect(dest);
    tone.start();
    const stream = window.source = canvas.captureStream(25);
    window.captures = 0;
    Object.defineProperty(navigator, "mediaDevices", {value: {
        getDisplayMedia() { window.captures++; return stream; },
        getUserMedia() { return dest.stream; }
    }});

    // Loopback only. Keep the sending connections for teardown checks.
    const Peer = window.RTCPeerConnection;
    window.senders = [];
    window.RTCPeerConnection = class extends Peer {
        constructor() { super(); window.senders.push(this); }
    };
    window.viewers = [];
    window.join = async (player = 0, generation) => {
        if (window.viewers[player]) window.viewers[player].peer.close();
        const peer = new Peer();
        const video = document.createElement("video");
        video.muted = video.autoplay = true;
        video.srcObject = new MediaStream();
        const viewer = window.viewers[player] = {peer, video, generation, ice: []};
        peer.ontrack = ({track}) => video.srcObject.addTrack(track);
        peer.onicecandidate = ({candidate}) => {
            if (!candidate || window.viewers[player] !== viewer) return;
            window.receiveSignal({player, generation, candidate: candidate.toJSON()});
            // Deliver an ICE candidate before the SDP answer for every slot.
            if (viewer.answer) viewer.answer();
        };
        if (player) await window.watch(player, generation);
        else await window.watch();
    };
    window.sendSignal = async ({player = 0, generation, description, candidate}) => {
        const {peer, ice, generation: expected} = window.viewers[player];
        if (expected !== generation) throw new Error("Signal went to the wrong viewer");
        if (description) {
            await peer.setRemoteDescription(description);
            const firstIce = new Promise(resolve => { window.viewers[player].answer = resolve; });
            await peer.setLocalDescription(await peer.createAnswer());
            for (const item of ice.splice(0)) await peer.addIceCandidate(item);
            await firstIce;
            await window.receiveSignal({player, generation, description: peer.localDescription.toJSON()});
        } else if (candidate && peer.remoteDescription) await peer.addIceCandidate(candidate);
        else if (candidate) ice.push(candidate);
    };
}

async function verifyPlayback(page, count) {
    for (let i = 0; i < 100; i++) {
        const received = await page.evaluate(n => Promise.all(viewers.slice(0, n).map(async ({peer, video}) => {
            if (peer.connectionState !== "connected" || video.readyState < 2) return false;
            const stats = Array.from((await peer.getStats()).values()).filter(s => s.type === "inbound-rtp");
            return stats.some(s => s.kind === "audio" && s.bytesReceived > 500) &&
                stats.some(s => s.kind === "video" && s.framesDecoded > 2);
        })), count);
        if (received.length === count && received.every(Boolean)) return;
        await page.waitFor(100);
    }
    assert.fail("Expected all " + count + " viewers to receive audio and decode video frames");
}

async function main() {
    const browser = await puppeteer.launch({
        executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome", pipe: true,
        args: ["--no-sandbox", "--mute-audio", "--disable-background-networking",
            "--autoplay-policy=no-user-gesture-required", "--disable-features=WebRtcHideLocalIpsWithMdns"]
    });
    try {
        const page = (await browser.pages())[0];
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.evaluate(fixture);
        await page.evaluate(captureShadow);
        await timeout(page.evaluate(() => Promise.all([join(), join(1, 1), join(2, 2), join(3, 3)])),
            10000, "Failed to negotiate four WebRTC connections");
        await verifyPlayback(page, 4);
        assert(await page.evaluate(() => senders.every(peer => {
            const sender = peer.getSenders().find(s => s.track.kind === "video");
            const params = sender.getParameters();
            return sender.track.contentHint === "detail" && params.degradationPreference === "maintain-framerate" &&
                params.encodings[0].maxBitrate === 8000000;
        })), "Each Shadow viewer should have independent video settings");
        const times = await page.evaluate(() => viewers.map(v => v.video.currentTime));
        assert.deepStrictEqual(await page.evaluate(async () => {
            await watch(4, 4);
            unwatch(1);
            return senders.map(peer => peer.connectionState);
        }), ["connected", "closed", "connected", "connected"]);
        await timeout(page.evaluate(() => join(1, 5)), 10000, "Second player could not rejoin");
        await page.evaluate(() => receiveSignal({player: 1, generation: 1, candidate: {candidate: "invalid"}}));
        await verifyPlayback(page, 4);
        await page.waitForFunction(before => [0, 2, 3].every(i => viewers[i].video.currentTime > before[i] + .2), {}, times);

        // Home closes all connections. Resume uses the original capture.
        assert.strictEqual(await page.evaluate(() => {
            unwatch();
            return senders.every(peer => peer.connectionState === "closed") &&
                source.getTracks().every(track => track.readyState === "live");
        }), true);
        await timeout(page.evaluate(() => join()), 10000, "Owner could not resume");
        await verifyPlayback(page, 1);
        assert.strictEqual(await page.evaluate(() => captures), 1);
        assert.deepStrictEqual(errors, []);
    } finally {
        await browser.close();
    }
}

main().then(() => console.log("Four-player Shadow Launch WebRTC checks passed")).catch(error => {
    console.error(error);
    process.exitCode = 1;
});
