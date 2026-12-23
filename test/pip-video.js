const assert = require("assert");
const fs = require("fs");
const http = require("http");
const puppeteer = require("puppeteer");
const {createPipVideo} = require("../src/lib/pip-video");

async function site() {
    const server = http.createServer((req, res) => {
        if (req.url === "/denied") res.setHeader("Permissions-Policy", "picture-in-picture=()");
        res.setHeader("Content-Type", "text/html");
        res.end("<!doctype html><body style='margin:0'>");
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    return {url: "http://127.0.0.1:" + server.address().port, close: () => new Promise(resolve => server.close(resolve))};
}

// Runs in a browser frame. A canvas supplies real decoded frames without a codec,
// an external media service, or test doubles for PiP and fullscreen.
async function addVideo({id, width, height, hidden, shadow, disabled, paused}) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    const paint = () => context.fillRect(0, 0, width, height);
    paint();
    setInterval(paint, 100);
    let parent = document.body;
    if (shadow) {
        const host = document.createElement("div");
        parent.appendChild(host);
        parent = host.attachShadow({mode: "open"});
    }
    const video = document.createElement("video");
    video.id = id;
    video.muted = true;
    video.disablePictureInPicture = !!disabled;
    video.style.cssText = "width:" + width + "px;height:" + height + "px;display:" + (hidden ? "none" : "block");
    video.srcObject = canvas.captureStream(10);
    parent.appendChild(video);
    if (!window.videos) window.videos = {};
    window.videos[id] = video;
    await video.play();
    if (paused) video.pause();
}

async function videoState(frame, id) {
    return frame.evaluate(key => {
        const video = window.videos[key], root = video.getRootNode();
        return {paused: video.paused, pip: root.pictureInPictureElement === video,
            fullscreen: root.fullscreenElement === video, disabled: video.disablePictureInPicture};
    }, id);
}

async function embed(page, url) {
    await page.evaluate(target => new Promise(resolve => {
        const frame = document.createElement("iframe");
        frame.allow = "picture-in-picture; fullscreen";
        frame.style.cssText = "display:block;width:600px;height:340px;border:0";
        frame.onload = () => resolve();
        frame.src = target;
        document.body.appendChild(frame);
    }), url);
    const element = await page.$("iframe");
    try {
        return await element.contentFrame();
    } finally { await element.dispose(); }
}

async function run() {
    const host = await site(), player = await site();
    let browser, controller;
    try {
        browser = await puppeteer.launch({executablePath: process.env.CHROME_BIN ||
            (fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : puppeteer.executablePath()),
            args: ["--no-sandbox"]});
        const page = await browser.newPage();
        await page.goto(host.url);
        await page.evaluate(addVideo, {id: "hidden", width: 800, height: 450, hidden: true});
        await page.evaluate(() => {
            const placeholder = document.createElement("video");
            placeholder.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;z-index:-1";
            document.body.appendChild(placeholder);
        });
        let frame;
        controller = createPipVideo(page);
        async function loadPlayer() {
            // The iframe mounts and changes document during discovery. The main player appears
            // after the preview in DOM order and lives inside an open shadow root.
            frame = await embed(page, player.url + "/loading");
            await frame.goto(player.url + "/watch");
            await Promise.all([
                frame.evaluate(addVideo, {id: "preview", width: 64, height: 36}),
                frame.evaluate(addVideo, {id: "main", width: 480, height: 270, shadow: true})
            ]);
        }
        await Promise.all([controller.start(5000), loadPlayer()]);
        assert((await videoState(frame, "main")).pip);
        assert(!(await videoState(page.mainFrame(), "hidden")).pip);
        await controller.run("pause");
        assert((await videoState(frame, "main")).paused);
        assert(!(await videoState(frame, "preview")).paused);
        await controller.run("play");
        assert(!(await videoState(frame, "main")).paused);
        await controller.run("fullscreen");
        assert((await videoState(frame, "main")).fullscreen);
        await controller.run("pip");
        assert((await videoState(frame, "main")).pip);
        assert(!(await videoState(frame, "main")).fullscreen);

        await frame.goto(player.url + "/next");
        await frame.evaluate(addVideo, {id: "replacement", width: 480, height: 270});
        await controller.run("pause");
        assert((await videoState(frame, "replacement")).paused);
        await controller.run("pip");
        assert((await videoState(frame, "replacement")).pip);
        await controller.run("stop");
        assert(!(await videoState(frame, "replacement")).pip);
        await controller.dispose();
        controller = null;

        await page.goto(host.url);
        await page.evaluate(addVideo, {id: "trailer", width: 480, height: 270, paused: true});
        await page.evaluate(async () => {
            const video = window.videos.trailer;
            // A local recording starts at zero like on-demand media. Its source
            // does not depend on a network, a fixture file, or an external encoder.
            const recorder = new MediaRecorder(video.srcObject, {mimeType: "video/webm;codecs=vp8"});
            const recording = new Promise(resolve => {
                recorder.ondataavailable = event => resolve(URL.createObjectURL(event.data));
            });
            recorder.start();
            await new Promise(resolve => setTimeout(resolve, 2300));
            recorder.stop();
            const url = await recording;
            video.srcObject = null;
            const loaded = new Promise(resolve => video.addEventListener("loadeddata", resolve, {once: true}));
            video.src = url;
            await loaded;
            window.trailerEvents = [];
            video.addEventListener("enterpictureinpicture", () => {
                window.trailerEvents.push("pip");
                // Prime's trailer resets its presentation early during first playback.
                if (video.currentTime < 0.2) document.exitPictureInPicture();
            });
            video.addEventListener("playing", () => {
                window.trailerEvents.push("playing");
            });
        });
        controller = createPipVideo(page);
        await controller.start(3000);
        assert.deepStrictEqual(await page.evaluate(() => window.trailerEvents), ["playing", "pip"]);
        assert((await videoState(page.mainFrame(), "trailer")).pip);
        await controller.run("stop");
        await controller.dispose();
        controller = null;

        await page.goto(host.url);
        const stalled = await embed(page, player.url);
        let scans = 0;
        // Puppeteer can wait indefinitely for a navigating frame's execution context.
        stalled.evaluateHandle = () => { scans++; return new Promise(() => {}); };
        controller = createPipVideo(page);
        await assert.rejects(controller.start(450), /Could not find a playable video/);
        assert(scans > 0);
        await page.evaluate(addVideo, {id: "available", width: 480, height: 270});
        await controller.start(3000);
        assert((await videoState(page.mainFrame(), "available")).pip);
        await controller.run("stop");
        await controller.dispose();
        controller = null;

        // A new player document can explicitly opt out, either by element or by
        // browser-enforced Permissions Policy. Neither may be forced into PiP.
        for (const denied of [false, true]) {
            await page.goto(host.url);
            const restricted = await embed(page, player.url + (denied ? "/denied" : "/opt-out"));
            await restricted.evaluate(addVideo, {id: "restricted", width: 480, height: 270, disabled: !denied, paused: true});
            assert.strictEqual(await restricted.evaluate(() => document.pictureInPictureEnabled), !denied);
            controller = createPipVideo(page);
            await assert.rejects(controller.start(700), /Picture-in-Picture is unavailable/);
            const result = await videoState(restricted, "restricted");
            assert(!result.pip);
            assert.strictEqual(result.disabled, !denied);
            assert(result.paused);
            await controller.dispose();
            controller = null;
        }
        console.log("PiP video browser checks passed");
    } finally {
        if (controller) await controller.dispose();
        if (browser) await browser.close();
        await Promise.all([host.close(), player.close()]);
    }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
