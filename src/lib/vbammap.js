// map from js key code to vbam code
let vbamMap = {
    32: "SPACE", // space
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
    65: "A", // a-z
    66: "B",
    67: "C",
    68: "D",
    69: "E",
    70: "F",
    71: "G",
    72: "H",
    73: "I",
    74: "J",
    75: "K",
    76: "L",
    77: "M",
    78: "N",
    79: "O",
    80: "P",
    81: "Q",
    82: "R",
    83: "S",
    84: "T",
    85: "U",
    86: "V",
    87: "W",
    88: "X",
    89: "Y",
    90: "Z",
    8: "BACK", // backspace
    9: "TAB", // tab
    13: "ENTER", // enter
    19: "PAUSE",
    145: "SCROLL_LOCK",
    27: "ESCAPE", // escape    
    36: "HOME", // home
    37: "LEFT", // left
    38: "UP", // up
    39: "RIGHT", // right
    40: "DOWN", // down
    33: "PAGEUP", // page up
    34: "PAGEDOWN", // page down
    35: "END", // end
    45: "INSERT", // insert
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
    44: "PRINT",
    144: "NUM_LOCK",
    106: "KP_MULTIPLY",
    107: "KP_ADD",
    109: "KP_SUBTRACT",
    110: "KP_DECIMAL",
    111: "KP_DIVIDE",
    1000: "KP_ENTER",
    112: "F1",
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
    16: "SHIFT", // Left Shift
    1001: "SHIFT", // Right Shift
    17: "CTRL", // Left Control
    1002: "CTRL", // Right Control
    18: "ALT", // Left Alt
    1003: "ALT", // Right Alt
    91: "", // Left Meta
    92: "", // Right Meta
    20: "", // caps lock
    46: "DELETE" // delete
};
module.exports = vbamMap;
