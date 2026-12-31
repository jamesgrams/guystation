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
        window.otherActions = [];
        window.deviceLaunch = {
            watchPower(update) {
                window.screens = update;
                update([{id: "tv", tv: true, self: isServer, name: "GuyStation · A123", fullscreen: false},
                    {id: "phone", name: "Phone · ABCD", fullscreen: true, self: false, tv: false}]);
                return () => { window.screens = null; };
            },
            async power(id, action) { otherActions.push([id, action]); return "done"; }
        };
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
    assert.strictEqual(await label("restart-guystation"), "Restart GuyStation");
    const selector = ".modal #power-device";
    const server = await page.evaluate(() => isServer);
    assert.strictEqual(await page.$eval(selector, el => el.value), server ? "server" : "self");
    if (!server) assert.strictEqual(await page.$eval(selector + ' option[value="server"]', el => el.text), "GuyStation · A123");
    assert.strictEqual(!!await page.$(".modal #reboot-machine"), server);
    assert.strictEqual(!!await page.$(".modal #update-guystation"), server);
    if (remote !== undefined) {
        await page.select(selector, "server");
        await page.waitForSelector(".modal #menu-fullscreen:enabled");
        assert.strictEqual(await label("menu-fullscreen"), remote === null ? "Retry Fullscreen" :
            remote ? "Exit Fullscreen" : "Enter Fullscreen");
    }
    if (server || remote !== undefined) {
        assert(await page.$eval(".modal #update-guystation", button => {
            const gapBefore = el => el.getBoundingClientRect().top - el.previousElementSibling.getBoundingClientRect().bottom;
            return gapBefore(button) >= 10 && gapBefore(button) > gapBefore(button.previousElementSibling);
        }), "Visually separate station maintenance from the device actions");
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
    await Promise.all([page.waitForNavigation({timeout: 7000}), page.click(".modal #restart-guystation")]);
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
                await openMenu(page, !fullscreen);
                await toggle(page, "menu-fullscreen");
                await checkMode(page, fullscreen, page === client && fullscreen);
                await checkMode(page === tv ? client : tv, false, false);
            }
        }
        assert.deepStrictEqual(await client.evaluate(() => requests), []);

        // Check actual live TV state on each open, including a retry during restart.
        station.stoppingGuystation = true;
        await openMenu(client, false, null);
        station.stoppingGuystation = false;
        await client.evaluate(() => {
            // A late response to the failed query must not settle the retry.
            const staleReply = lastReply;
            document.querySelector(".modal #menu-fullscreen").addEventListener("click",
                () => staleReply(true), {once: true});
        });
        await client.click(".modal #menu-fullscreen");
        await client.waitForFunction(() => document.querySelector(".modal #menu-fullscreen").innerText === "Enter Fullscreen");
        await toggle(client, "menu-fullscreen");
        await checkMode(tv, true, false);
        await checkMode(client, false, false);
        await openMenu(client, false, true);
        await toggle(client, "menu-fullscreen");
        await checkMode(tv, false, false);
        await openMenu(client, false, false);
        assert.deepStrictEqual(await client.evaluate(() => requests), [null, null, true, null, false, null]);
        assert.strictEqual(settingsReads(), 0, "explicit controls must ignore the saved launch mode");
        // All three actions must follow the selected device and a disappearing
        // target must never cause the next click to restart the server.
        await client.select(".modal #power-device", "phone");
        assert.strictEqual(await client.$(".modal #reboot-machine"), null);
        assert.strictEqual(await client.$eval(".modal #menu-fullscreen", el => el.textContent), "Exit Fullscreen");
        await toggle(client, "menu-fullscreen");
        assert.strictEqual(await client.evaluate(() => screens), null);
        await openMenu(client, false);
        await client.select(".modal #power-device", "phone");
        await client.click(".modal #restart-guystation");
        await client.waitForSelector(".modal-shown #are-you-sure");
        assert.match(await client.$eval(".modal .warning", el => el.innerText), /Phone · ABCD/);
        await client.click(".modal #are-you-sure button:last-child");
        assert.deepStrictEqual(await client.evaluate(() => otherActions), [["phone", "exit"], ["phone", "refresh"]]);
        await openMenu(client, false);
        await client.select(".modal #power-device", "phone");
        await client.evaluate(() => screens([]));
        assert(await client.$(".modal #restart-guystation:disabled"));
        assert(await client.$(".modal #menu-fullscreen:disabled"));
        await client.select(".modal #power-device", "self");
        await refresh(client);
        // Regular Browser launches still use the saved windowed preference.
        await station.applyBrowserWindowMode(tv, true);
        await checkMode(tv, true, false);
        await station.applyBrowserWindowMode(tv);
        await checkMode(tv, false, false);
        assert.strictEqual(settingsReads(), 1);
        await openMenu(tv, false);
        await tv.click(".modal #restart-guystation");
        await tv.waitForSelector(".modal-shown #are-you-sure");
        assert.match(await tv.$eval(".modal .warning", el => el.innerText), /restart GuyStation/);
        await tv.click(".modal #are-you-sure button:first-of-type");
        assert.deepStrictEqual(errors, []);
    } finally {
        await browser.close();
    }
}

run().then(() => console.log("Power menu checks passed"), err => {
    console.error(err);
    process.exitCode = 1;
});
