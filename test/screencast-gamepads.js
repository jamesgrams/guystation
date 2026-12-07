const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const pads = [];
let focused = true;
const client = vm.createContext({
    console,
    window: { addEventListener() {} },
    document: {
        addEventListener() {},
        hasFocus: () => focused,
        querySelector: selector => selector === ".screencast-wrapper"
    },
    navigator: { getGamepads: () => pads },
    performance: { now: () => 1 },
    Element: class {}, CharacterData: class {}, DocumentType: class {},
    setTimeout() {}
});
vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets/index.js"), "utf8"), client);
client.isTouch = () => false;
client.disableMenuControls = true;
client.autoExpandScreencastPads = true;
client.socket = { id: "viewer" };
const events = [];
client.sendRTCMessage = ({body}) => events.push([body.controllerNum, body.event.code, Number(body.event.value)]);

const first = { buttons: [{pressed: true}], axes: [1] };
const second = { buttons: [{pressed: true}], axes: [] };
pads[1] = first;
assert.strictEqual(client.defaultVirtualControllerCount(), 1);
client.currentConnectedVirtualControllers = 1;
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
client.manageGamepadInput();
assert.deepStrictEqual(events.splice(0), []);
client.currentConnectedVirtualControllers = 2;
client.manageGamepadInput();
assert.deepStrictEqual(events.splice(0), [[1, 304, 1]]);

focused = false;
client.manageGamepadInput();
assert.deepStrictEqual(events.splice(0), [[0, 304, 0], [0, 0, 0], [1, 304, 0]]);
focused = true;
client.manageGamepadInput();
assert.deepStrictEqual(events.splice(0), [[1, 304, 1], [0, 304, 1], [0, 0, 128]]);
