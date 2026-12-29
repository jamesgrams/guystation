"use strict";

// Exercise the real Browser Control preview with a disposable X display,
// Chrome screen capture, WebRTC, Socket.IO and native pointer/keyboard events.
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const child = require("child_process");
const {promisify} = require("util");
const puppeteer = require("puppeteer");
const controls = require("./browser-keyboard");
const wait = promisify(setTimeout);
const code = fs.readFileSync(require.resolve("../src/index.js"), "utf8");

async function run() {
    assert(process.env.DISPLAY && /xvfb-run/.test(process.env.XAUTHORITY), "Use a private X server");
    const wm = child.spawn("openbox", ["--sm-disable"], {stdio: "ignore"});
    const app = require("express")();
    const server = require("http").createServer(app);
    const io = require("../src/lib/socket-server")(server);
    let host, client;
    try {
        app.use("/assets", require("express").static("assets"));
        app.get("/", (req, res) => res.send(`<!doctype html>
            <meta name="viewport" content="width=device-width,initial-scale=1">
            <script src="/assets/socket.io.js"></script><script src="/assets/index.js"></script>
            <script>window.removeEventListener("load", load)</script>
            <body><input id="first" style="position:fixed;left:5%;width:40%;top:40%;height:15%">
            <input id="second" style="position:fixed;left:55%;width:40%;top:40%;height:15%">
            <script>window.edits=[];document.oninput=e=>edits.push(e.target.id)</script></body>`));
        await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
        const origin = "http://127.0.0.1:" + server.address().port;
        const executablePath = process.env.CHROME_BIN || "/usr/bin/google-chrome";
        const args = ["--no-sandbox", "--no-proxy-server", "--disable-background-networking", "--mute-audio",
            "--autoplay-policy=no-user-gesture-required"];
        host = await puppeteer.launch({executablePath, headless: false, defaultViewport: null,
            args: [...args, "--start-fullscreen", "--auto-select-desktop-capture-source=Entire screen"]});
        client = await puppeteer.launch({executablePath, args});
        const page = (await host.pages())[0], remote = await client.newPage();
        const errors = [];
        for( const p of [page, remote] ) {
            p.setDefaultTimeout(8000);
            p.on("pageerror", error => errors.push(error.message));
            await p.evaluateOnNewDocument(() => {
                // Keep ICE candidates local.
                const Peer = window.RTCPeerConnection;
                window.RTCPeerConnection = class extends Peer { constructor() { super({iceServers: []}); } };
            });
        }
        const state = controls(page, []);
        const robot = require("../node_modules/.guystation/screencast-pointer.node");
        assert.deepStrictEqual(robot.getScreenSize(), {width: 1024, height: 720});
        robot.moveMouse(52, 128);
        assert.deepStrictEqual(robot.getMousePos(), {x: 52, y: 128});
        let clickDelay = 0;
        Object.assign(state, {
            robot, console, process, currentEmulator: true, alignedMouseWindow: null, pointerBoundsReadAt: 0,
            pointerDisplayBounds: null, screencastPointers: new Map(), screencastInputQueues: new Map(),
            ScreencastInputQueue: require("../src/lib/screencast-input"), screencastKeyboardWrite: Promise.resolve(),
            screencastModifierKeycodes: {}, headlessSession: false, x11InputNames: require("../src/lib/x11map").inputNames,
            execFile: promisify(child.execFile), execPromise: async cmd => (await promisify(child.exec)(cmd)).stdout,
            moveSharingPromptFrom: () => wait(clickDelay)
        });
        for( const name of ["getScreencastPoint", "moveScreencastMouse", "releaseScreencastButton",
            "applyScreencastPointer", "queueScreencastEvent", "performScreencastButtons", "queueScreencastKeys", "writeScreencastKeys"] ) {
            vm.runInContext(code.match(new RegExp("^(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], state);
        }
        const bind = vm.runInContext("(socket => {" + code.slice(code.indexOf('    socket.on("/screencast/pointer"'),
            code.indexOf('    socket.on("disconnect"', code.indexOf('    socket.on("/screencast/pointer"'))) + "})", state);
        let sender;
        io.on("connection", socket => {
            bind(socket);
            socket.on("request", (req, ack) => {
                if( req.url.startsWith("/screencast/connect?") ) assert(req.url.includes("numControllers=0"));
                if( req.url.startsWith("/browser/") ) return;
                ack(JSON.stringify({status: "success"}));
            });
            socket.on("connect-screencast-streamer", () => { sender = socket; });
            socket.on("connect-screencast-client", () => {
                state.screencastPointers.set(socket.id, {heldButtons: new Set(), pending: Promise.resolve()});
                page.evaluate(id => startConnectionToPeer(true, id), socket.id).catch(error => errors.push(error.message));
            });
            for( const kind of ["ice", "sdp"] ) socket.on(kind, packet => {
                const peer = socket === sender ? io.to(packet.id) : sender;
                peer.emit(kind, {id: socket === sender ? "server" : socket.id, ice: packet.candidate, sdp: packet.description});
            });
        });
        await page.exposeFunction("guystationPerform", (route, data, id) => {
            assert.strictEqual(route, "/screencast/buttons");
            return state.performScreencastButtons(data.buttons, data.down, data.counter, data.timestamp, id);
        });
        await state.addGamepadControls(page);
        await page.goto(origin);
        await page.bringToFront();
        await page.evaluate(() => {
            isServer = true;
            socket = io.connect(location.origin);
            // Capture only this test display. No audio device is needed.
            navigator.mediaDevices.getUserMedia = () => Promise.reject(new Error("No audio"));
            connectToSignalServer(true);
        });
        await page.waitForFunction(() => !!localStream);
        await page.bringToFront();
        await page.waitForFunction(() => document.hasFocus());
        await remote.setViewport({width: 1200, height: 850, isMobile: true, hasTouch: true});
        await remote.goto(origin);
        await remote.addStyleTag({url: origin + "/assets/index.css"});
        await remote.addScriptTag({url: origin + "/assets/pad-keyboard.js"});
        await remote.addScriptTag({url: origin + "/assets/pad-navigation.js"});
        await remote.evaluate(() => {
            const functions = document.createElement("div");
            functions.id = "functions";
            document.body.replaceChildren(functions);
            socket = io.connect(location.origin);
            socket.on("connect", () => { enableControls(); displayBrowserControls(); });
        });
        await remote.waitForFunction(() => document.querySelector("video") && document.querySelector("video").videoWidth &&
            sendChannel && sendChannel.readyState === "open");
        await wait(550);
        const point = async x => remote.evaluate(x => {
            const video = document.querySelector("video");
            video.scrollIntoView({block: "center"});
            const rect = video.getBoundingClientRect();
            const width = Math.min(rect.width, rect.height * video.videoWidth / video.videoHeight);
            return [rect.left + rect.width / 2 + (x - 0.5) * width, rect.top + rect.height / 2];
        }, x);
        clickDelay = 180;
        await remote.mouse.click(...await point(.25));
        await remote.keyboard.type("web");
        await page.waitForFunction(() => first.value === "web");
        await remote.keyboard.press("Tab");
        await page.waitForFunction(() => document.activeElement.id === "second");
        assert.strictEqual(await remote.evaluate(() => document.activeElement.tagName), "BODY");
        await remote.setViewport({width: 390, height: 740, isMobile: true, hasTouch: true});
        await remote.type("#forward-input", "café ");
        await remote.keyboard.sendCharacter("🐶");
        clickDelay = 300;
        await remote.touchscreen.tap(...await point(.35));
        await remote.click("#send-browser-text");
        await remote.waitForFunction(() => document.getElementById("forward-input").value === "");
        assert.deepStrictEqual(await page.evaluate(() => [first.value, second.value, edits]),
            ["webcafé 🐶", "", ["first", "first", "first", "first"]]);
        // The preview uses the client pad for its own controls, even when
        // a video track is playing. Compose a draft and send it from the pad.
        await remote.evaluate(() => {
            const pad = {id: "Xbox", index: 0, connected: true, mapping: "standard", buttons: Array(17).fill(0), axes: [0, 0]};
            Object.defineProperty(navigator, "getGamepads", {value: () => [pad]});
            function poll() {
                manageGamepadInput();
                clearTimeout(gamepadPollTimeout);
            }
            window.press = key => {
                pad.buttons[key] = 1;
                poll();
                pad.buttons[key] = 0;
                poll();
            };
            poll();
            press(0); // Open Text.
            press(0); // q
            press(15);
            press(0); // w
            press(9); // Done
        });
        assert.strictEqual(await remote.$eval("#forward-input", field => field.value), "qw");
        await remote.evaluate(() => { press(13); press(0); }); // Send Text on the narrow layout.
        await page.waitForFunction(() => first.value.endsWith("qw"));
        assert.strictEqual(await page.evaluate(() => edits.length), 5);
        await page.evaluate(() => {
            window.wheels = [];
            document.addEventListener("wheel", e => wheels.push([Math.sign(e.deltaX), Math.sign(e.deltaY)]));
        });
        robot.moveMouse(512, 360);
        for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const count = await page.evaluate(() => wheels.length);
            robot.scrollMouse(x, y);
            await page.waitForFunction(n => wheels.length > n, {}, count);
            assert.deepStrictEqual(await page.evaluate(() => wheels.pop()), [-x || 0, -y || 0]);
        }
        assert.throws(() => robot.scrollMouse(0, 9), RangeError);
        assert.deepStrictEqual(errors, []);
        console.log("Live Browser preview passed mouse, WebRTC typing, Tab, touch, ordered Send Text and Unicode checks");
    } finally {
        if( client ) await client.close();
        if( host ) await host.close();
        io.close();
        wm.kill();
    }
}

// Close the pointer helper's display on process exit, before xvfb-run tears it down.
if( process.argv[2] === "--private-display" ) {
    run().catch(error => { console.error(error); process.exitCode = 1; });
} else {
    const result = child.spawnSync("xvfb-run", ["-a", "-s", "-screen 0 1024x720x24 -nolisten tcp",
        process.execPath, __filename, "--private-display"], {stdio: "inherit"});
    if( result.error ) throw result.error;
    process.exitCode = result.status === 0 ? 0 : 1;
}
