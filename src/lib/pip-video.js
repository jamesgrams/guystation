// Each browser operation runs in the document that owns the video. The top
// document can report the shadow host or iframe as its fullscreen element.
function collectPlayers(framesOnly = false) {
    const elements = [];
    const roots = [document];
    for (const root of roots) {
        for (const el of root.querySelectorAll("*")) {
            if (el.shadowRoot) roots.push(el.shadowRoot);
            if (el.tagName === "IFRAME" || el.tagName === "FRAME" || (!framesOnly && el.tagName === "VIDEO")) elements.push(el);
        }
    }
    return elements;
}

function measurePlayer(el, availableArea, presentation) {
    if (!el.isConnected) return null;
    const video = el.tagName === "VIDEO";
    const root = el.getRootNode();
    const presented = video && (root.pictureInPictureElement === el || root.fullscreenElement === el);
    const rect = el.getBoundingClientRect();
    const width = Math.min(innerWidth, rect.right) - Math.max(0, rect.left);
    const height = Math.min(innerHeight, rect.bottom) - Math.max(0, rect.top);
    if (!presented) {
        if (width <= 0 || height <= 0) return null;
        for (let node = el; node; node = node.parentElement || node.getRootNode().host) {
            const style = getComputedStyle(node);
            if (style.visibility !== "visible" || style.display === "none" || Number(style.opacity) === 0) return null;
        }
    }
    const area = Math.min(availableArea, Math.max(0, width * height));
    if (!video) return {area};
    if (el.error) return null;
    const ready = el.readyState >= 1 && el.videoWidth > 0;
    const hasSource = !!(el.srcObject || el.currentSrc || el.getAttribute("src") ||
        el.querySelector("source[src]:not([src=''])"));
    if (!ready && (!hasSource || el.readyState >= 1)) return null; // Empty shell or audio-only media.
    const playing = !el.paused && !el.ended;
    // Size puts a feature player ahead of a playing thumbnail. Playback
    // breaks ties between similarly sized players, including preloaded videos.
    const preview = el.ended || (el.loop && el.muted);
    const score = presented ? Number.MAX_SAFE_INTEGER :
        area * (playing ? 2 : 1) * (ready ? 1.25 : 1) * (preview ? 0.4 : 1) *
        (el.duration >= 600 ? 1.25 : 1);
    const previewGrace = preview ? 8000 : area < 320 * 180 ? 1250 : 0;
    // The media remote also uses discovery, but it doesn't enter PiP. Tab
    // capture needs the site's permission, not a native PiP window on the host.
    let blocked = null, enableNativePip = false;
    if (presentation) {
        const doc = el.ownerDocument;
        const policy = doc.permissionsPolicy || doc.featurePolicy;
        if (doc.pictureInPictureEnabled === false || (policy && typeof policy.allowsFeature === "function" &&
            !policy.allowsFeature("picture-in-picture"))) blocked = "policy";
        else if (presentation === "native" && (!doc.pictureInPictureEnabled ||
            typeof el.requestPictureInPicture !== "function")) blocked = "unsupported";
        else if (el.disablePictureInPicture || el.hasAttribute("disablepictureinpicture")) {
            // Spectrum hides native PiP on its live player. Only an explicit
            // PiP request on the selected video needs to change that flag.
            if (window === window.top && location.origin === "https://watch.spectrum.net" &&
                /^\/livetv\/?$/.test(location.pathname)) enableNativePip = presentation === "native";
            else blocked = "player";
        }
    }
    return {score, ready, previewGrace, canLoad: !ready && el.paused && hasSource, blocked, enableNativePip};
}

async function release(handle) {
    if (handle) await handle.dispose().catch(() => {});
}

// A captured tab needs the video and its containing frames to fill the
// viewport. Resolve each iframe in its parent, even across different origins.
async function presentInTab(video, frame, present) {
    for (let parent; (parent = frame.parentFrame()); frame = parent) {
        const list = await parent.evaluateHandle(collectPlayers, true);
        let elements;
        try {
            elements = await list.getProperties();
            for (const el of elements.values()) {
                if (await el.contentFrame().catch(() => null) === frame) {
                    await el.evaluate(present);
                    break;
                }
            }
        } finally {
            await release(list);
            if (elements) await Promise.all(Array.from(elements.values(), release));
        }
    }
    await video.evaluate(present);
}

async function findVideo(page, deadline, presentation) {
    let best = null, finished = false, timer;
    async function visit(frame, area) {
        if (finished) return;
        let list;
        try {
            list = await frame.evaluateHandle(collectPlayers);
            if (finished) return;
            const elements = await list.getProperties();
            await release(list);
            list = null;
            await Promise.all(Array.from(elements.values(), async el => {
                let keep = false;
                try {
                    if (finished) return;
                    const info = await el.evaluate(measurePlayer, area, presentation);
                    if (!info || finished) return;
                    if (info.score === undefined) {
                        const child = await el.contentFrame();
                        if (child) await visit(child, info.area);
                    } else if (!best || (!!info.blocked !== !!best.info.blocked ? !info.blocked : info.score > best.info.score)) {
                        const previous = best;
                        best = {el, frame, info};
                        keep = true;
                        if (previous) await release(previous.el);
                    }
                } catch (_) { /* An embedded player may navigate or detach during discovery. */ }
                finally { if (!keep) await release(el); }
            }));
        } finally { await release(list); }
    }
    // A frame can detach while Puppeteer is waiting for its execution context.
    // Use the best player we have and dispose of handles that arrive after the scan.
    try {
        await Promise.race([
            visit(page.mainFrame(), Number.MAX_SAFE_INTEGER).catch(() => {}),
            new Promise(resolve => { timer = setTimeout(resolve, Math.max(1, Math.min(1000, deadline - Date.now()))); })
        ]);
    } finally { finished = true; clearTimeout(timer); }
    return best;
}

// Return short status codes across the browser boundary, including for
// page-defined play() failures. Only local messages are shown to the user.
async function control(el, action, timeout, enableNativePip) {
    if (!el.isConnected) return "missing";
    const doc = el.ownerDocument;
    const root = el.getRootNode();
    const ownsPip = () => root.pictureInPictureElement === el;
    const ownsFullscreen = () => root.fullscreenElement === el;
    let timer;
    try {
        const execute = async () => {
            if (action === "stop") {
                if (ownsFullscreen()) await doc.exitFullscreen();
                if (ownsPip()) await doc.exitPictureInPicture();
                return;
            }
            if (action === "prepare") {
                const deadline = Date.now() + timeout;
                await el.play();
                const firstTime = el.currentTime, began = Date.now();
                const minimum = Math.min(2, timeout / 3000, el.duration > 0 ? el.duration / 3 : 2);
                // Some streaming players pause, seek and restart at time zero after the
                // first playing event, dropping PiP. Wait for actual playback progress.
                do {
                    if (!el.isConnected) return "missing";
                    if (el.error || el.ended) return "playback";
                    if (el.readyState >= 2 && el.videoWidth && !el.paused && !el.seeking) {
                        const played = el.played;
                        for (let i = 0; i < played.length; i++) {
                            if (played.start(i) <= el.currentTime && played.end(i) >= el.currentTime - 0.1 &&
                                el.currentTime - played.start(i) >= minimum) return;
                        }
                        if (el.currentTime - firstTime >= minimum) return;
                        // A static camera or canvas stream can display a frame without a running clock.
                        if (typeof MediaStream !== "undefined" && el.srcObject instanceof MediaStream &&
                            el.currentTime === firstTime && Date.now() - began >= 500) return;
                    }
                    await new Promise(resolve => setTimeout(resolve, 100));
                } while (Date.now() < deadline);
                return "playback";
            }
            if (action === "pip") {
                if (ownsFullscreen()) await doc.exitFullscreen();
                if (ownsPip()) return;
                if (enableNativePip) el.disablePictureInPicture = false;
                await el.requestPictureInPicture();
                // Let the site's player react to entry before reporting success.
                await new Promise(resolve => setTimeout(resolve, 150));
                if (!el.isConnected) return "missing";
                if (!ownsPip()) return "request";
            }
            if (action === "fullscreen" && !ownsFullscreen()) await el.requestFullscreen();
            if (action === "play" && el.paused) await el.play();
            if (action === "pause") el.pause();
        };
        return await Promise.race([execute(), new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error("Timeout")), timeout);
        })]);
    } catch (err) {
        if (!el.isConnected) return "missing";
        if (action === "prepare" || action === "play") return "playback";
        if (action === "fullscreen") return "fullscreen";
        if (el.disablePictureInPicture) return "player";
        if (err.name === "SecurityError") return "policy";
        if (err.name === "NotSupportedError") return "unsupported";
        return "request";
    } finally { clearTimeout(timer); }
}

const messages = {
    missing: "Could not find a playable video. Open the watch page, start the episode or movie, and try Picture-in-Picture again.",
    player: "This video player has disabled Picture-in-Picture.",
    policy: "This page does not allow Picture-in-Picture.",
    unsupported: "This browser does not support native Picture-in-Picture.",
    playback: "The player could not start playback. Start the video on the site and try Picture-in-Picture again.",
    request: "The browser could not open Picture-in-Picture. Start the video on its watch page and try again.",
    fullscreen: "The browser could not put this video in fullscreen."
};

function fail(code) {
    const error = new Error(messages[code]);
    error.userMessage = error.message;
    throw error;
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// A captured tab supplies its own presentation step. It shares the normal
// player discovery, permissions, playback checks and replacement handling.
function createPipVideo(page, present) {
    let selected, selectedFrame, mode, disposed = false;
    const presentation = present ? "capture" : "native";
    const inspect = el => el.evaluate(measurePlayer, Number.MAX_SAFE_INTEGER, presentation).catch(() => null);

    async function select(timeout, allowLoad) {
        const start = Date.now(), deadline = start + timeout;
        let warming, blocked = false;
        try {
            do {
                if (disposed || page.isClosed()) fail("missing");
                const best = await findVideo(page, deadline, presentation);
                if (best) {
                    const {el, frame, info} = best;
                    blocked = info.blocked;
                    // Give a title page time to replace decorative loops with the actual player.
                    const grace = blocked ? Math.max(1000, info.previewGrace) : info.previewGrace;
                    const waitForMain = Date.now() - start < Math.min(grace, timeout / 2);
                    if (info.ready && !waitForMain && !disposed) {
                        if (blocked) { await release(el); fail(blocked); }
                        const previous = selected;
                        selected = el;
                        selectedFrame = frame;
                        await release(previous);
                        return;
                    }
                    if (!blocked && !waitForMain && allowLoad && info.canLoad && !disposed) {
                        const same = warming && warming.frame === frame &&
                            await el.evaluate((a, b) => a === b, warming.el).catch(() => false);
                        if (!same) {
                            if (warming) await release(warming.el);
                            warming = best;
                            // A preload="none" player may not fetch metadata until play().
                            await el.evaluate(v => { v.play().catch(() => {}); }).catch(() => {});
                        }
                    }
                    if (warming !== best) await release(el);
                }
                const remaining = deadline - Date.now();
                if (remaining > 0) await sleep(Math.min(250, remaining));
            } while (Date.now() < deadline);
            fail(blocked || "missing");
        } finally { if (warming) await release(warming.el); }
    }

    async function run(action, timeout = 10000) {
        if (action === "stop") {
            if (selected) await selected.evaluate(control, "stop", timeout).catch(() => {});
            mode = null;
            return;
        }
        if (!["start", "pause", "play", "fullscreen", "pip"].includes(action)) throw new Error("Unknown PiP action");
        const deadline = Date.now() + timeout;
        for (let attempt = 0; attempt < 2 && !disposed; attempt++) {
            const current = selected && await inspect(selected);
            const attached = current && current.ready && !current.blocked;
            if (!attached) await select(Math.max(1, deadline - Date.now()), action === "start" || action === "play");
            const target = selected;
            if (!target || disposed) fail("missing");
            // A site may have replaced the original element between commands.
            let actions = [action];
            if (action === "start") actions = ["prepare", "pip"];
            else if (!attached && mode && (action === "play" || action === "pause")) actions = [mode, action];
            let result;
            for (const next of actions) {
                // A player can swap videos or opt out while starting playback.
                // Recheck before presenting, including when capturing the tab.
                let enableNativePip = false;
                if (next === "pip") {
                    const info = await inspect(target);
                    if (!info || !info.ready || info.blocked) {
                        result = "missing";
                        break;
                    }
                    enableNativePip = info.enableNativePip;
                }
                if (next === "pip" && present) {
                    result = await presentInTab(target, selectedFrame, present).catch(() => "missing");
                } else {
                    result = await target.evaluate(control, next, Math.max(1, deadline - Date.now()), enableNativePip).catch(() => "missing");
                }
                if (result) break;
                if (next === "pip") mode = "pip";
                else if (next === "fullscreen") mode = "fullscreen";
            }
            if (!result) return;
            if (result !== "missing") fail(result);
            const stale = selected;
            selected = null;
            selectedFrame = null;
            await release(stale);
        }
        fail("missing");
    }

    return {
        start: (timeout = 30000) => run("start", timeout),
        run,
        async dispose() {
            disposed = true;
            const stale = selected;
            selected = null;
            selectedFrame = null;
            await release(stale);
        }
    };
}

module.exports = {createPipVideo, findVideo, isPipVideoMessage: message => Object.values(messages).includes(message)};
