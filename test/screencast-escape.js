"use strict";

const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const execFile = require("util").promisify(require("child_process").execFile);
const puppeteer = require("puppeteer");
const ScreencastInputQueue = require("../src/lib/screencast-input");

async function run() {
    const code = fs.readFileSync(require.resolve("../src/index.js"), "utf8");
    const appWindow = process.env.GS_TEST_APP_WINDOW === "1";
    const options = {
        executablePath: process.env.CHROME_BIN || (fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : puppeteer.executablePath()),
        headless: !appWindow, defaultViewport: null,
        ignoreDefaultArgs: appWindow ? ["about:blank"] : [],
        args: ["--no-sandbox", "--no-proxy-server", ...(appWindow ? ["--app=about:blank", "--start-fullscreen"] : [])]
    };
    const reserveMenuEscape = vm.runInNewContext("(" + code.match(/^function reserveMenuEscape\([^]*?^\}/m)[0] + ")", {puppeteer});
    reserveMenuEscape(options);
    const browser = await puppeteer.launch(options);
    try {
        const page = (await browser.pages())[0] || await browser.newPage();
        await page.setRequestInterception(true);
        page.on("request", req => req.respond({contentType: "text/html",
            body: '<button id="quit-game">Quit</button><button id="full">Fullscreen</button>'}));
        await page.goto("http://guystation.invalid/");
        await page.addScriptTag({path: require.resolve("../assets/index.js")});
        await page.bringToFront();
        await page.evaluate(() => {
            window.quitCount = window.snapCount = 0;
            goToPlayingGame = () => snapCount++;
            document.querySelector("#quit-game").onclick = () => quitCount++;
            document.querySelector("#full").onclick = () => document.documentElement.requestFullscreen();
            enableControls();
        });
        const session = await page.target().createCDPSession();
        const mode = async () => (await session.send("Browser.getWindowForTarget")).bounds.windowState;
        const disabled = args => args.filter(arg => arg.startsWith("--disable-features="));
        const switches = disabled(browser.process().spawnargs);
        assert.strictEqual(switches.length, 1);
        assert(switches[0].includes("PressAndHoldEscToExitBrowserFullscreen"));
        for (const original of disabled(puppeteer.defaultArgs())) assert(switches[0].startsWith(original + ","));
        if (appWindow) {
            await page.waitForFunction(() => matchMedia("(display-mode: fullscreen)").matches, {timeout: 5000});
            assert.strictEqual(await mode(), "fullscreen");
            // DOM and DevTools key events bypass Chrome's browser-level hold timer.
            // Run this test in Xvfb and target only this test browser's focused window.
            await page.waitForFunction(() => document.hasFocus(), {timeout: 5000});
            // Chrome can swallow the first press during its fullscreen transition.
            await page.waitFor(1000);
            const xid = (await execFile("xdotool", ["getactivewindow"])).stdout.trim();
            assert.strictEqual(Number((await execFile("xdotool", ["getwindowpid", xid])).stdout), browser.process().pid);
            await execFile("xdotool", ["keydown", "--window", xid, "Escape", "sleep", "2.9",
                "keyup", "--window", xid, "Escape"]);
            await page.waitForFunction(() => quitCount === 1 && escapeDown === null, {timeout: 1500});
            assert.strictEqual(await mode(), "fullscreen", "holding Home should quit once and keep the menu fullscreen");
            await page.evaluate(() => { quitCount = snapCount = 0; keysTime = {}; });
        } else {
            await page.click("#full");
            await page.waitForFunction(() => !!document.fullscreenElement);
        }
        const native = [], errors = [];
        let homes = 0, mapped = false;
        const host = vm.createContext({
            menuPage: page, currentEmulator: null, fullscreenPip: false, hookLocked: false,
            SYSTEM_DOS: "dos", SYSTEM_PC: "pc", MEDIA: "media", currentSystem: null, currentGameStart: null, recordCurrentPlaytime: null,
            BROWSER: "browser", browsePage: null, LOCALHOST: "localhost", IP: "192.0.2.24", PORT: 8080, URL,
            ESCAPE_DOUBLE_TAP_MS: 500, escapeTaps: new Map(), localEscapeSource: Symbol("keyboard"),
            localEscapeDown: false, sendingGameEscape: false, screencastGameEscapes: new Set(), setTimeout,
            screencastKeyboardWrite: Promise.resolve(), screencastMenuEscapes: new Set(),
            screencastInputQueues: new Map(), ScreencastInputQueue,
            screencastModifierKeycodes: {}, headlessSession: false, XKB_MODIFIERS: {},
            x11InputNames: require("../src/lib/x11map").inputNames, process,
            execFile: async (program, args) => native.push([program, ...args]),
            goHome: async () => { homes++; }, switch2Stream: {consumesMappedEscape: async () => mapped},
            console: {error: err => errors.push(err)}
        });
        for (const name of ["gameHasInput", "gameUsesEscape", "doubleGameEscape", "localEscape", "activeGameWindow", "sendGameEscape", "homeFromEscape",
            "performScreencastButtons", "queueScreencastKeys", "screencastEscape",
            "writeScreencastKeys", "queueScreencastEvent", "endScreencastInput"]) {
            vm.runInContext(code.match(new RegExp("^(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], host);
        }
        async function press(down, keys = [27], viewer = "one") {
            await host.performScreencastButtons(keys, down, undefined, undefined, viewer);
            await host.screencastKeyboardWrite;
        }
        const counts = () => page.evaluate(() => [snapCount, quitCount, escapeDown !== null]);
        await press(true, [27, 65]);
        await press(false, [27, 65]);
        await press(true);
        await press(false);
        assert.deepStrictEqual(await counts(), [2, 1, false], "menu double tap");
        assert.deepStrictEqual(native.splice(0), [["xdotool", "keydown", "--delay", "0", "a"],
            ["xdotool", "keyup", "--delay", "0", "a"]]);
        await page.evaluate(() => { QUIT_TIME = 100; keysTime = {}; });
        await press(true);
        await page.waitForFunction(() => quitCount === 2, {timeout: 2000});
        await press(false);
        await page.evaluate(() => { keysTime = {}; QUIT_TIME = 2500; });
        await press(true);
        await press(true, [27], "two");
        await press(false);
        assert.deepStrictEqual(await counts(), [4, 2, true], "other viewer is still holding Escape");
        await page.evaluate(() => { disableMenuControls = true; });
        host.endScreencastInput("two");
        await host.screencastKeyboardWrite;
        assert.deepStrictEqual(await counts(), [4, 2, false], "disconnect after a dialog opened");
        await page.evaluate(() => { disableMenuControls = false; keysTime = {}; });
        // Disconnect before the asynchronous keydown has completed.
        await host.performScreencastButtons([27], true, 0, 100, "three");
        host.endScreencastInput("three");
        await host.screencastKeyboardWrite;
        await host.screencastKeyboardWrite;
        assert.deepStrictEqual(await counts(), [5, 2, false]);
        host.currentEmulator = true;
        await page.evaluate(() => { window.isRemoteMediaActive = () => true; });
        await press(true);
        await press(false);
        assert.strictEqual(homes, 1, "server media returns Home");
        await page.evaluate(() => { window.isRemoteMediaActive = () => false; });
        host.currentSystem = "dos";
        host.currentEmulator = {menuRequested: false};
        await press(true);
        await press(true);
        assert.strictEqual(homes, 1, "one tap or a held key during startup cannot take over the menu");
        await press(false);
        await press(true);
        await press(false);
        assert.strictEqual(homes, 2, "two taps during DOSBox startup still return Home");
        host.currentSystem = "nes";
        host.currentEmulator = {menuRequested: false};
        await page.evaluate(() => { window.isRemoteMediaActive = () => false; document.hasFocus = () => true; });
        await press(true);
        await press(false);
        assert.strictEqual(homes, 3, "the game returns Home even if Chrome claims focus");
        await page.evaluate(() => { document.hasFocus = () => false; });
        mapped = true;
        await press(true);
        await press(false);
        assert.strictEqual(homes, 3, "Switch 2 Home is consumed by the stream");
        mapped = false;
        host.currentEmulator = null;
        host.fullscreenPip = true;
        await press(true);
        await press(false);
        assert.strictEqual(homes, 4, "fullscreen PiP returns Home");
        assert.deepStrictEqual(await counts(), [5, 2, false], "gameplay never arms the menu quit timer");
        assert.deepStrictEqual(errors, []);
        assert.deepStrictEqual(native, [], "no native Escape down or up");

        host.fullscreenPip = false;
        host.currentGameStart = 1;
        host.currentSystem = "browser";
        host.currentEmulator = true;
        for (const site of ["http://localhost/assets/stream.html?camera=1", "https://example.test/"]) {
            host.browsePage = {isClosed: () => false, url: () => site};
            const before = homes;
            await press(true);
            await press(false);
            assert.strictEqual(homes, before + 1, "one Escape returns Home from Browser, including Stream");
            assert.deepStrictEqual(native, [], "Escape must not exit the host's fullscreen browser");
        }
        let target = "123";
        host.fs = {promises: {readFile: async () => "GUYSTATION_GAME_WINDOW=fixture\0"}};
        host.execFile = async (program, args) => {
            assert.strictEqual(program, "xdotool");
            if (args[0] === "getactivewindow") return {stdout: target + "\n"};
            if (args[0] === "getwindowpid") return {stdout: host.currentSystem === "pc" ? "99" : "42"};
            native.push(Array.from(args));
            // An XTest press on a focused window reaches the local keyboard hook too.
            await host.localEscape(true);
            await host.localEscape(false);
        };
        for (const system of ["dos", "pc", "steam"]) {
            host.currentSystem = system;
            host.currentEmulator = {pid: 42, windowEnv: {GUYSTATION_GAME_WINDOW: "fixture"}, ownsWindow: async id => id === "123"};
            const before = homes;
            await press(true);
            await press(true);
            await press(false);
            assert.strictEqual(homes, before);
            assert.deepStrictEqual(native.splice(0), [["keydown", "--window", "123", "--delay", "0", "Escape",
                "sleep", "0.04", "keyup", "--delay", "0", "Escape"]], "a dialog can close before keyup");
            await press(true, [27], "two");
            await press(false, [27], "two");
            assert.strictEqual(homes, before, "each viewer must double tap independently");
            assert.strictEqual(native.splice(0).length, 1);
            await press(true);
            await press(false);
            assert.strictEqual(homes, before + 1);
            assert.deepStrictEqual(native, [], "the second tap only returns Home");
            await host.localEscape(true);
            await host.localEscape(true);
            host.sendingGameEscape = true;
            await host.localEscape(false);
            host.sendingGameEscape = false;
            assert.strictEqual(homes, before + 1, "held local key does not count as two taps");
            await host.localEscape(true);
            await host.localEscape(false);
            assert.strictEqual(homes, before + 2, "a local release still counts during a remote tap");
        }
        // A window belonging to Chrome or a different application must never receive a native Escape.
        target = "987";
        const before = homes;
        await press(true);
        await press(false);
        host.recordCurrentPlaytime = () => {};
        await press(true);
        await press(false);
        assert.strictEqual(homes, before, "a new play session cannot complete a previous tap");
        assert.deepStrictEqual(native, []);
        host.currentSystem = "nes";
        await host.localEscape(true);
        await host.localEscape(false);
        assert.strictEqual(homes, before + 1, "other emulators still use one press");
        assert.deepStrictEqual(await counts(), [5, 2, false]);
        assert.deepStrictEqual(errors, []);
        if (appWindow) assert.strictEqual(await mode(), "fullscreen");
        else assert(await page.evaluate(() => !!document.fullscreenElement));
    } finally {
        await browser.close();
    }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
