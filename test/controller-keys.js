const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const x11 = require("../src/lib/x11map");

const document = {
    addEventListener() {},
    querySelector: selector => selector.includes("#remote-screencast-form video") ? {} : null
};
const client = vm.createContext({
    document, window: { addEventListener() {} }, navigator: { userAgent: "Chrome" },
    Element: class {}, CharacterData: class {}, DocumentType: class {}
});
vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets/index.js"), "utf8"), client);
client.disableMenuControls = true;
client.enableModalControls = true;
client.enableControls();

const presses = [];
client.sendRTCMessage = ({body}) => presses.push([body.buttons[0], body.down]);
const enter = {code: "Enter", keyCode: 13};
const keypadEnter = {code: "NumpadEnter", keyCode: 13};
document.onkeydown(enter);
document.onkeydown(keypadEnter);
document.onkeydown(keypadEnter);
document.onkeyup(enter);
document.onkeyup(keypadEnter);
assert.deepStrictEqual(presses.splice(0), [[13,true],[1000,true],[13,false],[1000,false]]);

const printScreen = {code: "PrintScreen", keyCode: 44};
document.onkeyup(printScreen);
document.onkeydown(printScreen);
document.onkeyup(printScreen);
assert.deepStrictEqual(presses.splice(0), [[44,true],[44,false],[44,true],[44,false]]);

const touchPresses = [];
client.socket = {emit: (path, body) => {
    assert.strictEqual(path, "/screencast/buttons");
    touchPresses.push([body.buttons[0], body.down]);
}};
for( const [label, name, symbol] of [
    ["Vol -", "VolumeDown", "XF86AudioLowerVolume"], ["Vol +", "VolumeUp", "XF86AudioRaiseVolume"],
    ["Mute", "VolumeMute", "XF86AudioMute"]
] ) {
    const code = client.KEYCODES[label];
    assert.strictEqual(x11.inputNames[code], symbol);
    const button = {classList: {contains: () => false}, querySelector: () => ({innerText: label})};
    client.handleKeyButton(button, true);
    client.handleKeyButton(button, false);
    for( const fields of [{key: "Audio" + name}, {code: "Audio" + name, key: "Unidentified"}, {key: name}] ) {
        let prevented = 0;
        const event = {...fields, preventDefault() { prevented++; }};
        document.onkeydown(event);
        document.onkeydown(event);
        document.onkeyup(event);
        assert.strictEqual(prevented, 3);
        assert.deepStrictEqual(presses.splice(0), touchPresses);
    }
    assert.deepStrictEqual(touchPresses.splice(0), [[code, true], [code, false]]);
}
// Firefox punctuation and Num Lock-off keypad events must reach the host
// with the same key numbers saved in EZ Config.
client.navigator.userAgent = "Firefox";
for( const [code, keyCode, expected, symbol] of [
    ["Minus", 173, 189, "minus"], ["Equal", 61, 187, "equal"], ["Semicolon", 59, 186, "semicolon"],
    ["Numpad0", 45, 96, "KP_Insert"], ["Numpad1", 35, 97, "KP_End"], ["End", 35, 35, "End"]
] ) {
    const event = {code, keyCode};
    assert.strictEqual(client.controllerKeyCode(event), expected);
    document.onkeydown(event);
    document.onkeyup(event);
    assert.deepStrictEqual(presses.splice(0), [[expected, true], [expected, false]]);
    assert.strictEqual(x11.inputNames[expected], symbol);
}

// Touch and EZ Config must agree on the code even when the browser reports the main keyboard key.
const add = client.controllerKeyCode({code: "NumpadAdd", keyCode: 187});
assert.strictEqual(add, client.KEYCODES["Num +"]);
assert.strictEqual(x11.inputNames[add], "KP_Add");
assert.strictEqual(x11.inputNames[client.KEYCODES["Num ↵"]], "KP_Enter");
assert.strictEqual(x11.inputNames[client.KEYCODES["Num 0"]], "KP_Insert");
assert.strictEqual(x11.names[client.KEYCODES["Num 0"]], "KP_0");

// Press both sides, release the right side first, then release the left. Each
// physical key must receive its own down/up pair in the screencast.
for( const [name, legacy, touchLabel, leftSymbol, rightSymbol] of [
    ["Shift", 16, "R Shift", "Shift_L", "Shift_R"],
    ["Control", 17, "R Ctrl", "Control_L", "Control_R"],
    ["Alt", 18, "R Alt", "Alt_L", "Alt_R"],
    ["Meta", 91, "R⌘", "Super_L", "Super_R"]
] ) {
    const left = {code: name + "Left", keyCode: legacy};
    const right = {code: name + "Right", keyCode: legacy};
    const rightCode = client.KEYCODES[touchLabel];
    assert.notStrictEqual(rightCode, legacy);
    assert.strictEqual(client.controllerKeyCode({keyCode: legacy, location: 2}), rightCode);
    assert.strictEqual(x11.inputNames[legacy], leftSymbol);
    assert.strictEqual(x11.inputNames[rightCode], rightSymbol);
    document.onkeydown(left);
    document.onkeydown(right);
    document.onkeydown(right);
    document.onkeyup(right);
    document.onkeyup(left);
    assert.deepStrictEqual(presses.splice(0), [[legacy,true],[rightCode,true],[rightCode,false],[legacy,false]]);

    const input = {value: "", nextElementSibling: {}};
    client.appendEzBinding(input, "key(" + client.controllerKeyCode(right) + ")");
    assert.strictEqual(input.nextElementSibling.innerText, "Key " + name + " R");
    const [binding] = client.parseEzButtonString(input.value);
    assert.strictEqual(Number(binding.button), rightCode);
}
assert.strictEqual(client.controllerKeyCode({code: "OSRight", keyCode: 224}), 92);
assert.strictEqual(client.controllerKeyCode({which: 225, location: 2}), client.KEYCODES["R Alt"]);
assert.strictEqual(client.controllerKeyCode({code: "ContextMenu", keyCode: 93, location: 0}), 93);

const modifierPairs = [["⇧","R Shift"],["✲","R Ctrl"],["⎇","R Alt"],["L⌘","R⌘"]];
function nativeModifiers(map) {
    return modifierPairs.map(pair => pair.map(label => map[client.KEYCODES[label]]));
}
assert.deepStrictEqual(nativeModifiers(require("../src/lib/sdlmap")), [[304,303],[306,305],[308,307],[311,312]]);
assert.deepStrictEqual(nativeModifiers(require("../src/lib/blastemmap")), [["lshift","rshift"],["lctrl","rctrl"],["lalt","ralt"],["",""]]);
assert.deepStrictEqual(nativeModifiers(require("../src/lib/ppssppmap").keys), [[59,59],[113,113],[57,57],[null,null]]);
