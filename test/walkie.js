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

    const d = device();
    d.on["walkie-listen"](false);
    b.start(error => assert(error, "A muted browser does not count as an audience"));
    d.start(assert.ifError); // Muting incoming speech doesn't prevent speaking.
    b.on["walkie-listen"](false);
    assert.deepStrictEqual(d.events, ["walkie-ended"]);
    d.on["walkie-listen"](true);
    b.start(assert.ifError);
    b.on["walkie-voice"](id, frame);
    assert.deepStrictEqual(d.events.slice(-2), ["walkie-speaking", "walkie-voice"]);
    const e = device();
    d.on["walkie-listen"](false);
    b.on["walkie-voice"](id, frame);
    assert.deepStrictEqual(e.events, ["walkie-speaking", "walkie-voice"]);
    assert.strictEqual(d.events.length, 3);
    d.on["walkie-listen"](true);
    assert.strictEqual(d.events.pop(), "walkie-speaking");
    b.on["walkie-stop"](id);
}

async function run() {
    testRelay();
    const assets = path.join(__dirname, "../assets");
    const app = express(), server = http.createServer(app), io = createSocketServer(server);
    const systems = {nes: {games: {Sample: {game: "Sample", rom: "sample.nes"}}}};
    const data = url => url.startsWith("/data")
        ? {status: "success", systems, systemsDictHash: "abcdef", systemsDictHashNoPlaytimeInfo: "abcdef", ip: "10.0.0.2"}
        : {status: "success", messages: [], remotes: []};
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
            // Some browsers require ordinary user activity before Web Audio can run.
            if (location.hostname === "strict.invalid") {
                let activated = false;
                document.addEventListener("keydown", () => { activated = true; }, true);
                window.AudioContext = class extends AudioContext {
                    constructor(...args) { super(...args); if (!activated) this.suspend(); }
                    resume() { return activated ? super.resume() : Promise.resolve(); }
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
        // Puppeteer evaluations can grant activation. Leave the TV alone until
        // it has played the first frames without a user gesture.
        if (name !== "tv") await page.waitForFunction(() => window.socket && socket.connected && document.querySelector(".system.selected"));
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
        const tv = await device("tv"), strict = await device("strict"), desk = await device("desk"), phone = await device("phone");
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
        const tvSession = await tv.target().createCDPSession();
        const readTV = async expression => (await tvSession.send("Runtime.evaluate", {expression, userGesture: false})).result.value;
        const deadline = Date.now() + 6000;
        while (!await readTV("received >= 6")) {
            assert(Date.now() < deadline, "A TV with autoplay permission should play voice without a click");
            await new Promise(done => setTimeout(done, 50));
        }
        assert.strictEqual(await readTV("navigator.userActivation.hasBeenActive"), false);
        await tvSession.detach();
        assert.strictEqual(await strict.evaluate(() => received), 0);
        assert(!await strict.evaluate(() => document.body.innerText.includes("Tap to hear")));
        await strict.keyboard.press("ArrowDown");
        await strict.waitForFunction(() => received >= 3);

        // Applying a browser preference should stop an in-progress transmission
        // here without interrupting the other devices.
        const preference = ".modal #receive-walkie-talkie", update = ".modal #update-settings-button";
        const settings = async () => {
            await tv.evaluate(() => displaySettings());
            await tv.waitForSelector(update);
        };
        await settings();
        assert(await tv.$eval(preference, input => input.checked));
        await tv.click(preference);
        const draft = await tv.evaluate(() => received);
        await tv.waitForFunction(count => received > count, {}, draft);
        await tv.click(update);
        await tv.waitForFunction(() => localStorage.guystationReceiveWalkieTalkie === "false");
        const muted = await tv.evaluate(() => received);
        const deskCount = await desk.evaluate(() => received);
        await desk.waitForFunction(count => received > count + 3, {}, deskCount);
        assert.strictEqual(await tv.evaluate(() => received), muted);
        await tv.reload();
        await tv.waitForFunction(() => socket && socket.connected && !!document.querySelector(".system.selected"));
        await settings();
        assert(!await tv.$eval(preference, input => input.checked));
        assert.strictEqual(await tv.evaluate(() => received), 0);
        await tv.click(preference);
        await tv.click(update);
        await tv.waitForFunction(() => localStorage.guystationReceiveWalkieTalkie === "true" && received >= 3);
        assert.strictEqual(await tv.evaluate(() => requests), 0);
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
        console.log("Walkie Talkie relay, touch, keyboard, permission release, autoplay, browser opt-out and cleanup passed.");
    } finally {
        if (browser) await browser.close();
        io.close();
        server.close();
    }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
