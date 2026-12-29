"use strict";

const assert = require("assert");
const fs = require("fs");
const http = require("http");
const path = require("path");
const puppeteer = require("puppeteer");
const createSocketServer = require("../src/lib/socket-server");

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
        console.log("Socket.IO browser bundle, credentialed polling, WebSocket, RTMP-sized data and reconnect passed");
    } finally {
        if (browser) await browser.close();
        io.close();
        menu.close();
    }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
