// Run with node android/test/messages.js. No microphone or live station is used.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer");

async function test() {
    const main = path.join(__dirname, "../app/src/main");
    const manifest = fs.readFileSync(path.join(main, "AndroidManifest.xml"), "utf8");
    for (const permission of ["MODIFY_AUDIO_SETTINGS", "RECORD_AUDIO"]) {
        assert(manifest.includes('<uses-permission android:name="android.permission.' + permission + '"'));
    }
    const browser = await puppeteer.launch({
        executablePath: process.env.CHROME || "/usr/bin/google-chrome",
        // Opening a host audio device can stall the mocked permission callback
        // beyond the bridge's gesture timeout. Playback is tested in test/walkie.js.
        args: ["--mute-audio", "--disable-audio-output", ...(process.getuid && !process.getuid() ? ["--no-sandbox"] : [])]
    });
    try {
        const page = await browser.newPage();
        const url = "/message-file/" + "ac".repeat(16);
        const script = fs.readFileSync(path.join(main, "assets/messages.js"), "utf8");
        const html = `<div class="modal"><div id="messaging-form">
            <button id="walkie-talkie"><span>Walkie Talkie</span></button>
            <button id="other">Other</button>
            <a download="Résumé.pdf" href="${url}" id="file"><span>Save</span></a>
            <a download href="https://other.invalid${url}" id="foreign">Foreign</a>
            <a download href="${url}?extra=1" id="query">Query</a>
            <a download href="/other" id="wrong">Wrong</a>
        </div></div>
        <div class="toast"><div class="message"><a download="file.zip" href="${url}" id="toast">From toast</a></div></div>
        <a download href="${url}" id="outside">Outside</a>`;
        await page.setRequestInterception(true);
        page.on("request", req => req.respond({contentType: "text/html; charset=utf-8", body: html}));
        async function load(route, allowed = true) {
            await page.goto("https://station.invalid" + route);
            await page.evaluate((script, allowed) => {
                window.sent = [];
                const {port1: port, port2} = new MessageChannel();
                port2.onmessage = event => sent.push(event.data);
                eval(script + "(port, " + allowed + ");");
                window.reply = status => new Promise(resolve => {
                    port.addEventListener("message", () => resolve(), {once: true});
                    port2.postMessage("walkie:" + status);
                });
                document.addEventListener("click", event => event.preventDefault());
            }, script, allowed);
        }
        await load("/");
        const take = () => page.evaluate(() => window.__gsTakeWalkiePress());
        assert.strictEqual(await take(), false);
        await page.evaluate(() => document.querySelector("#walkie-talkie").click());
        assert.strictEqual(await take(), false);
        await page.hover("#walkie-talkie span");
        await page.mouse.down();
        assert.strictEqual(await take(), true);
        assert.strictEqual(await take(), false);
        await page.mouse.up();
        await page.mouse.down();
        await page.mouse.up();
        assert.strictEqual(await take(), false);
        await page.mouse.down();
        await page.evaluate(() => document.querySelector("#messaging-form").hidden = true);
        assert.strictEqual(await take(), false, "A hidden chat cannot authorize a pending microphone request");
        await page.mouse.up();
        await page.evaluate(() => document.querySelector("#messaging-form").hidden = false);
        await page.focus("#walkie-talkie");
        await page.keyboard.down("Space");
        assert.strictEqual(await take(), true);
        await page.keyboard.up("Space");
        await page.click("#other");
        assert.strictEqual(await take(), false);
        await page.evaluate(() => document.querySelector("#file").click());
        for (const id of ["foreign", "query", "wrong", "outside"]) await page.click("#" + id);
        assert.deepStrictEqual(await page.evaluate(() => sent), []);
        await page.click("#file span");
        await page.click("#toast");
        await page.waitForFunction(() => sent.length >= 2);
        assert.deepStrictEqual(await page.evaluate(() => sent), ["Résumé.pdf", "file.zip"].map(name =>
            "message-file:" + JSON.stringify({path: url, name})));

        // Test real touch input with the station's Walkie Talkie and a mock
        // native permission prompt. No system microphone should ever open.
        await load("/", false);
        await page.addScriptTag({path: path.join(__dirname, "../../assets/walkie.js")});
        await page.evaluate(() => {
            window.captures = [];
            window.createToast = label => document.body.appendChild(document.createElement("div")).append(label);
            walkie.attach({connected: true, emit() {}, on() {}});
            document.querySelector("#walkie-talkie").replaceWith(walkie.button());
            navigator.mediaDevices.getUserMedia = async () => {
                // Native WebView permission checks run after the handler returns.
                await new Promise(resolve => setTimeout(resolve, 25));
                captures.push(window.__gsTakeWalkiePress());
                throw new DOMException("No test hardware", "NotFoundError");
            };
        });
        const cdp = await page.target().createCDPSession();
        const touch = async () => {
            const point = await page.$eval("#walkie-talkie span", el => {
                const {x, y, width, height} = el.getBoundingClientRect();
                return {x: x + width / 2, y: y + height / 2};
            });
            await cdp.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [point]});
        };
        const lift = () => cdp.send("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
        const answer = status => page.evaluate(status => reply(status), status);
        await page.evaluate(() => document.querySelector("#walkie-talkie").click());
        await touch();
        await page.waitForFunction(() => sent.length > 0);
        assert.deepStrictEqual(await page.evaluate(() => sent.splice(0)), ["walkie-permission"]);
        assert.strictEqual(await page.evaluate(() => __gsTakeWalkiePress(true)), true);
        assert.strictEqual(await page.evaluate(() => __gsTakeWalkiePress(true)), false);
        await lift();
        await answer("denied");
        await touch();
        await page.waitForFunction(() => sent.length > 0);
        assert.strictEqual(await page.evaluate(() => __gsTakeWalkiePress(true)), true);
        await lift();
        await answer("allowed");
        assert.deepStrictEqual(await page.evaluate(() => captures), [], "Granting permission cannot start a released press");
        assert.strictEqual(await take(), false);
        await touch();
        await page.waitForFunction(() => captures.length > 0);
        await lift();
        assert.deepStrictEqual(await page.evaluate(() => captures), [true]);
        assert.strictEqual(await take(), false);
        await load("/app/android");
        await page.click("#file");
        assert.deepStrictEqual(await page.evaluate(() => sent), []);
        assert.strictEqual(await page.evaluate(() => typeof window.__gsTakeWalkiePress), "undefined");
        console.log("Android Messages gesture and attachment checks passed");
    } finally {
        await browser.close();
    }
}

test().catch(error => { console.error(error); process.exitCode = 1; });
