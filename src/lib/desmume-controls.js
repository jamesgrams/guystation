const translateEzKey = require("./ez-keys");

// The GTK frontend stops reading an entire section at its first missing key.
// Fill gaps with its built-in keyboard and SDL defaults, including Debug and Lid.
const defaults = {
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

module.exports = function setDesmumeControls(config, controls, values) {
    const actions = Object.keys(controls).filter(action => controls[action].keyboardKeys && values[action]);
    if( !actions.length ) return;
    const keyboard = config.KEYS || (config.KEYS = {});
    const joystick = config.JOYKEYS || (config.JOYKEYS = {});
    for( const [name, [key, button]] of Object.entries(defaults) ) {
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
};
