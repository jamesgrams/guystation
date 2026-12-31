"use strict";

// Exercise the real browser shadow driver and WebRTC on a private X server,
// null audio sink and disposable Chrome profile. No real TV or sign-in is used.
const assert = require("assert");
const fs = require("fs-extra");
const http = require("http");
const os = require("os");
const path = require("path");
const {spawn, execFile} = require("child_process");
const {promisify} = require("util");
const puppeteer = require("puppeteer");
const {startShadowBrowser, tabCaptureArgs, isShadowTarget, createStationPage} = require("../src/lib/shadow-browser");
const {timeout} = require("../src/lib/shadow-desktop");
const run = promisify(execFile), wait = promisify(setTimeout);

function fixture(req, res) {
    res.setHeader("Content-Type", "text/html");
    if (req.url === "/pip") return res.end(`<body style="background:red"><iframe
        style="width:420px;height:250px;border:0" src="/player"></iframe></body>`);
    if (req.url.startsWith("/player")) return res.end(`<body style="background:red"><script>
        const canvas = document.createElement("canvas");
        canvas.width = 368; canvas.height = 207;
        const context = canvas.getContext("2d");
        const paint = () => {
            context.fillStyle = "#1e3";
            context.fillRect(0, 0, canvas.width, canvas.height);
        };
        paint();
        setInterval(paint, 80);
        const video = window.player = document.createElement("video");
        document.body.attachShadow({mode: "open"}).appendChild(video);
        video.controls = true;
        video.disablePictureInPicture = !!location.search;
        video.srcObject = canvas.captureStream(12);
        </script></body>`);
    if (req.url === "/child") return res.end("<title>Next game</title><body style='height:400vh;background:#c32'>Next</body>");
    if (req.url === "/red" || req.url === "/green") return res.end(`<title>Shared site</title><body>
        <script>
            const color = location.pathname.slice(1);
            let frame = 0;
            function draw() {
                document.body.style.background = color === "red" ? (frame % 2 ? "#d32" : "#e32") : (frame % 2 ? "#2d3" : "#2e3");
                localStorage[color] = ++frame;
                requestAnimationFrame(draw);
            }
            draw();
            onkeydown = event => { if (event.isTrusted) localStorage[color + "Key"] = event.code; };
        </script></body>`);
    if (req.url !== "/game") return res.end("<title>Test TV</title><body style='background:navy'>TV</body>");
    res.end(`<title>Test game</title><body style="margin:0;background:#c32;height:100vh">
    <script>
        localStorage.shared = localStorage.tv === "sample" && document.cookie.includes("fixture=1");
        let frames = 0;
        function draw() {
            document.body.style.background = ++frames % 2 ? "#c32" : "#d32";
            if (frames % 5 === 0) localStorage.frames = frames;
            requestAnimationFrame(draw);
        }
        draw();
        const audio = new AudioContext(), tone = audio.createOscillator();
        tone.connect(audio.destination);
        tone.start();
        document.addEventListener("keydown", e => { if (e.isTrusted) localStorage.keyCode = e.code; });
        document.addEventListener("click", e => { if (e.isTrusted) localStorage.click = "yes"; });
    </script></body>`);
}

// Puppeteer 9 can cache ":" from the first frame snapshot if the extension
// page commits while it attaches. Chrome's target URL tracks the actual tab.
const isRelay = page => page.target().url().startsWith("chrome-extension://");

function inspectRelay() {
    const Peer = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends Peer {
        constructor() { super(); }
        addTrack(track, stream) {
            if (track.kind === "video") window.capture = new ImageCapture(track);
            return super.addTrack(track, stream);
        }
    };
}

async function relayColor() {
    if (!window.capture) return null;
    const frame = await capture.grabFrame();
    const ctx = document.createElement("canvas").getContext("2d");
    ctx.drawImage(frame, 0, 0, 1, 1);
    frame.close();
    const [r, g] = ctx.getImageData(0, 0, 1, 1).data;
    return r > 155 && g < 85 ? "red" : g > 155 && r < 85 ? "green" : "";
}

async function checkPip(browser, tv, origin, until) {
    const worker = startShadowBrowser(browser);
    const stopped = new Promise(resolve => worker.once("exit", resolve));
    const send = (type, data) => worker.send({type, data});
    let offer;
    try {
        await timeout(new Promise((resolve, reject) => {
            worker.on("message", ({type, data}) => {
                if (type === "ready") resolve();
                if (type === "ended") reject(new Error(data));
                if (type === "signal" && data.description) offer = data.description;
            });
            send("launch", {siteUrl: origin + "/pip", pip: true});
        }), 14000, "Remote PiP did not find the video");
        const pages = (await browser.pages()).filter(page => isShadowTarget(page.target()));
        const player = pages.find(page => page.url().endsWith("/pip"));
        const relay = pages.find(isRelay);
        const child = player.frames().find(frame => frame.url().endsWith("/player"));
        assert.deepStrictEqual(await player.evaluate(() => {
            const frame = document.querySelector("iframe");
            return [frame.offsetWidth, frame.offsetHeight, document.pictureInPictureElement];
        }), [1280, 720, null]);
        assert.deepStrictEqual(await child.evaluate(() => [window.player.offsetWidth, window.player.offsetHeight,
            window.player.paused, window.player.controls, document.pictureInPictureElement]), [1280, 720, false, false, null]);
        await relay.evaluate(inspectRelay);
        send("watch");
        await until(async () => offer && await relay.evaluate(relayColor) === "green", "PiP did not fill the tab");
        send("input", {path: "/screencast/buttons", body: {buttons: [65], down: true}});
        send("pip-control", "pause");
        await until(() => child.evaluate(() => player.paused), "Remote PiP did not pause");
        send("pip-control", "play");
        await until(() => child.evaluate(() => !player.paused), "Remote PiP did not play");
        assert.deepStrictEqual(await tv.evaluate(() => unwanted), []);
    } finally {
        send("quit");
        await timeout(stopped, 6000, "PiP worker did not stop");
        assert.strictEqual((await browser.pages()).length, 1);
    }
    const blocked = startShadowBrowser(browser);
    const closed = new Promise(resolve => blocked.once("exit", resolve));
    const events = [];
    blocked.on("message", message => events.push(message));
    try {
        blocked.send({type: "launch", data: {siteUrl: origin + "/player?private-token", pip: true}});
        await timeout(closed, 12000, "Blocked PiP did not close");
        assert.deepStrictEqual(events.map(e => e.type), ["ended"]);
        assert.match(events[0].data, /player has disabled Picture-in-Picture/);
        assert(!events[0].data.includes("private-token"));
        assert.strictEqual((await browser.pages()).length, 1);
    } finally { blocked.kill(); }
}

// Two clients can launch different titles on the same website at the same
// instant. Inspect each relay's outgoing track before any WebRTC encoding.
async function checkParallel(browser, tv, origin, until) {
    const workers = [startShadowBrowser(browser), startShadowBrowser(browser)];
    const stopped = workers.map(worker => new Promise(resolve => worker.once("exit", resolve)));
    const send = (index, type, data) => workers[index].send({type, data});
    const input = (index, key) => {
        for (const down of [true, false]) send(index, "input", {path: "/screencast/buttons", body: {buttons: [key], down}});
    };
    const shadows = async () => (await browser.pages()).filter(page => isShadowTarget(page.target()));
    try {
        await timeout(Promise.all(workers.map((worker, i) => new Promise((resolve, reject) => {
            worker.on("message", ({type, data}) => {
                if (type === "ready") resolve();
                if (type === "ended") reject(new Error(data));
            });
            send(i, "launch", {system: "browser", siteUrl: origin + (i ? "/green" : "/red")});
        }))), 15000, "Concurrent browser launch stalled");
        const pages = await shadows();
        assert.strictEqual(pages.length, 4);
        const relays = pages.filter(isRelay);
        assert.strictEqual(relays.length, 2);
        await Promise.all(relays.map(p => p.evaluate(inspectRelay)));
        const colors = () => Promise.all(relays.map(p => p.evaluate(relayColor)));
        send(0, "watch");
        await until(async () => (await colors()).includes("red"), "First relay picked the wrong title");
        send(1, "watch");
        await until(async () => (await colors()).sort().join() === "green,red", "The relays shared a capture source");
        input(0, 65);
        input(1, 66);
        await until(() => tv.evaluate(() => localStorage.redKey === "KeyA" && localStorage.greenKey === "KeyB"),
            "A key crossed between Browser games");
        send(0, "home");
        await wait(400);
        const counts = () => tv.evaluate(() => [+localStorage.red, +localStorage.green]);
        const [red, green] = await counts();
        await until(async () => (await counts())[1] > green + 5, "Pausing red also paused green");
        assert.strictEqual((await counts())[0], red, "Red did not pause independently");
        send(0, "quit");
        await timeout(stopped[0], 5000, "The first browser worker did not close");
        assert.strictEqual((await shadows()).length, 2);
        input(1, 67);
        await until(() => tv.evaluate(() => localStorage.greenKey === "KeyC"), "Closing red interrupted green");
        assert.deepStrictEqual(await tv.evaluate(() => unwanted), []);
    } finally {
        for (const worker of workers) worker.kill();
        await timeout(Promise.all(stopped), 6000, "The concurrent browser workers did not close");
    }
}

// Receive the offer in a muted, unattached player so the null sink only
// measures sound that the game itself accidentally sends to the TV.
function viewer() {
    const peer = window.peer = new RTCPeerConnection();
    const video = window.video = document.createElement("video");
    video.muted = true;
    video.autoplay = true;
    video.srcObject = new MediaStream();
    peer.ontrack = ({track}) => video.srcObject.addTrack(track);
    peer.onicecandidate = ({candidate}) => {
        if (candidate && window.peer === peer) window.toSender({candidate: candidate.toJSON()});
    };
    const ice = [];
    window.offer = async ({description, candidate}) => {
        if (description) {
            await peer.setRemoteDescription(description);
            await peer.setLocalDescription(await peer.createAnswer());
            await window.toSender({description: peer.localDescription.toJSON()});
            for (const item of ice.splice(0)) await peer.addIceCandidate(item);
        } else if (candidate && peer.remoteDescription) await peer.addIceCandidate(candidate);
        else if (candidate) ice.push(candidate);
    };
}

async function check(env, origin, app) {
    const args = ["--no-sandbox", "--disable-gpu", "--no-proxy-server", "--start-maximized",
        "--autoplay-policy=no-user-gesture-required", "--auto-select-desktop-capture-source=Entire screen",
        "--disable-features=WebRtcHideLocalIpsWithMdns",
        "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1", ...tabCaptureArgs];
    const menuUrl = origin + "/tv";
    if (app) args.push("--app=" + menuUrl, "--start-fullscreen");
    const browser = await puppeteer.launch({
        env, args, userDataDir: path.join(env.HOME, app ? "app" : "tab"),
        executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome", headless: false,
        defaultViewport: null, pipe: true, ignoreDefaultArgs: ["--disable-extensions", ...(app ? ["about:blank"] : [])]
    });
    let worker, stopped, monitor, failure, ready, ended;
    const send = (type, data) => worker.send({type, data});
    const input = (name, body) => send("input", {path: "/screencast/" + name, body});
    const active = async () => (await run("xdotool", ["getactivewindow"], {env})).stdout;
    async function until(condition, message) {
        for (let i = 0; i < 160; i++) {
            if (failure) throw failure;
            if (ended) throw new Error("The shadow window exited early");
            if (await condition()) return;
            await wait(75);
        }
        assert.fail(message);
    }
    try {
        const tv = app ? await (await browser.waitForTarget(t => t.url() === menuUrl)).page() : (await browser.pages())[0];
        if (!app) await tv.goto(menuUrl);
        await tv.bringToFront();
        await tv.waitForFunction(url => location.href === url && document.title === "Test TV" &&
            document.readyState === "complete" && document.hasFocus(), {}, menuUrl);
        const tvWindow = await active();
        const viewport = () => tv.evaluate(() => [innerWidth, innerHeight]);
        const beforeSharing = await viewport();
        await tv.evaluate(() => {
            window.startingHeight = innerHeight;
            window.minHeight = innerHeight;
            addEventListener("resize", () => { window.minHeight = Math.min(window.minHeight, innerHeight); });
            localStorage.tv = "sample";
            document.cookie = "fixture=1; path=/";
            window.unwanted = [];
            for (const type of ["blur", "keydown", "click"]) window.addEventListener(type, () => unwanted.push(type));
        });
        await tv.exposeFunction("toSender", data => send("signal", data));
        let samples = 0, peak = 0;
        monitor = spawn("parec", ["--device=guystation.monitor", "--raw", "--channels=1", "--rate=48000",
            "--format=s16le"], {env, stdio: ["ignore", "pipe", "ignore"]});
        monitor.on("error", error => { failure = error; });
        monitor.stdout.on("data", buffer => {
            for (let i = 0; i + 1 < buffer.length; i += 2) peak = Math.max(peak, Math.abs(buffer.readInt16LE(i)));
            samples += Math.floor(buffer.length / 2);
        });
        await checkPip(browser, tv, origin, until);
        assert.strictEqual(await active(), tvWindow);
        await checkParallel(browser, tv, origin, until);
        assert.strictEqual(await active(), tvWindow);
        worker = startShadowBrowser(browser);
        stopped = new Promise(resolve => worker.once("exit", () => { ended = true; resolve(); }));
        let signals = Promise.resolve();
        worker.on("message", ({type, data}) => {
            if (type === "ready") ready = true;
            if (type === "ended" && data) failure = new Error(data);
            if (type === "signal") {
                signals = signals.then(() => tv.evaluate(signal => window.offer(signal), data))
                    .catch(error => { failure = error; });
            }
        });
        send("launch", {system: "browser", siteUrl: origin + "/game"});
        await until(() => ready, "Browser did not finish launching");
        const shadow = (await browser.pages()).filter(page => isShadowTarget(page.target()));
        assert.strictEqual(shadow.length, 2);
        assert(!isShadowTarget(tv.target()));
        const sender = shadow.find(isRelay);
        await sender.evaluate(() => {
            // No public ICE servers are needed for this loopback test.
            const Peer = window.RTCPeerConnection;
            window.RTCPeerConnection = class extends Peer {
                constructor() { super(); window.senderPeer = this; }
            };
        });
        assert.strictEqual(await tv.evaluate(() => localStorage.shared), "true");
        assert.strictEqual(await active(), tvWindow);

        async function watch() {
            await tv.evaluate(viewer);
            send("watch", {waitForVideo: true});
            await until(() => tv.evaluate(() => video.readyState >= 2), "No first frame");
            send("play");
            await until(() => tv.evaluate(async () => {
                const canvas = document.createElement("canvas");
                const ctx = canvas.getContext("2d");
                ctx.drawImage(video, 0, 0, 1, 1);
                const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
                const stats = Array.from((await peer.getStats()).values());
                return r > 130 && g < 100 && b < 100 && stats.some(s =>
                    s.type === "inbound-rtp" && s.kind === "audio" && s.bytesReceived > 500);
            }), "Expected the game's red frames and sound");
            await until(() => sender.evaluate(async () => Array.from((await senderPeer.getStats()).values())
                .some(s => s.type === "media-source" && s.kind === "audio" && s.totalAudioEnergy > 0)),
                "Shadow audio was silent");
        }
        await watch();
        assert.deepStrictEqual(await viewport(), beforeSharing, "Chrome's tab-sharing bar covered part of the TV");
        assert(await tv.evaluate(() => minHeight === startingHeight), "A sharing bar flashed on the TV");
        const game = shadow.find(page => page !== sender);
        for (const down of [true, false]) {
            input("buttons", {buttons: [65], down});
            input("pointer", {xPercent: .5, yPercent: .5, button: "left", down});
        }
        await until(() => tv.evaluate(() => localStorage.keyCode === "KeyA" && localStorage.click === "yes"),
            "Shadow input did not reach the game");
        assert.deepStrictEqual(await game.evaluate(async () => {
            const player = document.body.appendChild(document.createElement("div"));
            player.style.cssText = "width:40px;height:20px";
            await player.requestFullscreen();
            return [document.fullscreenElement === player, player.offsetWidth, player.offsetHeight];
        }), [true, 1280, 720]);
        assert.strictEqual(await active(), tvWindow);
        assert.deepStrictEqual(await game.evaluate(async () => {
            const player = document.fullscreenElement;
            await document.exitFullscreen();
            return [document.fullscreenElement, player.offsetWidth, player.offsetHeight];
        }), [null, 40, 20]);
        await until(() => samples > 5000, "No TV audio samples");
        send("home");
        await tv.evaluate(() => peer.close());
        await wait(500);
        const paused = await tv.evaluate(() => +localStorage.frames);
        await wait(550);
        assert(paused > 0);
        assert.strictEqual(await tv.evaluate(() => +localStorage.frames), paused);
        await watch();
        await until(() => tv.evaluate(before => +localStorage.frames > before, paused), "Game did not resume");
        await timeout(game.evaluate(() => { debugger; }), 1500, "The debugger stayed active during play");
        assert.strictEqual(await active(), tvWindow);
        assert.deepStrictEqual(await tv.evaluate(() => unwanted), []);

        // A normal screencast still has to choose the desktop while the
        // shadow tab is streaming.
        assert.strictEqual(await timeout(tv.evaluate(async () => {
            const stream = await navigator.mediaDevices.getDisplayMedia({video: {cursor: "always"}, audio: false});
            const [track] = stream.getVideoTracks();
            const {displaySurface} = track.getSettings();
            track.stop();
            return displaySurface;
        }), 5000, "TV capture did not start"), "monitor");

        // A site opening another tab must stay in the same captured window.
        await game.evaluate(() => {
            const link = document.createElement("a");
            link.target = "_blank";
            link.href = "/child";
            link.style.cssText = "position:fixed;inset:0";
            document.body.appendChild(link);
        });
        for (const down of [true, false]) input("pointer", {xPercent: .5, yPercent: .5, button: "left", down});
        await until(() => game.url() === origin + "/child", "The link left the captured window");
        const scroll = value => input("gamepad", {event: {type: 3, code: 4, value}});
        scroll(100);
        await until(() => game.evaluate(() => scrollY > 0), "The gamepad did not scroll the new page");
        scroll(0);
        assert.strictEqual(await active(), tvWindow);
        assert.strictEqual((await browser.pages()).length, 3);

        // Chrome's only ordinary windows may both belong to the shadow player.
        // Opening a TV game must still use a separate foreground window.
        const regular = app ? await createStationPage(browser) : await browser.newPage();
        assert(!isShadowTarget(regular.target()));
        const windowId = async page => (await page._client.send("Browser.getWindowForTarget")).windowId;
        assert(!(await Promise.all(shadow.map(windowId))).includes(await windowId(regular)));
        if (app) {
            send("home");
            await wait(500);
        }
        send("quit");
        await timeout(stopped, 5000, "Shadow game did not exit");
        if (failure) throw failure;
        assert.strictEqual(peak, 0, "The shadow player's audio reached the TV");
        assert.strictEqual((await browser.pages()).length, 2);
        assert(!regular.isClosed() && !tv.isClosed());
    } finally {
        if (monitor) monitor.kill();
        if (worker && !ended) send("quit");
        await browser.close().catch(() => {});
    }
}

async function main() {
    const home = await fs.mkdtemp(path.join(os.tmpdir(), "gs-shadow-profile-"));
    const server = http.createServer(fixture);
    const desktop = spawn("xvfb-run", ["-a", "-n", "211", "-s", "-screen 0 1280x720x24 -noreset -nolisten tcp",
        "sh", path.resolve(__dirname, "../scripts/headless-session.sh"), "--shadow-desktop"], {
        env: {HOME: home, TMPDIR: home, PATH: process.env.PATH, XDG_RUNTIME_DIR: home,
            DBUS_SESSION_BUS_ADDRESS: "unix:path=" + path.join(home, "no-bus")},
        stdio: ["pipe", "ignore", "inherit", "pipe"], detached: true
    });
    const closed = new Promise(resolve => desktop.once("close", resolve));
    try {
        const env = await timeout(new Promise((resolve, reject) => {
            let line = "";
            desktop.once("error", reject);
            desktop.once("exit", () => reject(new Error("Test desktop closed during startup")));
            desktop.stdio[3].setEncoding("utf8").on("data", chunk => {
                line += chunk;
                if (!line.endsWith("\n")) return;
                try { resolve(JSON.parse(line)); } catch (error) { reject(error); }
            });
        }), 12000, "Test desktop failed to start");
        // The driver invokes X11 tools from this Node process as well.
        process.env.DISPLAY = env.DISPLAY;
        process.env.XAUTHORITY = env.XAUTHORITY;
        await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
        for (const app of [true, false]) {
            await timeout(check(env, "http://127.0.0.1:" + server.address().port, app), 45000, "Profile check stalled");
        }
    } finally {
        server.close();
        desktop.stdin.end();
        await timeout(closed, 4000, "Test desktop did not close").catch(() => {
            if (desktop.pid && desktop.exitCode === null) process.kill(-desktop.pid, "SIGKILL");
        });
        await fs.remove(home);
    }
}

main().then(() => console.log("Shared Chrome profile checks passed")).catch(error => {
    console.error(error);
    process.exitCode = 1;
});
