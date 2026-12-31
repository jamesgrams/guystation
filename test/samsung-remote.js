"use strict";

const assert = require("assert");
const express = require("express");
const fs = require("fs-extra");
const http = require("http");
const https = require("https");
const {once} = require("events");
const os = require("os");
const path = require("path");
const puppeteer = require("puppeteer");
const WebSocket = require("ws");

async function run() {
    const ip = "192.168.8.25", frameIP = "192.168.8.27", mac = "02:11:22:33:44:55";
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), "gs-samsung-"));
    const file = path.join(folder, "tv-remotes.json");
    const requests = [], presses = [], errors = [];
    const artRequests = [], held = [], powerCalls = [], pairedArt = [];
    let art = "off", panel = "powerOn", rejectArt = false, artReady = true, artResponds = true, powerOffline = false;
    let browser, denied = false, legacy = false, token = "test-pairing", state = "on", wired = false;
    const info = http.createServer((req, res) => {
        const frame = req.headers["x-tv"] === frameIP;
        if( req.method === "POST" ) {
            assert(frame && req.url === "/");
            if( powerOffline ) return req.socket.destroy();
            let raw = "";
            req.on("data", chunk => { raw += chunk; });
            req.on("end", () => {
                const {method, params} = JSON.parse(raw);
                if( method === "createAccessToken" ) return res.end(JSON.stringify({result: {AccessToken: "private-power-token"}}));
                if( method === "artModeControl" ) {
                    assert.strictEqual(params.AccessToken, "private-power-token");
                    pairedArt.push(params.artMode || "read");
                    if( params.artMode === "artModeOff" ) art = "off";
                    return res.end(JSON.stringify({result: {artMode: art === "off" ? "artModeOff" : "artModeOn"}}));
                }
                assert.strictEqual(method, "powerControl");
                assert.strictEqual(params.AccessToken, "private-power-token");
                powerCalls.push(params.power || "read");
                if( params.power ) panel = params.power;
                res.end(JSON.stringify({result: {power: panel}}));
            });
            return;
        }
        assert.strictEqual(req.url, "/api/v2/");
        res.end(JSON.stringify({device: {PowerState: state, FrameTVSupport: String(frame),
            networkType: wired ? "wired" : "wireless", wifiMac: mac}}));
    });
    info.listen(0, "127.0.0.1");
    await once(info, "listening");
    const tv = new WebSocket.Server({host: "127.0.0.1", port: 0,
        verifyClient: ({req}, accept) => {
            if( legacy && req.headers["x-endpoint"] === "wss:" ) return accept(false, 404);
            accept(true);
        }});
    await once(tv, "listening");
    tv.on("connection", (ws, req) => {
        const artChannel = req.url === "/api/v2/channels/com.samsung.art-app";
        ws.on("message", raw => {
            const {method, params} = JSON.parse(raw);
            if( artChannel ) {
                assert.strictEqual(method, "ms.channel.emit");
                assert.strictEqual(params.to, "host");
                assert.strictEqual(params.event, "art_app_request");
                const {id, request_id, request, value} = JSON.parse(params.data);
                assert(id && request_id === id);
                if( !artResponds ) return;
                const reply = data => ws.send(JSON.stringify({event: "d2d_service_message", data: JSON.stringify(data)}));
                reply({id: "unrelated", event: "artmode_status", value: "off"});
                artRequests.push(value || "read");
                if( rejectArt ) return reply({request_id, event: "error"});
                if( request === "get_artmode_status" ) return reply({id, event: "get_artmode_status", value: art});
                assert.strictEqual(request, "set_artmode_status");
                assert(["on", "off"].includes(value));
                art = value;
                return reply({request_id, event: "artmode_status", value});
            }
            assert.strictEqual(method, "ms.remote.control");
            if( params.Cmd !== "Click" ) {
                assert.strictEqual(params.DataOfCmd, "KEY_POWER");
                return held.push(params.Cmd);
            }
            assert.deepStrictEqual(params, {Cmd: "Click", TypeOfRemote: "SendRemoteKey", Option: "false", DataOfCmd: params.DataOfCmd});
            presses.push(params.DataOfCmd);
            if( req.headers["x-frame"] === "true" && params.DataOfCmd === "KEY_POWER" ) art = art === "on" ? "off" : "on";
        });
        if( denied ) return ws.send(JSON.stringify({event: "ms.channel.unauthorized"}));
        ws.send(JSON.stringify({event: "ms.channel.clientConnect"}));
        ws.send(JSON.stringify({event: "ms.channel.connect", data: legacy ? {} : {token}}));
        if( artChannel && artReady ) ws.send(JSON.stringify({event: "ms.channel.ready"}));
    });

    // Exercise the actual HTTP and WebSocket protocol on loopback only.
    const original = http.request, secure = https.request;
    http.request = https.request = (options, callback) => {
        if( options.host === "127.0.0.1" || options.hostname === "127.0.0.1" ) return original(options, callback);
        assert([ip, "192.168.8.26", frameIP].includes(options.host) && [8001, 8002, 1516].includes(options.port));
        return original({...options, host: "127.0.0.1", port: info.address().port,
            headers: {...options.headers, "x-tv": options.host}}, callback);
    };
    const wsModule = require.cache[require.resolve("ws")];
    wsModule.exports = class LocalSocket extends WebSocket {
        constructor(address, options) {
            const url = new URL(address);
            assert([ip, frameIP].includes(url.hostname));
            assert(["/api/v2/channels/samsung.remote.control", "/api/v2/channels/com.samsung.art-app"].includes(url.pathname));
            assert.strictEqual(Buffer.from(url.searchParams.get("name"), "base64").toString(), "GuyStation");
            assert.strictEqual(options.followRedirects, false);
            requests.push(url);
            super("ws://127.0.0.1:" + tv.address().port + url.pathname, {...options, headers: {
                "x-endpoint": url.protocol, "x-frame": String(url.hostname === frameIP)
            }});
        }
    };
    const {samsungCommand} = require("../src/lib/samsung-remote");
    wsModule.exports = WebSocket;
    const {createTvRemoteRouter} = require("../src/lib/tv-remotes");
    const app = express();
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const saved = () => fs.readJsonSync(file)[0];
    app.get("/", (req, res) => res.send('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><body></body>'));
    app.get("/assets/Blinker-Regular.ttf", (req, res) => res.sendFile(require.resolve("../assets/Blinker-Regular.ttf")));
    app.use("/tv-remote", createTvRemoteRouter(file, undefined, undefined, async () => ({target: "menu"})));
    try {
        browser = await puppeteer.launch({executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
            args: ["--no-sandbox", "--no-proxy-server", "--disable-background-networking"]});
        const page = await browser.newPage();
        page.setDefaultTimeout(5000);
        page.on("pageerror", error => errors.push(error.message));
        await page.setViewport({width: 360, height: 568, isMobile: true, hasTouch: true});
        await page.goto("http://127.0.0.1:" + server.address().port);
        await page.addStyleTag({path: require.resolve("../assets/index.css")});
        await page.evaluate(() => document.fonts.load("21px blinker"));
        assert.strictEqual(await page.evaluate(() => innerWidth), 360);
        async function assertFits(selector) {
            const overflow = await page.$$eval(selector, buttons => buttons.filter(b =>
                b.scrollWidth > b.clientWidth || b.scrollHeight > b.clientHeight).map(b => b.textContent));
            assert.deepStrictEqual(overflow, [], "Buttons should fit on a small phone");
        }
        for( const asset of ["index", "tv-remotes"] ) await page.addScriptTag({path: require.resolve("../assets/" + asset + ".js")});
        await page.evaluate(() => tvRemotes.open());
        await page.click('[aria-label="Add Remote"]');
        await page.select("#tv-type", "samsung");
        assert(await page.$eval("#tv-key", field => field.parentElement.hidden && !field.required));
        await page.type("#tv-ip", ip);
        await page.click('.tv-editor [type="submit"]');
        await page.waitForSelector('[data-command="wake"]');
        const remote = await page.evaluate(() => tvRemotes.list()[0]);
        assert.deepStrictEqual(remote, {id: saved().id, name: "Samsung TV (Tizen)", type: "samsung", ip, mac});
        assert.strictEqual(saved().key, "8002:test-pairing");
        assert(!requests[0].searchParams.has("token"));
        assert(await page.evaluate(() => !tvRemotes.canWake({type: "samsung", mac: ""})));
        assert.strictEqual(await page.$('[aria-label="Select Input"]'), null);
        assert(await page.$eval(".modal", el => el.scrollWidth <= el.clientWidth));
        await page.click('[aria-label="Number Pad"]');
        token = "renewed";
        for( const action of ["select", "input", "3", "volumeUp", "channelDown", "play", "pause", "back"] ) {
            await page.click('[data-command="' + action + '"]');
        }
        await page.waitForFunction(() => !document.querySelector(".tv-status").textContent);
        for( let i = 0; i < 100 && presses.length < 8; i++ ) await new Promise(resolve => setTimeout(resolve, 25));
        assert.deepStrictEqual(presses, ["ENTER", "SOURCE", "3", "VOLUP", "CHDOWN", "PLAY", "PAUSE", "RETURN"].map(k => "KEY_" + k));
        assert.strictEqual(requests.length, 2);
        assert.strictEqual(requests[1].searchParams.get("token"), "test-pairing");
        assert.strictEqual(saved().key, "8002:renewed");
        await page.click('[aria-label="Edit Remote"]');
        await page.click(".tv-manage button:first-child");
        await page.waitForSelector(".tv-toolbar");
        assert(!requests[2].searchParams.has("token"), "Pair Again abandons the old token");
        assert.deepStrictEqual(errors, []);

        const wakes = [];
        state = "standby";
        const before = requests.length;
        await samsungCommand({...saved(), ip: "192.168.8.26"}, "powerOff");
        assert.strictEqual(requests.length, before, "A sleeping TV must not receive a power toggle");
        await samsungCommand(remote, "wake", (...args) => {
            wakes.push(args);
            if( args[2] === "direct" ) state = "on";
        });
        assert.deepStrictEqual(wakes, [[mac, ip], [mac, ip, "direct"]]);
        assert(!presses.includes("KEY_POWER"), "Wake never sends a toggle");
        await Promise.all([samsungCommand(saved(), "powerOff"), samsungCommand(saved(), "powerOff")]);
        for( const client of tv.clients ) if( client.readyState === WebSocket.OPEN ) await once(client, "close");
        assert.strictEqual(presses.filter(k => k === "KEY_POWER").length, 1);
        await assert.rejects(samsungCommand(saved(), "constructor"), /Unsupported/);
        denied = true;
        const count = requests.length;
        await assert.rejects(samsungCommand(saved(), "home"), /Pair Again/);
        assert.strictEqual(requests.length, count + 1, "A rejected pairing must not fall back to plaintext");
        denied = false;
        legacy = wired = true;
        const pairing = await samsungCommand({ip}, "pair");
        assert.deepStrictEqual(pairing, {key: "8001", mac: ""}, "Do not use a wired TV’s inactive Wi-Fi address");
        await samsungCommand({...pairing, ip}, "home");
        assert(requests.slice(-2).every(url => url.port === "8001" && !url.searchParams.has("token")));
        console.log("Samsung Tizen pairing, saved credentials, remote buttons and wake checks passed.");

        legacy = wired = false;
        token = "frame-token";
        const frame = () => fs.readJsonSync(file).find(r => r.ip === frameIP);
        const post = (body, route = "/tv-remote") => page.evaluate(async (command, url) => {
            const response = await fetch(url, {method: "POST", headers: {"Content-Type": "application/json"},
                body: JSON.stringify(command)});
            return response.json();
        }, body, route);
        await page.click('[aria-label="Add Remote"]');
        assert(await page.$('#tv-type option[value="frame"]'));
        await page.select("#tv-type", "samsung");
        await page.type("#tv-name", "The Frame");
        await page.type("#tv-ip", frameIP);
        await page.click('.tv-editor [type="submit"]');
        await page.waitForSelector('[data-command="toggleArt"]');
        await assertFits('[data-command="toggleArt"], .tv-power button');
        const id = frame().id;
        assert.strictEqual(frame().type, "frame", "Generic Tizen pairing should detect The Frame");
        assert((await post({id: remote.id, action: "pairPower"})).error);
        assert((await post({action: "import", type: "frame", name: "Unpaired", ip: frameIP})).error);
        assert(await page.$eval(".modal", el => el.scrollWidth <= el.clientWidth));
        await page.click('[data-command="toggleArt"]');
        for( let i = 0; i < 100 && art !== "on"; i++ ) await new Promise(resolve => setTimeout(resolve, 25));
        assert.strictEqual(art, "on");
        assert.strictEqual(requests[requests.length - 1].searchParams.get("token"), token);
        assert.strictEqual(presses.pop(), "KEY_POWER", "An explicit TV / Art press uses the remote channel");
        assert.deepStrictEqual(artRequests, []);
        art = "off";
        let broadcasts = 0;
        const wakeTogether = () => samsungCommand(frame(), "wake", () => { broadcasts++; });
        await Promise.all([wakeTogether(), wakeTogether(), wakeTogether()]);
        assert.strictEqual(broadcasts, 1, "Overlapping wake commands should share one wake sequence");
        assert.deepStrictEqual(artRequests.splice(0), ["read"]);
        await samsungCommand(frame(), "art");
        await samsungCommand(frame(), "art");
        assert.deepStrictEqual(artRequests.splice(0), ["read", "on", "read"], "An explicit Art Mode request should be idempotent");
        artReady = false;
        await samsungCommand(frame(), "wake", () => {});
        assert.strictEqual(art, "off");
        assert.deepStrictEqual(artRequests.splice(0), ["read", "off"], "Read Art Mode even if the ready event never arrives");
        await samsungCommand(frame(), "wake", () => {});
        assert.deepStrictEqual(artRequests.splice(0), ["read"], "A missing ready event must not lead to a blind toggle");
        artReady = true;
        art = "on";
        state = "standby"; // Some models report standby with the panel visibly in Art Mode.
        await samsungCommand(frame(), "wake", (...args) => wakes.push(args));
        assert.strictEqual(art, "off");
        assert.deepStrictEqual(artRequests.splice(0), ["read", "off"]);
        assert.deepStrictEqual(wakes.pop(), [mac, frameIP]);
        art = "on"; // Other models keep stale Art Mode status when the panel is dark.
        await samsungCommand(frame(), "powerOff");
        await assert.rejects(samsungCommand(frame(), "toggleArt"), /Turn on/);
        assert.strictEqual(held.length, 0, "A stale Art Mode status must never wake a sleeping Frame");
        state = "on";
        rejectArt = true;
        await assert.rejects(samsungCommand(frame(), "tv"), /Art Mode/);
        rejectArt = false;
        assert.strictEqual(held.length, 0);

        await page.click('[aria-label="Edit Remote"]');
        assert.strictEqual(await page.$eval("#tv-type", el => el.value), "frame");
        await assertFits(".tv-manage button");
        await page.$eval("#tv-mac", el => { el.value = ""; el.dispatchEvent(new Event("input")); });
        await page.click('[data-command="pairPower"]');
        await page.waitForFunction(() => tvRemotes.list().some(r => r.powerPaired));
        await page.click('.tv-editor [type="submit"]');
        await page.waitForSelector('[data-command="wake"]');
        assert.strictEqual(frame().mac, "");
        assert.strictEqual(frame().powerKey, "private-power-token");
        assert(await page.$eval('[data-command="wake"]', el => !el.disabled), "Pair Power enables wake without a MAC address");
        app.use("/reloaded", createTvRemoteRouter(file));
        const reloaded = await post({action: "list"}, "/reloaded");
        assert.deepStrictEqual(reloaded.remotes[1], {name: "The Frame", ip: frameIP, id, mac: "", type: "frame", powerPaired: true});
        state = "standby"; // The private power endpoint has a more reliable status than REST.
        assert.deepStrictEqual(await post({id, action: "powerOff"}, "/reloaded"), {});
        assert.deepStrictEqual(powerCalls.splice(0), ["powerOff"]);
        const beforeWake = requests.length;
        assert.deepStrictEqual(await post({id, action: "wake"}), {});
        assert.strictEqual(art, "off");
        assert.deepStrictEqual(powerCalls.splice(0), ["read", "powerOn"]);
        assert.deepStrictEqual(await post({id, action: "wake"}), {});
        assert.deepStrictEqual(powerCalls.splice(0), ["read"], "Leave an active TV alone");
        assert.deepStrictEqual(pairedArt.splice(0), ["read", "artModeOff", "read"]);
        assert.strictEqual(requests.length, beforeWake, "Paired wake should leave the gallery and navigation keys alone");
        assert.deepStrictEqual(await post({id, action: "tv"}), {});
        assert.deepStrictEqual(powerCalls.splice(0), ["read"], "A widget created before pairing can wake this TV");
        state = "on";
        panel = "powerOff";
        powerOffline = true;
        await samsungCommand({...frame(), mac}, "wake", (...args) => {
            assert.deepStrictEqual(args, [mac, frameIP]);
            powerOffline = false;
        });
        assert.deepStrictEqual(powerCalls.splice(0), ["read", "powerOn"], "Wake the panel after the network comes back even if REST reports on");
        assert.strictEqual(panel, "powerOn");
        const unpaired = {...frame(), powerKey: undefined};
        await Promise.all([samsungCommand(unpaired, "powerOff"), samsungCommand(unpaired, "powerOff")]);
        for( let i = 0; i < 100 && held.length < 41; i++ ) await new Promise(resolve => setTimeout(resolve, 25));
        assert.deepStrictEqual(held, [...Array(40).fill("Press"), "Release"], "One simulated hold, then release");
        assert.strictEqual(presses.filter(k => k === "KEY_POWER").length, 1, "No Frame operation should send a power click");
        // 2023 LS03C: the remote channel is perfectly usable, but the Art
        // channel only sends ms.channel.connect and never becomes ready.
        artReady = artResponds = false;
        const cooldown = new Promise(resolve => setTimeout(resolve, 3100));
        await assert.rejects(samsungCommand(unpaired, "toggleArt"), /Turn on/, "Block power clicks during shutdown");
        const attempts = requests.length;
        assert.deepStrictEqual(await samsungCommand(unpaired, "wake", () => {}), {});
        assert.deepStrictEqual(await samsungCommand(unpaired, "wake", () => {}), {});
        assert.strictEqual(requests.length, attempts + 1, "Do not block every controller tap on a missing art service");
        assert.strictEqual(presses.filter(k => k === "KEY_POWER").length, 1, "An automatic wake must never toggle Art Mode");
        await cooldown;
        await samsungCommand(unpaired, "home");
        await samsungCommand(unpaired, "art");
        for( let i = 0; i < 100 && presses.filter(k => k === "KEY_POWER").length < 2; i++ ) await new Promise(resolve => setTimeout(resolve, 25));
        assert.deepStrictEqual(presses.slice(-2), ["KEY_HOME", "KEY_POWER"], "Manual keys and the legacy widget still work");
        const edited = await post({id, action: "save", name: "The Frame", ip: frameIP, type: "samsung", mac,
            powerKey: "untrusted-client-token"});
        assert.strictEqual(edited.remotes[1].type, "frame");
        assert.strictEqual(frame().powerKey, undefined, "Do not accept or inherit a power token when replacing a TV");
        assert.deepStrictEqual(errors, []);
        console.log("The Frame discovery, Art Mode, local power pairing, standby safety and held Power checks passed.");
    } finally {
        http.request = original;
        https.request = secure;
        if( browser ) await browser.close();
        for( const client of tv.clients ) client.terminate();
        tv.close();
        info.close();
        server.close();
        await fs.remove(folder);
    }
}

run().catch(err => { console.error(err); process.exitCode = 1; });
