"use strict";

const assert = require("assert");
const http = require("http");
const os = require("os");
const path = require("path");
const fs = require("fs-extra");
const puppeteer = require("puppeteer");
const createSocketServer = require("../src/lib/socket-server");

async function run() {
    const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), "gs-code-profile-"));
    const server = http.createServer((req, res) => {
        res.setHeader("Content-Type", "text/html");
        res.end("<!doctype html><body></body>");
    });
    const io = createSocketServer(server);
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const origin = "http://127.0.0.1:" + server.address().port;
    const errors = [];
    let browser;
    const start = () => puppeteer.launch({userDataDir, executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
        args: ["--no-sandbox", "--disable-background-networking", "--no-proxy-server"]});
    async function page() {
        const tab = await browser.newPage();
        tab.on("pageerror", err => errors.push(err.message));
        tab.setDefaultTimeout(5000);
        await tab.goto(origin);
        return tab;
    }
    async function connect(tab, tv = false) {
        for (const name of ["socket.io", "index", "screen-mirror", "device-pip", "device-launch"]) {
            await tab.addScriptTag({path: require.resolve("../assets/" + name + ".js")});
        }
        await tab.evaluate(tv => {
            isServer = tv;
            socket = io.connect();
            screenMirror.attach(socket);
            devicePip.attach(socket);
            deviceLaunch.attach(socket);
            document.body.append(screenMirror.identify(document.createElement("small")));
        }, tv);
        // Chrome can suspend animation frames on a background tab.
        await tab.waitForFunction(() => socket.connected, {polling: 50});
        await tab.evaluate(() => new Promise(resolve => socket.emit("pip-list", resolve)));
    }
    const code = tab => tab.$eval(".device-identity", el => el.textContent.slice(-4));
    try {
        browser = await start();
        const first = await page();
        await first.evaluate(() => {
            localStorage.guystationCastCode = "bad code";
            sessionStorage.guystationCastCode = "??";
        });
        await connect(first);
        const main = await code(first);
        assert.match(main, /^[0-9A-F]{4}$/);
        assert.strictEqual(await first.evaluate(() => localStorage.guystationCastCode), main);
        const other = await page();
        await connect(other);
        await other.waitForFunction(main => !document.querySelector(".device-identity").textContent.endsWith(main), {}, main);
        const secondary = await code(other);
        assert.strictEqual(await other.evaluate(() => sessionStorage.guystationCastCode), secondary);
        assert.strictEqual(await other.evaluate(() => localStorage.guystationCastCode), main);
        await other.reload();
        await connect(other);
        assert.strictEqual(await code(other), secondary);
        await first.reload();
        await connect(first);
        assert.strictEqual(await code(first), main);
        const copy = await page();
        await copy.evaluate(value => { sessionStorage.guystationCastCode = value; }, secondary);
        await connect(copy);
        await copy.waitForFunction(value => !document.querySelector(".device-identity").textContent.endsWith(value), {}, secondary);
        assert.strictEqual(new Set([main, secondary, await code(copy)]).size, 3);
        const offered = await first.evaluate(async () => {
            const names = [];
            for (const route of ["mirror-list", "pip-list", "launch-list"]) {
                const devices = await new Promise(resolve => socket.emit(route, resolve));
                names.push(devices.filter(d => !d.self).map(d => d.name.slice(-4)).sort());
            }
            return names;
        });
        for (const choices of offered) assert.deepStrictEqual(choices, [secondary, await code(copy)].sort());
        await browser.close();
        browser = await start();
        const reopened = await page();
        await connect(reopened);
        assert.strictEqual(await code(reopened), main, "The main code should survive a browser restart");
        const tv = await page();
        await connect(tv, true);
        assert.strictEqual(await tv.evaluate(() => localStorage.guystationCastTVCode), await code(tv));
        assert.strictEqual(await tv.evaluate(() => localStorage.guystationCastCode), main);
        assert.deepStrictEqual(errors, []);
        console.log("Device codes survived reloads and a full browser restart, with separate codes for simultaneous tabs.");
    } finally {
        if (browser) await browser.close();
        io.close();
        await fs.remove(userDataDir);
    }
}
run().catch(err => { console.error(err); process.exitCode = 1; });
