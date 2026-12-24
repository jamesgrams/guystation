"use strict";

const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const source = fs.readFileSync(require.resolve("../assets/switch2-stream"), "utf8");
const settle = () => new Promise(resolve => setImmediate(resolve));

function target() {
    const handlers = {};
    return {
        addEventListener(name, handler) { handlers[name] = handler; },
        emit(name, event) { if( handlers[name] ) handlers[name](event); }
    };
}

function load(hostname = "localhost") {
    const window = target(), document = Object.assign(target(), {hidden: false});
    const calls = [], pads = [], timers = new Map();
    let timerId = 0, clock = 0;
    const api = {
        capacity: async () => ({capacity: 1}),
        start: async () => ({token: "first", status: "pairing"}),
        state: async () => ({status: "connected"}),
        stop: async () => ({})
    };
    const page = vm.createContext({
        location: {hostname}, window, document, navigator: {getGamepads: () => pads},
        crypto: {getRandomValues: require("crypto").randomFillSync},
        streamCaptureReady: Promise.resolve(),
        performance: {now: () => clock},
        setTimeout(callback) { timers.set(++timerId, callback); return timerId; },
        clearTimeout(id) { timers.delete(id); },
        async fetch(path, options) {
            const action = path.slice(path.lastIndexOf("/") + 1);
            const body = JSON.parse(options.body);
            calls.push({action, body, keepalive: options.keepalive});
            return {ok: true, json: () => api[action](body)};
        }
    });
    vm.runInContext(source, page);
    return {
        api, window, document, page, calls, pads, timers,
        count(action) { return calls.filter(call => call.action === action).length; },
        lastState() { return calls.filter(call => call.action === "state").pop().body; },
        async tick(ms = 16) {
            clock += ms;
            assert.strictEqual(timers.size, 1, "one polling loop");
            const [[id, frame]] = timers;
            timers.delete(id);
            frame();
            await settle();
        }
    };
}

function pad(id, mapping = "standard", index = 0) {
    return {id, mapping, index, connected: true, buttons: Array(17).fill(0), axes: [0,0,0,0]};
}

function setGrip(pad, value) {
    pad.buttons[4] = pad.buttons[5] = value;
}

function pressedButtons(state) {
    return state.buttons.map((pressed, index) => pressed ? index : -1).filter(index => index >= 0);
}

async function multiplayer() {
    const ui = load();
    ui.api.capacity = async () => ({capacity: 2});
    ui.api.start = async ({pad}) => ({token: "slot" + pad, status: "pairing"});
    const first = pad("Nintendo Wii Remote Pro Controller", "", 1);
    const second = pad(first.id, "", 5);
    ui.pads[1] = first;
    ui.pads[5] = second;
    await ui.tick();
    await ui.tick();
    await ui.tick();
    const starts = ui.calls.filter(c => c.action === "start").map(c => c.body);
    assert.strictEqual(starts.length, 2, "advertise both attached pads before either joins");
    assert.match(starts[0].owner, /^[0-9a-f]{32}$/);
    assert.strictEqual(starts[0].owner, starts[1].owner);
    assert.notStrictEqual(starts[0].pad, starts[1].pad);
    const states = token => ui.calls.filter(c => c.action === "state" && c.body.token === token).map(c => c.body);
    assert(!ui.document.guystationSwitch2Active);
    assert(ui.calls.filter(c => c.action === "state").every(c => !c.body.joined && !c.body.buttons.some(Boolean)));

    // Identical product names and sparse browser indices are common with two Wii U pads.
    // The second pad to enumerate is the first to ask for a player.
    setGrip(second, 1);
    await ui.tick();
    setGrip(second, 0);
    setGrip(first, 1);
    await ui.tick();
    setGrip(first, 0);
    await ui.tick();
    second.buttons[0] = 1;
    first.buttons[1] = 1;
    first.axes[0] = -0.75;
    second.axes[0] = 0.25;
    await ui.tick();
    function check(token, button, axis) {
        const reports = states(token);
        const latest = reports[reports.length - 1];
        assert(latest.joined);
        assert.deepStrictEqual(pressedButtons(latest), [button]);
        assert.strictEqual(latest.axes[0], axis);
    }
    check("slot0", 0, 0.25);
    check("slot1", 1, -0.75);
    ui.pads[5] = null;
    ui.window.emit("gamepaddisconnected", {gamepad: second});
    await ui.tick(250);
    assert.deepStrictEqual(ui.calls.filter(c => c.action === "stop").map(c => c.body.token), ["slot0"]);
    assert(ui.document.guystationSwitch2Active, "remaining pad stays joined");
    check("slot1", 1, -0.75);
    ui.window.emit("pagehide");
    assert.deepStrictEqual(ui.calls.filter(c => c.action === "stop").map(c => c.body.token), ["slot0", "slot1"]);
}

async function main() {
    await multiplayer();
    const remote = load("10.0.0.2");
    assert.strictEqual(remote.timers.size, 0);
    assert.strictEqual(remote.document.guystationSwitch2Shoulders, undefined);
    const ui = load();
    const rawWii = pad("Nintendo (Vendor: 057e Product: 0330)", "");
    rawWii.buttons[2] = rawWii.buttons[10] = rawWii.buttons[14] = 1;
    let buttons = ui.page.switch2PadState(rawWii).buttons;
    assert(buttons[3] && buttons[16] && buttons[13] && !buttons[2]);
    const rawVirtual = pad("GuyStation Gamepad", "", 1);
    for( const [raw, position] of [[0, 1], [1, 0], [2, 3], [3, 2]] ) {
        rawVirtual.buttons[raw] = 1;
        assert.deepStrictEqual(Array.from(pressedButtons(ui.page.switch2PadState(rawVirtual))), [position]);
        rawVirtual.buttons[raw] = 0;
        assert(ui.page.switch2PadState(rawVirtual).buttons.every(b => !b));
    }
    rawVirtual.buttons[2] = rawVirtual.buttons[11] = rawVirtual.buttons[16] = 1;
    buttons = ui.page.switch2PadState(rawVirtual).buttons;
    assert(buttons[3] && buttons[10] && buttons[15]);
    const unsupported = pad("Unknown", "", 2);
    setGrip(unsupported, 1);
    assert.strictEqual(ui.page.switch2PadState(unsupported), null);
    assert.strictEqual(ui.document.guystationSwitch2Shoulders(unsupported), null);
    assert.strictEqual(ui.document.guystationSwitch2Shoulders(rawWii), 0);
    ui.pads.push(rawWii, rawVirtual, unsupported);
    rawWii.buttons[4] = {pressed: true};
    rawVirtual.buttons[5] = 1;
    assert.strictEqual(ui.document.guystationSwitch2Shoulders(rawWii), 1);
    assert.strictEqual(ui.document.guystationSwitch2Shoulders(rawVirtual), 2);
    await ui.tick();
    assert.strictEqual(ui.count("capacity"), 1);
    assert(!ui.document.guystationSwitch2Active); // shoulders on different pads never combine

    rawVirtual.buttons[4] = 1;
    rawVirtual.axes[0] = 0.75;
    assert.strictEqual(ui.document.guystationSwitch2Shoulders(rawVirtual), 3);
    await ui.tick();
    await ui.tick();
    assert.strictEqual(ui.document.guystationSwitch2Active, true);
    assert.strictEqual(ui.count("start"), 1);
    assert.deepStrictEqual(pressedButtons(ui.lastState()), [4, 5]);
    assert.deepStrictEqual(ui.lastState().axes, [0, 0, 0, 0]);
    await ui.tick(250);
    assert(!ui.lastState().buttons[3]); // grip remains held when the console accepts it
    setGrip(rawWii, 1);
    rawVirtual.buttons.fill(0);
    await ui.tick();
    rawVirtual.buttons[16] = 1;
    await ui.tick();
    assert.strictEqual(ui.lastState().axes[0], 0.75);
    assert(ui.lastState().buttons[15]);
    const held = ui.lastState();
    await ui.tick(250);
    assert.deepStrictEqual(ui.lastState(), held);

    // A slow request must preserve quick button presses and releases in order.
    let acknowledge;
    ui.api.state = () => new Promise(resolve => { acknowledge = resolve; });
    rawVirtual.buttons[0] = 1;
    await ui.tick();
    const sent = ui.count("state");
    rawVirtual.buttons[1] = 1;
    await ui.tick();
    rawVirtual.buttons.fill(0);
    await ui.tick();
    assert.strictEqual(ui.count("state"), sent);
    ui.api.state = async () => ({status: "connected"});
    acknowledge({status: "connected"});
    await settle();
    const edges = ui.calls.filter(call => call.action === "state").slice(-3);
    assert.deepStrictEqual(edges.map(c => c.body.buttons.slice(0, 2)), [[false,true], [true,true], [false,false]]);
    assert.strictEqual(ui.count("start"), 1);

    // Another controller cannot take over the session when the selected pad leaves.
    ui.pads[1] = null;
    ui.window.emit("gamepaddisconnected", {gamepad: rawVirtual});
    assert.strictEqual(ui.document.guystationSwitch2Active, false);
    assert.deepStrictEqual(ui.calls[ui.calls.length - 1], {action: "stop", body: {token: "first"}, keepalive: true});
    await ui.tick();
    assert.strictEqual(ui.count("start"), 2); // remaining pad now has an advertisement
    assert(!ui.document.guystationSwitch2Active); // an old grip cannot take over a new slot

    const retry = load();
    const controller = pad("Pro");
    retry.pads.push(controller);
    retry.api.start = async () => { throw new Error("Could not start"); };
    setGrip(controller, 1);
    await retry.tick();
    await retry.tick(500);
    await retry.tick();
    assert.strictEqual(retry.count("start"), 1);
    assert.strictEqual(retry.document.guystationSwitch2Active, false);
    retry.api.start = async () => ({token: "new", status: "registering"});
    controller.buttons[4] = 0;
    await retry.tick();
    controller.buttons[4] = 1;
    await retry.tick();
    assert.strictEqual(retry.count("start"), 2);
    await retry.tick();
    retry.document.hidden = true;
    retry.document.emit("visibilitychange");
    retry.window.emit("pagehide");
    assert.strictEqual(retry.count("stop"), 1);
    assert.strictEqual(retry.timers.size, 0);
    retry.document.hidden = false;
    retry.document.emit("visibilitychange");
    assert.strictEqual(retry.timers.size, 0);
    retry.window.emit("pageshow");
    retry.document.emit("visibilitychange");
    await retry.tick();
    assert.strictEqual(retry.count("start"), 3); // advertisement resumes, held grip does not rejoin
    assert(!retry.document.guystationSwitch2Active);

    // Navigation during a start request must still release the late token.
    const pending = load();
    let accept;
    pending.api.start = () => new Promise(resolve => { accept = resolve; });
    pending.pads.push(controller);
    await pending.tick();
    await pending.tick();
    pending.window.emit("blur");
    accept({token: "late", status: "pairing"});
    await settle();
    assert.deepStrictEqual(pending.calls.map(c => c.action), ["capacity", "start", "stop"]);
    assert.strictEqual(pending.calls[2].body.token, "late");
    assert.strictEqual(pending.timers.size, 0);
    assert.strictEqual(pending.count("start"), 1);

    // A quick grip can finish before either the capture card or console is ready.
    const quick = load();
    const quickPad = pad("Quick");
    let captured, bridgeStatus = "registering";
    quick.page.streamCaptureReady = new Promise(resolve => { captured = resolve; });
    quick.api.state = async () => ({status: bridgeStatus});
    quick.pads.push(quickPad);
    setGrip(quickPad, 1);
    quickPad.buttons[0] = 1;
    quickPad.axes[1] = -0.5;
    await quick.tick();
    setGrip(quickPad, 0);
    await quick.tick(100);
    assert.strictEqual(quick.count("start"), 0);
    captured();
    await settle();
    await quick.tick();
    const gripReport = quick.lastState();
    assert.deepStrictEqual(pressedButtons(gripReport), [4, 5]);
    assert.deepStrictEqual(gripReport.axes, [0, 0, 0, 0]);
    await quick.tick(1000);
    assert.deepStrictEqual(quick.lastState(), gripReport);
    bridgeStatus = "connected";
    await quick.tick(250);
    await quick.tick();
    assert(quick.lastState().buttons.every(b => !b));
    assert.strictEqual(quick.lastState().axes[1], -0.5);
    quickPad.buttons[1] = 1;
    await quick.tick();
    assert.deepStrictEqual(quick.lastState().buttons.slice(0, 2), [false, true]);
    quickPad.buttons[0] = 0;
    await quick.tick();
    quickPad.buttons[0] = 1;
    await quick.tick();
    assert(quick.lastState().buttons[0]);

    // Notice the grip even during capture startup. Closing the page cancels that intent.
    const loading = load();
    let videoReady;
    loading.page.streamCaptureReady = new Promise(resolve => { videoReady = resolve; });
    loading.pads.push(controller);
    await loading.tick();
    await loading.tick();
    assert.strictEqual(loading.document.guystationSwitch2Active, true);
    assert.strictEqual(loading.count("start"), 0);
    loading.window.emit("pagehide");
    videoReady();
    await settle();
    assert.strictEqual(loading.count("start"), 0);
    console.log("Switch 2 stream UI tests passed.");
}

main().catch(err => { console.error(err); process.exitCode = 1; });
