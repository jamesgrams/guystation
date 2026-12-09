const assert = require("assert");
const { releaseVbamShortcut: releaseShortcut } = require("../src/lib/ez-bindings");
const vbamMap = require("../src/lib/vbammap");

// Applying the same profile twice preserves manually disabled shortcuts.
const config = {Keyboard: {
    NOOP: "6",
    Pause: "Ctrl+P,2,z",
    Reset: "50:0",
    ToggleSound: "Alt+2,Joy1-Button2"
}};
for( let i = 0; i < 2; i++ ) {
    releaseShortcut(config, "2");
    releaseShortcut(config, "Z");
    releaseShortcut(config, "KP_ADD");
}
assert.deepStrictEqual(config.Keyboard, {
    NOOP: "6,2,KP_ADD",
    Pause: "Ctrl+P",
    ToggleSound: "Alt+2,Joy1-Button2"
});

const fresh = {};
releaseShortcut(fresh, "Z");
assert.deepStrictEqual(fresh, {});
releaseShortcut(fresh, "1");
assert.deepStrictEqual(fresh, {Keyboard: {NOOP: "1"}});

const aliases = {Keyboard: {NOOP: "388:0", Pause: "ESC,Ctrl+Esc,388:2", Reset: "324:0"}};
for( const key of ["KP_ADD", "ESCAPE", "KP_0"] ) releaseShortcut(aliases, key);
assert.deepStrictEqual(aliases.Keyboard, {NOOP: "388:0", Pause: "Ctrl+Esc,388:2"});

// wxWidgets uses empty list entries or a numeric key code for a literal comma.
const punctuation = {Keyboard: {Pause: "2,,Ctrl+P", Reset: "44:0"}};
releaseShortcut(punctuation, "2");
assert.strictEqual(punctuation.Keyboard.Pause, "44:0,Ctrl+P");
releaseShortcut(punctuation, ",");
assert.deepStrictEqual(punctuation.Keyboard, {NOOP: "2", Pause: "Ctrl+P"});

// F1–F10 load states, F11 toggles fullscreen, and Pause pauses emulation.
// F12 and Scroll Lock can be assigned without disabling any built-in shortcut.
const functionKeys = Array.from({length: 12}, (_, i) => "F" + (i + 1));
const mappedKeys = functionKeys.map((_, i) => vbamMap[112 + i]).concat(vbamMap[19], vbamMap[145]);
assert.deepStrictEqual(mappedKeys, [...functionKeys, "PAUSE", "SCROLL_LOCK"]);
const systemKeys = {Keyboard: {
    NOOP: "340:0",
    Reset: "351:0,365:0,310:0,Shift+F1,Ctrl+P"
}};
for( const key of mappedKeys ) releaseShortcut(systemKeys, key);
assert.deepStrictEqual(systemKeys.Keyboard, {
    NOOP: ["340:0", ...functionKeys.slice(1, 11), "PAUSE"].join(","),
    Reset: "Shift+F1,Ctrl+P"
});
