"use strict";

const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const {EventEmitter} = require("events");
const source = fs.readFileSync(require.resolve("../src/index.js"), "utf8");

async function run() {
    const pages = [], focus = [];
    let ready = true, fail = false;
    const state = vm.createContext({
        console, URL, BROWSER: "browser", SEPARATOR: "/", stoppingGuystation: false, requestLocked: false,
        pendingGameLaunches: 0, currentSystem: null, currentEmulator: null, currentGame: null, currentGameStart: null,
        currentParentsString: null, browsePage: null, youtubeCastPage: null, fullscreenPip: false, pipVideo: null,
        dedicatedMenuWindow: true, systemsDict: {browser: {}}, shadowLaunch: {conflict: () => false},
        players: {current: {blocked: []}}, youtubeDial: {enabled: () => true},
        menuPage: {evaluate: async () => ready, isClosed: () => false}, menuPageIsActive: async () => true,
        syncMenuInput: () => focus.push(state.pendingGameLaunches), addGamepadControls: async () => {},
        applyBrowserWindowMode: async () => {}, toggleSoundCardProfile() {}, startLaunchCover() {}, stopLaunchCover() {},
        startUpdatePlaytime() {}, updateMute() {}, closePage: page => page.close(), browser: {},
        createStationPage() {
            const page = Object.assign(new EventEmitter(), {
                setUserAgent: ua => { page.ua = ua; },
                bringToFront() {}, url: () => page.address, isClosed: () => !!page.closed,
                close() { page.closed = true; page.emit("close"); },
                async goto(url) {
                    page.address = url;
                    return {ok: () => !fail};
                }
            });
            pages.push(page);
            return page;
        }
    });
    for (const name of ["launchBrowseTab", "startBrowserSession", "youtubeCastRunning", "navigateYoutubeCast",
        "launchYoutubeCast", "stopYoutubeCast"]) {
        vm.runInContext(source.match(new RegExp("^(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], state);
    }
    for (const key of ["requestLocked", "currentEmulator", "pendingGameLaunches", "pipVideo", "fullscreenPip", "browsePage"]) {
        const before = state[key];
        state[key] = true;
        assert.strictEqual(await state.launchYoutubeCast(""), false);
        state[key] = before;
    }
    state.players.current.blocked.push("browser");
    assert.strictEqual(await state.launchYoutubeCast(""), false);
    state.players.current.blocked.pop();
    ready = false;
    assert.strictEqual(await state.launchYoutubeCast(""), false);
    ready = true;
    assert.strictEqual(pages.length, 0);
    assert.strictEqual(await state.launchYoutubeCast("abc-123"), true);
    const [page] = pages;
    assert(page.ua.includes("SMART-TV"));
    assert.strictEqual(page.address, "https://www.youtube.com/tv?theme=cl&pairingCode=abc-123");
    assert.strictEqual(state.currentSystem, "browser");
    assert.strictEqual(state.currentGame, null);
    assert.strictEqual(state.youtubeCastRunning(), true);
    assert.deepStrictEqual(focus, [1, 0]);
    assert.strictEqual(await state.launchYoutubeCast("def-456"), true);
    assert.strictEqual(pages.length, 1);
    assert.strictEqual(new URL(page.url()).searchParams.get("pairingCode"), "def-456");

    // A regular Browser tab can never be hijacked or closed by a Cast request.
    const address = page.address;
    page.address = "https://example.org/";
    assert.strictEqual(await state.launchYoutubeCast(""), false);
    assert.strictEqual(await state.stopYoutubeCast(), false);
    page.address = address;
    assert.strictEqual(await state.stopYoutubeCast(), true);
    assert.strictEqual(state.youtubeCastRunning(), false);
    assert.strictEqual(state.youtubeCastPage, null);
    state.currentSystem = state.currentEmulator = state.browsePage = null;
    fail = true;
    assert.strictEqual(await state.launchYoutubeCast(""), false);
    assert(pages[1].closed && !state.requestLocked && !state.currentEmulator && !state.pendingGameLaunches);
    console.log("YouTube TV launch, pairing, busy guards, tab ownership and cleanup passed.");
}
run().catch(err => { console.error(err); process.exitCode = 1; });
