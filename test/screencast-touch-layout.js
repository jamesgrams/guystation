const assert = require("assert");
const fs = require("fs");
const puppeteer = require("puppeteer");

const portrait = {width: 390, height: 844, isMobile: true, hasTouch: true};
const landscape = {width: 844, height: 390, isMobile: true, hasTouch: true};
const video = ".black-background video";
const haptics = "#screencast-haptics-checkbox";
const fullscreen = 'button[aria-label="Fullscreen"]';

async function loadViewer(page, supportsHaptics = true, preferred = false) {
    await page.goto("http://guystation.invalid/");
    await page.addStyleTag({path: require.resolve("../assets/index.css")});
    await page.addScriptTag({path: require.resolve("../assets/index.js")});
    await page.evaluate(({supported, preferred}) => {
        window.pulses = [];
        window.sent = [];
        Object.defineProperty(navigator, "vibrate", {
            value: supported ? duration => { pulses.push(duration); return true; } : undefined
        });
        // Exercise the real screencast form, controls and pointer path with a local video.
        socket = {id: "viewer", connected: true, once() {}, off() {}, emit: (path, data) => sent.push({path, data})};
        sendRTCMessage = message => sent.push({path: message.path, data: message.body});
        makeRequest = (method, path, body, done) => { if (done) done("{}"); };
        autoloadEzProfiles = done => done();
        startScreencastControllers = () => {};
        connectToSignalServer = (_, player) => {
            bindScreencastPointer(player);
            const canvas = document.createElement("canvas");
            canvas.width = 640;
            canvas.height = 360;
            const context = canvas.getContext("2d");
            setInterval(() => context.fillRect(0, 0, 640, 360), 100);
            player.muted = true;
            player.srcObject = canvas.captureStream(10);
        };
        if (preferred) displayPreferredScreencast();
        else displayScreencast();
    }, {supported: supportsHaptics, preferred});
    await page.waitForFunction(() => document.querySelector("#remote-screencast-form video").videoWidth === 640);
}

async function openOptions(page) {
    await page.evaluate(() => Array.from(document.querySelectorAll("button")).find(b => b.textContent === "Toggle Options").click());
}

async function checkDesktopViews(page) {
    const stretch = "#screencast-stretch";
    const size = "#screencast-size-change";
    const settings = () => page.evaluate(() => [localStorage.guystationScreencastView, localStorage.guystationShadowView]);
    // Migrate a previous Shadow preference when changing the regular view first.
    await page.evaluate(() => {
        localStorage.guystationScreencastView = "fit";
        localStorage.guystationShadowStretch = "true";
        document.querySelector("#screencast-mute-checkbox").click();
        document.querySelector("#remote-mode-checkbox").click();
        document.querySelector("#shadow-mode").click();
    });
    await page.select("#screencast-scale-select", "2");
    await page.click(stretch);
    assert(await page.$(".modal.fit-screen.dim-menu.screencast-stretched"));
    assert.deepStrictEqual(await settings(), ["stretch", "stretch"]);
    assert(await page.evaluate(() => !document.activeElement.matches("button")));
    await loadViewer(page, true, true);
    for (const viewport of [{width: 1024, height: 768}, {width: 1400, height: 600}]) {
        await page.setViewport(viewport);
        assert.deepStrictEqual(await page.$eval(".modal.fit-screen video", el => {
            const {width, height} = el.getBoundingClientRect();
            return [width, height, getComputedStyle(el).objectFit];
        }), [viewport.width, viewport.height, "fill"]);
        // In either viewport this corner would be outside the picture in Fit.
        await page.mouse.click(10, 10);
        const down = await page.evaluate(() => sent.filter(e => e.path === "/screencast/pointer" && e.data.down).pop().data);
        assert(Math.abs(down.xPercent * viewport.width - 10) < 1);
        assert(Math.abs(down.yPercent * viewport.height - 10) < 1);
    }
    await page.click(stretch);
    assert.deepStrictEqual(await settings(), ["fit", "stretch"]);
    await loadViewer(page, true, true);
    assert.strictEqual(await page.$eval(".modal.fit-screen video", el => getComputedStyle(el).objectFit), "contain");
    await page.mouse.click(10, 10);
    assert(await page.evaluate(() => !sent.some(e => e.path === "/screencast/pointer" && e.data.down)));
    await page.click(size);
    assert.deepStrictEqual(await settings(), ["fit", "stretch"]);
    assert.strictEqual(await page.evaluate(() => localStorage.guystationShadowMute), "false");
    assert(await page.evaluate(() => ["screencast-mute-checkbox", "remote-mode-checkbox", "shadow-mode"]
        .every(id => document.getElementById(id).checked) && document.getElementById("screencast-scale-select").value === "2"));
    await page.click(fullscreen);
    await page.waitForFunction(() => document.fullscreenElement && localStorage.guystationScreencastView === "fullscreen",
        {timeout: 3000});
    await page.evaluate(() => document.exitFullscreen());
    assert.deepStrictEqual(await settings(), ["fullscreen", "stretch"]);
}

async function rect(page) {
    return page.$eval(video, el => {
        const {x, y, width, height} = el.getBoundingClientRect();
        return {x, y, width, height};
    });
}

async function rotate(page, viewport) {
    await page.setViewport(viewport);
    await page.waitForFunction(({width, height}) => {
        const bounds = document.querySelector(".black-background video").getBoundingClientRect();
        return width < height ? bounds.width === width : bounds.height === height;
    }, {}, viewport);
}

async function drag(touch, x, y, toX, toY) {
    for (const [type, points] of [["touchStart", [{x, y}]], ["touchMove", [{x: toX, y: toY}]], ["touchEnd", []]]) {
        await touch.send("Input.dispatchTouchEvent", {type, touchPoints: points});
    }
}

async function run() {
    const browser = await puppeteer.launch({executablePath: process.env.CHROME_BIN ||
        (fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : puppeteer.executablePath()),
        args: ["--no-sandbox"]});
    try {
        const page = await browser.newPage();
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.setRequestInterception(true);
        page.on("request", req => req.isNavigationRequest() ? req.respond({
            contentType: "text/html", body: '<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body></body></html>'
        }) : req.abort());
        await page.setViewport(portrait);
        await loadViewer(page);
        assert(await page.$eval(haptics, el => !el.checked && !!el.closest(".hidden")));
        await openOptions(page);
        assert(await page.$eval(haptics, el => !el.disabled && !el.closest(".hidden")));

        // Retain a layout saved by an older client. There is room above the buttons for the video.
        const buttons = [{key: "A", x: 80, y: 705}, {key: "B", x: 210, y: 705}, {key: "🕹️L", x: 325, y: 705}];
        const layouts = {"390x844": buttons, "844x390": [{key: "B", x: 760, y: 322}]};
        await page.evaluate(keys => { localStorage.guystationMobileKeyMappings = JSON.stringify(keys); }, layouts);
        await page.click(fullscreen);
        const initial = await rect(page);
        assert(initial.width === 390 && Math.abs(initial.height - 390 * 360 / 640) <= 1);
        assert(Math.abs(initial.y - (844 - initial.height) / 2) < 1);
        await page.touchscreen.tap(80, 705);
        assert.deepStrictEqual(await page.evaluate(() => pulses), []);
        await page.click("#exit-button");
        await page.$eval(haptics, el => el.click());
        await page.click(fullscreen);
        const touch = await page.target().createCDPSession();
        await drag(touch, 80, 705, 210, 705);
        await drag(touch, 325, 705, 330, 715);
        assert.strictEqual(await page.evaluate(() => pulses.filter(value => value > 0).length), 3,
            "A slide across two buttons and one stick contact should produce three pulses");
        await page.evaluate(() => { pulses.length = 0; sent.length = 0; });

        await page.click("#edit-button");
        await page.click("#action-button");
        await page.touchscreen.tap(80, 705);
        await drag(touch, 195, 422, 195, 10);
        await page.click("#edit-button");
        const moved = await rect(page);
        assert(Math.abs(moved.y) <= 1 && moved.width === initial.width && moved.height === initial.height);
        assert.deepStrictEqual(await page.evaluate(() => [pulses, sent]), [[], []]);
        await page.touchscreen.tap(98, 82);
        const events = await page.evaluate(() => sent.filter(e => e.path === "/screencast/pointer").map(e => e.data));
        assert.deepStrictEqual(events.map(e => e.down), [true, false]);
        assert(Math.abs(events[0].xPercent - 98 / moved.width) < 0.01);
        assert(Math.abs(events[0].yPercent - 82 / moved.height) < 0.01);

        await rotate(page, landscape);
        const centered = await rect(page);
        assert(Math.abs(centered.x - (844 - centered.width) / 2) < 1);
        await page.click("#edit-button");
        await drag(touch, 422, 195, 838, 195);
        await page.click("#edit-button");
        const sideways = await rect(page);
        assert(Math.abs(sideways.x + sideways.width - 844) < 1);
        await rotate(page, portrait);
        assert.deepStrictEqual(await rect(page), moved);

        // Exiting mid-edit discards the draft. Reopening and a page reload both restore the saved positions.
        await page.click("#edit-button");
        const onKey = {id: 2, x: 80, y: 705}, onVideo = {id: 1, x: 195, y: 110};
        const buttonLeft = () => page.$eval(".black-background .key-button", b => b.getBoundingClientRect().left);
        const originalLeft = await buttonLeft();
        await touch.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [onVideo, onKey]});
        onVideo.y = 415;
        await touch.send("Input.dispatchTouchEvent", {type: "touchMove", touchPoints: [onVideo, onKey]});
        const draft = await rect(page);
        assert(draft.y > 200);
        assert.strictEqual(await buttonLeft(), originalLeft);
        onKey.x += 40;
        await touch.send("Input.dispatchTouchEvent", {type: "touchMove", touchPoints: [onVideo, onKey]});
        assert.strictEqual(await buttonLeft(), originalLeft + 40);
        assert.deepStrictEqual(await rect(page), draft);
        await touch.send("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
        await page.click("#exit-button");
        await page.click(fullscreen);
        assert.deepStrictEqual(await rect(page), moved);
        await loadViewer(page);
        await openOptions(page);
        assert(await page.$eval(haptics, el => el.checked));
        await page.click(fullscreen);
        assert.deepStrictEqual(await rect(page), moved);
        assert.deepStrictEqual(await page.evaluate(() => JSON.parse(localStorage.guystationMobileKeyMappings)["390x844"]), buttons);
        await page.touchscreen.tap(80, 705);
        assert.strictEqual(await page.evaluate(() => pulses.length), 1);

        // Rotate with the editor open. Done should keep each change with the viewport where it was made.
        await page.click("#edit-button");
        await page.click("#action-button");
        await drag(touch, 195, 110, 195, 210);
        const portraitDraft = await rect(page);
        assert(Math.abs(portraitDraft.y - 100) < 1);
        await rotate(page, landscape);
        assert.deepStrictEqual(await rect(page), sideways);
        await drag(touch, 422, 195, 335, 195);
        const landscapeDraft = await rect(page);
        assert(Math.abs(landscapeDraft.x - sideways.x + 87) < 1);
        await page.click("#edit-button");
        assert.deepStrictEqual(await rect(page), landscapeDraft);
        await rotate(page, portrait);
        assert.deepStrictEqual(await rect(page), portraitDraft);
        await page.click("#exit-button");
        await page.click(fullscreen);
        assert.deepStrictEqual(await rect(page), portraitDraft);
        await rotate(page, landscape);
        assert.deepStrictEqual(await rect(page), landscapeDraft);
        assert.deepStrictEqual(await page.evaluate(() => JSON.parse(localStorage.guystationMobileKeyMappings)), layouts);
        // X discards the whole edit session, including the draft from the previous orientation.
        await page.click("#edit-button");
        await page.click("#action-button");
        await drag(touch, 422, 195, 250, 195);
        assert((await rect(page)).x < 1);
        await rotate(page, portrait);
        await drag(touch, 195, 210, 195, 400);
        assert((await rect(page)).y > 280);
        await page.click("#exit-button");
        await page.click(fullscreen);
        assert.deepStrictEqual(await rect(page), portraitDraft);
        await rotate(page, landscape);
        assert.deepStrictEqual(await rect(page), landscapeDraft);
        await rotate(page, portrait);
        await loadViewer(page, false);
        await openOptions(page);
        assert(await page.$eval(haptics, el => el.disabled));
        await page.click(fullscreen);
        await page.touchscreen.tap(80, 705);
        assert(await page.evaluate(() => sent.some(e => e.path === "/screencast/buttons" && e.data.down)));
        await page.setViewport({width: 1024, height: 768, hasTouch: false, isMobile: false});
        await loadViewer(page);
        await openOptions(page);
        assert.strictEqual(await page.$(haptics), null);
        await checkDesktopViews(page);
        assert.deepStrictEqual(errors, []);
    } finally {
        await browser.close();
    }
}

run().catch(err => { console.error(err); process.exitCode = 1; });
