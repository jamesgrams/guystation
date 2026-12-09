// https://github.com/hrydgard/ppsspp/blob/aa927e0681ed76fec3b540218981a2c407a78e47/ext/native/input/keycodes.h
const fs = require('fs');

// map from js key code to ppsspp number
let ppssppMap = {
    32: 62, // space
    222: 75, // single quote
    188: 55, // comma
    189: 81, // Qt maps both minus keys to NKCODE_PLUS
    190: 158, // Qt maps both periods to NKCODE_NUMPAD_DOT
    191: 76, // slash
    192: 68,// backtick
    48: 7, // 0-9
    49: 8,
    50: 9,
    51: 10,
    52: 11,
    53: 12,
    54: 13,
    55: 14,
    56: 15,
    57: 16,
    186: 74, // semicolon
    187: 70, // equal
    219: 71, // open bracket
    220: 73, // backslash
    221: 72, // close bracket
    65: 29, // a-z
    66: 30,
    67: 31,
    68: 32,
    69: 33,
    70: 34,
    71: 35,
    72: 36,
    73: 37,
    74: 38,
    75: 39,
    76: 40,
    77: 41,
    78: 42,
    79: 43,
    80: 44,
    81: 45,
    82: 46,
    83: 47,
    84: 48,
    85: 49,
    86: 50,
    87: 51,
    88: 52,
    89: 53,
    90: 54,
    8: 67, // backspace
    9: 61, // tab
    13: 66, // enter
    19: null, // Pause and Scroll Lock are not forwarded by the Qt frontend
    145: null,
    27: 111, // escape    
    36: 122, // home
    37: 21, // left
    38: 19, // up
    39: 22, // right
    40: 20, // down
    33: 92, // page up
    34: 93, // page down
    35: 123, // end
    45: 124, // insert
    96: 7, // Qt forwards keypad digits as ordinary digits with Num Lock on
    97: 8,
    98: 9,
    99: 10,
    100: 11,
    101: 12,
    102: 13,
    103: 14,
    104: 15,
    105: 16,
    // The bundled Qt frontend only forwards the keypad keys below with numeric bindings.
    // Its Qt::Key_Minus entry emits NKCODE_PLUS for both minus keys.
    44: null,
    144: null,
    106: null,
    107: null,
    109: 81,
    110: 158,
    111: 76,
    1000: 160,
    // F1–F12 are frontend shortcuts or unhandled, so have no game bindings.
    // The bundled Qt frontend reports the same code for both sides and skips Meta.
    16: 59, // Left Shift
    1001: 59, // Right Shift
    17: 113, // Left Control
    1002: 113, // Right Control
    18: 57, // Left Alt
    1003: 57, // Right Alt
    91: null, // Left Meta
    92: null, // Right Meta
    20: 115, // caps lock
    46: 112, // forward delete
    
};
// PPSSPP uses keycodes for buttons too
// we'll put in this array, since they aren't real js keycodes
// https://docs.rs/sdl2-sys/0.32.6/sdl2_sys/enum.SDL_GameControllerButton.html - sdl uses enum for this class, so 0 == SDL_CONTROLLER_BUTTON_A == NKCODE_BUTTON_2 (according to link below)
// https://github.com/hrydgard/ppsspp/blob/aa927e0681ed76fec3b540218981a2c407a78e47/SDL/SDLJoystick.cpp#L101
// https://github.com/hrydgard/ppsspp/blob/aa927e0681ed76fec3b540218981a2c407a78e47/ext/native/input/keycodes.h
// go from sdl to ppsspp
let ppssppButtonMap = {
    "a": 189, // BUTTON_A -> NKCODE_2
    "b": 190, // BUTTON_B -> NKCODE_3
    "x": 191, // BUTTON_X -> NKCODE_4
    "y": 188, // BUTTON_Y -> NKCODE_1
    "back": 196, // BUTTON_BACK (select) -> NKCODE_9
    "guide": 4, // BUTTON_GUIDE -> NKCODE_BACK
    "start": 197, // BUTTON_START -> NKCODE_BUTTON_10
    "leftstick": 106, // BUTTON_LEFTSTICK -> NKCODE_BUTTON_THUMBL
    "rightstick": 107, // BUTTON_RIGHTSTICK -> NKCODE_BUTTON_THUMBR
    "leftshoulder": 193, // BUTTON_LEFTSHOULDER -> NKCODE_BUTTON_6
    "rightshoulder": 192, // BUTTON_RIGHTSHOULDER -> NKCODE_BUTTON_5
    "dpup": 19, // SDL_CONTROLLER_BUTTON_DPAD_UP -> NKCODE_DPAD_UP
    "dpdown": 20, // SDL_CONTROLLER_BUTTON_DPAD_DOWN -> NKCODE_DPAD_DOWN
    "dpleft": 21, // SDL_CONTROLLER_BUTTON_DPAD_LEFT -> NKCODE_DPAD_LEFT
    "dpright": 22, // SDL_CONTROLLER_BUTTON_DPAD_RIGHT -> NKCODE_DPAD_RIGHT

    "lefttrigger": 4008, // if we try to map a button that is a button on our controller, but considered a trigger by the sdl standardized controller
    "righttrigger": 4010, // these two are derived from experimentation,
    // we also have to map axis as the axis on the controller might not map to the sdl controller axis nums
    // left x is the left stick's x axis
    "leftx": 4000, // for negative, it is 4001
    "lefty": 4002,
    "rightx": 4004,
    "righty": 4006
};

// SDL can map a physical input directly to half a stick, e.g. -leftx:h0.8.
function sdlControlCode(name, negative = false) {
    if( !name ) return;
    if( name[0] === "-" || name[0] === "+" ) {
        negative = name[0] === "-";
        name = name.slice(1);
    }
    const code = ppssppButtonMap[name];
    if( code !== undefined ) return code >= 4000 && negative ? code + 1 : code;
}

function gamepadCode(controller, type, input, browserInput) {
    if( type === "button" ) return sdlControlCode(controller[input]);
    const match = /^(\d+)([+-])$/.exec(input);
    if( !match ) return;
    const axis = "a" + match[1];
    const direction = match[2];
    const half = controller[direction + axis];
    const inverted = controller[axis + "~"];
    const name = half || inverted || controller[axis];
    const code = sdlControlCode(name, !half && (inverted ? direction === "+" : direction === "-"));
    if( code !== undefined ) return code;
    // Chrome exposes an SDL hat as four standard buttons. Saved profiles retain
    // that button number even when the Linux binding describes a signed axis.
    const hat = { 12: "h0.1", 13: "h0.4", 14: "h0.8", 15: "h0.2" }[browserInput];
    return sdlControlCode(controller[hat]);
}
// With PPSSPP, you don't map controller button numbers to PSP controls.
// You map controller button NAMES to PSP controls. What each number's name is depends on the controller.
// So where usually you just need a button number to map, with PPSSPP you need a button number and which
// controller it is.

// The JS Gamepad API will only give us vendor and product code
// These make up a portion of the SDL GUID (see here: http://bazaar.launchpad.net/~taktaktaktaktaktaktaktaktaktak/+junk/joystickguid/view/head:/joystickguid.rb)
// So keys are just the portion based on the vendor and product code, seperated by a dash instead of four zeros
// We had to remove some duplicates that wouldn't be duplicates if we had other info like bus types
// But this should help us to maintain the functionality PPSSPP has built in to map button names to psp buttons
// rather than just button numbers - to try to make it easier to switch between controllers.
// I removed Gamestop Gamepad and Xbox Gamepad (userspace driver) too because that format didn't make sense.
// Based on the linux list here: https://github.com/hrydgard/ppsspp/blob/f2bfaeb8740d2aba548138c4d9b77932199cc7cf/assets/gamecontrollerdb.txt
// I had to remove some duplicate keys in the maps too and just preferred the first ones
// We wouldn't need all this if we emptied the controller database to just have the generic controller
// in that case, we'd always know how to get the NKCODE just from a controller button (we map NKCODEs to psp buttons)
// but we are trying to keep PPSSPP's nice functions which translate across controllers
// the first one is default: https://github.com/hrydgard/ppsspp/blob/aa927e0681ed76fec3b540218981a2c407a78e47/SDL/SDLJoystick.cpp#L60

let ppssppControllerMap = {
    "default": {
        "3": "x",
        "0": "a",
        "1": "b",
        "2": "y",
        "8": "back",
        "10": "guide",
        "9": "start",
        "15": "dpleft",
        "14": "dpdown",
        "16": "dpright",
        "13": "dpup",
        "4": "leftshoulder",
        "a2": "lefttrigger",
        "6": "rightshoulder",
        "a5": "righttrigger",
        "7": "leftstick",
        "12": "rightstick",
        "a0": "leftx",
        "a1": "lefty",
        "a3": "rightx",
        "a4": "righty"
    }
};

// the database is downloaded with ppsspp, so we can actually just parse that
function generateControllerMap( controllerDbLocation ) {
    let dbContents;
    try {
        dbContents = fs.readFileSync(controllerDbLocation, "utf8");
    }
    catch(err) {
        if( err.code === "ENOENT" ) return ppssppControllerMap;
        throw err;
    }
    let dbLines = dbContents.split("\n");
    for( let line of dbLines ) {
        if( line.match(/platform:Linux/) ) {
            let lineParts = line.split(",");
            let guid = lineParts[0];
            let guidPortion = guid.match(/[a-f\d]{8}([a-f\d]{4})0000([a-f\d]{4})0000[a-f\d]{8}/);
            if( guidPortion ) {
                let guidKey = guidPortion[1] + "-" + guidPortion[2];
                // do not allow for duplicates
                if( !ppssppControllerMap[guidKey] ) {
                    // parse out the data
                    let controllerMap = {};
                    for( let part of lineParts ) {
                        // get the controls
                        if( part.match(":") && !part.match("platform") ) {
                            let partPair = part.split(":");
                            let pspButton = partPair[0];
                            let userButton = partPair[1];
                            userButton = userButton.replace("b",""); // don't need to denote button - implied
                            // don't allow duplcate keys - take the first one
                            if( !controllerMap[userButton] ) {
                                controllerMap[userButton] = pspButton;
                            }
                        }
                    }
                    ppssppControllerMap[guidKey] = controllerMap;
                }
            }
        }
    }
    return ppssppControllerMap;
}

module.exports = {
    "keys": ppssppMap,
    "buttons": ppssppButtonMap,
    gamepadCode,
    "generateControllerMap": generateControllerMap
}
