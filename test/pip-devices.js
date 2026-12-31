"use strict";

const assert = require("assert");
const {execFileSync} = require("child_process");
const {EventEmitter} = require("events");
const fs = require("fs-extra");
const http = require("http");
const os = require("os");
const path = require("path");
const vm = require("vm");
const express = require("express");
const puppeteer = require("puppeteer");
const createSocketServer = require("../src/lib/socket-server");

// A tiny synthetic video replaces the offscreen Chrome tab. Its WebRTC offer,
// answer and ICE candidates still travel through GuyStation's real signaling.
function browserWorker(tab, commands, errors) {
    const worker = new EventEmitter();
    const signal = data => worker.emit("message", {type: "signal", data});
    let queue = tab.exposeFunction("sendToPlayer", signal);
    worker.send = ({type, data}) => {
        commands.push({type, data});
        queue = queue.then(async () => {
            if (type === "launch") worker.emit("message", {type: "ready"});
            if (type === "watch") await tab.evaluate(async () => {
                const peer = window.peer = new RTCPeerConnection();
                const canvas = document.createElement("canvas");
                canvas.width = 160;
                canvas.height = 90;
                const ctx = canvas.getContext("2d");
                setInterval(() => ctx.fillRect(0, 0, 160, 90), 60);
                const stream = canvas.captureStream(15);
                peer.addTrack(stream.getVideoTracks()[0], stream);
                peer.onicecandidate = ({candidate}) => {
                    if (candidate) sendToPlayer({candidate: candidate.toJSON()});
                };
                await peer.setLocalDescription(await peer.createOffer());
                await sendToPlayer({description: peer.localDescription.toJSON()});
            });
            if (type === "signal") await tab.evaluate(async ({description, candidate}) => {
                if (description) {
                    await peer.setRemoteDescription(description);
                    for (const ice of window.ice || []) await peer.addIceCandidate(ice);
                } else if (peer.remoteDescription) await peer.addIceCandidate(candidate);
                else (window.ice || (window.ice = [])).push(candidate);
            }, data);
            if (type === "quit") {
                await tab.evaluate(() => window.peer && peer.close());
                worker.emit("exit", 0);
            }
        }).catch(err => errors.push(err.message));
    };
    worker.kill = () => worker.send({type: "quit"});
    return worker;
}

async function run() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gs-pip-devices-"));
    const clip = path.join(dir, "film.webm");
    const assets = path.join(__dirname, "../assets");
    const film = {game: "Film & TV", rom: "clip 1.webm", currentSave: "default"};
    const channel = {game: "Sports", siteUrl: "https://site.invalid/watch", script: ["privateScript()"]};
    const systems = {
        media: {games: {Shows: {game: "Shows", isFolder: true, games: {[film.game]: film}}}},
        browser: {games: {[channel.game]: channel}}
    };
    const mediaUrl = "/systems/media/games/Shows/" + [film.game, film.rom].map(encodeURIComponent).join("/");
    const errors = [], tv = [], requests = [], sources = [], commands = [];
    // Exercise the station's real catalog lookup without starting the TV.
    const station = vm.createContext({BROWSER: "browser", MEDIA: "media", URL, systemsDict: systems,
        players: {current: {id: "default", blocked: []}}, playerView: async () => null});
    const code = fs.readFileSync(path.join(__dirname, "../src/index.js"), "utf8");
    for (const name of ["getGameDictEntry", "authorizeShadowPlayer", "resolveDevicePip"]) {
        vm.runInContext(code.match(new RegExp("^(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], station);
    }
    let browser, tab;
    const app = express();
    const server = http.createServer(app);
    const io = createSocketServer(server, {
        async resolvePip(source) {
            sources.push(source);
            return station.resolveDevicePip(source);
        },
        pipWorker: () => browserWorker(tab, commands, errors)
    });
    const data = url => url.startsWith("/data")
        ? {status: "success", systems, systemsDictHash: "abc", systemsDictHashNoPlaytimeInfo: "abc", ip: "127.0.0.1"}
        : {status: "success", messages: [], remotes: []};
    io.on("connection", socket => {
        socket.on("request", (req, reply) => reply(JSON.stringify(data(req.url))));
    });
    app.use((req, res, next) => {
        res.set("Access-Control-Allow-Origin", "*");
        res.set("Access-Control-Allow-Headers", "Content-Type");
        if (req.method === "OPTIONS") return res.sendStatus(204);
        next();
    });
    app.get("/", (req, res) => res.sendFile(path.join(assets, "index.html")));
    app.use("/assets", express.static(assets));
    app.get("/systems/:system/icon.png", (req, res) => res.sendFile(path.join(assets, "logo.png")));
    app.get("/systems/media/games/*", (req, res) => {
        requests.push(req.hostname + req.path);
        res.sendFile(clip);
    });
    app.post(["/pip/*", "/mute-mode"], (req, res) => {
        tv.push(req.path);
        res.json({status: "success"});
    });
    app.use((req, res) => res.json(data(req.url)));

    async function device(name, mobile, query = "") {
        const page = await (await browser.createIncognitoBrowserContext()).newPage();
        page.setDefaultTimeout(10000);
        page.on("pageerror", error => errors.push(error.message));
        await page.setViewport(mobile ? {width: 375, height: 812, isMobile: true, hasTouch: true}
            : {width: 1024, height: 640});
        await page.evaluateOnNewDocument(name => {
            localStorage.guystationCastName = name;
            Object.defineProperty(navigator, "getGamepads", {value: () => []});
            // Use loopback ICE candidates only.
            window.RTCPeerConnection = class extends RTCPeerConnection { constructor() { super(); } };
        }, name);
        await page.goto("http://" + name + ".invalid/" + query);
        await page.waitForFunction(() => socket && socket.connected && document.querySelector(".system.selected"));
        await page.evaluate(() => {
            window.events = [];
            socket.onAny((type, data) => { if (type.startsWith("pip-")) events.push({type, data}); });
        });
        return page;
    }
    async function open(page, system = "media") {
        await page.evaluate(({system, game}) => {
            const start = generateStartSystem();
            start.system = system;
            start.games[system] = {game, parents: parentsArrayToString(system === "media" ? ["Shows"] : [])};
            draw(start);
            document.querySelector("#picture-in-picture").click();
        }, {system, game: system === "media" ? film.game : channel.game});
        await page.waitForSelector(".modal-shown #pip-destination");
    }
    async function dismiss(page) {
        await page.evaluate(() => closeModal());
        await page.waitForSelector(".modal, .dying-modal", {hidden: true});
    }
    async function button(page, label) {
        const button = await page.waitForFunction(label => [...document.querySelectorAll(".modal button")]
            .find(b => b.textContent.trim() === label && !b.disabled && !b.classList.contains("inactive")), {}, label);
        await button.asElement().click();
        await button.dispose();
    }
    async function choose(page, name) {
        await page.waitForFunction(name => [...document.querySelector("#pip-destination").options]
            .some(o => o.textContent.includes(name) && !o.disabled), {}, name);
        const id = await page.$eval("#pip-destination", (el, name) =>
            [...el.options].find(o => o.textContent.includes(name)).value, name);
        await page.select("#pip-destination", id);
        return id;
    }
    const destination = page => page.$eval("#pip-destination", el => el.value);
    const playing = (page, width) => page.waitForFunction(width => {
        const video = document.querySelector("#device-pip video");
        return video && video.videoWidth === width && !video.paused && video.readyState >= 2;
    }, {}, width);
    const floating = page => page.$eval("#device-pip", el => {
        const bounds = el.getBoundingClientRect();
        return bounds.width > 0 && bounds.width < innerWidth && bounds.height > 0 &&
            bounds.left >= 0 && bounds.top >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight;
    });

    async function checkSharedLinks(receiver) {
        const link = "https://youtu.be/abc_123-XYZ?si=abc%2Bdef&t=12#clip";
        const query = new URLSearchParams({share_title: "Watch this", share_url: link,
            share_text: "Another link https://other.invalid/", keep: "yes"});
        const page = await device("Share", true, "?" + query + "#menu");
        const value = () => page.$eval(".modal #pip-url-input", field => field.value);
        await page.waitForSelector(".modal-shown #pip-url-input");
        assert.strictEqual(await value(), link);
        assert.strictEqual(await page.evaluate(() => location.search + location.hash), "?keep=yes#menu");
        assert.strictEqual(await destination(page), "tv");
        const den = await choose(page, "Den");
        // Android can deliver another share to this same window.
        await page.evaluate(url => sharePictureInPicture(url), channel.siteUrl);
        assert.strictEqual(await value(), channel.siteUrl);
        assert.strictEqual(await destination(page), den);
        assert.strictEqual(await page.$$eval(".modal #pip-form", forms => forms.length), 1);
        await page.reload();
        await page.waitForFunction(() => socket && socket.connected && systemsDict);
        assert(!await page.$(".modal #pip-form"), "Reload must not repeat a share");

        await page.goto("http://share.invalid/?share_text=" + encodeURIComponent("Watch this\n(" + link + ")."));
        await page.waitForSelector(".modal-shown #pip-url-input");
        assert.strictEqual(await value(), link);
        await dismiss(page);
        // A share arriving during another dialog must wait for it to close.
        await page.evaluate(link => {
            const draft = document.createElement("textarea");
            draft.value = "unsaved";
            launchModal(draft);
            sharePictureInPicture(link);
        }, link);
        assert.strictEqual(await page.$eval(".modal textarea", field => field.value), "unsaved");
        await page.evaluate(() => closeModal());
        await page.waitForSelector(".modal-shown #pip-url-input");
        assert.strictEqual(await value(), link);
        assert.deepStrictEqual(tv, [], "Share must never start TV playback automatically");
        assert.deepStrictEqual(sources, [], "Share must wait for Apply before contacting another device");
        await choose(page, "Den");
        await button(page, "Apply");
        await playing(receiver, 160);
        assert.strictEqual(sources[0].url, link);
        await page.click("#toggle-fs-pip");
        await receiver.waitForSelector("#device-pip.expanded");
        await button(page, "Stop");
        await receiver.waitForSelector("#device-pip", {hidden: true});
        await page.close();
    }

    try {
        for (const url of ["file:///etc/hosts", "javascript:alert(1)", "https://user:pass@site.invalid/",
            "https://site.invalid/stream.html"]) await assert.rejects(station.resolveDevicePip({url}));
        assert(!(await station.resolveDevicePip({url: channel.siteUrl})).script, "Pasted URLs have no bookmark script");
        await assert.rejects(station.resolveDevicePip({url: channel.siteUrl, playerId: "old"}), /player changed/);
        station.players.current.blocked = ["media"];
        await assert.rejects(station.resolveDevicePip({system: "media", game: film.game, parents: ["Shows"]}), /blocked/);
        station.players.current.blocked = [];
        execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-f", "lavfi", "-i", "color=s=96x54:r=5",
            "-t", "60", "-an", "-c:v", "libvpx", "-threads", "1", clip]);
        await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
        browser = await puppeteer.launch({executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
            args: ["--no-sandbox", "--no-proxy-server", "--disable-features=WebRtcHideLocalIpsWithMdns",
                "--host-resolver-rules=MAP *.invalid 127.0.0.1:" + server.address().port + ", MAP * ~NOTFOUND"]});
        const sender = await device("Phone", true);
        const receiver = await device("Den", false);
        tab = await browser.newPage();
        await checkSharedLinks(receiver);
        tab = await browser.newPage();
        sources.length = commands.length = 0;
        const startMediaPip = async () => {
            await open(sender);
            await choose(sender, "Den");
            await button(sender, "Use Media");
            await button(sender, "Apply");
            await playing(receiver, 96);
        };
        await open(sender);
        assert.strictEqual(await destination(sender), "tv");
        assert.strictEqual(await sender.$eval("#pip-destination", el => el.selectedOptions[0].text), "GuyStation");
        const id = await choose(sender, "Den");
        assert(await sender.$eval("#pip-destination", el => [...el.options].some(o => o.textContent.includes("This Device"))));
        assert(await sender.$eval("#pip-form", el => el.scrollWidth <= el.clientWidth), "Mobile picker overflows");
        await button(sender, "Use Media");
        await button(sender, "Apply");
        await playing(receiver, 96);
        assert(!await receiver.$("#pip-invite"));
        assert.deepStrictEqual(sources[0].parents, ["Shows"]);
        assert.strictEqual(sources[0].game, film.game);
        assert(await floating(receiver));
        assert(requests.length && requests.every(url => url === "den.invalid" + mediaUrl),
            "Only the receiver should retrieve the clip using its own station URL");
        // A game that starts after the invitation should honor the selected
        // mute mode. Changing it must not restart the video or create a call.
        await receiver.evaluate(() => {
            const wrapper = document.createElement("div");
            wrapper.className = "screencast-wrapper";
            wrapper.id = "test-game";
            document.body.appendChild(wrapper);
            const sound = wrapper.appendChild(document.createElement("audio"));
            sound.dispatchEvent(new Event("play"));
        });
        assert(await receiver.$eval("#test-game audio", el => el.muted));
        await sender.click("#pip-mute-video-input");
        await button(sender, "Apply");
        await receiver.waitForFunction(() => document.querySelector("#device-pip video").muted &&
            !document.querySelector("#test-game audio").muted);
        await sender.click("#pip-mute-game-input");
        await button(sender, "Apply");
        await receiver.waitForFunction(() => !document.querySelector("#device-pip video").muted &&
            document.querySelector("#test-game audio").muted);
        assert.strictEqual(sources.length, 1);
        await dismiss(sender);
        await open(sender);
        assert.strictEqual(await destination(sender), id, "Closing the controls should keep the target");
        await sender.click("#pause-pip");
        await receiver.waitForFunction(() => document.querySelector("#device-pip video").paused);
        await sender.click("#play-pip");
        await playing(receiver, 96);
        const box = await (await receiver.$("#device-pip video")).boundingBox();
        await receiver.mouse.move(box.x + 20, box.y + 20);
        await receiver.mouse.down();
        await receiver.mouse.move(580, 350);
        await receiver.mouse.up();
        const moved = await (await receiver.$("#device-pip.moved")).boundingBox();
        assert(Math.abs(moved.x - 560) < 2 && Math.abs(moved.height - box.height) < 2);
        await receiver.setViewport({width: 375, height: 280});
        assert(await floating(receiver), "Dragged PiP should remain visible after resizing");
        await receiver.setViewport({width: 1024, height: 640});
        await sender.click("#toggle-fs-pip");
        await receiver.waitForSelector("#device-pip.expanded");
        await sender.click("#toggle-fs-pip");
        await receiver.waitForSelector("#device-pip.expanded", {hidden: true});
        await button(sender, "Stop");
        await receiver.waitForSelector("#device-pip", {hidden: true});
        assert(!await receiver.$eval("#test-game audio", el => el.muted));
        await receiver.$eval("#test-game", el => el.remove());
        await dismiss(sender);

        // PiP can arrive during another operation. It must leave the current
        // form and its unsubmitted values intact.
        await receiver.evaluate(() => {
            const panel = document.createElement("div");
            panel.id = "unrelated-form";
            panel.appendChild(document.createElement("textarea")).value = "keep this draft";
            launchModal(panel);
            makingRequest = true;
        });
        await startMediaPip();
        assert.strictEqual(await receiver.$eval(".modal #unrelated-form textarea", field => field.value), "keep this draft");
        await button(sender, "Stop");
        await receiver.waitForSelector("#device-pip", {hidden: true});
        assert(await receiver.evaluate(() => makingRequest && document.querySelector(".modal textarea").value === "keep this draft"));
        await receiver.evaluate(() => { makingRequest = false; });
        await dismiss(receiver);
        await dismiss(sender);

        // Opening a Browser picture over a game must not leave the game,
        // replace its stream or change its saved audio preference.
        await receiver.evaluate(() => {
            const form = document.createElement("div");
            form.id = "remote-screencast-form";
            const wrapper = form.appendChild(document.createElement("div"));
            wrapper.className = "screencast-wrapper";
            wrapper.appendChild(document.createElement("video"));
            window.gameAudio = wrapper.appendChild(document.createElement("audio"));
            screencastViewerId = socket.id;
            launchModal(form, () => { screencastViewerId = null; });
        });
        await open(sender, "browser");
        await choose(sender, "Den");
        await button(sender, "Use Browser");
        await playing(receiver, 160);
        assert(await receiver.evaluate(() => gameAudio.isConnected && gameAudio.muted && screencastViewerId === socket.id));
        assert(await floating(receiver));
        const launch = commands.find(command => command.type === "launch").data;
        assert.deepStrictEqual(launch.script, channel.script);
        assert.strictEqual(launch.siteUrl, channel.siteUrl);
        assert.strictEqual(launch.pip, true);
        const payload = await receiver.evaluate(() => JSON.stringify(events));
        assert(!payload.includes(channel.siteUrl) && !payload.includes(channel.script[0]));
        await sender.click("#pause-pip");
        await sender.click("#play-pip");
        await button(sender, "Stop");
        await receiver.waitForSelector("#device-pip", {hidden: true});
        assert(await receiver.evaluate(() => gameAudio.isConnected && !gameAudio.muted && screencastViewerId === socket.id));
        await dismiss(receiver);
        assert.deepStrictEqual(commands.filter(c => c.type === "pip-control").map(c => c.data), ["pause", "play"]);
        assert(commands.some(c => c.type === "quit"));

        // PiP and live Cast have separate owners and independent lifetimes.
        // Stand in for the Cast video, leaving the real directory and signaling in place.
        await receiver.evaluate(() => {
            socket.off("mirror-invite");
            socket.on("mirror-invite", ({session}) => socket.emit("mirror-accept", {session}));
        });
        const mirror = await sender.evaluate(id => new Promise(resolve => {
            socket.emit("mirror-invite", {id}, resolve);
        }), id);
        assert(mirror.session);
        await dismiss(sender);
        await startMediaPip();
        const casting = () => sender.evaluate(id => new Promise(resolve => socket.emit("mirror-list",
            peers => resolve(peers.find(peer => peer.id === id).busy))), id);
        assert(await casting());
        await button(sender, "Stop");
        await receiver.waitForSelector("#device-pip", {hidden: true});
        assert(await casting(), "Stopping the picture must not stop Cast");
        await button(sender, "Apply");
        await playing(receiver, 96);
        await sender.evaluate(session => socket.emit("mirror-stop", {session}), mirror.session);
        assert(!await casting());
        await playing(receiver, 96);
        await button(sender, "Stop");
        await receiver.waitForSelector("#device-pip", {hidden: true});

        await choose(sender, "Den");
        await receiver.close();
        await sender.waitForFunction(() => {
            const picker = document.querySelector("#pip-destination");
            return !picker.value || picker.selectedOptions[0].disabled;
        });
        await sender.$eval("#pause-pip", b => b.click());
        await choose(sender, "This Device");
        await dismiss(sender);
        await open(sender);
        await choose(sender, "This Device");
        await button(sender, "Use Media");
        await button(sender, "Apply");
        await playing(sender, 96);
        assert(await floating(sender));
        await sender.evaluate(() => socket.disconnect());
        await sender.waitForSelector("#device-pip", {hidden: true});
        assert.deepStrictEqual(tv, [], "Sending PiP to a browser should never change the TV");
        assert.deepStrictEqual(errors, []);
        console.log("Device PiP passed auto-play, playback, controls, reconnect safety and destination isolation.");
    } finally {
        if (browser) await browser.close();
        io.close();
        server.close();
        fs.removeSync(dir);
    }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
