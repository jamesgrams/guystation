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
    let focused = true, ready = false, now = 0, frames = 0;
    const window = {
        addEventListener(name, listener) { events[name] = listener; },
        requestAnimationFrame(callback) { frames++; timers.push(callback); },
        scrollBy({left, top, behavior}) {
            assert.strictEqual(behavior, "instant");
            actions.push(["scroll", left, top]);
        }
    };
    window.top = window;
    const context = vm.createContext({
        window, document: {hasFocus: () => focused}, navigator: {getGamepads: () => [null, pad]},
        performance: {now: () => now}, setTimeout: callback => timers.push(callback),
        guystationGetJoyMapping: async () => {
            if( !ready ) throw new Error("binding not ready");
            return {A: [1], "Axis X+": ["0+"], L2: [2], R: [3]};
        },
        guystationReleaseMouse: async () => actions.push(["release"]),
        guystationMouse: async (...args) => actions.push(["mouse", ...args]),
        guystationNavigate: async forward => actions.push(["navigate", forward]),
        guystationSwitchTab: async forward => actions.push(["tab", forward])
    });
    load(context, "startBrowserGamepadCursor");
    await assert.rejects(context.startBrowserGamepadCursor(), /binding not ready/);
    ready = true;
    const createKeyboard = () => ({cancel() {}});
    await context.startBrowserGamepadCursor(createKeyboard);
    await context.startBrowserGamepadCursor(createKeyboard);
    async function poll(ms = 10) {
        assert.strictEqual(timers.length, 1);
        now += ms;
        await timers.shift()();
    }

    pad.buttons[1] = 1;
    await poll();
    assert.deepStrictEqual(actions.splice(0), [["mouse", 0, 0, "left", true]]);
    pad.axes[0] = 1;
    await poll();
    const [drag] = actions.splice(0);
    assert(drag[0] === "mouse" && drag[1] > 0 && drag[2] === 0, "drag to the right");
    pad.buttons[1] = 0;
    await poll();
    assert.deepStrictEqual(actions.splice(0).map(a => a.slice(3)), [["left", false]]);
    pad.axes[0] = 0;
    pad.buttons[2] = 1;
    await poll();
    pad.buttons[3] = 1;
    await poll();
    assert.deepStrictEqual(actions.splice(0), [["navigate", false], ["tab", true]]);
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
    assert.deepStrictEqual(actions.splice(0), [["release"], ["scroll", 0, 1]]);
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

    // Measure travel in pixels over equal time spans, allowing some polls to
    // accumulate a fraction of a pixel without sending a mouse event.
    async function travel(ms, step = 10, expected = "mouse") {
        for( let t = 0; t < ms; t += step ) await poll(step);
        let x = 0, y = 0;
        for( const [type, dx, dy] of actions.splice(0) ) {
            assert(type === expected && Number.isInteger(dx) && Number.isInteger(dy));
            x += dx;
            y += dy;
        }
        return [x, y];
    }
    pad.buttons.fill(0);
    pad.axes.fill(0);
    await context.document.guystationSetBrowserMapping({"Axis X+": ["2-"], "Axis Y-": ["3+"], Right: ["0"]});
    assert.deepStrictEqual(actions.splice(0), [["release"]]);
    pad.axes[2] = -0.1;
    assert.deepStrictEqual(await travel(300), [0, 0], "ignore stick drift");
    async function tilt(x, y, step) {
        pad.axes[2] = -x;
        pad.axes[3] = y;
        const distance = await travel(500, step);
        pad.axes.fill(0);
        assert.deepStrictEqual(await travel(100), [0, 0], "stop on release");
        return distance;
    }
    const [slow] = await tilt(0.35, 0);
    const [fast, vertical] = await tilt(1, 0);
    assert(slow > 0 && slow < fast / 3 && vertical === 0, "light tilt should allow fine aiming");
    assert(fast >= 480 && fast <= 550, "a full push should travel about 500px in the first half second");
    const [slowerPolling] = await tilt(1, 0, 20);
    assert(Math.abs(fast - slowerPolling) < fast * 0.1, "pointer speed should be independent of polling rate");
    const [right, up] = await tilt(1, 1);
    assert(right > 0 && up < 0 && Math.abs(Math.hypot(right, up) - fast) < fast * 0.1,
        "diagonal travel should match straight-line speed");

    pad.buttons[0] = 1;
    const [nudge] = await travel(10);
    assert(nudge > 0 && nudge <= 4, "a D-pad tap should move just a few pixels");
    const [early] = await travel(250);
    const [late] = await travel(250);
    assert(late > early, "holding a D-pad direction should accelerate");
    pad.buttons[0] = 0;
    assert.deepStrictEqual(await travel(50), [0, 0]);
    pad.buttons[0] = 1;
    assert.deepStrictEqual(await travel(10), [nudge, 0], "release resets D-pad acceleration");

    pad.buttons[0] = 0;
    await context.document.guystationSetBrowserMapping({"Axis X2-": ["2-"], "Axis Y2+": ["3+"], "Axis Y2-": ["3-"]});
    assert.deepStrictEqual(actions.splice(0), [["release"]]);
    pad.axes[3] = 0.1;
    assert.deepStrictEqual(await travel(200), [0, 0], "small stick drift should not scroll");
    pad.axes[3] = 0.35;
    const before = frames;
    const [sideways, fine] = await travel(480, 16, "scroll");
    assert.strictEqual(frames - before, 30, "active scrolling should follow display frames");
    assert.strictEqual(sideways, 0);
    pad.axes[3] = 1;
    const [, full] = await travel(480, 16, "scroll");
    assert(fine > 0 && fine < full / 3, "light stick tilt scrolls more slowly");
    pad.axes[3] = -1;
    assert.deepStrictEqual(await travel(16, 16, "scroll"), [0, -1], "reversing starts with a small step");
    pad.axes[3] = 0;
    pad.axes[2] = -1;
    const [horizontal, verticalScroll] = await travel(480, 16, "scroll");
    assert(horizontal < 0 && verticalScroll === 0);
    pad.axes.fill(0);
    assert.deepStrictEqual(await travel(160, 16, "scroll"), [0, 0], "no scrolling after release");
}

async function checkBindings() {
    const actions = {}, listeners = {}, clicks = [];
    let cursor = {x: 60, y: 30};
    let documents = 0, polls = 0;
    const page = {
        on(name, fn) { listeners[name] = fn; }, once(name, fn) { listeners[name] = fn; },
        mainFrame() { return page; }, isClosed: () => false,
        exposeFunction: async (name, fn) => {
            assert(!actions[name], "duplicate " + name);
            actions[name] = fn;
        },
        evaluateOnNewDocument: async () => { documents++; },
        evaluate: async () => { polls++; }
    };
    const context = vm.createContext({
        browserGamepadScript: "cursor", browserGamepadBindings: new WeakMap(), browserMouseButtonOwners: new Map(), browserControlsCache: {A: [1]},
        robot: {
            getMousePos: () => cursor, getScreenSize: () => ({width: 64, height: 32}),
            moveMouse(x, y) { cursor = {x, y}; }, mouseToggle: (edge, button) => clicks.push([edge, button])
        },
        moveSharingPromptFrom: async () => {},
        DOWN: "down", UP: "up", LEFT: "left", RIGHT: "right"
    });
    load(context, "startBrowserGamepadCursor");
    load(context, "addGamepadControls");
    await Promise.all([context.addGamepadControls(page), context.addGamepadControls(page)]);
    assert.strictEqual(documents, 1);
    assert.strictEqual(polls, 2);
    await actions.guystationMouse("right", "down");
    assert.deepStrictEqual(cursor, {x: 60, y: 30});
    await actions.guystationMouse(0, 0, "left", true);
    await actions.guystationMouse(-2, -1);
    assert.deepStrictEqual(cursor, {x: 58, y: 29});
    await actions.guystationMouse(10, 10);
    assert.deepStrictEqual(cursor, {x: 63, y: 31});
    assert.deepStrictEqual(clicks, [["down", "left"]]);
    listeners.framenavigated(page.mainFrame());
    await actions.guystationMouse(0, 0, "left", false);
    assert.deepStrictEqual(clicks, [["down", "left"], ["up", "left"]]);
}

Promise.all([checkInput(), checkBindings()]).catch(err => { console.error(err); process.exitCode = 1; });
