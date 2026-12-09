const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

let now = 0;
const pads = [null, null, null];
const input = {
    value: "",
    parentElement: {getAttribute: name => name === "data-ez-button" ? "12" : null},
    nextElementSibling: {}
};
const form = {contains: el => el === input, querySelectorAll: () => [input]};
const document = {
    activeElement: input, addEventListener() {}, hasFocus: () => true,
    querySelector: selector => selector === "#joypad-config-form" ? form : null
};
const listeners = {};
const client = vm.createContext({
    window: {addEventListener(name, handler) { listeners[name] = handler; }}, document, navigator: {getGamepads: () => pads},
    Element: class {}, CharacterData: class {}, DocumentType: class {},
    performance: {now: () => now}, setTimeout() {}
});
for( const file of ["demapper.js","index.js"] ) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets", file), "utf8"), client);
}
client.disableMenuControls = true;

function poll(elapsed = 10) {
    now += elapsed;
    client.manageGamepadInput();
}
function connect(mapping) {
    pads[2] = null;
    poll();
    input.value = "";
    pads[2] = {id: "Pad (Vendor: 045e Product: 028e)", mapping, buttons: Array(20).fill(0), axes: [0]};
    poll();
    return pads[2];
}

// Raw button 12 remains a button even though Chrome's standard Xbox mapping uses an axis for it.
let pad = connect("");
pad.axes[0] = 1;
poll();
assert.strictEqual(input.value, "");
pad.buttons[12] = 1;
poll();
assert.strictEqual(input.value, "button(12)-045e-028e-button(12)");
assert.strictEqual(input.nextElementSibling.innerText, "Button 12");

// A native button wins even if a standardized browser button for the same press maps to an axis.
pad = connect("standard");
pad.buttons[12] = pad.buttons[17] = 1;
poll();
assert.strictEqual(input.value, "button(17)-045e-028e-button(17)");

// A quick D-pad press still binds the axis after release when there is no digital button.
pad = connect("standard");
pad.buttons[12] = 1;
poll();
pad.buttons[12] = 0;
poll(100);
assert.strictEqual(input.value, "axis(7-)-045e-028e-button(12)");
assert.strictEqual(input.nextElementSibling.innerText, "Axis 7-");
const [binding] = client.parseEzButtonString(input.value);
assert.strictEqual(binding.type, "axis");
assert.strictEqual(binding.button, "7-");
assert.strictEqual(binding.chrome, "12");

pad = connect("");
pad.axes[0] = -1;
poll();
pads[2] = null;
poll(100);
assert.strictEqual(input.value, "");

// A short first tap can expose a previously hidden pad between two idle polls.
let nextTimer = 0;
const timers = new Map();
client.setTimeout = callback => { timers.set(++nextTimer, callback); return nextTimer; };
client.clearTimeout = timer => timers.delete(timer);
poll();
const idlePoll = client.gamepadPollTimeout;
pads[2] = {id: "Nintendo (Vendor: 057e Product: 0330)", mapping: "", buttons: [0,1], axes: []};
listeners.gamepadconnected();
pads[2].buttons[1] = 0;
assert.strictEqual(input.value, "button(1)-057e-0330-button(1)");
assert.strictEqual(timers.has(idlePoll), false);
assert.strictEqual(Array.from(timers.values()).filter(callback => callback === client.manageGamepadInput).length, 1);

// Older profiles can omit fields added after they were saved.
const fields = client.EZ_EMULATOR_CONFIG_BUTTONS.map(() => ({value: "", nextElementSibling: {}}));
const select = {options: [{value: "Older pad"}], selectedIndex: 0};
const profileName = {value: "", oninput() {}};
const extension = {selectedIndex: 0};
document.querySelector = selector => {
    if( selector.endsWith("#ez-profile-select") ) return select;
    if( selector.endsWith("#ez-profile-input") ) return profileName;
    if( selector === "#nunchuk-select-menu" ) return extension;
    return fields[Number(selector.slice("#ez-input-".length))];
};
client.createToast = () => {};
client.updateEzProfileList = () => {};
client.profilesDict = {"Older pad": {A: "key(65)"}};
client.loadEzProfile();
assert.strictEqual(fields[0].value, "key(65)");
assert(fields.slice(1).every(field => field.value === ""));

// Change the list only once the server has confirmed the write.
profileName.value = "New pad";
let reply;
client.makeRequest = (method, route, data, success, failure) => { reply = {success, failure}; };
client.saveEzProfile();
reply.failure();
assert.deepStrictEqual(Object.keys(client.profilesDict), ["Older pad"]);
client.deleteEzProfile();
reply.failure();
assert.deepStrictEqual(Object.keys(client.profilesDict), ["Older pad"]);
client.saveEzProfile();
reply.success();
client.deleteEzProfile();
reply.success();
assert.deepStrictEqual(Object.keys(client.profilesDict), ["New pad"]);
