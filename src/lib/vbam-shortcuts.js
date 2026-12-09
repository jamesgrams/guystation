// VBA-M supplies these unmodified shortcuts even when [Keyboard] is empty.
// The other built-in shortcuts use modifiers or keys EZ Config cannot assign.
const defaultShortcuts = new Set([
    "1", "2", "3", "4", "5", "6", "KP_ADD", "KP_SUBTRACT", "KP_ENTER", "PAUSE",
    "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11"
]);

// Alternative spellings and wxKeyCode:modifier values accepted by VBA-M.
const aliases = {
    BACK: ["8:0"], TAB: ["9:0"], ENTER: ["13:0", "RETURN"], SPACE: ["32:0"],
    ESCAPE: ["27:0", "ESC"], DELETE: ["127:0", "DEL"], INSERT: ["322:0", "INS"],
    SHIFT: ["306:4"], ALT: ["307:1"], CTRL: ["308:2"],
    END: ["312:0"], HOME: ["313:0"], LEFT: ["314:0"], UP: ["315:0"],
    RIGHT: ["316:0"], DOWN: ["317:0"], PRINT: ["319:0"], NUM_LOCK: ["364:0"],
    PAUSE: ["310:0"], SCROLL_LOCK: ["365:0"],
    PAGEUP: ["366:0", "PGUP"], PAGEDOWN: ["367:0", "PGDN"],
    KP_ENTER: ["370:0"], KP_MULTIPLY: ["387:0"], KP_ADD: ["388:0"],
    KP_SUBTRACT: ["390:0"], KP_DECIMAL: ["391:0"], KP_DIVIDE: ["392:0"]
};
for( let i = 0; i < 10; i++ ) aliases["KP_" + i] = [(324 + i) + ":0"];
for( let n = 1; n <= 12; n++ ) aliases["F" + n] = [(339 + n) + ":0"];

function matchesKey(binding, key) {
    const name = binding.toUpperCase();
    if( name === key ) return true;
    if( key.length === 1 ) return name === key.charCodeAt(0) + ":0";
    return (aliases[key] || []).includes(name);
}

function releaseVbamShortcut(config, key) {
    if( !key ) return;
    const shortcuts = config.Keyboard || {};
    for( const [command, value] of Object.entries(shortcuts) ) {
        if( command === "NOOP" || !value || typeof value !== "string" ) continue;
        // VBA-M interprets an empty token within a list as the comma key.
        const bindings = value.split(",");
        const remaining = bindings.filter(binding => !matchesKey(binding || ",", key));
        if( remaining.length === bindings.length ) continue;
        if( remaining.length ) shortcuts[command] = remaining.map(binding => binding || "44:0").join(",");
        else delete shortcuts[command];
    }

    if( defaultShortcuts.has(key) ) {
        // This is how the emulator's shortcut editor disables a built-in shortcut.
        const disabled = typeof shortcuts.NOOP === "string" ? shortcuts.NOOP : "";
        if( !disabled.split(",").some(binding => matchesKey(binding, key)) ) {
            shortcuts.NOOP = disabled ? disabled + "," + key : key;
            config.Keyboard = shortcuts;
        }
    }
}

module.exports = releaseVbamShortcut;
