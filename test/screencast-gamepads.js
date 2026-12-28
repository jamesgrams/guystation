const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const pads = [];
const listeners = {};
let focused = true;
let time = 1;
const client = vm.createContext({
    console,
    window: { addEventListener(name, handler) { listeners[name] = handler; } },
    document: {
        addEventListener() {},
        hasFocus: () => focused,
        querySelector: selector => selector === ".screencast-wrapper"
    },
    navigator: { getGamepads: () => pads },
    performance: { now: () => time },
    Element: class {}, CharacterData: class {}, DocumentType: class {},
    setTimeout() {}, clearTimeout() {}
});
vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets/index.js"), "utf8"), client);
client.isTouch = () => false;
client.disableMenuControls = true;
client.socket = { id: "viewer", connected: true };
const events = [];
client.sendRTCMessage = ({path, body}) => events.push(path === "/screencast/gamepad" ?
    [body.controllerNum, body.event.code, Number(body.event.value)] : [path, body.buttons, body.down]);
const requests = [];
client.makeRequest = (method, route, params, ok, fail) => {
    assert.strictEqual(route, "/screencast/connect");
    assert.strictEqual(params.id, "viewer");
    requests.push({ count: params.numControllers, ok, fail });
};
client.createToast = () => {};

const first = { buttons: [{pressed: true}], axes: [1] };
const second = { buttons: [{pressed: true}], axes: [] };
assert.strictEqual(client.defaultVirtualControllerCount(), 0);
pads[1] = first;
assert.strictEqual(client.defaultVirtualControllerCount(), 1);

// The first reservation succeeds on the wire, but the host couldn't create a port yet.
client.startScreencastControllers("viewer", 1, '{"numControllers":0}', true);
client.manageGamepadInput();
assert.deepStrictEqual(events, []);
time += client.SCREENCAST_GAMEPAD_RETRY_INTERVAL;
listeners.gamepadconnected();
listeners.gamepadconnected();
assert.deepStrictEqual(requests.map(r => r.count), [1]);
requests.shift().fail();
listeners.gamepadconnected();
assert.deepStrictEqual(requests, []);
time += client.SCREENCAST_GAMEPAD_RETRY_INTERVAL;
listeners.gamepadconnected();
assert.strictEqual(requests[0].count, 1);
requests.shift().ok('{"numControllers":1}');
client.manageGamepadInput();
assert.deepStrictEqual(events.splice(0), [[0, 304, 1], [0, 0, 128]]);

// Unplug while holding a button and stick, then reappear in another browser slot.
pads[1] = null;
client.manageGamepadInput();
assert.deepStrictEqual(events.splice(0), [[0, 304, 0], [0, 0, 0]]);
pads[3] = first;
client.manageGamepadInput();
assert.deepStrictEqual(events.splice(0), [[0, 304, 1], [0, 0, 128]]);

// A second pad must wait for its own port without disturbing player one.
pads[0] = second;
assert.strictEqual(client.defaultVirtualControllerCount(), 2);
listeners.gamepadconnected();
assert.strictEqual(requests[0].count, 2);
client.manageGamepadInput();
assert.deepStrictEqual(events.splice(0), []);
requests.shift().ok('{"numControllers":2}');
client.manageGamepadInput();
assert.deepStrictEqual(events.splice(0), [[1, 304, 1]]);

focused = false;
client.manageGamepadInput();
assert.deepStrictEqual(events.splice(0), [[0, 304, 0], [0, 0, 0], [1, 304, 0]]);
focused = true;
client.manageGamepadInput();
assert.deepStrictEqual(events.splice(0), [[1, 304, 1], [0, 304, 1], [0, 0, 128]]);

// Touch controls always have a port, and physical pads on touch devices count up to four.
client.isTouch = () => true;
assert.strictEqual(client.defaultVirtualControllerCount(), 2);
pads.length = 0;
assert.strictEqual(client.defaultVirtualControllerCount(), 1);
pads.push(first, second, first, second, first);
assert.strictEqual(client.defaultVirtualControllerCount(), 4);

// A late reply from a previous screencast on the same socket cannot change the new count.
client.startScreencastControllers("viewer", 0, '{"numControllers":0}', true);
const oldRequest = requests.shift();
assert.strictEqual(oldRequest.count, 4);
for( const count of [0, 1] ) {
    client.startScreencastControllers("viewer", count, JSON.stringify({ numControllers: count }), false);
    listeners.gamepadconnected();
    assert.strictEqual(client.currentConnectedVirtualControllers, count);
    assert.deepStrictEqual(requests, []);
}
oldRequest.ok('{"numControllers":4}');
assert.strictEqual(client.currentConnectedVirtualControllers, 1);

// Default W3C mappings for Switch control, including a layout change during a held D-pad press.
const standard = {mapping: "standard", buttons: Array.from({length: 17}, () => ({pressed: false})), axes: []};
pads.splice(0, pads.length, standard);
client.screencastPadSlots = [];
client.gamepadButtonsDown = {};
client.gamepadAxisLastValues = {};
standard.buttons[12].pressed = true;
client.manageGamepadInput();
assert.deepStrictEqual(events.splice(0), [[0, 0x13e, 1]]);
client.setSwitch2ScreencastActive(true);
client.manageGamepadInput();
assert.deepStrictEqual(events.splice(0), [[0, 0x13e, 0], [0, 0x220, 1]]);
// Standard south/east/west/north are B/A/Y/X on the Nintendo layout.
for( const [i, code] of [0x131, 0x130, 0x134, 0x133].entries() ) {
    standard.buttons[i].pressed = true;
    client.manageGamepadInput();
    standard.buttons[i].pressed = false;
    client.manageGamepadInput();
    assert.deepStrictEqual(events.splice(0), [[0, code, 1], [0, code, 0]]);
}
standard.buttons[16].pressed = true;
client.manageGamepadInput();
assert.deepStrictEqual(events.splice(0), [[0, 0x13c, 1]]); // Home goes to the console without an Escape.
pads[0] = null;
client.manageGamepadInput();
assert.deepStrictEqual(events.splice(0), [[0, 0x220, 0], [0, 0x13c, 0]]);
client.screencastControllerMaps[0] = {0: "12", 12: "0"};
pads[0] = standard;
standard.buttons[16].pressed = false;
client.manageGamepadInput();
assert.deepStrictEqual(events.splice(0), [[0, 0x130, 1]]);

// Linux hid-wiimote exposes north at 2 and west at 3. Keep raw D-pad/Home order.
pads[0] = null;
client.manageGamepadInput();
assert.deepStrictEqual(events.splice(0), [[0, 0x130, 0]]);
const wiiU = {
    mapping: "", id: "Nintendo Wii Remote Pro Controller (Vendor: 057e Product: 0330)",
    buttons: Array.from({length: 17}, () => ({pressed: false})), axes: []
};
pads[2] = wiiU;
delete client.screencastControllerMaps[0];
wiiU.buttons[0].pressed = wiiU.buttons[13].pressed = true;
client.manageGamepadInput();
assert.deepStrictEqual(events.splice(0), [[0, 0x131, 1], [0, 0x220, 1]]);
client.setSwitch2ScreencastActive(false);
client.manageGamepadInput();
assert.deepStrictEqual(events.splice(0), [[0, 0x131, 0], [0, 0x220, 0], [0, 0x130, 1], [0, 0x220, 1]]);
// Explicit maps continue to win when switching back to console control.
client.screencastControllerMaps[0] = {0: "0"};
client.setSwitch2ScreencastActive(true);
client.manageGamepadInput();
assert.deepStrictEqual(events.splice(0), [[0, 0x130, 0], [0, 0x220, 0], [0, 0x130, 1], [0, 0x220, 1]]);

// Shadow must release the old layout before the browser reuses its index.
pads.length = 0;
client.manageGamepadInput();
events.length = 0;
client.setSwitch2ScreencastActive(false);
delete client.screencastControllerMaps[0];
client.shadowViewer = {ready: true};
standard.index = 0;
standard.buttons[2].pressed = true;
standard.axes = [56 / 128, -56 / 128, 22 / 128, -22 / 128];
pads[0] = standard;
client.manageGamepadInput();
assert.deepStrictEqual(events.splice(0), [[0, 0x134, 1], [0, 0x220, 1], [0, 0, 56], [0, 1, -56], [0, 3, 22], [0, 4, -22]]);
// Small changes across the digital and mouse thresholds cannot wait for the next refresh.
standard.axes = [48 / 128, -48 / 128, 20 / 128, -20 / 128];
client.manageGamepadInput();
assert.deepStrictEqual(events.splice(0), [[0, 0, 48], [0, 1, -48], [0, 3, 20], [0, 4, -20]]);
standard.axes = [51 / 128, -51 / 128, 21 / 128, -21 / 128];
client.manageGamepadInput();
assert.deepStrictEqual(events.splice(0), [[0, 0, 51], [0, 1, -51], [0, 3, 21], [0, 4, -21]]);
listeners.gamepaddisconnected({gamepad: standard});
assert.deepStrictEqual(events.splice(0), [[0, 0x134, 0], [0, 0x220, 0], [0, 0, 0], [0, 1, 0], [0, 3, 0], [0, 4, 0]]);
wiiU.index = 0;
pads[0] = wiiU;
listeners.gamepadconnected({gamepad: wiiU});
client.manageGamepadInput();
assert.deepStrictEqual(events.splice(0), [[0, 0x131, 1], [0, 0x220, 1]]);
listeners.blur();
assert.deepStrictEqual(events.splice(0), [[0, 0x131, 0], [0, 0x220, 0]]);
