const x11 = require("./x11map");
const gdk = require("./gdkmap");
const sdl = require("./sdlmap");
const bindingKeyMaps = {
    "3ds": require("./qtmap"),
    gba: require("./vbammap"),
    n64: sdl,
    nds: gdk.codes,
    nes: sdl,
    ngc: x11.levelZeroNames,
    ps1: x11.levelZeroCodes,
    ps2: x11.levelZeroCodes,
    psp: require("./ppssppmap").keys,
    sg: require("./blastemmap"),
    snes: x11.names,
    wii: x11.levelZeroNames
};
const shortcutKeyMaps = {
    "3ds": require("./citramap"),
    nds: gdk.names,
    ps2: require("./pcsx2map")
};

function translateEzKey(system, key, screenshot) {
    const map = (screenshot && shortcutKeyMaps[system]) || bindingKeyMaps[system];
    if( !map || !Object.prototype.hasOwnProperty.call(map, key) ) return "";
    const value = map[key];
    if( value == null || value === "" ) return "";
    if( system === "ps2" && !screenshot ) return "0x" + value.toString(16);
    if( (system === "ngc" || system === "wii") && value.length === 1 ) return value.toUpperCase();
    return value;
}

const citraDirections = ["down", "left", "right", "up"];
const citraAxes = ["axis_y", "axis_x", "axis_x", "axis_y"];
const citraSigns = ["+", "-", "+", "-"];
const citraOpposite = [3, 2, 1, 0]; // down/up and left/right pairs
const citraUnbound = "engine$0keyboard$1code$0-1";

function deviceParameters(device) {
    return "$1guid$0" + device.guid + "$1port$0" + device.port;
}

function buttonDevice(previous, fallback) {
    const guid = previous.match(/(?:^|\$1)guid\$0([^$]*)/);
    const port = previous.match(/(?:^|\$1)port\$0(\d+)/);
    return {
        guid: guid ? guid[1] : fallback.guid,
        port: port ? port[1] : fallback.port
    };
}

function inputForDirection(inputs, device) {
    for( const input of inputs ) {
        const code = Array.isArray(input.button) ? input.button[0] : input.button;
        if( input.type === "key" ) {
            const key = translateEzKey("3ds", code);
            if( key !== "" ) return "engine$0keyboard$1code$0" + key;
        }
        if( input.type === "button" && /^\d+$/.test(code) ) return "engine$0sdl$1button$0" + code + deviceParameters(device);
        if( input.type === "axis" && /^\d+[+-]$/.test(code) ) return { axis: code.slice(0, -1), sign: code.slice(-1), device };
    }
    return null;
}

function buttonParameter(input) {
    if( !input ) return citraUnbound;
    if( typeof input === "string" ) return input;
    const threshold = input.sign === "-" ? "-0.5" : "0.5";
    return "engine$0sdl$1axis$0" + input.axis + "$1direction$0" + input.sign + "$1threshold$0" + threshold + deviceParameters(input.device);
}

// Citra stores a whole stick in one setting. Native SDL axes share both
// directions. Its analog_from_button engine accepts a separate device per direction.
function updateCitraStick(previous, directions, values) {
    const params = new Map();
    for( const pair of String(previous || "").replace(/^"|"$/g, "").split(",") ) {
        const separator = pair.indexOf(":");
        if( separator > 0 ) params.set(pair.slice(0, separator), pair.slice(separator + 1));
    }
    if( !previous || previous === '""' ) {
        // Missing settings load Citra's keyboard defaults. Keep the untouched
        // directions and its D-key modifier when editing a single direction.
        const cStick = directions[0][1].keys[1].endsWith("\\c_stick");
        const keys = cStick ? [75, 74, 76, 73] : [40, 37, 39, 38];
        const keyboard = key => "engine$0keyboard$1code$0" + translateEzKey("3ds", key);
        citraDirections.forEach((name, i) => params.set(name, keyboard(keys[i])));
        params.set("engine", "analog_from_button");
        params.set("modifier", keyboard(68));
        params.set("modifier_scale", "0.5");
    }
    const native = params.get("engine") === "sdl";
    const device = { guid: params.get("guid") || "0", port: params.get("port") || "0" };
    const slots = citraDirections.map((name, i) => {
        if( native ) {
            const axis = params.get(citraAxes[i]) || (citraAxes[i] === "axis_x" ? "0" : "1");
            return /^\d+$/.test(axis) ? { axis, sign: citraSigns[i], device } : null;
        }
        const button = params.get(name);
        return button && button !== "[empty]" && !/(?:code|button)\$0-1(?:\$1|$)/.test(button) ? button : null;
    });

    for( const [name, info] of directions ) {
        if( !values[name] ) continue;
        const i = info.selfPosition.button;
        slots[i] = inputForDirection(values[name], buttonDevice(params.get(citraDirections[i]) || "", device));
    }
    if( slots.every(input => !input) ) return "[empty]";
    const physical = new Map();
    let axisDevice;
    const useNative = slots.every((input, i) => {
        if( !input ) return true;
        if( typeof input === "string" || input.sign !== citraSigns[i] ) return false;
        // A native axis always activates both directions.
        if( !slots[citraOpposite[i]] ) return false;
        if( physical.has(citraAxes[i]) && physical.get(citraAxes[i]) !== input.axis ) return false;
        if( axisDevice && (axisDevice.guid !== input.device.guid || axisDevice.port !== input.device.port) ) return false;
        axisDevice = input.device;
        physical.set(citraAxes[i], input.axis);
        return true;
    });

    let output;
    if( useNative ) {
        output = native ? params : new Map([["axis_x", "-1"], ["axis_y", "-1"], ["engine", "sdl"], ["guid", axisDevice.guid], ["port", axisDevice.port]]);
        for( const axis of ["axis_x", "axis_y"] ) output.set(axis, physical.get(axis) || "-1");
    } else {
        output = params.get("engine") === "analog_from_button" ? params : new Map([["engine", "analog_from_button"], ["modifier_scale", "0.5"]]);
        citraDirections.forEach((name, i) => output.set(name, buttonParameter(slots[i])));
    }
    return '"' + Array.from(output, ([key, value]) => key + ":" + value).join(",") + '"';
}

// The GTK frontend stops reading an entire section at its first missing key.
// Fill gaps with its built-in keyboard and SDL defaults, including Debug and Lid.
const desmumeDefaults = {
    A: [120, 513], B: [122, 512], Select: [0xffe2, 517], Start: [0xff0d, 520],
    Right: [0xff53, 1], Left: [0xff51, 0], Up: [0xff52, 2], Down: [0xff54, 3],
    R: [119, 519], L: [113, 518], X: [115, 516], Y: [97, 515],
    Debug: [112, 0xffff], Boost: [111, 0xffff], Lid: [0xff08, 514]
};

function joystickCode(type, value) {
    if( type === "button" && /^\d+$/.test(value) && Number(value) < 256 ) return 0x200 + Number(value);
    const axis = type === "axis" && /^(\d+)([+-])$/.exec(value);
    if( axis && Number(axis[1]) < 128 ) return 2 * Number(axis[1]) + (axis[2] === "+" ? 1 : 0);
}

function setDesmumeControls(config, controls, values) {
    const actions = Object.keys(controls).filter(action => controls[action].keyboardKeys && values[action]);
    if( !actions.length ) return;
    const keyboard = config.KEYS || (config.KEYS = {});
    const joystick = config.JOYKEYS || (config.JOYKEYS = {});
    for( const [name, [key, button]] of Object.entries(desmumeDefaults) ) {
        if( keyboard[name] === undefined ) keyboard[name] = key;
        if( joystick[name] === undefined ) joystick[name] = button;
    }
    for( const action of actions ) {
        const [, keyName] = controls[action].keyboardKeys;
        const [, joyName] = controls[action].keys;
        let key, joy;
        for( const input of values[action] ) {
            const value = Array.isArray(input.button) ? input.button[0] : input.button;
            if( input.type === "key" ) {
                if( key === undefined ) key = translateEzKey("nds", value) || undefined;
            } else if( joy === undefined ) joy = joystickCode(input.type, value);
        }
        keyboard[keyName] = key === undefined ? 0 : key;
        // Zero is a real joystick binding (axis 0 negative).
        joystick[joyName] = joy === undefined ? 0xffff : joy;
    }
}

// Mupen reads both directions from each key(), button() or axis() pair.
// A single axis can use a keyboard for one direction and a joystick for the other.
function setMupenDirection(previous, side, type, input) {
    const parts = [];
    for( const [kind, neutral] of [["key", "0"], ["button", "-1"], ["axis", "-1+"]] ) {
        const match = String(previous || "").match(new RegExp(kind + "\\(([^,]*),([^)]*)\\)"));
        const pair = match ? match.slice(1).map(value => {
            value = value.trim();
            if( kind === "axis" && /^-1[+-]?$/.test(value) ) return neutral;
            return value || neutral;
        }) : [neutral, neutral];
        pair[side] = kind === type ? String(input) : neutral;
        if( pair.some(value => value !== neutral) ) parts.push(kind + "(" + pair.join(",") + ")");
    }
    const hat = String(previous || "").match(/\bhat\(\s*(\d+)\s+(\w+)\s+(\w+)\s*\)/);
    if( hat ) {
        const directions = hat.slice(2);
        directions[side] = "None";
        if( directions.some(direction => direction !== "None") ) parts.push("hat(" + [hat[1], ...directions].join(" ") + ")");
    }
    return parts.join(" ");
}

// Capture the old port assignments before EZ Config edits the selected pad.
function mupenPorts(config, controllers) {
    let next = 0;
    return controllers.map(name => {
        const pad = config[name];
        const plugged = !!pad && String(pad.plugged).toLowerCase() !== "false";
        const manual = plugged && Number(pad.mode) === 0;
        const id = plugged && pad.device !== undefined ? Number(pad.device) : -1;
        const active = plugged && (!manual || id >= 0);
        const custom = active && id >= 0 && id !== next;
        if( active ) next++;
        return { active, custom, id, manual };
    });
}

function updateMupenDevices(config, controllers, selected, before) {
    const pad = config[controllers[selected]];
    if( !pad || Number(pad.mode) !== 0 || String(pad.plugged).toLowerCase() === "false" ) return;
    const usesPad = Object.values(pad).some(value => /\b(?:axis|button|hat)\(/.test(value));
    const previous = before[selected];
    if( !usesPad ) pad.device = -1;
    if( usesPad === previous.active && (!usesPad || previous.id >= 0) ) return;

    // Preserve explicit device IDs while making room for a newly added gamepad
    // or shifting default assignments down when a port switches to keyboard.
    const reserved = new Set();
    before.forEach((port, index) => {
        if( (index !== selected || usesPad) && port.active && (index < selected || port.custom || !port.manual) && port.id >= 0 ) {
            reserved.add(port.id);
        }
    });
    let next = 0;
    before.forEach((port, index) => {
        if( !(index === selected ? usesPad : port.active) ) return;
        if( index < selected || port.custom || (index !== selected && !port.manual) ) {
            if( port.id < 0 ) {
                while( reserved.has(next) ) next++;
                next++;
            }
            return;
        }
        while( reserved.has(next) ) next++;
        config[controllers[index]].device = next++;
    });
}

// DFInput supplies joystick defaults for these actions when a field is absent.
const pcsxrJoystickDefaults = ["Select", "Start", "Up", "Down", "Left", "Right",
    "L1", "L2", "R1", "R2", "Circle", "Cross", "Triangle", "Square"];

function pcsxrUsesJoystick(pad) {
    return pcsxrJoystickDefaults.some(name => pad[name] === undefined) ||
        Object.values(pad).some(value => /^\d+,[123],/.test(value));
}

// DFInput stores one X11 keysym and one SDL binding per PS1 control.
function setPcsxrControls(config, controls, values, port) {
    const firstUsedPad = pcsxrUsesJoystick(config.PAD1 || {});
    let changedPad = false;
    for( const [action, inputs] of Object.entries(values) ) {
        if( !controls[action] || !Array.isArray(inputs) ) continue;
        const [section, name] = controls[action].keys;
        const hotkey = section === "EMU";
        if( hotkey && port !== 0 ) continue;
        if( !hotkey ) changedPad = true;
        const sectionName = hotkey ? section : "PAD" + (port + 1);
        const pad = config[sectionName] || (config[sectionName] = {});
        let key = 0, type = 0, number = 0;
        for( const input of inputs ) {
            if( !input ) continue;
            if( input.type === "key" && !key ) key = translateEzKey("ps1", input.button) || 0;
            if( hotkey || type ) continue;
            if( input.type === "button" && /^\d+$/.test(input.button) && Number(input.button) <= 32767 ) {
                type = 3;
                number = Number(input.button);
            }
            const axis = input.type === "axis" && /^(\d+)([+-])$/.exec(input.button);
            if( axis && Number(axis[1]) < 32767 ) {
                type = 1;
                number = (Number(axis[1]) + 1) * (axis[2] === "-" ? -1 : 1);
            }
        }
        pad[name] = [key, type, number].join(",");
        if( (key || type) && (action.startsWith("Axis ") || action === "L3" || action === "R3") ) pad.Type = "7";
    }
    if( !changedPad ) return;

    // The first attached joystick belongs to port two when port one is keyboard-only.
    const first = config.PAD1 || {};
    const firstUsesPad = pcsxrUsesJoystick(first);
    const selected = config["PAD" + (port + 1)];
    if( !pcsxrUsesJoystick(selected) ) selected.DevNum = "-1";
    else if( Number(selected.DevNum) < 0 || (port === 1 && selected.DevNum === undefined) ) {
        selected.DevNum = port && firstUsesPad && Number(first.DevNum) !== 1 ? "1" : "0";
    }
    if( port === 0 && firstUsedPad !== firstUsesPad ) {
        const second = config.PAD2 || (config.PAD2 = {});
        const oldDefault = firstUsedPad ? 1 : 0;
        if( pcsxrUsesJoystick(second) && (second.DevNum === undefined || Number(second.DevNum) === oldDefault) ) {
            second.DevNum = firstUsesPad && Number(first.DevNum) !== 1 ? "1" : "0";
        }
    }
}

// VBA-M supplies these unmodified shortcuts even when [Keyboard] is empty.
// The other built-in shortcuts use modifiers or keys EZ Config cannot assign.
const vbamDefaultShortcuts = new Set([
    "1", "2", "3", "4", "5", "6", "KP_ADD", "KP_SUBTRACT", "KP_ENTER", "PAUSE",
    "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11"
]);

// Alternative spellings and wxKeyCode:modifier values accepted by VBA-M.
const vbamAliases = {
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
for( let i = 0; i < 10; i++ ) vbamAliases["KP_" + i] = [(324 + i) + ":0"];
for( let n = 1; n <= 12; n++ ) vbamAliases["F" + n] = [(339 + n) + ":0"];

function matchesVbamKey(binding, key) {
    const name = binding.toUpperCase();
    if( name === key ) return true;
    if( key.length === 1 ) return name === key.charCodeAt(0) + ":0";
    return (vbamAliases[key] || []).includes(name);
}

function releaseVbamShortcut(config, key) {
    if( !key ) return;
    const shortcuts = config.Keyboard || {};
    for( const [command, value] of Object.entries(shortcuts) ) {
        if( command === "NOOP" || !value || typeof value !== "string" ) continue;
        // VBA-M interprets an empty token within a list as the comma key.
        const bindings = value.split(",");
        const remaining = bindings.filter(binding => !matchesVbamKey(binding || ",", key));
        if( remaining.length === bindings.length ) continue;
        if( remaining.length ) shortcuts[command] = remaining.map(binding => binding || "44:0").join(",");
        else delete shortcuts[command];
    }

    if( vbamDefaultShortcuts.has(key) ) {
        // This is how the emulator's shortcut editor disables a built-in shortcut.
        const disabled = typeof shortcuts.NOOP === "string" ? shortcuts.NOOP : "";
        if( !disabled.split(",").some(binding => matchesVbamKey(binding, key)) ) {
            shortcuts.NOOP = disabled ? disabled + "," + key : key;
            config.Keyboard = shortcuts;
        }
    }
}

module.exports = {
    translateEzKey, updateCitraStick, setDesmumeControls,
    setMupenDirection, mupenPorts, updateMupenDevices, setPcsxrControls, releaseVbamShortcut
};
