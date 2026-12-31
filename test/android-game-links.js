"use strict";
const assert = require("assert");
const fs = require("fs");
const http = require("http");
const path = require("path");
const express = require("express");
const puppeteer = require("puppeteer");

async function checkFavorites(page, systems, entries, folder, same) {
    const unplayed = Array.from({length: 23}, (_, i) => "Toy " + String(i + 1).padStart(2, "0"));
    await page.evaluate(({unplayed, folder, same}) => {
        messagesFromApp.length = 0;
        systemsDict = {...systemsDict};
        systemsDict.snes.games[same].favorite = true;
        systemsDict.snes.games[folder].games[same].favorite = true;
        systemsDict.steam.games["177"].favorite = true;
        for (const name of unplayed.reverse()) {
            systemsDict.snes.games[name] = {game: name, favorite: true, currentSave: "default"};
        }
        draw(generateStartSystem());
    }, {unplayed, folder, same});
    const batches = async () => {
        await page.waitForFunction(() => messagesFromApp.some(m => m.type === "favorites" && m.last));
        return page.evaluate(() => messagesFromApp.filter(m => m.type === "favorites"));
    };
    const items = [];
    for (const batch of await batches()) {
        assert.strictEqual(batch.offset, items.length);
        assert(batch.items.length > 0 && batch.items.length <= 12);
        items.push(...batch.items);
        assert.strictEqual(batch.last, items.length === unplayed.length + 3);
    }
    assert.deepStrictEqual(items.map(item => item.title), [same, same, "Steam Game", ...unplayed]);
    assert.deepStrictEqual(items.slice(0, 2).map(item => item.key).sort(), [entries[0].key, entries[3].key].sort());
    assert.deepStrictEqual(items[2].key, entries[1].key, "Steam keeps its AppID while sorting by displayed name");
    assert.deepStrictEqual(items.slice(3).map(item => item.key), unplayed.map(name => ["snes", name, []]));
    // Clearing the last favorite must invalidate the widget even when Recent stays the same.
    await page.evaluate(original => {
        messagesFromApp.length = 0;
        systemsDict = original;
        draw(generateStartSystem());
    }, systems);
    assert.deepStrictEqual((await batches()).map(({offset, items, last}) => [offset, items, last]), [[0, [], true]]);
    assert.strictEqual(await page.evaluate(() => messagesFromApp.some(m => m.type === "recent")), false);
}

async function checkWidgetModes(page, entries) {
    const post = async (key, mode) => {
        await page.evaluate(message => {
            launches.length = 0;
            window.shortcutToast = "";
            links.postMessage(JSON.stringify(message));
        }, {key, mode});
        await page.waitForFunction(() => launches.length || shortcutToast);
        return page.evaluate(() => launches);
    };
    const [nested, steam, site] = entries.map(entry => entry.key);
    // Both mode preferences are enabled. An explicit TV widget overrides both.
    assert.deepStrictEqual(await post(site, "regular"), [["tv", ...site]]);
    assert.deepStrictEqual(await post(steam, "app"), [["shadow", "steam", "177"]]);
    assert.deepStrictEqual(await post(site, "app"), [["local", "browser", "Site"]]);
    const clip = ["media", "Clip", []];
    assert.deepStrictEqual(await post(clip, "app"), [["local", "media", "Clip"]]);
    await page.evaluate(() => { localStorage.guystationShadowMode = "false"; });
    assert.deepStrictEqual(await post(site, "shadow"), [["shadow", "browser", "Site"]]);
    assert.deepStrictEqual(await post(nested, "app"), [["tv", ...nested, null, true]]);
    const stream = ["browser", "Stream", []];
    assert.deepStrictEqual(await post(stream, "app"), [["tv", ...stream]]);
    assert.deepStrictEqual(await post(stream, "shadow"), [], "Local links cannot start a Shadow");
    await page.evaluate(() => shadowSystems.delete("snes"));
    assert.deepStrictEqual(await post(nested, "shadow"), [], "Unsupported Shadow widgets must never fall through to the TV");
    assert.deepStrictEqual(await page.evaluate(() => [localStorage.guystationShadowMode, localStorage.guystationRemoteMode]),
        ["false", "true"], "Widget overrides must not change the app settings");
}

// Real web menu and Android asset, with no Android signing key or real launches.
async function run() {
    const app = express();
    const server = http.createServer(app);
    const io = require("../src/lib/socket-server")(server);
    const dir = path.join(__dirname, "../assets");
    const sender = fs.readFileSync(path.join(__dirname, "../android/app/src/main/assets/game-links.js"), "utf8");
    const game = (name, lastLaunched, extra) => ({game:name, lastLaunched, currentSave:"default", ...extra});
    const same = "Cat & Dog";
    const folder = "My games";
    const systems = {
        browser: {games: {Site:game("Site",5,{siteUrl:"https://site.invalid/"}),
            Stream:game("Stream",0,{siteUrl:"/stream"})}},
        media: {games: {Clip:game("Clip",0,{rom:"clip.mp4"})}},
        steam: {games: {"177":game("177", 12, {title:"Steam Game"})}},
        snes: {games: {[same]:game(same, 1), [folder]:{game:folder,isFolder:true,games:{
            [same]:game(same, 22, {cover:{url:"/assets/logo.png", width:100, height:120}})
        }}}}
    };
    const data = url => url.startsWith("/data")
        ? {status:"success", systems, systemsDictHash:"abc", systemsDictHashNoPlaytimeInfo:"abc", ip:"127.0.0.1"}
        : {status:"success", messages:[], remotes:[]};
    io.on("connection", socket => {
        socket.emit("shadow-systems", Object.keys(systems));
        socket.on("request", (req, reply) => reply(JSON.stringify(data(req.url))));
    });
    app.get("/", (req, res) => res.sendFile(path.join(dir, "index.html")));
    app.use("/assets", express.static(dir));
    app.get("/systems/:name/icon.png", (req, res) => res.sendFile(path.join(dir,"logo.png")));
    app.use((req, res) => res.set("Access-Control-Allow-Origin","*").json(data(req.url)));
    await new Promise(resolve => server.listen(0,"127.0.0.1",resolve));
    let browser;
    try {
        browser = await puppeteer.launch({executablePath:process.env.CHROME_BIN || "/usr/bin/google-chrome",
            args:["--no-sandbox","--no-proxy-server","--host-resolver-rules=MAP guystation.invalid 127.0.0.1:" + server.address().port]});
        const page = await browser.newPage();
        const errors = [];
        let external = 0;
        await page.setRequestInterception(true);
        page.on("request", req => {
            if (req.url() !== "https://site.invalid/") return req.continue();
            external++;
            req.respond({status:204, body:""});
        });
        page.on("pageerror", error => errors.push(error.message));
        await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});
        await page.evaluateOnNewDocument(() => Object.defineProperty(navigator, "getGamepads", {value:() => []}));
        page.setDefaultTimeout(6500);
        await page.goto("http://guystation.invalid/");
        await page.waitForFunction(() => socket && socket.connected && document.querySelector(".system.selected"));
        await page.evaluate(source => {
            const channel = new MessageChannel();
            window.links = channel.port1;
            window.messagesFromApp = [];
            window.launches = [];
            links.onmessage = e => messagesFromApp.push(JSON.parse(e.data));
            window.launchGame = (...args) => { launches.push(["tv",...args]); return Promise.resolve(true); };
            window.openShadowLaunch = row => launches.push(["shadow",gameSourceSystem(row),decodeURIComponent(row.dataset.game)]);
            window.recordSharedRecentItem = (system, name) => launches.push(["local",system,name]);
            window.displayRemoteMedia = (system, name) => launches.push(["local",system,name]);
            window.createToast = message => { window.shortcutToast = message; };
            eval(source + "('test-token')");
            window.postMessage("test-token", location.origin, [channel.port2]);
        }, sender);
        await page.waitForFunction(() => messagesFromApp.some(m => m.type === "recent"));
        const entries = await page.evaluate(() => messagesFromApp.find(m => m.type === "recent").items);
        assert.deepStrictEqual(entries.map(item => item.key), [["snes",same,[folder]],["steam","177",[]],["browser","Site",[]],["snes",same,[]]]);
        assert.strictEqual(entries[1].title, "Steam Game");
        assert(entries.every(item => item.art && item.art.startsWith("/9j/")));
        await page.evaluate(() => document.querySelector("#pin-game").click());
        await page.waitForFunction(() => messagesFromApp.some(m => m.type === "pin"));
        assert.deepStrictEqual(await page.evaluate(() => messagesFromApp.find(m => m.type === "pin").item.key),entries[0].key);
        // The shared long-press menu must not fire the legacy shortcut timer
        // underneath it. The explicit button pins the same source as Cocoa.
        await page.evaluate(() => {
            messagesFromApp.length = 0;
            document.querySelector("#systems .system.selected .game.selected").dispatchEvent(new PointerEvent("pointerdown",
                {bubbles:true, pointerId:17, pointerType:"touch", isPrimary:true, button:0}));
        });
        await page.waitForSelector(".modal-shown #launch-pin");
        assert(!await page.evaluate(() => messagesFromApp.some(m => m.type === "pin")));
        await page.tap("#launch-pin");
        await page.waitForFunction(() => messagesFromApp.some(m => m.type === "pin") && !disableMenuControls);
        assert.deepStrictEqual(await page.evaluate(() => messagesFromApp.filter(m => m.type === "pin").map(m => m.item.key)),
            [entries[0].key]);
        await checkFavorites(page, systems, entries, folder, same);
        const launch = async (index, n) => {
            await page.evaluate(key => links.postMessage(JSON.stringify(key)), entries[index].key);
            await page.waitForFunction(n => launches.length >= n, {}, n);
        };
        await launch(0, 1);
        assert.deepStrictEqual(await page.evaluate(() => launches[0]), ["tv","snes",same,[folder]]);
        await page.evaluate(() => {
            localStorage.guystationShadowMode = "true";
            localStorage.guystationRemoteMode = "true";
            localStorage.guystationMenuView = "classic";
        });
        await launch(1, 2);
        await launch(2, 3);
        assert.deepStrictEqual(await page.evaluate(() => launches.slice(1)), [["shadow","steam","177"],["local","browser","Site"]]);
        await checkWidgetModes(page, entries);
        await page.evaluate(key => {
            window.shortcutToast = "";
            systemsDict = {browser:systemsDict.browser};
            draw({system:"browser",games:{},openFolders:{}});
            links.postMessage(JSON.stringify(key));
        },entries[0].key);
        await page.waitForFunction(() => shortcutToast.includes("unavailable") &&
            messagesFromApp.some(m => m.type === "recent" && m.items.length === 1));
        assert.strictEqual(await page.evaluate(() => launches.length), 0);
        assert.strictEqual(external, 2, "Only the pin and the App widget should open the external site locally");
        // A 1.3 APK can still connect to an older station with no device picker.
        const legacy = await (await browser.createIncognitoBrowserContext()).newPage();
        legacy.setDefaultTimeout(6500);
        legacy.on("pageerror", error => errors.push(error.message));
        await legacy.setRequestInterception(true);
        legacy.on("request", req => req.url().endsWith("/assets/device-launch.js")
            ? req.respond({status:200, contentType:"application/javascript", body:""}) : req.continue());
        await legacy.goto("http://guystation.invalid/");
        await legacy.waitForSelector("#systems .system.selected .game.selected");
        await legacy.evaluate(source => {
            const channel = new MessageChannel();
            window.pins = [];
            channel.port1.onmessage = event => {
                const payload = JSON.parse(event.data);
                if (payload.type === "pin") pins.push(payload.item.key);
            };
            eval(source + "('legacy-token')");
            window.postMessage("legacy-token", location.origin, [channel.port2]);
        }, sender);
        await legacy.waitForSelector("#pin-game");
        await legacy.evaluate(() => document.querySelector("#systems .system.selected .game.selected").dispatchEvent(
            new PointerEvent("pointerdown", {bubbles:true, pointerId:5, pointerType:"touch", isPrimary:true, button:0})));
        await legacy.waitForFunction(() => pins.length);
        assert.deepStrictEqual(await legacy.evaluate(() => pins), [entries[0].key]);
        assert.deepStrictEqual(errors, []);
        console.log("Android game links passed Recent, Favorites, pinning, widget launch modes and player restrictions.");
    } finally {
        if (browser) await browser.close();
        io.close();
        server.close();
    }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
