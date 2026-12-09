const translateEzKey = require("./ez-keys");

// DFInput supplies joystick defaults for these actions when a field is absent.
const defaultJoystickControls = ["Select", "Start", "Up", "Down", "Left", "Right",
    "L1", "L2", "R1", "R2", "Circle", "Cross", "Triangle", "Square"];

function usesJoystick(pad) {
    return defaultJoystickControls.some(name => pad[name] === undefined) ||
        Object.values(pad).some(value => /^\d+,[123],/.test(value));
}

// DFInput stores one X11 keysym and one SDL binding per PS1 control.
module.exports = function setPcsxrControls(config, controls, values, port) {
    const firstUsedPad = usesJoystick(config.PAD1 || {});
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
    const firstUsesPad = usesJoystick(first);
    const selected = config["PAD" + (port + 1)];
    if( !usesJoystick(selected) ) selected.DevNum = "-1";
    else if( Number(selected.DevNum) < 0 || (port === 1 && selected.DevNum === undefined) ) {
        selected.DevNum = port && firstUsesPad && Number(first.DevNum) !== 1 ? "1" : "0";
    }
    if( port === 0 && firstUsedPad !== firstUsesPad ) {
        const second = config.PAD2 || (config.PAD2 = {});
        const oldDefault = firstUsedPad ? 1 : 0;
        if( usesJoystick(second) && (second.DevNum === undefined || Number(second.DevNum) === oldDefault) ) {
            second.DevNum = firstUsesPad && Number(first.DevNum) !== 1 ? "1" : "0";
        }
    }
};
