const assert = require("assert");
const { translateEzKey: key, setMupenDirection: mupenAxis, updateCitraStick: citraStick } = require("../src/lib/ez-bindings");
const { readBlastemConfig: blastemConfig } = require("../src/lib/ez-config-files");
const { gamepadCode } = require("../src/lib/ppssppmap");

// These are the names and codes read by each bundled emulator for Right Shift.
for( const [system, value] of Object.entries({
    "3ds": 0x01000020, gba: "SHIFT", n64: 303, nds: 0xffe2, nes: 303,
    ngc: "Shift_R", ps2: "0xffe2", psp: 59, sg: "rshift", snes: "Shift_R", wii: "Shift_R"
}) ) {
    assert.strictEqual(key(system, "1001"), value);
    assert.strictEqual(key(system, 255), "");
}
assert.strictEqual(key("ps2", 96), "0xff9e");
assert.strictEqual(key("ps2", 96, true), "KP_0");
assert.strictEqual(key("ngc", 105), "KP_Prior");
assert.strictEqual(key("wii", 110), "KP_Delete");
assert.strictEqual(key("sg", 123), "f12");
assert.strictEqual(key("3ds", 192), 0x60);
assert.strictEqual(key("3ds", 1001, true), "");
assert.strictEqual(key("nds", 1001, true), "Shift_R");
assert.strictEqual(key("psp", 8), 67);
assert.strictEqual(key("psp", 46), 112);
assert.strictEqual(key("psp", 97), key("psp", 49));
assert.strictEqual(key("psp", 112), "");

const xbox = { 0: "a", a0: "leftx", "h0.1": "dpup" };
assert.strictEqual(gamepadCode(xbox, "button", 0), 189);
assert.strictEqual(gamepadCode(xbox, "axis", "7-", "12"), 19);
assert.strictEqual(gamepadCode(xbox, "axis", "7-", "7-"), undefined);
assert.strictEqual(gamepadCode(xbox, "axis", "0-"), gamepadCode(xbox, "axis", "0+") + 1);
assert.strictEqual(gamepadCode(xbox, "button", 31), undefined);
// The bundled SDL database maps the Hori Fighting Stick VX hat to signed stick axes.
const arcade = { "h0.1": "-lefty", "h0.4": "+lefty", "h0.8": "-leftx", "h0.2": "+leftx" };
assert.strictEqual(gamepadCode(arcade, "axis", "7-", "12"), 4003);
assert.strictEqual(gamepadCode(arcade, "axis", "7+", "13"), 4002);
assert.strictEqual(gamepadCode(arcade, "axis", "6-", "14"), 4001);
assert.strictEqual(gamepadCode(arcade, "axis", "6+", "15"), 4000);

const pair = mupenAxis("key(97,0)", 1, "key", 100);
assert.strictEqual(pair, "key(97,100)");
assert.strictEqual(mupenAxis(pair, 1, "axis", "0+"), "key(97,0) axis(-1+,0+)");
assert.strictEqual(mupenAxis(pair, 0), "key(0,100)");
assert.strictEqual(mupenAxis("key(0,100)", 1), "");
assert.strictEqual(mupenAxis("axis(-1-,1+)", 1, "key", 97), "key(0,97)");

const citra = require("../systems/3ds/metadata.json").config;
const directions = Object.entries(citra.controls).filter(([, info]) => info.keys[1] === "profiles\\1\\circle_pad");
const stick = (previous, values) => citraStick(previous, directions, values);
const left = { "Axis X-": [{ type: "key", button: "68" }] };
const partial = stick("", Object.assign({ "Axis X+": [], "Axis Y-": [], "Axis Y+": [] }, left));
assert(partial.includes("left:engine$0keyboard$1code$068"));
assert(partial.includes("right:engine$0keyboard$1code$0-1"));
assert.strictEqual(stick(partial, left), partial);
assert.strictEqual(stick(partial, { "Axis X-": [] }), "[empty]");
const fresh = stick("", left);
assert(fresh.includes("up:engine$0keyboard$1code$016777235"));
assert(fresh.includes("modifier:engine$0keyboard$1code$068"));
const halfAxis = { "Axis X-": [{ type: "axis", button: "10-" }], "Axis X+": [] };
const halfStick = stick("[empty]", halfAxis);
assert(halfStick.includes("left:engine$0sdl$1axis$010$1direction$0-"));
assert(halfStick.includes("right:engine$0keyboard$1code$0-1"));
assert.strictEqual(stick(halfStick, halfAxis), halfStick);
assert(stick(halfStick, { ...halfAxis, "Axis X+": [{ type: "axis", button: "10+" }] }).includes("axis_x:10,axis_y:-1"));

const mixed = { ...left, "Axis X+": [{ type: "button", button: 0 }] };
const mixedStick = stick("", mixed);
assert(mixedStick.includes("left:engine$0keyboard$1code$068"));
assert(mixedStick.includes("right:engine$0sdl$1button$00"));
assert.strictEqual(stick(mixedStick, mixed), mixedStick);
const native = '"deadzone:0.22,axis_x:2,axis_y:4,engine:sdl,guid:abcd,port:1"';
const yAxis = { "Axis Y-": [{ type: "axis", button: "7-" }], "Axis Y+": [{ type: "axis", button: "7+" }] };
assert.strictEqual(stick(native, yAxis), native.replace("axis_y:4", "axis_y:7"));
const mixedDevice = stick(native, mixed);
assert(mixedDevice.includes("up:engine$0sdl$1axis$04$1direction$0-$1threshold$0-0.5$1guid$0abcd$1port$01"));
assert.strictEqual(stick(mixedDevice, mixed), mixedDevice);
const customizedStick = mixedStick.replace("modifier_scale:0.5", "modifier_scale:0.25");
assert.strictEqual(stick(customizedStick, left), customizedStick);
const oneSideCleared = stick(native, { "Axis X-": [] });
assert(oneSideCleared.includes("left:engine$0keyboard$1code$0-1"));
assert(oneSideCleared.includes("right:engine$0sdl$1axis$02$1direction$0+"));
assert.strictEqual(stick(oneSideCleared, { "Axis X-": [] }), oneSideCleared);

const hat = mupenAxis("key(97, 99) hat(0 Left Right)", 1, "button", 0);
assert.strictEqual(hat, "key(97,0) button(-1,0) hat(0 Left None)");
assert.strictEqual(mupenAxis(hat, 0), "button(-1,0)");

const original = '# video settings\nvideo {\n\taspect 4:3\n}\nbindings {\n\tkeys {\n\t\t, ui.screenshot\n\t}\n}\n';
const blastem = blastemConfig(original);
assert.strictEqual(blastem.stringify(), original);
blastem.values.bindings.keys.f12 = "ui.screenshot";
delete blastem.values.bindings.keys[","];
blastem.values.bindings.keys["\\"] = "gamepads.1.a";
const saved = blastemConfig(blastem.stringify());
assert.strictEqual(saved.values.video.aspect, "4:3");
assert.deepStrictEqual(saved.values.bindings.keys, blastem.values.bindings.keys);

const existing = ["video{", " aspect 1:1", "} # old", "video {", " aspect 4:3", "} # active", "buttons {}"].join("\r\n");
const repeated = blastemConfig(existing);
assert.strictEqual(repeated.stringify(), existing);
repeated.values.video.aspect = "16:9";
assert.strictEqual(repeated.stringify(), existing.replace("4:3", "16:9"));
