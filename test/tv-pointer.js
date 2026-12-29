"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const {navigationKeys, remotePointerWindow} = require("../src/lib/tv-remotes");

// xdotool can report either the active client or its reparenting WM's frame.
// A different frame and the title bar are both outside the selected target.
async function hitTesting() {
    const run = (window, x = 353, y = 279) => async command => ({stdout: command === "xdotool" ?
        "WINDOW=456\nX=150\nY=220\nWIDTH=380\nHEIGHT=200\nSCREEN=0\nX=" + x + "\nY=" + y + "\nSCREEN=0\nWINDOW=" + window + "\n" :
        "  Parent window id: 0x123 (has no name)\n  Absolute upper-left X:  150\n  Absolute upper-left Y:  220\n" +
        "  Relative upper-left X: 1\n  Relative upper-left Y: 22\n  Width: 380\n  Height: 200\n"});
    assert.strictEqual(await remotePointerWindow(353, 279, run(456)), "456");
    assert.strictEqual(await remotePointerWindow(353, 279, run(291)), "456");
    assert.strictEqual(await remotePointerWindow(353, 279, run(290)), undefined);
    assert.strictEqual(await remotePointerWindow(353, 219, run(291, 353, 219)), undefined);
    assert.strictEqual(await remotePointerWindow(354, 279, run(456)), undefined);
    assert.strictEqual(await remotePointerWindow(353, 279, async () => ({stdout: ""})), undefined);
}

// Use the production target resolver, without loading the desktop server,
// opening a display, launching any emulator or issuing real mouse events.
async function controls() {
    let destination = "menu", width = 960, height = 540, pos = {x: 100, y: 40};
    const buttons = [], moves = [];
    const menu = {isClosed: () => false, focused: true,
        evaluate: async (fn, action) => action === "status" ? {target: destination} : menu.focused};
    const tab = {focused: true, evaluate: async () => tab.focused};
    const pip = {focused: true, evaluate: async () => pip.focused};
    let focus = 457, checks = 0, hit = "456", onHit;
    const robot = {
        getMousePos: () => ({...pos}), getScreenSize: () => ({width, height}),
        moveMouse(x, y) { pos = {x, y}; moves.push(pos); },
        moveRelativePointer(id, x, y) {
            if( id !== focus ) return false;
            this.moveMouse(x, y);
            return true;
        },
        mouseToggle(state, button) { buttons.push([state, button]); }
    };
    const host = vm.createContext({
        menuPage: menu, currentSystem: null, currentEmulator: null, currentGameStart: null, currentGame: null,
        MEDIA: "media", BROWSER: "browser", pendingGameLaunches: 0, fullscreenPip: false, pipPage: pip,
        navigationKeys, UP: "up", DOWN: "down", robot, browseTabs: async () => [tab],
        isActivePage: async page => page.focused,
        activeGameWindow: async (session, child) => { checks++; return child ? "457" : "456"; },
        remotePointerWindow: async () => { if( onHit ) onHit(); return hit; }
    });
    const source = fs.readFileSync(path.join(__dirname, "../src/index.js"), "utf8");
    for( const name of ["sendMediaCommand", "isBrowserOrClone", "gameHasInput"] ) {
        vm.runInContext(source.match(new RegExp("^(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], host);
    }
    const send = (target, dx = 0, dy = 0, click, cancelled) =>
        host.sendMediaCommand("pointer", {dx, dy, click}, target, cancelled);
    await assert.rejects(send(), /changed/);
    await assert.rejects(send("media", 10), /changed/);
    await assert.rejects(send("menu", 10, 0, "left", () => true), /changed/);
    menu.focused = false;
    await assert.rejects(send("menu", 10), /front/);
    menu.focused = true;
    destination = null;
    await assert.rejects(send("menu", 10), /changed/);
    assert.deepStrictEqual(moves, []);
    destination = "menu";
    assert((await send("menu", 40, -6)).sent);
    assert.deepStrictEqual(pos, {x: 120, y: 37});
    width = 3840; height = 2160;
    destination = "media";
    assert((await send("media", -384, 8, "right")).sent);
    assert.deepStrictEqual(pos, {x: 0, y: 53});
    assert.deepStrictEqual(buttons.splice(0), [["down", "right"], ["up", "right"]]);
    hit = undefined;
    await assert.rejects(send("media", 0, 0, "left"), /front/);
    hit = "456";
    onHit = () => { destination = "menu"; };
    await assert.rejects(send("media", 0, 0, "left"), /changed/);
    onHit = () => { pos.x++; };
    await assert.rejects(send("menu", 0, 0, "left"), /front/);
    onHit = undefined;
    assert.deepStrictEqual(buttons, []);

    Object.assign(host, {currentEmulator: true, currentSystem: "browser", currentGameStart: 15});
    await assert.rejects(send("browser:14", 0, 0, "left"), /changed/);
    tab.focused = false;
    await assert.rejects(send("browser:15", 10), /front/);
    tab.focused = true;
    pos = {x: width - 5, y: height - 2};
    assert((await send("browser:15", 8, 20)).sent);
    assert.deepStrictEqual(pos, {x: width - 1, y: height - 1});
    host.fullscreenPip = true;
    await assert.rejects(send("browser:15", 10), /changed/);
    assert((await send("pip", 0, 0, "left")).sent);
    assert.deepStrictEqual(buttons.splice(0), [["down", "left"], ["up", "left"]]);
    host.fullscreenPip = false;
    onHit = () => { host.currentGameStart++; };
    await assert.rejects(send("browser:15", 0, 0, "left"), /changed/);
    onHit = undefined;
    host.pendingGameLaunches = 1;
    await assert.rejects(send("browser:16", 10), /changed/);
    host.pendingGameLaunches = 0;

    Object.assign(host, {currentEmulator: {pid: 123}, currentSystem: "nes", currentGameStart: 30});
    await assert.rejects(send("game:29", 0, 0, "left"), /changed/);
    assert((await send("game:30", -5, -10)).sent);
    assert((await send("game:30", -10, -5)).sent);
    assert.strictEqual(checks, 1, "Motion should reuse the X11 helper's live focus check");
    assert.deepStrictEqual(pos, {x: width - 31, y: height - 31});
    focus = 458;
    await assert.rejects(send("game:30", -4, 3, "left"), /front/);
    focus = 457;
    hit = "900";
    await assert.rejects(send("game:30", 0, 0, "left"), /front/);
    assert.deepStrictEqual(buttons, []);
    hit = "456";
    assert((await send("game:30", 0, 0, "left")).sent);
    assert.deepStrictEqual(buttons, [["down", "left"], ["up", "left"]]);
}

hitTesting().then(controls).then(() => console.log("Media remote pointer checks passed")).catch(error => {
    console.error(error);
    process.exitCode = 1;
});
