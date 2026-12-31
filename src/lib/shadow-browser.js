"use strict";

const {EventEmitter} = require("events");
const {createHash, randomBytes} = require("crypto");
const path = require("path");
const {execFile} = require("child_process");
const {promisify} = require("util");
const {captureShadow, timeout} = require("./shadow-desktop");
const {createShadowTabInput} = require("./shadow-tab-input");
const {createPipVideo} = require("./pip-video");
const run = promisify(execFile);
const wait = promisify(setTimeout);
const nonce = () => randomBytes(16).toString("hex");
// Chrome shows getDisplayMedia's tab-sharing bar in every tab of the
// profile, even on the TV. Use tabCapture for a specific offscreen tab.
// The local extension has only a blank page, no scripts or host access.
// Chrome derives unpacked extension IDs from the absolute directory path.
const capturePath = path.resolve(__dirname, "../shadow-capture");
const captureId = createHash("sha256").update(capturePath).digest("hex").slice(0, 32)
    .replace(/./g, n => String.fromCharCode(97 + parseInt(n, 16)));
const tabCaptureArgs = ["--enable-unsafe-extension-debugging", "--allowlisted-extension-id=" + captureId];
const loaded = new WeakSet();
const owned = new WeakSet();
const opening = new Set();
const selections = new WeakMap();

// X11 invalidates xdotool's window search if another worker remaps a
// window mid-search. Load the extension once over Puppeteer's local pipe.
// Serialize just this setup, never the website loads or playback.
async function selectTab(browser, task) {
    const previous = selections.get(browser) || Promise.resolve();
    const start = async () => {
        if (!loaded.has(browser)) {
            const {id} = await timeout(browser._connection.send("Extensions.loadUnpacked", {path: capturePath}),
                5000, "Loading Shadow Browser").catch(() => {
                const error = new Error("Update Chrome or Chromium and allow local extensions for Browser streaming.");
                error.userMessage = error.message;
                throw error;
            });
            if (id !== captureId) throw new Error("Unexpected Shadow Browser extension.");
            loaded.add(browser);
        }
        await task();
    };
    const current = previous.then(start, start);
    selections.set(browser, current);
    try { await current; }
    finally {
        if (selections.get(browser) === current) selections.delete(browser);
    }
}

// Puppeteer can report a target before Target.createTarget has returned its ID.
// Identify it by the unique initial URL, then by object identity across navigation.
function isShadowTarget(target) {
    if (!target) return false;
    if (!owned.has(target) && (opening.has(target.url()) || owned.has(target.opener()))) owned.add(target);
    return owned.has(target);
}

async function createStationPage(browser) {
    // In app mode the shadow window may be Chrome's only normal window.
    // Chrome would put newPage() there, including a new TV or PiP launch.
    if (!selections.has(browser) && !browser.targets().some(isShadowTarget)) return browser.newPage();
    const {targetId} = await browser._connection.send("Target.createTarget", {
        url: "about:blank", newWindow: true, background: false
    });
    return (await browser.waitForTarget(target => target._targetId === targetId, {timeout: 5000})).page();
}

// Open in the existing default context. A second Chrome process must never
// open the live profile directory. Chrome needs a mapped window to draw the
// captured tab, even though the TV must keep its own foreground window.
async function openWindow(browser, title, windows, closed) {
    const url = "chrome-extension://" + captureId + "/capture.html?" + title;
    opening.add(url);
    try {
        const {targetId} = await browser._connection.send("Target.createTarget", {
            url, background: true, newWindow: true, windowState: "normal",
            width: 320, height: 240, left: -3000, top: -5000
        });
        const target = await browser.waitForTarget(t => t._targetId === targetId, {timeout: 5000});
        owned.add(target);
        const page = await target.page();
        if (closed()) return page.close();
        windows.add(page);
        const cdp = await target.createCDPSession();
        await cdp.send("Emulation.setFocusEmulationEnabled", {enabled: true});
        await page.waitForFunction(expected => location.href === expected && document.readyState === "complete",
            {timeout: 5000}, url);
        const tabId = await page.evaluate(async title => {
            document.title = title;
            return (await chrome.tabs.getCurrent()).id;
        }, title);
        if (!Number.isInteger(tabId) || tabId < 0) throw new Error("Could not identify the Shadow Browser tab.");
        const options = {timeout: 2000};
        const search = () => run("xdotool", ["search", "--sync", "--onlyvisible", "--all", "--pid",
            String(browser.process().pid), "--name", "^" + title], options);
        const {stdout} = await search().catch(error => {
            // Another session can close while xdotool walks the window tree.
            if (!/BadWindow/.test(error.stderr)) throw error;
            return search();
        });
        const id = stdout.trim().split("\n")[0];
        // Chrome can inherit --start-maximized. Even a restored window is
        // clamped to the visible desktop by the WM. Remap only this window
        // unmanaged, so it stays offscreen and out of the task switcher.
        await run("xdotool", ["set_window", "--overrideredirect", "1", id,
            "windowunmap", "--sync", id, "windowmap", "--sync", id,
            "windowmove", "--", id, "-3000", "-3000"], options);
        return {page, cdp, tabId};
    } finally {
        opening.delete(url);
    }
}

// Keep links in the captured window. A new foreground tab would otherwise
// steal focus from the TV, and the viewer would still see the previous tab.
function preparePage(pip) {
    Object.defineProperty(navigator, "getGamepads", {value: () => []});
    // Native fullscreen activates the captured window on the TV. Put the
    // player in the tab's own top layer, keeping its DOM and playback intact.
    // Chrome's own video buttons bypass the JavaScript Fullscreen API.
    document.addEventListener("loadstart", ({target}) => {
        if (target instanceof HTMLVideoElement) {
            target.controlsList.add("nofullscreen");
            // The PiP selector checks the site's own opt-out and Permissions
            // Policy. Never apply our normal shadow opt-out to that player.
            if (!pip) target.disablePictureInPicture = true;
        }
    }, true);
    let full = null;
    const style = new CSSStyleSheet();
    style.replaceSync(`[data-gs-shadow-full] {
        position: fixed !important; inset: 0 !important; box-sizing: border-box !important;
        margin: 0 !important; border: 0 !important; padding: 0 !important;
        width: 100vw !important; height: 100vh !important;
        max-width: none !important; max-height: none !important; z-index: 2147483647 !important;
    }`);
    document.adoptedStyleSheets.push(style);
    function changed(element) {
        for (const type of ["fullscreenchange", "webkitfullscreenchange"]) {
            element.dispatchEvent(new Event(type, {bubbles: true, composed: true}));
        }
    }
    async function exit() {
        if (!full) return;
        const element = full;
        full = null;
        if (element.hasAttribute("data-gs-shadow-full")) {
            element.removeAttribute("data-gs-shadow-full");
            element.removeAttribute("popover");
        }
        changed(element);
    }
    async function enter() {
        if (full === this) return;
        if (full) await exit();
        if (this !== document.documentElement && !this.hasAttribute("popover")) {
            const root = this.getRootNode();
            if (root instanceof ShadowRoot && !root.adoptedStyleSheets.includes(style)) root.adoptedStyleSheets.push(style);
            this.setAttribute("data-gs-shadow-full", "");
            if (this.showPopover) {
                this.setAttribute("popover", "manual");
                try { this.showPopover(); } catch (_) { this.removeAttribute("popover"); }
            }
        }
        full = this;
        changed(this);
    }
    if (pip) {
        // Never open a native PiP or fullscreen window on the TV. The viewer
        // sees this tab's top layer through its isolated audio/video stream.
        HTMLVideoElement.prototype.requestPictureInPicture = async () => {
            throw new DOMException("Captured tab", "NotAllowedError");
        };
        Object.defineProperty(document, "presentCapturedVideo", {value: async el => {
            if (el instanceof HTMLVideoElement) {
                el.controls = false;
                el.style.setProperty("object-fit", "contain", "important");
                el.style.setProperty("background", "black", "important");
            }
            await enter.call(el);
        }});
    }
    for (const key of ["fullscreenElement", "webkitFullscreenElement", "webkitCurrentFullScreenElement"]) {
        Object.defineProperty(document, key, {get: () => full && full.isConnected ? full : null});
    }
    for (const key of ["fullscreen", "webkitIsFullScreen"]) {
        Object.defineProperty(document, key, {get: () => !!document.fullscreenElement});
    }
    Element.prototype.requestFullscreen = Element.prototype.webkitRequestFullscreen =
        Element.prototype.webkitRequestFullScreen = enter;
    document.exitFullscreen = document.webkitExitFullscreen = document.webkitCancelFullScreen = exit;
    document.addEventListener("click", event => {
        const link = event.target.closest && event.target.closest("a[target]");
        if (link && link.target.toLowerCase() === "_blank") link.target = "_self";
    }, true);
    window.open = url => {
        if (url) {
            const next = new URL(url, location.href);
            if (/^https?:$/.test(next.protocol)) location.assign(next.href);
        }
        return null;
    };
}

async function pauseMedia(page, pause) {
    await Promise.all(page.frames().map(frame => frame.evaluate(value => {
        for (const el of document.querySelectorAll("video,audio")) {
            if (value && !el.paused) {
                el.dataset.shadowResume = "1";
                el.pause();
            } else if (!value && el.dataset.shadowResume) {
                delete el.dataset.shadowResume;
                el.play().catch(() => {});
            }
        }
    }, pause).catch(() => {})));
}

// Present the same message interface as the isolated emulator worker. Only
// this pair of windows belongs to the session, never the TV or PiP pages.
function startShadowBrowser(browser) {
    const worker = new EventEmitter();
    const windows = new Set();
    let game, sender, cdp, controls, player, pip = false, paused = false, watching = false, closing;
    let queue = Promise.resolve();
    worker.connected = true;
    function notify(type, data) {
        if (!closing) worker.emit("message", {type, data});
    }
    function close(error) {
        if (closing) return closing;
        worker.connected = false;
        closing = Promise.resolve().then(async () => {
            if (error) worker.emit("message", {type: "ended", data: pip ?
                error.userMessage || "Couldn’t open or stream this video. Check the link and try again." : error.message});
            if (player) await timeout(player.dispose(), 500, "Releasing player").catch(() => {});
            if (controls) await timeout(controls.close(), 500, "Releasing controls").catch(() => {});
            // Close the player before ending tab audio capture.
            for (const page of windows) {
                if (page.isClosed()) continue;
                await timeout(page.close(), 2000, "Closing the shadow window").catch(() => {});
            }
            worker.emit("exit", 0);
        });
        return closing;
    }
    async function pause(value) {
        if (value === paused || closing) return;
        paused = value;
        if (value) {
            await controls.release();
            await pauseMedia(game, true);
            // Chrome keeps captured tabs running even when Page.setWebLifecycleState
            // requests a freeze. Suspend this target's JS, including animation frames.
            await cdp.send("Debugger.enable", {maxScriptsCacheSize: 0});
            await cdp.send("Debugger.pause");
        } else {
            // Disabling also cancels a pending pause on an idle page. Leave the
            // debugger off during play so sites' debugger statements are inert.
            await cdp.send("Debugger.disable");
            await pauseMedia(game, false);
        }
    }
    async function script(lines) {
        for (const line of lines) {
            for (let i = 0; i < 4 && !closing; i++) {
                await wait(3000);
                while (paused && !closing) await wait(150);
                if (closing) return;
                try { await game.evaluate(line); break; } catch (_) { /* Page is still loading. */ }
            }
        }
    }
    async function openCapture() {
        const title = "GSGame-" + nonce();
        const player = await openWindow(browser, title, windows, () => closing);
        if (closing) return;
        game = player.page;
        cdp = player.cdp;
        game.once("close", () => close());
        await cdp.send("Emulation.setDeviceMetricsOverride", {width: 1280, height: 720, deviceScaleFactor: 1, mobile: false});
        const capture = await openWindow(browser, "GSRelay-" + nonce(), windows, () => closing);
        if (closing) return;
        sender = capture.page;
        const lost = () => close(new Error("The shadow tab stopped sharing."));
        sender.once("close", lost);
        await sender.exposeFunction("sendSignal", data => notify("signal", data));
        await sender.exposeFunction("captureEnded", lost);
        // Start capture before navigating, so the site's first sounds stay
        // on the private stream. A tab ID is stable across navigations.
        await timeout(sender.evaluate(captureShadow, player.tabId), 10000, "Chrome could not share the shadow tab.");
    }
    async function launch(spec) {
        pip = spec.pip === true;
        await selectTab(browser, async () => {
            if (closing) return;
            // Finish remapping or closing these windows before the next worker.
            try { await openCapture(); }
            catch (error) { await close(error); }
        });
        if (closing) return;
        await game.evaluateOnNewDocument(preparePage, pip);
        await game.goto(spec.siteUrl, {waitUntil: "domcontentloaded", timeout: 25000});
        if (closing) return;
        if (pip) {
            if (Array.isArray(spec.script)) await script(spec.script);
            if (closing) return;
            player = createPipVideo(game, el => el.ownerDocument.presentCapturedVideo(el));
            await player.start();
            return notify("ready");
        }
        let stickPointer = false;
        controls = createShadowTabInput({page: game, onError: close, onHome: () => notify("home"),
            onPointer(point, relative) {
                if (relative || stickPointer) notify("pointer", relative ? point : null);
                stickPointer = relative;
            }});
        await pause(true);
        if (Array.isArray(spec.script)) script(spec.script).catch(close);
        notify("ready");
    }
    async function handle({type, data}) {
        if (closing) return;
        if (type === "launch") return launch(data);
        if (pip && type !== "watch" && type !== "signal") {
            if (type === "pip-control" && (data === "play" || data === "pause")) await player.run(data);
            return;
        }
        if (type === "watch") {
            watching = true;
            // The captured renderer must be running to produce its first frame.
            await pause(false);
            await sender.evaluate(() => window.watch());
        } else if (type === "home") {
            watching = false;
            await pause(true);
            await sender.evaluate(() => window.unwatch());
        } else if (watching && type === "play") await pause(false);
        else if (watching && type === "signal") await sender.evaluate(data => window.receiveSignal(data), data);
        else if (watching && !paused && type === "input") controls.input(data);
    }
    worker.send = message => {
        if (message.type === "quit") return close();
        queue = queue.then(() => handle(message)).catch(close);
    };
    worker.kill = () => close();
    return worker;
}

module.exports = {startShadowBrowser, isShadowTarget, tabCaptureArgs, createStationPage};
