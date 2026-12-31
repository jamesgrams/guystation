"use strict";

const assert = require("assert");
const express = require("express");
const http = require("http");
const path = require("path");
const puppeteer = require("puppeteer");
const createSocketServer = require("../src/lib/socket-server");

function testRelay() {
    let connected;
    require("../src/lib/walkie")({on: (_, fn) => { connected = fn; }});
    function device() {
        const events = [], on = {};
        const socket = {on: (event, cb) => { on[event] = cb; }, emit: event => events.push(event)};
        socket.volatile = socket;
        connected(socket);
        on["walkie-listen"]();
        const request = {name: "Jay", id: "0123456789abcdef"};
        return {events, on, start: cb => on["walkie-start"](request, cb)};
    }
    const a = device();
    a.start(error => assert(error));
    const b = device();
    a.start(assert.ifError);
    b.start(error => assert(error));
    const id = "0123456789abcdef", frame = Buffer.alloc(1024);
    b.on["walkie-stop"](id);
    b.on["walkie-voice"](id, frame);
    a.on["walkie-voice"](id, Buffer.alloc(2048));
    a.on["walkie-voice"]("bad", frame);
    assert.deepStrictEqual(b.events, ["walkie-speaking"]);
    a.on["walkie-voice"](id, frame);
    assert.deepStrictEqual(b.events, ["walkie-speaking", "walkie-voice"]);
    const c = device();
    assert.deepStrictEqual(c.events, ["walkie-speaking"]);
    assert.deepStrictEqual(a.events, []);
    a.on.disconnect();
    assert.deepStrictEqual(c.events, ["walkie-speaking", "walkie-quiet"]);
    b.start(assert.ifError);
    c.on.disconnect();
    assert.strictEqual(b.events.pop(), "walkie-ended");
}

async function run() {
    testRelay();
    const assets = path.join(__dirname, "../assets");
    const app = express(), server = http.createServer(app), io = createSocketServer(server);
    const systems = {nes: {games: {Sample: {game: "Sample", rom: "sample.nes"}}}};
    const data = url => url.startsWith("/data")
        ? {status: "success", systems, systemsDictHash: "abcdef", systemsDictHashNoPlaytimeInfo: "abcdef", ip: "10.0.0.2"}
        : {status: "success", messages: []};
    io.on("connection", socket => socket.on("request", (req, reply) => reply(JSON.stringify(data(req.url)))));
    app.use((req, res, next) => {
        res.set("Access-Control-Allow-Origin", "*");
        res.set("Access-Control-Allow-Headers", "Content-Type");
        if (req.method === "OPTIONS") return res.sendStatus(204);
        next();
    });
    app.get("/", (req, res) => res.sendFile(path.join(assets, "index.html")));
    app.use("/assets", express.static(assets));
    app.use((req, res) => res.json(data(req.url)));
    const errors = [];
    let browser;
    async function device(name) {
        const page = await (await browser.createIncognitoBrowserContext()).newPage();
        page.setDefaultTimeout(7000);
        page.on("pageerror", err => errors.push(name + ": " + err.message));
        if (name === "phone") await page.setViewport({width: 375, height: 812, hasTouch: true, isMobile: true});
        await page.evaluateOnNewDocument(() => {
            window.received = window.requests = 0;
            // DevTools often grants autoplay implicitly. Simulate WebView's
            // stricter policy on a listener that hasn't interacted yet.
            if (location.hostname === "tv.invalid") {
                let tapped = false;
                document.addEventListener("pointerdown", () => { tapped = true; }, true);
                window.AudioContext = class extends AudioContext {
                    constructor(...args) { super(...args); if (!tapped) this.suspend(); }
                    resume() { return tapped ? super.resume() : Promise.resolve(); }
                };
            }
            const start = AudioBufferSourceNode.prototype.start;
            AudioBufferSourceNode.prototype.start = function (...args) {
                if (this.buffer && this.buffer.sampleRate === 16000 && this.buffer.length === 512 &&
                    this.buffer.getChannelData(0).some(sample => sample > 0.01)) window.received++;
                return start.apply(this, args);
            };
            if (!navigator.mediaDevices) return;
            // Fake the mic only. Drive real Web Audio capture, resampling, sockets and playback.
            navigator.mediaDevices.getUserMedia = async () => {
                window.requests++;
                if (window.deny) throw new DOMException("Denied", "NotAllowedError");
                const ctx = window.fakeMic || (window.fakeMic = new AudioContext());
                const source = ctx.createConstantSource(), destination = ctx.createMediaStreamDestination();
                source.offset.value = 0.05;
                source.connect(destination);
                source.start();
                window.track = destination.stream.getAudioTracks()[0];
                if (window.defer) await new Promise(resolve => { window.grant = resolve; });
                return destination.stream;
            };
            if (location.hostname === "desk.invalid") {
                window.AudioWorkletNode = undefined; // Exercise the older WebView fallback.
            } else if (window.AudioWorkletNode) {
                window.AudioWorkletNode = class extends AudioWorkletNode {
                    constructor(...args) { super(...args); window.usedWorklet = true; }
                };
            }
        });
        await page.goto("http://" + name + ".invalid/");
        await page.waitForFunction(() => window.socket && socket.connected && document.querySelector(".system.selected"));
        return page;
    }
    const button = ".modal-shown #walkie-talkie";
    const state = (page, value) => page.waitForSelector(button + "[data-state=" + value + "]");
    const released = page => page.waitForFunction(() => track.readyState === "ended");
    try {
        await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
        browser = await puppeteer.launch({executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
            args: ["--no-sandbox", "--no-proxy-server", "--mute-audio", "--disable-audio-output",
                "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required",
                "--unsafely-treat-insecure-origin-as-secure=http://phone.invalid,http://desk.invalid",
                "--host-resolver-rules=MAP *.invalid 127.0.0.1:" + server.address().port + ", MAP * ~NOTFOUND"]});
        const tv = await device("tv"), desk = await device("desk"), phone = await device("phone");
        for (const page of [desk, phone]) {
            await page.evaluate(() => displayMessaging());
            await state(page, "idle");
        }
        await desk.focus(button);
        await phone.$eval(button, el => {
            el.click();
            el.dispatchEvent(new KeyboardEvent("keydown", {key: " "}));
            document.querySelector("#username-input").value = "Phone";
        });
        assert.strictEqual(await phone.evaluate(() => requests), 0);
        const input = await phone.target().createCDPSession();
        async function press() {
            const point = await phone.$eval(button, el => {
                const {x, y, width, height} = el.getBoundingClientRect();
                return {x: x + width / 2, y: y + height / 2};
            });
            await input.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [point]});
        }
        const lift = () => input.send("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});

        // A system prompt can finish after the finger is already off the button.
        await phone.evaluate(() => { window.defer = true; });
        await press();
        await phone.waitForFunction(() => !!window.grant);
        await lift();
        await phone.evaluate(() => { window.defer = false; grant(); });
        await released(phone);
        await state(phone, "idle");
        await phone.evaluate(() => { window.deny = true; });
        await press();
        await phone.waitForFunction(() => document.body.innerText.includes("Allow microphone access"));
        await lift();
        await phone.evaluate(() => { window.deny = false; });

        await press();
        await state(phone, "live");
        await state(desk, "busy");
        await desk.waitForFunction(() => received >= 3);
        await desk.keyboard.press("Space");
        assert.strictEqual(await desk.evaluate(() => requests), 0);
        assert.strictEqual(await phone.evaluate(() => received), 0);
        assert(await phone.evaluate(() => window.usedWorklet));
        await tv.waitForFunction(() => document.body.innerText.includes("Tap to hear Phone"));
        assert.strictEqual(await tv.evaluate(() => received), 0);
        await tv.mouse.click(5, 5);
        await tv.waitForFunction(() => received >= 3);
        await lift();
        await released(phone);
        await state(desk, "idle");
        await state(phone, "idle");

        await desk.focus(button);
        await desk.keyboard.down("Space");
        await state(desk, "live");
        await phone.waitForFunction(() => received >= 2);
        await desk.keyboard.up("Space");
        await released(desk);
        await state(phone, "idle");
        await desk.keyboard.down("Space");
        await state(desk, "live");
        await desk.evaluate(() => track.dispatchEvent(new Event("ended")));
        await released(desk);
        await desk.keyboard.up("Space");
        await state(phone, "idle");
        await desk.keyboard.down("Enter");
        await state(desk, "live");
        await desk.evaluate(() => closeModal(true));
        await released(desk);
        await desk.keyboard.up("Enter");
        await state(phone, "idle");

        await press();
        await state(phone, "live");
        await phone.evaluate(() => socket.disconnect());
        await released(phone);
        await lift();
        await phone.evaluate(() => socket.connect());
        await phone.waitForFunction(() => socket.connected);
        await press();
        await state(phone, "live");
        await phone.evaluate(() => screenMirror.open());
        await released(phone);
        await lift();
        assert.deepStrictEqual(errors, []);
        console.log("Walkie Talkie relay, touch, keyboard, permission release, autoplay and cleanup passed.");
    } finally {
        if (browser) await browser.close();
        io.close();
        server.close();
    }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
