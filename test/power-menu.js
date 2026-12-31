"use strict";

const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const puppeteer = require("puppeteer");

// Exercise the station's actual Chrome window and socket handler in isolation.
// Importing the whole server would start GuyStation and access the desktop.
async function connectStation(tv, client) {
    const source = fs.readFileSync(require.resolve("../src/index.js"), "utf8");
    let handle, settingsReads = 0;
    const station = vm.createContext({
        menuPage: tv, stoppingGuystation: false,
        readSettings() { settingsReads++; return {windowed: true}; },
        socket: {on(name, fn) { assert.strictEqual(name, "menu-fullscreen"); handle = fn; }}
    });
    vm.runInContext(source.match(/^async function applyBrowserWindowMode\([^]*?^\}/m)[0], station);
    vm.runInContext(source.match(/socket\.on\("menu-fullscreen",[^]*?^    \}\);/m)[0], station);
    const request = async value => {
        let result;
        await handle(value, reply => { result = reply; });
        assert.notStrictEqual(result, undefined, "missing TV fullscreen response");
        return result;
    };
    await tv.exposeFunction("guystationSetMenuFullscreen", value => station.applyBrowserWindowMode(tv, value));
    await client.exposeFunction("sendToTV", request);
    assert.strictEqual(await request("fullscreen"), null, "ignore invalid window commands");
    return {station, settingsReads: () => settingsReads};
}

async function loadMenu(page, server, errors) {
    page.setDefaultTimeout(7000);
    page.on("pageerror", error => errors.push(error.message));
    await page.setRequestInterception(true);
    page.on("request", req => req.resourceType() === "document" ?
        req.respond({contentType: "text/html", body: "<!doctype html><body></body>"}) : req.abort());
    await page.goto("http://power.invalid/" + (server ? "?is_server=true" : ""));
    await page.addStyleTag({path: require.resolve("../assets/index.css")});
    await page.addScriptTag({path: require.resolve("../assets/index.js")});
    await page.evaluate(() => {
        isServer = new URLSearchParams(location.search).has("is_server");
        makeRequest = (method, route, params, done) => {
            if (method !== "GET" || route !== "/system/has-updates") throw new Error(route);
            done('{"hasUpdates":false}');
        };
        window.requests = [];
        socket = {connected: true, emit(event, value, reply) {
            if (isServer || event !== "menu-fullscreen") throw new Error(event);
            requests.push(value);
            window.lastReply = reply;
            sendToTV(value).then(reply);
        }};
    });
}

async function openMenu(page, local, remote) {
    await page.bringToFront();
    await page.evaluate(() => displayPowerOptions());
    await page.waitForSelector(".modal-shown #power-options-form");
    const label = id => page.$eval(".modal #" + id, button => button.innerText);
    assert.strictEqual(await label("menu-fullscreen"), local ? "Exit Fullscreen" : "Enter Fullscreen");
    assert.strictEqual(await label("refresh-page"), "Refresh Page");
    assert(await page.$eval(".modal #refresh-page", button => {
        const gapAfter = el => el.nextElementSibling.getBoundingClientRect().top - el.getBoundingClientRect().bottom;
        return gapAfter(button) >= 10 && gapAfter(button) > gapAfter(button.previousElementSibling);
    }), "Separate Refresh Page from station-wide actions");
    if (remote === undefined) {
        assert.strictEqual(await page.$(".modal #tv-menu-fullscreen"), null);
    } else {
        await page.waitForSelector(".modal #tv-menu-fullscreen:enabled");
        assert.strictEqual(await label("tv-menu-fullscreen"), remote === null ? "Retry GuyStation Fullscreen" :
            remote ? "Exit Fullscreen on GuyStation" : "Enter Fullscreen on GuyStation");
    }
}

async function toggle(page, id) {
    await page.click(".modal #" + id);
    await page.waitForFunction(() => !document.querySelector(".modal"));
}

async function checkMode(page, fullscreen, dom) {
    await page.waitForFunction(value => matchMedia("(display-mode: fullscreen)").matches === value, {}, fullscreen);
    assert.strictEqual(await page.evaluate(() => !!document.fullscreenElement), dom);
}

async function refresh(page) {
    await Promise.all([page.waitForNavigation({timeout: 7000}), page.click(".modal #refresh-page")]);
    assert.strictEqual(await page.evaluate(() => performance.getEntriesByType("navigation")[0].type), "reload");
}

async function run() {
    const browser = await puppeteer.launch({
        executablePath: process.env.CHROME_BIN || (fs.existsSync("/usr/bin/google-chrome") ?
            "/usr/bin/google-chrome" : puppeteer.executablePath()),
        args: ["--no-sandbox", "--no-proxy-server"]
    });
    try {
        const errors = [];
        const tv = await browser.newPage();
        const client = await (await browser.createIncognitoBrowserContext()).newPage();
        const {station, settingsReads} = await connectStation(tv, client);
        await loadMenu(tv, true, errors);
        await loadMenu(client, false, errors);

        // The host toggles Chrome's window while other browsers use the DOM API.
        for (const page of [tv, client]) {
            for (const fullscreen of [true, false]) {
                await openMenu(page, !fullscreen, page === tv ? undefined : false);
                await toggle(page, "menu-fullscreen");
                await checkMode(page, fullscreen, page === client && fullscreen);
                await checkMode(page === tv ? client : tv, false, false);
            }
        }
        assert.deepStrictEqual(await client.evaluate(() => requests), [null, null]);

        // Check actual live TV state on each open, including a retry during restart.
        station.stoppingGuystation = true;
        await openMenu(client, false, null);
        station.stoppingGuystation = false;
        await client.evaluate(() => {
            // A late response to the failed query must not settle the retry.
            const staleReply = lastReply;
            document.querySelector(".modal #tv-menu-fullscreen").addEventListener("click",
                () => staleReply(true), {once: true});
        });
        await client.click(".modal #tv-menu-fullscreen");
        await client.waitForFunction(() => document.querySelector(".modal #tv-menu-fullscreen").innerText === "Enter Fullscreen on GuyStation");
        await toggle(client, "tv-menu-fullscreen");
        await checkMode(tv, true, false);
        await checkMode(client, false, false);
        await openMenu(client, false, true);
        await toggle(client, "tv-menu-fullscreen");
        await checkMode(tv, false, false);
        await openMenu(client, false, false);
        assert.deepStrictEqual(await client.evaluate(() => requests), [null, null, null, null, true, null, false, null]);
        assert.strictEqual(settingsReads(), 0, "explicit controls must ignore the saved launch mode");
        await refresh(client);
        // Regular Browser launches still use the saved windowed preference.
        await station.applyBrowserWindowMode(tv, true);
        await checkMode(tv, true, false);
        await station.applyBrowserWindowMode(tv);
        await checkMode(tv, false, false);
        assert.strictEqual(settingsReads(), 1);
        await openMenu(tv, false);
        await refresh(tv);
        assert.deepStrictEqual(errors, []);
    } finally {
        await browser.close();
    }
}

run().then(() => console.log("Power menu checks passed"), err => {
    console.error(err);
    process.exitCode = 1;
});
