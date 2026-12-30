"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const pads = [], events = [], listeners = {};
const client = vm.createContext({
    window: {addEventListener(name, fn) { listeners[name] = fn; }},
    document: {addEventListener() {}, hasFocus: () => true, querySelectorAll: () => [],
        querySelector: selector => selector === ".screencast-wrapper"},
    navigator: {getGamepads: () => pads}, performance: {now: () => 10},
    Element: class {}, CharacterData: class {}, DocumentType: class {},
    setTimeout() { return 1; }, clearTimeout() {}, console: {log(err) { throw err; }}
});
for (const file of ["demapper.js", "index.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets", file), "utf8"), client);
}
client.disableMenuControls = true;
client.currentConnectedVirtualControllers = 1;
client.socket = {id: "viewer", connected: true};
client.sendRTCMessage = ({body}) => events.push([body.event.code, Number(body.event.value), !!body.profileMapped]);

const wii = "Nintendo Wii Remote Pro Controller (Vendor: 057e Product: 0330)";
function connect(profile, id = wii, overrides = {}) {
    if (pads[2]) {
        listeners.gamepaddisconnected({gamepad: pads[2]});
        events.length = 0;
    }
    client.screencastControllerMaps[0] = overrides;
    client.shadowViewer = {ready: true, padProfiles: [profile], padMaps: []};
    return pads[2] = {index: 2, id, mapping: id === wii ? "" : "standard", buttons: Array(17).fill(0), axes: []};
}
function poll(...expected) {
    client.manageGamepadInput();
    assert.deepStrictEqual(events.splice(0), expected);
}

// An alternate Wii Remote profile rotates the stick onto the D-pad.
const profile = {
    A: "button(1)-057e-0330", B: "button(2)-057e-0330", X: "button(3)-057e-0330", Y: "button(0)-057e-0330",
    Up: "axis(0-)-057e-0330", Down: "axis(0+)-057e-0330", Left: "axis(1+)-057e-0330", Right: "axis(1-)-057e-0330",
    "Axis X-": "axis(0-)-057e-0330", "Axis X+": "axis(0+)-057e-0330"
};
let pad = connect(profile);
pad.buttons[0] = 1;
pad.axes = [-0.75, 0];
poll([0x134, 1, true], [0x220, 1, true], [0, -96, true]);
pad.axes[0] = 0.625;
poll([0x220, 0, true], [0x221, 1, true], [0, 80, true]);
pads[2] = null;
poll([0x134, 0, true], [0x221, 0, true], [0, 0, true]);

// Resolve saved Chrome positions and legacy device maps. Keep Home independent.
pad = connect({A: "key(88),button(3)-045e-02e0-button(2),button(0)-045e-02e0", B: "", X: "button(16)-045e-02e0",
    L2: "axis(2+)-045e-02e0", Up: "axis(7-)-045e-02e0-button(12)", "Axis X2-": "button(4)-045e-02e0",
    "Axis X2+": "button(5)-045e-02e0"}, "Gamepad (STANDARD GAMEPAD Vendor: 045E Product: 02E0)");
pad.buttons[0] = pad.buttons[2] = 1;
poll([0x130, 1, true]);
pad.buttons[0] = 0;
poll();
pad.buttons[2] = 0;
pad.buttons[4] = pad.buttons[6] = pad.buttons[12] = pad.buttons[16] = 1;
poll([0x130, 0, true], [3, -128, true], [0x138, 1, true], [0x220, 1, true], [0x13c, 1, true]);
listeners.blur();
assert.deepStrictEqual(events.splice(0), [[3, 0, true], [0x138, 0, true], [0x220, 0, true], [0x13c, 0, true]]);
pad.buttons.fill(0);
pad.buttons[5] = 1;
poll([3, 128, true]);

// Explicit browser remaps win, including a full stick mapped to another axis.
pad = connect(profile, wii, {0: "0", a2: "a0"});
pad.buttons[0] = 1;
pad.axes = [-1];
poll([0x130, 1, true], [3, -128, true]);
pad.buttons[10] = 1;
poll([0x13c, 1, true]);

// Firefox may expose raw Linux axes. A trigger mapped to a standard
// browser button on a different machine must keep working on this one.
pad = connect({A: "", L2: "axis(2+)-045e-02e0-button(6)", "Axis Y-": "axis(0+)-045e-02e0",
    "Axis Y+": "axis(0-)-045e-02e0"}, "45e-2e0-Gamepad");
pad.mapping = "";
pad.buttons[0] = 1;
pad.axes = [0.75, 0, 0.8];
poll([1, -96, true], [0x138, 1, true]);
pad.axes = [-0.875, 0, 0];
poll([1, 112, true], [0x138, 0, true]);

// When no physical binding applies, leave the usual sender and server map alone.
for (const other of [{A: "key(90)"}, {A: "button(0)-0003-0003"}, {A: "button(0)-045e-02e0"}]) {
    pad = connect(other);
    pad.buttons[0] = 1;
    poll([0x131, 1, false]);
}
pad = connect({A: "button(0)", B: ""});
pad.buttons[0] = 1;
poll([0x130, 1, true]);

// Run a mixed-device profile through both ends. The physical press is
// already translated. A touch press on that same wire code still needs EZ.
const {createShadowBindings, shadowPadKeys} = require("../src/lib/shadow-controls");
const mixed = {A: "button(0)-057e-0330,button(1)-0003-0003", B: "button(1)-057e-0330,button(0)-0003-0003"};
pad = connect(mixed);
const keyEvents = [];
const host = createShadowBindings({system: "ngc", controllerProfiles: [mixed],
    send: (code, down) => keyEvents.push([code, down])});
const keys = shadowPadKeys("ngc")[0];
client.sendRTCMessage = host.input;
pad.buttons[0] = 1;
poll();
host.input({path: "/screencast/gamepad", body: {event: {type: 1, code: 0x130, value: 1}}});
pad.buttons[0] = 0;
poll();
host.close();
assert.deepStrictEqual(keyEvents, [[keys.A, true], [keys.B, true], [keys.A, false], [keys.B, false]]);

// Two identical controllers on one viewer can have different EZ profiles.
// A guest already has Player 2, so this viewer grows from P1 to P1 + P3.
client.releaseScreencastControllers();
pads.fill(null);
const viewer = client.shadowViewer = {ready: true, token: "viewer"};
const first = {A: "button(0)-057e-0330", B: "", "Axis X+": "axis(0+)-057e-0330"};
const second = {A: "", B: "button(0)-057e-0330", "Axis Y+": "axis(0+)-057e-0330"};
function newPad(index) {
    return {index, id: wii, mapping: "", buttons: [1], axes: [.75]};
}
const routed = [];
client.sendRTCMessage = ({body}) => routed.push([body.controllerNum, body.event.code, Number(body.event.value)]);
let allocate;
client.socket.emit = (name, request, reply) => {
    assert.strictEqual(name, "shadow-controllers");
    assert.strictEqual(request.token, viewer.token);
    assert.strictEqual(request.numControllers, 2);
    allocate = reply;
};
client.isTouch = () => false;
pads[2] = newPad(2);
client.startShadowControllers(viewer, {players: [0], padProfiles: [first]}, "auto", 1, 4, () => {});
client.manageGamepadInput();
assert.deepStrictEqual(routed.splice(0), [[0, 0x130, 1], [0, 0, 96]]);
pads[5] = newPad(5);
client.manageGamepadInput(); // Detect the second controller without a browser event.
assert.deepStrictEqual(routed, []);
allocate({ok: true, players: [0, 2], padProfiles: [first, second]});
assert.deepStrictEqual(viewer.players, [0, 2]);
client.manageGamepadInput();
assert.deepStrictEqual(routed.splice(0), [[1, 0x131, 1], [1, 1, 96]]);
pads[2] = null;
client.manageGamepadInput();
assert.deepStrictEqual(routed.splice(0), [[0, 0x130, 0], [0, 0, 0]]);
pads[5].buttons[0] = pads[5].axes[0] = 0;
client.manageGamepadInput();
assert.deepStrictEqual(routed.splice(0), [[1, 0x131, 0], [1, 1, 0]]);

// A late allocation from an old stream must never change a newer stream.
client.releaseScreencastControllers();
pads[2] = newPad(2);
client.startShadowControllers(viewer, {players: [0]}, "auto", 1, 4, () => {});
client.releaseScreencastControllers();
client.startShadowControllers(viewer, {players: [0]}, 0, 0, 4, () => {});
allocate({ok: true, players: [0, 1]});
assert.strictEqual(client.currentConnectedVirtualControllers, 0);
client.manageGamepadInput();
assert.deepStrictEqual(routed, []);
console.log("Shadow physical controller profile checks passed");
