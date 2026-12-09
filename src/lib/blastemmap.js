// map from js key code to vbam code
let blastemMap = {
    32: "space", // space
    222: "'", // single quote
    188: ",", // comma
    189: "-", // minus
    190: ".", // period
    191: "/", // slash
    192: "`", // backtick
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
    186: ";", // semicolon
    187: "=", // equal
    219: "[", // open bracket
    220: "\\", // backslash
    221: "]", // close bracket
    65: "a", // a-z
    66: "b",
    67: "c",
    68: "d",
    69: "e",
    70: "g",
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
    8: "backspace", // backspace
    9: "tab", // tab
    13: "enter", // enter
    19: "", // pause
    145: "", // scroll lock
    27: "esc", // escape    
    36: "home", // home
    37: "left", // left
    38: "up", // up
    39: "right", // right
    40: "down", // down
    33: "pageup", // page up
    34: "pagedown", // page down
    35: "end", // end
    45: "", // insert
    96: "np0", // numpad 0-9
    97: "np1",
    98: "np2",
    99: "np3",
    100: "np4",
    101: "np5",
    102: "np6",
    103: "np7",
    104: "np8",
    105: "np9",
    44: "",
    144: "",
    106: "np*",
    107: "np+",
    109: "np-",
    110: "np.",
    111: "np/",
    1000: "npenter",
    112: "f1",
    113: "f2",
    114: "f3",
    115: "f4",
    116: "f5",
    117: "f6",
    118: "f7",
    119: "f8",
    120: "f9",
    121: "f10",
    122: "f11",
    123: "f12",
    16: "lshift", // Left Shift
    1001: "rshift", // Right Shift
    17: "lctrl", // Left Control
    1002: "rctrl", // Right Control
    18: "lalt", // Left Alt
    1003: "ralt", // Right Alt
    91: "", // Left Meta
    92: "", // Right Meta
    20: "", // caps lock
    46: "delete" // delete
};
module.exports = blastemMap;
