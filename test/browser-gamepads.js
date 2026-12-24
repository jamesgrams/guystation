const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

const source = fs.readFileSync(require.resolve("../src/index.js"), "utf8");
function load(context, name) {
    vm.runInContext(source.match(new RegExp("^async function " + name + "\\([^]*?^\\}", "m"))[0], context);
}

async function checkInput() {
    const actions = [], timers = [], events = {};
    const pad = {buttons: [0, 0, 0, 0], axes: [0, 0, 0, 0]};
    let focused = true, ready = false;
    const window = {addEventListener(name, listener) { events[name] = listener; }};
    window.top = window;
    const context = vm.createContext({
        window, document: {hasFocus: () => focused}, navigator: {getGamepads: () => [null, pad]},
        setTimeout: callback => timers.push(callback),
        guystationGetJoyMapping: async () => {
            if( !ready ) throw new Error("binding not ready");
            return {A: [1], "Axis X+": ["0+"], L2: [2], R: [3]};
        },
        guystationReleaseMouse: async () => actions.push(["release"]),
        guystationMouse: async (...args) => actions.push(["mouse", ...args]),
        guystationScroll: async (...args) => actions.push(["scroll", ...args]),
        guystationNavigate: async forward => actions.push(["navigate", forward]),
        guystationSwitchTab: async forward => actions.push(["tab", forward])
    });
    load(context, "startBrowserGamepadCursor");
    await assert.rejects(context.startBrowserGamepadCursor(), /binding not ready/);
    ready = true;
    await context.startBrowserGamepadCursor();
    await context.startBrowserGamepadCursor();
    async function poll() {
        assert.strictEqual(timers.length, 1);
        await timers.shift()();
    }

    pad.buttons[1] = 1;
    await poll();
    pad.axes[0] = 1;
    await poll();
    pad.buttons[1] = 0;
    await poll();
    pad.axes[0] = 0;
    pad.buttons[2] = 1;
    await poll();
    pad.buttons[3] = 1;
    await poll();
    assert.deepStrictEqual(actions.splice(0), [
        ["mouse", undefined, undefined, "left", true], ["mouse", "right", undefined],
        ["mouse", "right", undefined, "left", false], ["navigate", false], ["tab", true]
    ]);
    context.document.guystationSwitch2Active = true;
    await poll();
    pad.buttons[1] = 1;
    pad.axes[0] = 1;
    await poll();
    assert.deepStrictEqual(actions.splice(0), [["release"]]);
    context.document.guystationSwitch2Active = false;
    pad.axes[0] = 0;
    await poll();
    assert.deepStrictEqual(actions.splice(0), [["release"]]);
    focused = false;
    await events.blur();
    pad.axes[0] = 1;
    await poll();
    assert.deepStrictEqual(actions.splice(0), [["release"]]);
    focused = true;
    await context.document.guystationSetBrowserMapping({"Axis Y2+": ["0+"]});
    await poll();
    assert.deepStrictEqual(actions.splice(0), [["release"], ["scroll", undefined, "down"]]);
    await events.gamepaddisconnected();
    assert.deepStrictEqual(actions.splice(0), [["release"]]);

    context.document.guystationSwitch2Shoulders = p => (p.buttons[4] ? 1 : 0) | (p.buttons[5] ? 2 : 0);
    await context.document.guystationSetBrowserMapping({L: [4], R: [5]});
    await poll();
    pad.buttons[4] = 1;
    await poll();
    pad.buttons[5] = 1;
    await poll();
    pad.buttons[4] = 0;
    await poll();
    pad.buttons[5] = 0;
    await poll();
    assert.deepStrictEqual(actions.splice(0), [["release"]], "the Stream chord must not change tabs");
    for( const shoulder of [4, 5] ) {
        pad.buttons[shoulder] = 1;
        await poll();
        assert.deepStrictEqual(actions, []);
        pad.buttons[shoulder] = 0;
        await poll();
        assert.deepStrictEqual(actions.splice(0), [["tab", shoulder === 5]]);
    }
}

async function checkBindings() {
    const actions = {}, listeners = {}, clicks = [];
    let cursor = {x: 60, y: 30};
    let documents = 0, polls = 0, scroll;
    const page = {
        on(name, fn) { listeners[name] = fn; }, once(name, fn) { listeners[name] = fn; },
        mainFrame() { return page; }, isClosed: () => false,
        exposeFunction: async (name, fn) => {
            assert(!actions[name], "duplicate " + name);
            actions[name] = fn;
        },
        evaluateOnNewDocument: async () => { documents++; },
        evaluate: async (fn, ...args) => {
            if( args.length ) scroll = args;
            else polls++;
        }
    };
    const context = vm.createContext({
        browserGamepadBindings: new WeakMap(), browserMouseButtonOwners: new Map(), browserControlsCache: {A: [1]},
        browsePage: {evaluate() { throw new Error("scrolled an unrelated window"); }},
        robot: {
            getMousePos: () => cursor, getScreenSize: () => ({width: 64, height: 32}),
            moveMouse(x, y) { cursor = {x, y}; }, mouseToggle: (edge, button) => clicks.push([edge, button])
        },
        GAMEPAD_MOVE_CURSOR_AMOUNT: 25, moveSharingPromptFrom: async () => {},
        GAMEPAD_SCROLL_AMOUNT: 50, DOWN: "down", UP: "up", LEFT: "left", RIGHT: "right"
    });
    load(context, "startBrowserGamepadCursor");
    load(context, "addGamepadControls");
    await Promise.all([context.addGamepadControls(page), context.addGamepadControls(page)]);
    assert.strictEqual(documents, 1);
    assert.strictEqual(polls, 2);
    await actions.guystationScroll(undefined, "down");
    assert.deepStrictEqual(scroll, [0, 50]);
    await actions.guystationMouse(undefined, undefined, "left", true);
    await actions.guystationMouse("right", "down");
    assert.deepStrictEqual(cursor, {x: 63, y: 31});
    assert.deepStrictEqual(clicks, [["down", "left"]]);
    listeners.framenavigated(page.mainFrame());
    await actions.guystationMouse(undefined, undefined, "left", false);
    assert.deepStrictEqual(clicks, [["down", "left"], ["up", "left"]]);
}

Promise.all([checkInput(), checkBindings()]).catch(err => { console.error(err); process.exitCode = 1; });
