"use strict";

const assert = require("assert");
const express = require("express");
const fs = require("fs-extra");
const http = require("http");
const os = require("os");
const path = require("path");
const puppeteer = require("puppeteer");
const {execFileSync} = require("child_process");
const createSocketServer = require("../src/lib/socket-server");
const {createTvRemoteRouter} = require("../src/lib/tv-remotes");
const {deviceAddress} = require("../src/lib/device-remote");

async function run() {
    assert.strictEqual(deviceAddress("::ffff:10.0.5.20"), "10.0.5.20");
    assert.strictEqual(deviceAddress("2001:db8:0:0:0:0:0:42"), "2001:db8::42");
    for (const bad of ["localhost", "http://192.168.1.7", "", "127.0.0.1:80", "::1%eth0"]) assert(!deviceAddress(bad));
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "gs-device-remote-"));
    const assets = path.join(__dirname, "../assets");
    const file = path.join(temp, "remotes.json"), clip = path.join(temp, "clip.webm");
    const app = express(), server = http.createServer(app), io = createSocketServer(server);
    const ips = {den: "10.0.5.20", second: "::ffff:10.0.5.20", office: "10.0.5.21", phone: "10.0.5.22"};
    const errors = [], station = [], tv = [];
    const systems = {media: {games: {Film: {game: "Film", rom: "clip.webm"}}},
        nes: {games: {One: {game: "One", rom: "one.nes"}, Two: {game: "Two", rom: "two.nes"}}}};
    const data = url => url.startsWith("/data")
        ? {status: "success", systems, systemsDictHash: "abcdef", systemsDictHashNoPlaytimeInfo: "abcdef", ip: "10.0.5.2"}
        : {status: "success", messages: []};
    io.use((socket, next) => {
        // Stand in for LAN interfaces. A forwarded header on a direct client
        // must not change the address or let the unrelated client receive keys.
        socket.handshake.address = ips[socket.handshake.headers.host.split(".")[0]];
        socket.handshake.headers["x-forwarded-for"] = "10.0.5.20";
        next();
    });
    io.on("connection", socket => socket.on("request", (req, reply) => reply(JSON.stringify(data(req.url)))));
    app.use("/tv-remote", createTvRemoteRouter(file, () => io.emit("tv-remotes-changed"),
        async (remote, action) => { tv.push(action); return {}; },
        async action => { station.push(action); return {target: "menu"}; }, io));
    app.use((req, res, next) => {
        res.set("Access-Control-Allow-Origin", "*");
        res.set("Access-Control-Allow-Headers", "Content-Type");
        if (req.method === "OPTIONS") return res.sendStatus(204);
        next();
    });
    app.get("/", (req, res) => res.sendFile(path.join(assets, "index.html")));
    app.use("/assets", express.static(assets));
    app.get("/systems/media/games/*", (req, res) => res.sendFile(clip));
    app.use((req, res) => res.json(data(req.url)));
    let browser;
    const launch = policy => puppeteer.launch({executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
        args: ["--no-sandbox", "--no-proxy-server", "--autoplay-policy=" + policy,
            "--host-resolver-rules=MAP *.invalid 127.0.0.1:" + server.address().port + ", MAP * ~NOTFOUND"]});
    async function device(name) {
        const page = await (await browser.createIncognitoBrowserContext()).newPage();
        page.setDefaultTimeout(7000);
        if (name === "phone") await page.setViewport({width:375, height:812, isMobile:true, hasTouch:true});
        page.on("pageerror", err => errors.push(err.message));
        await page.goto("http://" + name + ".invalid/");
        await page.waitForFunction(() => window.deviceRemote && deviceRemote.ip && document.querySelector(".system.selected"));
        assert.strictEqual(await page.evaluate(() => deviceRemote.ip), deviceAddress(ips[name]));
        await page.evaluate(() => {
            window.arrows = 0;
            document.addEventListener("keydown", event => {
                if (event.key === "ArrowDown") ++window.arrows;
            });
        });
        return page;
    }

    async function checkAutoplay(client, post, id, blocked) {
        const page = await (await client.createIncognitoBrowserContext()).newPage();
        page.on("pageerror", err => errors.push(err.message));
        await page.evaluateOnNewDocument(() => {
            localStorage.guystationRemoteMode = "true";
            localStorage.guystationStartSystem = JSON.stringify({system: "media"});
        });
        await page.goto("http://den.invalid/");
        // Puppeteer evaluate/waitForFunction can grant activation on the receiving page.
        const cdp = await page.target().createCDPSession();
        const read = async expression => (await cdp.send("Runtime.evaluate", {expression, userGesture: false})).result.value;
        async function waitFor(expression) {
            const deadline = Date.now() + 7000;
            while (!await read(expression)) {
                assert(Date.now() < deadline, "Timed out waiting for " + expression);
                await new Promise(resolve => setTimeout(resolve, 50));
            }
        }
        await waitFor(`window.deviceRemote?.ip && !makingRequest && !!document.querySelector('.system.selected[data-system="media"]')`);
        assert.strictEqual((await post({id, action: "select"})).target, "media");
        const video = "document.querySelector('#remote-media-form video')";
        await waitFor(video + "?.readyState >= 2");
        assert.strictEqual(await read("navigator.userActivation.hasBeenActive"), false);
        assert.strictEqual(await read(video + ".muted"), false);
        if (blocked) {
            const result = await post({id, action: "playPause"});
            assert.strictEqual(result.code, 502);
            assert.strictEqual(result.error, "Playback was blocked. Click or tap Play once on the receiving screen, then try the remote again.");
            await page.keyboard.press("Space");
        }
        await waitFor(video + ".currentTime > 0");
        assert.strictEqual((await post({id, action: "playPause"})).paused, true);
        assert.strictEqual((await post({id, action: "playPause"})).paused, false);
        await page.close();
    }

    try {
        // Even a silent audio track puts unmuted videos under Chromium's autoplay policy.
        execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-f", "lavfi", "-i", "color=s=64x36:r=5",
            "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono", "-t", "60", "-c:a", "libopus", "-c:v", "libvpx", "-threads", "1", clip]);
        await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
        browser = await launch("no-user-gesture-required");
        const phone = await device("phone"), den = await device("den"), second = await device("second"), office = await device("office");
        const post = body => phone.evaluate(async body => {
            const response = await fetch("/tv-remote", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)});
            return {code: response.status, ...await response.json()};
        }, body);
        await phone.evaluate(() => tvRemotes.open());
        await phone.waitForSelector(".modal-shown [aria-label='Add Remote']");
        await phone.click("[aria-label='Add Remote']");
        await phone.select("#tv-type", "media");
        assert(await phone.$eval("#tv-mac", field => field.parentElement.hidden));
        assert(await phone.$eval(".tv-editor p", hint => hint.textContent.includes("10.0.5.22")));
        await phone.type("#tv-name", "Den");
        await phone.type("#tv-ip", ips.den);
        await phone.click(".tv-editor button[type=submit]");
        await phone.waitForSelector("#air-mouse:enabled");
        const id = await phone.$eval(".tv-toolbar select", el => el.value);
        assert.strictEqual(id, fs.readJsonSync(file)[0].id);
        assert.deepStrictEqual(fs.readJsonSync(file), [{id, type: "media", name: "Den", ip: ips.den}]);
        await phone.waitForFunction(() => document.querySelector("#air-mouse:enabled") &&
            document.querySelector(".tv-media-info strong").textContent === "GuyStation Menu");
        assert(await phone.$eval(".modal", el => el.scrollWidth <= el.clientWidth));
        assert.strictEqual((await post({action: "save", type: "media", name: "Duplicate", ip: ips.second})).code, 409);
        assert.strictEqual((await post({action: "save", type: "media", name: "Invalid", ip: "not-a-device"})).code, 400);
        for (const cmd of [{action: "powerOff"}, {action: "wake"}, {action: "key", key: "Escape"},
            {action: "text", text: "bad\ntext"}, {action: "pointer", target: "pip", dx: 1, dy: 1}]) {
            assert.strictEqual((await post({id, ...cmd})).code, 400);
        }
        const selected = await den.$eval(".system.selected", el => el.dataset.system);
        await phone.click('[data-command="down"]');
        for (const page of [den, second]) await page.waitForFunction(() => arrows === 1);
        assert.notStrictEqual(await den.$eval(".system.selected", el => el.dataset.system), selected);
        assert.strictEqual(await office.evaluate(() => arrows), 0);
        for (const page of [den, second]) await page.focus("#search");
        assert((await post({id, action: "text", target: "menu", text: "abc"})).sent);
        await post({id, action: "key", target: "menu", key: "Backspace"});
        for (const page of [den, second]) assert.strictEqual(await page.$eval("#search", el => el.value), "ab");
        assert.strictEqual(await office.$eval("#search", el => el.value), "");
        for (const page of [den, second]) await page.evaluate(() => {
            const hit = document.body.appendChild(document.createElement("button"));
            hit.style.cssText = "position:fixed;left:49%;top:49%;width:2%;height:2%;z-index:100000";
            hit.onclick = () => { window.remoteClicked = true; hit.remove(); };
        });
        await phone.click("#air-mouse");
        await phone.click(".tv-touchpad");
        for (const page of [den, second]) await page.waitForFunction(() => window.remoteClicked && document.querySelector("#device-remote-pointer"));
        assert(!await office.$("#device-remote-pointer"));
        await phone.click("#air-mouse");
        await second.close();
        await den.evaluate(() => {
            clearSearch();
            displayRemoteMedia("media", "Film", [], false);
        });
        await den.waitForFunction(() => document.querySelector("#remote-media-form video").readyState >= 2);
        await den.evaluate(() => document.querySelector("#remote-media-form video").pause());
        await phone.waitForSelector('[data-command="playPause"]:enabled');
        await phone.click('[data-command="playPause"]');
        await den.waitForFunction(() => !document.querySelector("#remote-media-form video").paused);
        assert((await post({id, action: "playPause"})).paused);
        assert((await post({id, action: "forward"})).currentTime >= 10);
        assert.strictEqual((await post({id, action: "down"})).volume, .95);
        assert.strictEqual((await post({id, action: "key", key: "m", target: "media"})).volume, 0);
        assert.strictEqual((await post({id, action: "text", text: "changed", target: "menu"})).code, 502);
        await den.evaluate(() => socket.disconnect());
        const offline = await post({id, action: "status"});
        assert(!offline.target && offline.title.includes(ips.den));
        await den.evaluate(() => socket.connect());
        await den.waitForFunction(() => deviceRemote.ip);
        assert.strictEqual((await post({id, action: "status"})).title, "Film");
        await den.close();
        const restricted = await launch("document-user-activation-required");
        try {
            await checkAutoplay(restricted, post, id, true);
        } finally {
            await restricted.close();
        }
        await checkAutoplay(browser, post, id, false);
        assert.deepStrictEqual(tv, []);
        assert(station.every(action => action === "status"));
        assert.strictEqual((await post({id, type: "media", action: "save", name: "Office", ip: ips.office})).id, id);
        await post({id, action: "down"});
        assert.strictEqual(await office.evaluate(() => arrows), 1);
        await office.evaluate(() => displaySettings());
        await office.waitForSelector("#power-off-tv-remote");
        assert(await office.$eval("#power-off-tv-remote", el => el.disabled));
        assert(await office.$eval("#wake-tv-remote", el => el.disabled));
        assert.deepStrictEqual((await post({id, action: "remove"})).remotes, []);
        assert.strictEqual((await post({id, action: "down"})).code, 404);
        assert.deepStrictEqual(errors, []);
        console.log("IP-based remote passed four-page routing, navigation, text, pointer, media, reconnect, editing and power exclusions.");
    } finally {
        if (browser) await browser.close();
        io.close();
        server.close();
        fs.removeSync(temp);
    }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
