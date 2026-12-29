"use strict";

const assert = require("assert");
const http = require("http");
const puppeteer = require("puppeteer");
const createSocketServer = require("../src/lib/socket-server");

// Two real browser contexts and the production signaling path. Only the OS
// screen picker is replaced, so the test never captures the user's desktop.
async function run() {
    const server = http.createServer((req, res) => {
        res.setHeader("Content-Type", "text/html");
        res.end('<!doctype html><meta name="viewport" content="width=device-width"><body><button id="cast-screen"><svg></svg></button>');
    });
    const io = createSocketServer(server);
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const errors = [];
    let browser;
    async function device(tv) {
        const context = await browser.createIncognitoBrowserContext();
        const page = await context.newPage();
        page.on("pageerror", error => errors.push(error.message));
        page.setDefaultTimeout(9000);
        await page.setViewport(tv ? {width: 1024, height: 640} : {width: 360, height: 740, isMobile: true, hasTouch: true});
        await page.goto("http://127.0.0.1:" + server.address().port);
        await page.addStyleTag({path: require.resolve("../assets/index.css")});
        for (const name of ["socket.io", "index", "screen-mirror"]) {
            await page.addScriptTag({path: require.resolve("../assets/" + name + ".js")});
        }
        await page.evaluate(tv => {
            isServer = tv;
            socket = io.connect();
            screenMirror.attach(socket);
            document.querySelector("#cast-screen").onclick = () => screenMirror.open();
            window.source = () => {
                const canvas = document.createElement("canvas");
                canvas.width = 320;
                canvas.height = 180;
                const ctx = canvas.getContext("2d");
                window.paint = "#e52524";
                const interval = setInterval(() => {
                    ctx.fillStyle = paint;
                    ctx.fillRect(0, 0, 320, 180);
                }, 50);
                const stream = canvas.captureStream(20);
                const audio = new AudioContext();
                const output = audio.createMediaStreamDestination();
                stream.addTrack(output.stream.getAudioTracks()[0]);
                window.cleanup = () => { clearInterval(interval); audio.close(); };
                return stream;
            };
            window.requests = 0;
            navigator.mediaDevices.getDisplayMedia = async options => {
                ++requests;
                window.display = source();
                if (!options.audio) display.removeTrack(display.getAudioTracks()[0]);
                return display;
            };
        }, tv);
        await page.waitForFunction(() => socket.connected);
        return page;
    }
    async function choose(page, sound = true) {
        await page.evaluate(() => screenMirror.open());
        await page.waitForFunction(() => document.querySelector("#mirror-destination").value);
        assert(await page.$eval("#mirror-picker", form => form.scrollWidth <= form.clientWidth));
        if (!sound) await page.click("#mirror-picker input[type=checkbox]");
        await page.click("#mirror-picker .mirror-actions button:last-child");
    }
    async function accept(page) {
        await page.waitForSelector(".modal #mirror-invite");
        await page.click(".modal #mirror-invite button:last-child");
        await page.waitForFunction(() => {
            const v = document.querySelector(".modal #mirror-viewer video");
            return v && v.videoWidth === 320 && !v.paused;
        });
    }
    async function pixel(page, channel) {
        await page.waitForFunction(channel => {
            const canvas = document.createElement("canvas");
            const ctx = canvas.getContext("2d");
            ctx.drawImage(document.querySelector(".modal #mirror-viewer video"), 0, 0);
            return ctx.getImageData(1, 1, 1, 1).data[channel] > 160;
        }, {}, channel);
    }
    try {
        browser = await puppeteer.launch({executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
            args: ["--no-sandbox", "--disable-background-networking", "--mute-audio", "--disable-background-timer-throttling"]});
        const sender = await device(false);
        await sender.evaluate(() => screenMirror.open());
        await sender.waitForFunction(() => document.querySelector("#mirror-destination").textContent === "No other devices");
        const receiver = await device(true);
        await sender.waitForFunction(() => document.querySelector("#mirror-destination").textContent === "GuyStation TV");
        await sender.evaluate(() => {
            const field = document.querySelector("#mirror-picker input");
            field.value = "Office <Screen>";
            field.dispatchEvent(new Event("change"));
        });
        await sender.click("#mirror-picker button:last-child");
        await receiver.waitForSelector("#mirror-invite");
        assert((await receiver.$eval("#mirror-invite p", el => el.textContent)).includes("Office <Screen>"));
        assert(!await receiver.$("#mirror-viewer video"));
        assert.strictEqual(await receiver.evaluate(() => requests), 0);
        await receiver.click("#mirror-invite button:first-child");
        await sender.waitForFunction(() => !screenMirror.active() && display.getTracks().every(t => t.readyState === "ended"));
        await sender.evaluate(() => cleanup());
        await receiver.evaluate(() => { gameInputActive = true; });
        await choose(sender);
        await sender.waitForFunction(() => requests === 2 && !screenMirror.active());
        assert(!await receiver.$(".modal"));
        await receiver.evaluate(() => { gameInputActive = false; });
        await sender.evaluate(() => cleanup());
        await choose(sender);
        await accept(receiver);
        await pixel(receiver, 0);
        await sender.evaluate(() => { paint = "#17d42f"; });
        await pixel(receiver, 1);
        assert.strictEqual(await receiver.$eval("#mirror-viewer video", v => v.srcObject.getAudioTracks().length), 1);
        await sender.click("#mirror-stop");
        await receiver.waitForFunction(() => !screenMirror.active() && !document.querySelector(".modal"));
        await sender.evaluate(() => cleanup());

        // Casting belongs to Messages only, even in a browser with capture support.
        assert(await sender.evaluate(() => {
            const wrapper = document.createElement("div");
            wrapper.appendChild(document.createElement("video"));
            const media = wrapVideoControls(document.createElement("video"), "Video");
            return [createScreencastTools(wrapper), createScreencastTools(wrapper, {guest: false}), media]
                .every(el => !el.querySelector('.cast-video, [aria-label="Cast Video"]'));
        }));
        // A browser without screen capture can receive a silent mirror,
        // even if its Cast dialog is still open from checking its name.
        await sender.evaluate(() => {
            navigator.mediaDevices.getDisplayMedia = undefined;
            screenMirror.open();
        });
        assert(await sender.$eval(".modal #mirror-picker button:last-child", button => !button.offsetWidth));
        assert(await sender.$(".modal #mirror-picker input[type=text]"));
        assert(!await sender.$(".modal #mirror-picker input[type=file], .modal #mirror-picker input[type=url]"));
        await choose(receiver, false);
        await accept(sender);
        await pixel(sender, 0);
        assert.strictEqual(await sender.$eval(".modal #mirror-viewer video", v => v.srcObject.getAudioTracks().length), 0);
        await receiver.evaluate(() => socket.disconnect());
        await sender.waitForFunction(() => !screenMirror.active());
        assert(await receiver.evaluate(() => display.getTracks().every(t => t.readyState === "ended")));

        // The TV alone opts in to LAN discovery. Reloading its socket restores
        // the opt-in without requiring another visit to Messages.
        await receiver.evaluate(() => {
            window.dialActions = [];
            let enabled = false;
            window.guystationYoutubeCast = async action => {
                dialActions.push(action);
                if (action === "enable") enabled = true;
                if (action === "disable") enabled = false;
                return enabled;
            };
            socket.connect();
        });
        await receiver.waitForFunction(() => socket.connected);
        await receiver.evaluate(() => screenMirror.open());
        await receiver.waitForSelector(".modal #receive-youtube:enabled");
        assert(!await receiver.$eval(".modal #receive-youtube", field => field.checked));
        await receiver.click(".modal #receive-youtube");
        await receiver.waitForSelector(".modal .youtube-cast button", {visible: true});
        await receiver.click(".modal .youtube-cast button");
        await receiver.evaluate(() => { socket.disconnect(); socket.connect(); });
        await receiver.waitForFunction(() => socket.connected && dialActions.length >= 4);
        assert.deepStrictEqual(await receiver.evaluate(() => dialActions), ["status", "enable", "open", "enable"]);
        await receiver.evaluate(() => screenMirror.open());
        await receiver.waitForSelector(".modal #receive-youtube:checked");
        await receiver.click(".modal #receive-youtube");
        await receiver.waitForFunction(() => localStorage.guystationYoutubeCast === "false");
        assert.strictEqual(await receiver.evaluate(() => dialActions.pop()), "disable");
        assert.deepStrictEqual(errors, []);
        console.log("Messages-only casting, screen and audio mirroring, consent and cleanup passed.");
    } finally {
        if (browser) await browser.close();
        io.close();
    }
}

run().catch(err => { console.error(err); process.exitCode = 1; });
