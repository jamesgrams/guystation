"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const puppeteer = require("puppeteer");
const source = fs.readFileSync(require.resolve("../src/index.js"), "utf8");

// Load the actual Puppeteer bindings and script without starting another station.
function controls(page, mouse) {
    const state = vm.createContext({
        fs, path, require, __dirname, GOOGLE_SEARCH_URL: "https://search.test/?q=",
        browserGamepadBindings: new WeakMap(), browserMouseButtonOwners: new Map(),
        browserControlsCache: {A: [1], B: [0], X: [2], L: [4], R: [5], L2: [6], R2: [7],
            Left: [15], Right: [16], Up: [13], Down: [14], "Axis X+": ["0+"], "Axis Y2+": ["3+"]},
        robot: {
            getMousePos: () => ({x: 0, y: 0}), getScreenSize: () => ({width: 800, height: 480}),
            mouseToggle: (edge, button) => mouse.push([edge, button]), moveMouse: () => mouse.push("move")
        },
        moveSharingPromptFrom: async () => {}, DOWN: "down", UP: "up", LEFT: "left", RIGHT: "right",
        currentSystem: "browser", isBrowserOrClone: system => system === "browser", currentGameStart: 1,
        gameHasInput: () => true, pendingGameLaunches: 0, dedicatedMenuWindow: true, browseTabs: async () => [page]
    });
    for( const name of ["browserTextTarget", "startBrowserGamepadCursor", "addGamepadControls", "isActivePage", "sendBrowserText"] ) {
        vm.runInContext(source.match(new RegExp("^(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], state);
    }
    vm.runInContext(source.match(/^const browserGamepadScript = [^]*?\x60;$/m)[0], state);
    return state;
}

async function run() {
    const browser = await puppeteer.launch({
        executablePath: process.env.CHROME_BIN || (fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : puppeteer.executablePath()),
        args: ["--no-sandbox", "--disable-background-networking"]
    });
    try {
        const page = await browser.newPage();
        page.setDefaultTimeout(5000);
        page.setDefaultNavigationTimeout(5000);
        const mouse = [], errors = [];
        const state = controls(page, mouse);
        page.on("pageerror", error => errors.push(error.message));
        page.on("console", msg => { if( msg.type() === "error" ) errors.push(msg.text()); });
        await page.setViewport({width: 960, height: 540});
        await page.setRequestInterception(true);
        const trustedTypes = await page.evaluate(() => "trustedTypes" in window);
        page.on("request", request => request.respond({
            contentType: "text/html",
            headers: {"Content-Security-Policy": "default-src 'none'; style-src 'nonce-test';" +
                (trustedTypes ? " require-trusted-types-for 'script'" : "")},
            body: `<!doctype html><style nonce="test">button, dialog {display:none!important}</style>
                <body><div class="modal"><form><input id="q" type="search" value="old" aria-label="Find">
                <input id="pw" type="password"><input id="n" type="number"><button>Submit</button></form></div>
                <textarea id="notes"></textarea><div id="rich" contenteditable><b>before</b> after</div>
                <input id="ro" readonly><div id="component"></div></body>`
        }));
        await page.evaluateOnNewDocument(() => {
            const attach = Element.prototype.attachShadow;
            Element.prototype.attachShadow = function(options) {
                const root = attach.call(this, options);
                if( options.mode === "closed" ) window.ui = root;
                return root;
            };
            window.pads = [0, 1].map(index => ({
                index, mapping: "", buttons: Array(17).fill(0), axes: [0, 0, 0, 0], id: "Wii U"
            }));
            window.samples = 0;
            Object.defineProperty(navigator, "getGamepads", {value() { samples++; return pads; }});
            window.draft = () => window.ui && ui.querySelector("#pad-keyboard-draft");
        });
        await state.addGamepadControls(page);
        await page.goto("https://browser.test/");
        await state.addGamepadControls(page);
        await page.waitForFunction(() => samples > 1);
        await page.evaluate(() => {
            window.edits = [];
            document.querySelector("form").onsubmit = event => { event.preventDefault(); edits.push("submit"); };
            document.addEventListener("input", e => edits.push(e.target.id));
            document.addEventListener("keydown", e => edits.push(e.key));
            // A controlled field should see the native edit, not the framework's own setter.
            const field = document.getElementById("q"), desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
            Object.defineProperty(field, "value", {get: desc.get, set() { throw Error("framework setter"); }});
            field.focus();
            field.select();
        });
        async function sample(keys = [], index = 0) {
            const count = await page.evaluate((keys, index) => {
                pads[index].buttons.fill(0);
                for( const key of keys ) pads[index].buttons[key] = 1;
                return samples;
            }, keys, index);
            await page.waitForFunction(n => samples > n, {timeout: 3000}, count);
        }
        async function press(...buttons) {
            for( const key of buttons ) { await sample([key]); await sample(); }
        }
        const click = key => page.evaluate(key => ui.querySelector('[data-key="' + key + '"]').click(), key);
        const value = id => page.$eval("#" + id, el => el.value);
        const hasDraft = () => page.evaluate(() => !!draft());
        await press(2);
        assert(await hasDraft(), errors.join("\n") || "X should open the keyboard");
        assert(await page.evaluate(() => ui.querySelector("button").getBoundingClientRect().height > 25));
        assert.strictEqual(await page.evaluate(() => draft().value), "old");
        await sample([1, 5, 7, 16], 1);
        await sample([], 1);
        await press(1, 16, 1, 3, 4, 2, 5);
        assert.strictEqual(await page.evaluate(() => draft().value), "q ");
        assert.strictEqual(await value("q"), "old");
        await page.keyboard.type("hello");
        await press(9);
        assert.strictEqual(await value("q"), "q hello");
        assert.deepStrictEqual(await page.evaluate(() => edits), ["q"]);
        assert.deepStrictEqual(mouse, []);
        assert(await page.evaluate(() => document.activeElement.id === "q"));
        await press(2, 1, 0);
        assert.strictEqual(await value("q"), "q hello");
        assert(!await hasDraft());
        await press(2);
        assert.strictEqual(await state.sendBrowserText("!"), false);
        assert.strictEqual(await page.evaluate(() => draft().value), "q hello!");
        assert.strictEqual(await value("q"), "q hello", "Remote drafts wait for Done or Enter");
        await click("Enter");
        await page.waitForFunction(() => edits.includes("submit"));
        await page.focus("#pw");
        await press(2);
        assert.strictEqual(await page.evaluate(() => draft().type), "password");
        await page.keyboard.type("abc");
        await page.keyboard.press("Escape");
        assert.strictEqual(await value("pw"), "");
        // Closing the keyboard resets held buttons. Sample a neutral pad before the next press.
        await sample();
        await page.focus("#n");
        await press(2);
        await click("9");
        await press(9);
        assert.strictEqual(await value("n"), "9");
        await page.focus("#notes");
        await press(2, 1);
        await click("New line");
        await click("q");
        await press(9);
        assert.strictEqual(await value("notes"), "q\nq");
        await page.evaluate(() => {
            const el = document.getElementById("rich");
            el.focus();
            getSelection().collapse(el.lastChild, 1);
        });
        await press(2, 1, 9);
        assert.strictEqual(await page.$eval("#rich", e => e.innerHTML.replace(/&nbsp;/g, " ")), "<b>before</b> qafter");
        await page.evaluate(() => {
            const root = document.getElementById("component").attachShadow({mode: "open"});
            root.appendChild(document.createElement("input")).focus();
        });
        await press(2, 1, 9);
        assert.strictEqual(await page.evaluate(() => document.activeElement.shadowRoot.activeElement.value), "q");
        await page.focus("#notes");
        await press(2, 1);
        await page.evaluate(() => window.dispatchEvent(Object.assign(new Event("gamepaddisconnected"), {gamepad: pads[1]})));
        assert(await hasDraft(), "Another controller disconnecting should not lose the owner's draft");
        await page.evaluate(() => window.dispatchEvent(new Event("blur")));
        assert(!await hasDraft());
        await press(2);
        await page.evaluate(() => window.dispatchEvent(new Event("gamepaddisconnected")));
        assert(!await hasDraft());
        assert.strictEqual(await value("notes"), "q\nq");
        await page.focus("#q");
        await page.evaluate(() => document.getElementById("q").setSelectionRange(2, 8));
        assert.strictEqual(await state.sendBrowserText("café 🐶"), false);
        assert.strictEqual(await value("q"), "q café 🐶");
        state.pendingGameLaunches = 1;
        assert(await state.sendBrowserText("busy"));
        state.pendingGameLaunches = 0;
        await page.focus("#ro");
        assert(await state.sendBrowserText("read only"));
        assert.strictEqual(await value("ro"), "");
        await page.evaluate(() => document.activeElement.blur());
        await press(2);
        await page.keyboard.type("cats & dogs");
        await Promise.all([page.waitForNavigation(), click("Go")]);
        assert.strictEqual(page.url(), "https://search.test/?q=cats%20%26%20dogs");
        await page.waitForFunction(() => samples > 1);
        await press(2);
        await page.keyboard.type("example.test/path");
        await Promise.all([page.waitForNavigation(), click("Go")]);
        assert.strictEqual(page.url(), "https://example.test/path");
        assert.deepStrictEqual(errors, []);
        console.log("Browser keyboard and remote text checks passed");
    } finally {
        await browser.close();
    }
}

module.exports = controls;
if( require.main === module ) run().catch(error => { console.error(error); process.exitCode = 1; });
