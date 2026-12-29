"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer");

async function test() {
    const browser = await puppeteer.launch({
        executablePath: process.env.CHROME_BIN ||
            (fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : puppeteer.executablePath()),
        args: ["--no-sandbox", "--no-proxy-server"]
    });
    try {
        const page = await browser.newPage();
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.setRequestInterception(true);
        page.on("request", request => request.resourceType() === "document" ? request.respond({
            contentType: "text/html",
            body: '<div id="functions"></div><div class="system selected"><div class="game selected"></div></div>'
        }) : request.abort());
        await page.goto("http://screensaver.invalid/");
        for (const file of ["index.js", "screensaver.js"]) {
            await page.addScriptTag({path: path.join(__dirname, "../assets", file)});
        }
        await page.evaluate(() => {
            function check(value, message) { if (!value) throw new Error(message); }
            // Run the menu's real key handlers and controller poll. Only the
            // clock, attached hardware and renderer are simulated.
            let now = 0, scenes = 0, stops = 0, launches = 0, moves = 0;
            const pad = {id: "Local", buttons: Array(17).fill(0), axes: [0, 0]};
            navigator.getGamepads = () => [pad];
            window.drawScreensaver = () => { scenes++; return () => stops++; };
            activateMenuItem = () => { launches++; };
            moveMenuDirection = () => { moves++; };
            performance.now = () => now;
            const intervals = new Map();
            let next = 0;
            window.setInterval = (fn, every) => {
                intervals.set(++next, {fn, every, due: now + every});
                return next;
            };
            window.clearInterval = id => intervals.delete(id);
            const timeout = window.setTimeout;
            window.setTimeout = (fn, ms) => fn === manageGamepadInput ? 0 : timeout(fn, ms);
            function tick(seconds) {
                for (let i = 0; i < seconds; i++) {
                    now += 1000;
                    for (const timer of intervals.values()) {
                        if (now >= timer.due) { timer.due += timer.every; timer.fn(); }
                    }
                }
            }
            function visible() {
                const count = document.querySelectorAll("#screensaver").length;
                check(count <= 1 && scenes - stops === count, "A scene was duplicated or leaked");
                return count === 1;
            }
            function key(type, repeat = false) {
                return document.body.dispatchEvent(new KeyboardEvent(type, {
                    key: "Enter", code: "Enter", keyCode: 13, repeat, bubbles: true, cancelable: true
                }));
            }
            function input(type) {
                return document.body.dispatchEvent(new Event(type, {bubbles: true, cancelable: true}));
            }

            localStorage.guystationScreensaverMinutes = "1";
            enableControls();
            const saver = window.guystationScreensaver;
            saver.reset(); // The host may report game focus before initial menu setup.
            saver.watch();
            saver.watch();
            check(intervals.size === 1, "Only one idle timer should run");
            tick(59);
            check(!visible() && input("pointermove"), "Pointer activity before idle should be delivered");
            tick(59);
            check(!visible(), "The pointer should restart the countdown");
            tick(1);
            check(visible() && !key("keydown") && !visible(), "Enter should only wake the menu");
            tick(1);
            check(!key("keydown", true) && !key("keyup") && !launches, "Held Enter leaked into the menu");
            key("keydown");
            key("keyup");
            check(launches === 1, "A fresh Enter should launch");
            tick(60);
            check(visible() && !input("touchstart") && !input("touchend") && !input("click") && !visible(),
                "The synthetic click after a waking touch must be consumed");
            tick(1);
            check(input("click"), "The next click should reach the menu");

            tick(60);
            pad.axes[0] = 0.03;
            manageGamepadInput();
            check(visible(), "Stick drift woke the screensaver");
            pad.buttons[1] = 1; // A
            manageGamepadInput();
            check(!visible() && !key("keydown") && !key("keyup"), "Ignore an extra Enter from the same pad");
            tick(2);
            manageGamepadInput();
            check(launches === 1, "Holding the wake button launched a game");
            pad.buttons[1] = 0;
            manageGamepadInput();
            pad.buttons[1] = 1;
            manageGamepadInput();
            check(launches === 2, "Releasing and pressing A again should launch");
            pad.buttons[1] = 0;
            manageGamepadInput();
            tick(59);
            pad.buttons[3] = 1;
            manageGamepadInput();
            pad.buttons[3] = 0;
            manageGamepadInput();
            tick(59);
            check(!visible(), "An ordinary controller press should postpone idle");
            tick(1);
            check(visible(), "The saver did not return after controller use");
            pad.axes[0] = -1;
            manageGamepadInput();
            tick(1);
            manageGamepadInput();
            check(!visible() && !moves, "Held wake stick moved the shelf");
            pad.axes[0] = 0;
            manageGamepadInput();
            pad.axes[0] = -1;
            manageGamepadInput();
            check(moves === 1, "A new stick movement should navigate");
            pad.axes[0] = 0;
            manageGamepadInput();

            isServer = true;
            tick(60);
            check(visible(), "Expected idle server menu");
            setGameInputActive(true);
            check(!visible(), "A game launch should stop the scene immediately");
            tick(60);
            check(!visible(), "The saver appeared during gameplay");
            setGameInputActive(false);
            const tray = document.getElementById("functions");
            for (const [name, toggle] of Object.entries({
                capturing: on => { hostCapture = on; },
                screencast: on => { screencastViewerId = on; },
                shadow: on => { shadowViewer = on; },
                voice: on => { voiceRecording = on; },
                pip: on => { fullscreenPip = on; },
                modal: on => { disableMenuControls = on; },
                request: on => { makingRequest = on; },
                cocoa: on => tray.classList.toggle("open", on),
                keyboard: on => { window.padKeyboard = {active: () => on}; },
                hidden: on => Object.defineProperty(document, "hidden", {configurable: true, value: on}),
                background: on => { document.hasFocus = () => !on; }
            })) {
                toggle(true);
                tick(60);
                check(!visible(), "Screensaver interrupted " + name);
                toggle(false);
                tick(59);
                check(!visible(), "Countdown was not restarted after " + name);
            }
            tick(1);
            check(visible(), "Idle timer did not recover");
            localStorage.guystationScreensaverMinutes = "0";
            window.dispatchEvent(new Event("screensaverchange"));
            check(!visible() && !intervals.size, "Off should stop both the scene and timer");
            const field = document.createElement("select");
            field.id = "screensaver-minutes";
            document.body.appendChild(field);
            disableMenuControls = true;
            saver.preview();
            tick(2);
            check(visible() && !input("wheel") && !visible(), "Preview should work when Off in Settings");
            check(!intervals.size, "Preview left a timer behind");
            tick(1);
            saver.preview();
            field.remove();
            tick(1);
            check(!visible() && !intervals.size, "Closing Settings should end the preview");
            disableMenuControls = false;
            localStorage.guystationScreensaverMinutes = "1";
            window.dispatchEvent(new StorageEvent("storage", {key: "guystationScreensaverMinutes"}));
            tick(60);
            check(visible(), "A preference change in another tab did not enable the saver");
            window.dispatchEvent(new Event("blur"));
            check(!visible(), "Leaving the window should release the canvas");
        });
        assert.deepStrictEqual(errors, []);
        console.log("Screensaver idle and wake checks passed");
    } finally {
        await browser.close();
    }
}

test().catch(error => { console.error(error); process.exitCode = 1; });
