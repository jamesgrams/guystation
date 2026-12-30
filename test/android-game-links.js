"use strict";
const assert = require("assert");
const fs = require("fs");
const http = require("http");
const path = require("path");
const express = require("express");
const puppeteer = require("puppeteer");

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
        browser: {games: {Site:game("Site",5,{siteUrl:"https://site.invalid/"})}},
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
        await page.evaluate(key => {
            window.shortcutToast = "";
            window.createToast = message => { window.shortcutToast = message; };
            systemsDict = {browser:systemsDict.browser};
            draw({system:"browser",games:{},openFolders:{}});
            links.postMessage(JSON.stringify(key));
        },entries[0].key);
        await page.waitForFunction(() => shortcutToast.includes("unavailable") &&
            messagesFromApp.some(m => m.type === "recent" && m.items.length === 1));
        assert.strictEqual(await page.evaluate(() => launches.length), 3);
        assert.strictEqual(external, 1);
        assert.deepStrictEqual(errors, []);
        console.log("Android game links passed Recent, pinning, nested paths, TV / Shadow / Remote routing and player restrictions.");
    } finally {
        if (browser) await browser.close();
        io.close();
        server.close();
    }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
