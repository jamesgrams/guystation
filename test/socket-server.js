"use strict";

const assert = require("assert");
const fs = require("fs");
const http = require("http");
const path = require("path");
const vm = require("vm");
const puppeteer = require("puppeteer");
const createSocketServer = require("../src/lib/socket-server");

// Keep WebRTC and a second viewer in place while only the first viewer's signaling socket drops.
async function checkViewerRecovery(page, io, endpoint) {
    const source = fs.readFileSync(require.resolve("../src/index.js"), "utf8");
    const events = [];
    const speed = {
        state: () => ({shadow: false, available: true, generation: "run"}),
        tap: (generation, id) => events.push(["speed", generation, id]),
        disconnect: id => events.push(["disconnect", id])
    };
    const host = vm.createContext({
        io, randomBytes: require("crypto").randomBytes, currentEmulator: {speed}, gameHasInput: () => true,
        stoppingGuystation: false, pendingGameLaunches: 0, clientSocketIds: [], startedClientIds: [],
        screencastViewers: new Map(), screencastPointers: new Map(), cancelStreamingTimeouts: new Map(),
        screencastInputQueues: new Map(), screencastMenuEscapes: new Map(), screencastGameEscapes: new Map(),
        streamerMediaReady: false, stopScreencastPointer: id => host.screencastPointers.delete(id),
        performScreencastGamepad: (event, id, pad, counter, time, owner) => events.push(["pad", id, owner])
    });
    const bind = vm.runInContext("(socket => {" + source.slice(source.indexOf("    function attachViewer("),
        source.indexOf("    // generalized request handler through socket.io")) + "})", host);
    io.on("connection", bind);
    await page.reload();
    await page.addScriptTag({path: require.resolve("../assets/index.js")});
    const ids = await page.evaluate(async endpoint => {
        socket = io.connect(endpoint, {reconnectionDelay: 50});
        watchScreencastSpeed();
        window.other = io.connect(endpoint, {forceNew: true});
        await Promise.all([socket, other].map(s => new Promise(resolve => s.once("connect", resolve))));
        return [socket.id, other.id];
    }, endpoint);
    for (const id of ids) {
        host.cancelStreamingTimeouts.set(id, true);
        host.startedClientIds.push(id);
        host.screencastPointers.set(id, {});
    }
    const otherPointer = host.screencastPointers.get(ids[1]);
    await page.evaluate(async () => {
        window.rtc = new RTCPeerConnection();
        window.sender = new RTCPeerConnection();
        window.channel = rtc.createDataChannel("game");
        async function exchange(from, to) {
            const gathered = new Promise(resolve => {
                from.onicecandidate = event => { if (!event.candidate) resolve(); };
            });
            await from.setLocalDescription();
            await gathered;
            await to.setRemoteDescription(from.localDescription);
        }
        await exchange(rtc, sender);
        await exchange(sender, rtc);
        peerConnections.push({id: "server", peerConnection: rtc});
        connectToSignalServer(false, document.createElement("video"));
        other.once("screencast-viewer", () => { window.otherReady = true; });
        other.emit("connect-screencast-client", {});
    });
    await page.waitForFunction(() => window.otherReady && viewerSpeedState(false) && channel.readyState === "open");
    io.sockets.sockets.get(ids[0]).conn.close();
    await page.waitForFunction(() => socket.id !== screencastViewerId && viewerSpeedState(false));
    assert.deepStrictEqual(await page.evaluate(async () => {
        requestScreencastSpeed(false);
        await new Promise(done => emitScreencastInput("/screencast/gamepad", {id: socket.id, event: {}}, done));
        return [screencastViewerId, other.id, peerConnections[0].peerConnection === rtc, channel.readyState];
    }), [...ids, true, "open"]);
    assert.deepStrictEqual(events, [["disconnect", ids[0]], ["speed", "run", ids[0]], ["pad", ids[0], ids[0]]]);
    assert(host.screencastPointers.has(ids[0]));
    assert.strictEqual(host.screencastPointers.get(ids[1]), otherPointer);
    assert.strictEqual(host.clientSocketIds.length, 2);
    assert.strictEqual(io.sockets.adapter.rooms.get(ids[0]).size, 1);
    const wrong = await page.evaluate(async endpoint => {
        const copy = io.connect(endpoint, {forceNew: true, auth: {screencast: {id: screencastViewerId, token: "wrong"}}});
        await new Promise(resolve => copy.once("connect", resolve));
        return copy.id;
    }, endpoint);
    assert.strictEqual(io.sockets.sockets.get(wrong).screencastViewerId, undefined);
    assert.strictEqual(await page.evaluate(() => {
        makeRequest = () => {};
        stopConnectionToPeer(false, "server");
        return socket.auth.screencast;
    }), undefined, "Closing the viewer should discard its rejoin credential");
    Object.assign(host, {
        clientNoDataChannels: {}, disconnectControllerTimeouts: {}, DISCONNECT_CONTROLLER_TIMEOUT: 0,
        clearTimeout() {}, setTimeout() {}, endScreencastInput() {}, menuPage: null, ERROR_MESSAGES: {}
    });
    vm.runInContext(source.match(/^async function stopScreencast\([^]*?^\}/m)[0], host);
    await host.stopScreencast(ids[0]);
    assert(!host.screencastViewers.has(ids[0]) && !io.sockets.adapter.rooms.has(ids[0]));
    assert(host.screencastViewers.has(ids[1]) && host.cancelStreamingTimeouts.has(ids[1]));
}

// Test the actual checked-in browser client against the installed server.
// The page and signaling endpoints deliberately run on different ports.
async function run() {
    const client = fs.readFileSync(path.join(__dirname, "../assets/socket.io.js"));
    const dist = path.join(path.dirname(require.resolve("socket.io")), "../client-dist/socket.io.min.js");
    assert(client.equals(fs.readFileSync(dist)), "Refresh assets/socket.io.js from socket.io/client-dist/socket.io.min.js");
    const menu = http.createServer((req, res) => {
        if (req.url === "/assets/socket.io.js") {
            res.setHeader("Content-Type", "text/javascript");
            return res.end(client);
        }
        res.setHeader("Set-Cookie", "station=fixture; HttpOnly");
        res.end('<script src="/assets/socket.io.js"></script>');
    });
    const signal = http.createServer();
    const io = createSocketServer(signal);
    const listen = server => new Promise(resolve => server.listen(0, "127.0.0.1",
        () => resolve("http://127.0.0.1:" + server.address().port)));
    let browser;
    try {
        const [origin, endpoint] = await Promise.all([listen(menu), listen(signal)]);
        let current;
        io.on("connection", socket => {
            current = socket;
            socket.on("chunk", (data, reply) => reply(data.length));
            io.to(socket.id).emit("welcome", socket.handshake.headers.cookie);
        });
        browser = await puppeteer.launch({executablePath: process.env.CHROME_BIN ||
            (fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : puppeteer.executablePath()),
            args: ["--no-sandbox", "--no-proxy-server"]});
        const page = await browser.newPage();
        page.setDefaultTimeout(7000);
        await page.goto(origin);
        await page.evaluate(endpoint => {
            window.welcomes = [];
            window.reconnected = false;
            const socket = window.client = io.connect(endpoint, {withCredentials: true, reconnectionDelay: 50});
            socket.io.on("reconnect", () => { reconnected = true; });
            socket.on("welcome", cookie => welcomes.push(cookie));
        }, endpoint);
        await page.waitForFunction(() => welcomes.length === 1 && client.io.engine.transport.name === "websocket");
        assert.strictEqual(current.handshake.headers.origin, origin);
        assert.strictEqual(current.handshake.query.transport, "polling");
        // A delayed MediaRecorder dataavailable event can exceed the v4 default.
        await page.evaluate(() => {
            client.emit("chunk", new Blob([new Uint8Array(1500000)]), size => { window.received = size; });
        });
        await page.waitForFunction(() => window.received === 1500000);
        const first = current.id;
        current.conn.close();
        await page.waitForFunction(() => reconnected && welcomes.length === 2);
        assert.notStrictEqual(current.id, first);
        assert.deepStrictEqual(await page.evaluate(() => welcomes), ["station=fixture", "station=fixture"]);
        await checkViewerRecovery(page, io, endpoint);
        console.log("Socket.IO browser bundle, credentialed polling, WebSocket, RTMP-sized data and viewer recovery passed");
    } finally {
        if (browser) await browser.close();
        io.close();
        menu.close();
    }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
