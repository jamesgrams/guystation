const assert = require("assert");
const fs = require("fs");
const http = require("http");
const puppeteer = require("puppeteer");
const {createPipVideo, findVideo} = require("../src/lib/pip-video");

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

        // A large disabled player can arrive before the playable one in another
        // frame. It must not win PiP selection or be started by the scanner.
        await page.goto(host.url);
        await page.evaluate(addVideo, {id: "disabled", width: 760, height: 280, disabled: true, paused: true});
        controller = createPipVideo(page);
        const starting = controller.start(3500);
        const alternate = await embed(page, player.url + "/eligible");
        await alternate.evaluate(addVideo, {id: "allowed", width: 360, height: 200, paused: true, shadow: true});
        await starting;
        assert((await videoState(alternate, "allowed")).pip);
        assert((await videoState(page, "disabled")).paused);
        await controller.run("stop");
        await controller.dispose();
        controller = null;
        // Media remote discovery has no PiP requirement.
        await alternate.evaluate(() => videos.allowed.pause());
        const ordinary = await findVideo(page, Date.now() + 1000);
        assert.strictEqual(await ordinary.el.evaluate(el => el.id), "disabled");
        await ordinary.el.dispose();

        // A new player document can explicitly opt out, either by element or by
        // browser-enforced Permissions Policy. Neither may be forced into PiP.
        const present = el => { el.dataset.presented = "yes"; };
        for (const denied of [false, true]) {
            await page.goto(host.url);
            const restricted = await embed(page, player.url + (denied ? "/denied" : "/opt-out"));
            await restricted.evaluate(addVideo, {id: "restricted", width: 480, height: 270, disabled: !denied, paused: true});
            assert.strictEqual(await restricted.evaluate(() => document.pictureInPictureEnabled), !denied);
            for (const presentation of [undefined, present]) {
                controller = createPipVideo(page, presentation);
                await assert.rejects(controller.start(700), denied ? /page does not allow/ : /player has disabled/);
                await controller.dispose();
                controller = null;
            }
            const result = await videoState(restricted, "restricted");
            assert(!result.pip);
            assert.strictEqual(result.disabled, !denied);
            assert(result.paused);
            assert(!await restricted.evaluate(() => videos.restricted.dataset.presented));
        }

        // Capture presents in the tab, so a missing native PiP API alone
        // should not prevent an otherwise permitted remote picture.
        await page.goto(host.url);
        await page.evaluate(addVideo, {id: "inline", width: 480, height: 270, paused: true});
        await page.evaluate(() => { videos.inline.requestPictureInPicture = undefined; });
        controller = createPipVideo(page);
        await assert.rejects(controller.start(700), /browser does not support native/);
        assert((await videoState(page, "inline")).paused);
        await controller.dispose();
        controller = createPipVideo(page, present);
        await controller.start(2500);
        assert.strictEqual(await page.evaluate(() => videos.inline.dataset.presented), "yes");
        assert(!(await videoState(page, "inline")).pip);
        await controller.dispose();

        // Some player settings are applied after playback has begun.
        await page.evaluate(() => {
            const video = videos.inline;
            video.pause();
            delete video.dataset.presented;
            video.onplaying = () => { video.disablePictureInPicture = true; };
        });
        controller = createPipVideo(page, present);
        await assert.rejects(controller.start(3000), /player has disabled/);
        assert(!await page.evaluate(() => videos.inline.dataset.presented));
        await controller.dispose();
        controller = null;

        // Serve a local fixture at the player's URL without contacting Spectrum.
        await page.setRequestInterception(true);
        page.on("request", request => request.respond({
            contentType: "text/html",
            headers: request.url().endsWith("?denied") ? {"Permissions-Policy": "picture-in-picture=()"} : {},
            body: "<!doctype html><body>"
        }));
        const live = "https://watch.spectrum.net/livetv";
        await page.goto(live + "?tmsid=123");
        await page.evaluate(addVideo, {id: "channel", width: 480, height: 270, disabled: true});
        controller = createPipVideo(page, present);
        await controller.start(3000);
        assert.strictEqual(await page.evaluate(() => videos.channel.dataset.presented), "yes");
        assert((await videoState(page, "channel")).disabled);
        await controller.dispose();
        controller = createPipVideo(page);
        await controller.start(3000);
        assert((await videoState(page, "channel")).pip);
        await controller.run("fullscreen");
        await page.evaluate(() => { videos.channel.disablePictureInPicture = true; });
        await controller.run("pip");
        assert((await videoState(page, "channel")).pip);
        await controller.run("stop");
        await controller.dispose();
        for (const url of [live + "?denied", "https://watch.spectrum.net/guide", "https://watch.spectrum.net.example/livetv"]) {
            await page.goto(url);
            await page.evaluate(addVideo, {id: "other", width: 480, height: 270, disabled: true});
            controller = createPipVideo(page);
            await assert.rejects(controller.start(650), url.endsWith("?denied") ? /page does not allow/ : /player has disabled/);
            assert((await videoState(page, "other")).disabled);
            await controller.dispose();
        }
        controller = null;
        console.log("PiP video browser checks passed");
    } finally {
        if (controller) await controller.dispose();
        if (browser) await browser.close();
        await Promise.all([host.close(), player.close()]);
    }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
