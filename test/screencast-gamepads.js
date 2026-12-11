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
client.sendRTCMessage = ({body}) => events.push([body.controllerNum, body.event.code, Number(body.event.value)]);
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
