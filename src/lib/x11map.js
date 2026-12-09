// https://github.com/snes9xgit/snes9x/blob/dfaae046701d0cffeeb2c667e949e98a46889d64/docs/control-inputs.txt#L53
// https://tronche.com/gui/x/xlib/utilities/keyboard/XStringToKeysym.html
// https://github.com/D-Programming-Deimos/libX11/blob/master/c/X11/keysymdef.h

// map from js keycode to x11 key name
let x11Map = {
    32: "space", // space
    222: "apostrophe", // single quote
    188: "comma", // comma
    189: "minus", // minus
    190: "period", //period
    191: "slash", // slash
    192: "grave", // backtick
    48: "0", // 0-9
    49: "1",
    50: "2",
    51: "3",
    52: "4",
    53: "5",
    54: "6",
    55: "7",
    56: "8",
    57: "9",
    186: "semicolon", // semicolon
    187: "equal", // equal
    219: "bracketleft", // open bracket
    220: "backslash", // backslash
    221: "bracketright", // close bracket
    65: "a", // a-z
    66: "b",
    67: "c",
    68: "d",
    69: "e",
    70: "f",
    71: "g",
    72: "h",
    73: "i",
    74: "j",
    75: "k",
    76: "l",
    77: "m",
    78: "n",
    79: "o",
    80: "p",
    81: "q",
    82: "r",
    83: "s",
    84: "t",
    85: "u",
    86: "v",
    87: "w",
    88: "x",
    89: "y",
    90: "z",
    8: "BackSpace", // backspace
    9: "Tab", // tab
    13: "Return", // enter
    19: "Pause", // pause
    145: "Scroll_Lock", // scroll lock
    27: "Escape", // escape    
    36: "Home", // home
    37: "Left", // left
    38: "Up", // up
    39: "Right", // right
    40: "Down", // down
    33: "Page_Up", // page up
    34: "Page_Down", // page down
    35: "End", // end
    45: "Insert", // insert
    96: "KP_0", // numpad 0-9
    97: "KP_1",
    98: "KP_2",
    99: "KP_3",
    100: "KP_4",
    101: "KP_5",
    102: "KP_6",
    103: "KP_7",
    104: "KP_8",
    105: "KP_9",
    44: "Print",
    144: "Num_Lock",
    106: "KP_Multiply",
    107: "KP_Add",
    109: "KP_Subtract",
    110: "KP_Decimal",
    111: "KP_Divide",
    1000: "KP_Enter",
    112: "F1", // f 1-12
    113: "F2",
    114: "F3",
    115: "F4",
    116: "F5",
    117: "F6",
    118: "F7",
    119: "F8",
    120: "F9",
    121: "F10",
    122: "F11",
    123: "F12",
    16: "Shift_L", // Left Shift
    1001: "Shift_R", // Right Shift
    17: "Control_L", // Left Control
    1002: "Control_R", // Right Control
    18: "Alt_L", // Left Alt
    1003: "Alt_R", // Right Alt
    91: "Super_L", // Left Meta
    92: "Super_R", // Right Meta
    20: "Caps_Lock", // caps lock
    46: "Delete" // delete
};

// PS2 info
// https://github.com/PCSX2/pcsx2/blob/2af05a92f8046a5e9151bf014a9e0a9a8375032b/plugins/onepad/Linux/ini.cpp#L30
// https://github.com/PCSX2/pcsx2/blob/2af05a92f8046a5e9151bf014a9e0a9a8375032b/plugins/onepad/onepad.h#L77

// This is the map to the actual codes rather than just their names
const x11CodeMap = {
    32: 0x0020, // space
    222: 0x0027, // single quote
    188: 0x002c, // comma
    189: 0x002d, // minus
    190: 0x002e, //period
    191: 0x002f, // slash
    192: 0x0060, // backtick
    48: 0x0030, // 0-9
    49: 0x0031,
    50: 0x0032,
    51: 0x0033,
    52: 0x0034,
    53: 0x0035,
    54: 0x0036,
    55: 0x0037,
    56: 0x0038,
    57: 0x0039,
    186: 0x003b, // semicolon
    187: 0x003d, // equal
    219: 0x005b, // open bracket
    220: 0x005c, // backslash
    221: 0x005d, // close bracket
    65: 0x0061, // a-z
    66: 0x0062,
    67: 0x0063,
    68: 0x0064,
    69: 0x0065,
    70: 0x0066,
    71: 0x0067,
    72: 0x0068,
    73: 0x0069,
    74: 0x006a,
    75: 0x006b,
    76: 0x006c,
    77: 0x006d,
    78: 0x006e,
    79: 0x006f,
    80: 0x0070,
    81: 0x0071,
    82: 0x0072,
    83: 0x0073,
    84: 0x0074,
    85: 0x0075,
    86: 0x0076,
    87: 0x0077,
    88: 0x0078,
    89: 0x0079,
    90: 0x007a,
    8: 0xff08, // backspace
    9: 0xff09, // tab
    13: 0xff0d, // enter
    19: 0xff13, // pause
    145: 0xff14, // scroll lock
    27: 0xff1b, // escape    
    36: 0xff50, // home
    37: 0xff51, // left
    38: 0xff52, // up
    39: 0xff53, // right
    40: 0xff54, // down
    33: 0xff55, // page up
    34: 0xff56, // page down
    35: 0xff57, // end
    45: 0xff63, // insert
    96: 0xffb0, // numpad 0-9
    97: 0xffb1,
    98: 0xffb2,
    99: 0xffb3,
    100: 0xffb4,
    101: 0xffb5,
    102: 0xffb6,
    103: 0xffb7,
    104: 0xffb8,
    105: 0xffb9,
    44: 0xff61,
    144: 0xff7f,
    106: 0xffaa,
    107: 0xffab,
    109: 0xffad,
    110: 0xffae,
    111: 0xffaf,
    1000: 0xff8d,
    112: 0xffbe, // f 1-12
    113: 0xffbf,
    114: 0xffc0,
    115: 0xffc1,
    116: 0xffc2,
    117: 0xffc3,
    118: 0xffc4,
    119: 0xffc5,
    120: 0xffc6,
    121: 0xffc7,
    122: 0xffc8,
    123: 0xffc9,
    16: 0xffe1, // Left Shift
    1001: 0xffe2, // Right Shift
    17: 0xffe3, // Left Control
    1002: 0xffe4, // Right Control
    18: 0xffe9, // Left Alt
    1003: 0xffea, // Right Alt
    91: 0xffeb, // Left Meta
    92: 0xffec, // Right Meta
    20: 0xffe5, // caps lock
    46: 0xffff // delete
}
const volumeKeys = {1004: "XF86AudioLowerVolume", 1005: "XF86AudioRaiseVolume", 1006: "XF86AudioMute"};
// XInput2 and OnePAD read level zero of the X11 keymap, including on the keypad.
const levelZeroNames = { ...x11Map };
const levelZeroCodes = { ...x11CodeMap };
for( const [key, name, code] of [
    [96, "KP_Insert", 0xff9e], [97, "KP_End", 0xff9c], [98, "KP_Down", 0xff99],
    [99, "KP_Next", 0xff9b], [100, "KP_Left", 0xff96], [101, "KP_Begin", 0xff9d],
    [102, "KP_Right", 0xff98], [103, "KP_Home", 0xff95], [104, "KP_Up", 0xff97],
    [105, "KP_Prior", 0xff9a], [110, "KP_Delete", 0xff9f]
] ) {
    levelZeroNames[key] = name;
    levelZeroCodes[key] = code;
}
module.exports = {
    "names": x11Map,
    "codes": x11CodeMap,
    levelZeroNames,
    levelZeroCodes,
    volumeKeys,
    // Send the unshifted keypad key to xdotool so X11 applies the host's Num Lock state.
    // Asking xdotool for KP_0 etc. makes it synthesize Shift, reversing Num Lock.
    "inputNames": { ...levelZeroNames, ...volumeKeys }
}
