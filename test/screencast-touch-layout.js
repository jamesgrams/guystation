const assert = require("assert");
const fs = require("fs");
const puppeteer = require("puppeteer");

const portrait = {width: 390, height: 844, isMobile: true, hasTouch: true};
const landscape = {width: 844, height: 390, isMobile: true, hasTouch: true};
const video = ".black-background video";
const haptics = "#screencast-haptics-checkbox";
const fullscreen = 'button[aria-label="Fullscreen"]';
const speedOverlay = ".screencast-wrapper .speed-overlay";

function overlayVisible(page) {
    return page.$$eval(speedOverlay, buttons => buttons.some(button => button.offsetWidth > 0));
}

async function loadViewer(page, supportsHaptics = true, preferred = false, nativeHaptics = false) {
    await page.goto("http://guystation.invalid/");
    await page.addStyleTag({path: require.resolve("../assets/index.css")});
    await page.addScriptTag({path: require.resolve("../assets/index.js")});
    await page.evaluate(({supported, preferred, nativeHaptics}) => {
        window.pulses = [];
        window.sent = [];
        if (nativeHaptics) {
            const channel = new MessageChannel();
            window.GuyStationMirror = channel.port1;
            GuyStationMirror.touchHaptics = true;
            channel.port2.onmessage = event => pulses.push(event.data);
        }
        Object.defineProperty(navigator, "vibrate", {
            value: supported ? duration => { pulses.push(duration); return true; } : undefined
        });
        // Exercise the real screencast form, controls and pointer path with a local video.
        const listeners = {};
        window.notify = (name, state) => listeners[name](state);
        socket = {id: "viewer", connected: true, once() {}, off() {}, on(name, fn) { listeners[name] = fn; },
            emit: (path, data) => sent.push({path, data})};
        watchScreencastSpeed();
        sendRTCMessage = message => sent.push({path: message.path, data: message.body});
        makeRequest = (method, path, body, done) => { if (done) done("{}"); };
        autoloadEzProfiles = done => done();
        startScreencastControllers = () => {};
        connectToSignalServer = (_, player) => {
            screencastViewerId = socket.id;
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
    }, {supported: supportsHaptics, preferred, nativeHaptics});
    await page.waitForFunction(() => document.querySelector("#remote-screencast-form video").videoWidth === 640);
}

async function openOptions(page) {
    await page.evaluate(() => Array.from(document.querySelectorAll("button")).find(b => b.textContent === "Toggle Options").click());
}

async function checkAndroidHaptics(page) {
    // The user has enabled feedback and saved a layout with A at (80, 705).
    await loadViewer(page, false, false, true);
    assert(await page.$eval(haptics, el => el.checked && !el.disabled && el.offsetWidth > 0));
    await page.click("#screencast-controller-only");
    await page.touchscreen.tap(80, 705);
    await page.waitForFunction(() => pulses.length === 1);
    assert.deepStrictEqual(await page.evaluate(() => pulses), ["touch-haptic"]);
    await page.click("#exit-button");
    await page.$eval(haptics, el => el.click());
    await page.click(fullscreen);
    await page.touchscreen.tap(80, 705);
    await page.click("#exit-button");
    assert.deepStrictEqual(await page.evaluate(() => pulses), ["touch-haptic"], "Disabling haptics silences taps");

    // Some WebViews also expose the web API. Only send the native pulse.
    await loadViewer(page, true, false, true);
    await openOptions(page);
    assert(await page.$eval(haptics, el => !el.checked));
    await page.$eval(haptics, el => el.click());
    await page.waitForFunction(() => pulses.length === 1);
    await page.click(fullscreen);
    await page.touchscreen.tap(80, 705);
    await page.waitForFunction(() => pulses.length >= 2);
    assert.deepStrictEqual(await page.evaluate(() => pulses), ["touch-haptic", "touch-haptic"]);

    // The separate two-pulse test is opt-in for builds that understand it.
    await page.click("#exit-button");
    await page.evaluate(() => { GuyStationMirror.testHaptics = true; pulses.length = 0; });
    await page.$eval(haptics, el => { el.click(); el.click(); });
    await page.waitForFunction(() => pulses.length >= 1);
    assert.deepStrictEqual(await page.evaluate(() => pulses), ["test-haptics"]);
    await page.click("#screencast-controller-only");
    await page.touchscreen.tap(80, 705);
    await page.waitForFunction(() => pulses.length >= 2);
    assert.deepStrictEqual(await page.evaluate(() => pulses), ["test-haptics", "touch-haptic"]);
}

async function checkControllerOnly(page) {
    const action = "#screencast-controller-only";
    assert(await page.$eval(action, el => {
        const other = el.nextElementSibling;
        return other.textContent === "Toggle Options" && el.offsetTop === other.offsetTop &&
            el.offsetWidth && el.parentNode.scrollWidth <= el.parentNode.clientWidth;
    }));
    await page.evaluate(() => {
        window.sent.length = 0;
        window.modeChanges = [];
        localStorage.guystationFsNative = "true";
        Object.defineProperty(navigator, "getGamepads", {configurable: true, value: () => [{connected: true}]});
        window.locks = 0;
        Object.defineProperty(navigator, "wakeLock", {configurable: true, value: {
            async request() { locks++; return {release() { locks--; }}; }
        }});
    });
    // Opening before the media connection, or with a physical pad, still gives touch controls.
    await page.click(action);
    await page.waitForFunction(() => window.locks === 1);
    assert(await page.evaluate(() => {
        const panel = document.querySelector(".black-background.controller-only");
        const a = Array.from(panel.querySelectorAll(".key-display")).find(el => el.innerText === "Ⓐ");
        return !panel.querySelector("video").offsetWidth && panel.querySelector("audio").muted &&
            a.offsetWidth && Number(getComputedStyle(a.closest("button")).opacity) > .5;
    }));
    await page.evaluate(() => {
        receiveChannelCallback({channel: {
            readyState: "connecting", send: msg => modeChanges.push(JSON.parse(msg))
        }});
        sendChannel.readyState = "open";
        sendChannel.onopen();
    });
    await page.touchscreen.tap(200, 420);
    await page.touchscreen.tap(343, 738);
    assert.deepStrictEqual(await page.evaluate(() => sent.map(({path, data}) => [path, data.event.value])),
        [["/screencast/gamepad", 1], ["/screencast/gamepad", 0]]);
    await page.setViewport(landscape);
    await page.waitForFunction(() => Array.from(document.querySelectorAll(".key-display")).some(el => el.innerText === "▲"));
    assert(!await page.$eval(video, el => el.offsetWidth));
    await page.click("#exit-button");
    assert(await page.evaluate(() => !document.querySelector(".black-background") && !locks &&
        localStorage.guystationFsNative === "true" && !document.querySelector("audio").muted &&
        document.querySelector("video").offsetWidth > 0));
    await page.click(action);
    await page.click("#exit-button");
    assert.deepStrictEqual(await page.evaluate(() => modeChanges),
        [true, false, true, false].map(body => ({path: "/screencast/controller-only", body})));
    await page.evaluate(() => {
        delete navigator.getGamepads;
        delete navigator.wakeLock;
        delete localStorage.guystationFsNative;
        sendChannel = null;
    });
    await page.setViewport(portrait);
}

async function checkSpeedAction(page, count) {
    const action = ".modal .screencast-tools .speed-action";
    const visible = () => page.$eval(action, el => !!el.offsetWidth);
    const status = data => page.evaluate(state => notify("screencast-speed", state), {
        shadow: false, generation: "preview", available: true, active: false, label: "1×", ...data
    });
    assert(!await visible());
    await status({shadow: true});
    assert(!await visible());
    await status({});
    assert(await visible());
    assert(await page.$eval(action, (el, count) => {
        const tools = el.parentNode;
        const buttons = Array.from(tools.querySelectorAll(".screen-button"));
        return el.title === "Speed Up" && buttons.length === count && buttons.every(button =>
            button.offsetTop === el.offsetTop && button.offsetWidth > 0 && button.scrollWidth <= button.clientWidth) &&
            tools.scrollWidth <= tools.clientWidth;
    }, count), "The complete preview toolbar should fit on one row");
    await page.evaluate(() => { sent.length = 0; });
    await page.click(action);
    assert.deepStrictEqual(await page.evaluate(() => sent), [{path: "/screencast/speed", data: {generation: "preview"}}]);
    await status({active: true, label: "Fast"});
    assert.deepStrictEqual(await page.$eval(action, el =>
        [el !== document.activeElement, el.getAttribute("aria-pressed"), el.dataset.speed]), [true, "true", "Fast"]);
    assert(await page.$eval(action, el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight));
    await page.click("#screencast-size-change");
    assert(!await visible());
    assert(!await overlayVisible(page), "Expanded video has no speed overlay by default");
    await page.click("#screencast-stretch");
    assert(!await visible());
    await page.click("#screencast-size-change");
    assert(await visible());
    await status({available: false});
    assert(!await visible());
}

async function checkRightClick(page, touch) {
    const selector = ".black-background .key-button.right-click";
    await page.click("#edit-button");
    await page.click("#action-button");
    await page.click("#action-button");
    await page.select(".black-background .key-select", "Right Click");
    await page.select(".black-background .key-button.right-click + .key-button .key-select", "⎋");
    await page.click("#edit-button");
    await page.click("#exit-button");
    await page.click(fullscreen);
    assert(await page.$eval(selector, button => {
        const other = button.nextElementSibling;
        const display = button.querySelector(".key-display").getBoundingClientRect();
        const box = button.getBoundingClientRect();
        return display.width <= box.width && display.height <= box.height &&
            button.offsetWidth === other.offsetWidth && button.offsetHeight === other.offsetHeight &&
            getComputedStyle(button).opacity === getComputedStyle(other).opacity;
    }), "Right Click persists in the layout and matches the other touch buttons");
    const picture = await rect(page);
    const onVideo = {id: 2, x: picture.x + picture.width / 2, y: picture.y + picture.height / 2};
    const modifier = {id: 1, x: 80, y: 705};
    const send = (type, ...touchPoints) => touch.send("Input.dispatchTouchEvent", {type, touchPoints});
    const packets = () => page.evaluate(() => sent.splice(0).map(e => [e.path, e.data.button, e.data.down]));
    await page.evaluate(() => { sent.length = 0; });
    await send("touchStart", modifier);
    assert.deepStrictEqual(await packets(), [], "A modifier alone does not send a host event");
    await send("touchStart", modifier, onVideo);
    await page.$eval(selector, button => button.releaseTouches());
    await send("touchEnd");
    assert.deepStrictEqual(await packets(), [["/screencast/pointer", "right", true], ["/screencast/pointer", "right", false]],
        "Releasing the modifier first cannot leave a right-button drag stuck");
    await send("touchStart", modifier);
    await send("touchCancel");
    await page.touchscreen.tap(onVideo.x, onVideo.y);
    assert.deepStrictEqual(await packets(), [["/screencast/pointer", "left", true], ["/screencast/pointer", "left", false]]);
    await page.touchscreen.tap(210, 705);
    assert.deepStrictEqual(await page.evaluate(() => sent.splice(0).map(e => [e.path, e.data.buttons, e.data.down])),
        [["/screencast/buttons", [27], true], ["/screencast/buttons", [27], false]], "Touch Escape sends one press");
    await page.evaluate(() => { shadowViewer = {ready: true, token: "test-shadow"}; });
    await send("touchStart", modifier);
    await send("touchStart", modifier, onVideo);
    await send("touchEnd");
    assert.deepStrictEqual(await page.evaluate(() => {
        shadowViewer = null;
        return sent.splice(0).map(({path, data}) => [path, data.token, data.path, data.body.button, data.body.down]);
    }), [["shadow-input", "test-shadow", "/screencast/pointer", "right", true],
        ["shadow-input", "test-shadow", "/screencast/pointer", "right", false]], "Shadow clicks stay on the private display");
}

async function checkSpeedUp(page, touch) {
    const speed = ".black-background .key-button.speed-up";
    const visible = () => page.$eval(speed, button => !!button.offsetWidth);
    const matchesTouchOpacity = () => page.$eval(speed, button => {
        const other = document.querySelector(".black-background .key-button:not(.speed-up)");
        button.getAnimations().forEach(animation => animation.finish());
        const opacity = getComputedStyle(button).opacity;
        return Number(opacity) < 1 && opacity === getComputedStyle(other).opacity;
    });
    const status = data => page.evaluate(state => notify("screencast-speed", state), {
        shadow: false, available: true, active: false, generation: "run", label: "1×", ...data
    });
    await page.click("#edit-button");
    await page.click("#action-button");
    await page.click("#action-button");
    await page.select(".black-background .key-button .key-select", "Speed Up");
    await page.click("#edit-button");
    assert.strictEqual(await visible(), false, "Unsupported games hide the optional control");
    assert.deepStrictEqual(await page.evaluate(() => JSON.parse(localStorage.guystationMobileKeyMappings)["390x844"][0]),
        {key: "Speed Up", x: 80, y: 705});
    await page.click("#exit-button");
    await page.click(fullscreen);
    await page.click("#edit-button");
    assert(await visible(), "The saved button can still be moved and edited");
    await page.click("#edit-button");
    await status({shadow: true});
    assert.strictEqual(await visible(), false);
    await status({});
    assert(await visible());
    assert(await page.$eval(".modal .speed-action", el => !el.offsetWidth));
    assert(!await overlayVisible(page), "Touch mode uses only its movable speed button");
    assert(await page.$eval(speed + " .fa-forward", icon => getComputedStyle(icon).fontSize !== "0px"));
    assert(await matchesTouchOpacity(), "Speed Up should match the other touch buttons");
    const before = await page.evaluate(() => { sent.length = 0; return screencastCounter; });
    const first = {id: 1, x: 80, y: 705};
    await touch.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [first]});
    await touch.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [first, {id: 2, x: 90, y: 710}]});
    await touch.send("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
    assert.deepStrictEqual(await page.evaluate(() => sent), [{path: "/screencast/speed", data: {generation: "run"}}]);
    assert.strictEqual(await page.evaluate(() => screencastCounter), before);
    assert.strictEqual(await page.$eval(speed, el => el.getAttribute("aria-pressed")), "false");
    await status({active: true, label: "2×"});
    await status({shadow: true, available: false});
    assert.deepStrictEqual(await page.$eval(speed, el => [el.getAttribute("aria-pressed"), el.dataset.speed]), ["true", "2×"]);
    assert(await matchesTouchOpacity(), "Showing the active speed must preserve touch button transparency");
    await drag(touch, 210, 705, 80, 705);
    assert.strictEqual(await page.evaluate(() => sent.filter(e => e.path === "/screencast/speed").length), 1);
    await page.touchscreen.tap(80, 705);
    assert.strictEqual(await page.evaluate(() => sent.filter(e => e.path === "/screencast/speed").length), 2);
    await status({available: false});
    assert.strictEqual(await visible(), false);
    await status({generation: "next"});
    await page.evaluate(() => { socket.connected = false; });
    await page.touchscreen.tap(80, 705);
    assert.strictEqual(await page.evaluate(() => sent.filter(e => e.path === "/screencast/speed").length), 2,
        "Do not queue a speed change for a disconnected socket");
    await page.evaluate(() => notify("disconnect"));
    await status({active: true});
    assert.strictEqual(await visible(), false);
}

async function checkDesktopSpeedOverlay(page) {
    // A 16:9 viewport keeps the control over the picture in all three views.
    await page.setViewport({width: 1280, height: 720});
    await page.evaluate(() => { localStorage.guystationShadowSpeedButton = "true"; });
    await loadViewer(page);
    const status = data => page.evaluate(state => notify("screencast-speed", state), {
        shadow: false, available: true, active: false, generation: "desktop", label: "1×", ...data
    });
    async function clickOverlay(active) {
        assert(await overlayVisible(page));
        assert(await page.$eval(".modal .speed-action", button => !button.offsetWidth));
        assert.deepStrictEqual(await page.$eval(speedOverlay, button =>
            [button.getAttribute("aria-label"), button.getAttribute("aria-pressed"), button.dataset.speed]),
            ["Speed Up", String(active), active ? "2×" : ""]);
        await page.evaluate(() => { sent.length = 0; });
        await page.click(speedOverlay);
        assert.deepStrictEqual(await page.evaluate(() => sent),
            [{path: "/screencast/speed", data: {generation: "desktop"}}],
            "Only the speed request should be sent, with no click through to the game");
        assert(await page.$eval(speedOverlay, button => button !== document.activeElement));
    }
    await page.click("#screencast-size-change");
    await status({shadow: true});
    assert(!await overlayVisible(page));
    await status({});
    await clickOverlay(false);
    await status({active: true, label: "2×"});
    await page.click("#screencast-stretch");
    assert(await page.$(".modal.fit-screen.screencast-stretched"));
    await clickOverlay(true);
    await status({});
    await page.click("#screencast-size-change");
    assert(!await overlayVisible(page), "The preview already has a toolbar action");
    assert(await page.$eval(".modal .speed-action", button => !!button.offsetWidth));
    await page.click(fullscreen);
    await page.waitForSelector(".screencast-wrapper:fullscreen", {timeout: 3000});
    await clickOverlay(false);

    // The same spot must reach the game when speed is no longer available.
    const point = await page.$eval(speedOverlay, button => {
        const rect = button.getBoundingClientRect();
        return [rect.left + rect.width / 2, rect.top + rect.height / 2];
    });
    await status({available: false});
    assert(!await overlayVisible(page));
    await page.mouse.click(...point);
    assert.deepStrictEqual(await page.evaluate(() => sent.filter(e =>
        e.path === "/screencast/pointer" && e.data.down !== undefined).map(e => e.data.down)), [true, false]);
    await page.evaluate(() => document.exitFullscreen());
}

async function checkDesktopViews(page) {
    const stretch = "#screencast-stretch";
    const size = "#screencast-size-change";
    const settings = () => page.evaluate(() => [localStorage.guystationScreencastView, localStorage.guystationShadowView]);
    // Migrate a previous Shadow preference when changing the regular view first.
    await page.evaluate(() => {
        delete localStorage.guystationShadowView;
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
        await checkControllerOnly(page);
        await checkSpeedAction(page, 6);
        assert(await page.$eval(haptics, el => !el.checked && el.offsetWidth > 0 &&
            el.closest("label").textContent === "Touch Haptics" && el.getBoundingClientRect().bottom <= innerHeight));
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
        await page.evaluate(() => { localStorage.guystationShadowSpeedButton = "true"; });
        await checkAndroidHaptics(page);
        await loadViewer(page, false);
        await openOptions(page);
        assert(await page.$eval(haptics, el => el.disabled));
        await page.click(fullscreen);
        await page.touchscreen.tap(80, 705);
        assert(await page.evaluate(() => sent.some(e => e.path === "/screencast/buttons" && e.data.down)));
        await checkRightClick(page, touch);
        await checkSpeedUp(page, touch);
        await page.evaluate(() => { delete localStorage.guystationShadowSpeedButton; });
        await page.setViewport({width: 1024, height: 768, hasTouch: false, isMobile: false});
        await loadViewer(page);
        assert.strictEqual(await page.$("#screencast-controller-only"), null);
        await checkSpeedAction(page, 5);
        await openOptions(page);
        assert.strictEqual(await page.$(haptics), null);
        await checkDesktopViews(page);
        await checkDesktopSpeedOverlay(page);
        assert.deepStrictEqual(errors, []);
    } finally {
        await browser.close();
    }
}

run().catch(err => { console.error(err); process.exitCode = 1; });
