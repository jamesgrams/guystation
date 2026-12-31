var SPACING = 400;
var EXPAND_COUNT = 10; // Number to expand on each side of the selected element - Note: We may actually expand more than this. We need to have a number of items divisble by the number of systems for the loop to work properly.
var ROM_READ_ERROR = "An error ocurred reading the ROM file.";
var BUBBLE_SCREENSHOTS_INTERVAL = 10000;
var QUIT_TIME = 2500; // Time to hold escape to quit a game
var SCREENCAST_TIME = 5000; // Time to hold enter to screencast a game in fullscreen.
var GAMEPAD_INTERVAL = 500;
var GAMEPAD_INPUT_INTERVAL = 10;
var TV_WAKE_COOLDOWN_MS = 10000;
var TV_DISCONNECT_DELAY_MS = 1500;
var TV_POWER_CHORD_MS = 250;
// The standard Gamepad layout and Linux's raw Wii U Pro layout agree on these.
var TV_MINUS_BUTTON = 8;
var TV_R_BUTTON = 5;
var SCREENCAST_GAMEPAD_INPUT_INTERVAL = 4;
var REDRAW_INTERVAL = 10000;
var FOCUS_NEXT_INTERVAL = 500;
var DPAD_BUTTON_WAIT = 60; // Some pads report the axis a few polls before the matching button.
var BLOCK_MENU_MOVE_INTERVAL = 250;
var GAMEPAD_AXIS_REFRESH_INTERVAL = 1000;
var BROWSER_ADDRESS_HEARTBEAT_TIME = 500;
var TABS_HEARTBEAT_TIME = 500;
var SEARCH_TIMEOUT_TIME = 350;
var UUID = "7c0bb0113f6249f7b3ce3d550d1f3771"; // no non-url safe characters in here please
var SERVER_PLAYLIST_SEPERATOR = "2wt21ionvmae7ugc10bme9";
var MARQUEE_TIMEOUT_TIME = 1000;
var MARQUEE_PIXELS_PER_SECOND = 50;
var HEADER_MARQUEE_PIXELS_PER_SECOND = 250;
var TABINDEX_TIMEOUT = 10000;
var HEADER_MARQUEE_TIMEOUT_TIME = 250;
var RESET_CANCEL_STREAMING_INTERVAL = 1000; // reset the cancellation of streaming every second
var SCREENCAST_GAMEPAD_RETRY_INTERVAL = 5000;
var SCREENCAST_GAMEPAD_REQUEST_TIMEOUT = 5000;
var SHOW_PREVIEW_TIMEOUT = 1000;
var PREVIEW_ANIMATION_TIME = 1000;
var TOUCH_TIMEOUT_TIME = 400;
var SCROLL_NEEDED = 50;
var TOUCH_NEEDED = 75;
var RELOAD_MESSAGES_INTERVAL = 5000;
var CHATTING_MESSAGES_INTERVAL = 1000;
var SCREENCAST_AXIS_FUZZINESS = 15;
var MAX_JOYSTICK_VALUE = 128;
// Pipeline a few frames across a round trip and coalesce further movement locally.
var MAX_UNACKED_MOUSE_MOVES = 3;
var AXIS_MIN_TO_BE_BUTTON = 0.5; // we have to be at least 0.5 beyond the last value to set
var EZ_AXIS_ALLOW_FOR_NEXT_INPUT = 0.2; // we will set the last value within this much (allowing for another set), or when we set
var CHANGES_DETECTED = "Changes detected";
var MEDIA_RECORDER_TIMESLICE = 250;
var RTMP_STATUS_INTERVAL = 1000;
var CONTENT_HINT = "motion";
var SORT_PLAYTIME = "totalPlaytime";
var SORT_RECENT = "mostRecentPlaytime";
var RECENT_SYSTEM = "recent";
var RECENT_LIMIT = 20;
var KEY_BUTTON_EXTRA = 20; // the extra size in pixels of a key button to a regular button
var MIN_STREAM_SEARCH_LENGTH = 3;
var DOUBLE_TAP_TIME = 500;
var WATCH_TIME_INTERVAL = 10000;
var MIN_VIDEO_DURATION_FOR_TIMESTAMP = 480;
var SECONDS_ENDED = 300;
var STOPWORDS = ["i", "me", "my", "myself", "we", "our", "ours", "ourselves", "you", "your", "yours", "yourself", "yourselves", "he", "him", "his", "himself", "she", "her", "hers", "herself", "it", "its", "itself", "they", "them", "their", "theirs", "themselves", "what", "which", "who", "whom", "this", "that", "these", "those", "am", "is", "are", "was", "were", "be", "been", "being", "have", "has", "had", "having", "do", "does", "did", "doing", "a", "an", "the", "and", "but", "if", "or", "because", "as", "until", "while", "of", "at", "by", "for", "with", "about", "against", "between", "into", "through", "during", "before", "after", "above", "below", "to", "from", "in", "out", "over", "under", "again", "further", "then", "once", "here", "there", "when", "where", "why", "how", "all", "any", "both", "each", "few", "more", "most", "other", "some", "such", "no", "nor", "not", "only", "own", "same", "so", "than", "too", "very", "s", "t", "can", "will", "just", "don", "should", "now", "on", "off", "up", "down"];
var searchStopWords = new RegExp('\\b(' + STOPWORDS.join('|') + ')\\b', 'g');
var KEYCODES = {
    '0': 48,
    '1': 49,
    '2': 50,
    '3': 51,
    '4': 52,
    '5': 53,
    '6': 54,
    '7': 55,
    '8': 56,
    '9': 57,
    '!': 161,
    '#': 163,
    '$': 164,
    '*': 170,
    ':': 58,
    '<': 60,
    '?': 193,
    'L⌘': 91,
    'R⌘': 92,
    '^': 160,
    'A': 65,
    '+': 107,
    '⎇': 18, // Alt
    'R Alt': 1003,
    "'": 222,
    'B': 66,
    '\\': 220,
    '⌫': 8, // Backspace
    '`': 192, // Backtick
    '⎊': 3, // Break
    'C': 67,
    '⇪': 20, // Caps Lock
    ']': 221,
    ',': 188,
    '✲': 17, // Control
    'R Ctrl': 1002,
    'D': 68,
    '-': 189,
    '⬇': 40, // Down Arrow
    'E': 69,
    '↵': 13, // Enter
    '=': 187,
    '⎋': 27, // Escape
    'F': 70,
    'F1': 112,
    'F2': 113,
    'F3': 114,
    'F4': 115,
    'F5': 116,
    'F6': 117,
    'F7': 118,
    'F8': 119,
    'F9': 120,
    'F10': 121,
    'F11': 122,
    'F12': 123,
    'F13': 124,
    'F14': 125,
    'F15': 126,
    'F16': 127,
    'F17': 128,
    'F18': 129,
    'F19': 130,
    'F20': 131,
    'F21': 132,
    'F22': 133,
    'F23': 134,
    'F24': 135,
    '/': 191,
    'G': 71,
    'H': 72,
    'I': 73,
    'J': 74,
    'K': 75,
    'L': 76,
    '⬅': 37, // Left Arrow
    'M': 77,
    'N': 78,
    'O': 79,
    '[': 219,
    'P': 80,
    '.': 190,
    'Q': 81,
    'R': 82,
    '➡': 39, // Right Arrow
    'S': 83,
    ';': 186,
    '⇧': 16, // Shift
    'R Shift': 1001,
    '␣': 32, // Space
    'T': 84,
    '↹': 9, // Tab
    'U': 85,
    '⬆': 38, // Up Arrow
    'V': 86,
    'W': 87,
    'X': 88,
    'Y': 89,
    'Z': 90,
    '~': 171,
    'Home': 36,
    'End': 35,
    'PgUp': 33,
    'PgDn': 34,
    'Ins': 45,
    'Del': 46,
    'PrtSc': 44,
    'Pause': 19,
    'ScrLk': 145,
    'Vol -': 1004,
    'Vol +': 1005,
    'Mute': 1006,
    'NumLk': 144,
    'Num 0': 96,
    'Num 1': 97,
    'Num 2': 98,
    'Num 3': 99,
    'Num 4': 100,
    'Num 5': 101,
    'Num 6': 102,
    'Num 7': 103,
    'Num 8': 104,
    'Num 9': 105,
    'Num *': 106,
    'Num +': 107,
    'Num -': 109,
    'Num .': 110,
    'Num /': 111,
    'Num ↵': 1000 // GuyStation code for keypad Enter. Browsers give both Enter keys keyCode 13.
}
// These buttons may not be in the same places on your controller
// Their names are taken straight from Linux: https://github.com/torvalds/linux/blob/master/include/uapi/linux/input-event-codes.h
var PADCODES = {
    'Ⓐ': 0x130,
    'Ⓑ': 0x131,
    'Ⓧ': 0x133,
    'Ⓨ': 0x134,
    'Ⓛ': 0x136,
    'Ⓡ': 0x137,
    '🅛': 0x138,
    '🅡': 0x139, // right trigger 2
    '🔘': 0x13a, // select
    '⭐': 0x13b, // start
    '🏠': 0x13c, //mode 
    '🅻': 0x13d,
    '🆁': 0x13e, // thumb right trigger
    '▲': 0x220, // dpad up
    '▼': 0x221, // dpad down
    '◀': 0x222, // dpad left
    '▶': 0x223, // dpad right
    '🕹️L': 1, // there's special logic for these analog pads based on their names, so be careful when changing them
    '🕹️R': 2 // they aren't used for sending button values - they are only used for the mobile virtual controller
}
// These are only used when the client has a controller that we map the axis
// The virtual controller uses the left and right axis padcode
var AXISCODES = {
    "🕹️X": 0x00,
    "🕹️Y": 0x01,
    "🕹️X2": 0x03,
    "🕹️Y2": 0x04
}
// These are the buttons that will be used
var EZ_EMULATOR_CONFIG_BUTTONS = [
    'A',
    'B',
    'X',
    'Y',
    'L',
    'R',
    'L2',
    'R2',
    'Select',
    'Start',
    'L3',
    'R3',
    'Up',
    'Down',
    'Left',
    'Right',
    'Axis X-',
    'Axis X+',
    'Axis Y-',
    'Axis Y+',
    'Axis X2-',
    'Axis X2+',
    'Axis Y2-',
    'Axis Y2+',
    'Screenshot'
];
var MENU_LOCAL = "local menu"
var EZ_SYSTEMS = [
    "3ds",
    "browser",
    "gba",
    "menu",
    MENU_LOCAL,
    "n64",
    "nds",
    "nes",
    "ngc",
    "ps1",
    "ps2",
    "psp",
    "sg",
    "snes",
    "wii"
];
var EZ_SYSTEMS_NO_LOCAL_MENU = [];
for( var i=0; i<EZ_SYSTEMS.length; i++ ) {
    if( EZ_SYSTEMS[i] != MENU_LOCAL ) EZ_SYSTEMS_NO_LOCAL_MENU.push( EZ_SYSTEMS[i] );
} 
var EZ_REGEX = /([^\(]+)\(([^\)]+)\)(-([^\-]+)-([^\-]+)(-([^\(]+)\(([^\)]+)\))?)?/;
var KEYCODE_MAP = {
    32: "Space", // space
    222: "Apostrophe", // single quote
    188: "Comma", // comma
    189: "Minus", // minus
    190: "Period", //period
    191: "Slash", // slash
    192: "Backtick", // backtick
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
    186: "Semicolon", // semicolon
    187: "Equals", // equal
    219: "Bracketleft", // open bracket
    220: "Backslash", // backslash
    221: "Bracketright", // close bracket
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
    8: "Backspace", // backspace
    9: "Tab", // tab
    13: "Return", // enter
    19: "Pause", // pause
    145: "Scroll Lock", // scroll lock
    27: "Escape", // escape    
    36: "Home", // home
    37: "Left", // left
    38: "Up", // up
    39: "Right", // right
    40: "Down", // down
    33: "Page Up", // page up
    34: "Page Down", // page down
    35: "End", // end
    45: "Insert", // insert
    44: "Print Screen",
    144: "Num Lock",
    96: "KP 0", // numpad 0-9
    97: "KP 1",
    98: "KP 2",
    99: "KP 3",
    100: "KP 4",
    101: "KP 5",
    102: "KP 6",
    103: "KP 7",
    104: "KP 8",
    105: "KP 9",
    106: "KP *",
    107: "KP +",
    109: "KP -",
    110: "KP .",
    111: "KP /",
    1000: "KP Enter",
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
    16: "Shift L", // shift = left shift
    1001: "Shift R",
    17: "Control L", // control = left control
    1002: "Control R",
    20: "Caps Lock", // caps lock
    91: "Meta L", // meta (cmd/windows) = left meta
    92: "Meta R",
    18: "Alt L", // alt = left alt
    1003: "Alt R",
    46: "Delete" // delete
};
// Firefox uses non-standard keys
var FIREFOX_TO_STANDARD_KEYCODE_MAP = {
    59: 186, // ;
    61: 187, // =
    173: 189 // -
};
var PHYSICAL_KEYCODES = {
    Numpad0: 96, Numpad1: 97, Numpad2: 98, Numpad3: 99, Numpad4: 100,
    Numpad5: 101, Numpad6: 102, Numpad7: 103, Numpad8: 104, Numpad9: 105,
    NumpadMultiply: 106, NumpadAdd: 107, NumpadSubtract: 109,
    NumpadDecimal: 110, NumpadDivide: 111, NumpadEnter: 1000,
    ShiftLeft: 16, ShiftRight: 1001, ControlLeft: 17, ControlRight: 1002,
    AltLeft: 18, AltRight: 1003, MetaLeft: 91, MetaRight: 92, OSLeft: 91, OSRight: 92
};
var MODIFIER_BY_KEYCODE = {
    16: "Shift", 17: "Control", 18: "Alt", 91: "Meta", 92: "Meta", 93: "Meta", 224: "Meta", 225: "Alt"
};
var SCREENCAST_VOLUME_KEYS = {
    AudioVolumeDown: KEYCODES["Vol -"], VolumeDown: KEYCODES["Vol -"],
    AudioVolumeUp: KEYCODES["Vol +"], VolumeUp: KEYCODES["Vol +"],
    AudioVolumeMute: KEYCODES.Mute, VolumeMute: KEYCODES.Mute
};
// default mobile key mapping
// 375 x 667 is what the buttons are set up with
var TRUE_DEFAULT_KEY_MAPPING_WIDTH = 375;
var TRUE_DEFAULT_KEY_MAPPING_HEIGHT = 667;
var DEFAULT_KEY_MAPPING_PORTRAIT = [{"key":"Ⓨ","x":184,"y":585},{"key":"Ⓧ","x":257,"y":546},{"key":"Ⓐ","x":330,"y":583},{"key":"Ⓑ","x":257,"y":619},{"key":"🕹️L","x":71,"y":594},{"key":"🕹️R","x":305,"y":437},{"key":"Ⓡ","x":338,"y":260},{"key":"🅡","x":337,"y":187},{"key":"Ⓛ","x":37,"y":258},{"key":"🅛","x":37,"y":185},{"key":"🔘","x":148,"y":181},{"key":"⭐","x":229,"y":181},{"key":"⎋","x":105,"y":98},{"key":"↵","x":275,"y":97}];
var DEFAULT_KEY_MAPPING_LANDSCAPE = [{"key":"▲","x":143,"y":152},{"key":"◀","x":70,"y":191},{"key":"▶","x":216,"y":189},{"key":"▼","x":143,"y":225},{"key":"🕹️L","x":66,"y":310},{"key":"🔘","x":179,"y":335},{"key":"⭐","x":252,"y":335},{"key":"Ⓑ","x":553,"y":336},{"key":"Ⓐ","x":626,"y":301},{"key":"Ⓨ","x":480,"y":302},{"key":"Ⓧ","x":553,"y":263},{"key":"🕹️R","x":532,"y":161},{"key":"Ⓡ","x":425,"y":37},{"key":"🅡","x":498,"y":37},{"key":"Ⓛ","x":254,"y":37},{"key":"🅛","x":181,"y":37},{"key":"✲","x":42,"y":98},{"key":"S","x":625,"y":97}];
var CONTROLS_SET_MESSAGE = "Controls set for player";
var COULD_NOT_SET_CONTROLS_MESSAGE = "Could not set controls";
var SCALE_DOWN_TIMEOUT = 1000;
var AUTO_SCALE = "Auto (up to 720p)"; // Stored preference and value sent to streaming peers.
var AUTO_SCALE_LABEL = "Auto";
var SCALE_OPTIONS = [AUTO_SCALE, 1, 1.5, 2, 3, 4, 6];
var SCREENSAVER_MINUTES = ["0", "1", "5", "10", "15", "30"];
var CONTROLLER_CONNECT_OPTIONS = ["auto",0,1,2,3,4];
var MAX_TOUCH_COUNT = 3;
var VIDEO_DETECTION_WIDTH = 1920;
var VIDEO_DETECTION_HEIGHT = 1080;
var VIDEO_DETECTION_SCALE_DOWN_BY = 30;
var VIDEO_DIFF_WIDTH = VIDEO_DETECTION_WIDTH/VIDEO_DETECTION_SCALE_DOWN_BY;
var VIDEO_DIFF_HEIGHT = VIDEO_DETECTION_HEIGHT/VIDEO_DETECTION_SCALE_DOWN_BY;
var PIXEL_SCORE_THRESHOLD = 32;
var IMAGE_SCORE_THRESHOLD = 10;
var CAPTURE_INTERVAL = 2500;
var MOTION_DETECT_STILL_QUIT_THRESHOLD = 1000*60*5 / CAPTURE_INTERVAL;

var expandCountLeft; // We always need to have a complete list of systems, repeated however many times we want, so the loop works properly
var expandCountRight;
var systemsDict;
var systemsDictHash;
var systemsDictHashNoPlaytimeInfo;
var profilesDict;
var ip;
var disableMenuControls;
var enableModalControls;
var makingRequest = false;
var bubbleScreenshotsSet;
var focusInterval = null;
var pendingDpadAxis = null;
var closeModalCallback;
var currentAddress;
var browserAddressHeartbeat;
var tabsHeartbeat;
var navigating = false;
var activePageId = null;
var nonGameSystems = [];
var nonSaveSystems = ["browser", "media","pc", "dos", "steam"];
var keyboardMenuRepeat = {};
var gamepadMenuRepeats = [];
var gameInputActive = false;
var sampleHeldGameInputs = false;
var heldGameInputs = [];
var gamepadPollTimeout;
var tvWake = {id: "", buttons: []};
var tvPowerOff = {id: "", pads: new Set()};
var localTvPadCount = null;
var currentSearch = "";
var searchTimeout;
var marqueeTimeoutTitle;
var marqueeTimeoutFolder;
var headerMarqueeTimeout;
var socket;
var isServer = false;
var resetCancelStreamingInterval;
var scrollVerticalTotal = 0;
var scrollHorizontalTotal = 0;
var touchResetTimeout;
var messages = [];
var messagesHaveEarlier = false;
var clearedMessageId = 0;
var fetchedMessages = false;
var swRegistration;
var autoplayMedia = false; // manually force autoplay on remote media
var fullscreenPip = false;
var localBrowserPlayer = null;
var voiceRecording = false;
var rtmpRecorder = null;
var rtmpStatusInterval = null;
var currentConnectedVirtualControllers = 0;
var screencastPadSlots = [];
var switch2ScreencastActive = false;
var switch2ScreencastButtonMaps = new Map();
// Forward physical buttons to their corresponding Nintendo labels on the virtual pad.
// Standard face buttons arrive in B/A/Y/X order on a Nintendo layout, raw Wii U in B/A/X/Y.
var switch2StandardButtonMap = {0: 1, 1: 0, 2: 3, 3: 2, 10: 11, 11: 12, 12: 13, 13: 14, 14: 15, 15: 16, 16: 10};
var switch2RawWiiUButtonMap = {0: 1, 1: 0};
var autoExpandScreencastPads = null;
var screencastViewerId;
var resumedScreencastSocketId;
var screencastSpeed = null;
var shadowViewer = null;
var shadowSession = null;
var shadowSystems = null;
var shadowPlayerCounts = {};
var shadowLaunchLocks = {};
var shadowGames = [];
var tvGame = null;
var shadowVisits = [];
var touchCount = 0;
var touchDirection = null;
var screencastCounter = 0;
var sendChannel = null;
var stopScreencastPointer;
var lastGamepadAxisRefresh = 0;
var didRestart = false;
var didGetStream = false;
var captureInterval = null;
var motionSettingApplied = false;
var motionDetectGameLaunched = false;
var motionDetectGameStillCounter = 0;
var remoteModeViewer = null;
var pendingScreencastOpen = null;

// at the root level keyed by controller number, then 
// keys are server values, values are client values
// it's a map of numbers so 0:2, 3:3:, etc. PADCODES index to controller button number.
// these are only used for the client's controller. No mapping is used for the virtual joypad created on phones. A sends button 0 and that's that.
// server axis will be prepended with an "a" as will client full axis
// when using an axis direction for a button, we will simply put that axis number and + or -
var screencastControllerMaps = {}; // allow the user to map button inputs on the client to buttons on the virtual controller (button 5 on the client xbox contrller goes to button 9 on the virtual controller)

var sambaUrl;
var serverIsSamba = false;

// Home shortcuts on the menu. A mapped Escape and a physical Home press
// can come from the same controller, so track their taps independently.
var escapeDown = null;
var padHomeTimers = new Map();
var slDown = null;
// Hold enter for 5 seconds to start streaming in fullscreen
var enterDown = null;
var menuSpaceStartingCast = false;
// Track the launch associated with a held controller button.
var heldMenuLaunches = [];
var menuLaunchTaps = new Map();
var profileTaps = [];

// These buttons need to be pressed again to trigger the action again
// These use the same keys as EZ config
var joyMapping = {
    "A": [1],
    "Start": [9],
    "Select": [8],
    "R": [5],
    "L": [4],
    "R2": [7],
    "L2": [6],
    "Up": [13],
    "Down": [14],
    "Left": [15],
    "Right": [16],
    "Axis X-": ["0-"],
    "Axis X+": ["0+"],
    "Axis Y-": ["1-"],
    "Axis Y+": ["1+"]
}
// This will be used for buttons that we need to be up again before calling what they do again
// This is specifically for the local GuyStation keyboard controls
var buttonsUp = {
    "keyboard": {
        "13": true, // Enter
        "32": true, // Spacebar
        "27": true // Escape
    }
};
var keysTime = {};
// This is an object with keys for each gamepad, and each gamepad having keys for each button
// which can be a number or a number+/- for an axis
var gamepadButtonsDown = {};
var gamepadButtonsPressed = {}; // same as down, but false after initial go through
var gamepadAxisLastValues = {};

/**
 * Bubble screenshots on the screen for the selected game.
 */
function bubbleScreenshots() {
    if( document.getElementById("systems").classList.contains("bookshelf") ) return;
    var currentSystemElement = document.querySelector(".system.selected");
    var currentGameElement = currentSystemElement.querySelector(".game.selected");
    if( currentGameElement ) {
        var currentSystem = gameSourceSystem(currentGameElement);
        if( nonSaveSystems.includes(currentSystem) ) return;
        
        var screenshots = getAllScreenshots( currentSystem, decodeURIComponent(currentGameElement.getAttribute("data-game")), parentsStringToArray(currentGameElement.getAttribute("data-parents")) );

        if( screenshots.length ) {
            var screenshot = screenshots[Math.floor(Math.random()*screenshots.length)];
            var img = document.createElement("img");
            img.setAttribute("src", screenshot);
            img.classList.add("screenshot");
            img.style.left = (Math.floor(Math.random()*2) ? Math.random()*20 : 80-Math.random()*20) + "%";
            document.body.appendChild(img);
            setTimeout( function() {
                img.parentElement.removeChild(img);
            }, 5000 ); // make sure this time matches the css
        }
    }
}

/**
 * Display a preview of the game.
 */
function displayGamePreview() {
    var currentGameElement = document.querySelector(".system.selected .game.selected");
    var currentPreview = document.querySelector(".game-preview:not(.game-preview-dying)");
    if( currentGameElement ) {
        var currentSystem = gameSourceSystem(currentGameElement);
        var currentGame = decodeURIComponent(currentGameElement.getAttribute("data-game"));
        var currentParents = parentsStringToArray(currentGameElement.getAttribute("data-parents"));
        var games = getGamesInFolder(currentParents, currentSystem);
        var gameDictEntry = games && games[currentGame];
        var previewName = gameDictEntry && (gameDictEntry.name || gameDictEntry.title || (gameDictEntry.favicon && currentGame));
        if( previewName && gameDictEntry.cover && gameDictEntry.cover.url ) {
            var cover = gameDictEntry.cover;
            var previewKey = JSON.stringify([currentSystem, currentParents, currentGame, cover.url, cover.width, cover.height,
                previewName, !!gameDictEntry.favicon, gameDictEntry.releaseDate, gameDictEntry.summary]);
            if( currentPreview && currentPreview.previewKey === previewKey ) return;

            var previewElement = document.createElement("div");
            previewElement.previewKey = previewKey;
            previewElement.classList.add("game-preview");
            if( gameDictEntry.favicon ) previewElement.classList.add("website-preview");
            previewElement.setAttribute("data-game", currentGameElement.getAttribute("data-game"));
            previewElement.setAttribute("data-system", currentSystem);
            previewElement.setAttribute("data-parents", currentGameElement.getAttribute("data-parents"));
            previewElement.onclick = function(e) {
                if( !disableMenuControls ) {
                    if( this.classList.contains("game-preview-clicked") ) {
                        this.classList.remove("game-preview-clicked");
                    }
                    else {
                        this.classList.add("game-preview-clicked");
                    }
                    e.stopPropagation();
                }
            }

            var previewImg = document.createElement("img");
            if( gameDictEntry.favicon ) previewImg.onerror = function() { this.remove(); };
            previewImg.setAttribute("src", gameDictEntry.cover.url);
            //previewImg.setAttribute("width", gameDictEntry.cover.width);
            //previewImg.setAttribute("height", gameDictEntry.cover.height);
            previewElement.appendChild(previewImg);

            var previewInfo = document.createElement("div");
            previewInfo.classList.add("game-preview-info");

            var previewTitle = document.createElement("div");
            previewTitle.classList.add("game-preview-title");
            previewTitle.innerText = previewName;
            previewInfo.appendChild(previewTitle);

            var previewReleaseDate;
            if( gameDictEntry.releaseDate ) {
                previewReleaseDate = document.createElement("div");
                previewReleaseDate.classList.add("game-preview-release-date");
                var releaseDate = new Date(1970, 0, 1);
                releaseDate.setSeconds( gameDictEntry.releaseDate );
                previewReleaseDate.innerText = releaseDate.toLocaleDateString();
                previewInfo.appendChild(previewReleaseDate);
            }

            previewElement.appendChild(previewInfo);
            document.body.appendChild(previewElement);

            // set timeout to force draw prior
            previewElement.showTimeout = setTimeout( function() {
                previewElement.classList.add("game-preview-shown");
                if( gameDictEntry.summary ) {
                    var previewSummary = document.createElement("div");
                    previewSummary.classList.add("game-preview-summary");
                    previewSummary.innerText = gameDictEntry.summary;
                    var imageWidth = 200; //make sure this matches the css
                    var imageHeight = gameDictEntry.cover.height/gameDictEntry.cover.width * imageWidth;
                    previewSummary.style.maxHeight = imageHeight - previewTitle.offsetHeight - (previewReleaseDate ? previewReleaseDate.offsetHeight : 0);
                    previewInfo.appendChild(previewSummary);
                }
            }, SHOW_PREVIEW_TIMEOUT );
        }
    }
    if( currentPreview ) {
        clearTimeout( currentPreview.showTimeout );
        currentPreview.classList.remove("game-preview-shown");
        currentPreview.classList.add("game-preview-dying");
        setTimeout( function() {
            currentPreview.parentElement.removeChild(currentPreview)
        }, PREVIEW_ANIMATION_TIME ); // make sure this matches the css
    }
}

// The menu only needs to know if a screenshot exists. Avoid building every
// URL and reading rendered save labels while scrolling through a folder.
function hasMenuScreenshots(system, row) {
    function hasScreenshots(entry) {
        if( !entry || entry.isPlaylist ) return false;
        if( entry.isFolder ) {
            for( var name of Object.keys(entry.games) ) {
                if( hasScreenshots(entry.games[name]) ) return true;
            }
            return false;
        }
        var save = entry.currentSave && entry.saves && entry.saves[entry.currentSave];
        return !!(save && save.screenshots && save.screenshots.length);
    }
    var games = getGamesInFolder(parentsStringToArray(row.getAttribute("data-parents")), system);
    return hasScreenshots(games && games[decodeURIComponent(row.getAttribute("data-game"))]);
}

/**
 * Get all screenshots
 * @param {string} currentSystem - the system the game is on
 * @param {HTMLElement} currentGameElement - the HTML element for the game
 */
function getAllScreenshots(system, game, parents) {
    if( !system || !game || !parents ) {
        return [];
    }

    var gameDictEntry = getGamesInFolder( parents, system )[game];

    var gameDictEntries = [];
    // if it is a folder, get some sub items
    if( gameDictEntry.isFolder ) {
        if( folderContainsRealGames(gameDictEntry.games) ) {
            var arr = [];
            var folderParents = parents;
            folderParents.push( gameDictEntry.game );
            getGamesInFolderRecursive(gameDictEntry.games, arr, folderParents, true);
            for( var i=0; i<arr.length; i++ ) {
                gameDictEntries.push( arr[i] );
            }
        }
    }
    else {
        gameDictEntry = JSON.parse(JSON.stringify(gameDictEntry));
        gameDictEntry.parents = parents;
        gameDictEntries.push(gameDictEntry);
    }

    var urls = [];
    for( var i=0; i<gameDictEntries.length; i++ ) {
        gameDictEntry = gameDictEntries[i];
        var currentGameElement = document.querySelector( '.system[data-system="'+system+'"] .game[data-game="'+encodeURIComponent(gameDictEntry.game)+'"][data-parents="'+parentsArrayToString(gameDictEntry.parents)+'"]');
        if( currentGameElement ) {
            var currentGame = decodeURIComponent(currentGameElement.getAttribute("data-game"));
            var currentSaveElement = currentGameElement.querySelector(".current-save");
            if( currentSaveElement ) {
                var currentSave = currentSaveElement.innerText;
                
                if( systemsDict[system]
                    && currentSave
                    && gameDictEntry
                    && gameDictEntry.saves
                    && gameDictEntry.saves[currentSave]
                    && gameDictEntry.saves[currentSave].screenshots
                    && gameDictEntry.saves[currentSave].screenshots.length ) {
                    
                    var currentParents = gameDictEntry.parents;
                    var screenshots = gameDictEntry.saves[currentSave].screenshots;
                    for( var j=0; j<screenshots.length; j++ ) {
                        var owner = gameDictEntry.saveOwner ? ["guystation-players", gameDictEntry.saveOwner] : [];
                        urls.push( ["systems", system, "games"].concat(currentParents, currentGame, owner, "saves", currentSave, "screenshots", screenshots[j]).map(encodeURIComponent).join("/") );
                    }

                }
            }
        }
    }

    return urls;
}

/**
 * Reset the bubble screenshots waiting period.
 */
function resetBubbleScreenshots() {
    if( bubbleScreenshotsSet ) {
        clearInterval( bubbleScreenshotsSet );
        bubbleScreenshotsSet = null;
    }
    if( isBookshelfView() ) return;
    bubbleScreenshotsSet = setInterval( bubbleScreenshots, BUBBLE_SCREENSHOTS_INTERVAL );
}

/**
 * Set the marquee for the selected element.
 */
function setMarquee() {
    // Just to be safe
    removeMarquee();
    document.querySelectorAll(".game-folder button[tabindex='0']").forEach(button => button.tabIndex = -1);
    var selectedGame = document.querySelector(".system.selected .game.selected");
    if( selectedGame ) {
        var selectedFolder = selectedGame.querySelector(".game-folder");
        // marquee for the folder
        if( selectedFolder ) {
            selectedFolder.querySelectorAll("button").forEach(button => button.tabIndex = 0);
            if( selectedFolder.offsetWidth < selectedFolder.scrollWidth ) {
                marqueeTimeoutFolder = setTimeout( function() {
                    addMarquee( selectedFolder, selectedGame );
                }, MARQUEE_TIMEOUT_TIME );
            }
        }
        // marquee for the game
        var selectedTitle = selectedGame.querySelector(".game-title");
        if( selectedTitle ) {
            if( selectedTitle.offsetWidth < selectedTitle.scrollWidth ) {
                marqueeTimeoutTitle = setTimeout( function() {
                    var childrenShowing = false;
                    // for some reason chrome doesn't calculate the width properly when we have the transform:scale
                    // applied, so remove if temporarily if there
                    if( selectedGame.classList.contains("children-showing") ) {
                        selectedGame.classList.remove("children-showing");
                        childrenShowing = true;
                    }
                    addMarquee( selectedTitle, selectedGame );
                    if( childrenShowing ) {
                        selectedGame.classList.add("children-showing");
                    }
                }, MARQUEE_TIMEOUT_TIME );
            }
        } 
    }
}

/**
 * Remove the selected game's marquees.
 */
function removeMarquee() {
    clearTimeout(marqueeTimeoutTitle);
    clearTimeout(marqueeTimeoutFolder);
    document.querySelectorAll(".game-marquee").forEach(el => el.classList.remove("game-marquee"));
}

/**
 * Add marquee to an element within a game element
 * @param {HTMLElement} element - The element to add marquee too
 * @param {HTMLElement} gameElement - The game element containing the element
 */
function addMarquee(element, gameElement) {
    // calculate the animation delay
    var gameElementPadding = parseInt(window.getComputedStyle(gameElement).getPropertyValue("padding-left").replace("px",""));
    var gameElementWidth = parseInt(window.getComputedStyle(gameElement).getPropertyValue("width").replace("px",""));
    var paddingWidth = gameElementWidth + gameElementPadding; // since we start at 0, we only need one padding 
    var textWidth = element.scrollWidth;
    var totalDistance = paddingWidth + textWidth + gameElementPadding; // the total distiance traveled will be textwidth, paddingwidth, and the 10px on the left side of the element

    // we travel at 50px/s
    var totalAnimationTime = totalDistance / MARQUEE_PIXELS_PER_SECOND;
    // when have we traveled all the padding
    var textAtBeginningPercentage = paddingWidth / totalDistance;
    var textAtBeginningTime = textAtBeginningPercentage * totalAnimationTime * -1;

    element.style.animationDelay = textAtBeginningTime + "s";
    element.style.animationDuration = totalAnimationTime + "s";
    
    element.style.animationPlayState = "paused";
    element.classList.add("game-marquee");
    setTimeout( function() { element.style.animationPlayState = "running" }, 0 ); // this is necessary for iOS safari
}

/**
 * Display the current time and date.
 */
function startTime() {
    var today = new Date();
    var hours = today.getHours();
    var meridian = "AM";
    if( hours > 12 ) {
        hours -= 12;
        meridian = "PM";
    }
    else if( hours == 12 ) {
        meridian = "PM";
    }
    else if( !hours ) {
        hours = 12;
        meridian = "AM";
    }
    var minutes = today.getMinutes();
    if( minutes < 10 ) minutes = "0" + minutes;
    var date = today.getDate();
    var month = today.getMonth() + 1;
    var year = today.getFullYear();
    var date = hours + ":" + minutes + " " + meridian + " - " + month + "/" + date + "/" + year;
    document.getElementById("time").textContent = date;
    setTimeout(startTime, 60000 - today.getSeconds() * 1000 - today.getMilliseconds());
}

window.addEventListener('load', load );
window.addEventListener("gamepadconnected", function(event) {
    if( tvPowerOff.id && event && isLocalTvController(event.gamepad) ) {
        tvPowerOff.pads.add(event.gamepad.index);
        tvPowerOff.deadline = 0;
    }
    if( autoExpandScreencastPads ) autoExpandScreencastPads();
    if( gamepadPollTimeout === undefined ) return;
    // Browsers can expose a pad for the first time while its activation button is down.
    clearTimeout(gamepadPollTimeout);
    manageGamepadInput();
});
window.addEventListener("gamepaddisconnected", function(event) {
    clearPadHome(event.gamepad.index);
    delete tvWake.buttons[event.gamepad.index];
    // A replacement can reuse this browser index before the next poll. Release
    // with the departing pad's layout, including any axes the new pad lacks.
    if( shadowViewer ) {
        var slot = screencastPadSlots.indexOf(event.gamepad.index);
        if( slot >= 0 ) releaseScreencastPad(slot, event.gamepad.index, true);
    }
    if( tvPowerOff.id && isLocalTvController(event.gamepad) &&
        tvPowerOff.pads.delete(event.gamepad.index) && !tvPowerOff.pads.size ) {
        scheduleTvPowerOff();
    }
});
document.addEventListener("visibilitychange", suspendTvDisconnectPolling);
window.addEventListener("blur", function() {
    suspendTvDisconnectPolling();
    if( escapeDown !== null ) {
        clearTimeout(escapeDown);
        escapeDown = null;
        buttonsUp.keyboard["27"] = true;
    }
    keysTime = {};
    padHomeTimers.forEach((timer, index) => clearPadHome(index));
    if( shadowViewer ) screencastPadSlots.forEach((index, slot) => releaseScreencastPad(slot, index));
    pendingDpadAxis = null;
    keyboardMenuRepeat = {};
    gamepadMenuRepeats.length = 0;
    // Opening a local Browser item can blur the menu between the two clicks of a double-click.
    var pointerTap = menuLaunchTaps.get("pointer");
    menuLaunchTaps.clear();
    if( pointerTap && pointerTap.openedLocally ) menuLaunchTaps.set("pointer", pointerTap);
    heldMenuLaunches.length = 0;
    if( enterDown !== null ) {
        clearTimeout(enterDown);
        enterDown = null;
        buttonsUp.keyboard["13"] = true;
    }
    if( menuSpaceStartingCast ) {
        menuSpaceStartingCast = false;
        buttonsUp.keyboard["32"] = true;
    }
});

function openExternalMenuLinkInTab(event) {
    var link = event.target.closest && event.target.closest("a[href], area[href]");
    if( link && /^https?:$/.test(link.protocol) && link.origin !== location.origin && !link.hasAttribute("download") ) {
        link.target = "_blank";
        link.relList.add("noopener");
    }
}

/**
 * Load.
 */
function load() {

    // determine what we are - only used for button highlighting
    var urlParams = new URLSearchParams(window.location.search);
    if( urlParams.has("is_server") ) {
        isServer = true;
        if( urlParams.has("app_window") ) document.addEventListener("click", openExternalMenuLinkInTab, true);
    }
    if( urlParams.has("smb") ) {
        sambaUrl = urlParams.get("smb");
    }
    if( window.tvRemotes ) window.tvRemotes.refresh();
    try {
        var savedShadow = JSON.parse(window.sessionStorage.guystationShadow || "null");
        if( savedShadow && savedShadow.token && savedShadow.game ) shadowSession = savedShadow;
    } catch(err) { /* Session storage can be disabled. */ }
    loadShadowVisits();
    window.addEventListener("storage", function(event) {
        var viewChanged = event.key === "guystationMenuView" || event.key === null;
        if( viewChanged ) syncSettingsCheckbox("classic-view", !isBookshelfView());
        if( event.key === "guystationRequireManualQuit" || event.key === null ) {
            syncSettingsCheckbox("require-manual-quit", requireManualQuitBeforeSwitching());
        }
        if( event.key === "guystationReceiveWalkieTalkie" || event.key === null ) {
            syncSettingsCheckbox("receive-walkie-talkie", window.localStorage.guystationReceiveWalkieTalkie !== "false");
            if( window.walkie ) window.walkie.syncListening();
        }
        if( event.key === "guystationRemoteMode" || event.key === null ) {
            syncSettingsCheckbox("remote-mode-checkbox", window.localStorage.guystationRemoteMode === "true");
        }
        if( event.key === "guystationShadowMode" || event.key === null ) {
            syncSettingsCheckbox("shadow-mode", shadowModeEnabled());
        }
        if( event.key === "guystationShadowVisits" || event.key === null ) loadShadowVisits();
        if( event.key === "guystationShadowSpeedButton" || event.key === null ) {
            syncSettingsCheckbox("speed-overlay", speedOverlayEnabled());
            refreshSpeedOverlay();
        }
        if( event.key === "guystationTouchHaptics" || event.key === null ) {
            var enabled = touchHapticsEnabled();
            syncSettingsCheckbox("touch-haptics", enabled);
            syncSettingsCheckbox("screencast-haptics-checkbox", enabled);
        }
        if( event.key === "guystationScreensaverMinutes" || event.key === null ) {
            var delay = document.querySelector(".modal #screensaver-minutes");
            if( delay ) {
                var saved = screensaverIdleMinutes();
                if( delay.value === delay.dataset.savedValue ) delay.value = saved;
                delay.dataset.savedValue = saved;
            }
        }
        if( event.key === "guystationWakeRemote" || event.key === "guystationPowerOffRemote" || event.key === null ) {
            syncTvWakeSettings();
        }
        if( viewChanged && document.querySelector(".system.selected") ) {
            redraw(null, null, null, null, null, null, true);
        }
    });

    // register service worker
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker
            .register('/sw.js')
            .then(serviceWorker => {
                swRegistration = serviceWorker;
                serviceWorker.update(); // always keep up to date
                console.log('Service Worker registered: ' + serviceWorker);
            })
            .catch(error => {
                console.log('Error registering the Service Worker: ' + error);
        });
    }

    if( isBookshelfView() ) document.body.classList.add("bookshelf-mode");
    startRequest();
    makeRequest( "GET", "/data", {}, function(responseText) {
        var response = JSON.parse(responseText);
        systemsDict = response.systems; // we know it will be defined since hash was previously blank
        tvGame = response.tvGame || null;
        if( window.playerProfiles ) window.playerProfiles.sync(response.player);
        systemsDictHash = response.systemsDictHash;
        systemsDictHashNoPlaytimeInfo = response.systemsDictHashNoPlaytimeInfo;
        fullscreenPip = response.fullscreenPip;

        var startSystem = {};
        if( window.localStorage.guystationStartSystem ) {
            startSystem = JSON.parse(window.localStorage.guystationStartSystem);
        }
        if( window.localStorage.guystationJoyMapping ) {
            joyMapping = JSON.parse(window.localStorage.guystationJoyMapping);
        }
        if( window.localStorage.guystationScreencastControllerMaps ) {
            screencastControllerMaps = JSON.parse(window.localStorage.guystationScreencastControllerMaps);
        }

        ip = response.ip;
        draw(startSystem);
        enableControls();
        endRequest();
        if( isServer && !motionSettingApplied && typeof window.guystationGetMotionDetectGame === "function" ) {
            window.guystationGetMotionDetectGame().then(function(selection) {
                if( !motionSettingApplied ) setMenuMotionDetectGame(selection);
            }).catch(err => console.error("Could not restore motion detection", err));
        }
        startTime();
        gamepadPollTimeout = setTimeout(manageGamepadInput, GAMEPAD_INTERVAL);
        addDog();
        if( window.playerProfiles ) {
            document.getElementById("open-players").onclick = function() {
                if( disableMenuControls || gameInputActive ) return;
                this.blur();
                window.playerProfiles.display();
            };
        }
        if( window.guystationScreensaver ) window.guystationScreensaver.watch();
        document.body.onclick = closeMenu;
        document.querySelector("#functions").onclick = function(e) {
            e.stopPropagation();
        }
        enableSearch();
        enableSort();
        // Check for changes every 10 seconds
        setInterval( function() {
            if( !makingRequest ) {
                var requestedHash = systemsDictHash;
                makeRequest("GET", "/data", { nonessential: true }, function(responseText) {
                    refreshMenuCatalog(responseText, requestedHash);
                });
            }
        }, REDRAW_INTERVAL );
        makeRequest( "GET", "/samba", {}, function(responseText) {
            var response = JSON.parse(responseText);
            if( response.samba ) serverIsSamba = true;
        } );
        // Idle polls only return a change marker. Older history is loaded on demand.
        var reloadMessages = function() {
            const latest = messages.length ? messages[messages.length - 1].id : 0;
            const schedule = () => setTimeout(reloadMessages, document.querySelector("#messaging-box") ?
                CHATTING_MESSAGES_INTERVAL : RELOAD_MESSAGES_INTERVAL);
            makeRequest("GET", "/message", {omitSystems: true, latest}, text => {
                const result = JSON.parse(text);
                if (Array.isArray(result.messages)) receiveMessagePage(result);
                fetchedMessages = true;
                schedule();
            }, schedule);
        };
        setTimeout(reloadMessages, RELOAD_MESSAGES_INTERVAL);

        // Preserve HTTP authentication on the public proxy's signaling port.
        socket = io.connect(window.location.protocol + "//" + window.location.hostname + ":3000", {withCredentials: true});
        if( window.screenMirror ) window.screenMirror.attach(socket);
        if( window.walkie ) window.walkie.attach(socket);
        socket.on("message-history-cleared", clearMessageDisplay);
        if( window.devicePip ) window.devicePip.attach(socket);
        if( window.deviceLaunch ) window.deviceLaunch.attach(socket);
        watchScreencastSpeed();
        socket.on("switch2-controller-active", setSwitch2ScreencastActive);
        socket.on("shadow-systems", function(systems) { shadowSystems = new Set(systems); });
        socket.on("shadow-players", function(counts) { shadowPlayerCounts = counts; });
        socket.on("shadow-locks", updateShadowLocks);
        socket.on("shadow-games", updateShadowGames);
        socket.on("shadow-ended", function(reply, id) {
            if( !shadowSession || shadowViewer || (id && id !== shadowSession.quitId) ) return;
            rememberShadowSession(null);
            if( reply && reply.error ) alertError(reply.error);
        });
        if( window.tvRemotes ) {
            if( window.deviceRemote ) window.deviceRemote.attach(socket);
            socket.on("tv-remotes-changed", window.tvRemotes.changed);
            // Reconnection events belong to the Socket.IO manager in v4.
            if( socket.io ) socket.io.on("reconnect", window.tvRemotes.changed);
        }
        socket.on("connect", function() {
            console.log("socket connected")
            if( didRestart ) window.location.reload();
            else if( !shadowViewer ) rejoinPausedShadow();
        });

        // Wait for the menu and PiP destination picker before handling a PWA share.
        if( urlParams.has("share_url") || urlParams.has("share_text") || urlParams.has("share_title") ) {
            const page = new URL(window.location.href);
            for( const key of ["share_url", "share_text", "share_title"] ) page.searchParams.delete(key);
            window.history.replaceState(window.history.state, "", page);
            sharePictureInPicture(urlParams.get("share_url"), urlParams.get("share_text"), urlParams.get("share_title"));
        }
        showPendingPipShare();

        setTimeout( function() {
       	    document.querySelector("#search").setAttribute("tabindex", "0");
        }, TABINDEX_TIMEOUT );
    }, load );

    if( isKaiOs() ) {
        document.body.classList.add("kaios");
        setInterval( function() {
            screen.orientation.lock("portrait");
        }, 5000 );
    }
}

// Polls and successful local playback can both return a new catalog.
function refreshMenuCatalog(responseText, requestedHash) {
    if( requestedHash !== systemsDictHash ) return;
    var response = JSON.parse(responseText);
    var pipChanged = "fullscreenPip" in response && response.fullscreenPip !== fullscreenPip;
    if( pipChanged ) fullscreenPip = response.fullscreenPip;
    updateTVGame(response);
    if( response.systems ) {
        if( window.playerProfiles ) window.playerProfiles.sync(response.player);
        if( response.systemsDictHashNoPlaytimeInfo !== systemsDictHashNoPlaytimeInfo ) {
            createToast( CHANGES_DETECTED );
        }
        systemsDict = response.systems;
        systemsDictHash = response.systemsDictHash;
        systemsDictHashNoPlaytimeInfo = response.systemsDictHashNoPlaytimeInfo;
        redraw(null, null, null, null, null, null, true);
    }
    else if( pipChanged ) {
        createToast( CHANGES_DETECTED );
        updateHomeStopButtons();
    }
}

/**
 * Enable sorting.
 */
function enableSort() {
    var sort = document.getElementById("sort");
    var options = sort.querySelectorAll("i");
    if( window.localStorage.guystationMenuSort ) {
        var selected = sort.querySelector("[data-sort='"+window.localStorage.guystationMenuSort+"']");
        if(selected) {
            sort.querySelector(":not(.hidden)").classList.add("hidden");
            selected.classList.remove("hidden");
        }
    }
    sort.onclick = function() {
        var visible = sort.querySelector(":not(.hidden)");
        var index = Array.from(options).indexOf(visible);
        setMenuSort(options[(index + 1) % options.length].dataset.sort);
    }
}

function setMenuSort(value) {
    for( var option of document.querySelectorAll("#sort i") ) {
        option.classList.toggle("hidden", option.dataset.sort !== value);
    }
    window.localStorage.guystationMenuSort = value;
    redraw(null, null, null, null, null, null, null, true);
}

/**
 * Enable searching.
 */
function enableSearch() {
    document.getElementById("search").oninput = function() {
        currentSearch = this.value;
        clearTimeout( searchTimeout );
        searchTimeout = setTimeout( function() {
            // go to a url
            if( currentSearch.match(/https?:\/\/(www\.)?[-a-zA-Z0-9@:%._\+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_\+.~#?&//=]*)/) ) {
                launchGame("browser",null,[], function() {
                    makeRequest("POST", "/browser/navigate", {url: currentSearch});
                });
            }
            else {
                redraw(null, null, null, null, null, null, true, true, gotoSearchMatch);
            }
        }, SEARCH_TIMEOUT_TIME );
    }
}

/**
 * Go to search match.
 */
function gotoSearchMatch() {
    var selectedValues = getSelectedValues(null, null, null, true);
    var currentSystem = document.querySelector(".system.selected").getAttribute("data-system");
    if( selectedValues.system != currentSystem && selectedValues.game ) {
        var startSystem = generateStartSystem();
        startSystem.system = selectedValues.system;
        // game shouldn't matter
        draw( startSystem );
    }
}

/**
 * Clear search.
 * Note: this will not do a redraw
 */
function clearSearch() {
    clearTimeout( searchTimeout );
    document.getElementById("search").value = "";
    currentSearch = "";
}

/**
 * Close the menu by clicking Cocoa.
 */
function closeMenu() {
    if( document.querySelector("#functions.open") ) {
        document.querySelector(".player-wrapper").click();
    }
}

function moveMenuDirection(direction) {
    // Once the library moves, Enter belongs to the selection. The bookshelf
    // already moves focus from its own buttons to the newly selected cover.
    var focused = document.activeElement;
    if( focused && focused.tagName === "BUTTON" && !focused.closest(".bookshelf") ) focused.blur();
    if( isBookshelfView() ) moveBookshelf(direction, 1);
    else if( direction === "Left" || direction === "Right" ) moveMenu(direction === "Left" ? 1 : -1);
    else moveSubMenu(direction === "Up" ? -1 : 1);
}

/**
 * Enable controls.
 */
function enableControls() {
    var shadowKeysDown = new Set();
    // A controller can also emit keyboard events. Intercept these before a focused
    // cover or button handles Enter. The host's native hook still handles Home.
    document.addEventListener("keydown", function(event) {
        // A key held through Home can keep repeating after the menu reopens.
        // A fresh press also clears the guard if the browser missed keyup on blur.
        if( !event.repeat ) shadowKeysDown.delete(event.keyCode);
        if( shadowViewer ) shadowKeysDown.add(event.keyCode);
        else if( shadowKeysDown.has(event.keyCode) ) {
            event.preventDefault();
            event.stopImmediatePropagation();
            return;
        }
        if( gameInputActive && !disableMenuControls &&
            ([13, 27, 32].includes(event.keyCode) || (event.keyCode >= 37 && event.keyCode <= 40)) ) {
            event.preventDefault();
            event.stopImmediatePropagation();
        }
    }, true);
    document.onkeydown = function(event) {
        if( event.key === "Escape" || event.keyCode === 27 ) {
            if( shadowViewer && !(shadowViewer.ready && shadowViewer.gameEscape) ) {
                event.preventDefault();
                if( !event.repeat ) closeModal(true);
                return;
            }
            var player = document.querySelector(".modal #remote-media-form");
            if( player && player.remoteModeHome ) {
                if( (!event.repeat || event.isTrusted) && player.remoteModeHome("Escape", true, event.repeat) ) {
                    event.preventDefault();
                    return;
                }
            } else if( event.repeat && !disableMenuControls ) {
                // The media player may have closed while the mapped Home key is still down.
                return;
            }
        }
        if( event.keyCode === 32 && menuSpaceStartingCast ) {
            event.preventDefault();
            return;
        }
        if( event.key === "Escape" && document.querySelector(".modal.media-expanded #remote-media-form") ) {
            fullscreenRemoteMedia();
            event.preventDefault();
            return;
        }
        if( enableModalControls && handleMediaKey(event) ) return;
        if( !disableMenuControls ) {
            var arrow = event.keyCode >= 37 && event.keyCode <= 40;
            var activate = event.keyCode === 13 || event.keyCode === 32;
            // Focused buttons already handle Enter and Space, including the explicit TV launch.
            if( activate && document.activeElement && document.activeElement.tagName === "BUTTON" ) return;
            if( isBookshelfView() && (arrow || activate) ) {
                var target = event.target || document.activeElement;
                if( target && target.closest && (target.isContentEditable || target.closest("input, textarea, select") ||
                    (!arrow && target.closest("button, a[href], summary"))) ) return;
                // Keep the browser from scrolling the shelf a second time or activating the focused cover.
                event.preventDefault();
            }
            if( arrow ) {
                if( shouldRepeatMenuMove(keyboardMenuRepeat, event.keyCode, performance.now()) ) {
                    moveMenuDirection(KEYCODE_MAP[event.keyCode]);
                }
                return;
            }
            switch (event.keyCode) {
                // Enter
                case 13:
                    var row = document.querySelector(".system.selected .game.selected");
                    if( remoteModeOpensItemLocally(row) || shadowModeEnabled() ) event.preventDefault();
                    if( buttonsUp.keyboard["13"] ) {
                        buttonsUp.keyboard["13"] = false;
                        var tap = activateMenuItem("keyboard", row, true);
                        if( tap ) {
                            enterDown = setTimeout(function() { requestMenuScreencast(tap); }, SCREENCAST_TIME);
                        }
                    }
                    break;
                // Escape
                case 27:
                    if( buttonsUp.keyboard["27"] ) {
                        escapeDown = startMenuHome("Escape");
                        buttonsUp.keyboard["27"] = escapeDown === null;
                    }
                    break;
                // Spacebar
                case 32:
                    if( document.querySelector("#search") === document.activeElement ) break;
                    var selectedRow = document.querySelector(".system.selected .game.selected");
                    var launchOnServer = remoteModeOpensItemLocally(selectedRow);
                    if( launchOnServer ) event.preventDefault();
                    if( !buttonsUp.keyboard["32"] ) break;
                    buttonsUp.keyboard["32"] = false;
                    if( launchOnServer ) {
                        menuSpaceStartingCast = true;
                        launchMenuGameOnServer(selectedRow);
                    }
                    else document.querySelector("#remote-media").click();
                    break;
            }
        }
        else if( enableModalControls && event.keyCode === 13 && event.target && event.target.matches &&
            event.target.matches("#messaging-form input") ) {
            event.preventDefault();
            if( !event.repeat ) document.querySelector(".modal #send-message").click();
        }
        // for the video
        else if( enableModalControls && document.querySelector(".modal #remote-screencast-form video, .modal #browser-controls-form video, .black-background video") ) {
            if( shadowViewer ) {
                if( event.keyCode !== 27 && event.target && event.target.closest && event.target.closest("button, input, select") ) return;
                event.preventDefault();
            }
            var browserControl = document.querySelector(".modal #browser-controls-form");
            if( browserControl ) return browserControl.forwardKey(event, true);
            var key = screencastKeyCode(event);
            if( buttonsUp.keyboard[key] !== false ) {
                sendRTCMessage( { "path": "/screencast/buttons", "body": { "down": true, "buttons": [key], "counter": screencastCounter, "timestamp": Date.now() } } );
                screencastCounter++;
                buttonsUp.keyboard[key] = false;
            }
        }
        // Prevent Ctrl + S
        if( event.keyCode == 83 && (navigator.platform.match("Mac") ? event.metaKey : event.ctrlKey) ) {
            event.preventDefault();
        }
        if( isKaiOs() && !shadowViewer ) {
            if( event.key === "SoftRight" && buttonsUp["SoftRight"] ) {
                buttonsUp["SoftRight"] = false;
                if( document.fullscreenElement ) {
                    var sdIndex = SCALE_OPTIONS.indexOf(savedScreencastScale());
                    sdIndex ++;
                    if( sdIndex >= SCALE_OPTIONS.length ) sdIndex = 0;
                    window.localStorage.guystationScaleDownFactor = SCALE_OPTIONS[sdIndex];
                    createToast("Scale set to " + (SCALE_OPTIONS[sdIndex] === AUTO_SCALE ? AUTO_SCALE_LABEL : SCALE_OPTIONS[sdIndex]));
                    makeRequest( "POST", "/screencast/scale", { id: screencastViewerId || socket.id, omitSystems: true, factor: window.localStorage.guystationScaleDownFactor } );
                }
                else if( document.querySelector("#remote-screencast-form") ) {
                    fullscreenVideo( document.querySelector("#remote-screencast-form video") );
                }
                else {
                    displayPreferredScreencast();
                }
            }
            if( event.key === "SoftLeft" && buttonsUp["SoftLeft"] ) {
                buttonsUp["SoftLeft"] = false;
                if( document.fullscreenElement ) {
                    document.exitFullscreen();
                }
                else if( document.querySelector("#remote-screencast-form") ) {
                    closeModal();
                }
                else {
                    toggleAutoloadProfile();
                }
                if( !slDown ) {
                    slDown = setTimeout(quitMenuShortcut, QUIT_TIME, shadowModeEnabled());
                }
            }
        }
    }
    document.onkeyup = function(event) {
        shadowKeysDown.delete(event.keyCode);
        if( event.key === "Escape" || event.keyCode === 27 ) {
            var player = document.querySelector(".modal #remote-media-form");
            if( player && player.remoteModeHome ) player.remoteModeHome("Escape", false);
            // A dialog can open between a menu press and its release.
            if( escapeDown !== null || !disableMenuControls ) {
                clearTimeout(escapeDown);
                escapeDown = null;
                buttonsUp.keyboard["27"] = true;
                return;
            }
        }
        // The menu consumed this press, even if its viewer took focus before the release.
        if( event.keyCode === 32 && menuSpaceStartingCast ) {
            menuSpaceStartingCast = false;
            buttonsUp.keyboard["32"] = true;
            event.preventDefault();
            return;
        }
        if( keyboardMenuRepeat.direction === event.keyCode ) keyboardMenuRepeat.direction = null;
        if( event.keyCode === 13 && enterDown !== null ) {
            clearTimeout(enterDown);
            enterDown = null;
            buttonsUp.keyboard["13"] = true;
        }
        if( !disableMenuControls ) {
            switch (event.keyCode) {
                // Enter
                case 13:
                    buttonsUp.keyboard["13"] = true;
                    break;
                // Spacebar
                case 32:
                    buttonsUp.keyboard["32"] = true;
            }
        }
        // for the video
        if( enableModalControls && document.querySelector(".modal #remote-screencast-form video, .modal #browser-controls-form video, .black-background video") ) {
            var browserControl = document.querySelector(".modal #browser-controls-form");
            if( browserControl ) return browserControl.forwardKey(event, false);
            var key = screencastKeyCode(event);
            if( key === 44 && buttonsUp.keyboard[key] !== false ) {
                sendRTCMessage({ path: "/screencast/buttons", body: { down: true, buttons: [key], counter: screencastCounter++, timestamp: Date.now() } });
            }
            if( key === 44 || !buttonsUp.keyboard[key] ) {
                sendRTCMessage({ path: "/screencast/buttons", body: { down: false, buttons: [key], counter: screencastCounter++, timestamp: Date.now() } });
                buttonsUp.keyboard[key] = true;
            }
        }
        if( isKaiOs() ) {
            if( event.key === "SoftRight" ) {
                buttonsUp["SoftRight"] = true;
            }
            else if( event.key === "SoftLeft" ) {
                buttonsUp["SoftLeft"] = true;
                clearTimeout(slDown);
                slDown = null;
            }
        }
    }
}

function quitMenuShortcut(shadow) {
    // Never redirect a delayed Shadow hold to the TV if the mode changed.
    if( disableMenuControls || shadow !== shadowModeEnabled() ) return;
    if( shadow ) return displayRunningGames();
    var stop = document.querySelector("#quit-game");
    if( !stop.manageOnly ) stop.click();
}

function startMenuHome(source) {
    var shadow = shadowModeEnabled();
    var last = keysTime[source];
    var now = performance.now();
    goToPlayingGame(shadow);
    if( last && last.shadow === shadow && now - last.time <= DOUBLE_TAP_TIME ) {
        delete keysTime[source];
        quitMenuShortcut(shadow);
        return null;
    }
    keysTime[source] = {time: now, shadow: shadow};
    return setTimeout(function() {
        delete keysTime[source];
        quitMenuShortcut(shadow);
    }, QUIT_TIME);
}

function clearPadHome(index) {
    var timer = padHomeTimers.get(index);
    if( timer != null ) clearTimeout(timer);
    padHomeTimers.delete(index);
    delete keysTime[index];
}

// Home selects the running game in the catalog. Explicit TV controls always use .playing.
function goToPlayingGame(shadow) {
    if( shadow ) {
        var target = lastShadowGame();
        if( !target || !systemsDict || !systemsDict[target.system] ) return;
        if( shadowMatchesRow(target, document.querySelector(".system.selected .game.selected")) ) return;
        var start = generateStartSystem();
        if( currentSearch ) clearSearch();
        start.system = target.system;
        start.games[target.system] = {game: target.game, parents: parentsArrayToString(target.parents)};
        draw(start);
        return;
    }
    if( document.querySelector(".system.selected .game.selected.playing[data-source-system]") ) return;
    var currentPlayingGameElement = document.querySelector(".system .game.playing:not([data-source-system])");
    if( currentPlayingGameElement ) {
        var startSystem = generateStartSystem();
        var currentPlayingGame = decodeURIComponent(currentPlayingGameElement.getAttribute("data-game"));
        var currentPlayingParentsString = currentPlayingGameElement.getAttribute("data-parents");
        var currentPlayingSystem = currentPlayingGameElement.closest(".system").getAttribute("data-system");
        if( !(startSystem.system == currentPlayingSystem && startSystem.games[currentPlayingSystem].game == currentPlayingGame && startSystem.games[currentPlayingSystem].parents == currentPlayingParentsString ) ) {
            startSystem.games[currentPlayingSystem].game = currentPlayingGame;
            startSystem.games[currentPlayingSystem].parents = currentPlayingParentsString;
            startSystem.system = currentPlayingSystem;
            draw( startSystem );
        }
    }
}

// Build shortcuts from the real catalog so renames, moves and deletions are reflected on redraw.
function getRecentGames(catalog, favorites) {
    var recent = [];
    function visit(system, games, parents) {
        for( var game of Object.values(games) ) {
            if( game.isFolder ) {
                visit(system, game.games, parents.concat(game.game));
            } else {
                // Playlist children are aliases of tracks already in the catalog.
                if( favorites && game.favorite && !game.status ) favorites.push({system, game, parents});
                var time = Number.isFinite(game.lastLaunched) ? game.lastLaunched : game.playtimeInfo && game.playtimeInfo.mostRecentPlaytime;
                if( time > 0 && !game.status ) recent.push({system, game, parents, time});
            }
        }
    }
    for( var system of Object.keys(catalog) ) visit(system, catalog[system].games, []);
    return recent.sort((a, b) => b.time - a.time).slice(0, RECENT_LIMIT);
}

function gameSourceSystem(element) {
    return element.hasAttribute("data-source-system") ? element.getAttribute("data-source-system") : element.closest(".system").getAttribute("data-system");
}

// The TV's .playing class also controls Home, Quit and PiP. Update only the
// shadow icon, including Recent shortcuts and the Classic carousel's copies.
function renderShadowGame() {
    for( var row of document.querySelectorAll("#systems .game.shadow-playing") ) {
        row.classList.remove("shadow-playing");
        row.removeAttribute("aria-description");
        row.querySelector(".shadow-playing-icon").remove();
    }
    for( var game of shadowGames ) {
        if( !game.ready ) continue;
        var selector = '#systems .game[data-game="' + encodeURIComponent(game.game) +
            '"][data-parents="' + parentsArrayToString(game.parents) + '"]';
        for( var row of document.querySelectorAll(selector) ) {
            if( gameSourceSystem(row) === game.system ) markShadowGame(row);
        }
    }
    function markShadowGame(row) {
        row.classList.add("shadow-playing");
        var moon = document.createElement("span");
        moon.className = "shadow-playing-icon fas fa-moon";
        if( row.classList.contains("bookshelf-game") ) {
            row.setAttribute("aria-description", "Shadow Launch");
            moon.setAttribute("aria-hidden", "true");
            moon.classList.add("bookshelf-playing");
            row.appendChild(moon);
        } else {
            moon.setAttribute("role", "img");
            moon.setAttribute("aria-label", "Shadow Launch");
            row.querySelector(".game-title").prepend(moon);
        }
    }
}

// Installed Steam titles use a permanent AppID for launch, selection and recent history.
function menuGameTitle(entry) {
    return entry.title || entry.game;
}

const shelfNames = { "3ds": "Nintendo 3DS", browser: "Browser", dos: "DOS", gba: "Game Boy Advance",
    media: "Media", n64: "Nintendo 64", nds: "Nintendo DS", nes: "NES", ngc: "GameCube", pc: "PC",
    ps1: "PlayStation", ps2: "PlayStation 2", psp: "PSP", sg: "Sega Genesis", snes: "Super Nintendo", steam: "Steam", wii: "Wii" };

const bookshelfAnimals = [
    "axolotl", "bear", "bunny", "cat", "cheetah", "cow", "crocodile",
    "dog", "dolphin", "duck", "elephant", "flamingo", "fox", "frog",
    "giraffe", "goat", "gorilla", "hedgehog", "hippo", "horse", "kangaroo",
    "koala", "leopard", "lion", "monkey", "mouse", "octopus", "orca",
    "otter", "owl", "panda", "parrot", "peacock", "penguin", "peregrine-falcon",
    "pig", "raccoon", "red-panda", "rhino", "seal", "shark", "sheep",
    "sloth", "squirrel", "tiger", "toucan", "turtle", "unicorn", "wolf",
    "zebra"
];
const bookshelfAnimalNames = new Map([
    ["rabbit", "bunny"], ["rabbits", "bunny"], ["hippopotamus", "hippo"], ["rhinoceros", "rhino"],
    ["falcon", "peregrine-falcon"], ["falcons", "peregrine-falcon"], ["octopi", "octopus"]
]);
const bookshelfAnimalPlurals = {bunny: "bunnies", fox: "foxes", mouse: "mice", octopus: "octopuses", sheep: "sheep", wolf: "wolves"};
for( const animal of bookshelfAnimals ) {
    bookshelfAnimalNames.set(animal, animal);
    bookshelfAnimalNames.set(bookshelfAnimalPlurals[animal] || animal + "s", animal);
}

function bookshelfAnimalInTitle(title) {
    // Respect word boundaries, including names like DuckTales. Check Red Panda before Panda.
    var words = title.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().match(/[a-z]+/g) || [];
    for( var i = 0; i < words.length; i++ ) {
        var pair = i + 1 < words.length && bookshelfAnimalNames.get(words[i] + "-" + words[i + 1]);
        var animal = pair || bookshelfAnimalNames.get(words[i]);
        if( animal ) return animal;
    }
}

const bookshelfIconStyles = new Map();

function bookshelfIconStyle(image) {
    var canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    var context = canvas.getContext("2d", {willReadFrequently: true});
    context.drawImage(image, 0, 0, 32, 32);
    var pixels = context.getImageData(0, 0, 32, 32).data;
    // Group similar hues. Weight by visible color so transparent padding,
    // white lettering and dark outlines don't overwhelm the logo.
    var hues = new Map(), dominant, area = 0, lastVisible = -1;
    for( var i = 0; i < pixels.length; i += 4 ) {
        var alpha = pixels[i + 3] / 255;
        if( !alpha ) continue;
        if( alpha > 0.25 ) lastVisible = i;
        area += alpha;
        var r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
        var max = Math.max(r, g, b), chroma = max - Math.min(r, g, b);
        if( chroma < 20 ) continue;
        var hue = 60 * (max === r ? (g - b) / chroma : max === g ? 2 + (b - r) / chroma : 4 + (r - g) / chroma);
        if( hue < -7.5 ) hue += 360;
        var bin = Math.round(hue / 15);
        if( !hues.has(bin) ) hues.set(bin, {hue: 0, weight: 0, area: 0});
        var group = hues.get(bin);
        group.hue += hue * alpha * chroma;
        group.weight += alpha * chroma;
        group.area += alpha;
        if( !dominant || group.weight > dominant.weight ) dominant = group;
    }
    // Ignore transparent space below the logo so it rests against the wagon rim.
    var bottom = Math.floor(lastVisible / 4 / canvas.width) + 1;
    var padding = bottom ? 100 * (1 - bottom / canvas.height) : 0;
    if( !dominant ) return {hue: 0, saturation: 0, padding};
    // Keep muted artwork muted and avoid amplifying tiny specks of color.
    return {padding, hue: Math.round(dominant.hue / dominant.weight),
        saturation: Math.round(Math.min(72, 0.6 * dominant.weight / dominant.area, 4 * dominant.weight / area))};
}

function isLocalStreamGame(system, entry) {
    if( system !== "browser" || !entry.siteUrl || !/^stream$/i.test(menuGameTitle(entry).trim()) ) return false;
    var url;
    try { url = new URL(entry.siteUrl, window.location.href); } catch(err) { return false; }
    if( url.pathname !== "/assets/stream.html" || !/^https?:$/.test(url.protocol) ) return false;
    return url.origin === window.location.origin ||
        ((!url.port || url.port === "8080") && ["localhost", "127.0.0.1", "[::1]", ip].includes(url.hostname));
}

function addBookshelfPlaceholder(tile, system, folders, entry) {
    // Hash the original library path, including folder boundaries, even on Recent and search shelves.
    var title = menuGameTitle(entry);
    var key = JSON.stringify([system, folders, title]);
    var hash = 2166136261;
    for( var i = 0; i < key.length; i++ ) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
    tile.classList.add("bookshelf-placeholder");
    var train = document.createElement("span");
    train.className = "bookshelf-train";
    tile.appendChild(train);
    var image = document.createElement("img");
    train.appendChild(image);
    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    image.draggable = false;
    var lightness = 19 + (hash >>> 16) % 6;
    function paintTrain(hue, saturation = 36 + (hash >>> 8) % 14) {
        tile.style.backgroundColor = "hsl(" + hue + ", " + saturation + "%, " + lightness + "%)";
        tile.style.setProperty("--train-paint", "hsl(" + hue + ", " + Math.min(saturation, 37) + "%, 55%)");
    }
    function showSiteIcon(src) {
        image.className = "bookshelf-site-icon";
        image.onerror = showAnimal;
        function applyIconStyle() {
            if( !bookshelfIconStyles.has(src) ) {
                // A cross-origin icon can still ride in a neutral train.
                try { bookshelfIconStyles.set(src, bookshelfIconStyle(image)); }
                catch(err) { bookshelfIconStyles.set(src, {hue: 0, saturation: 0, padding: 0}); }
            }
            var style = bookshelfIconStyles.get(src);
            image.style.setProperty("--icon-padding", style.padding + "%");
            paintTrain(style.hue, Math.min(style.saturation, 51));
        }
        if( bookshelfIconStyles.has(src) ) applyIconStyle();
        else image.onload = applyIconStyle;
        image.src = src;
    }
    function showAnimal() {
        var animal = bookshelfAnimalInTitle(title) || bookshelfAnimals[(hash >>> 0) % bookshelfAnimals.length];
        paintTrain((hash >>> 12) % 360);
        image.className = "bookshelf-animal";
        image.onload = null;
        image.onerror = () => image.remove();
        image.src = "/assets/animals/" + animal + ".svg";
    }
    if( isLocalStreamGame(system, entry) ) {
        paintTrain(208);
        image.className = "bookshelf-stream";
        image.onerror = showAnimal;
        image.src = "/assets/stream-controller.svg";
    } else if( entry.favicon && entry.cover && entry.cover.url ) {
        showSiteIcon(entry.cover.url);
    } else showAnimal();
}

function addBookshelfFolder(row, folder, system, folders) {
    var covers = new Map();
    var missing = [];
    var repeats = [];
    function collect(games, path) {
        for( var game of Object.values(games || {}) ) {
            if( game.isFolder ) collect(game.games, path.concat(game.game));
            else if( !game.cover || !game.cover.url ) {
                if( missing.length < 3 ) missing.push({game, path});
            } else if( covers.has(game.cover.url) ) {
                if( repeats.length < 2 ) repeats.push({game, path});
            } else covers.set(game.cover.url, {game, path});
            if( covers.size === 3 ) break;
        }
    }
    collect(folder.games, folders.concat(folder.game));
    var stack = document.createElement("span");
    stack.className = "bookshelf-stack";
    stack.setAttribute("aria-hidden", "true");
    // Prefer distinct artwork while keeping a stack for games with the same site icon.
    var previews = Array.from(covers.values()).concat(missing, repeats).slice(0, 3);
    if( !previews.length ) previews.push({game: folder, path: folders});
    for( let {game, path} of previews ) {
        let layer = document.createElement("span");
        layer.className = "bookshelf-layer";
        let showPlaceholder = () => addBookshelfPlaceholder(layer, system, path, game);
        if( !game.favicon && game.cover && game.cover.url ) {
            var image = document.createElement("img");
            image.alt = "";
            image.loading = "lazy";
            image.decoding = "async";
            image.onerror = function() { this.remove(); showPlaceholder(); };
            image.src = game.cover.url;
            layer.appendChild(image);
        } else showPlaceholder();
        stack.appendChild(layer);
    }
    var label = document.createElement("span");
    label.className = "bookshelf-folder-label";
    label.textContent = folder.game;
    row.appendChild(stack);
    row.appendChild(label);
}

function addBookshelfCover(row, entry, system, folders) {
    function showPlaceholder() {
        var fallback = document.createElement("span");
        fallback.className = "bookshelf-fallback";
        var name = menuGameTitle(entry);
        var label = document.createElement("span");
        label.textContent = name;
        fallback.appendChild(label);
        if( name.length > 16 ) fallback.classList.add(name.length > 34 ? "long-title" : "medium-title");
        addBookshelfPlaceholder(fallback, system, folders, entry);
        row.appendChild(fallback);
    }
    if( entry.favicon || !entry.cover || !entry.cover.url ) return showPlaceholder();
    var image = document.createElement("img");
    image.className = "bookshelf-cover";
    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    image.onerror = function() {
        row.style.removeProperty("--cover-ratio");
        if( row.folderBackground ) row.folderBackground.style.removeProperty("--cover-ratio");
        image.remove();
        showPlaceholder();
    };
    row.appendChild(image);
    image.src = entry.cover.url;
}

function addBookshelfArtwork(row) {
    var entry = row.pendingArtwork;
    if( !entry ) return;
    delete row.pendingArtwork;
    var system = gameSourceSystem(row);
    var folders = parentsStringToArray(row.dataset.parents);
    if( entry.isFolder ) addBookshelfFolder(row, entry, system, folders);
    else addBookshelfCover(row, entry, system, folders);
}

function loadShelfArtwork(shelf) {
    if( shelf.artworkLoaded ) return;
    shelf.artworkLoaded = true;
    var observer = shelf.parentElement.artworkObserver;
    if( observer ) observer.unobserve(shelf);
    for( var row of shelf.querySelectorAll(".bookshelf-game:not(.hidden)") ) addBookshelfArtwork(row);
}

function updateBookshelfCoverLayout(track) {
    var covers = track.querySelectorAll(".bookshelf-game:not(.hidden)");
    track.classList.toggle("bookshelf-single-cover", covers.length === 1);
    if( !track.querySelector(".bookshelf-folder-background") ) return;
    var previous, previousDepth = 0;
    for( var row of covers ) {
        var band = row.folderBackground;
        var depth = band ? Number(band.style.getPropertyValue("--folder-depth")) : 0;
        if( band ) band.classList.toggle("bookshelf-folder-start", depth > previousDepth);
        if( previous ) previous.classList.toggle("bookshelf-folder-end", previousDepth > depth);
        previous = band;
        previousDepth = depth;
    }
    if( previous ) previous.classList.add("bookshelf-folder-end");
}

function prepareBookshelf(shelf, track, system, title) {
    shelf.classList.add("bookshelf-shelf");
    track.classList.add("bookshelf-track");
    var heading = document.createElement("h2");
    heading.className = "bookshelf-heading";
    var button = document.createElement("button");
    button.type = "button";
    var icon = shelf.querySelector("img");
    icon.alt = "";
    button.appendChild(icon);
    button.appendChild(document.createTextNode(title));
    heading.appendChild(button);
    shelf.insertBefore(heading, track);
    var matches = [];
    var sort = window.localStorage.guystationMenuSort;
    for( var row of Array.from(track.children) ) {
        if( currentSearch && (row.hasAttribute("data-is-folder") || row.classList.contains("hidden")) ) {
            row.classList.add("hidden");
            row.classList.remove("selected");
            continue;
        }
        row.classList.add("bookshelf-game");
        row.setAttribute("role", "button");
        row.tabIndex = -1;
        var shortcutSystem = row.getAttribute("data-source-system");
        var parents = row.getAttribute("data-parents");
        var game = decodeURIComponent(row.getAttribute("data-game"));
        var folders = parentsStringToArray(parents);
        var entry = getGamesInFolder(folders, shortcutSystem || system)[game];
        var name = menuGameTitle(entry);
        var context = (shortcutSystem ? [shelfNames[shortcutSystem] || shortcutSystem] : []).concat(folders).join(" › ");
        row.setAttribute("aria-label", (entry.isFolder ? "Folder, " : "") + name + (context ? ", " + context : "") +
            (entry.playing ? ", Now playing" : ""));
        // Reserve the final width before loading art so saved scroll positions are stable.
        row.pendingArtwork = entry;
        if( entry.isFolder ) row.setAttribute("aria-expanded", row.classList.contains("children-showing"));
        else if( !entry.favicon && entry.cover && entry.cover.url && entry.cover.width > 0 && entry.cover.height > 0 ) {
            row.style.setProperty("--cover-ratio", entry.cover.width / entry.cover.height);
        }
        if( folders.length && !currentSearch && !shortcutSystem ) {
            var background = document.createElement("span");
            background.className = "bookshelf-folder-background";
            background.setAttribute("aria-hidden", "true");
            background.hidden = row.classList.contains("hidden");
            background.style.setProperty("--folder-depth", Math.min(folders.length, 4));
            background.style.setProperty("--cover-ratio", row.style.getPropertyValue("--cover-ratio"));
            track.insertBefore(background, row);
            row.folderBackground = background;
        }
        if( entry.playing ) {
            var playing = document.createElement("span");
            playing.className = "bookshelf-playing fas fa-gamepad";
            playing.setAttribute("aria-hidden", "true");
            row.appendChild(playing);
        }
        if( currentSearch ) matches.push({row, name, score: (entry.playtimeInfo && entry.playtimeInfo[sort]) || 0});
    }
    if( matches.length ) {
        matches.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
        for( var match of matches ) track.appendChild(match.row);
    }
    updateBookshelfCoverLayout(track);
    var selected = track.querySelector(".bookshelf-game.selected:not(.hidden)") || track.querySelector(".bookshelf-game:not(.hidden)");
    if( selected ) selected.classList.add("selected");
    else {
        var empty = document.createElement("span");
        empty.className = "bookshelf-empty";
        empty.textContent = currentSearch ? "No matches" : "No items";
        track.appendChild(empty);
    }
    var caption = document.createElement("div");
    caption.className = "bookshelf-title";
    shelf.appendChild(caption);
}

function stopBookshelfScroll(element) {
    if( element && element.shelfScroll ) {
        cancelAnimationFrame(element.shelfScroll.frame);
        element.shelfScroll = null;
    }
}

function bookshelfScrollTarget(element, axis, item, start, centerCover) {
    if( axis === "scrollTop" ) {
        var shelf = item.getBoundingClientRect();
        var view = element.getBoundingClientRect();
        var distance = shelf.height > element.clientHeight ?
            shelf.top - view.top - element.clientTop - parseFloat(getComputedStyle(element).paddingTop) :
            (shelf.top + shelf.bottom - view.top - view.bottom) / 2;
        return Math.max(0, Math.min(element.scrollTop + distance, element.scrollHeight - element.clientHeight));
    }
    if( centerCover ) {
        var middle = item.offsetLeft + (item.offsetWidth - element.clientWidth) / 2;
        return Math.max(0, Math.min(middle, element.scrollWidth - element.clientWidth));
    }
    var padding = parseFloat(getComputedStyle(element).scrollPaddingLeft);
    var left = item.offsetLeft - padding;
    var right = item.offsetLeft + item.offsetWidth + padding - element.clientWidth;
    return Math.max(0, Math.min(left, Math.max(right, start), element.scrollWidth - element.clientWidth));
}

function scrollBookshelf(element, axis, item, options) {
    var smooth = options.smooth, centerCover = options.centerCover, anchor = options.anchor;
    if( smooth && !anchor && element.shelfScroll && !element.shelfScroll.anchor &&
        element.shelfScroll.item === item && element.shelfScroll.centerCover === centerCover ) return;
    stopBookshelfScroll(element);
    var start = element[axis];
    function destination() {
        if( anchor ) return item.offsetLeft + item.offsetWidth / 2 - anchor.fraction * element.clientWidth;
        return bookshelfScrollTarget(element, axis, item, start, centerCover);
    }
    var target = destination();
    // A move within a settled row usually needs no vertical scrolling at all.
    if( options.stable && Math.abs(target - start) < 1 ) return;
    if( !smooth || anchor ) {
        element[axis] = target;
        if( anchor ) anchor.left = element[axis];
        if( !smooth ) return;
    }
    var started;
    var resizeDuration = parseFloat(getComputedStyle(element).getPropertyValue("--shelf-focus-duration")) || 0;
    if( !resizeDuration && (anchor || Math.abs(target - start) < 1) ) return;
    var duration = Math.max(resizeDuration, Math.min(320, 160 + Math.abs(target - start) * 0.08));
    var motion = element.shelfScroll = {item: item, centerCover: centerCover, anchor: anchor};
    var steadyFrames = 0;
    function advance(now) {
        if( !element.isConnected ) {
            element.shelfScroll = null;
            return;
        }
        if( started === undefined ) started = now;
        // The previous shelf is shrinking while this shelf and its selected cover grow.
        var previousTarget = target;
        if( resizeDuration || element.folderTransition ) target = destination();
        var t = Math.min(1, Math.max(0, (now - started) / duration));
        element[axis] = anchor ? target : target + (start - target) * Math.pow(1 - t, 3);
        if( anchor ) anchor.left = element[axis];
        // CSS can finish a frame later than the scroll, especially after a quick reversal.
        steadyFrames = t === 1 && Math.abs(target - previousTarget) < 0.05 ? steadyFrames + 1 : 0;
        if( steadyFrames < 2 ) motion.frame = requestAnimationFrame(advance);
        else element.shelfScroll = null;
    }
    motion.frame = requestAnimationFrame(advance);
}

function revealBookshelfSelection(shelf, card, scroll) {
    if( scroll.centerShelf ) {
        shelf.parentElement.followSelection = true;
        scrollBookshelf(shelf.parentElement, "scrollTop", shelf, {smooth: scroll.smooth, stable: scroll.stable});
    }
    if( card ) scrollBookshelf(card.parentElement, "scrollLeft", card, scroll);
}

window.addEventListener("resize", function() {
    var library = document.querySelector("#systems.bookshelf");
    if( !library ) return;
    var smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    for( var row of library.querySelectorAll(".bookshelf-shelf:not(.selected) .bookshelf-track") ) {
        if( row.shelfAnchor ) alignBookshelfAnchor(rememberBookshelfAnchor(row), smooth);
    }
    if( !library.followSelection ) return;
    var active = library.querySelector(".bookshelf-shelf.selected");
    if( !active ) return;
    var card = active.querySelector(".bookshelf-game.selected");
    var track = card && card.parentElement;
    var anchor = track && track.shelfAnchor && rememberBookshelfAnchor(track);
    var centerCover = track && track.shelfScroll && track.shelfScroll.centerCover;
    stopBookshelfScroll(library);
    stopBookshelfScroll(track);
    alignBookshelfAnchor(anchor, smooth);
    revealBookshelfSelection(active, anchor ? null : card, {centerShelf: true, centerCover: centerCover, smooth: smooth});
});

function showBookshelfSelection(shelf) {
    var card = shelf.querySelector(".bookshelf-game.selected");
    var caption = shelf.querySelector(".bookshelf-title");
    caption.textContent = "";
    if( card ) {
        var name = document.createElement("span");
        name.className = "bookshelf-name";
        var title = document.createElement("button");
        title.type = "button";
        title.className = "bookshelf-title-button";
        if( card.hasAttribute("data-is-folder") ) title.classList.add("folder-title");
        title.textContent = card.querySelector(".game-title").textContent;
        name.appendChild(title);
        // The shelf hides the Classic title. Keep the wheel outside the
        // line-clamped button so a long name can't push it out of view.
        var wheel = card.querySelector(".game-progress");
        if( wheel ) {
            name.classList.add("with-progress");
            name.appendChild(wheel.cloneNode(true));
        }
        var source = card.getAttribute("data-source-system");
        var parents = parentsStringToArray(card.dataset.parents);
        if( source || parents.length ) {
            name.classList.add("with-path");
            var context = document.createElement("span");
            context.className = "bookshelf-context";
            appendFolderPath(context, source || shelf.dataset.system, parents, shelfNames[source] || source, " › ");
            name.appendChild(context);
        }
        caption.appendChild(name);
        var metadata = card.querySelectorAll(".current-save, .playtime");
        if( metadata.length ) {
            var details = document.createElement("div");
            details.className = "bookshelf-details";
            for( var item of metadata ) details.appendChild(item.cloneNode(true));
            caption.appendChild(details);
        }
        card.tabIndex = 0;
        card.setAttribute("aria-current", "true");
    }
    return card;
}

function nearestBookshelfCover(track, snapAtEnds) {
    var cards = track.querySelectorAll(".bookshelf-game:not(.hidden)");
    if( snapAtEnds && track.scrollWidth > track.clientWidth ) {
        if( track.scrollLeft <= 1 ) return cards[0];
        if( track.scrollWidth - track.clientWidth - track.scrollLeft <= 1 ) return cards[cards.length - 1];
    }
    var center = track.scrollLeft + track.clientWidth / 2;
    var nearest, closest = Infinity;
    for( var card of cards ) {
        var distance = Math.abs(card.offsetLeft + card.offsetWidth / 2 - center);
        if( distance > closest ) break;
        nearest = card;
        closest = distance;
    }
    return nearest;
}

// Keep the same cover at its relative screen position as a shelf changes size.
// A manually browsed row can have its selected game entirely outside the viewport.
function rememberBookshelfAnchor(track) {
    var anchor = track.shelfAnchor;
    if( anchor && anchor.left === track.scrollLeft && !anchor.card.classList.contains("hidden") ) return anchor;
    var card = track.querySelector(".bookshelf-game.selected:not(.hidden)");
    if( !card || !track.clientWidth ) return null;
    var middle = row => row.offsetLeft + row.offsetWidth / 2;
    var x = middle(card) - track.scrollLeft;
    if( x < 0 || x > track.clientWidth ) {
        card = nearestBookshelfCover(track);
        x = middle(card) - track.scrollLeft;
    }
    return track.shelfAnchor = {card: card, fraction: x / track.clientWidth, left: track.scrollLeft};
}

function alignBookshelfAnchor(anchor, smooth) {
    if( anchor ) scrollBookshelf(anchor.card.parentElement, "scrollLeft", anchor.card, {smooth: smooth, anchor: anchor});
}

function selectBookshelfItem(shelf, card, focus, scroll) {
    loadShelfArtwork(shelf);
    shelf.parentElement.pannedTrack = null;
    var previous = document.querySelector(".bookshelf-shelf.selected");
    var previousCard = previous && previous.querySelector(".bookshelf-game.selected");
    var track = shelf.querySelector(".bookshelf-track");
    var changingShelf = previous && previous !== shelf;
    scroll.stable = previous === shelf && !shelf.parentElement.shelfScroll && !track.shelfScroll && !track.folderTransition;
    var leaving = changingShelf && rememberBookshelfAnchor(previous.querySelector(".bookshelf-track"));
    var returning = changingShelf && !card && (track.shelfAnchor || track.scrollLeft) && rememberBookshelfAnchor(track);
    if( card ) track.shelfAnchor = null;
    if( previousCard ) {
        previousCard.tabIndex = -1;
        previousCard.removeAttribute("aria-current");
    }
    if( changingShelf ) previous.classList.remove("selected");
    if( previous !== shelf ) shelf.classList.add("selected");
    if( card ) {
        var old = shelf.querySelector(".bookshelf-game.selected");
        if( old ) old.classList.remove("selected");
        card.classList.add("selected");
    }
    var selected = showBookshelfSelection(shelf);
    alignBookshelfAnchor(leaving, scroll.smooth);
    alignBookshelfAnchor(returning, scroll.smooth);
    if( card || scroll.centerShelf ) revealBookshelfSelection(shelf, returning ? null : selected, scroll);
    if( focus ) (selected || shelf.querySelector(".bookshelf-heading button")).focus({preventScroll: true});
    toggleButtons();
    saveMenuPosition();
}

function moveBookshelf(direction, count) {
    var shelf = document.querySelector(".bookshelf-shelf.selected");
    if( !shelf ) return;
    shelf.parentElement.shelfFocusTap = null;
    menuLaunchTaps.delete("pointer");
    var horizontal = direction === "Left" || direction === "Right";
    var items = horizontal ? shelf.querySelectorAll(".bookshelf-game:not(.hidden)") : shelf.parentElement.children;
    if( !items.length ) return;
    var current = horizontal ? shelf.querySelector(".bookshelf-game.selected") : shelf;
    var offset = (direction === "Left" || direction === "Up" ? -1 : 1) * (count || 1);
    var next = items[getIndex(Array.prototype.indexOf.call(items, current), items, offset)];
    var smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    selectBookshelfItem(horizontal ? shelf : next, horizontal ? next : null, !!document.activeElement.closest(".bookshelf"),
        {centerShelf: true, smooth: smooth});
}

function clickBookshelf(event) {
    if( disableMenuControls ) return;
    var root = event.currentTarget;
    var control = event.target.closest(".bookshelf-game, .bookshelf-heading button");
    if( event.target.closest(".bookshelf-title-button") ) {
        control = event.target.closest(".system").querySelector(".bookshelf-game.selected");
    }
    var previous = root.shelfFocusTap;
    root.shelfFocusTap = null;
    // Follow a moving shelf on a double-click. On a settled shelf the next cover
    // can occupy exactly the spot where its neighbor was just clicked.
    var repeat = event.detail > 0 && previous && performance.now() - previous.time <= DOUBLE_TAP_TIME &&
        (!control || control === previous.control || (previous.changedShelf && root.shelfScroll)) &&
        Math.hypot(event.clientX - previous.x, event.clientY - previous.y) <= 6 &&
        previous.control.closest(".bookshelf-shelf.selected") &&
        !previous.control.matches(".bookshelf-game:not(.selected)");
    if( repeat ) control = previous.control;
    if( !control ) return;
    event.stopPropagation();
    var card = control.matches(".bookshelf-game") ? control : null;
    var shelf = control.closest(".system");
    var inactive = !shelf.classList.contains("selected");
    var selectionChanged = inactive || (card !== null && !card.classList.contains("selected"));
    // A heading also supports direct keyboard activation through its native button.
    var focusOnly = selectionChanged && (card !== null || event.detail > 0);
    if( focusOnly && event.detail > 0 ) root.shelfFocusTap = {control, changedShelf: inactive, x: event.clientX, y: event.clientY, time: performance.now()};
    // A Recent shortcut and its source cover can launch the same game from different shelves.
    if( selectionChanged ) menuLaunchTaps.delete("pointer");
    var center = inactive || (repeat && !!root.shelfScroll);
    var smooth = (selectionChanged || repeat) && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    selectBookshelfItem(shelf, card, !!card || repeat, {centerShelf: center, smooth: smooth});
    activateMenuItem("pointer", card || systemLaunchTarget(control), !focusOnly, event.detail);
}

/**
 * Draw the page.
 * @param {Object} startSystem - An object with a system key for the system to start on and an array of objects with system keys and games for games to start on.
 * @param {string} startSystem.system - The system to start on.
 * @param {Object} startSystem.games - An object containing a key for each system, and an object with a key for "game" and "parents" and respective values as a value.
 * @param {Object} startSystem.openFolders - An object containing a key for each system, and an array of gameDictEntries as values that are folders that should be opened.
 */
function draw( startSystem ) {
    var oldRoot = document.getElementById("systems");
    if( oldRoot.artworkObserver ) oldRoot.artworkObserver.disconnect();
    finishBookshelfFolders(oldRoot);
    var bookshelf = isBookshelfView();
    var buildStarted = performance.now();
    document.body.classList.toggle("bookshelf-mode", bookshelf);
    var systemKeys = Object.keys(systemsDict);
    // Keep the shortcut shelf distinct from a real system named "recent".
    var recentKey = systemKeys.includes(RECENT_SYSTEM) ? "/" + RECENT_SYSTEM : RECENT_SYSTEM;
    var favoriteKey = systemKeys.includes("favorites") ? "/favorites" : "favorites";
    var favorites = [];
    var recent = !currentSearch && getRecentGames(systemsDict, favorites);
    favorites.sort((a, b) => menuGameTitle(a.game).localeCompare(menuGameTitle(b.game)));
    function displayName(key) {
        return key === recentKey ? "Recent" : key === favoriteKey ? "Favorites" : shelfNames[key] || key;
    }
    if( !currentSearch && !bookshelf ) systemKeys.push(recentKey);
    if( favorites.length && !bookshelf ) systemKeys.push(favoriteKey);
    systemKeys.sort((a, b) => displayName(a).localeCompare(displayName(b)));
    if( favorites.length && bookshelf ) systemKeys.unshift(favoriteKey);
    if( !currentSearch && bookshelf ) systemKeys.unshift(recentKey);
    var systemElements = [];
    var search = currentSearch && normalizeSearchTerm(currentSearch);

    // Create all the elements that we need
    for(var i=0; i<systemKeys.length; i++) {
        var systemKey = systemKeys[i];
        var system = systemsDict[systemKey];
        var recentSystem = systemKey === recentKey;
        var favoriteSystem = systemKey === favoriteKey;

        // Create the element for the system
        var systemElement = document.createElement("div");
        systemElement.classList.add("system");
        systemElement.setAttribute("data-system", systemKey);
        if( recentSystem ) systemElement.setAttribute("data-is-recent", "");
        if( favoriteSystem ) systemElement.setAttribute("data-is-favorites", "");
        if( system && system.playing ) systemElement.classList.add("playing");

        // Get the icon
        var icon = "/systems/" + systemKey + "/icon.png";
        if( recentSystem ) icon = "/assets/recent.png";
        else if( favoriteSystem ) icon = "/assets/favorites.svg";
        else if( systemKey === "steam" ) icon = "/assets/steam.svg";
        var img = document.createElement("img");
        img.setAttribute("src", icon);
        img.alt = displayName(systemKey);
        if( !bookshelf && systemKey === "steam" ) {
            img.setAttribute("role", "button");
            img.setAttribute("aria-label", "Open Steam library");
            img.tabIndex = -1;
        }
        systemElement.appendChild(img);

        // Create the element for the list of games
        var gamesElement = document.createElement("div");
        gamesElement.classList.add("games");
        if( recentSystem || favoriteSystem ) {
            var selection = startSystem && startSystem.games && startSystem.games[systemKey];
            for( var entry of (recentSystem ? recent : favorites) ) {
                var shortcut = createGameElement(entry.system, entry.game, entry.parents, entry.system);
                shortcut.setAttribute("data-source-system", entry.system);
                if( selection && selection.sourceSystem === entry.system && selection.game === entry.game.game && selection.parents === shortcut.getAttribute("data-parents") ) {
                    shortcut.classList.add("selected");
                }
                gamesElement.appendChild(shortcut);
            }
        } else {
            populateGames(systemKey, system.games, startSystem, gamesElement, false, [], search);
        }
        var selectedGameElement = gamesElement.querySelector(".game.selected");
        // no selected games, element, create one if possible
        if( !selectedGameElement ) {
            selectedGameElement = gamesElement.querySelector(".game:not(.hidden)");
            if( selectedGameElement ) {
                selectedGameElement.classList.add("selected");
            }
        }
        // manually hide all games above the selected game...
        if( selectedGameElement && !bookshelf ) {
            var j=0;
            var prevGame = selectedGameElement.previousElementSibling;
            while( prevGame ) {
                prevGame.classList.add("above");
                if( !prevGame.classList.contains("hidden") ) j++;
                prevGame = prevGame.previousElementSibling;
            }
            // Quickly add and remove the game element to the DOM to get its height
            var cpyGameElement = selectedGameElement.cloneNode(true);
            cpyGameElement.style.visibility = "hidden";
            document.body.appendChild(cpyGameElement);
            var height = cpyGameElement.offsetHeight;
            cpyGameElement.style.visibility = "";
            cpyGameElement.parentElement.removeChild(cpyGameElement);
            var newOffset = j * height * -1;
            gamesElement.style.transform = "translateY("+newOffset+"px)";
        }

        // Append the games list element to the system
        systemElement.appendChild(gamesElement);
        if( bookshelf ) prepareBookshelf(systemElement, gamesElement, systemKey, img.alt);

        // Add the system element to the list of systems
        systemElements.push(systemElement);
    }

    // Draw the menu
    // The menu will basically be a loop
    var startIndex = Math.max(0, startSystem ? systemKeys.indexOf(startSystem.system) : -1);
    if( bookshelf ) drawBookshelves(systemElements, startIndex, performance.now() - buildStarted);
    else drawCarousel(systemElements, startIndex);
    resetBubbleScreenshots();
    if( shadowGames.length ) renderShadowGame();
    // Classic rows handle their own clicks and the carousel clones them. Catch folder links first.
    document.getElementById("systems").addEventListener("click", goToTitleFolder, true);

    document.querySelector("#ip").innerText = ip;
    toggleButtons();
    saveMenuPosition();
    if( !bookshelf ) {
        setMarquee();
        displayGamePreview();
    }
    handleRemoteMode();
}

function enableBookshelfScrolling(root) {
    var edgeStep;
    function interruptScroll(element) {
        edgeStep = null;
        root.pannedTrack = null;
        root.shelfFocusTap = null;
        menuLaunchTaps.delete("pointer");
        stopBookshelfScroll(element);
    }
    function beginPan(track, delta) {
        interruptScroll(track);
        if( !track ) return;
        var overflow = track.scrollWidth - track.clientWidth;
        // Decide once, before the native pan. Momentum arriving at the end of
        // a row must settle on the last cover, never wrap in the same gesture.
        if( delta && (delta < 0 ? track.scrollLeft : overflow - track.scrollLeft) <= 1 ) {
            var cards = track.querySelectorAll(".bookshelf-game:not(.hidden)");
            var current = Array.prototype.indexOf.call(cards, track.querySelector(".bookshelf-game.selected"));
            var direction = Math.sign(delta);
            // If all covers fit, swipes can step through them without scrolling.
            if( cards.length > 1 && current >= 0 && (overflow <= 1 || current === (delta < 0 ? 0 : cards.length - 1)) ) {
                edgeStep = {card: cards[getIndex(current, cards, direction)], direction: direction, distance: 0};
            }
        }
        if( overflow > 1 || edgeStep ) root.pannedTrack = track;
    }
    root.onpointerdown = function(event) {
        var scroller = event.target;
        if( scroller !== root && !scroller.matches(".bookshelf-track") ) return;
        // Leave taps on the content alone. Dragging a scrollbar takes over its axis.
        var bounds = scroller.getBoundingClientRect();
        var x = event.clientX - bounds.left - scroller.clientLeft;
        var y = event.clientY - bounds.top - scroller.clientTop;
        if( x >= 0 && x < scroller.clientWidth && y >= 0 && y < scroller.clientHeight ) return;
        interruptScroll(scroller);
        if( scroller === root ) root.followSelection = false;
    };

    var wheelDistance = 0, lastDelta = 0, lastWheelTime = 0, wheelPan = false;
    root.addEventListener("wheel", function(event) {
        if( disableMenuControls || event.ctrlKey ) return;
        var track = event.target.closest(".bookshelf-track");
        var sideways = event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY);
        // A trackpad flick can end with a few mostly vertical pixels of momentum.
        var tail = wheelPan && track && root.pannedTrack === track && !event.deltaMode && Math.abs(event.deltaY) < 8;
        if( sideways || tail ) {
            if( event.target.closest(".bookshelf-context") ) return;
            var side = event.shiftKey && Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
            if( event.deltaMode === 1 ) side *= 16;
            if( event.deltaMode === 2 && track ) side *= track.clientWidth;
            if( !wheelPan || !track || root.pannedTrack !== track ) beginPan(track, side);
            wheelDistance = lastDelta = 0;
            if( root.pannedTrack ) {
                wheelPan = true;
                waitForPan();
                // An initial outward jitter shouldn't block an inward scroll.
                if( edgeStep && edgeStep.distance + side * edgeStep.direction < 0 ) beginPan(track, side);
                if( edgeStep ) {
                    edgeStep.distance += side * edgeStep.direction;
                    event.preventDefault();
                    return;
                }
            }
            // At a row boundary a diagonal wheel can pass its Y delta to the library.
            // Keep native horizontal scrolling when the row has room for the gesture.
            if( event.deltaY ) {
                var room = track && (side < 0 ? track.scrollLeft : track.scrollWidth - track.clientWidth - track.scrollLeft);
                if( !sideways || !track || Math.abs(side) >= room ) {
                    event.preventDefault();
                    if( track ) track.scrollLeft += side;
                }
            }
            return;
        }
        if( !event.deltaY ) return;
        // A small vertical drift must not cancel the snap. Moving to a new shelf will.
        if( !wheelPan ) root.pannedTrack = null;
        event.preventDefault();
        var unit = event.deltaMode === 1 ? SCROLL_NEEDED : event.deltaMode === 2 ? root.clientHeight : 1;
        var delta = event.deltaY * unit;
        // Mouse notches repeat a fixed delta. Let smaller trackpad deltas accumulate,
        // then ignore the inertial tail until a pause or a change of direction.
        var notch = !event.deltaX && Math.abs(delta) >= SCROLL_NEEDED && (event.deltaMode !== 0 || delta === lastDelta);
        if( event.timeStamp - lastWheelTime > 160 || delta * lastDelta < 0 || notch ) wheelDistance = 0;
        lastDelta = delta;
        lastWheelTime = event.timeStamp;
        if( Math.abs(wheelDistance) >= SCROLL_NEEDED ) return;
        wheelDistance += delta;
        if( Math.abs(wheelDistance) >= SCROLL_NEEDED ) moveBookshelf(delta > 0 ? "Down" : "Up", 1);
    }, {passive: false});

    var swipe, settleTimer;
    function snapAfterPan() {
        var track = root.pannedTrack;
        if( !track || swipe ) return;
        clearTimeout(settleTimer);
        root.pannedTrack = null;
        var step = edgeStep;
        edgeStep = null;
        if( disableMenuControls || !track.isConnected ) return;
        if( step && step.distance < (wheelPan ? SCROLL_NEEDED : TOUCH_NEEDED) ) return;
        var card = step ? step.card : nearestBookshelfCover(track, true);
        if( !card || card.parentElement !== track || card.classList.contains("hidden") ) return;
        selectBookshelfItem(track.parentElement, card, root.contains(document.activeElement),
            {centerShelf: true, centerCover: true, smooth: !window.matchMedia("(prefers-reduced-motion: reduce)").matches});
    }
    // Momentum continues after touchend. Wheel input can fire scrollend between
    // consecutive trackpad deltas, so wait for the whole gesture to go quiet.
    function waitForPan() {
        clearTimeout(settleTimer);
        settleTimer = setTimeout(snapAfterPan, 160);
    }
    root.addEventListener("scroll", function(event) {
        if( event.target !== root.pannedTrack || swipe ) return;
        if( !wheelPan && "onscrollend" in event.target ) clearTimeout(settleTimer);
        else waitForPan();
    }, true);
    root.addEventListener("scrollend", function(event) {
        if( !wheelPan && event.target === root.pannedTrack ) snapAfterPan();
    }, true);
    root.addEventListener("touchstart", function(event) {
        wheelPan = false;
        clearTimeout(settleTimer);
        var track = event.target.closest(".bookshelf-track");
        if( edgeStep || event.touches.length !== 1 || root.pannedTrack !== track ) root.pannedTrack = null;
        edgeStep = null;
        swipe = event.touches.length === 1 ? {x: event.touches[0].clientX, y: event.touches[0].clientY, track: track} : null;
    }, {passive: true});
    root.addEventListener("touchmove", function(event) {
        if( event.touches.length !== 1 ) swipe = null;
        if( !swipe || disableMenuControls ) return;
        var dx = event.touches[0].clientX - swipe.x;
        var dy = event.touches[0].clientY - swipe.y;
        if( !swipe.axis ) {
            if( Math.max(Math.abs(dx), Math.abs(dy)) < 8 ) return;
            swipe.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
            if( swipe.axis === "x" ) beginPan(swipe.track, -dx);
            else interruptScroll();
        }
        if( swipe.axis === "x" && edgeStep ) {
            edgeStep.distance = Math.abs(dx) > Math.abs(dy) ? -dx * edgeStep.direction : 0;
        } else if( swipe.axis === "x" && (root.pannedTrack || event.target.closest(".bookshelf-context")) ) return; // Native pan, including fling velocity.
        if( event.cancelable ) event.preventDefault();
        if( swipe.axis === "y" && !swipe.moved && Math.abs(dy) >= TOUCH_NEEDED ) {
            swipe.moved = true;
            moveBookshelf(dy < 0 ? "Down" : "Up", 1);
        }
    }, {passive: false});
    root.addEventListener("touchend", function() {
        swipe = null;
        if( edgeStep ) snapAfterPan();
        else if( root.pannedTrack ) waitForPan();
    }, {passive: true});
    root.addEventListener("touchcancel", function() {
        swipe = null;
        edgeStep = null;
        root.pannedTrack = null;
        clearTimeout(settleTimer);
    }, {passive: true});
}

function drawBookshelves(systemElements, startIndex, buildTime) {
    var oldRoot = document.getElementById("systems");
    var root = document.createElement("div");
    root.id = "systems";
    root.className = "bookshelf";
    // Chromium on a Pi can report a desktop platform and omit deviceMemory.
    // Use the actual cost of building the library, and keep the choice through searches.
    if( buildTime > 200 || oldRoot.classList.contains("bookshelf-light") ) root.classList.add("bookshelf-light");
    root.onclick = clickBookshelf;
    enableBookshelfScrolling(root);
    var active = systemElements[startIndex];
    if( currentSearch && !active.querySelector(".bookshelf-game") ) active = systemElements.find(s => s.querySelector(".bookshelf-game")) || active;
    active.classList.add("selected");
    for( var shelf of systemElements ) root.appendChild(shelf);
    // Preload a viewport beyond each edge. A direct jump also loads its target
    // synchronously, without waiting on the next observer callback.
    if( root.classList.contains("bookshelf-light") && window.IntersectionObserver ) {
        root.artworkObserver = new IntersectionObserver(function(entries) {
            if( !root.isConnected ) return;
            for( var entry of entries ) if( entry.isIntersecting ) loadShelfArtwork(entry.target);
        }, {root: root, rootMargin: "100% 0px"});
    }
    for( var shelf of systemElements ) {
        if( !root.artworkObserver || shelf === active || shelf === active.previousElementSibling || shelf === active.nextElementSibling ) {
            loadShelfArtwork(shelf);
        } else root.artworkObserver.observe(shelf);
    }
    var keepScroll = oldRoot.classList.contains("bookshelf") && oldRoot.shelfSearch === currentSearch &&
        oldRoot.shelfSort === window.localStorage.guystationMenuSort;
    var scrollTop = oldRoot.scrollTop;
    var rowOffsets = new Map();
    if( keepScroll ) for( var track of oldRoot.querySelectorAll(".bookshelf-track") ) {
        var viewed = track.shelfAnchor || track.scrollLeft || track.parentElement.classList.contains("selected");
        var browsing = viewed && (!track.shelfScroll || track.shelfScroll.anchor);
        rowOffsets.set(track.parentElement.dataset.system, {left: track.scrollLeft, anchor: browsing && rememberBookshelfAnchor(track)});
    }
    var oldActive = oldRoot.querySelector(".system.selected");
    var sameShelf = keepScroll && oldActive && active.getAttribute("data-system") === oldActive.getAttribute("data-system");
    var center = !sameShelf || oldRoot.followSelection && (oldRoot.shelfScroll ||
        Math.abs(scrollTop - bookshelfScrollTarget(oldRoot, "scrollTop", oldActive, scrollTop)) <= 2);
    var newCard = active.querySelector(".bookshelf-game.selected");
    var oldCard = sameShelf && oldActive.querySelector(".bookshelf-game.selected");
    function sameGame(a, b) {
        return a && b ? a.dataset.game === b.dataset.game && a.dataset.parents === b.dataset.parents &&
            a.dataset.sourceSystem === b.dataset.sourceSystem : a === b;
    }
    var sameSelection = sameShelf && sameGame(oldCard, newCard);
    var oldMotion = oldCard && oldCard.parentElement.shelfScroll;
    var hadFocus = oldRoot.contains(document.activeElement);
    var focusedHeading = hadFocus && document.activeElement.closest(".bookshelf-heading");
    var focusedShelf = focusedHeading && systemElements.find(shelf => shelf.dataset.system === focusedHeading.parentElement.dataset.system);
    root.shelfSearch = currentSearch;
    root.shelfSort = window.localStorage.guystationMenuSort;
    // Include the caption before measuring the new shelf, even during a catalog refresh.
    showBookshelfSelection(active);
    oldRoot.replaceWith(root);
    for( var row of root.querySelectorAll(".bookshelf-track") ) {
        var saved = rowOffsets.get(row.parentElement.dataset.system);
        if( !saved ) {
            // Position a fresh shelf before its first visit, while its covers are still small.
            if( row.parentElement !== active ) {
                var selected = row.querySelector(".bookshelf-game.selected:not(.hidden)");
                if( selected && selected !== row.querySelector(".bookshelf-game:not(.hidden)") ) {
                    row.shelfAnchor = {card: selected, fraction: 0.5};
                    alignBookshelfAnchor(row.shelfAnchor, false);
                }
            }
            continue;
        }
        row.scrollLeft = saved.left;
        if( saved.anchor && (row.parentElement !== active || sameSelection) ) {
            var match = Array.from(row.querySelectorAll(".bookshelf-game:not(.hidden)")).find(el => sameGame(el, saved.anchor.card));
            if( match ) {
                row.shelfAnchor = {card: match, fraction: saved.anchor.fraction, left: row.scrollLeft};
                alignBookshelfAnchor(row.shelfAnchor, false);
            }
        }
    }
    if( sameShelf ) root.scrollTop = scrollTop;
    var revealCard = !sameSelection || (oldMotion && !oldMotion.anchor);
    if( center || revealCard ) revealBookshelfSelection(active, revealCard ? newCard : null,
        {centerShelf: center, centerCover: sameSelection && oldMotion && oldMotion.centerCover});
    if( focusedShelf ) focusedShelf.querySelector(".bookshelf-heading button").focus({preventScroll: true});
    else if( hadFocus ) (newCard || active.querySelector(".bookshelf-heading button")).focus({preventScroll: true});
}

function drawCarousel(systemElements, startIndex) {
    // Calculate the appropriate expand counts on each side
    expandCountLeft = Math.ceil(EXPAND_COUNT/systemElements.length) * systemElements.length;
    expandCountRight = expandCountLeft - 1;

    var systemsElementNew = document.createElement("div");
    systemsElementNew.setAttribute("id", "systems");
    // Add the systems elements
    var clickToMove = function(element) {
        var myOffset = element.parentElement.style.transform;
        if( myOffset )
            myOffset = parseInt(myOffset.match(/([\+\-]?\s?\d+)px/)[1].replace(/\s/,""));
        else
            myOffset = 0;
        var mySpaces = myOffset/SPACING;
        moveMenu(-mySpaces);
        return -mySpaces;
    };
    var clickToMoveSubmenu = function(element) {
        // Add the onclick element
        var parentGamesList = element.closest(".games");
        if( parentGamesList.parentElement.classList.contains("selected") && !element.classList.contains("above") ) {
            var parentGamesArray = Array.prototype.slice.call( parentGamesList.querySelectorAll(".game:not(.hidden)") );
            var currentGame = parentGamesList.querySelector(".game.selected");
            var currentPosition = parentGamesArray.indexOf( currentGame );
            var myPosition = parentGamesArray.indexOf( element );
            moveSubMenu( myPosition - currentPosition );
            return myPosition - currentPosition; 
        }
        return -1;
    }
    var clickToMoveOrLaunch = function(e) {
        if( !disableMenuControls ) {
            var spacesMoved = clickToMove(this);
            activateMenuItem("pointer", systemLaunchTarget(this), !spacesMoved, e.detail);
            e.stopPropagation();
        }
    }

    systemsElementNew.appendChild( systemElements[startIndex] );
    systemsElementNew.querySelector("img").onclick = clickToMoveOrLaunch;

    for( var i=1; i<expandCountRight+1; i++ ) {
        var nextIndex = getIndex( startIndex, systemElements, i );
        var nextElement = systemElements[nextIndex].cloneNode(true);
        nextElement.style.transform = "translateX( calc( -50% + "+(i*SPACING)+"px ) )translateY(-50%)";
        nextElement.querySelector("img").onclick = clickToMoveOrLaunch;
        systemsElementNew.appendChild(nextElement);
    }
    for( var i=1; i<expandCountLeft+1; i++ ) {
        var prevIndex = getIndex( startIndex, systemElements, -1*i );
        var prevElement = systemElements[prevIndex].cloneNode(true);
        prevElement.style.transform = "translateX( calc( -50% - "+(i*SPACING)+"px ) )translateY(-50%)";
        prevElement.querySelector("img").onclick = clickToMoveOrLaunch;
        systemsElementNew.appendChild(prevElement);
    }

    // onclick move submenu, if we don't move anywhere, then launch the game
    systemsElementNew.querySelectorAll(".games .game").forEach( function(element) { 
        element.onclick = function(e) {
            if( !disableMenuControls && !this.classList.contains("above") ) {
                var spacesMoved = clickToMoveSubmenu(element); 
                if( element.closest(".system").classList.contains("selected") ) {
                    activateMenuItem("pointer", element, !spacesMoved, e.detail);
                }
                e.stopPropagation();
            }
        }
    } );

    // Add the selected class
    selectCarouselSystem(systemElements[startIndex], true);

    systemsElementNew.onkeydown = function(event) {
        if( event.target.closest(".folder-link") && (event.key === "Enter" || event.key === " ") ) {
            event.stopPropagation();
            return;
        }
        if( disableMenuControls || !event.target.matches(".system.selected > img[role='button']") ) return;
        if( event.key === "Enter" || event.key === " " ) {
            event.preventDefault();
            event.stopPropagation();
            if( !event.repeat ) activateMenuItem("keyboard", event.target, true);
        } else if( event.key.startsWith("Arrow") ) {
            // Menu navigation returns keyboard control to the selected game.
            event.target.blur();
        }
    };

    document.querySelector("#systems").replaceWith(systemsElementNew);
}

/**
 * Handle when remote mode is set to automatically show/hide screencasts.
 */
function handleRemoteMode() {
    if( !remoteModeViewer ) return;
    if( document.querySelector(".modal #remote-screencast-form") !== remoteModeViewer || window.localStorage.guystationRemoteMode !== "true" ) {
        remoteModeViewer = null;
    } else if( !document.querySelector(".system.playing, .game.playing") ) {
        remoteModeViewer = null;
        closeModal(true);
    }
}

function appendFolderPath(container, system, parents, sourceLabel, separator) {
    if( sourceLabel ) container.append(sourceLabel);
    var path = [system];
    parents.forEach(function(folder, index) {
        if( sourceLabel || index ) container.append(separator);
        var button = document.createElement("button");
        button.type = "button";
        button.className = "folder-link";
        path.push(folder);
        button.dataset.folderPath = parentsArrayToString(path);
        button.textContent = folder;
        if( container.classList.contains("game-folder") ) button.tabIndex = -1;
        container.appendChild(button);
    });
}

function goToTitleFolder(event) {
    var link = event.target.closest(".folder-link");
    if( !link ) return;
    event.stopPropagation();
    if( disableMenuControls || !link.closest(".system.selected") || link.closest(".game.above") ) return;
    var path = parentsStringToArray(link.dataset.folderPath);
    var system = path.shift();
    selectMenuFolder(system, path);
}

function selectMenuFolder(system, path) {
    var folder = path.pop();
    var start = generateStartSystem();
    start.system = system;
    start.games[system] = {game: folder, parents: parentsArrayToString(path)};
    start.openFolders[system].push({game: folder, parents: path});
    clearSearch();
    menuLaunchTaps.clear();
    draw(start);
    var target = document.querySelector(".system.selected .game.selected");
    if( !target.hasAttribute("tabindex") ) target.tabIndex = -1;
    target.focus({preventScroll: true});
}

function createGameElement(system, game, parents, sourceLabel) {
    // Create an element for the game
    var gameElement = document.createElement("div");
    gameElement.classList.add("game");
    gameElement.setAttribute("data-game", encodeURIComponent(game.game));
    if( game.favorite ) gameElement.setAttribute("data-favorite", "");
    gameElement.setAttribute("data-parents", parentsArrayToString( parents ) );
    if( system === "browser" && isLocalBrowserLink(game.siteUrl) ) gameElement.setAttribute("data-local-link", "");

    if( !isBookshelfView() && (sourceLabel || parents.length) ) {
        var folderElement = document.createElement("div");
        folderElement.classList.add("game-folder");
        appendFolderPath(folderElement, system, parents, sourceLabel, " > ");
        folderElement.append(" >");
        gameElement.appendChild(folderElement);
    }
    var gameTitleDiv = document.createElement("div");
    gameTitleDiv.classList.add("game-title");
    gameTitleDiv.textContent = menuGameTitle(game);
    gameElement.appendChild(gameTitleDiv);

    if( game.status === "downloading" ) {
        var percent = Math.min(100, Math.max(0, Math.floor(game.percent || 0)));
        var wheel = document.createElement("span");
        wheel.className = "game-progress";
        wheel.setAttribute("role", "progressbar");
        wheel.setAttribute("aria-label", game.discImport ? "Importing disc" : "Downloading");
        wheel.setAttribute("aria-valuenow", percent);
        wheel.style.setProperty("--game-progress", percent + "%");
        var label = document.createElement("span");
        label.textContent = gameTitleDiv.textContent;
        gameTitleDiv.textContent = "";
        gameTitleDiv.appendChild(label);
        gameTitleDiv.appendChild(wheel);
        gameElement.dataset.percent = percent;
    } else if( game.discImport && game.status ) {
        gameTitleDiv.textContent = "Disc import failed · " + gameTitleDiv.textContent;
        gameElement.dataset.discError = game.discError || "Disc import failed";
    } else if( game.discError ) {
        gameTitleDiv.textContent += " · Disc update failed";
    }

    if( game.playing ) {
        gameElement.classList.add("playing");
    }

    // Create an element for the current save
    if( !game.isFolder && !nonSaveSystems.includes(system) ) {
        var currentSaveDiv = document.createElement("div");
        currentSaveDiv.classList.add("current-save");
        currentSaveDiv.textContent = game.currentSave;

        // Append the game element to the list of elements
        gameElement.appendChild(currentSaveDiv);
    }
    if( game.playtimeInfo && game.playtimeInfo.totalSessions ) {
        var playtimeDiv = document.createElement("div");
        playtimeDiv.classList.add("playtime");
        playtimeDiv.textContent = timeConversion(game.playtimeInfo.totalPlaytime);
        gameElement.appendChild(playtimeDiv);
    }
    if( game.isFolder ) {
        gameElement.setAttribute("data-is-folder", "true");
    }
    if( game.isPlaylist ) {
        gameElement.setAttribute("data-is-playlist", "true");
    }
    if( game.status ) {
        gameElement.setAttribute("data-status", game.status);
    }
    return gameElement;
}

/**
 * Populate the games portion of the menu.
 * @param {string} system - The system the games are for.
 * @param {Object} games - The object of games as returned from the server.
 * @param {Object} startSystem - An object with a system key for the system to start on and an array of objects with system keys and games for games to start on.
 * @param {string} startSystem.system - The system to start on.
 * @param {Object} startSystem.games - An object containing a key for each system, and an object with a key for "game" and "parents" and respective values as a value.
 * @param {Object} startSystem.openFolders - An object containing a key for each system, and an array of gameDictEntries as values that are folders that should be opened. 
 * @param {HTMLElement} gamesElement - The element to append the games to.
 * @param {boolean} [hidden] - True if the element should be hidden.
 * @param {Array<string>} [parents] - An array of parent folders for the game.
 * @param {string} search - Normalized search text shared by all systems and folders.
 */
function populateGames(system, games, startSystem, gamesElement, hidden, parents, search) {

    if( !parents ) parents = [];
    var gamesKeys = Object.keys(games);

    // sort
    var sort = window.localStorage.guystationMenuSort;
    var byTime = sort === SORT_PLAYTIME || sort === SORT_RECENT;
    if( byTime || system === "steam" ) gamesKeys.sort(function(a, b) {
        if( byTime ) {
            var score = ((games[b].playtimeInfo || {})[sort] || 0) - ((games[a].playtimeInfo || {})[sort] || 0);
            if( score ) return score;
        }
        if( system === "steam" ) return menuGameTitle(games[a]).localeCompare(menuGameTitle(games[b]));
        return a < b ? -1 : a > b ? 1 : 0;
    });

    var startGameIndex = startSystem && startSystem.games && startSystem.games[system] ? gamesKeys.indexOf(startSystem.games[system].game) : 0;
    var startGameParentsString = startSystem && startSystem.games && startSystem.games[system] && startSystem.games[system].parents ? startSystem.games[system].parents : "";
    if( parentsArrayToString(parents) != startGameParentsString ) {
        startGameIndex = -1;
    }

    // For each of the games in the response
    for( var j=0; j<gamesKeys.length; j++) {
        var curParents = parents.slice(0);

        // Get the game object
        var game = games[gamesKeys[j]];

        var gameElement = createGameElement(system, game, curParents);

        var rowHidden = currentSearch ? !normalizeSearchTerm(menuGameTitle(game)).match(search) : hidden;
        var tempHidden = true;
        // A restored or moved selection must be visible through its exact ancestor folders.
        if( !currentSearch && game.isFolder && startSystem.system === system && startGameParentsString ) {
            var folderPath = parentsArrayToString(curParents.concat(game.game));
            if( startGameParentsString === folderPath || startGameParentsString.startsWith(folderPath + UUID) ) {
                rowHidden = false;
                tempHidden = false;
                gameElement.classList.add("children-showing");
            }
        }

        // note if there are no parents string then we'll look for something top level
        if( !rowHidden ) {
            if( j==startGameIndex ) {
                gameElement.classList.add("selected");
            }
        }
        else  {
            gameElement.classList.add("hidden");
        }
        gamesElement.appendChild(gameElement);

        if( game.isFolder ) {
            // look in the openFolders dictionary
            // if we aren't hidden and we are supposed to be open, show children
            if( startSystem.openFolders && startSystem.openFolders[system] ) {
                for( var i=0; i<startSystem.openFolders[system].length; i++ ) {
                    var curTestItem = startSystem.openFolders[system][i];
                    if( curTestItem.game == game.game && JSON.stringify(curParents) == JSON.stringify(curTestItem.parents) ) {
                        if( !rowHidden ) tempHidden = false;
                        // arrow indication
                        // even if it is a hidden open folder, once visible, it's children will be too
                        gameElement.classList.add("children-showing");
                    }
                }
            }
            curParents.push(game.game);
            populateGames(system, game.games, startSystem, gamesElement, tempHidden, curParents, search);
        }
    }
}

/**
 * Get the total playtime.
 * @param {Object} game - The game object as returned from the server.
 * @returns {Object} An object with a key for totalPlaytime, totalSessions, and most recent playtime.
 */
function getTotalPlaytime(game) {
    var totalPlaytime = 0;
    var totalSessions = 0;
    var mostRecentPlaytime = 0;
    if( game.isFolder ) {
        var gameKeys = Object.keys(game.games);
        for( var i=0; i<gameKeys.length; i++ ) {
            var result = game.games[gameKeys[i]].playtimeInfo;
            totalPlaytime += result.totalPlaytime;
            totalSessions += result.totalSessions;
            mostRecentPlaytime = Math.max(mostRecentPlaytime, result.mostRecentPlaytime);
        }
    }
    else if( game.sessions ) {
        for( var i=0; i<game.sessions.length; i++ ) {
            if( !game.sessions[i][1] || !game.sessions[i][0] ) continue;
            totalPlaytime += game.sessions[i][1] - game.sessions[i][0];
            totalSessions += 1;
            mostRecentPlaytime = game.sessions[i][1];
        }
    }
    return {
        totalPlaytime: totalPlaytime,
        totalSessions: totalSessions,
        mostRecentPlaytime: mostRecentPlaytime
    };
}

/**
 * Convert milliseconds to a human-readable format.
 * Taken from here: https://stackoverflow.com/questions/19700283/how-to-convert-time-milliseconds-to-hours-min-sec-format-in-javascript/32180863
 * @param {number} duration - The number of milliseconds
 * @returns {string} The human-readable time.
 */
function timeConversion(duration) {
    var seconds = Math.floor((duration / 1000) % 60),
    minutes = Math.floor((duration / (1000 * 60)) % 60),
    hours = Math.floor((duration / (1000 * 60 * 60)) /*% 24*/);

    hours = (hours < 10) ? "0" + hours : hours;
    minutes = (minutes < 10) ? "0" + minutes : minutes;

    return hours + ":" + minutes;
}

function normalizeSearchTerm(term) {
    return removeDiacritics(term).toLowerCase().replace(/[.,\/#!$%\^&\*;:{}=\-_`~()\s]/g,"").replace(searchStopWords, '').replace(/\s\s+/g, ' ').trim();
}

/**
 * Remove diacritics from a string.]
 * Taken from here: https://stackoverflow.com/questions/18123501/replacing-accented-characters-with-plain-ascii-ones
 * @param {string} str - The string to remove diacritics from. 
 * @returns {string} The string with removed diacritics.
 */
function removeDiacritics (str) {
    if( !/[^\x00-\x7f]/.test(str) ) return str;
    var defaultDiacriticsRemovalMap = [
      {'base':'A', 'letters':/[\u0041\u24B6\uFF21\u00C0\u00C1\u00C2\u1EA6\u1EA4\u1EAA\u1EA8\u00C3\u0100\u0102\u1EB0\u1EAE\u1EB4\u1EB2\u0226\u01E0\u00C4\u01DE\u1EA2\u00C5\u01FA\u01CD\u0200\u0202\u1EA0\u1EAC\u1EB6\u1E00\u0104\u023A\u2C6F]/g},
      {'base':'AA','letters':/[\uA732]/g},
      {'base':'AE','letters':/[\u00C6\u01FC\u01E2]/g},
      {'base':'AO','letters':/[\uA734]/g},
      {'base':'AU','letters':/[\uA736]/g},
      {'base':'AV','letters':/[\uA738\uA73A]/g},
      {'base':'AY','letters':/[\uA73C]/g},
      {'base':'B', 'letters':/[\u0042\u24B7\uFF22\u1E02\u1E04\u1E06\u0243\u0182\u0181]/g},
      {'base':'C', 'letters':/[\u0043\u24B8\uFF23\u0106\u0108\u010A\u010C\u00C7\u1E08\u0187\u023B\uA73E]/g},
      {'base':'D', 'letters':/[\u0044\u24B9\uFF24\u1E0A\u010E\u1E0C\u1E10\u1E12\u1E0E\u0110\u018B\u018A\u0189\uA779]/g},
      {'base':'DZ','letters':/[\u01F1\u01C4]/g},
      {'base':'Dz','letters':/[\u01F2\u01C5]/g},
      {'base':'E', 'letters':/[\u0045\u24BA\uFF25\u00C8\u00C9\u00CA\u1EC0\u1EBE\u1EC4\u1EC2\u1EBC\u0112\u1E14\u1E16\u0114\u0116\u00CB\u1EBA\u011A\u0204\u0206\u1EB8\u1EC6\u0228\u1E1C\u0118\u1E18\u1E1A\u0190\u018E]/g},
      {'base':'F', 'letters':/[\u0046\u24BB\uFF26\u1E1E\u0191\uA77B]/g},
      {'base':'G', 'letters':/[\u0047\u24BC\uFF27\u01F4\u011C\u1E20\u011E\u0120\u01E6\u0122\u01E4\u0193\uA7A0\uA77D\uA77E]/g},
      {'base':'H', 'letters':/[\u0048\u24BD\uFF28\u0124\u1E22\u1E26\u021E\u1E24\u1E28\u1E2A\u0126\u2C67\u2C75\uA78D]/g},
      {'base':'I', 'letters':/[\u0049\u24BE\uFF29\u00CC\u00CD\u00CE\u0128\u012A\u012C\u0130\u00CF\u1E2E\u1EC8\u01CF\u0208\u020A\u1ECA\u012E\u1E2C\u0197]/g},
      {'base':'J', 'letters':/[\u004A\u24BF\uFF2A\u0134\u0248]/g},
      {'base':'K', 'letters':/[\u004B\u24C0\uFF2B\u1E30\u01E8\u1E32\u0136\u1E34\u0198\u2C69\uA740\uA742\uA744\uA7A2]/g},
      {'base':'L', 'letters':/[\u004C\u24C1\uFF2C\u013F\u0139\u013D\u1E36\u1E38\u013B\u1E3C\u1E3A\u0141\u023D\u2C62\u2C60\uA748\uA746\uA780]/g},
      {'base':'LJ','letters':/[\u01C7]/g},
      {'base':'Lj','letters':/[\u01C8]/g},
      {'base':'M', 'letters':/[\u004D\u24C2\uFF2D\u1E3E\u1E40\u1E42\u2C6E\u019C]/g},
      {'base':'N', 'letters':/[\u004E\u24C3\uFF2E\u01F8\u0143\u00D1\u1E44\u0147\u1E46\u0145\u1E4A\u1E48\u0220\u019D\uA790\uA7A4]/g},
      {'base':'NJ','letters':/[\u01CA]/g},
      {'base':'Nj','letters':/[\u01CB]/g},
      {'base':'O', 'letters':/[\u004F\u24C4\uFF2F\u00D2\u00D3\u00D4\u1ED2\u1ED0\u1ED6\u1ED4\u00D5\u1E4C\u022C\u1E4E\u014C\u1E50\u1E52\u014E\u022E\u0230\u00D6\u022A\u1ECE\u0150\u01D1\u020C\u020E\u01A0\u1EDC\u1EDA\u1EE0\u1EDE\u1EE2\u1ECC\u1ED8\u01EA\u01EC\u00D8\u01FE\u0186\u019F\uA74A\uA74C]/g},
      {'base':'OI','letters':/[\u01A2]/g},
      {'base':'OO','letters':/[\uA74E]/g},
      {'base':'OU','letters':/[\u0222]/g},
      {'base':'P', 'letters':/[\u0050\u24C5\uFF30\u1E54\u1E56\u01A4\u2C63\uA750\uA752\uA754]/g},
      {'base':'Q', 'letters':/[\u0051\u24C6\uFF31\uA756\uA758\u024A]/g},
      {'base':'R', 'letters':/[\u0052\u24C7\uFF32\u0154\u1E58\u0158\u0210\u0212\u1E5A\u1E5C\u0156\u1E5E\u024C\u2C64\uA75A\uA7A6\uA782]/g},
      {'base':'S', 'letters':/[\u0053\u24C8\uFF33\u1E9E\u015A\u1E64\u015C\u1E60\u0160\u1E66\u1E62\u1E68\u0218\u015E\u2C7E\uA7A8\uA784]/g},
      {'base':'T', 'letters':/[\u0054\u24C9\uFF34\u1E6A\u0164\u1E6C\u021A\u0162\u1E70\u1E6E\u0166\u01AC\u01AE\u023E\uA786]/g},
      {'base':'TZ','letters':/[\uA728]/g},
      {'base':'U', 'letters':/[\u0055\u24CA\uFF35\u00D9\u00DA\u00DB\u0168\u1E78\u016A\u1E7A\u016C\u00DC\u01DB\u01D7\u01D5\u01D9\u1EE6\u016E\u0170\u01D3\u0214\u0216\u01AF\u1EEA\u1EE8\u1EEE\u1EEC\u1EF0\u1EE4\u1E72\u0172\u1E76\u1E74\u0244]/g},
      {'base':'V', 'letters':/[\u0056\u24CB\uFF36\u1E7C\u1E7E\u01B2\uA75E\u0245]/g},
      {'base':'VY','letters':/[\uA760]/g},
      {'base':'W', 'letters':/[\u0057\u24CC\uFF37\u1E80\u1E82\u0174\u1E86\u1E84\u1E88\u2C72]/g},
      {'base':'X', 'letters':/[\u0058\u24CD\uFF38\u1E8A\u1E8C]/g},
      {'base':'Y', 'letters':/[\u0059\u24CE\uFF39\u1EF2\u00DD\u0176\u1EF8\u0232\u1E8E\u0178\u1EF6\u1EF4\u01B3\u024E\u1EFE]/g},
      {'base':'Z', 'letters':/[\u005A\u24CF\uFF3A\u0179\u1E90\u017B\u017D\u1E92\u1E94\u01B5\u0224\u2C7F\u2C6B\uA762]/g},
      {'base':'a', 'letters':/[\u0061\u24D0\uFF41\u1E9A\u00E0\u00E1\u00E2\u1EA7\u1EA5\u1EAB\u1EA9\u00E3\u0101\u0103\u1EB1\u1EAF\u1EB5\u1EB3\u0227\u01E1\u00E4\u01DF\u1EA3\u00E5\u01FB\u01CE\u0201\u0203\u1EA1\u1EAD\u1EB7\u1E01\u0105\u2C65\u0250]/g},
      {'base':'aa','letters':/[\uA733]/g},
      {'base':'ae','letters':/[\u00E6\u01FD\u01E3]/g},
      {'base':'ao','letters':/[\uA735]/g},
      {'base':'au','letters':/[\uA737]/g},
      {'base':'av','letters':/[\uA739\uA73B]/g},
      {'base':'ay','letters':/[\uA73D]/g},
      {'base':'b', 'letters':/[\u0062\u24D1\uFF42\u1E03\u1E05\u1E07\u0180\u0183\u0253]/g},
      {'base':'c', 'letters':/[\u0063\u24D2\uFF43\u0107\u0109\u010B\u010D\u00E7\u1E09\u0188\u023C\uA73F\u2184]/g},
      {'base':'d', 'letters':/[\u0064\u24D3\uFF44\u1E0B\u010F\u1E0D\u1E11\u1E13\u1E0F\u0111\u018C\u0256\u0257\uA77A]/g},
      {'base':'dz','letters':/[\u01F3\u01C6]/g},
      {'base':'e', 'letters':/[\u0065\u24D4\uFF45\u00E8\u00E9\u00EA\u1EC1\u1EBF\u1EC5\u1EC3\u1EBD\u0113\u1E15\u1E17\u0115\u0117\u00EB\u1EBB\u011B\u0205\u0207\u1EB9\u1EC7\u0229\u1E1D\u0119\u1E19\u1E1B\u0247\u025B\u01DD]/g},
      {'base':'f', 'letters':/[\u0066\u24D5\uFF46\u1E1F\u0192\uA77C]/g},
      {'base':'g', 'letters':/[\u0067\u24D6\uFF47\u01F5\u011D\u1E21\u011F\u0121\u01E7\u0123\u01E5\u0260\uA7A1\u1D79\uA77F]/g},
      {'base':'h', 'letters':/[\u0068\u24D7\uFF48\u0125\u1E23\u1E27\u021F\u1E25\u1E29\u1E2B\u1E96\u0127\u2C68\u2C76\u0265]/g},
      {'base':'hv','letters':/[\u0195]/g},
      {'base':'i', 'letters':/[\u0069\u24D8\uFF49\u00EC\u00ED\u00EE\u0129\u012B\u012D\u00EF\u1E2F\u1EC9\u01D0\u0209\u020B\u1ECB\u012F\u1E2D\u0268\u0131]/g},
      {'base':'j', 'letters':/[\u006A\u24D9\uFF4A\u0135\u01F0\u0249]/g},
      {'base':'k', 'letters':/[\u006B\u24DA\uFF4B\u1E31\u01E9\u1E33\u0137\u1E35\u0199\u2C6A\uA741\uA743\uA745\uA7A3]/g},
      {'base':'l', 'letters':/[\u006C\u24DB\uFF4C\u0140\u013A\u013E\u1E37\u1E39\u013C\u1E3D\u1E3B\u017F\u0142\u019A\u026B\u2C61\uA749\uA781\uA747]/g},
      {'base':'lj','letters':/[\u01C9]/g},
      {'base':'m', 'letters':/[\u006D\u24DC\uFF4D\u1E3F\u1E41\u1E43\u0271\u026F]/g},
      {'base':'n', 'letters':/[\u006E\u24DD\uFF4E\u01F9\u0144\u00F1\u1E45\u0148\u1E47\u0146\u1E4B\u1E49\u019E\u0272\u0149\uA791\uA7A5]/g},
      {'base':'nj','letters':/[\u01CC]/g},
      {'base':'o', 'letters':/[\u006F\u24DE\uFF4F\u00F2\u00F3\u00F4\u1ED3\u1ED1\u1ED7\u1ED5\u00F5\u1E4D\u022D\u1E4F\u014D\u1E51\u1E53\u014F\u022F\u0231\u00F6\u022B\u1ECF\u0151\u01D2\u020D\u020F\u01A1\u1EDD\u1EDB\u1EE1\u1EDF\u1EE3\u1ECD\u1ED9\u01EB\u01ED\u00F8\u01FF\u0254\uA74B\uA74D\u0275]/g},
      {'base':'oi','letters':/[\u01A3]/g},
      {'base':'ou','letters':/[\u0223]/g},
      {'base':'oo','letters':/[\uA74F]/g},
      {'base':'p','letters':/[\u0070\u24DF\uFF50\u1E55\u1E57\u01A5\u1D7D\uA751\uA753\uA755]/g},
      {'base':'q','letters':/[\u0071\u24E0\uFF51\u024B\uA757\uA759]/g},
      {'base':'r','letters':/[\u0072\u24E1\uFF52\u0155\u1E59\u0159\u0211\u0213\u1E5B\u1E5D\u0157\u1E5F\u024D\u027D\uA75B\uA7A7\uA783]/g},
      {'base':'s','letters':/[\u0073\u24E2\uFF53\u00DF\u015B\u1E65\u015D\u1E61\u0161\u1E67\u1E63\u1E69\u0219\u015F\u023F\uA7A9\uA785\u1E9B]/g},
      {'base':'t','letters':/[\u0074\u24E3\uFF54\u1E6B\u1E97\u0165\u1E6D\u021B\u0163\u1E71\u1E6F\u0167\u01AD\u0288\u2C66\uA787]/g},
      {'base':'tz','letters':/[\uA729]/g},
      {'base':'u','letters':/[\u0075\u24E4\uFF55\u00F9\u00FA\u00FB\u0169\u1E79\u016B\u1E7B\u016D\u00FC\u01DC\u01D8\u01D6\u01DA\u1EE7\u016F\u0171\u01D4\u0215\u0217\u01B0\u1EEB\u1EE9\u1EEF\u1EED\u1EF1\u1EE5\u1E73\u0173\u1E77\u1E75\u0289]/g},
      {'base':'v','letters':/[\u0076\u24E5\uFF56\u1E7D\u1E7F\u028B\uA75F\u028C]/g},
      {'base':'vy','letters':/[\uA761]/g},
      {'base':'w','letters':/[\u0077\u24E6\uFF57\u1E81\u1E83\u0175\u1E87\u1E85\u1E98\u1E89\u2C73]/g},
      {'base':'x','letters':/[\u0078\u24E7\uFF58\u1E8B\u1E8D]/g},
      {'base':'y','letters':/[\u0079\u24E8\uFF59\u1EF3\u00FD\u0177\u1EF9\u0233\u1E8F\u00FF\u1EF7\u1E99\u1EF5\u01B4\u024F\u1EFF]/g},
      {'base':'z','letters':/[\u007A\u24E9\uFF5A\u017A\u1E91\u017C\u017E\u1E93\u1E95\u01B6\u0225\u0240\u2C6C\uA763]/g}
    ];
  
    for(var i=0; i<defaultDiacriticsRemovalMap.length; i++) {
        str = str.replace(defaultDiacriticsRemovalMap[i].letters, defaultDiacriticsRemovalMap[i].base);
    }
  
    return str;
}

/**
 * Save the current menu position.
 */
function saveMenuPosition() {
    window.localStorage.guystationStartSystem = JSON.stringify(generateStartSystem());
}

function finishBookshelfFolders(root) {
    for( var row of root.querySelectorAll(".bookshelf-folding") ) {
        var animation = row.folderAnimation;
        if( animation ) {
            animation.cancel();
            animation.oncancel();
        }
    }
}

// Keep each cover at its normal size as the space it occupies opens or closes.
function animateBookshelfFolder(track, folder, changed, open) {
    var gap = parseFloat(getComputedStyle(track).columnGap);
    var widths = changed.map(row => row.offsetWidth);
    var root = track.closest(".bookshelf");
    var preserveScroll = false;
    var manualScroll = () => { preserveScroll = true; };
    root.addEventListener("wheel", manualScroll, {passive: true});
    root.addEventListener("pointerdown", manualScroll, {passive: true});
    var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    var onMotionChange = () => { if( reducedMotion.matches ) finishBookshelfFolders(track); };
    reducedMotion.addListener(onMotionChange);
    var timing = {duration: 220, easing: "ease-in-out", direction: open ? "normal" : "reverse"};
    var animations = changed.map(function(row, index) {
        var motion = row.folderAnimation;
        if( motion ) {
            motion.reverse();
            if( motion.background ) motion.background.reverse();
            return motion.settled;
        }
        motion = row.animate([
            {marginRight: -(widths[index] + gap) + "px", clipPath: "inset(0 100% 0 0)", opacity: 0},
            {marginRight: "0px", clipPath: "inset(0 0% 0 0)", opacity: 1}
        ], timing);
        if( row.folderBackground ) {
            motion.background = row.folderBackground.animate([
                {clipPath: "inset(0 100% 0 0)"},
                {clipPath: "inset(-100% " + (-gap / 2) + "px)"}
            ], timing);
        }
        row.folderAnimation = motion;
        motion.settled = new Promise(resolve => {
            motion.onfinish = motion.oncancel = function() {
                if( row.folderAnimation !== motion || (motion.playState !== "finished" && motion.playState !== "idle") ) return;
                row.classList.remove("bookshelf-folding");
                if( motion.background ) motion.background.cancel();
                if( row.folderBackground ) row.folderBackground.hidden = row.classList.contains("hidden");
                row.removeAttribute("inert");
                delete row.folderAnimation;
                resolve();
            };
        });
        return motion.settled;
    });
    var settled = Promise.all(animations);
    track.folderTransition = settled;
    settled.then(function() {
        root.removeEventListener("wheel", manualScroll);
        root.removeEventListener("pointerdown", manualScroll);
        reducedMotion.removeListener(onMotionChange);
        if( track.folderTransition !== settled ) return;
        delete track.folderTransition;
        // Directional input may select a cover before it reaches its final position.
        var shelf = track.parentElement;
        var card = track.querySelector(".bookshelf-game.selected:not(.hidden)");
        if( !preserveScroll && track.isConnected && shelf.classList.contains("selected") && card && card !== folder ) {
            revealBookshelfSelection(shelf, showBookshelfSelection(shelf), {smooth: !reducedMotion.matches});
        }
    });
}

// Each track lists a folder immediately before its descendants. Keep nested
// expansion state when an outer folder closes, including in carousel copies.
function toggleMenuFolder(folder) {
    var system = folder.closest(".system").getAttribute("data-system");
    var parents = folder.getAttribute("data-parents");
    var name = folder.getAttribute("data-game");
    var path = parents ? parents + UUID + name : name;
    var open = !folder.classList.contains("children-showing");
    for( var track of document.querySelectorAll(".system .games") ) {
        if( track.parentElement.getAttribute("data-system") !== system ) continue;
        var visibleFolders = new Set();
        var animate = track.classList.contains("bookshelf-track") && typeof track.animate === "function" &&
            window.matchMedia("(prefers-reduced-motion: no-preference)").matches;
        var changed = [];
        for( var row of track.children ) {
            var rowParents = row.getAttribute("data-parents");
            if( rowParents === null ) continue;
            var rowName = row.getAttribute("data-game");
            if( rowParents === parents && rowName === name ) {
                row.classList.toggle("children-showing", open);
                if( row.hasAttribute("aria-expanded") ) row.setAttribute("aria-expanded", open);
                if( open ) visibleFolders.add(path);
            } else if( rowParents === path || rowParents.startsWith(path + UUID) ) {
                var visible = visibleFolders.has(rowParents);
                if( visible ) addBookshelfArtwork(row);
                if( animate && row.classList.contains("hidden") === visible ) {
                    row.classList.add("bookshelf-folding");
                    row.toggleAttribute("inert", !visible);
                    changed.push(row);
                }
                row.classList.toggle("hidden", !visible);
                if( row.folderBackground ) row.folderBackground.hidden = !visible && !row.classList.contains("bookshelf-folding");
                if( visible && row.classList.contains("children-showing") ) visibleFolders.add(rowParents + UUID + rowName);
            }
        }
        if( track.classList.contains("bookshelf-track") ) updateBookshelfCoverLayout(track);
        if( changed.length ) animateBookshelfFolder(track, folder, changed, open);
    }
    saveMenuPosition();
}

// A paused TV or Shadow game can still be stopped. Pausing local media
// leaves the player open, so its screen can still go Home.
function updateHomeStopButtons() {
    var stop = document.getElementById("quit-game");
    var home = document.getElementById("go-home");
    var tv = !!tvGame || !!document.querySelector(".system.playing, .game.playing");
    var homeOnTV = fullscreenPip || (tv && !(tvGame && tvGame.paused));
    var local = runningLocalGames().length > 0;
    var canStop = tv || local || shadowGames.length > 0;
    var canGoHome = homeOnTV || local || shadowGames.some(game => game.playing) ||
        (window.deviceLaunch && window.deviceLaunch.hasViewer && window.deviceLaunch.hasViewer());
    stop.manageOnly = !tv;
    stop.disabled = !canStop;
    stop.classList.toggle("inactive", stop.disabled);
    stop.onclick = !canStop ? null : function(e) {
        e.stopPropagation();
        if( tv ) quitGame();
        else displayRunningGames();
    };
    home.disabled = !canGoHome;
    home.classList.toggle("inactive", home.disabled);
    home.onclick = !canGoHome ? null : function(e) {
        e.stopPropagation();
        if( homeOnTV ) goHome();
        else openHeldMenuAction(home);
    };
}

/**
 * Toggle what buttons are available to click.
 */
function toggleButtons() {

    var selectedSystem = document.querySelector(".system.selected");
    var selectedGame = selectedSystem.querySelector(".game.selected:not([data-status])");
    var sourceSystem = selectedGame ? gameSourceSystem(selectedGame) : selectedSystem.getAttribute("data-system");
    if( window.playerProfiles ) window.playerProfiles.selection(selectedGame, sourceSystem);
    var launchGameButton = document.getElementById("launch-game");
    launchGameButton.title = selectedGame && selectedGame.hasAttribute("data-is-folder") ? "Toggle Folder" : "Launch on GuyStation";
    // Only allow a game to be launched if one is selected
    if( !selectedGame ) {
        launchGameButton.classList.add("inactive");
        launchGameButton.onclick = null;
    }
    else {
        launchGameButton.classList.remove("inactive");
        launchGameButton.onclick = function(e) { 
            e.stopPropagation();
            var selectedGameElement = document.querySelector(".system.selected .game.selected");
            if( selectedGameElement ) {
                if( selectedGameElement.hasAttribute("data-is-folder") ) {
                    toggleMenuFolder(selectedGameElement);
                }
                else {
                    launchMenuGameOnServer(selectedGameElement);
                }
            }
        };
    }

    updateHomeStopButtons();

    // Only allow browser if we are "playing" it
    var browserControlsButton = document.getElementById("browser-controls");
    var isPlaying = systemsDict.browser && Object.values(systemsDict.browser.games).some(game => game.playing);
    if( !isPlaying ) {
        browserControlsButton.onclick = null;
        browserControlsButton.classList.add("inactive");
    }
    else {
        browserControlsButton.onclick = function(e) { e.stopPropagation(); if( !document.querySelector("#browser-controls-form") ) displayBrowserControls(); };
        browserControlsButton.classList.remove("inactive");
    }

    // Only allow media if we are "on" a playable file
    var remoteMediaButton = document.getElementById("remote-media");
    var openLocally = localMenuItemLauncher(selectedGame, sourceSystem);
    if( openLocally ) {
        remoteMediaButton.onclick = function(e) { e.stopPropagation(); openLocally(false); };
        remoteMediaButton.classList.remove("inactive");
    }
    // screenshots
    else if( !nonSaveSystems.includes(sourceSystem) && selectedGame && hasMenuScreenshots(sourceSystem, selectedGame) ) {
        remoteMediaButton.onclick = function(e) { e.stopPropagation(); if( !document.querySelector("#remote-media-form-screenshots") ) displayRemoteMediaScreenshots(); };
        remoteMediaButton.classList.remove("inactive");
    }
    else {
        remoteMediaButton.onclick = null;
        remoteMediaButton.classList.add("inactive");
    }

    var screencastButton = document.getElementById("screencast");
    updateShadowLaunchButton(selectedGame);
    if( !isServer ) {
        screencastButton.onclick = function(e) { e.stopPropagation(); if( !document.querySelector("#remote-screencast-form") ) displayPreferredScreencast(); };
        screencastButton.classList.remove("inactive");
    }
    else {
        screencastButton.onclick = null;
        screencastButton.classList.add("inactive");
    }

    // These forms can target a different system, even from a read-only shelf.
    var restricted = window.playerProfiles && window.playerProfiles.restricted();
    var editableSystems = restricted ? [] : gameSystemKeys();
    var editableGame = editableSystems.some(key => Object.keys(systemsDict[key].games).length);
    var anySave = document.querySelector(".game .current-save");
    var updateGameButton = document.getElementById("update-game");
    var deleteGameButton = document.getElementById("delete-game");
    var addSaveButton = document.getElementById("add-save");
    var changeSaveButton = document.getElementById("change-save");
    var updateSaveButton = document.getElementById("update-save");
    var deleteSaveButton = document.getElementById("delete-save");
    document.getElementById("quick-resume").onclick = function(e) {
        e.stopPropagation();
        if( !makingRequest && !document.querySelector("#quick-resume-form") ) displayQuickResume();
    };
    var joypadConfigButton = document.getElementById("joypad-config");
    //var messagingButton = document.getElementById("messaging");
    if( !editableGame ) {
        updateGameButton.onclick = null; 
        updateGameButton.classList.add("inactive");
        deleteGameButton.onclick = null;
        deleteGameButton.classList.add("inactive");
    }
    else {
        updateGameButton.onclick = function(e) { e.stopPropagation(); if( !document.querySelector("#update-game-form") ) displayUpdateGame(); };
        updateGameButton.classList.remove("inactive");
        deleteGameButton.onclick = function(e) { e.stopPropagation(); if( !document.querySelector("#delete-game-form") ) displayDeleteGame(); };
        deleteGameButton.classList.remove("inactive");
    }
    if(!anySave) {
        addSaveButton.onclick = null;
        addSaveButton.classList.add("inactive");
        changeSaveButton.onclick = null;
        changeSaveButton.classList.add("inactive");
        updateSaveButton.onclick = null;
        updateSaveButton.classList.add("inactive");
        deleteSaveButton.onclick = null;
        deleteSaveButton.classList.add("inactive");
    }
    else {
        addSaveButton.onclick = function(e) { e.stopPropagation(); if( !document.querySelector("#add-save-form") ) displayAddSave(); };
        addSaveButton.classList.remove("inactive");
        updateSaveButton.onclick = function(e) { e.stopPropagation(); if( !document.querySelector("#update-save-form") ) displayUpdateSave(); };
        updateSaveButton.classList.remove("inactive");
        changeSaveButton.onclick = function(e) { e.stopPropagation(); if( !document.querySelector("#change-save-form") ) displaySelectSave(); };
        changeSaveButton.classList.remove("inactive");
        deleteSaveButton.onclick = function(e) { e.stopPropagation(); if( !document.querySelector("#delete-save-form") ) displayDeleteSave(); };
        deleteSaveButton.classList.remove("inactive");
    }
    
    var addGameButton = document.getElementById("add-game");
    if( !editableSystems.length ) {
        addGameButton.onclick = null;
        addGameButton.classList.add("inactive");
    } else {
        addGameButton.onclick = function(e) { e.stopPropagation(); if( !document.querySelector("#add-game-form") ) displayAddGame(); };
        addGameButton.classList.remove("inactive");
    }
 
    // Always allow joypad config
    joypadConfigButton.onclick = function(e) { e.stopPropagation(); if( !document.querySelector("#joypad-config-form") ) displayJoypadConfig(); };

    // Always allow messaging
    messaging.onclick = function(e) { e.stopPropagation(); if( !document.querySelector("#messaging-form") ) displayMessaging(); }

    document.getElementById("tv-remotes").onclick = function(e) {
        e.stopPropagation();
        if( !document.querySelector(".modal #tv-remotes-form") ) window.tvRemotes.open();
    };

    // Always allow power controls
    document.getElementById("power-options").onclick = function(e) { e.stopPropagation(); if( !document.querySelector("#power-options-form") ) displayPowerOptions(); }

    // always allow pip
    document.getElementById("picture-in-picture").onclick = function(e) { e.stopPropagation(); if( !document.querySelector("#pip-form") ) displayPictureInPicture(); }
}

/**
 * Determine if a game is being played.
 * @param {string} system - The system to check.
 * @param {string} game - The game to check.
 * @param {Array<string>} parents - The parents of the game.
 * @returns {boolean} - Whether the game is being played or not.
 */
function isBeingPlayed( system, game, parents ) {
    var gameInFolder = getGamesInFolder(parents, system)[game];
    if( systemsDict[system] && gameInFolder && gameInFolder.playing ) return true;
    return false;
}

/**
 * Do a redraw maintaining the current position.
 * @param {string} [oldSystemName] - The old name of the system if it changed.
 * @param {string} [newSystemName] - The new name of the system if it changed (null if it was deleted).
 * @param {string} [oldGameName] - The old name of the game if it changed.
 * @param {string} [newGameName] - The new name of the game if it changed (null if it was deleted).
 * @param {Array<string>} [oldParents] - The old parents if it changed.
 * @param {Array<string>} [newParents] - The new parents if it changed.
 * @param {boolean} [keepCurrentSearch] - Keep the current search (only in place on a search to not blank out search, other than that we don't want redraw to keep a search).
 * @param {boolean} [searchOrSortUpdated] - True if search or sort was updated - need to alert server.
 * @param {Function} [callback] - A callback to run.
 */
function redraw( oldSystemName, newSystemName, oldGameName, newGameName, oldParents, newParents, keepCurrentSearch, searchOrSortUpdated, callback ) {
    if( !keepCurrentSearch ) {
        clearSearch();
        searchOrSortUpdated = true;
    }
    draw( generateStartSystem( oldSystemName, newSystemName, oldGameName, newGameName, oldParents, newParents ) );
    if( callback ) callback();
}

/**
 * Get all the open folders.
 * @param {Object} games - A games object (e.g. systems[system].games).
 * @param {Array} arr - An array that will be populated by the function.
 * @param {Array<string>} parents - The parents of the current games object.
 * @param {string} system - The system the folders are for.
 * @param {string} [oldSystemName] - The old name of the system if it changed.
 * @param {string} [newSystemName] - The new name of the system if it changed (null if it was deleted).
 * @param {string} [oldGameName] - The old name of the game if it changed.
 * @param {string} [newGameName] - The new name of the game if it changed (null if it was deleted).
 * @param {Array<string>} [oldParents] - The old parents if it changed.
 * @param {Array<string>} [newParents] - The new parents if it changed.
 */
function getOpenFolders(games, arr, parents, system, oldSystemName, newSystemName, oldGameName, newGameName, oldParents, newParents) {
    for( var game of Object.keys(games) ) {
        var curParents = parents.slice(0);
        var gameEntry = games[game];
        if( gameEntry.isFolder ) {

            var lookingSystem = system;
            var lookingGame = game;
            var lookingParents = curParents.slice(0);
            
            // For deletes, we just don't care. Literally just ignore.

            if( oldParents && newParents ) {
                // check if we need to update game and parents while we look
                if( system == newSystemName && game == newGameName && JSON.stringify(curParents) == JSON.stringify(newParents) ) {
                    lookingGame = oldGameName;
                    lookingParents = oldParents.slice(0);
                    lookingSystem = oldSystemName;
                }
                // check if we need to update parents while we look, because what we updated was a folder
                else if( system === newSystemName ) {
                    var movedFolder = newParents.concat(newGameName);
                    if( movedFolder.every((part, index) => part === curParents[index]) ) {
                        lookingParents = oldParents.concat(oldGameName, curParents.slice(movedFolder.length));
                        lookingSystem = oldSystemName;
                    }
                }
            }

            var lookingElement = document.querySelector('.system[data-system="'+lookingSystem+'"] .game[data-game="'+encodeURIComponent(lookingGame)+'"][data-parents="'+parentsArrayToString(lookingParents)+'"]');
            if( lookingElement && lookingElement.classList.contains("children-showing") ) {
                arr.push({game: gameEntry.game, parents: curParents.slice()});
            }

            curParents.push( gameEntry.game );
            getOpenFolders(gameEntry.games, arr, curParents, system, oldSystemName, newSystemName, oldGameName, newGameName, oldParents, newParents);
        }
    }
}

/**
 * Generate a startSystem object that can be passed to the draw function to start at the current position in the menu.
 * @param {string} [oldSystemName] - The old name of the system if it changed.
 * @param {string} [newSystemName] - The new name of the system if it changed (null if it was deleted).
 * @param {string} [oldGameName] - The old name of the game if it changed.
 * @param {string} [newGameName] - The new name of the game if it changed (null if it was deleted).
 * @param {Array<string>} [oldParents] - The old parents if it changed.
 * @param {Array<string>} [newParents] - The new parents if it changed.
 * @returns {Object} An object that can be passed to the draw function to start - include the parents string and game.
 */
function generateStartSystem( oldSystemName, newSystemName, oldGameName, newGameName, oldParents, newParents ) {
    var currentSystem = document.querySelector(".system.selected").getAttribute("data-system");
    var systems = document.querySelectorAll(".system");
    var games = {};
    var openFolders = {};

    for(var i=0; i<systems.length; i++) {
        var selectedGameElement = systems[i].querySelector(".game.selected"); // guaranteed since takes place before redraw
        if( systems[i].hasAttribute("data-is-recent") || systems[i].hasAttribute("data-is-favorites") ) {
            // On first entering Recent after a game launch, start at the newest item.
            // Keep the full identity during redraws while the player is browsing Recent.
            if( selectedGameElement && currentSystem === systems[i].getAttribute("data-system") ) {
                var selectedRecent = {
                    sourceSystem: gameSourceSystem(selectedGameElement),
                    game: decodeURIComponent(selectedGameElement.getAttribute("data-game")),
                    parents: selectedGameElement.getAttribute("data-parents")
                };
                if( selectedRecent.sourceSystem === oldSystemName && selectedRecent.game === oldGameName &&
                    oldParents && selectedRecent.parents === parentsArrayToString(oldParents) && newGameName ) {
                    selectedRecent.sourceSystem = newSystemName;
                    selectedRecent.game = newGameName;
                    if( newParents ) selectedRecent.parents = parentsArrayToString(newParents);
                }
                games[currentSystem] = selectedRecent;
            }
            continue;
        }
        var selectedGame = null;
        var selectedParents = null;
        var useNewParents = false;
        if( selectedGameElement ) {
            selectedGame = decodeURIComponent(selectedGameElement.getAttribute("data-game"));
            selectedParents = selectedGameElement.getAttribute("data-parents"); 
            // newGameName being null means the game was deleted, we have to try to get a close by index
            // also if we are changing systems we want to do a delete
            // it's ok if we leave the folder - there will always be a previous sibling and that will the folder in some cases
            // which is fine
            // deleting an item might also delete a playlist(s) if it was the last item in the list(s) which might result in the previous/next sibling being removed. In this case, we restart at the top but should we?
            if( systems[i].getAttribute("data-system") == oldSystemName && selectedGame == oldGameName && selectedParents == parentsArrayToString(oldParents) && (newGameName === null || oldSystemName != newSystemName) ) {
                var siblings = selectedGameElement.parentElement.querySelectorAll(".game");
                var position = Array.prototype.indexOf.call(siblings, selectedGameElement);
                selectedGameElement = siblings[position - 1] || siblings[position + 1] || null;
                selectedGame = selectedGameElement && decodeURIComponent(selectedGameElement.getAttribute("data-game"));
            }
            // If the game name is updated, we'll have to change it
            else if( systems[i].getAttribute("data-system") == oldSystemName && selectedGame == oldGameName && selectedParents == parentsArrayToString(oldParents) ) {
                selectedGame = newGameName;
                useNewParents = true;
            }
            if( selectedGameElement ) selectedParents = selectedGameElement.getAttribute("data-parents"); 
        }
        games[systems[i].getAttribute("data-system")] = { "game": selectedGame, "parents": newParents && useNewParents ? parentsArrayToString( newParents ) : selectedParents };
        
        var system = systems[i].getAttribute("data-system");
        var source = systemsDict[system];
        // Classic can have multiple copies of each system with identical folder state.
        if( source && source.games && !openFolders[system] ) {
            var arr = [];
            if( oldSystemName || newSystemName || oldGameName || newGameName || oldParents || newParents ) {
                // Edits need the new catalog to match moved, renamed or deleted folders to the old menu.
                getOpenFolders( source.games, arr, [], system, oldSystemName, newSystemName, oldGameName, newGameName, oldParents, newParents );
            } else {
                // Include expanded subfolders even when their parent is currently collapsed.
                for( var folder of systems[i].querySelectorAll(".game.children-showing") ) {
                    arr.push({game: decodeURIComponent(folder.getAttribute("data-game")),
                        parents: parentsStringToArray(folder.getAttribute("data-parents"))});
                }
            }
            openFolders[system] = arr;
        }
    }
    return { system: currentSystem, games: games, openFolders: openFolders };
}

/**
 * Get the index of an array given a starting position and offset if treating the array like a circle.
 * @param {number} index - The starting index.
 * @param {Array} arr - The array to find the index of.
 * @param {number} offset - The offset amount.
 * @returns {number} The index.
 */
function getIndex( index, arr, offset ) {
    if( index + offset >= arr.length ) {
        return ( index + offset ) % arr.length;
    }
    else if( index + offset < 0 ) {
        var val = arr.length + ( index + offset ) % arr.length;
        if( val == arr.length ) val = 0;
        return val;
    }
    else {
        return index + offset;
    }
}

function selectCarouselSystem(system, selected) {
    system.classList.toggle("selected", selected);
    if( system.dataset.system === "steam" ) system.firstElementChild.tabIndex = selected ? 0 : -1;
}

/**
 * Move the menu a given number of spaces.
 * @param {number} spaces - The number of spaces to move the menu.
 */
function moveMenu( spaces ) {
    resetBubbleScreenshots();
    // Modulo the number of spaces to move if beyond the list size
    spaces = spaces % (expandCountLeft + expandCountRight + 1);
    // The currently selected system is no longer selected
    selectCarouselSystem(document.querySelector(".system.selected"), false);
    // Get all the systems
    var systems = document.querySelectorAll(".system");
    for( var i=0; i<systems.length; i++ ) {
        systems[i].classList.remove("no-transition"); // Return all elements to default transition

        // Get the current offset of the system
        var offset = systems[i].style.transform;
        if( offset ) {
            offset = parseInt(offset.match(/([\+\-]?\s?\d+)px/)[1].replace(/\s/,""));
        }
        else {
            offset = 0;
        }
        offset += spaces * SPACING;

        // wrap the fringe elements, temporarily disabling their transition so they don't
        // fly across the screen
        if( offset > SPACING * expandCountRight ) {
            offset -= (SPACING * expandCountLeft + SPACING * expandCountRight) + SPACING;
            systems[i].classList.add("no-transition");
        }
        else if( offset < (-SPACING * expandCountLeft) ) {
            offset += (SPACING * expandCountLeft + SPACING * expandCountRight) + SPACING;
            systems[i].classList.add("no-transition");
        }

        // If this element's offset is 0, it is now selected
        if( offset == 0 ) {
            selectCarouselSystem(systems[i], true);
        }
        // Set the offset
        systems[i].style.transform = "translateX( calc( -50% + "+(offset)+"px ) )translateY(-50%)";
    }
    toggleButtons();
    saveMenuPosition();
    setMarquee();
    displayGamePreview();
}

/**
 * Move the sub menu a given spaces.
 * @param {number} spaces - The number of spaces to move the submenu.
 */
function moveSubMenu( spaces ) {
    resetBubbleScreenshots();
    // We have to update all systems
    // Get the currently selected system
    var currentSystem = document.querySelector(".system.selected").getAttribute("data-system");
    // Get all menu items matching that system
    var subMenus = document.querySelectorAll(".system[data-system='"+currentSystem+"'] .games");
    // Get the height of elements
    var height;
    try {
        height = document.querySelector(".game:not(.hidden)").offsetHeight;
    }
    catch(err) {
        // there is no visible element to move
        return;
    }

    // For each matching submenu
    for( var i=0; i<subMenus.length; i++ ) {
        var subMenu = subMenus[i];

        var currentOffset = subMenu.style.transform;

        // Get the current offset of the sub menu
        if( currentOffset ) {
            currentOffset = parseInt(currentOffset.match(/(\-?\d+)px/)[1].replace(/\s/,""));
        }
        else {
            currentOffset = 0;
        }

        // Get the list of all the games in the submenu
        var games = subMenu.querySelectorAll(".game:not(.hidden)");
        // Don't do anything if there aren't any games
        if( games.length == 0 ) {
            continue;
        }

        // Get the current selected index
        // Since the submenu will move up one space (one "height") when we 
        // get the next item, we have to multiple by -1
        // when basing the index off the offset of the submenu
        var currentIndex = currentOffset/height * -1;
        // Calculate the new index
        var newIndex = getIndex( currentIndex, games, spaces );
        // Get the new offset, once again multiplying by negative 1 to
        // give us a negative number (or 0)
        var newOffset = newIndex * height * -1;

        // No game is currently selected
        subMenu.querySelector(".game.selected").classList.remove("selected");

        // If the game is above the selected game, hide it
        for( var j=0; j<newIndex; j++ ) {
            games[j].classList.add("above");
        }
        // Select the game
        games[newIndex].classList.add("selected");
        // Otherwise make sure the game is shown
        for( var j=newIndex; j<games.length; j++ ) {
            games[j].classList.remove("above");
        }
        // do this to make sure we get hidden games removed "above"
        // it doesn't matter for adding above, since they are hidden anyway
        var nextElement = games[newIndex].nextElementSibling;
        while( nextElement ) {
            nextElement.classList.remove("above");
            nextElement = nextElement.nextElementSibling;
        }

        // Set the submenu offset
        subMenu.style.transform = "translateY("+newOffset+"px)";
    }
    toggleButtons();
    saveMenuPosition();
    setMarquee();
    displayGamePreview();
}

/**
 * Determine if an element is a leaf element.
 * @param {HTMLElement} element - The game element to consider.
 * @param {string} system - The system the game is on.
 * @returns {boolean} - True if the element is a leaf node, false if it is not.
 */
function isLeafElement(element, system) {
    var parents = parentsStringToArray(element.getAttribute("data-parents"));
    parents.push( decodeURIComponent(element.getAttribute("data-game")) );
    var parentsString = parentsArrayToString(parents);
    return document.querySelector('.system[data-system="'+system+'"] .game[data-parents="'+parentsString+'"]') ? false : true;
}

/**
 * Get the selected values to display in menus.
 * so first it will look at the selected item, then it will look for items in the same folder, then it will look for any item, then any system
 * of course changeSystem will not look at any selected system, since we are assured the one we are on is valid before switching
 * of course changeFolders will not look at system nor any item, since we are assured there is one in the same folder before switching
 * @param {boolean} systemSaveAllowedOnly - True if we should only consider systems that allow for saves - the current save will not be returned without it.
 * @param {boolean} noFolders - True if we should exclude all folders from consideration - the current save will not be returned without it.
 * @param {boolean} onlyWithLeafNodes - True if we should only allow leaf nodes (empty folders or games).
 * @param {boolean} noExcludeArray - True if there should be no exclude array.
 * @param {boolean} editableOnly - Only choose games that GuyStation can edit.
 * @returns {Object} an object with selected values.
 */
function getSelectedValues(systemSaveAllowedOnly, noFolders, onlyWithLeafNodes, noExcludeArray, editableOnly) {
    var currentSystemElement = document.querySelector(".system.selected");
    var currentSystem = currentSystemElement.getAttribute("data-system");
    var currentGame = "";
    var currentSave = "";
    var currentParents = [];
    var highlighted = false;

    var currentGameElement = document.querySelector(".system.selected .game.selected");
    if( currentGameElement ) currentSystem = gameSourceSystem(currentGameElement);
    else if( currentSystemElement.hasAttribute("data-is-recent") || currentSystemElement.hasAttribute("data-is-favorites") ) currentSystem = Object.keys(systemsDict)[0];
    var gameElementParentsString;
    if( currentGameElement ) gameElementParentsString = currentGameElement.getAttribute("data-parents");
    var excludeArray = systemSaveAllowedOnly ? nonSaveSystems : nonGameSystems;
    if( noExcludeArray ) excludeArray = [];
    if( editableOnly || systemSaveAllowedOnly ) excludeArray = excludeArray.concat(Object.keys(systemsDict).filter(key => systemsDict[key].readOnly));
    if( currentGameElement && !excludeArray.includes(currentSystem) 
        && (!noFolders || !currentGameElement.hasAttribute("data-is-folder")) 
        && (!onlyWithLeafNodes || isLeafElement(currentGameElement, currentSystem) ) ) {
        // We have a currently selected game we can use
        currentGame = decodeURIComponent(currentGameElement.getAttribute("data-game"));
        currentParents = parentsStringToArray(gameElementParentsString);
        if( systemSaveAllowedOnly && noFolders ) {
            currentSave = currentGameElement.querySelector(".current-save").innerText;
        }
        highlighted = true; // The system is selected to the user
    }
    // We have an item, but its a folder, and we aren't allowing folders
    // Try to find another item in the same system and folder that is not a folder
    // note how we know know we don't want a folder
    else if( noFolders && currentGameElement && !excludeArray.includes(currentSystem) && document.querySelector('.system.selected .game[data-parents="'+gameElementParentsString+'"]:not([data-is-folder])') ) {
        currentGameElement = document.querySelector('.system.selected .game[data-parents="'+gameElementParentsString+'"]:not([data-is-folder])');
        currentGame = decodeURIComponent(currentGameElement.getAttribute("data-game"));
        currentParents = parentsStringToArray(currentGameElement.getAttribute("data-parents"));
        if( systemSaveAllowedOnly && noFolders ) {
            currentSave = currentGameElement.querySelector(".current-save").innerText;
        }
    }
    // We have an item, but its a non-leaf node, and we aren't allowing those
    // DO the same as above
    else if( onlyWithLeafNodes && currentGameElement && !excludeArray.includes(currentSystem) && Array.prototype.slice.call(document.querySelectorAll('.system.selected .game[data-parents="'+gameElementParentsString+'"]')).filter( (el) => isLeafElement(el, currentSystem) ).length ) {
        currentGameElement = Array.prototype.slice.call(document.querySelectorAll('.system.selected .game[data-parents="'+gameElementParentsString+'"]')).filter( (el) => isLeafElement(el, currentSystem) )[0];
        currentGame = decodeURIComponent(currentGameElement.getAttribute("data-game"));
        currentParents = parentsStringToArray(currentGameElement.getAttribute("data-parents"));
    }
    // We've failed at finding an item in the same folder, so try to find any item that is not a folder in the system
    // we don't bother to try to find highest level first in this and in createSystemMenu?
    else if( noFolders && currentGameElement && !excludeArray.includes(currentSystem) && document.querySelector(".system.selected .game:not([data-is-folder])") ) {
        currentGameElement = document.querySelector(".system.selected .game:not([data-is-folder])");
        currentGame = decodeURIComponent(currentGameElement.getAttribute("data-game"));
        currentParents = parentsStringToArray(currentGameElement.getAttribute("data-parents"));
        if( systemSaveAllowedOnly && noFolders ) {
            currentSave = currentGameElement.querySelector(".current-save").innerText;
        }
    }
    // We have an item, but its a non-leaf node, and we aren't allowing those
    // DO the same as above
    else if( onlyWithLeafNodes && currentGameElement && !excludeArray.includes(currentSystem) && Array.prototype.slice.call(document.querySelectorAll('.system.selected .game')).filter( (el) => isLeafElement(el, currentSystem) ).length ) {
        currentGameElement = Array.prototype.slice.call(document.querySelectorAll('.system.selected .game')).filter( (el) => isLeafElement(el, currentSystem) )[0];
        currentGame = decodeURIComponent(currentGameElement.getAttribute("data-game"));
        currentParents = parentsStringToArray(currentGameElement.getAttribute("data-parents"));
    }
    else {
        // We'll have to use a different system
        // Classic rotates its DOM, so measure distance in the same display
        // order as the shelves. Prefer the next shelf when two are equally near.
        var order = Object.keys(systemsDict).sort((a, b) => (shelfNames[a] || a).localeCompare(shelfNames[b] || b));
        var center = order.indexOf(currentSystem);
        var anySelectedGameElement;
        var selector = noFolders ? ".game:not([data-is-folder])" : ".game";
        var shelves = new Map(Array.from(document.querySelectorAll(".system"), el => [el.dataset.system, el]));
        for( var offset = 0; offset < order.length && !anySelectedGameElement; offset++ ) {
            for( var index of offset ? [center + offset, center - offset] : [center] ) {
                var key = order[index];
                var shelf = shelves.get(key);
                if( !shelf || excludeArray.includes(key) ) continue;
                var row = shelf.querySelector(selector + ".selected");
                if( row && (!onlyWithLeafNodes || isLeafElement(row, key)) ) anySelectedGameElement = row;
                else if( editableOnly || systemSaveAllowedOnly ) {
                    // A search or a selected folder can leave no eligible highlight.
                    anySelectedGameElement = Array.from(shelf.querySelectorAll(selector))
                        .find(item => !onlyWithLeafNodes || isLeafElement(item, key));
                }
                if( anySelectedGameElement ) break;
            }
        }
        if( anySelectedGameElement ) {
            currentSystem = anySelectedGameElement.closest(".system").getAttribute("data-system");
            currentGame = decodeURIComponent(anySelectedGameElement.getAttribute("data-game"));
            currentParents = parentsStringToArray(anySelectedGameElement.getAttribute("data-parents"));
            if( systemSaveAllowedOnly && noFolders ) {
                currentSave = anySelectedGameElement.querySelector(".current-save").innerText;
            }
        }
    }

    return { system: currentSystem, game: currentGame, save: currentSave, parents: currentParents, highlighted: highlighted };
}

/**
 * Open a browser link remotely.
 * @param {string} system - The browser system.
 */
function openRemoteMediaBrowser( system, fromRemoteMode, selected ) {
    var data = getGamesInFolder( selected.parents, system )[selected.game];
    if( !data || !data.siteUrl ) return false;
    var linked = !isServer && fromRemoteMode === true;
    var player = {};
    function closed() {
        player.closed = true;
        if( player.timer ) clearInterval(player.timer);
        if( localBrowserPlayer !== player ) return;
        localBrowserPlayer = null;
        window.deviceLaunch.setLocalGame(null);
    }
    function openedItem(success) {
        if( success === false ) return false;
        recordSharedRecentItem(system, selected.game, selected.parents);
        if( linked && window.deviceLaunch && window.deviceLaunch.setLocalGame && !player.closed &&
            (player.popup || typeof gsExtensionHome === "function") ) {
            if( localBrowserPlayer && localBrowserPlayer.timer ) clearInterval(localBrowserPlayer.timer);
            localBrowserPlayer = player;
            var active = () => localBrowserPlayer === player && !player.closed && (!player.popup || !player.popup.closed);
            window.deviceLaunch.setLocalGame({system, ...selected, paused: false}, active);
            if( player.popup ) player.timer = setInterval(() => { if( player.popup.closed ) closed(); }, 1500);
        }
        return true;
    }
    // They may have the GuyStation remote chrome extension installed which allows us to run scripts remotely.
    if( typeof gsExtensionRunScript !== 'undefined' ) {
        // Older versions dispatch the launch without returning an acknowledgement.
        var result = gsExtensionRunScript( data.siteUrl, data.script, {returnToGuyStation: linked, onClosed: closed} );
        return result && typeof result.then === "function" ? result.then(openedItem, () => false) : openedItem(result);
    }
    var appWindow = isServer && new URLSearchParams(window.location.search).has("app_window");
    // With noopener Chrome returns null even after successfully opening the tab.
    var opened = window.open(data.siteUrl, "_blank", appWindow ? "noopener" : "");
    if( !opened && !appWindow ) return false;
    if( linked ) player.popup = opened;
    return openedItem(true);
}

function recordSharedRecentItem(system, game, parents, player) {
    var requestedHash = systemsDictHash;
    makeRequest("POST", "/recent", { system, game, parents, ...player }, function(responseText) {
        refreshMenuCatalog(responseText, requestedHash);
    });
}

/**
 * Display remote media for a game - an album of screenshots.
 * This should not be shown if there are no screenshots.
 */
function displayRemoteMediaScreenshots() {
    var form = document.createElement("div");
    form.setAttribute("id", "remote-media-form-screenshots");
    var selected = getSelectedValues();
    form.appendChild( createFormTitle(selected.game + " Screenshots") );

    var screenshots = getAllScreenshots(selected.system, selected.game, selected.parents);
    for( var i=0; i<screenshots.length; i++ ) {
        var img = document.createElement("img");
        img.setAttribute("src", screenshots[i]);
        if( i>0 ) img.classList.add("hidden");
        form.appendChild(img);
    }

    var nextScreenshot = function(offset) {
        var imgElement = document.querySelector('.modal #remote-media-form-screenshots img:not(.hidden)');
        var imgElements = document.querySelectorAll('.modal #remote-media-form-screenshots img');
        var elementIndex = Array.prototype.indexOf.call( imgElements, imgElement );
        var newIndex = getIndex( elementIndex, imgElements, offset );
        var newElement = imgElements[newIndex];
        imgElement.classList.add("hidden");
        newElement.classList.remove("hidden");
        document.querySelector("#remote-media-form-screenshots .current-position").innerText = newIndex+1;
    };

    var backButton = createButton( '<i class="fas fa-chevron-left"></i>', function() {
        nextScreenshot(-1);
    } );
    backButton.setAttribute("id", "previous-screenshot");
    var forwardButton = createButton( '<i class="fas fa-chevron-right"></i>', function() {
        nextScreenshot(1);
    } );
    forwardButton.setAttribute("id", "next-screenshot");
    form.appendChild( backButton );
    form.appendChild( forwardButton );

    form.appendChild(createPositionIndicator( 1, screenshots.length ));

    launchModal(form);
}

function formatMediaTime(seconds) {
    var hours = Math.floor(seconds / 3600);
    var minutes = Math.floor(seconds % 3600 / 60);
    var remaining = Math.floor(seconds % 60);
    return (hours ? hours + ":" + String(minutes).padStart(2, "0") : minutes) + ":" + String(remaining).padStart(2, "0");
}

/**
* Wrap Video Controls
* @param {HTMLElement} video - The video element.
* @param {string} [title] - The title of the video.
* @param {string} [subtitle] - The subtitle of the video.
* @param {Function} [next] - The next function.
* @param {Function} [previous] - The previous function.
*/
function wrapVideoControls(video, title, subtitle, next, previous) {
    var videoContainer = document.createElement("div");
    videoContainer.classList.add("video-container");
    video.removeAttribute("controls");

    videoContainer.appendChild(video);

    var controls = document.createElement("div");
    controls.classList.add("video-controls");

    // title
    var titles = document.createElement("div");
    titles.classList.add("video-titles");
    if( title ) {
        var titleAndSubtitle = document.createElement("div");
        var titleTitle = document.createElement("div");
        titleTitle.classList.add("video-title");
        titleTitle.innerText = title;
        titleAndSubtitle.appendChild(titleTitle);
        if( subtitle ) {
            var subtitleTitle = document.createElement("div");
            subtitleTitle.classList.add("video-subtitle");
            subtitleTitle.innerText = subtitle;
            titleAndSubtitle.appendChild(subtitleTitle);
        }
        titles.appendChild(titleAndSubtitle);
    }

    // gap
    var gap = document.createElement("div");
    gap.classList.add("video-gap");
    titles.appendChild(gap);

    // next and previous
    if( next || previous ) {
        if( previous ) {
            var previousElement = document.createElement("i");
            previousElement.classList.add("fas", "fa-chevron-left");
            previousElement.addEventListener("click", function(e) {
                e.stopPropagation();
                e.preventDefault();
                previous();
            });
            previousElement.classList.add("video-previous");
            titles.prepend(previousElement);
        }
        if( next ) {
            var nextElement = document.createElement("i");
            nextElement.classList.add("fas", "fa-chevron-right");
            nextElement.addEventListener("click", function(e) {
                e.stopPropagation();
                e.preventDefault();
                next();
            });
            nextElement.classList.add("video-next");
            titles.appendChild(nextElement);
        }
    }

    // hover
    var hoverTimeout;
    var HOVER_TIMEOUT_TIME = 1000;
    function hideVideoControls() {
        if( menu.classList.contains("show-menu") ) return;
        controls.classList.remove("show-controls");
        titles.classList.remove("show-controls");
        hideVideoMenu();
        noClick = false;
    }
    var noClick = false;

    let events = ["mouseover","mousemove","mouseout"];
    if( isTouch() ) events = ["touchstart", "touchmove", "touchend"];
    let eventsDown = ["mousedown","mousemove","mouseup"];
    if( isTouch() ) eventsDown = ["touchstart", "touchmove", "touchend"];
    videoContainer.addEventListener(events[0], function(e) {
        if( !controls.classList.contains("show-controls") && !controls.classList.contains("video-paused") ) {
            noClick = true;
            e.stopPropagation();
        }
        else noClick = false;
        clearTimeout(hoverTimeout);
        controls.classList.add("show-controls");
        titles.classList.add("show-controls");
        hoverTimeout = setTimeout( hideVideoControls, HOVER_TIMEOUT_TIME*4 );
    });
    videoContainer.addEventListener(events[1], function(e) {
        if( !controls.classList.contains("show-controls") && !controls.classList.contains("video-paused") ) {
            noClick = true;
            e.stopPropagation();
        }
        else noClick = false;
        clearTimeout(hoverTimeout);
        controls.classList.add("show-controls");
        titles.classList.add("show-controls");
        hoverTimeout = setTimeout( hideVideoControls, HOVER_TIMEOUT_TIME*4 );
    });
    if( !isTouch() ) {
        videoContainer.addEventListener("mouseout", function() {
            clearTimeout(hoverTimeout);
            hoverTimeout = setTimeout( hideVideoControls, HOVER_TIMEOUT_TIME );
        });
    }
    setTimeout( function() {
        if( document.querySelector(".modal" ) ) {
            document.querySelector(".modal").addEventListener("click", hideVideoControls);
        }
    }, 1000 );

    var topLayer = document.createElement("div");
    var bottomLayer = document.createElement("div");

    // progress bar
    var progressBar = document.createElement("div");
    progressBar.classList.add("progress-bar");

    var progressBarTracks = document.createElement("div");
    progressBarTracks.classList.add("progress-bar-tracks");
    progressBar.appendChild(progressBarTracks);

    var progressBarLoadedTracks = document.createElement("div");
    progressBarLoadedTracks.classList.add("progress-bar-tracks-loaded");
    progressBar.appendChild(progressBarLoadedTracks);

    function setLoadedTracks() {
        if( !video.buffered.length ) return;
        var bufferIndex = 0;
        for( var i=0; i<video.buffered.length; i++ ) {
            if( video.buffered.start(i) <= video.currentTime && video.buffered.end(i) >= video.currentTime ) {
                bufferIndex = i;
            }
        }
        var loadedPercentage = video.buffered.end(bufferIndex)/video.duration * 100;
        var offsetStart = video.buffered.start(bufferIndex)/video.duration * 100;
        var osPixels = offsetStart/100 * (progressBarTracks.offsetWidth - 26);
        var oLeft = Math.floor(osPixels/14)*14;
        progressBarLoadedTracks.style.left = oLeft + "px";
        oLeft = -oLeft + 26;
        progressBarLoadedTracks.style.width = "calc("+(loadedPercentage)+"% + "+oLeft+"px)";
    }
    video.addEventListener("progress", setLoadedTracks);

    var train = document.createElement("div");
    train.classList.add("progress-train");
    train.innerText = "*";
    progressBar.appendChild(train);
    topLayer.appendChild(progressBar);

    // play element
    var playElement = document.createElement("i");
    playElement.classList.add("fas", "fa-play");
    function playPause(e) {
        e.stopPropagation();
        runLocalMediaAction(video, "playPause");
    }
    playElement.addEventListener("click", function(e) {
        if(noClick) return;
        playPause(e);
    });
    video.addEventListener("click", playPause);
    bottomLayer.appendChild(playElement);

    controls.classList.add("video-paused");
    titles.classList.add("video-paused");
    video.addEventListener("pause", function() {
        playElement.classList.remove("fa-pause");
        playElement.classList.add("fa-play");
        controls.classList.add("video-paused");
        titles.classList.add("video-paused");
    });
    video.addEventListener("play", function() {
        playElement.classList.remove("fa-play");
        playElement.classList.add("fa-pause");
        controls.classList.remove("video-paused");
        titles.classList.remove("video-paused");
    });

    // timer
    var timer = document.createElement("div");
    timer.classList.add("video-timer");
    bottomLayer.appendChild(timer);

    // volume
    var volumeDiv = document.createElement("div");
    volumeDiv.classList.add("video-volume-wrapper");

    var volumeElement = document.createElement("i");
    volumeElement.classList.add("fas", "fa-volume-high");

    var lastVolume;
    videoContainer.toggleVolume = function() {
        if( video.volume ) lastVolume = video.volume;
        video.volume = video.volume ? 0 : lastVolume || 1;
    };
    volumeElement.onclick = function() {
        if( !noClick ) videoContainer.toggleVolume();
    };

    volumeDiv.appendChild(volumeElement);
    var slider = document.createElement("input");
    slider.setAttribute("type", "range");
    slider.classList.add("video-slider");
    volumeDiv.appendChild(slider);
    function setSlider() {
        if( video.volume > 0 ) lastVolume = video.volume;
        slider.value = video.volume * 100;
        if( video.volume > 0.5 ) {
            volumeElement.classList.add("fa-volume-high");
            volumeElement.classList.remove("fa-volume-low");
            volumeElement.classList.remove("fa-volume-xmark");
        }
        else if( video.volume > 0 ) {
            volumeElement.classList.add("fa-volume-low");
            volumeElement.classList.remove("fa-volume-high");
            volumeElement.classList.remove("fa-volume-xmark");
        }
        else {
            volumeElement.classList.add("fa-volume-xmark");
            volumeElement.classList.remove("fa-volume-high");
            volumeElement.classList.remove("fa-volume-low");
        }
    }
    bottomLayer.appendChild(volumeDiv);
    
    video.addEventListener("volumechange", function(e) {
        setSlider();
    });
    slider.addEventListener("input", function() {
        video.volume = this.value/100;
    });
    setSlider();

    // gap
    var gap = document.createElement("div");
    gap.classList.add("video-gap");
    bottomLayer.appendChild(gap);

    // fullscreen
    var fullscreenElement = document.createElement("i");
    fullscreenElement.classList.add("fas", "fa-expand");
    fullscreenElement.addEventListener("click", function() {
        if(noClick) return;
        fullscreenRemoteMedia();
    });
    function fullscreenChange() {
        var form = videoContainer.closest("#remote-media-form");
        var full = form && mediaIsFullscreen(form);
        fullscreenElement.classList.toggle("fa-expand", !full);
        fullscreenElement.classList.toggle("fa-compress", !!full);
    }
    videoContainer.addEventListener("fullscreenchange", fullscreenChange);
    videoContainer.addEventListener("webkitfullscreenchange", fullscreenChange);
    video.addEventListener("webkitbeginfullscreen", fullscreenChange);
    video.addEventListener("webkitendfullscreen", fullscreenChange);
    videoContainer.setWindowFullscreen = function(enabled) {
        var modal = videoContainer.closest(".modal");
        if( modal ) modal.classList.toggle("media-expanded", enabled);
        fullscreenChange();
    };
    bottomLayer.appendChild(fullscreenElement);

    // menu
    var menuElement = document.createElement("i");
    menuElement.classList.add("fas", "fa-ellipses-vertical");
    var menu = document.createElement("div");
    menu.classList.add("video-menu");

    var download = document.createElement("div");
    download.innerHTML = "<i class='fas fa-download'></i> Download Video";
    download.addEventListener("click", function(e) {
        e.stopPropagation();
        var a = document.createElement('a');
        a.href = video.currentSrc;
        a.download = a.href.split('/').pop();
        document.body.appendChild(a);
        a.onclick = function(e) {
            e.stopPropagation();
        }
        a.click();
        document.body.removeChild(a);
    });
    menu.appendChild(download);

    var pip = document.createElement("div");
    var regularPip = "<i class='fas fa-clone'></i> Picture in Picture";
    var closePip = "<i class='fas fa-clone'></i> Exit Picture in Picture";
    pip.innerHTML = regularPip;
    pip.addEventListener("click", function(e) {
        e.stopPropagation();
        if( document.pictureInPictureElement ) document.exitPictureInPicture();
        else video.requestPictureInPicture();
        hideVideoMenu(e);
    });
    menu.appendChild(pip);

    video.addEventListener("enterpictureinpicture", function() {
        pip.innerHTML = closePip;
    });
    video.addEventListener("leavepictureinpicture", function() {
        pip.innerHTML = regularPip;
    });

    var playbackSpeed = document.createElement("div");
    playbackSpeed.classList.add("playback-speed");
    var playbackElement = document.createElement("i");
    playbackElement.classList.add("fas", "fa-person-running");
    playbackSpeed.appendChild(playbackElement);
    var playbackOptions = document.createElement("div");
    playbackOptions.classList.add("playback-options");
    var playbackSpan = document.createElement("span");
    playbackSpan.innerText = " Playback Speed";
    playbackOptions.appendChild(playbackSpan);

    var playbackSlider = document.createElement("input");
    playbackSlider.setAttribute("max", "2");
    playbackSlider.setAttribute("min", "0.25");
    playbackSlider.setAttribute("step", "0.25");
    playbackSlider.setAttribute("type", "range");
    playbackSlider.classList.add("playback-slider");
    playbackOptions.appendChild(playbackSlider);
    playbackSpeed.appendChild(playbackOptions);

    var playbackGap = document.createElement("div");
    playbackGap.classList.add("video-gap");
    playbackSpeed.appendChild(playbackGap);

    var playbackAfter = document.createElement("div");
    playbackAfter.classList.add("playback-after");
    playbackSpeed.appendChild(playbackAfter);

    function setPlaybackSlider() {
        playbackSlider.value = video.playbackRate;
        playbackAfter.innerText = video.playbackRate;
    }
    video.addEventListener("ratechange", function(e) {
        setPlaybackSlider();
    });
    playbackSlider.addEventListener("input", function() {
        video.playbackRate = this.value;
    });
    playbackSpeed.addEventListener("click", function(e) {
        e.stopPropagation();
    });
    setPlaybackSlider();

    menu.appendChild(playbackSpeed);

    // loop and lock
    var loopAndLock = document.createElement("div");
    loopAndLock.classList.add("loop-and-lock");
    var loop = document.createElement("div");
    loop.classList.add("loop");
    var regularLoop =  "<i class='fas fa-rotate'></i> Loop";
    loop.innerHTML = regularLoop;
    var unloop = "<i class='fas fa-rotate'></i> Unloop";
    if( video.loop ) loop.innerHTML = unloop;
    loop.onclick = function(e) {
        e.stopPropagation();
        if( video.loop ) {
            video.loop = false;
            loop.innerHTML = regularLoop;
        }
        else {
            video.loop = true;
            loop.innerHTML = unloop;
        }
    }
    loopAndLock.appendChild(loop);

    var lock = document.createElement("div");
    lock.classList.add("lock");
    lock.innerHTML = "<i class='fas fa-lock'></i> Lock";
    lock.onclick = function() {
        requestMediaFullscreen(videoContainer);
        var blocker = document.createElement("div");
        blocker.classList.add("video-blocker");
        blocker.addEventListener("click", tapHandler);
        var tapedTwice = false;

        function tapHandler(event) {
            event.stopPropagation();
            if(!tapedTwice) {
                tapedTwice = true;
                setTimeout( function() { tapedTwice = false; }, 300 );
                return false;
            }
            event.preventDefault();
            blocker.remove();
        }
        videoContainer.appendChild(blocker);
    }
    loopAndLock.appendChild(lock);
    menu.appendChild(loopAndLock);

    // TODO - keyboard jump, tap jump 
    // next and prvious
    // autopip
    // save settings for next video like loop

    // hide menu
    function hideVideoMenu(e) {
        if( !document.body.contains(videoContainer) ) {
            document.body.removeEventListener("click", hideVideoMenu);
        }
        if(e)e.stopPropagation();
        menu.classList.remove("show-menu");
    }
    menuElement.addEventListener("click", function(e) {
        if(noClick) return;
        if( menu.classList.contains("show-menu") ) {
            hideVideoMenu(e);
        }
        else {
            e.stopPropagation();
            menu.classList.add("show-menu");
        }
    });
    video.addEventListener("click", hideVideoMenu);
    videoContainer.addEventListener("click", hideVideoMenu);
    document.body.addEventListener("click", hideVideoMenu);
    setTimeout( function() {
        var queryModal = document.querySelector(".modal");
        if( queryModal ) {
            queryModal.addEventListener("click", hideVideoMenu);
        }
    }, 500 );
    bottomLayer.appendChild(menuElement);
    bottomLayer.appendChild(menu);

    // functions
    function setTimer() {
        timer.innerText = formatMediaTime(video.currentTime) + " / " + formatMediaTime(video.duration);
    }
    //setTimer();
    function setTrain() {
        train.style.left = (video.currentTime/video.duration)*100 + "%";
        setTimer(); // when we update the train, update the time.
    }
    var tracksTimeout = null;
    var TRACKS_TIMEOUT = 500;
    video.addEventListener("timeupdate", function(e) {
        setTrain();
        setLoadedTracks();
    });

    function setTime(e) {
        if( e.touches ) e = e.touches[0];
        var rect = progressBar.getBoundingClientRect();
        var pos = (e.pageX - rect.left) /
            progressBar.offsetWidth;
        video.currentTime = pos * video.duration;
        // smoother to do here than wait for timeupdate event
        setTrain();
        setLoadedTracks();
    };

    video.addEventListener("loadedmetadata", setTimer);

    var md = false;
    progressBar.addEventListener(eventsDown[0], function(e) {
        if( noClick ) return;
        md = true;
        setTime(e);
    });
    progressBar.addEventListener(eventsDown[1], function(e) {
        if( noClick ) return;
        if( md ) setTime(e);
    });
    progressBar.addEventListener(eventsDown[2], function(e) {
        if( noClick ) return;
        if( md ) setTime(e);
        md = false;
    });
    function mouseUpMd() {
        if( !document.body.contains(videoContainer) ) {
            document.body.removeEventListener("mouseup", mouseUpMd);
        }
        md = false;
    }
    document.body.addEventListener("mouseup", mouseUpMd);

    controls.appendChild(topLayer);
    controls.appendChild(bottomLayer);
    if( title ) {
        videoContainer.appendChild(titles);
    }
    videoContainer.appendChild(controls);

    return videoContainer;
}

function getMediaTracks(system, parents, playback) {
    var entries = playback ? playback.entries : getGamesInFolder(parents, system, true);
    return removeNotDownloaded(removePlaylists(filterGameTypes(entries, false)));
}

/**
 * Display remote media controls.
 * @param {string} [system] - The system to look at instead of the selected system.
 * @param {string} [game] - The game to look at instead of the selected game.
 * @param {Array<string>} [parents] - The parents to look at instead of the selected parents.
 * @param {boolean} [serverLaunched] - True if the modal was launched by the server (will call quitGame when modal closed).
 * @param {boolean} [fromRemoteMode] - Enable the Home shortcut for a primary local Remote Mode launch.
 * @param {object} [playback] - Tracks and player for a TV session launched by another device.
 */
function displayRemoteMedia(system, game, parents, serverLaunched, fromRemoteMode, playback) {
    if( makingRequest && !serverLaunched ) return;
    var selected = playback ? {} : getSelectedValues();
    if( system ) selected.system = system;
    if( game ) selected.game = game;
    if( parents ) selected.parents = parents;

    var entries = getMediaTracks(selected.system, selected.parents, playback);
    var openVideo = serverLaunched && document.querySelector(".modal #remote-media-form[data-is-server-launched] video");
    if( openVideo && openVideo.dataset.system === selected.system && openVideo.dataset.parents === parentsArrayToString(selected.parents) ) {
        openVideo.closest("#remote-media-form").playTrack(selected.game, entries, playback);
        return;
    }

    var tracks = Object.keys(entries);
    var isPlaylistMedia = playback ? playback.isPlaylist : !getGamesInFolder(selected.parents, selected.system, false);
    if( isPlaylistMedia && !isServer ) {
        var playlistParents = selected.parents.slice();
        var playlist = playlistParents.pop();
        var playlistEntry = getGamesInFolder(playlistParents, selected.system, false)[playlist];
        if( playlistEntry && tracks[playlistEntry.track] ) selected.game = tracks[playlistEntry.track];
    }
    if( !entries[selected.game] ) return;

    var form = document.createElement("div");
    form.id = "remote-media-form";
    var title = isPlaylistMedia ? selected.game.split(SERVER_PLAYLIST_SEPERATOR).pop() : selected.game;
    form.appendChild( createFormTitle(title) );
    var videoElement = document.createElement("video");
    videoElement.setAttribute("controls", "true");
    videoElement.setAttribute("autoplay", "true");
    videoElement.setAttribute("playsinline", "true");
    if( autoplayMedia || isPlaylistMedia ) { // the server can't launch folder media, so we don't need the autoplayMedia flag on the server, we can just autoplay or not based on whether it is a playlist
        videoElement.addEventListener( "ended", function() {
            playNextMedia(1);
        });
    }
    videoElement.setAttribute( "data-system", selected.system );
    videoElement.setAttribute( "data-parents", parentsArrayToString( selected.parents ) );

    var wrappedVideo = wrapVideoControls(videoElement, title, selected.parents ? selected.parents.join(" > ") : "", function() { playNextMedia(1); }, previousMedia );

    form.appendChild(wrappedVideo);

    var backButton = createButton( '<i class="fas fa-chevron-left"></i>', function() {
        previousMedia();
    } );
    backButton.setAttribute("id", "previous-media");
    var forwardButton = createButton( '<i class="fas fa-chevron-right"></i>', function() {
        playNextMedia(1);
    } );
    forwardButton.setAttribute("id", "next-media");
    form.appendChild( backButton );
    form.appendChild( forwardButton );

    if(serverLaunched) {
        form.setAttribute("data-is-server-launched", "true");
    }

    form.appendChild(createPositionIndicator(tracks.indexOf(selected.game) + 1, tracks.length));

    var localOwner = !serverLaunched && window.playerProfiles ? {playerId: window.playerProfiles.id()} : undefined;
    var watchTimer;
    var localPlayer = !serverLaunched && !isServer && window.deviceLaunch && window.deviceLaunch.setLocalGame;
    function reportMedia(newTrack) {
        if( !localPlayer || !form.closest(".modal") ) return;
        var track = videoElement.getAttribute("data-game");
        var parents = selected.parents.slice();
        var game = isPlaylistMedia ? parents.pop() : decodeURIComponent(track);
        localPlayer({system: selected.system, game, parents, paused: videoElement.paused},
            newTrack ? () => !!form.closest(".modal") && videoElement.getAttribute("data-game") === track : undefined);
    }
    if( localPlayer ) {
        videoElement.addEventListener("playing", () => reportMedia(false));
        videoElement.addEventListener("pause", () => reportMedia(false));
    }
    form.stopTracking = function() {
        clearInterval(watchTimer);
        videoElement.onloadeddata = null;
        videoElement.onplaying = null;
    };
    form.playTrack = function(track, entries, playback) {
        // Keep the video and its controls attached across tracks, including in fullscreen and PiP.
        entries = entries || getMediaTracks(selected.system, selected.parents, playback);
        var entry = entries[track];
        if( !entry ) return;
        form.stopTracking();
        // A TV player can be watching media on behalf of a different profile.
        // Keep its timestamps and track changes separate from the menu's catalog.
        form.playback = playback;
        var owner = playback ? {playerId: playback.playerId, tvPlayback: true} : localOwner;
        form.mediaOwner = owner;
        var name = isPlaylistMedia ? track.split(SERVER_PLAYLIST_SEPERATOR).pop() : track;
        form.querySelector("h2").innerText = name;
        wrappedVideo.querySelector(".video-title").innerText = name;
        var tracks = Object.keys(entries);
        form.querySelector(".current-position").innerText = tracks.indexOf(track) + 1;
        form.querySelector(".max-position").innerText = tracks.length;
        videoElement.setAttribute("data-game", encodeURIComponent(track));
        if( !serverLaunched ) {
            videoElement.onplaying = function() {
                videoElement.onplaying = null;
                recordSharedRecentItem(selected.system, track, selected.parents, owner);
            };
        }
        videoElement.onloadeddata = function() {
            if( entry.seconds && videoElement.duration - Number(entry.seconds) > SECONDS_ENDED ) videoElement.currentTime = Number(entry.seconds);
            if( videoElement.duration > MIN_VIDEO_DURATION_FOR_TIMESTAMP ) {
                clearInterval(watchTimer);
                watchTimer = setInterval(function() {
                    var seconds = videoElement.currentTime;
                    makeRequest("POST", "/media/timestamp", {system: selected.system, game: track, parents: JSON.stringify(selected.parents), seconds: seconds, ...owner}, function() {
                        entry.seconds = seconds;
                    });
                }, WATCH_TIME_INTERVAL);
            }
        };
        videoElement.src = ["systems", selected.system, "games"].concat(selected.parents, track, entry.rom).map(encodeURIComponent).join("/");
        reportMedia(true);
    };
    form.playTrack(selected.game, entries, playback);
 
    var stopHomeControls;
    launchModal( form, function() { 
        if( stopHomeControls ) stopHomeControls();
        form.stopTracking();
        if( localPlayer ) localPlayer(null);
        if(serverLaunched) { 
            quitGame(); 
        } 
    }, serverLaunched ? true : false );
    if( form.closest(".modal") ) {
        if( localPlayer && localBrowserPlayer ) {
            clearInterval(localBrowserPlayer.timer);
            localBrowserPlayer = null;
        }
        reportMedia(true);
        if( fromRemoteMode && !serverLaunched && !isServer ) stopHomeControls = enableRemoteMediaHome(form, videoElement);
        if( mediaStartsFullscreen() && !document.pictureInPictureElement ) {
            var menuFillsScreen = window.matchMedia("(display-mode: fullscreen)").matches ||
                (window.screen && window.innerWidth === window.screen.width && window.innerHeight === window.screen.height);
            // A kiosk already fills the screen. Nesting native fullscreen would swallow the first Escape.
            if( stopHomeControls && menuFillsScreen ) wrappedVideo.setWindowFullscreen(true);
            else requestMediaFullscreen(wrappedVideo);
        }
    }
}

function enableRemoteMediaHome(form, video) {
    var presses = new Map();
    var nativeExitTime = null;
    function fullscreenChanged() {
        nativeExitTime = document.fullscreenElement || document.webkitFullscreenElement ? null : performance.now();
    }
    function forget(source) {
        var press = presses.get(source);
        if( press ) clearTimeout(press.timer);
        presses.delete(source);
    }
    function reset() {
        nativeExitTime = null;
        presses.forEach(function(press, source) { forget(source); });
    }
    function disconnected(event) { forget(event.gamepad.index); }
    function closePlayer() {
        if( !document.hasFocus() || !form.closest(".modal") ) return false;
        video.pause();
        if( document.pictureInPictureElement === video ) document.exitPictureInPicture().catch(function() {});
        if( mediaIsFullscreen(form) ) fullscreenRemoteMedia();
        closeModal(true);
        return true;
    }
    form.remoteModeHome = function(source, down, repeat) {
        var press = presses.get(source);
        var now = performance.now();
        var started = now;
        if( source === "Escape" ) {
            if( repeat ) {
                // Chromium can consume the keydown that ended native fullscreen. A real repeat
                // confirms that Escape is still being held. An exit alone never counts as a tap.
                if( nativeExitTime === null || now - nativeExitTime >= QUIT_TIME ) return false;
                started = nativeExitTime;
            }
            nativeExitTime = null;
        }
        if( !down ) {
            if( press && press.down ) {
                clearTimeout(press.timer);
                press.down = false;
            }
            return false;
        }
        if( press && press.down ) return false;
        if( !repeat && press && press.tapTime !== null && now - press.tapTime <= DOUBLE_TAP_TIME ) return closePlayer();
        var timer = setTimeout(function() {
            if( source !== "Escape" ) {
                var pad = getClientGamepads()[source];
                if( !pad || pad.connected === false || pad.mapping !== "standard" || !buttonPressed(pad.buttons[16]) ) return;
            }
            closePlayer();
        }, QUIT_TIME - (now - started));
        presses.set(source, {tapTime: repeat ? null : now, down: true, timer: timer});
        return false;
    };
    window.addEventListener("blur", reset);
    window.addEventListener("gamepaddisconnected", disconnected);
    form.addEventListener("fullscreenchange", fullscreenChanged);
    form.addEventListener("webkitfullscreenchange", fullscreenChanged);
    return function() {
        reset();
        window.removeEventListener("blur", reset);
        window.removeEventListener("gamepaddisconnected", disconnected);
        form.removeEventListener("fullscreenchange", fullscreenChanged);
        form.removeEventListener("webkitfullscreenchange", fullscreenChanged);
        delete form.remoteModeHome;
    };
}

/**
 * Go to the previous media with the option to restart the current
 * media if time is past 5 seconds.
 */
function previousMedia() {
    var videoElement = document.querySelector(".modal #remote-media-form video");
    if( videoElement ) {
        if( videoElement.currentTime > 5 ) {
            videoElement.currentTime = 0;
        }
        else {
            playNextMedia(-1);
        }
    }
}

/**
 * Play the next piece of media in a folder.
 * @param {number} offset - The offset of media to play.
 * @param {HTMLVideoElement} [video] - The station remote can also target a minimized player.
 */
function playNextMedia(offset, video) {
    if( !offset ) offset = 1;
    video = video || document.querySelector(".modal #remote-media-form video");
    if( video ) {
        var system = video.getAttribute("data-system");
        var game = decodeURIComponent(video.getAttribute("data-game"));
        var parents = parentsStringToArray(video.getAttribute("data-parents"));
        var form = video.closest("#remote-media-form");
        var parentGameDictEntryGamesKeys = Object.keys(getMediaTracks(system, parents, form.playback));
        var elementIndex = parentGameDictEntryGamesKeys.indexOf( game );
        var newIndex = getIndex( elementIndex, parentGameDictEntryGamesKeys, offset );
        var newGame = parentGameDictEntryGamesKeys[newIndex];

        var isPlaylistMedia = form.playback ? form.playback.isPlaylist : !getGamesInFolder(parents, system, false);
        if( isPlaylistMedia ) {
            var playlistParents = JSON.parse(JSON.stringify(parents));
            var playlist = playlistParents.pop();
            var playlistEntry = !form.playback && getGamesInFolder(playlistParents, system, false)[playlist];
            if( playlistEntry || form.playback ) {
                if( playlistEntry ) playlistEntry.track = newIndex;
                makeRequest("POST", "/media/track", { system, game: playlist, parents: JSON.stringify(playlistParents), track: newIndex, ...form.mediaOwner });
            }
        }
        if( form.hasAttribute("data-is-server-launched") && newGame !== game ) {
            return launchGame( system, newGame, parents, null, false, game, undefined, form.mediaOwner );
        } else {
            form.playTrack(newGame, undefined, form.playback);
        }
    }
}

function mediaActionForKey(key) {
    return {ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
        Enter: "select", " ": "playPause", Space: "playPause", MediaPlayPause: "playPause", m: "mute",
        MediaTrackNext: "next", MediaTrackPrevious: "previous"}[key];
}

// Physical keys and remote key presses use the same player controls. Keep native
// keyboard operation for focused buttons and sliders inside the player.
function handleMediaKey(event) {
    if( event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ) return false;
    var action = mediaActionForKey(event.key);
    if( !action ) return false;
    var video = document.querySelector(".modal #remote-media-form video");
    if( !video ) return false;
    var target = event.target;
    if( target && target.closest && target.closest(".modal") && target.closest("input, button, select, textarea, a") ) return false;
    event.preventDefault();
    if( !event.repeat || event.key.startsWith("Arrow") ) runLocalMediaAction(video, action);
    return true;
}

function runLocalMediaAction(video, action) {
    runMediaAction(video, action).catch(function(error) {
        if( error.name === "AbortError" || !video.isConnected ) return;
        var message = error.name === "NotAllowedError" ? "Click or tap Play once on this screen to enable playback." : error.message;
        createToast(message, "failure", false, video.closest(".video-container"));
    });
}

async function runMediaAction(video, action) {
    switch( action ) {
        case "select":
        case "playPause":
            if( video.paused ) await video.play();
            else video.pause();
            break;
        case "left":
        case "right":
        case "rewind":
        case "forward":
            if( Number.isFinite(video.duration) ) {
                var seconds = {left: -5, right: 5, rewind: -10, forward: 10}[action];
                video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + seconds));
            }
            break;
        case "previous":
        case "next":
            if( await playNextMedia(action === "next" ? 1 : -1, video) === false ) throw new Error("Could not change tracks.");
            break;
        case "up":
        case "down":
        case "volumeDown":
        case "volumeUp":
            var louder = action === "up" || action === "volumeUp";
            video.volume = Math.max(0, Math.min(100, Math.round(video.volume * 100) + (louder ? 5 : -5))) / 100;
            break;
        case "mute":
            video.closest(".video-container").toggleVolume();
            break;
    }
}

// Shared by the built-in station remote and explicitly addressed GuyStation pages.
async function controlStationMedia(action, deviceRemote = false) {
    if( !isServer && !deviceRemote ) return {active: false};
    function player() {
        return document.querySelector('.modal #remote-media-form video[data-system="media"]') ||
            document.querySelector('#remote-media-placeholder #remote-media-form[data-is-server-launched] video');
    }
    var video = player();
    if( video && action !== "status" ) {
        try {
            await runMediaAction(video, action);
        } catch(error) {
            // A command from another device does not activate the receiving browser.
            if( error.name !== "NotAllowedError" ) throw error;
            throw new Error("Playback was blocked. Click or tap Play once on the receiving screen, then try the remote again.");
        }
        video = player();
    }
    // Never feed Enter or live keyboard input back into the remote itself.
    var menuTarget = document.querySelector(".modal #tv-remotes-form") ? null : "menu";
    if( !video ) return {active: false, target: menuTarget, title: menuTarget ? "GuyStation Menu" : "Remotes Open on GuyStation"};
    var form = video.closest("#remote-media-form");
    return {
        active: true, target: form.closest(".modal") ? "media" : menuTarget,
        title: form.querySelector(".video-title").textContent, paused: video.paused,
        volume: video.volume, currentTime: video.currentTime, duration: video.duration,
        canSkip: Number(form.querySelector(".max-position").textContent) > 1
    };
}

/**
 * Minimize the remote media (for server calls only).
 */
function minimizeRemoteMedia() {
    var remoteMedia = document.querySelector(".modal #remote-media-form");
    if( remoteMedia && !document.querySelector("#remote-media-placeholder") ) {
        remoteMedia.resumeFullscreen = mediaIsFullscreen(remoteMedia);
        var remoteMediaPlaceholder = document.createElement("div");
        remoteMediaPlaceholder.setAttribute("id", "remote-media-placeholder");
        remoteMediaPlaceholder.appendChild(remoteMedia);
        document.body.appendChild(remoteMediaPlaceholder);
        // we don't want to quit the game on minimize
        closeModalCallback = null;
        closeModal(true);
    }
}

/**
 * Maximize the remote media (for server calls only).
 * This is a no-op is there is no remote media already minimized.
 */
function maximizeRemoteMedia() {
    var remoteMediaPlaceholder = document.querySelector("#remote-media-placeholder");
    if( remoteMediaPlaceholder ) {
        var remoteMedia = remoteMediaPlaceholder.querySelector("#remote-media-form");
        launchModal( remoteMedia, function() { remoteMedia.stopTracking(); if( remoteMedia.hasAttribute("data-is-server-launched") ) quitGame(); }, true );
        remoteMediaPlaceholder.parentElement.removeChild(remoteMediaPlaceholder);
        if( remoteMedia.resumeFullscreen && !document.pictureInPictureElement ) requestMediaFullscreen(remoteMedia.querySelector(".video-container"));
    }
}

/**
 * Remove the remote media placeholder if it exists. (for server calls only).
 */
function removeRemoteMediaPlaceholder() {
    var remoteMediaPlaceholder = document.querySelectorAll("#remote-media-placeholder"); // just in case remove all
    if( remoteMediaPlaceholder.length ) {
        remoteMediaPlaceholder.forEach(function(placeholder) {
            var form = placeholder.querySelector("#remote-media-form");
            if( form ) form.stopTracking();
            placeholder.parentElement.removeChild(placeholder);
        } );
    }
}

/**
 * Determine if remote media is being played (for server calls only).
 * @param {string} system - The system to determine if being played.
 * @param {string} game - The game to determine if being played.
 * @param {Array<string>} parents - The parents of the game being determined if it is being played.
 * @returns {boolean} - True if remote media is being played.
 */
function isRemoteMediaPlaying( system, game, parents ) {
    return document.querySelector('#remote-media-form[data-is-server-launched] video[data-system="'+system+'"][data-game="'+encodeURIComponent(game)+'"][data-parents="'+parentsArrayToString(parents)+'"]') ? true : false;
}

/**
 * Determine if remote media is active (for server calls only).
 * @returns {boolean} - True if remote media is being played.
 */
function isRemoteMediaActive() {
    return document.querySelector(".modal #remote-media-form[data-is-server-launched]") ? true : false;
}

/**
 * Determine if interaction is happening (for server calls only).
 * @returns {boolean} - True if interaction is happening.
 */
function isInteractionHappening() {
    return document.querySelector(".modal, #functions.open") ? true : false;
}

/**
 * Display the browser control menu.
 * Note: The web requests here aren't handled synchnously necessarily (why we don't set making request).
 * We let node queue them and run them in order.
 */
function displayBrowserControls() {
    var form = document.createElement("div");
    form.setAttribute("id", "browser-controls-form");
    form.appendChild( createFormTitle("Browser Control") );

    // clear out the value in current address so it can be updated
    currentAddress = "";

    // Compose locally so mobile keyboards, paste and the controller's draft
    // reach the focused page field as one edit, without forwarding keystrokes.
    var textRow = document.createElement("div");
    textRow.className = "browser-entry";
    var textLabel = createInput("", "forward-input", "Text");
    var textInput = textLabel.querySelector("input");
    textInput.placeholder = "Click a field in the preview first";
    textInput.autocomplete = "off";
    textInput.enterKeyHint = "send";
    var textTimeout;
    var sendButton = createButton("Send Text", function() {
        var text = textInput.value;
        if( !text || sendButton.disabled ) return;
        if( !socket.connected ) return createToast("Wait for the Browser preview to connect.");
        sendButton.disabled = true;
        // Use the same ordered socket as preview clicks. Do not retry an
        // unacknowledged edit automatically, since it may have arrived.
        var timeout = textTimeout = setTimeout(function() {
            finish("Check the preview before trying again. The browser did not respond.");
        }, 8000);
        function finish(error) {
            if( timeout !== textTimeout || !form.closest(".modal") ) return;
            clearTimeout(textTimeout);
            textTimeout = null;
            sendButton.disabled = false;
            if( error ) {
                if( !form.closest(".pad-active") ) textInput.focus();
                return createToast(error);
            }
            if( textInput.value === text ) {
                textInput.value = "";
                textInput.dispatchEvent(new Event("input"));
            }
        }
        socket.emit("/browser/text", text, finish);
    }, [textInput]);
    sendButton.id = "send-browser-text";
    textRow.append(textLabel, sendButton);
    form.appendChild(textRow);

    var addressRow = document.createElement("div");
    addressRow.className = "browser-entry";
    addressRow.appendChild( createInput( "", "address-bar", "Address" ) );
    var endNavigation = function() { navigating = false; };
    var goButton = createButton( "Go", function() {
        navigating = true;
        currentAddress = ""; // Clear out the current address so a new one can show up
        makeRequest("POST", "/browser/navigate", {url: document.querySelector("#address-bar").value}, endNavigation, endNavigation);
    } );
    goButton.setAttribute("id", "go-button");
    addressRow.appendChild( goButton );
    addressRow.appendChild( createButton( "Refresh", function() {
        navigating = true;
        currentAddress = ""; // Clear out the current address so a new one can show up
        makeRequest("GET", "/browser/refresh", {}, endNavigation, endNavigation);
    } ) );
    form.appendChild(addressRow);

    var tabsDiv = document.createElement("div");
    tabsDiv.setAttribute("id", "browser-tabs");
    form.appendChild( tabsDiv );

    var upButton = createButton( '<i class="fas fa-chevron-up"></i>', function() {
        makeRequest("POST", "/browser/scroll", { direction: "up"} );
    } );
    upButton.setAttribute("id", "scroll-up");
    var downButton = createButton( '<i class="fas fa-chevron-down"></i>', function() {
        makeRequest("POST", "/browser/scroll", { direction: "down"} );
    } );
    downButton.setAttribute("id", "scroll-down");
    form.appendChild( upButton );
    form.appendChild( downButton );

    var backButton = createButton( '<i class="fas fa-chevron-left"></i>', function() {
        navigating = true;
        currentAddress = ""; // Clear out the current address so a new one can show up
        makeRequest("GET", "/browser/back", {}, endNavigation, endNavigation );
    } );
    backButton.setAttribute("id", "go-back");
    var forwardButton = createButton( '<i class="fas fa-chevron-right"></i>', function() {
        navigating = true;
        currentAddress = ""; // Clear out the current address so a new one can show up
        makeRequest("GET", "/browser/forward", {}, endNavigation, endNavigation );
    } );
    forwardButton.setAttribute("id", "go-forward");
    form.appendChild( backButton );
    form.appendChild( forwardButton );

    // The preview and its local controls share one dialog. Only release keys
    // actually sent to the host, including when focus moves into a draft.
    var forwarded = new Set(), waitingForClick, focusGeneration = 0;
    // Pointer events travel on Socket.IO while physical keys use WebRTC.
    // Hold keys typed immediately after a tap until the host has clicked.
    form.forwardClick = function(message) {
        var batch = waitingForClick = [];
        var generation = focusGeneration;
        socket.emit("/screencast/pointer", message, function() {
            if( waitingForClick === batch ) waitingForClick = null;
            if( generation !== focusGeneration ) return;
            for( var args of batch ) sendKey.apply(null, args);
        });
    };
    function sendKey(key, down, timestamp) {
        if( forwarded.has(key) === down ) return;
        if( down ) forwarded.add(key);
        else forwarded.delete(key);
        sendRTCMessage({path: "/screencast/buttons", body: {
            down: down, buttons: [key], counter: screencastCounter++, timestamp: timestamp
        }});
    }
    function releaseKeys() {
        focusGeneration++;
        waitingForClick = null;
        forwarded.forEach(function(key) { sendKey(key, false, Date.now()); });
    }
    form.forwardKey = function(event, down) {
        var local = event.target.closest && event.target.closest("input, button, select, textarea");
        if( local ) {
            if( down && !event.repeat && !event.isComposing && event.key === "Enter" && local.tagName === "INPUT" ) {
                event.preventDefault();
                if( local === textInput ) sendButton.click();
                else if( local.id === "address-bar" && !navigating ) goButton.click();
            }
            return;
        }
        event.preventDefault();
        var key = screencastKeyCode(event);
        if( down && event.repeat ) return;
        var time = Date.now();
        if( !down && key === 44 && !forwarded.has(key) ) sendKey(key, true, time);
        if( waitingForClick ) waitingForClick.push([key, down, time]);
        else sendKey(key, down, time);
    };
    launchModal(form, function() {
        window.removeEventListener("blur", releaseKeys);
        document.removeEventListener("focusin", releaseKeys);
        releaseKeys();
        clearTimeout(textTimeout);
        stopConnectionToPeer(false, "server");
        clearInterval(browserAddressHeartbeat);
        clearInterval(tabsHeartbeat);
    });
    window.addEventListener("blur", releaseKeys);
    document.addEventListener("focusin", releaseKeys);
    
    //video
    var video = createInteractiveScreencast();
    
    makeRequest( "GET", "/screencast/connect", { id: socket.id, numControllers: 0 }, function() {
        if( !form.closest(".modal") ) return;
        // start letting the server know we exist after it is now looking for us i.e. won't accept another connection
        // (serverSocketId is set)
        resetCancelStreamingInterval = setInterval( function() {
            makeRequest( "GET", "/screencast/reset-cancel", { id: screencastViewerId, omitSystems: true } );
        }, RESET_CANCEL_STREAMING_INTERVAL );
        connectToSignalServer(false, video.querySelector("video"));
    }, function(responseText) { standardFailure(responseText, true) } );
    form.appendChild(video);

    if( browserAddressHeartbeat ) {
        clearInterval(browserAddressHeartbeat);
    }
    browserAddressHeartbeat = setInterval( function() {
        var addressInput = document.querySelector("#address-bar");
        if( addressInput ) {
            makeRequest( "GET", "/browser/url", { omitSystems: true }, function(data) {
                try {
                    if( addressInput ) {

                        var address = JSON.parse(data).url;
                        if( !address ) {
                            address = "";
                        }
                        if( address != currentAddress && !navigating ) {

                            currentAddress = address;
                            if( document.activeElement !== addressInput ) {
                                addressInput.value = currentAddress;
                            }
                        }
                    }
                }
                catch(err) {};
            } );
        }
    }, BROWSER_ADDRESS_HEARTBEAT_TIME );
    if( tabsHeartbeat ) {
        clearInterval( tabsHeartbeat );
    }
    tabsHeartbeat = setInterval( function() {
        if( tabsDiv ) {
            makeRequest( "GET", "/browser/tabs", { omitSystems: true }, function(data) {
                try {
                    if( tabsDiv ) {
                        var newTabsDiv = document.createElement("div");
                        newTabsDiv.setAttribute("id", "browser-tabs");
                        var tabs = JSON.parse(data).tabs;
                        var newActivePageId;
                        for( var i=0; i<tabs.length; i++ ) {
                            var tabDiv = document.createElement("div");
                            tabDiv.classList.add("browser-tab");
                            tabDiv.innerText = tabs[i].title;

                            // Add the X out
                            var tabQuit = document.createElement("div");
                            tabQuit.classList.add("browser-tab-quit");
                            tabQuit.innerText = "X";
                            tabQuit.onclick = function(e) {
                                makeRequest( "DELETE", "/browser/tab", {"id": this.parentElement.getAttribute("data-id")});
                                // No tabs left, the browser is "quit"
                                // The backend will recongnize this and update, but we can do it manually here
                                // and then close the modal
                                // the tabs/active tab will update in the heartbeat
                                if( document.querySelectorAll( ".browser-tab").length <= 1 ) {
                                    quitGame(true);
                                    activePageId = null;
                                }
                                e.stopPropagation();
                            }
                            tabDiv.appendChild(tabQuit);

                            tabDiv.setAttribute("data-id", tabs[i].id);
                            tabDiv.onclick = function() {
                                makeRequest( "PUT", "/browser/tab", {"id": this.getAttribute("data-id")});
                            };
                            if( tabs[i].active ) {
                                tabDiv.classList.add("active");
                                newActivePageId = tabs[i].id;
                            }
                            newTabsDiv.appendChild(tabDiv);
                        }

                        var addDiv = document.createElement("div");
                        addDiv.setAttribute("id", "add-tab");
                        addDiv.innerText = "+";
                        addDiv.onclick = function() {
                            makeRequest( "POST", "/browser/tab", {} );
                        }
                        newTabsDiv.appendChild(addDiv);

                        var curTabsDiv = document.querySelector("#browser-tabs");
                        if( newTabsDiv.innerHTML != curTabsDiv.innerHTML ) {
                            curTabsDiv.replaceWith(newTabsDiv);
                            // Make sure the right tab is active if there is an update
                            if( activePageId != newActivePageId ) {
                                makeRequest( "PUT", "/browser/tab", {"id": newActivePageId});
                                activePageId = newActivePageId;
                            }
                        }
                    }
                }
                catch(err) {}
            });
        }
    }, TABS_HEARTBEAT_TIME);
    // Start streaming now for memory conservation
    //makeRequest( "GET", "/browser/start-streaming", {} );
}

// Autoload must skip systems hidden by the active player's restrictions.
function ezSystemAvailable(system) {
    return system === "menu" || system === MENU_LOCAL || !systemsDict || !!systemsDict[system];
}

// Remember the choice, not a copy of the mapping. The same title can appear
// in several folders or on Recent, and each local player has a separate setup.
function gameEzKey(target) {
    var player = window.playerProfiles ? window.playerProfiles.id() : "default";
    return "guystationGameEz:" + JSON.stringify([player, target.system, target.parents || [], target.game]);
}

function gameEzAssignments(target) {
    if( !target.game || !EZ_SYSTEMS.includes(target.system) || target.system === "browser" ) return [];
    try {
        var saved = JSON.parse(window.localStorage[gameEzKey(target)] || "[]");
        if( Array.isArray(saved) ) return saved.slice(0, 4).map(function(pad) {
            if( !pad ) return null;
            var name = typeof pad.name === "string" ? pad.name : "";
            var extension = target.system === "wii" && ["Classic", "Nunchuk", "None"].includes(pad.extension) ? pad.extension : "";
            return name || extension ? {name: name, extension: extension} : null;
        });
    } catch(err) { /* Launch normally when storage is unavailable. */ }
    return [];
}

// Normal EZ Config uses browser-specific device translation. Use the same
// parser, and send only overrides for this emulator after refreshing autoload.
function gameEzControls(target) {
    var assignments = gameEzAssignments(target);
    if( !assignments.some(Boolean) ) return;
    var defaults = getCurrentAutoloadProfiles() || {};
    var controls = assignments.map(function(pad, i) {
        if( !pad ) return null;
        var profile = profilesDict && Object.prototype.hasOwnProperty.call(profilesDict, pad.name) && profilesDict[pad.name];
        if( !profile && !pad.extension ) return null;
        if( !profile && defaults[i] ) profile = defaults[i].profile;
        var slot = {};
        if( profile ) {
            slot.values = {};
            for( var key of EZ_EMULATOR_CONFIG_BUTTONS ) {
                var value = profile[key];
                if( typeof value === "string" ) slot.values[key] = parseEzButtonString(value);
                else if( Array.isArray(value) ) slot.values[key] = value;
            }
        }
        if( target.system === "wii" ) {
            slot.extension = pad.extension || (profile.noExtension ? "None" : profile.nunchuk ? "Nunchuk" : "Classic");
        }
        return slot;
    });
    if( controls.some(Boolean) ) return controls;
}

function addGameEzControls(after) {
    var row = document.querySelector(".system.selected .game.selected:not([data-status])");
    if( !row || row.hasAttribute("data-is-folder") ) return;
    var system = gameSourceSystem(row);
    var config = systemsDict[system] && systemsDict[system].config;
    if( !config || !EZ_SYSTEMS.includes(system) || system === "browser" ) return;
    var target = {system: system, game: decodeURIComponent(row.getAttribute("data-game")),
        parents: parentsStringToArray(row.getAttribute("data-parents") || "")};
    var heading = createWarning("Game Settings · " + target.parents.concat(target.game).join(" › "));
    heading.classList.add("break");
    after.after(heading);
    var ports = (config.controllers || [0]).slice(0, system === "ps2" ? 2 : 4).map((_, i) => i + 1);
    var playerLabel = createMenu(1, ports, "game-ez-player", "Game Player:", refresh);
    var player = playerLabel.querySelector("select");
    if( ports.length > 1 ) heading.after(playerLabel);
    var profileLabel = createMenu("", [""], "game-ez-profile", "Game Profile:");
    var profile = profileLabel.querySelector("select");
    profile.options[0].text = "Default";
    (ports.length > 1 ? playerLabel : heading).after(profileLabel);
    var extension;
    if( system === "wii" ) {
        var label = createMenu("", ["", "Classic", "Nunchuk", "None"], "game-ez-extension", "Wii Extension:");
        extension = label.querySelector("select");
        extension.options[0].text = "Default";
        extension.options[1].text = "Classic Controller";
        profileLabel.after(label);
    }
    function refresh() {
        var slot = gameEzAssignments(target)[player.selectedIndex] || {};
        profile.options.length = 1;
        for( var name of Object.keys(profilesDict) ) profile.add(new Option(name, name));
        profile.value = slot.name && Object.prototype.hasOwnProperty.call(profilesDict, slot.name) ? slot.name : "";
        if( extension ) extension.value = slot.extension || "";
    }
    profile.refresh = refresh;
    refresh();
    var save = createButton("Save for Game", function() {
        var slots = gameEzAssignments(target);
        var slot = {name: profile.value, extension: extension ? extension.value : ""};
        slots[player.selectedIndex] = slot.name || slot.extension ? slot : null;
        try {
            if( slots.some(Boolean) ) window.localStorage[gameEzKey(target)] = JSON.stringify(slots);
            else window.localStorage.removeItem(gameEzKey(target));
            createToast((slots[player.selectedIndex] ? "Saved game controls" : "Restored default controls") +
                " for player " + player.value);
        } catch(err) { createToast("Could not save game controls"); }
    });
    save.id = "game-ez-save";
    (extension ? extension.parentNode : profileLabel).after(save);
}

// Keep bindings mounted so a collapsed profile can still be loaded, applied or saved.
function addControllerInputs(form, id, title) {
    var fields = document.createElement("div");
    fields.id = id;
    fields.hidden = true;
    fields.className = "controller-inputs";
    var toggle = createButton(title, function() {
        fields.hidden = !fields.hidden;
        toggle.setAttribute("aria-expanded", String(!fields.hidden));
    });
    toggle.id = id + "-toggle";
    toggle.className = "controller-inputs-toggle";
    toggle.setAttribute("aria-controls", id);
    toggle.setAttribute("aria-expanded", "false");
    fields.appendChild(createWarning("Select a field, then press a button on the controller."));
    form.append(toggle, fields);
    return fields;
}

/**
 * Display the menu to configure joypad controls.
 */
function displayJoypadConfig() {
    var form = document.createElement("div");
    form.setAttribute("id", "joypad-config-form");
    form.addEventListener("focusout", function() { pendingDpadAxis = null; });
    form.appendChild( createFormTitle("Joypad Configuration") );

    // EZ config section
    var warning = createWarning("EZ Config");
    warning.setAttribute("title", "This section can be used to set controls for multiple emulators at once. For example, you might map \"A\" to button 1 on your controller. GuyStation would then map button 1 to A for GBA, A for N64, Circle for PSP, etc. if those emulators are selected.");
    form.appendChild(warning);
    var profilesMenu = createMenu("", [""], "ez-profile-select", "Profile:", null, true);
    var profileSelect = profilesMenu.querySelector("select");
    profileSelect.options[0].text = "New Profile";
    var controllerSelect = createMenu(null, [1,2,3,4],"controller-select-menu","Player: ");
    var setAutoloadButton = createButton("Autoload Profile", function() {
        saveAutoloadEzProfile();
        updateAutoloadAction();
    });
    var playerRow = document.createElement("div");
    playerRow.className = "ez-player";
    playerRow.append(controllerSelect, setAutoloadButton);
    var nunchukSelect = createMenu(null, ["Classic Controller", "Nunchuk", "None"],"nunchuk-select-menu","Wii Extension: ");
    form.append(profilesMenu, playerRow, nunchukSelect);

    var ezInputs = addControllerInputs(form, "ez-inputs", "Controller Inputs");
    var keyInputType = isKaiOs() ? "tel" : "search";
    for( var i=0; i<EZ_EMULATOR_CONFIG_BUTTONS.length; i++ ) {
        var label = createInput( "", "ez-input-" + i, EZ_EMULATOR_CONFIG_BUTTONS[i] + ":", keyInputType, false );
        label.setAttribute("data-ez-button", i);
        var input = label.querySelector("input");

        input.onkeydown = input.onkeyup = (function(index) {
            return function(e) {
                var key = controllerKeyCode(e);
                // Some browsers only deliver Print Screen on release.
                var captureEvent = key === 44 ? "keyup" : "keydown";
                if( e.type !== captureEvent ) return;
                appendEzBinding(this, "key(" + key + ")");
                e.preventDefault();
                e.stopPropagation();
                focusNextInput( document.querySelector("#ez-input-" + (index+1)) );
            } 
        })(i);

        input.onchange = function() {
            updateEzControlSimpleView( this );
        }

        // Include a title to try to interpret what each button maps to
        var buttonTitle = [];
        var systemsKeys = Object.keys(systemsDict);
        for( var j=0; j<systemsKeys.length; j++ ) {
            var curSystem = systemsKeys[j];
            var curSystemInfo = systemsDict[curSystem];
            if( curSystemInfo.config && curSystemInfo.config.controls[ EZ_EMULATOR_CONFIG_BUTTONS[i] ] ) {
                var buttonInfo = curSystemInfo.config.controls[ EZ_EMULATOR_CONFIG_BUTTONS[i] ];
                if( buttonInfo.keys ) {
                    var buttonValue = buttonInfo.keys[ buttonInfo.keys.length - 1 ];
                    buttonTitle.push( curSystem + ": " + buttonValue );
                }
            }
        }
        label.setAttribute("title", buttonTitle.join("\n"));

        ezInputs.appendChild(label);
    }

    // Create the systems section
    var systemsSection = document.createElement("div");
    systemsSection.classList.add("systems-checkboxes");
    systemsSection.setAttribute("role", "group");
    systemsSection.setAttribute("aria-label", "Systems for Apply EZ Config");
    var ezSystems = (isServer ? EZ_SYSTEMS_NO_LOCAL_MENU : EZ_SYSTEMS).filter(ezSystemAvailable);
    for( var i=0; i<ezSystems.length; i++ ) {
        var checkbox = createInput("", "ez-checkbox-" + i, ezSystems[i], "checkbox", false );
        checkbox.classList.add("inline");
        systemsSection.appendChild(checkbox);
    }
    form.appendChild(systemsSection);

    var applyButton = createButton( "Apply EZ Config", function() {
        var inputs = document.querySelectorAll("#joypad-config-form label[data-ez-button] input");

        var values = {};
        // comma separated list in the form of key/axis/button(control)
        for( var i=0; i<inputs.length; i++ ) {
            var guystationButton = EZ_EMULATOR_CONFIG_BUTTONS[inputs[i].parentNode.getAttribute("data-ez-button")];

            var buttonsToSet = parseEzButtonString( inputs[i].value );

            //if( buttonsToSet.length ) {
                values[guystationButton] = buttonsToSet;
            //}
        }
    
        // figure out for which systems we need to send values
        var systems = [];
        var checkboxes = systemsSection.querySelectorAll("input[type='checkbox']");
        for( var i=0; i<checkboxes.length; i++) {
            if( checkboxes[i].checked ) {
                var systemName = checkboxes[i].parentNode.querySelector("span").innerText;
                if( systemName != MENU_LOCAL ) {
                    systems.push( systemName );
                }
                else {
                    var controlsObj = {};
                    for( var key of Object.keys(values) ) {
                        for( var j=0; j<values[key].length; j++ ) {
                            var value = values[key][j];
                            if( value && (value.type === "axis" || value.type === "button") ) {
                                if( !controlsObj[key] ) controlsObj[key] = [];
                                var newVal = (value.chrome || value.chrome === 0) ? value.chrome : value.button;
                                if( typeof newVal === "object" ) newVal = newVal[0];
                                controlsObj[key].push( newVal );
                            }
                        }
                    }
                    window.localStorage.guystationJoyMapping = JSON.stringify(controlsObj);
                    joyMapping = controlsObj;
                }
            }
        }

        // figure out the controller
        var controllerSelectMenu = controllerSelect.querySelector("select");
        var controller = parseInt(controllerSelectMenu.options[controllerSelectMenu.selectedIndex].value) - 1;
        
        // figure out if we are using the nunchuk
        var nunchukSelectMenu = nunchukSelect.querySelector("select");
        var nunchuk = nunchukSelectMenu.selectedIndex > 0 ? true : false;
        var noExtension = nunchukSelectMenu.selectedIndex > 1;

        var sendObject = { "systems": systems, "values": values, "controller": controller, "nunchuk": nunchuk, "noExtension": noExtension };
        makeRequest("POST", "/controls", sendObject, function() {
            createToast(CONTROLS_SET_MESSAGE + " " + (controller+1));
        }, function(data) {
            try {
                var message = JSON.parse(data).message;
                createToast(message);
            }
            catch(err) {
                createToast(COULD_NOT_SET_CONTROLS_MESSAGE);
            }
        });

    });

    applyButton.id = "apply-ez-config";
    applyButton.disabled = true;
    systemsSection.addEventListener("change", function() {
        applyButton.disabled = !systemsSection.querySelector("input:checked");
    });
    var profileInput = createInput( "", "ez-profile-input", "Profile Name:", "text", true );
    var saveProfileButton = createButton( "Save Profile", saveEzProfile, [profileInput.querySelector("input")] );
    var deleteProfileButton = createButton("Delete Profile", deleteEzProfile);
    deleteProfileButton.id = "delete-profile";
    deleteProfileButton.disabled = true;
    var profileActions = document.createElement("div");
    profileActions.className = "ez-actions";
    profileActions.append(deleteProfileButton, saveProfileButton);
    form.append(applyButton, profileInput, profileActions);
    function updateAutoloadAction() {
        var port = controllerSelect.querySelector("select").selectedIndex;
        var current = getCurrentAutoloadProfiles() || {};
        var clear = !profileSelect.value && !!current[port];
        setAutoloadButton.textContent = clear ? "Clear Autoload" : "Autoload Profile";
        setAutoloadButton.disabled = !profileSelect.value && !clear;
        setAutoloadButton.title = ["Autoload applies to all supported systems for this player.",
            ...Object.keys(current).map(key => (Number(key) + 1) + ": " + current[key].name)].join("\n");
    }
    profileSelect.oninput = function() {
        deleteProfileButton.disabled = !profileSelect.value;
        updateAutoloadAction();
    };
    profileSelect.onchange = loadEzProfile;

    setAutoloadButton.disabled = saveProfileButton.disabled = true;
    loadEzProfiles( function() {
        saveProfileButton.disabled = false;
        getAndUpdateCurrentAutoloadProfiles();
        controllerSelect.querySelector("select").onchange = updateAutoloadAction;
        populateEzProfiles(profileSelect, "");
        addGameEzControls(profileActions);
    }, function() { createToast("Could not load controller profiles"); });

    // Virtual controller section
    var warningSecond = createWarning("Virtual Controller Configuration");
    warningSecond.setAttribute("title", "Virtual Controllers sets how many gamepads this device uses for Screencast and Shadow Launch. Auto detects connected gamepads. In Shadow Launch, other devices can join using the remaining player slots. For regular Screencast, autoload the GuyStation Virtual Controller EZ Config profile to match the virtual button numbers below.");
    warningSecond.classList.add("break", "clear");
    form.appendChild(warningSecond);

    var connectController = virtualControllerSetting();

    var connectMenu = createMenu( connectController.toString(), CONTROLLER_CONNECT_OPTIONS, "connect-controller-select", "Virtual Controllers", function() {
        connectController = this.options[this.selectedIndex].value;
    } );
    form.appendChild(connectMenu);

    var virtualInputs = addControllerInputs(form, "virtual-inputs", "Virtual Controller Inputs");
    var padcodeKeys = Object.keys(PADCODES);
    // allow padcode mapping for the padcodes that we use
    for( var i=0; i<padcodeKeys.length-2; i++ ) {
        var label = createInput( screencastControllerMaps[0] && screencastControllerMaps[0][i] ? screencastControllerMaps[0][i].toString() : i.toString(), "virtual-input-" + i, padcodeKeys[i] + " (button " + i + "): ", keyInputType, true );
        label.setAttribute("data-virtual-button", i);
        virtualInputs.appendChild(label);
    }
    // allow axis mapping
    var axiscodeKeys = Object.keys(AXISCODES);
    for( var i=0; i<axiscodeKeys.length; i++ ) {
        var index = "a"+i;
        var label = createInput( screencastControllerMaps[0] && screencastControllerMaps[0][index] ? screencastControllerMaps[0][index].toString() : (index), "virtual-input-" + index, axiscodeKeys[i] + " (axis " + i + "): ", keyInputType, true );
        label.setAttribute("data-virtual-button", index);
        virtualInputs.appendChild(label);
    }
    var virtualControllerSelect = createMenu(null, [1,2,3,4],"virtual-controller-select-menu","Controller: ", function() {
        var virtualControllerSelectMenu = virtualControllerSelect.querySelector("select");
        var controller = parseInt(virtualControllerSelectMenu.options[virtualControllerSelectMenu.selectedIndex].value) - 1;
        for( var i=0; i<padcodeKeys.length-2; i++ ) {
            var newValue = screencastControllerMaps[controller] && screencastControllerMaps[controller][i] ? screencastControllerMaps[controller][i].toString() : i.toString();
            form.querySelector("#virtual-input-" + i).value = newValue;
        }
        for( var i=0; i<axiscodeKeys.length; i++ ) {
            var index = "a"+i;
            var newValue = screencastControllerMaps[controller] && screencastControllerMaps[controller][index] ? screencastControllerMaps[controller][index].toString() : (index);
            form.querySelector("#virtual-input-" + index).value = newValue;
        }
    });
    connectMenu.after(virtualControllerSelect);
    form.appendChild( createButton( "Save Virtual", function() {
        localStorage.guystationConnectController = connectController;

        var inputs = document.querySelectorAll("#joypad-config-form label[data-virtual-button] input");
        var newScreencastControllerMap = {};
        for(var i=0; i<inputs.length; i++) {
            var usedPadcodesLength = (Object.keys(PADCODES).length-2);
            var index = i < usedPadcodesLength ? i : ("a"+(i-usedPadcodesLength));
            // if say button 0 != button 0
            if( inputs[i].value != index ) {
                // the mapping is server to client
                newScreencastControllerMap[ index ] = inputs[i].value;
            }
        }
        var virtualControllerSelectMenu = virtualControllerSelect.querySelector("select");
        var controller = parseInt(virtualControllerSelectMenu.options[virtualControllerSelectMenu.selectedIndex].value) - 1;
        screencastControllerMaps[controller] = newScreencastControllerMap;
        window.localStorage.guystationScreencastControllerMaps = JSON.stringify(screencastControllerMaps);
        //closeModal();
        createToast("Virtual settings saved for controller " + (parseInt(controller)+1));
    } ) );
    
    launchModal( form );
}

/**
 * Parse an EZ button string into a value readable by the server.
 * @param {string} buttonString - The button string.
 * @returns {Array<Object>} The expeceted server object.
 */
function parseEzButtonString( buttonString ) {
    // Get the list of buttons that have been set for each input
    var buttons = buttonString.split(","); // we have to split by pipe here
    var buttonsToSet = [];
    // For each of the buttons
    for( var j=0; j<buttons.length; j++ ) {
        // Get the type and the control (e.g. keycode, axis+, etc) - we don't ever expect and array
        var match = buttons[j].match(EZ_REGEX);
        if( match ) {
            var obj = {
                type: match[1],
                button: match[2]
            }
            if( match[3] ) {
                obj.vendor = match[4];
                obj.product = match[5];
                if( !match[6] ) obj.chrome = remapController( obj.type+"("+obj.button+")", obj.vendor, obj.product ); // try to use the map
                else obj.chrome = match[8] // use what it tells us is for chrome
            }
            buttonsToSet.push( obj );
        }
    }
    return buttonsToSet;
}

/**
 * Autoload EZ profiles.
 * @param {Function} [callback] - The callback to run after load.
 */
function autoloadEzProfiles( callback ) {
    loadEzProfiles( function() { // load profiles again in case the current profile has been updated on a different computer
        // we do this when the joypad display dialog is shown, but we don't do that when we autload.
        var profiles = getAndUpdateCurrentAutoloadProfiles();
        if( profiles && Object.keys(profiles).length ) {
            var controllers = Object.keys(profiles);
            var niceControllers = [];
            var sendObjects = [];
            for( var i=0; i<controllers.length; i++ ) {
                niceControllers.push(parseInt(controllers[i]) + 1);
                var profile = profiles[controllers[i]];
                var values = JSON.parse(JSON.stringify(profile.profile));
                var nunchuk = values.nunchuk;
                delete values.nunchuk;
                var noExtension = values.noExtension;
                delete values.noExtension;
                var sendObject = { "systems": EZ_SYSTEMS_NO_LOCAL_MENU.filter(ezSystemAvailable), "values": values, "controller": parseInt(controllers[i]), "nunchuk": nunchuk, "noExtension": noExtension };
                sendObjects.push(sendObject);
            }
            makeRequest("POST", "/controls-multiple", { controllers: sendObjects }, function() {
                createToast(CONTROLS_SET_MESSAGE + (controllers.length > 1 ? "s" : "") + " " + niceControllers.join(", "));
                if( callback ) callback();
            }, function(data) {
                try {
                    var message = JSON.parse(data).message;
                    createToast(message);
                }
                catch(err) {
                    createToast(COULD_NOT_SET_CONTROLS_MESSAGE);
                }
                if( callback ) callback();
            });
        }
        else if( callback ) callback();
    }, callback);
}

/**
 * Make a profile the autoload profile from the menu.
 */
function saveAutoloadEzProfile() {
    var selectElement = document.querySelector("#joypad-config-form #ez-profile-select");
    var name = selectElement.options[selectElement.selectedIndex].value;
    var controllerSelectMenu = document.querySelector("#joypad-config-form #controller-select-menu");
    var controller = parseInt(controllerSelectMenu.options[controllerSelectMenu.selectedIndex].value) - 1;

    var currentProfiles = getCurrentAutoloadProfiles();
    if( !currentProfiles ) currentProfiles = {};
    if( profilesDict[name] ) {
        currentProfiles[controller] = { name: name, profile: profilesDict[name] };
        createToast( "Profile set to autoload for player " + (controller+1) );
    }
    else {
        delete currentProfiles[controller];
        createToast( "Removed profile autoload for player " + (controller+1) );
    }
    setCurrentAutoloadProfiles( currentProfiles );
}

/**
 * Set the current autoload profiles.
 * @param {Array} profiles - The profiles to load keyed by controller number. It should have keys for profile (the profile as given to us by the server [note, this is different to what the server expects - values are strings not objects]), and name.
 */
function setCurrentAutoloadProfiles(profiles) {
    if( profiles ) {
        var curProfiles = JSON.parse(JSON.stringify(profiles));
        var controllers = Object.keys(curProfiles);
        for( var i=0; i<controllers.length; i++ ) {
            var keys = Object.keys(curProfiles[controllers[i]].profile);
            for( var j=0; j<keys.length; j++ ) {
                if(keys[j] === "nunchuk" || keys[j] === "noExtension") continue;
                var curKey = curProfiles[controllers[i]].profile[keys[j]];
                // it won't be a string for the ones not being updated
                curProfiles[controllers[i]].profile[keys[j]] = typeof curKey === "string" ? parseEzButtonString(curKey) : curKey;
            }
        }
        // store object values for quick load (rather than string values like the server has)
        localStorage.guystationAutoloadEzProfiles = JSON.stringify(curProfiles);
        // store previous, so we can know how many contollers were set
        // this way, if we remove and readd through toggle, we'll know what controllers to set profiles for
        if( controllers.length ) localStorage.guystationAutoloadEzProfilesPrevious = localStorage.guystationAutoloadEzProfiles;
    }
    else {
        localStorage.guystationAutoloadEzProfiles = "";
    }
}

/**
 * Get the current autload profiles.
 * @returns {Object} - The current autoload profiles.
 */
function getCurrentAutoloadProfiles() {
    var currentProfiles = localStorage.guystationAutoloadEzProfiles;
    if( currentProfiles ) {
        return JSON.parse(currentProfiles);
    }
    return null;
}

function handleProfileTap(controller, reverse, now) {
    var previous = profileTaps[controller];
    if( previous && previous.reverse === reverse && now - previous.time <= DOUBLE_TAP_TIME ) {
        delete profileTaps[controller];
        toggleAutoloadProfile(reverse);
    }
    else {
        profileTaps[controller] = { reverse: reverse, time: now };
    }
}

/**
 * Cycle the autoload profile for the players selected in EZ Config.
 * This will select the next profile or delete the profile if at the end of the list.
 */
function toggleAutoloadProfile( reverse ) {
    loadEzProfiles( function() {
        var currentProfiles = getCurrentAutoloadProfiles();
        if( !currentProfiles ) currentProfiles = {};

        var profileKeys = Object.keys(profilesDict);
        var profileIndexes = Object.keys(currentProfiles);
        if( !profileIndexes.length && window.localStorage.guystationAutoloadEzProfilesPrevious ) {
            profileIndexes = Object.keys(JSON.parse(window.localStorage.guystationAutoloadEzProfilesPrevious));
        }
        if( !profileIndexes.length ) profileIndexes = ["0"];

        var selected = currentProfiles[profileIndexes[0]];
        var currentProfileIndex = selected ? profileKeys.indexOf(selected.name) : -1;
        if( reverse && currentProfileIndex === -1 ) currentProfileIndex = profileKeys.length;
        currentProfileIndex += reverse ? -1 : 1;
        if( currentProfileIndex >= profileKeys.length ) currentProfileIndex = -1;

        // Just for display
        var profileIndexesPlusOne = [];
        for( var i=0; i<profileIndexes.length; i++ ) {
            profileIndexesPlusOne.push( parseInt(profileIndexes[i]) + 1 );
        }
        var setEnding = (profileIndexesPlusOne.length > 1 ? "s" : "") + " " + profileIndexesPlusOne.join(", ");
        // End display
        if( currentProfileIndex >= 0 ) {
            for( var i=0; i<profileIndexes.length; i++ ) {
                currentProfiles[profileIndexes[i]] = { name: profileKeys[currentProfileIndex], profile: profilesDict[profileKeys[currentProfileIndex]] };
            }
            createToast( "Profile " + profileKeys[currentProfileIndex] + " set to autoload for player" + setEnding );
        }
        else {
            for( var i=0; i<profileIndexes.length; i++ ) {
                delete currentProfiles[profileIndexes[i]];
            }
            createToast( "Removed profile autoload for player" + setEnding );
        }
        setCurrentAutoloadProfiles( currentProfiles );
    } );
}

/**
 * Get and update current autoload profiles.
 * @returns {Object} - The current autoload profiles.
 */
function getAndUpdateCurrentAutoloadProfiles() {
    var currentProfiles = getCurrentAutoloadProfiles();
    // If there is a current profile, see if there is a profile by the same name that we just loaded from the server
    // then update the local profile if so
    if( currentProfiles ) {
        var controllers = Object.keys(currentProfiles);
        for( var i=0; i<controllers.length; i++ ) {
            var currentProfile = currentProfiles[controllers[i]];
            if( profilesDict[currentProfile.name] ) {
                currentProfiles[controllers[i]].profile = JSON.parse( JSON.stringify( profilesDict[currentProfile.name] ) );
            }
        }
        setCurrentAutoloadProfiles( currentProfiles );
    }
    return getCurrentAutoloadProfiles();
}

/**
 * Read the browser's gamepad slots, including any empty slots.
 */
function getClientGamepads(unavailable = []) {
    var read = navigator.getGamepads || navigator.webkitGetGamepads;
    try {
        return read && read.call(navigator) || unavailable;
    }
    catch(err) {
        if( err.name === "SecurityError" || err.name === "NotAllowedError" ) return unavailable;
        throw err;
    }
}

function virtualControllerSetting() {
    var count = parseInt(localStorage.guystationConnectController, 10);
    return CONTROLLER_CONNECT_OPTIONS.includes(count) ? count : "auto";
}

/**
 * Get the default (auto) virtual controller count.
 * @returns {number} - The default virtual controller count.
 */
function defaultVirtualControllerCount() {
    var connected = Array.from(getClientGamepads()).filter(pad => pad && pad.connected !== false).length;
    return Math.min(4, Math.max(isTouch() ? 1 : 0, connected));
}

function startScreencastControllers(viewerId, requested, responseText, autoControllers) {
    var updating = false;
    var retryAfter = 0;
    var warned = false;

    function failedToConnect() {
        retryAfter = performance.now() + SCREENCAST_GAMEPAD_RETRY_INTERVAL;
        if( !warned ) createToast("The host could not connect all requested gamepads", "failure");
        warned = true;
    }

    function acceptCount(data, requestedCount) {
        var count = JSON.parse(data).numControllers;
        currentConnectedVirtualControllers = Number.isInteger(count) ? Math.min(count, requestedCount) : requestedCount;
        if( currentConnectedVirtualControllers < requestedCount ) failedToConnect();
        else warned = false;
    }

    function expand() {
        if( updating || !socket.connected || (screencastViewerId || socket.id) !== viewerId || performance.now() < retryAfter ) return;
        var detected = defaultVirtualControllerCount();
        // Keep assigned ports stable when a physical controller briefly disappears.
        if( detected <= currentConnectedVirtualControllers ) return;
        updating = true;
        return new Promise(function(resolve) {
            var settled = false;
            var timeout = setTimeout(() => finish(), SCREENCAST_GAMEPAD_REQUEST_TIMEOUT);
            function finish(data) {
                if( settled ) return;
                settled = true;
                clearTimeout(timeout);
                updating = false;
                var active = autoExpandScreencastPads === expand && (screencastViewerId || socket.id) === viewerId;
                if( active ) {
                    if( data ) acceptCount(data, detected);
                    else failedToConnect();
                }
                resolve(active);
            }
            makeRequest("GET", "/screencast/connect", { id: viewerId, numControllers: detected, omitSystems: true },
                finish, () => finish());
        });
    }

    autoExpandScreencastPads = autoControllers ? expand : null;
    acceptCount(responseText, requested);
    // A controller can become visible while the initial connection request is in flight.
    if( autoControllers ) return expand();
}

/**
 * Update EZ Control Simple View.
 * @param {HTMLElement} inputElement - The input element to append the EZ View after.
 */
function updateEzControlSimpleView( inputElement ) {
    var simpleViewElement = inputElement.nextElementSibling;
    if( !simpleViewElement ) {
        simpleViewElement = document.createElement("div");
        simpleViewElement.classList.add("ez-simple-view");
        inputElement.parentNode.appendChild( simpleViewElement );
    }
    var buttons = inputElement.value.split(",");
    var simpleText = [];
    for( var i=0; i<buttons.length; i++ ) {
        var match = buttons[i].match(EZ_REGEX);
        if( match && (parseInt(match[2]) || parseInt(match[2]) === 0) ) {
            var type = match[1];
            var typeCapitilized = type.charAt(0).toUpperCase() + type.slice(1);
            var key = parseInt(match[2]);
            var pushVal = typeCapitilized + " ";
            if( type == "key" ) {
                pushVal += KEYCODE_MAP[key] ? KEYCODE_MAP[key] : key;
            }
            else {
                pushVal += match[2]; // Keep the sign of an axis binding.
            }
            simpleText.push(pushVal);
        }
    }
    simpleViewElement.innerText = simpleText.join(", ");
}

/**
 * Determine if this is Firefox.
 * @returns {boolean} True if this is Firefox.
 */
function isFirefox() {
    return navigator.userAgent.toLowerCase().indexOf("firefox") != -1;
}

// Keep the physical key when the browser gives both sides or the keypad the same legacy code.
function controllerKeyCode(event) {
    if( event.code === "PrintScreen" || event.key === "PrintScreen" ) return 44;
    if( PHYSICAL_KEYCODES[event.code] ) return PHYSICAL_KEYCODES[event.code];
    var key = event.keyCode || event.which;
    if( event.location === 3 && key === 13 ) return 1000;
    if( (event.location === 1 || event.location === 2) && MODIFIER_BY_KEYCODE[key] ) {
        return PHYSICAL_KEYCODES[MODIFIER_BY_KEYCODE[key] + (event.location === 2 ? "Right" : "Left")];
    }
    return FIREFOX_TO_STANDARD_KEYCODE_MAP[key] && isFirefox() ? FIREFOX_TO_STANDARD_KEYCODE_MAP[key] : key;
}

function screencastKeyCode(event) {
    var volumeKey = SCREENCAST_VOLUME_KEYS[event.key] || SCREENCAST_VOLUME_KEYS[event.code];
    if( !volumeKey ) return controllerKeyCode(event);
    event.preventDefault();
    return volumeKey;
}

/**
 * Add the binding to the profile field and update its readable label.
 */
function appendEzBinding(inputElement, binding) {
    pendingDpadAxis = null;
    if( !inputElement.value.split(",").includes(binding) ) {
        if(inputElement.value) inputElement.value += ",";
        inputElement.value += binding;
    }
    updateEzControlSimpleView(inputElement);
}

/**
 * Keep the native emulator binding and the browser input together in the saved profile.
 */
function ezGamepadBinding(key, pad) {
    var type = /^\d+$/.test(key) ? "button" : "axis";
    var binding = type + "(" + key + ")";
    var device = /Vendor:\s*(\w+)\s+Product:\s*(\w+)/i.exec(pad.id);
    if( !device ) return binding;
    var id = device[1].toLowerCase() + "-" + device[2].toLowerCase();
    var mapping = pad.mapping === "standard" && demapperTypes[demapperControllers[id]];
    return (mapping && mapping[binding] || binding) + "-" + id + "-" + binding;
}

/**
 * Remap a controller to what Chrome expects (reverse demapController)
 * @param {string} buttonOrAxis - The button or axis in a form such as "button(2)" or "axis(3-)".
 * @param {string} vendor - The 4 character vendor hex code.
 * @param {string} product - The 4 character product hex code.
 * @returns {string} - The button or axis(+/-) in the form <number>[<+/->] 
 */
function remapController( buttonOrAxis, vendor, product ) {
    if( demapperTypes && demapperControllers ) { // external script
        var type = demapperControllers[vendor + "-" + product];
        // we have a custom mapper
        if( type ) {
            var buttonMap = demapperTypes[type];
            // we should have a button map but do a sanity check here
            if( buttonMap ) {
                var buttonMapKeys = Object.keys(buttonMap);
                for( var i=0; i<buttonMapKeys.length; i++ ) {
                    if( buttonMap[buttonMapKeys[i]] == buttonOrAxis ) {
                        return buttonMapKeys[i].replace(/[a-z]|\(|\)/g,"");    
                    } 
                }
            }
        }
    }
    return null;
}

/**
 * Load all EZ Profiles.
 * @param {function} callback - The callback to run once the profiles are fetched.
 * @param {function} [onFailure] - Continue a launch using the current controls if profiles are unavailable.
 */
function loadEzProfiles( callback, onFailure ) {
    makeRequest( "GET", "/profiles", {}, function(responseText) {
        try {
            profilesDict = JSON.parse(responseText).profiles;
        }
        catch(err) {
            if( onFailure ) onFailure();
            return;
        }
        callback();
    }, onFailure);
}

function populateEzProfiles(select, name) {
    // Keep the original select and its button validation listeners in place.
    select.options.length = 1;
    for( var key of Object.keys(profilesDict) ) select.add(new Option(key, key));
    select.value = Object.prototype.hasOwnProperty.call(profilesDict, name) ? name : "";
    select.oninput();
}

function updateEzProfileList(name) {
    var gameProfile = document.querySelector("#joypad-config-form #game-ez-profile");
    if( gameProfile ) gameProfile.refresh();
    var selectElement = document.querySelector("#joypad-config-form #ez-profile-select");
    if( selectElement ) populateEzProfiles(selectElement, name || selectElement.value);
}

/**
 * Load an EZ Profile.
 */
function loadEzProfile() {
    var selectElement = document.querySelector("#joypad-config-form #ez-profile-select");
    var name = selectElement.options[selectElement.selectedIndex].value;
    var profile = name ? profilesDict[name] : {};
    if( !profile ) return;
    for( var i=0; i<EZ_EMULATOR_CONFIG_BUTTONS.length; i++ ) {
        var curInput = document.querySelector("#ez-input-" + i);
        curInput.value = profile[EZ_EMULATOR_CONFIG_BUTTONS[i]] || "";
        updateEzControlSimpleView( curInput );
    }
    var inputElement = document.querySelector("#joypad-config-form #ez-profile-input");
    inputElement.value = name;
    inputElement.oninput();
    var nunchukSelectMenu = document.querySelector("#nunchuk-select-menu");
    if( profile.nunchuk && profile.noExtension ) nunchukSelectMenu.selectedIndex = 2;
    else if( profile.nunchuk ) nunchukSelectMenu.selectedIndex = 1;
    else nunchukSelectMenu.selectedIndex = 0;
    if( name ) createToast("Profile loaded");
}

/**
 * Save an EZ Profile.
 */
function saveEzProfile() {
    var name = document.querySelector("#joypad-config-form #ez-profile-input").value;
    if( name ) {
        var profile = {};
        for( var i=0; i<EZ_EMULATOR_CONFIG_BUTTONS.length; i++ ) {
            profile[ EZ_EMULATOR_CONFIG_BUTTONS[i] ] = document.querySelector("#ez-input-" + i).value;
        }
        // figure out if we are using the nunchuk
        var nunchukSelectMenu = document.querySelector("#nunchuk-select-menu");
        profile.nunchuk = nunchukSelectMenu.selectedIndex > 0 ? true : false;
        profile.noExtension = nunchukSelectMenu.selectedIndex > 1 ? true : false;
        makeRequest( "POST", "/profile", { "name": name, "profile": profile }, function() {
            profilesDict[name] = profile;
            updateEzProfileList(name);
            createToast( "Profile saved" );
        }, function() {
            createToast( "Could not save profile" );
        } );
    }
}

/**
 * Delete an EZ Controller Configuration Profile.
 */
function deleteEzProfile() {
    var selectElement = document.querySelector("#joypad-config-form #ez-profile-select");
    var name = selectElement.options[selectElement.selectedIndex].value;
    if( name ) {
        var profile = profilesDict[name];
        if( profile ) {
            makeRequest( "DELETE", "/profile", { "name": name }, function() {
                delete profilesDict[name];
                updateEzProfileList();
                createToast( "Profile deleted" );
            }, function() {
                createToast( "Could not delete profile" );
            } );
        }
    }
}

function createScreencastTools(video, viewer) {
    var tools = document.createElement("div");
    tools.className = "screencast-tools";
    // Give the game back its keyboard input after a click on a view button
    // or a Shadow checkbox, including clicks generated by its label.
    tools.addEventListener("click", function() {
        if( tools.contains(document.activeElement) ) document.activeElement.blur();
    });
    function viewButton(icon, title, action) {
        var button = createButton("<i class='fas fa-" + icon + "'></i>", action);
        button.title = title;
        button.setAttribute("aria-label", title);
        button.classList.add("screen-button");
        tools.appendChild(button);
        return button;
    }
    viewButton("expand", "Fullscreen", function() {
        if( isTouch() ) window.localStorage.guystationFsNative = false;
        fullscreenVideo(video);
    });
    if( isTouch() ) {
        viewButton("image", "Browser fullscreen", function() {
            window.localStorage.guystationFsNative = true;
            fullscreenVideo(video);
        });
    }
    viewButton("desktop", "Fit to window", function() { fitscreenVideo(); }).id = "screencast-size-change";
    viewButton("arrows-alt", "Stretch to window", function() {
        fitscreenVideo(this.closest(".screencast-stretched") ? "fit" : "stretch");
    }).id = "screencast-stretch";
    viewButton("clone", "Picture in picture", function() { video.querySelector("video").requestPictureInPicture(); });
    if( !viewer || !viewer.guest ) {
        function changeSpeed(event) {
            event.preventDefault();
            event.stopPropagation();
            this.blur();
            if( this.closest(".modal") && !this.classList.contains("hidden") && (!viewer || shadowViewer === viewer) ) {
                requestScreencastSpeed(!!viewer);
            }
        }
        var speed = viewButton("forward", "Speed Up", changeSpeed);
        speed.classList.add("speed-action", "hidden");
        if( usesDesktopScreencastView() ) {
            // Fullscreen includes only the wrapper. Keep this button outside the video’s pointer handlers.
            var overlay = createButton(speed.innerHTML, changeSpeed);
            overlay.classList.add("speed-overlay", "no-top", "hidden");
            overlay.title = speed.title;
            overlay.setAttribute("aria-label", speed.title);
            video.appendChild(overlay);
        }
    }
    return tools;
}

function usesDesktopScreencastView() {
    return !isKaiOs() && !isTouch();
}

function savedScreencastView(shadow) {
    if( !usesDesktopScreencastView() ) return "fullscreen";
    var storage = window.localStorage;
    var view = shadow ? storage.guystationShadowView : storage.guystationScreencastView;
    // Older versions shared Fit and Fullscreen and had a separate Shadow stretch flag.
    if( shadow && !view ) {
        if( storage.guystationShadowStretch === "true" ) return "stretch";
        if( storage.guystationScreencastView === "fit" ) return "fit";
    }
    return view === "fit" || view === "stretch" ? view : "fullscreen";
}

function rememberScreencastView(shadow, view) {
    var storage = window.localStorage;
    // Preserve Shadow's previous choice before changing the formerly shared setting.
    if( !storage.guystationShadowView ) {
        storage.guystationShadowView = savedScreencastView(true);
        delete storage.guystationShadowStretch;
    }
    if( shadow ) storage.guystationShadowView = view;
    else storage.guystationScreencastView = view;
}

function applyScreencastView(wrapper, view) {
    if( view === "fullscreen" ) fullscreenVideo(wrapper);
    else if( view === "fit" || view === "stretch" ) fitscreenVideo(view);
}

// Only public launch IDs are shared across tabs. Viewer credentials stay in this tab.
function loadShadowVisits() {
    try {
        var ids = JSON.parse(window.localStorage.guystationShadowVisits || "[]");
        shadowVisits = Array.isArray(ids) ? ids.filter(id => typeof id === "string") : [];
    } catch(err) { shadowVisits = []; }
}

function rememberShadowVisit(id) {
    if( !id ) return;
    var live = new Set(shadowGames.map(game => game.quitId));
    shadowVisits = [id, ...shadowVisits.filter(other => other !== id && live.has(other))];
    try { window.localStorage.guystationShadowVisits = JSON.stringify(shadowVisits); }
    catch(err) { /* Home still works in this tab when storage is disabled. */ }
}

function lastShadowGame() {
    for( var id of shadowVisits ) {
        var game = shadowGames.find(item => item.quitId === id);
        if( game ) return game;
    }
    // A refresh can restore a tab's token before the initial snapshot arrives.
    return shadowSession && !shadowSession.quitId ? shadowSession : null;
}

function shadowMatchesRow(item, row) {
    return !!(item && row && row.hasAttribute("data-game") && !row.hasAttribute("data-is-folder") &&
        !row.hasAttribute("data-status") && item.system === gameSourceSystem(row) &&
        item.game === decodeURIComponent(row.getAttribute("data-game")) &&
        parentsArrayToString(item.parents) === (row.getAttribute("data-parents") || ""));
}

function shadowGameFor(row) {
    return shadowGames.find(item => shadowMatchesRow(item, row)) ||
        (shadowSession && !shadowSession.quitId && shadowMatchesRow(shadowSession, row) ? shadowSession : null);
}

function shadowBlocker(system) {
    if( system === "browser" || system === "media" ) return;
    var dolphin = ["ngc", "wii"];
    return shadowGames.find(game => game.system === system || (dolphin.includes(system) && dolphin.includes(game.system)));
}

function updateShadowLaunchButton(row) {
    var button = document.getElementById("shadow-launch");
    if( !button ) return;
    var running = shadowGameFor(row);
    // The TV may take over an existing shadow. Its normal launch still goes directly to the TV.
    button.hidden = !!isServer && !running;
    var group = document.getElementById("game-functions");
    if( button.hidden ) group.classList.remove("has-shadow");
    else group.classList.add("has-shadow");
    var enabled = !button.hidden && (running || lastShadowGame() || (row && !row.hasAttribute("data-is-folder")));
    if( enabled ) button.classList.remove("inactive");
    else button.classList.add("inactive");
    button.title = running ? "Shadow Launch · " + menuGameTitle(shadowGameEntry(running)) : "Shadow Launch";
    button.setAttribute("aria-label", button.title);
    button.onclick = enabled ? function(event) {
        event.stopPropagation();
        openShadowLaunch(row);
    } : null;
}

function storeShadowSession(session) {
    try {
        if( session ) window.sessionStorage.guystationShadow = JSON.stringify(session);
        else window.sessionStorage.removeItem("guystationShadow");
    } catch(err) { /* A private browser may only allow resuming until this page closes. */ }
}

function rememberShadowSession(session) {
    shadowSession = session;
    storeShadowSession(session);
    updateShadowLaunchButton(document.querySelector(".system.selected .game.selected:not([data-status])"));
}

// Keep device identity out of the saved handoff token. A new launch uses
// this browser's selection, while the station retains a running game's owner.
function shadowPlayerContext() {
    var payload = {};
    if( window.playerProfiles ) {
        payload.playerId = window.playerProfiles.id();
        var device = window.playerProfiles.device();
        if( device ) payload.playerDevice = device;
    }
    return payload;
}

function rejoinPausedShadow() {
    var saved = shadowSession;
    if( !saved ) return;
    socket.emit("shadow-rejoin", {token: saved.token, ...shadowPlayerContext()}, function(reply) {
        if( !reply || shadowSession !== saved || shadowViewer ) return;
        if( reply.missing ) rememberShadowSession(null);
        else if( reply.ok && reply.quitId && !saved.quitId ) {
            // Reloading during startup can precede the launch acknowledgment.
            rememberShadowSession({...saved, quitId: reply.quitId});
            rememberShadowVisit(reply.quitId);
        }
    });
}

function shadowToken() {
    var bytes = window.crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}

function shadowLaunchTarget(row, running) {
    // Resuming and joining keep the original worker's profiles and attachments.
    if( running ) return running.sessionId ? {
        system: running.system, game: running.game, parents: running.parents, token: shadowToken()
    } : running;
    var target = {
        token: shadowToken(),
        system: gameSourceSystem(row),
        game: decodeURIComponent(row.getAttribute("data-game")),
        parents: parentsStringToArray(row.getAttribute("data-parents") || "")
    };
    // The server resolves these names once, without applying EZ Config to the TV.
    if( !nonSaveSystems.includes(target.system) ) {
        var gameProfiles = gameEzAssignments(target);
        if( gameProfiles.some(Boolean) ) target.gameProfiles = gameProfiles;
        var profiles = getCurrentAutoloadProfiles();
        if( profiles ) {
            var names = [];
            for( var i = 0; i < (shadowPlayerCounts[target.system] || 1); i++ ) {
                if( profiles[i] && profiles[i].name ) names[i] = profiles[i].name;
            }
            if( names.length ) target.profileNames = names;
            // Older saved selections can contain just the attachment and no profile name.
            var profile = profiles[0] && profiles[0].profile;
            if( target.system === "wii" && profile && !names[0] ) {
                target.extension = profile.noExtension ? "None" : profile.nunchuk ? "Nunchuk" : "Classic";
            }
        }
    }
    return target;
}

// Use a paused game's displayed title, even on a different shelf.
function shadowGameEntry(target) {
    var entry = systemsDict && systemsDict[target.system];
    for( var name of target.parents.concat(target.game) ) entry = entry && entry.games && entry.games[name];
    return entry || {game: target.game};
}

// The server assigns game ports. The first two pads in a browser can be
// Players 1 and 3 if a guest already has Player 2.
function startShadowControllers(viewer, reply, setting, requested, limit, changed) {
    var pending = false, retryAfter = 0;
    viewer.padMaps = [];
    function assign(info, count) {
        var previous = viewer.players;
        var players = info.players || [info.player || 0];
        viewer.players = players;
        viewer.padProfiles = info.padProfiles || [info.padProfile];
        // Even with gamepads disabled, keyboard and touch use the first slot.
        currentConnectedVirtualControllers = setting === 0 ? 0 : players.length;
        var partial = players.length < Math.min(count, limit);
        if( partial ) retryAfter = performance.now() + SCREENCAST_GAMEPAD_RETRY_INTERVAL;
        if( !previous || previous.length !== players.length || partial !== viewer.partial ) {
            viewer.partial = partial;
            changed(players, partial);
        }
    }
    function expand() {
        if( pending || !viewer.ready || !socket.connected || viewer.players.length >= limit ||
            performance.now() < retryAfter ) return;
        var count = Math.min(limit, defaultVirtualControllerCount());
        if( count <= viewer.players.length ) return;
        pending = true;
        var timeout = setTimeout(() => finish(), SCREENCAST_GAMEPAD_REQUEST_TIMEOUT);
        function finish(info) {
            if( !timeout ) return;
            clearTimeout(timeout);
            timeout = null;
            pending = false;
            if( shadowViewer !== viewer || autoExpandScreencastPads !== expand || !viewer.ready ) return;
            if( info && info.ok && info.players ) assign(info, count);
            else retryAfter = performance.now() + SCREENCAST_GAMEPAD_RETRY_INTERVAL;
        }
        socket.emit("shadow-controllers", {token: viewer.token, numControllers: count}, finish);
    }
    viewer.players = null;
    assign(reply, requested);
    autoExpandScreencastPads = setting === "auto" && reply.players ? expand : null;
    if( autoExpandScreencastPads ) expand();
}

// The selected game's window and this tab's previous game are independent.
// Only an explicit replacement may end the previous game.
function openShadowLaunch(row, automatic, {deviceReply, managedGame} = {}) {
    if( makingRequest || shadowViewer || pendingScreencastOpen || screencastViewerId || document.querySelector(".modal") ) return;
    if( !socket || !socket.connected ) return alertError("Waiting for a connection to GuyStation");
    var last = lastShadowGame();
    var selected = row && row.hasAttribute("data-game") && !row.hasAttribute("data-is-folder") && !row.hasAttribute("data-status");
    var running = managedGame || (selected ? shadowGameFor(row) : last);
    if( !running && (!selected || isServer) ) return;
    var notice = "";
    var blocker = !running && shadowBlocker(gameSourceSystem(row));
    var previous = !running && (blocker || (last && !last.playing && last.paused !== false && last));
    if( previous && (requireManualQuitBeforeSwitching() || previous.playing || previous.paused === false) ) {
        notice = "Quit the current Shadow game before opening another game on this emulator.";
        if( requireManualQuitBeforeSwitching() ) notice = "Require Quit is on. Quit the current Shadow game before opening another.";
        running = previous;
        previous = null;
    }
    var claimId = running && running.sessionId;
    // A remote launch can leave an unrelated game paused. Never take over
    // another player or quit a conflicting game without a local choice.
    if( deviceReply && previous && !blocker ) previous = null;
    var target = shadowLaunchTarget(row, running);
    var launchPlayer = shadowPlayerContext();
    var guest = false;
    var viewer = {ready: false, guest: false, token: target.token, quitId: running && running.quitId,
        gameEscape: ["pc", "dos", "steam"].includes(target.system)};
    if( previous ) {
        var lastTitle = menuGameTitle(shadowGameEntry(previous));
        notice = blocker ? lastTitle + " uses the same emulator. Quit it for everyone to launch this game?" :
            "Keep " + lastTitle + " paused or quit it for everyone?";
    }
    var opened = performance.now();
    if( document.activeElement ) document.activeElement.blur();
    var form = document.createElement("div");
    form.id = "shadow-launch-form";
    form.dataset.shadow = "";
    form.appendChild(createFormTitle("Shadow Launch"));
    var title = menuGameTitle(shadowGameEntry(target));
    var status = document.createElement("div");
    status.id = "shadow-status";
    status.setAttribute("role", "status");
    form.appendChild(status);
    var message = document.createElement("p");
    message.className = "shadow-notice";
    message.hidden = !notice;
    message.textContent = notice;
    form.appendChild(message);
    var controls = document.createElement("div");
    controls.id = "shadow-controls";
    form.appendChild(controls);
    var resume = createButton("Resume", function() { start(true); });
    resume.id = "shadow-resume";
    var quit = createButton("Quit Shadow", quitShadow);
    quit.id = "shadow-quit";
    quit.title = "End Shadow Launch for everyone";
    var cancel = createButton("Cancel", function() { closeModal(true); });
    cancel.id = "shadow-cancel";

    var wrapper, stopPointer, stopWatching, timeout, cursor, hideCursor;
    var request = 0, starting = false, quitting = false, detached = false, interrupted = false;
    function active() { return shadowViewer === viewer; }
    function reportLaunch(result) {
        if( deviceReply ) deviceReply(result);
        deviceReply = null;
    }
    function outsideViewer(event) {
        if( !active() || event.target.closest(".modal, .black-background, #device-pip") ) return;
        // Closing the viewer over a visible shelf or Cocoa button must not also launch a game on the TV.
        event.preventDefault();
        event.stopImmediatePropagation();
        if( (automatic || previous) && performance.now() - opened < DOUBLE_TAP_TIME ) return;
        closeModal(true);
    }
    // A captured Chrome tab has no system pointer. Show the stick position
    // inside the video, including the black bars in Fit and fullscreen.
    function showPointer(point, id) {
        if( !cursor || (id && viewer.quitId !== id) ) return;
        clearTimeout(hideCursor);
        cursor.hidden = true;
        if( !point || !viewer.ready ) return;
        var video = wrapper.querySelector("video");
        var box = screencastPictureRect(video);
        if( !box ) return;
        video.style.cursor = "none";
        cursor.hidden = false;
        var origin = cursor.offsetParent.getBoundingClientRect();
        cursor.style.left = box.left - origin.left + point.x * box.width + "px";
        cursor.style.top = box.top - origin.top + point.y * box.height + "px";
        hideCursor = setTimeout(() => { cursor.hidden = true; }, 5000);
    }
    function releaseKeyboard() {
        for( var key of Object.keys(buttonsUp.keyboard) ) {
            if( buttonsUp.keyboard[key] !== false ) continue;
            emitScreencastInput("/screencast/buttons", { down: false, buttons: [Number(key)] });
            buttonsUp.keyboard[key] = true;
        }
    }
    function stopStream() {
        clearTimeout(timeout);
        showPointer(null);
        viewer.ready = false;
        setScreencastSpeed(null);
        if( stopWatching ) stopWatching();
        stopWatching = null;
        if( stopPointer ) stopPointer();
        stopPointer = null;
        if( wrapper ) {
            releaseScreencastControllers();
            wrapper.querySelector("video").srcObject = null;
            wrapper.querySelector("audio").srcObject = null;
            releaseKeyboard();
        }
    }
    function dispose() {
        reportLaunch("failed");
        ++request;
        stopStream();
        socket.off("connect", reconnect);
        socket.off("disconnect", disconnect);
        socket.off("shadow-home", paused);
        socket.off("shadow-ended", ended);
        socket.off("shadow-pointer", showPointer);
        document.removeEventListener("click", outsideViewer, true);
        window.removeEventListener("blur", releaseKeyboard);
        sampleHeldGameInputs = true;
        shadowViewer = null;
        if( !quitting && !detached && socket.connected ) {
            var pendingOwner = starting && !guest && !wrapper;
            if( pendingOwner ) storeShadowSession(shadowSession === target ? null : shadowSession);
            if( pendingOwner && !running ) {
                socket.emit("shadow-quit", { token: target.token });
            }
            else if( wrapper || starting ) {
                // A canceled or timed-out claim may have succeeded. Release
                // it unless the viewer kept a token for recovering a lost stream.
                var home = {token: target.token};
                if( interrupted && shadowSession === target && !guest ) home.interrupted = true;
                socket.emit("shadow-home", home);
            }
        }
    }
    function paused(reply, id) {
        if( !active() || (id && id !== viewer.quitId) ) return;
        detached = true;
        closeModal(true);
    }
    function ended(reply, id) {
        if( !active() ) return;
        if( id && id !== viewer.quitId ) {
            if( shadowSession && shadowSession.quitId === id ) rememberShadowSession(null);
            return;
        }
        if( !guest && (shadowSession === target || shadowSession === previous ||
            (shadowSession && viewer.quitId && shadowSession.quitId === viewer.quitId)) ) rememberShadowSession(null);
        // The outgoing game ends before its quit acknowledgment. Keep the
        // dialog open, but wait for that acknowledgment to start the next one.
        if( previous && !(reply && reply.error) ) return;
        paused();
        if( reply && reply.error ) alertError(reply.error);
    }
    function fail(message) {
        if( !active() ) return;
        interrupted = true;
        closeModal(true);
        alertError(message);
    }
    function quitShadow() {
        if( !active() || quitting ) return;
        if( !socket.connected ) return alertError("Waiting for a connection to GuyStation");
        if( previous && typeof RTCPeerConnection === "undefined" ) return fail("Shadow Launch requires WebRTC");
        quitting = true;
        quit.disabled = true;
        message.remove();
        if( previous ) cancel.textContent = "Cancel Launch";
        if( !wrapper ) controls.replaceChildren(previous ? cancel : quit);
        status.textContent = (previous ? "Switching to " : "Quitting ") + title + "…";
        var attempt = ++request;
        clearTimeout(timeout);
        timeout = setTimeout(() => fail("Could not confirm quit. Reopen Shadow Launch to check."), previous ? 45000 : 15000);
        var payload = previous ? (previous.quitId ? {quitId: previous.quitId, sessionId: previous.sessionId} : {token: previous.token}) :
            viewer.quitId ? {quitId: viewer.quitId} : {token: target.token};
        if( previous ) payload.next = {...target, ...launchPlayer};
        socket.emit("shadow-quit", payload, function(reply) {
            if( !active() || request !== attempt ) return;
            clearTimeout(timeout);
            quitting = false;
            quit.disabled = false;
            if( previous && reply && reply.missing ) {
                if( shadowSession && (shadowSession === previous || shadowSession.quitId === previous.quitId) ) rememberShadowSession(null);
                return fail(reply.error || "The shadow game changed. Open Shadow Launch again.");
            }
            if( !reply || (!reply.ok && !reply.missing) ) return fail(reply && reply.error || "Could not quit Shadow Launch");
            if( !previous ) return ended();
            if( shadowSession && (shadowSession === previous || shadowSession.quitId === previous.quitId) ) rememberShadowSession(null);
            previous = null;
            start(false);
        });
    }
    function disconnect() {
        if( !active() ) return;
        ++request;
        stopStream();
        if( previous ) return closeModal(true);
        if( !wrapper && !starting && !quitting ) return;
        if( starting && !guest ) rememberShadowSession(target);
        status.textContent = "Reconnecting to " + title + "…";
        if( wrapper ) createToast("Reconnecting to Shadow Launch…");
    }
    function reconnect() {
        if( !active() ) return;
        if( quitting ) {
            quitting = false;
            quitShadow();
        } else if( wrapper || starting ) start(true);
        else closeModal(true);
    }
    function start(resumeOnly) {
        if( !active() || quitting || (starting && !resumeOnly) ) return;
        if( !socket.connected ) return alertError("Waiting for a connection to GuyStation");
        if( typeof RTCPeerConnection === "undefined" ) return fail("Shadow Launch requires WebRTC");
        starting = true;
        message.remove();
        if( !wrapper ) {
            cancel.textContent = "Cancel";
            controls.textContent = "";
            controls.appendChild(cancel);
        }
        status.textContent = (guest ? "Joining " : resumeOnly ? "Resuming " : "Starting ") + title + "…";
        var attempt = ++request;
        // The server allows extra time for Wine's first setup on this station.
        var firstLaunch = target.system === "pc" && !resumeOnly && !guest;
        timeout = setTimeout(() => fail("Shadow Launch did not respond"), firstLaunch ? 180000 : 45000);
        // A reload can happen before the game has a window. Store the token
        // now, but keep Cancel available until the server accepts the launch.
        if( !guest ) storeShadowSession(target);
        var setting = virtualControllerSetting();
        var count = setting === "auto" ? Math.max(1, defaultVirtualControllerCount()) : setting;
        var payload = {...target, ...launchPlayer, resumeOnly: resumeOnly, numControllers: count};
        delete payload.quitId;
        // Only the initial request uses the public handoff ID. Reconnects and
        // future resumes must prove ownership with this tab's private token.
        if( claimId && !guest ) {
            Object.assign(payload, {claim: true, sessionId: claimId});
            claimId = null;
        }
        socket.emit("shadow-start", payload, function(reply) {
            if( !active() || request !== attempt ) return;
            starting = false;
            clearTimeout(timeout);
            if( !reply || !reply.ok ) {
                if( !guest ) {
                    if( shadowSession === target && reply && reply.missing ) rememberShadowSession(null);
                    else storeShadowSession(shadowSession);
                }
                return fail(reply && reply.error || "Could not start Shadow Launch");
            }
            reportLaunch("started");
            if( reply.quitId ) viewer.quitId = target.quitId = reply.quitId;
            if( guest ) {
                // A guest may rejoin this instance only. Never save an owner token for a guest.
                target.sessionId = reply.sessionId;
                target.previousPlayer = reply.player;
            } else {
                rememberShadowSession(target);
                rememberShadowVisit(viewer.quitId);
            }
            status.textContent = "Waiting for video from " + title + "…";
            if( !wrapper ) {
                form.id = "remote-screencast-form";
                wrapper = createInteractiveScreencast();
                if( target.system === "browser" ) {
                    cursor = document.createElement("span");
                    cursor.className = "shadow-cursor";
                    cursor.hidden = true;
                    wrapper.appendChild(cursor);
                }
                form.insertBefore(wrapper, controls);
                if( guest ) {
                    var leave = createButton("Leave Game", function() { closeModal(true); });
                    leave.id = "shadow-leave";
                    controls.replaceChild(leave, cancel);
                    if( viewer.quitId ) controls.appendChild(quit);
                } else controls.replaceChild(quit, cancel);
                var tools = createScreencastTools(wrapper, viewer);
                tools.id = "shadow-tools";
                var muted = window.localStorage.guystationShadowMute || window.localStorage.guystationScreencastMute;
                var mute = createInput(muted === "true", "shadow-mute", "Mute", "checkbox");
                var audio = wrapper.querySelector("audio");
                var checkbox = mute.querySelector("input");
                audio.muted = checkbox.checked;
                checkbox.onchange = function() {
                    audio.muted = checkbox.checked;
                    if( window.devicePip ) window.devicePip.refreshAudio(audio);
                    window.localStorage.guystationShadowMute = checkbox.checked;
                    if( !audio.muted ) audio.play().catch(errorHandler);
                };
                tools.appendChild(mute);
                if( isTouch() ) tools.appendChild(createTouchHapticsOption("screencast-haptics-checkbox", true));
                form.insertBefore(tools, controls);
            }
            var video = wrapper.querySelector("video");
            if( !guest ) stopPointer = bindScreencastPointer(video, target.system === "browser");
            timeout = setTimeout(() => fail("No video received. Reopen Shadow Launch to resume."), 30000);
            function playing() {
                if( !active() || request !== attempt || viewer.ready ) return;
                clearTimeout(timeout);
                viewer.ready = true;
                // Keep the emulator and playtime paused until a frame actually appears.
                socket.emit("shadow-playing", {token: target.token});
                startShadowControllers(viewer, reply, setting, count, shadowPlayerCounts[target.system] || 1, (players, partial) => {
                    if( guest ) {
                        if( players.length > 1 ) target.previousPlayers = players;
                        else delete target.previousPlayers;
                    }
                    var label = (players.length > 1 ? "Players " : "Player ") + players.map(n => n + 1).join(", ");
                    var show = guest || players.length > 1 || partial;
                    status.textContent = show ? title + " · " + label : title;
                    if( show ) createToast(label + (partial ? " · No more slots available" : ""), null, false, wrapper);
                });
                if( viewer.shown ) return;
                viewer.shown = true;
                applyScreencastView(wrapper, savedScreencastView(true));
            }
            try {
                stopWatching = watchShadowStream(target.token, wrapper, playing, fail, viewer.quitId);
            } catch(err) { fail("Could not connect to Shadow Launch"); }
        });
    }
    launchModal(form, dispose);
    shadowViewer = viewer;
    setScreencastSpeed(null);
    document.addEventListener("click", outsideViewer, true);
    window.addEventListener("blur", releaseKeyboard);
    socket.on("connect", reconnect);
    socket.on("disconnect", disconnect);
    socket.on("shadow-home", paused);
    socket.on("shadow-ended", ended);
    socket.on("shadow-pointer", showPointer);
    function choice(id, label, action) {
        var button = createButton(label, action);
        button.id = id;
        controls.appendChild(button);
    }
    function showRunningGame() {
        status.textContent = title;
        message.textContent = notice;
        if( running.playing ) {
            message.textContent += (notice ? " " : "") + "Someone is playing. Resume takes over Player 1 and disconnects the other players. Quit ends the game for everyone.";
        }
        message.hidden = !message.textContent;
        controls.replaceChildren();
        if( running.playing && shadowPlayerCounts[running.system] > 1 ) {
            choice("shadow-join", "Join", function() {
                guest = viewer.guest = target.join = true;
                target.sessionId = running.sessionId;
                start(false);
            });
        }
        if( running.ready !== false ) controls.appendChild(resume);
        controls.appendChild(quit);
        choice("manage-shadows", "Running Management", displayRunningGames);
    }
    // A second device can open this dialog before the first video frame.
    // Follow startup, but never redirect a pending choice to a new owner.
    viewer.updateGames = function() {
        var item = running || previous;
        if( !item || !item.quitId || starting || quitting || wrapper ) return;
        var current = shadowGames.find(game => game.quitId === item.quitId);
        if( !current || current.sessionId !== item.sessionId ) {
            closeModal(true);
            return createToast(current ? "Shadow game changed. Reopen Shadow Launch." : "Shadow game ended");
        }
        if( running && (current.ready !== running.ready || current.playing !== running.playing) ) {
            running = current;
            showRunningGame();
            if( window.padNavigation ) window.padNavigation.changed();
        }
    };
    if( previous ) {
        status.textContent = title;
        if( !blocker ) choice("shadow-keep", "Keep & Launch", function() {
            previous = null;
            start(false);
        });
        else controls.appendChild(cancel);
        choice("shadow-replace", "Quit & Launch", quitShadow);
        choice("manage-shadows", "Running Management", displayRunningGames);
        reportLaunch("choice");
    } else if( managedGame && canResumeManagedShadow(managedGame) ) {
        // Running Management already offered Resume for this exact session.
        start(true);
    } else if( running ) {
        showRunningGame();
        reportLaunch("choice");
    }
    else start(false);
}

// Shadow signaling never shares the TV's peer, controller reservation, or reconnect callbacks.
function watchShadowStream(token, wrapper, playing, fail, quitId) {
    var peer = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
    var video = wrapper.querySelector("video");
    var open = true, pendingIce = [];
    function failed() {
        if( open ) fail("Shadow video disconnected. Reopen Shadow Launch to resume.");
    }
    async function signal(message, id) {
        if( !open || (id && id !== quitId) ) return;
        try {
            if( message.candidate ) {
                if( !peer.remoteDescription ) pendingIce.push(message.candidate);
                else await peer.addIceCandidate(message.candidate);
                return;
            }
            if( !message.description || message.description.type !== "offer" ) return;
            await peer.setRemoteDescription(message.description);
            if( !open ) return;
            for( var candidate of pendingIce.splice(0) ) await peer.addIceCandidate(candidate);
            var answer = await peer.createAnswer();
            if( !open ) return;
            await peer.setLocalDescription(answer);
            if( open && socket.connected ) socket.emit("shadow-signal", {token, description: peer.localDescription});
        } catch(err) { failed(); }
    }
    peer.onicecandidate = function(event) {
        if( open && socket.connected && event.candidate ) socket.emit("shadow-signal", {token, candidate: event.candidate});
    };
    peer.oniceconnectionstatechange = function() {
        if( peer.iceConnectionState === "failed" ) failed();
    };
    peer.ontrack = function(event) {
        if( !open ) return;
        if( "jitterBufferTarget" in event.receiver ) event.receiver.jitterBufferTarget = 0;
        else if( "playoutDelayHint" in event.receiver ) event.receiver.playoutDelayHint = 0;
        wrapper.querySelector(event.track.kind).srcObject = new MediaStream([event.track]);
    };
    video.addEventListener("playing", playing);
    socket.on("shadow-signal", signal);
    socket.emit("shadow-watch", { token: token, waitForVideo: true });
    return function() {
        open = false;
        socket.off("shadow-signal", signal);
        video.removeEventListener("playing", playing);
        peer.close();
    };
}

async function displayPreferredScreencast(callback, onConnectFailure) {
    if( isServer ) return;
    if( shadowViewer ) {
        if( onConnectFailure ) onConnectFailure();
        return;
    }
    if( !socket || !socket.connected ) {
        createToast("Waiting for a connection to GuyStation", "failure");
        if( onConnectFailure ) onConnectFailure();
        return;
    }
    if( !pendingScreencastOpen && !document.querySelector(".modal #remote-screencast-form") ) {
        var disconnected;
        pendingScreencastOpen = new Promise(function(resolve) {
            disconnected = () => resolve(false);
            socket.once("disconnect", disconnected);
            displayScreencast(savedScreencastView(false), () => resolve(true), disconnected);
        }).catch(errorHandler).then(function(opened) {
            socket.off("disconnect", disconnected);
            pendingScreencastOpen = null;
            return opened;
        });
    }
    if( pendingScreencastOpen && !await pendingScreencastOpen ) {
        if( onConnectFailure ) onConnectFailure();
        return;
    }
    if( callback ) callback();
}

/**
 * Display the screencast.
 * @param {string} [view] - Fullscreen, fit or stretch. Omit for the preview.
 * @param {Function} [callback] - Runs after the screencast is displayed.
 * @param {Function} [onConnectFailure] - Runs if the host declines the connection.
 */
function displayScreencast( view, callback, onConnectFailure ) {
    if( isServer ) {
        return;
    }

    var form = document.createElement("div");
    form.appendChild( createFormTitle("Screencast") );
    
    var video = createInteractiveScreencast();

    form.setAttribute("id", "remote-screencast-form");
    form.appendChild(video);

    // Handle the onchange event for the select scale
    var scaleMenu = createMenu( savedScreencastScale(), SCALE_OPTIONS, "screencast-scale-select", "Scale Down By", function() {
        window.localStorage.guystationScaleDownFactor = this.options[this.selectedIndex].value;
        makeRequest( "POST", "/screencast/scale", { id: screencastViewerId || socket.id, omitSystems: true, factor: window.localStorage.guystationScaleDownFactor } );
    } );
    scaleMenu.querySelector('option[value="' + AUTO_SCALE + '"]').text = AUTO_SCALE_LABEL;

    // mute box
    var muteBox = createInput( window.localStorage.guystationScreencastMute === "true", "screencast-mute-checkbox", "Mute", "checkbox"  );
    var muteBoxInput = muteBox.querySelector("input");
    muteBoxInput.onchange = function() {
        var storage = window.localStorage;
        // Shadow used to inherit this setting. Keep its old value when changing Screencast.
        if( storage.guystationShadowMute === undefined ) {
            storage.guystationShadowMute = storage.guystationScreencastMute || "false";
        }
        storage.guystationScreencastMute = muteBoxInput.checked;
        makeRequest( "POST", "/screencast/mute", { id: screencastViewerId || socket.id, omitSystems: true, mute: muteBoxInput.checked } );
    }

    // remote mode
    var remoteMode = createInput( window.localStorage.guystationRemoteMode === "true", "remote-mode-checkbox", "Remote Mode", "checkbox"  );
    var remoteModeInput = remoteMode.querySelector("input");
    remoteModeInput.onchange = function() {
        window.localStorage.guystationRemoteMode = remoteModeInput.checked;
        remoteModeInput.defaultChecked = remoteModeInput.checked;
    };
    var shadowMode = createInput(shadowModeEnabled(), "shadow-mode", "Shadow Mode", "checkbox");
    shadowMode.querySelector("input").onchange = function() {
        window.localStorage.guystationShadowMode = this.checked;
        this.defaultChecked = this.checked;
    };

    // rtmp stream
    var rtmpInput = createInput( null, "screencast-rtmp-input", "RTMP URL", "text" );
    var rtmpInputElement = rtmpInput.querySelector("input");
    var startRtmp = function() {
        var url = rtmpInputElement.value;
        makeRequest( "POST", "/rtmp/start", { url }, function() {
            rtmpInputElement.defaultValue = url;
            createToast("Stream started");
        }, function(responseText) {
            standardFailure(responseText, true);
        } );
    };
    var startRtmpButton = createButton("Start RTMP", startRtmp, [rtmpInputElement]);
    startRtmpButton.classList.add("no-top");
    var stopRtmp = function() {
        makeRequest( "POST", "/rtmp/stop", {}, function() {
            createToast("Stream stopped");
        }, function(responseText) {
            standardFailure(responseText, true);
        } );
    };
    var stopRtmpButton = createButton("Stop RTMP", stopRtmp);
    stopRtmpButton.classList.add("hidden-alt", "no-top");

    var twitchNameInput = createInput(null, "twitch-stream-name-input", "Twitch Name");
    var twitchGameInput = createInput(null, "twitch-stream-game-input", "Twitch Game");
    var nameField = twitchNameInput.querySelector("input");
    var gameField = twitchGameInput.querySelector("input");
    var setTwitchInfoButton = createButton("Set Info", function() {
        var submitted = {name: nameField.value, game: gameField.value};
        makeRequest("POST", "/twitch/info", submitted, function() {
            nameField.defaultValue = submitted.name;
            gameField.defaultValue = submitted.game;
            alertSuccess("Stream info updated");
        }, function() {
            alertError();
        });
    });
    twitchNameInput.classList.add("hidden-alt");
    twitchGameInput.classList.add("hidden-alt");
    setTwitchInfoButton.classList.add("hidden-alt");
    setTwitchInfoButton.classList.add("no-top");
    // Get the current stream info
    makeRequest( "GET", "/twitch/info", {}, function(data) {
        try {
            var json = JSON.parse(data);
            if( json.twitch ) {
                twitchNameInput.classList.remove("hidden-alt");
                twitchGameInput.classList.remove("hidden-alt");
                setTwitchInfoButton.classList.remove("hidden-alt");
                if( json.name ) nameField.defaultValue = json.name;
                if( json.game ) gameField.defaultValue = json.game;
            }
        }
        catch(err) {
            console.log(err);
        }
    });

    var optionsElements = [muteBox, remoteMode, shadowMode, scaleMenu, rtmpInput, startRtmpButton, stopRtmpButton, twitchNameInput, twitchGameInput, setTwitchInfoButton];
    optionsElements.forEach( function(el) {
        el.classList.add("hidden");
    });

    var toggleOptions = createButton("Toggle Options", function() {
        if( optionsElements[0].classList.contains("hidden") ) {
            optionsElements.forEach( function(el) {
                el.classList.remove("hidden");
            })
        }
        else {
            optionsElements.forEach( function(el) {
                el.classList.add("hidden");
            })
        } 
    });
    if( isTouch() ) {
        var actions = document.createElement("div");
        actions.className = "screencast-actions";
        var controllerOnly = createButton("Controller Only", function() {
            fullscreenVideo(video, true);
        });
        controllerOnly.id = "screencast-controller-only";
        actions.append(controllerOnly, toggleOptions);
        form.appendChild(actions);
        form.appendChild(createTouchHapticsOption("screencast-haptics-checkbox", true));
    }
    else form.appendChild(toggleOptions);
    var buttonBreak = document.createElement("div");
    buttonBreak.classList.add("break");
    buttonBreak.classList.add("clear");
    form.appendChild(buttonBreak);

    form.appendChild(scaleMenu);
    form.appendChild(muteBox);
    form.appendChild(remoteMode);
    form.appendChild(shadowMode);
    form.appendChild(rtmpInput);
    form.appendChild( startRtmpButton );
    form.appendChild( stopRtmpButton );
    form.appendChild(buttonBreak.cloneNode());
    form.appendChild(twitchNameInput);
    form.appendChild(twitchGameInput);
    form.appendChild(setTwitchInfoButton);
    
    form.appendChild(buttonBreak.cloneNode());

    form.appendChild(createScreencastTools(video));

    var openingViewerId = socket.id;
    var previousModal = document.querySelector(".modal");
    function canOpenViewer() {
        return !makingRequest && document.querySelector(".modal") === previousModal;
    }
    function connectViewer(reconnecting) {
        var viewerId = socket.id;
        if( !socket.connected || (!reconnecting && viewerId !== openingViewerId) ) return;
        if( reconnecting && !form.closest(".modal") ) return;
        if( !reconnecting && !canOpenViewer() ) {
            if( onConnectFailure ) onConnectFailure();
            return;
        }
        didGetStream = false;
        var savedCount = virtualControllerSetting();
        var autoControllers = savedCount === "auto";
        var connectController = autoControllers ? defaultVirtualControllerCount() : savedCount;
        makeRequest( "GET", "/screencast/connect", { id: viewerId, numControllers: connectController }, function(responseText) {
            if( viewerId !== socket.id || (reconnecting && !form.closest(".modal")) ) return;
            if( !reconnecting && !canOpenViewer() ) {
                // The host has reserved this viewer while a newer menu action took focus.
                makeRequest("GET", "/screencast/stop", { id: viewerId, omitSystems: true }, onConnectFailure, onConnectFailure);
                return;
            }
            if( !reconnecting ) launchModal( form, function() { stopConnectionToPeer(false, "server"); } );
            connectToSignalServer(false, video.querySelector("video"));
            var pendingPads = startScreencastControllers(viewerId, connectController, responseText, autoControllers);
            // start letting the server know we exist after it is now looking for us i.e. won't accept another connection
            // (serverSocketId is set)
            resetCancelStreamingInterval = setInterval( function() {
                makeRequest( "GET", "/screencast/reset-cancel", { id: viewerId, omitSystems: true } );
                if( autoExpandScreencastPads ) autoExpandScreencastPads();
            }, RESET_CANCEL_STREAMING_INTERVAL );
            rtmpStatusInterval = setInterval( function() {
                makeRequest( "GET", "/rtmp/status", { omitSystems: true }, function(data) {
                    try {
                        var rtmp = JSON.parse(data).rtmp;
                        if( rtmp ) {
                            startRtmpButton.onclick = null;
                            startRtmpButton.classList.add("hidden-alt");
                            stopRtmpButton.onclick = stopRtmp;
                            stopRtmpButton.classList.remove("hidden-alt");
                        }
                        else {
                            stopRtmpButton.onclick = null;
                            stopRtmpButton.classList.add("hidden-alt");
                            startRtmpButton.onclick = startRtmp;
                            startRtmpButton.classList.remove("hidden-alt");
                        }
                    }
                    catch(err) {
                        //ok
                    }
                } );
            }, RTMP_STATUS_INTERVAL );

            if( !reconnecting ) {
                applyScreencastView(video, view);
                // Some emulators only enumerate controllers on launch. Give a newly exposed pad
                // one reservation attempt before the remote-mode callback starts the game.
                if( pendingPads ) pendingPads.then(function(active) {
                    if( active && form.closest(".modal") ) {
                        if( callback ) callback();
                    }
                    else if( onConnectFailure ) onConnectFailure();
                });
                else if( callback ) callback();
            }
        }, function(responseText) {
            if( viewerId !== socket.id ) return;
            if( reconnecting ) {
                if( !form.closest(".modal") ) return;
                closeModalCallback = null;
                closeModal(true);
            }
            if( reconnecting || canOpenViewer() ) standardFailure(responseText, true);
            if( !reconnecting && onConnectFailure ) onConnectFailure();
        } );
    }
    form.reconnect = function() { connectViewer(true); };
    autoloadEzProfiles(function() { connectViewer(false); });
}

/**
 * Determine if the browser is KaiOS;
 * @returns {boolean} True if the platform is KaiOS.
 */
function isKaiOs() {
    if( navigator.userAgent.match(/KAIOS/i) ) return true;
    return false;
}

/**
 * Determine if the current platform has touch enabled.
 * @returns {boolean} True is the current platform has touch enabled.
 */
function isTouch() {
    if( isKaiOs() ) return false;

    var prefixes = ' -webkit- -moz- -o- -ms- '.split(' ');
    var mq = function(query) {
        return window.matchMedia(query).matches;
    }

    if (('ontouchstart' in window) || window.DocumentTouch && document instanceof DocumentTouch) {
        return true;
    }

    var query = ['(', prefixes.join('touch-enabled),('), 'hertz', ')'].join('');
    return mq(query);
}

/**
 * Force a redraw of the elements on the screen.
 * @param {HTMLElement} - The vide element we want to redraw.
 */
function forceRedraw( element ) {
    setTimeout( function() {
        element.style.display='inline-block';
        element.offsetHeight;
        element.style.display='';
    }, 0 );
}

/**
 * The monitor button toggles window fit. The adjacent button switches
 * between the original proportions and a stretched picture in place.
 */
function fitscreenVideo(mode) {
    var button = document.querySelector(".modal #screencast-size-change");
    if( !button ) return;
    var modal = button.closest(".modal");
    var stretchButton = modal.querySelector("#screencast-stretch");
    var stretch = mode === "stretch";
    var fit = stretch || mode === "fit" || !modal.classList.contains("fit-screen");
    modal.classList.toggle("fit-screen", fit);
    modal.classList.toggle("screencast-stretched", stretch);
    var desktopFit = fit && usesDesktopScreencastView();
    modal.classList.toggle("dim-menu", desktopFit);
    if( desktopFit ) rememberScreencastView(!!button.closest("[data-shadow]"), stretch ? "stretch" : "fit");
    stretchButton.innerHTML = stretch ? "<i class='fas fa-desktop'></i>" : "<i class='fas fa-arrows-alt'></i>";
    stretchButton.title = stretch ? "Fit to window" : "Stretch to window";
    stretchButton.setAttribute("aria-label", stretchButton.title);
    button.innerHTML = fit ? "X" : "<i class='fas fa-desktop'></i>";
    button.title = stretch ? "Exit stretch to window" : fit ? "Exit fit to window" : "Fit to window";
    button.setAttribute("aria-label", button.title);
}

function mediaStartsFullscreen() {
    if( isServer ) return true;
    var mobile = isKaiOs() || (navigator.userAgentData && navigator.userAgentData.mobile) ||
        /Android|Mobi|iP(ad|hone|od)/i.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    return !mobile;
}

function mediaIsFullscreen(form) {
    var full = document.fullscreenElement || document.webkitFullscreenElement;
    var video = form.querySelector("video");
    return !!((full && form.contains(full)) || (video && video.webkitDisplayingFullscreen) || form.closest(".modal.media-expanded"));
}

async function requestMediaFullscreen(container) {
    if( !container || !container.closest(".modal") || document.pictureInPictureElement ) return;
    var form = container.closest("#remote-media-form");
    if( !form || mediaIsFullscreen(form) ) return;
    try {
        if( container.requestFullscreen || container.webkitRequestFullscreen || !mediaStartsFullscreen() ) {
            await tryNativeFullscreen(container);
            return;
        }
    } catch(err) { /* Controller launches may lack browser user activation. */ }
    if( mediaStartsFullscreen() && container.closest(".modal") && !document.pictureInPictureElement ) {
        container.setWindowFullscreen(true);
    }
}

function fullscreenRemoteMedia() {
    var form = document.querySelector(".modal #remote-media-form");
    if( !form ) return;
    var container = form.querySelector(".video-container");
    if( form.closest(".modal.media-expanded") ) container.setWindowFullscreen(false);
    else if( !mediaIsFullscreen(form) ) requestMediaFullscreen(container);
    else if( document.fullscreenElement ) document.exitFullscreen();
    else if( document.webkitFullscreenElement ) document.webkitExitFullscreen();
    else if( form.querySelector("video").webkitExitFullscreen ) form.querySelector("video").webkitExitFullscreen();
}

/**
 * Fullscreen a video element.
 * @param {HTMLElement} element - The video element to fullscreen.
 * @param {boolean} [controllerOnly] - Show the touch layout without the TV feed.
 */
function fullscreenVideo( element, controllerOnly = false ) {
    if( !element || element.closest(".black-background") ) return;
    let forceNative = Array.from(getClientGamepads()).some(pad => pad && pad.connected !== false) || (window.localStorage.guystationFsNative && window.localStorage.guystationFsNative !== "false");
    if( isTouch() && (controllerOnly || !forceNative) ) {
        if( element.closest(".modal.fit-screen") ) fitscreenVideo();
        var modal = element.closest(".modal");
        var oldParent = element.parentNode;
        var nextSibling = element.nextSibling;
        var blackBackground = document.createElement("div");
        blackBackground.classList.add("black-background");
        if( element.closest("[data-shadow]") ) blackBackground.dataset.shadow = "";
        document.body.appendChild(blackBackground);
        blackBackground.appendChild( element );

        // Keep the same viewer and controller assignments when switching views.
        // Silence the preview immediately, even before WebRTC is connected.
        var audio, wasMuted, wakeLock;
        function keepControlsAwake() {
            if( !controllerOnly || !navigator.wakeLock || document.hidden ) return;
            navigator.wakeLock.request("screen").then(function(lock) {
                if( blackBackground.isConnected ) wakeLock = lock;
                else lock.release();
            }).catch(function() { /* Screen wake locks are optional. */ });
        }
        if( controllerOnly ) {
            blackBackground.classList.add("controller-only");
            audio = element.querySelector("audio");
            wasMuted = audio.muted && !(window.devicePip && window.devicePip.ownsMute(audio));
            audio.muted = true;
            sendControllerOnly(true);
            keepControlsAwake();
        }

        var layoutSize = window.innerWidth + "x" + window.innerHeight;
        var layoutDrafts = new Map();
        var videoLayout = setupTouchVideoLayout(blackBackground);
        function snapshotLayout() {
            layoutDrafts.set(layoutSize, { keys: currentKeyConfiguration(), video: videoLayout.position() });
        }
        function updateKeyEditor() {
            var selecting = !!blackBackground.querySelector("#action-button:not(.hidden) .fa-keyboard");
            blackBackground.querySelectorAll(".key-button").forEach(function(button) {
                var display = button.querySelector(".key-display");
                button.querySelector(".key-select").classList.toggle("hidden", !selecting);
                display.classList.toggle("hidden", selecting);
                if( !selecting ) determineAnalog(display);
            });
            refreshTouchSpeed();
        }
        function releaseTouchControls() {
            videoLayout.release();
            blackBackground.querySelectorAll(".key-button").forEach(button => button.releaseTouches());
        }
        function resizeTouchControls() {
            var size = window.innerWidth + "x" + window.innerHeight;
            if( size === layoutSize ) {
                videoLayout.resize();
                return;
            }
            releaseTouchControls();
            if( !actionButton.classList.contains("hidden") ) snapshotLayout();
            blackBackground.querySelectorAll(".key-button").forEach(button => button.remove());
            layoutSize = size;
            var draft = layoutDrafts.get(size);
            loadKeyConfiguration(draft && draft.keys);
            videoLayout.load(size, draft && draft.video);
            updateKeyEditor();
        }
        function visibilityChanged() {
            if( document.hidden ) releaseTouchControls();
            else keepControlsAwake();
        }
        window.addEventListener("resize", resizeTouchControls);
        window.addEventListener("blur", releaseTouchControls);
        document.addEventListener("visibilitychange", visibilityChanged);

        blackBackground.onclick = function(e) {

            if( document.querySelector(".black-background #edit-button .fa-check") ) {

                if( document.querySelector(".black-background #action-button:not(.hidden) .fa-plus") ) {
                    var keyButton = createKeyButton( '0', e.clientX, e.clientY );
                    blackBackground.appendChild(keyButton);
                }

            }

            e.stopPropagation();
            e.preventDefault();
        }
        blackBackground.ontouchstart = function(e) {
            if(e.target == this && !document.querySelector(".black-background #edit-button .fa-check") ) e.preventDefault();
        }
        function exitTouchFullscreen() {
            releaseTouchControls();
            videoLayout.dispose();
            oldParent.insertBefore(element, nextSibling);
            blackBackground.remove();
            if( controllerOnly ) {
                if( wakeLock ) wakeLock.release();
                audio.muted = wasMuted;
                if( window.devicePip ) window.devicePip.refreshAudio(audio);
                sendControllerOnly(false);
            }
            window.removeEventListener("resize", resizeTouchControls);
            window.removeEventListener("blur", releaseTouchControls);
            document.removeEventListener("visibilitychange", visibilityChanged);
            if( modal ) delete modal.exitTouchFullscreen;
        }
        if( modal ) modal.exitTouchFullscreen = exitTouchFullscreen;
        var exitButton = createButton("X", exitTouchFullscreen);
        exitButton.setAttribute("id", "exit-button");
        blackBackground.appendChild(exitButton);
        
        var actionButton = createButton( '<i class="fas fa-plus"></i>', function(e) {
            releaseTouchControls();
            var icon = this.querySelector( "i" );
            var currentAction = icon.classList[1];
            icon.classList.remove( currentAction );

            if( currentAction == "fa-plus" ) {
                icon.classList.add("fa-arrows-alt");
            }
            else if( currentAction == "fa-arrows-alt" ) {
                icon.classList.add("fa-keyboard");
            }
            else if( currentAction == "fa-keyboard" ) {
                icon.classList.add("fa-trash");
            }
            else if( currentAction == "fa-trash" ) {
                icon.classList.add("fa-plus");
            }
            updateKeyEditor();
            e.stopPropagation();
            e.preventDefault();
        } );
        actionButton.setAttribute("id", "action-button");
        var editButton = createButton( '<i class="fas fa-edit"></i>', function(e) {
            var icon = this.querySelector("i");
            if( actionButton.classList.contains("hidden") ) {
                releaseTouchControls();
                actionButton.classList.remove("hidden");
                icon.classList.remove("fa-edit");
                icon.classList.add("fa-check");
            }
            else {
                releaseTouchControls();
                resizeTouchControls();
                snapshotLayout();
                var keys = JSON.parse(window.localStorage.guystationMobileKeyMappings || "{}");
                layoutDrafts.forEach(function(draft, size) {
                    keys[size] = draft.keys;
                    videoLayout.save(size, draft.video);
                });
                window.localStorage.guystationMobileKeyMappings = JSON.stringify(keys);
                layoutDrafts.clear();
                actionButton.classList.add("hidden");
                icon.classList.remove("fa-check");
                icon.classList.add("fa-edit");
            }
            updateKeyEditor();
            e.stopPropagation();
            e.preventDefault();
        } );
        editButton.setAttribute("id", "edit-button");
        actionButton.classList.add("hidden");

        blackBackground.appendChild(editButton);
        blackBackground.appendChild(actionButton);

        loadKeyConfiguration();
        refreshTouchSpeed();
        videoLayout.load(layoutSize);
    }
    else {
        // If user activation expired during connection, keep the preview and its controls available.
        try {
            var request = tryNativeFullscreen(element);
            if( request && request.catch ) request.catch(function() {});
        }
        catch(err) { /* Older browsers may reject fullscreen synchronously. */ }
    }
}

// Size the video element to the actual picture. Remote pointer input can then use
// its usual bounding rectangle even when the picture is aligned to an edge.
function setupTouchVideoLayout(background) {
    var video = background.querySelector("video");
    var x, y, drag;
    var storageKey = "guystationMobileVideoPosition:";
    function place(touch) {
        if( !video.videoWidth || !video.videoHeight ) return;
        var scale = Math.min(background.clientWidth / video.videoWidth, background.clientHeight / video.videoHeight);
        var width = Math.round(video.videoWidth * scale);
        var height = Math.round(video.videoHeight * scale);
        var spaceX = background.clientWidth - width;
        var spaceY = background.clientHeight - height;
        if( touch ) {
            var bounds = background.getBoundingClientRect();
            if( spaceX ) x = Math.max(0, Math.min(1, (touch.clientX - bounds.left - drag.offsetX) / spaceX));
            if( spaceY ) y = Math.max(0, Math.min(1, (touch.clientY - bounds.top - drag.offsetY) / spaceY));
        }
        background.style.setProperty("--touch-video-width", width + "px");
        background.style.setProperty("--touch-video-height", height + "px");
        background.style.setProperty("--touch-video-left", (x * spaceX) + "px");
        background.style.setProperty("--touch-video-top", (y * spaceY) + "px");
    }
    function resize() {
        drag = null;
        place();
    }
    video.addEventListener("loadedmetadata", resize);
    video.addEventListener("resize", resize);
    background.addEventListener("touchstart", function(event) {
        if( drag || event.target !== video || !video.videoWidth ||
            !background.querySelector("#action-button:not(.hidden) .fa-arrows-alt") ) return;
        var touch = event.changedTouches[0];
        var bounds = video.getBoundingClientRect();
        drag = {id: touch.identifier, offsetX: touch.clientX - bounds.left, offsetY: touch.clientY - bounds.top};
        event.preventDefault();
    }, {passive: false});
    background.addEventListener("touchmove", function(event) {
        if( !drag ) return;
        var touch = Array.from(event.changedTouches).find(point => point.identifier === drag.id);
        if( touch ) {
            place(touch);
            event.preventDefault();
        }
    }, {passive: false});
    function endDrag(event) {
        if( drag && Array.from(event.changedTouches).some(touch => touch.identifier === drag.id) ) drag = null;
    }
    background.addEventListener("touchend", endDrag);
    background.addEventListener("touchcancel", endDrag);
    return {
        load: function(size, saved) {
            if( !saved ) {
                try { saved = JSON.parse(window.localStorage[storageKey + size] || "null"); } catch(err) { /* Center an invalid layout. */ }
            }
            x = saved && Number.isFinite(saved.x) ? Math.max(0, Math.min(1, saved.x)) : 0.5;
            y = saved && Number.isFinite(saved.y) ? Math.max(0, Math.min(1, saved.y)) : 0.5;
            resize();
        },
        position: function() { return {x: x, y: y}; },
        save: function(size, position) { window.localStorage[storageKey + size] = JSON.stringify(position); },
        release: function() { drag = null; },
        resize: resize,
        dispose: function() {
            video.removeEventListener("loadedmetadata", resize);
            video.removeEventListener("resize", resize);
        }
    };
}

/**
* Try native fullscreen
* @param {HTMLElement} element - The element to try to fullscreen.
*/
function tryNativeFullscreen( element ) {
    if( element.requestFullscreen ) return element.requestFullscreen();
    if( element.webkitRequestFullscreen ) return element.webkitRequestFullscreen();
    if( element.webkitEnterFullscreen ) return element.webkitEnterFullscreen();
    if( element.webkitEnterFullScreen ) return element.webkitEnterFullScreen();
    if( element.querySelector("video") ) return tryNativeFullscreen(element.querySelector("video"));
}

/**
 * Determine if a key display should be Analog or not, and adjust it appropriately.
 * @param {HTMLElement} keyDisplay - The element containing the text of the key.
 */
function determineAnalog(keyDisplay) {
    keyDisplay.classList.toggle("long-key", keyDisplay.innerText.length >= 4);
    var stick = keyDisplay.querySelector(".analog-stick");
    // hijack the key display for an analog stick
    if( keyDisplay.innerText.match(/\u{1f579}/u) ) {
        keyDisplay.classList.add("analog");
        if( !stick ) {
            stick = document.createElement("div");
            stick.classList.add("analog-stick");
            keyDisplay.appendChild(stick);
        }
    }
    else {
        keyDisplay.classList.remove("analog");
        if( stick ) {
            stick.parentNode.removeChild( stick );
        }
    }
}

function nativeTouchHaptics() {
    var port = window.GuyStationMirror;
    return port && port.touchHaptics === true && typeof port.postMessage === "function";
}

function touchHapticsEnabled() {
    return window.localStorage.guystationTouchHaptics === "true";
}

function createTouchHapticsOption(id, saveImmediately) {
    var supported = nativeTouchHaptics() || typeof navigator.vibrate === "function";
    var label = createInput(supported && touchHapticsEnabled(), id,
        supported ? "Touch Haptics" : "Touch Haptics (unavailable in this browser)", "checkbox");
    label.classList.add("touch-haptics-option");
    var input = label.querySelector("input");
    input.disabled = !supported;
    input.onchange = function() {
        if( saveImmediately ) {
            window.localStorage.guystationTouchHaptics = input.checked;
            input.defaultChecked = input.checked;
        }
        if( input.checked && nativeTouchHaptics() ) vibrateTouchControl(true);
    };
    return label;
}

function vibrateTouchControl(preview = false) {
    if( !preview && !touchHapticsEnabled() ) return;
    // WebView may expose navigator.vibrate without producing any feedback.
    try {
        if( nativeTouchHaptics() ) {
            var port = window.GuyStationMirror;
            port.postMessage(preview && port.testHaptics === true ? "test-haptics" : "touch-haptic");
        }
        else if( typeof navigator.vibrate === "function" ) navigator.vibrate(15);
    } catch(err) { /* Feedback is optional and must never interrupt input. */ }
}

function watchScreencastSpeed() {
    socket.on("screencast-viewer", function(viewer) {
        if( !screencastViewerId || viewer.id !== screencastViewerId || shadowViewer ) return;
        // Socket.IO uses this only on a reconnect. Keep the reservation in memory for this view.
        socket.auth = {screencast: viewer};
        resumedScreencastSocketId = socket.id;
    });
    socket.on("screencast-speed", setScreencastSpeed);
    socket.on("disconnect", function() {
        resumedScreencastSocketId = null;
        setScreencastSpeed(null);
    });
}

function speedViewerActive(shadow) {
    if( !socket || !socket.connected || shadow !== !!shadowViewer ) return false;
    if( shadow ) return shadowViewer.ready && !shadowViewer.guest;
    return !!screencastViewerId && (screencastViewerId === socket.id || resumedScreencastSocketId === socket.id);
}

function setScreencastSpeed(state, id) {
    // Ignore status for a different viewer, including delayed TV updates during Shadow.
    if( id && (!shadowViewer || shadowViewer.quitId !== id) ) return;
    if( state && !speedViewerActive(state.shadow) ) return;
    screencastSpeed = state && state.available ? state : null;
    var action = document.querySelector(".modal .screencast-tools .speed-action");
    if( action ) {
        var current = viewerSpeedState(!!action.closest("[data-shadow]"));
        action.classList.toggle("hidden", !current);
        action.parentNode.classList.toggle("with-speed", !!current);
        updateSpeedButton(action, current);
    }
    refreshSpeedOverlay();
    refreshTouchSpeed();
}

function viewerSpeedState(shadow) {
    if( !screencastSpeed || shadow !== screencastSpeed.shadow || !speedViewerActive(shadow) ) return null;
    return screencastSpeed;
}

function requestScreencastSpeed(shadow) {
    var state = viewerSpeedState(shadow);
    if( state ) emitScreencastInput("/screencast/speed", {generation: state.generation});
}

function updateSpeedButton(button, state) {
    button.setAttribute("aria-pressed", String(!!(state && state.active)));
    button.dataset.speed = state && state.active && state.label || "";
}

function speedOverlayEnabled() {
    // Reuse the original Shadow preference for both viewers.
    return window.localStorage.guystationShadowSpeedButton === "true";
}

function refreshSpeedOverlay() {
    var button = document.querySelector(".modal .screencast-wrapper .speed-overlay");
    if( !button ) return;
    var state = viewerSpeedState(!!button.closest("[data-shadow]"));
    button.classList.toggle("hidden", !state || !speedOverlayEnabled());
    updateSpeedButton(button, state);
}

function refreshTouchSpeed() {
    var background = document.querySelector(".black-background");
    if( !background ) return;
    var state = viewerSpeedState(background.hasAttribute("data-shadow"));
    var editing = background.querySelector("#edit-button .fa-check");
    background.querySelectorAll(".key-button.speed-up").forEach(function(button) {
        button.classList.toggle("hidden", !editing && !state);
        updateSpeedButton(button, state);
    });
}

function screencastAxisMoved(previous, value) {
    if( Math.abs(previous - value) > SCREENCAST_AXIS_FUZZINESS ) return true;
    if( !shadowViewer ) return false;
    // Match the digital direction and browser motion thresholds in shadow-controls.
    // Even a tiny change across either boundary must start or stop the input.
    return (Math.abs(previous) >= 51) !== (Math.abs(value) >= 51) ||
        (Math.abs(previous) > 20) !== (Math.abs(value) > 20);
}

/**
 * Create a key button.
 * @param {string} selected - The selected key for the button.
 * @param {number} x - The X coordinate of the center of the button.
 * @param {number} y - The Y coordinate of the center of the button.
 * @returns {HTMLElement} The button element.
 */
function createKeyButton( selected, x, y ) {
    var blackBackground = document.querySelector(".black-background");
    var keySelect = createMenu( selected, Object.keys(KEYCODES).concat(Object.keys(PADCODES), "Speed Up", "Right Click") ).children[1];

    keySelect.onclick = function(e) {
        if( !document.querySelector(".black-background #action-button:not(.hidden) .fa-keyboard") ) {
            e.preventDefault();
            this.blur();
            window.focus();
        }
    }
    keySelect.classList.add("hidden");
    keySelect.classList.add("key-select");
    var keyDisplay = document.createElement("span");
    keyDisplay.classList.add("key-display");

    var keyButton = document.createElement("button");
    keyButton.classList.add("key-button");
    function showKey(key) {
        keyButton.classList.toggle("speed-up", key === "Speed Up");
        keyButton.classList.toggle("right-click", key === "Right Click");
        if( key === "Speed Up" ) {
            keyDisplay.innerHTML = 'Speed Up<i class="fas fa-forward" aria-hidden="true"></i>';
        }
        else {
            keyDisplay.innerText = key;
            keyButton.removeAttribute("aria-pressed");
            delete keyButton.dataset.speed;
        }
    }
    showKey(selected);
    keySelect.onchange = function() { showKey(keySelect.value); };
    var squareButtonSideHalf = (blackBackground.querySelector("#edit-button").clientWidth + KEY_BUTTON_EXTRA)/2;
    keyButton.style.left = x - squareButtonSideHalf;
    keyButton.style.top = y - squareButtonSideHalf;

    determineAnalog(keyDisplay);

    keyButton.appendChild(keySelect);
    keyButton.appendChild(keyDisplay);
    
    keyButton.onclick = function(e) {
        if( document.querySelector(".black-background #edit-button .fa-check") ) {
            if( document.querySelector(".black-background #action-button:not(.hidden) .fa-trash") ) {
                this.parentNode.removeChild(this);
            }
        }
        e.stopPropagation();
        e.preventDefault();
    }

    var lastJoystickValues = [];
    var curTouchIdentifier;
    var moveJoystick = function(e) {
        var keyLeft = parseInt(keyButton.style.left.replace("px",""));
        var keyTop = parseInt(keyButton.style.top.replace("px",""));
        // to calculate the correct position of the analog stick, we need to relavitize it to the background of the analog stick 
        // we get the touch coordinate, but then we need to get the coordinate starting from the top left of the analog background,
        // since the analog background has absolute positioning within a keybutton that also has absolute positioning. So we need the
        // key button's position and the analog backgrounds posistion subtracted from the window touch position to find the position of 
        // the stick within the background.
        // so it goes window > keyButton > analogHolder > analogStick
        var analogHolderStyles = window.getComputedStyle(keyDisplay);
        var analogHolderLeft = parseInt(analogHolderStyles.getPropertyValue("left").replace("px",""));
        var analogHolderTop = parseInt(analogHolderStyles.getPropertyValue("top").replace("px",""));
        
        var stick = keyButton.querySelector(".analog-stick");
        // these two should be the same
        var stickCenterX = (keyDisplay.clientWidth - stick.clientWidth)/2;
        var stickCenterY = (keyDisplay.clientHeight - stick.clientHeight)/2;

        var stickLeft = stickCenterX;
        var stickTop = stickCenterY;

        var maxDistanceTraveled = keyDisplay.clientWidth - stick.clientWidth;
        if( e ) {
            var correctTouch = Array.from(e.touches).filter( (el) => el.identifier == curTouchIdentifier );
            if( !correctTouch.length ) return;
            correctTouch = correctTouch[0];

            var touchCenterX = correctTouch.clientX;// + correctTouch.radiusX;
            var touchCenterY = correctTouch.clientY;// + correctTouch.radiusY;
            stickLeft = touchCenterX - keyLeft - analogHolderLeft - stick.clientWidth/2;
            stickTop = touchCenterY - keyTop - analogHolderTop - stick.clientHeight/2;
            // Get the angle the stick is currently at
            var angleRadians = Math.atan2( stickLeft - stickCenterX, stickTop - stickCenterY);
            // 0 is the bottom, and it goes counter clockwise
            // get the max x coordinate
            var maxY = maxDistanceTraveled*Math.cos(angleRadians);
            // get the max y coordinate
            var maxX = maxDistanceTraveled*Math.sin(angleRadians);
            if( Math.abs(maxX) < Math.abs(stickLeft - stickCenterX) ) {
                stickLeft = maxX + stickCenterX;
            }
            if( Math.abs(maxY) < Math.abs(stickTop - stickCenterY) ) {
                stickTop = maxY + stickCenterY;
            }
        }
        stick.style.left = stickLeft;
        stick.style.top = stickTop;

        var distanceXFromCenter = stickLeft - stickCenterX;
        var distanceYFromCenter = stickTop - stickCenterY;
        var xValueForServer = distanceXFromCenter/maxDistanceTraveled * MAX_JOYSTICK_VALUE;
        var yValueForServer = distanceYFromCenter/maxDistanceTraveled * MAX_JOYSTICK_VALUE;

        // always send the stop event (!e)
        if( !e || !lastJoystickValues.length || screencastAxisMoved(lastJoystickValues[0], xValueForServer) ||
            screencastAxisMoved(lastJoystickValues[1], yValueForServer) ) {
            lastJoystickValues = [xValueForServer, yValueForServer];

            // The right axis are 3 & 4 -- just like when we use AXISCODES to forward the fake controller
            var axisAdder = keyDisplay.innerText.includes("L") ? 0 : 3;
            sendRTCMessage( {"path": "/screencast/gamepad", "body": { "event": { "type": 0x03, "code": 0x00 + axisAdder, "value": xValueForServer }, "id": socket.id, "controllerNum": 0, "counter": screencastCounter, "timestamp": Date.now() } } );
            screencastCounter++;
            sendRTCMessage( {"path": "/screencast/gamepad", "body": { "event": { "type": 0x03, "code": 0x01 + axisAdder, "value": yValueForServer }, "id": socket.id, "controllerNum": 0, "counter": screencastCounter, "timestamp": Date.now() } } );
            screencastCounter++;
        }
    }

    var dragTouchId = null;
    var touchTargets = new Map();
    keyButton.pressedTouches = new Set();
    function setTouchTarget(id, next) {
        var previous = touchTargets.get(id);
        if( previous === next ) return;
        if( previous ) {
            previous.pressedTouches.delete(id);
            if( !previous.pressedTouches.size ) handleKeyButton(previous, false);
            touchTargets.delete(id);
        }
        if( next ) {
            if( !next.pressedTouches.size ) {
                handleKeyButton(next, true);
                vibrateTouchControl();
            }
            next.pressedTouches.add(id);
            touchTargets.set(id, next);
        }
    }
    keyButton.ontouchmove = function(e) {
        for( var touch of e.changedTouches ) {
            if( touch.identifier === dragTouchId ) {
                keyButton.style.left = (touch.clientX - squareButtonSideHalf) + "px";
                keyButton.style.top = (touch.clientY - squareButtonSideHalf) + "px";
                e.preventDefault();
                continue;
            }
            if( !touchTargets.has(touch.identifier) ) continue;
            var element = document.elementFromPoint(touch.clientX, touch.clientY);
            var target = element && element.closest(".key-button");
            // A swipe across the controls shouldn't toggle fast-forward.
            if( target && !target.classList.contains("speed-up") && !target.querySelector(".analog-stick") ) setTouchTarget(touch.identifier, target);
        }
    };
    keyButton.ontouchstart = function(e) {
        if( document.querySelector(".black-background #action-button:not(.hidden) .fa-arrows-alt") ) {
            if( dragTouchId === null ) dragTouchId = e.changedTouches[0].identifier;
            e.preventDefault();
            return;
        }
        if( document.querySelector(".black-background #edit-button .fa-check") ) return;
        if( keyDisplay.classList.contains("analog") ) {
            if( curTouchIdentifier == null ) {
                curTouchIdentifier = e.changedTouches[0].identifier;
                moveJoystick(e);
                window.addEventListener("touchmove", moveJoystick);
                vibrateTouchControl();
            }
        }
        else {
            for( var touch of e.changedTouches ) setTouchTarget(touch.identifier, keyButton);
        }
        e.preventDefault(); // Keep iOS from scrolling the controls away from their touch targets.
    };
    function releaseJoystick() {
        window.removeEventListener("touchmove", moveJoystick);
        curTouchIdentifier = null;
        moveJoystick();
    }
    keyButton.releaseTouches = function() {
        dragTouchId = null;
        for( var id of touchTargets.keys() ) setTouchTarget(id, null);
        if( curTouchIdentifier != null ) releaseJoystick();
    };
    keyButton.ontouchend = keyButton.ontouchcancel = function(e) {
        for( var touch of e.changedTouches ) {
            if( touch.identifier === dragTouchId ) dragTouchId = null;
            setTouchTarget(touch.identifier, null);
            if( touch.identifier === curTouchIdentifier ) releaseJoystick();
        }
    };

    return keyButton;
}

/**
 * Handle a key button press - either make a request to gamepad or buttons.
 * @param {HTMLElement} keyButton - The key button element.
 * @param {boolean} down - True if the key is down, false if up.
 */
function handleKeyButton(keyButton, down) {
    // This modifier changes the next touch on the video, not a host key.
    if( keyButton.classList.contains("right-click") ) {
        keyButton.setAttribute("aria-pressed", String(down));
        return;
    }
    var displayValue = keyButton.querySelector(".key-display").innerText;
    if( displayValue === "Speed Up" ) {
        var background = down && keyButton.closest(".black-background");
        if( background ) requestScreencastSpeed(background.hasAttribute("data-shadow"));
        return;
    }
    // it's a gamepad key
    if( PADCODES[displayValue] ) {
        emitScreencastInput("/screencast/gamepad", { "event": { "type": 0x01, "code": PADCODES[displayValue], "value": down ? 1 : 0 }, "id": socket.id, "controllerNum": 0, "counter": screencastCounter, "timestamp": Date.now() } );
        screencastCounter++;
    }
    // it's a keyboard key
    else {
        emitScreencastInput("/screencast/buttons", { "down": down, "buttons": [KEYCODES[displayValue]], "counter": screencastCounter, "timestamp": Date.now() } );
        screencastCounter++;
    }
}

/**
 * Read the current touch buttons so an in-progress layout can be restored.
 */
function currentKeyConfiguration() {
    var keys = [];
    var keyButtons = document.querySelectorAll(".black-background .key-button");
    var squareButtonSideHalf = (document.querySelector(".black-background #edit-button").clientWidth+KEY_BUTTON_EXTRA)/2;
    for( var i=0; i<keyButtons.length; i++ ) {
        var saveObject = {
            "key": keyButtons[i].querySelector(".key-display").textContent,
            "x": parseFloat(keyButtons[i].style.left) + squareButtonSideHalf,
            "y": parseFloat(keyButtons[i].style.top) + squareButtonSideHalf
        };
        keys.push( saveObject );
    }

    return keys;
}

/**
 * Load the mobile key configuration.
 */
function loadKeyConfiguration(keys) {
    var resolution = window.innerWidth + "x" + window.innerHeight;
    if( !keys ) keys = JSON.parse(window.localStorage.guystationMobileKeyMappings || "{}")[resolution];
    if( !keys ) {
        var curWidth = window.innerWidth;
        var curHeight = window.innerHeight;
        // try to detect landscape mode.
        var mappingToUse = DEFAULT_KEY_MAPPING_PORTRAIT;
        var trueWidth = TRUE_DEFAULT_KEY_MAPPING_WIDTH;
        var trueHeight = TRUE_DEFAULT_KEY_MAPPING_HEIGHT;
        if( curWidth > curHeight ) {
            mappingToUse = DEFAULT_KEY_MAPPING_LANDSCAPE;
            trueWidth = TRUE_DEFAULT_KEY_MAPPING_HEIGHT;
            trueHeight = TRUE_DEFAULT_KEY_MAPPING_WIDTH;
        }

        var widthMultiplier = curWidth/trueWidth;
        var heightMultiplier = curHeight/trueHeight;
        keys = mappingToUse.map(button => ({
            key: button.key,
            x: Math.round(button.x * widthMultiplier),
            y: Math.round(button.y * heightMultiplier)
        }));
    }

    for( var i=0; i<keys.length; i++ ) {
        var keyButton = createKeyButton( keys[i].key, keys[i].x, keys[i].y );
        document.querySelector(".black-background").appendChild(keyButton);
    }
}

/**
 * Create an interactive screencast.
 * @returns {HTMLElement} A video element that can be interacted with.
 */
function createInteractiveScreencast() {
    var video = document.createElement("video");
    video.setAttribute("autoplay", "true");
    video.setAttribute("playsinline", "true");

    video.onclick = function(event) {
        event.preventDefault(); // prevent pausing the video onclick
    };
    video.oncontextmenu = function(event) {
        event.preventDefault();
        return false;
    };
    var audio = document.createElement("audio");
    audio.setAttribute("autoplay", "true");
    var wrapper = document.createElement("div");
    wrapper.classList.add("screencast-wrapper");
    wrapper.appendChild(video);
    wrapper.appendChild(audio);
    function fullscreenChanged(event) {
        var active = document.fullscreenElement || document.webkitFullscreenElement;
        if( usesDesktopScreencastView() && wrapper.closest("#remote-screencast-form") &&
            (active === wrapper || active === video || event.type === "webkitbeginfullscreen") ) {
            rememberScreencastView(!!wrapper.closest("[data-shadow]"), "fullscreen");
        }
        forceRedraw(video);
    }
    wrapper.addEventListener("fullscreenchange", fullscreenChanged);
    wrapper.addEventListener("webkitfullscreenchange", fullscreenChanged);
    wrapper.addEventListener("webkitbeginfullscreen", fullscreenChanged, true);
    return wrapper;
}

// Keep the Browser controller cursor and forwarded pointer input on the same
// picture, excluding letterboxing unless the viewer chose Stretch to Window.
function screencastPictureRect(video) {
    var rect = video.getBoundingClientRect();
    if( !rect.width || !rect.height || !video.videoWidth || !video.videoHeight ) return;
    if( video.closest && video.closest(".screencast-stretched") ) return rect;
    var scale = Math.min(rect.width / video.videoWidth, rect.height / video.videoHeight);
    var width = video.videoWidth * scale, height = video.videoHeight * scale;
    return {left: rect.left + (rect.width - width) / 2, top: rect.top + (rect.height - height) / 2, width, height};
}

/**
 * Send positions directly to the host on the ordered signaling socket.
 * Button transitions carry their own position and supersede any unsent move.
 */
function bindScreencastPointer(video, localCursor) {
    var pendingMove;
    var frame;
    var movesInFlight = 0;
    var heldButtons = new Set();
    var lastPosition;
    var touchId = null, touchButton;
    var wheelRemainderX = 0, wheelRemainderY = 0;
    var buttonNames = ["left", "middle", "right"];
    var cursorTimer;

    // A shared Browser tab has no captured X cursor. Show the viewer's
    // mouse while it moves. A desktop stream already includes its pointer.
    function updateCursor(point) {
        if( !localCursor ) {
            video.style.cursor = point ? "none" : "";
            return;
        }
        clearTimeout(cursorTimer);
        video.style.cursor = point ? "default" : "";
        if( point && !heldButtons.size ) cursorTimer = setTimeout(() => { video.style.cursor = "none"; }, 5000);
    }

    function position(point, clamp) {
        var rect = screencastPictureRect(video);
        if( !rect ) return;
        var x = (point.clientX - rect.left) / rect.width;
        var y = (point.clientY - rect.top) / rect.height;
        if( !clamp && (x < 0 || x > 1 || y < 0 || y > 1) ) return;
        return { xPercent: Math.max(0, Math.min(1, x)), yPercent: Math.max(0, Math.min(1, y)) };
    }

    function scheduleMove() {
        if( frame != null || !pendingMove ) return;
        frame = requestAnimationFrame(function() {
            frame = null;
            var event = pendingMove;
            if( !event ) return;
            var canControl = socket.connected && !document.querySelector(".black-background #edit-button .fa-check");
            var point = canControl && position(event, heldButtons.size > 0);
            if( event.type === "mousemove" ) updateCursor(point);
            if( point && movesInFlight >= MAX_UNACKED_MOUSE_MOVES ) return;
            pendingMove = null;
            if( !point ) return;
            lastPosition = point;
            movesInFlight++;
            emitScreencastInput("/screencast/pointer", point, function() {
                movesInFlight--;
                scheduleMove();
            });
        });
    }

    function move(event) {
        pendingMove = event;
        scheduleMove();
    }

    function buttonEvent(point, button, down) {
        if( !point || !button || down === heldButtons.has(button) ) return;
        pendingMove = null;
        lastPosition = point;
        if( down ) heldButtons.add(button);
        else heldButtons.delete(button);
        if( !socket.connected ) return;
        var message = Object.assign({button: button, down: down}, point);
        var form = video.closest && video.closest("#browser-controls-form");
        if( form ) form.forwardClick(message);
        else emitScreencastInput("/screencast/pointer", message);
    }

    // Use 100 CSS pixels or three text lines per host wheel notch.
    function wheelPixels(delta, mode, pageSize, wheelDelta) {
        if( mode === 1 ) return delta * 100 / 3;
        if( mode === 2 ) return delta * Math.max(100, pageSize);
        // Chrome can report a full legacy tick even for a tiny trackpad movement.
        // Use the native notch count only when the pixel distance agrees.
        var notches = Math.abs(wheelDelta / 120);
        if( notches && Math.round(Math.abs(delta) / 100) === notches ) return Math.sign(delta) * notches * 100;
        return delta;
    }

    function wheel(event) {
        if( !socket.connected || document.querySelector(".black-background #edit-button .fa-check") ) return;
        var point = position(event);
        if( !point ) return;
        event.preventDefault();
        event.stopPropagation();
        var mode = event.deltaMode;
        wheelRemainderX += wheelPixels(event.deltaX, mode, video.clientWidth, event.wheelDeltaX);
        wheelRemainderY += wheelPixels(event.deltaY, mode, video.clientHeight, event.wheelDeltaY);
        var stepsX = Math.trunc(wheelRemainderX / 100), stepsY = Math.trunc(wheelRemainderY / 100);
        if( !stepsX && !stepsY ) return;
        wheelRemainderX -= stepsX * 100;
        wheelRemainderY -= stepsY * 100;
        pendingMove = null;
        lastPosition = point;
        emitScreencastInput("/screencast/pointer", Object.assign({
            wheelX: Math.max(-8, Math.min(8, stepsX)),
            wheelY: Math.max(-8, Math.min(8, stepsY))
        }, point));
    }

    video.addEventListener("wheel", wheel, { passive: false });
    video.onmousemove = move;
    video.onmousedown = function(event) {
        if( document.querySelector(".black-background #edit-button .fa-check") ) return;
        if( document.activeElement ) document.activeElement.blur();
        var point = position(event);
        buttonEvent(point, buttonNames[event.button], true);
        updateCursor(socket.connected && point);
        event.preventDefault();
    };
    function mouseUp(event) {
        if( heldButtons.has(buttonNames[event.button]) ) {
            buttonEvent(position(event, true) || lastPosition, buttonNames[event.button], false);
            if( localCursor ) updateCursor(socket.connected && position(event));
        }
    }
    function releaseButtons() {
        heldButtons.forEach(function(button) { buttonEvent(lastPosition, button, false); });
        pendingMove = null;
        wheelRemainderX = wheelRemainderY = 0;
        updateCursor(null);
        touchId = null;
    }
    window.addEventListener("mouseup", mouseUp, true);
    window.addEventListener("blur", releaseButtons);

    // Follow the finger that started the drag while other fingers operate virtual controls.
    video.ontouchstart = function(event) {
        if( touchId !== null || document.querySelector(".black-background #edit-button .fa-check") ) return;
        var touch = event.changedTouches[0];
        var point = position(touch);
        if( !point ) return;
        if( document.activeElement ) document.activeElement.blur();
        touchId = touch.identifier;
        // Keep the same mouse button for the whole drag even if the
        // modifier finger lifts before the finger on the picture.
        var controls = video.closest && video.closest(".black-background");
        touchButton = controls && controls.querySelector('.right-click[aria-pressed="true"]') ? "right" : "left";
        buttonEvent(point, touchButton, true);
        event.preventDefault();
    };
    video.ontouchmove = video.ontouchend = video.ontouchcancel = function(event) {
        for( var i = 0; i < event.changedTouches.length; i++ ) {
            var touch = event.changedTouches[i];
            if( touch.identifier !== touchId ) continue;
            if( event.type === "touchmove" ) move(touch);
            else {
                buttonEvent(position(touch, true) || lastPosition, touchButton, false);
                touchId = null;
            }
            event.preventDefault();
            break;
        }
    };
    return function() {
        releaseButtons();
        cancelAnimationFrame(frame);
        window.removeEventListener("mouseup", mouseUp, true);
        window.removeEventListener("blur", releaseButtons);
        video.removeEventListener("wheel", wheel);
        video.onmousemove = video.onmousedown = null;
        video.ontouchstart = video.ontouchmove = video.ontouchend = video.ontouchcancel = null;
    };
}

function clearMessageDisplay(through) {
    if (!Number.isSafeInteger(through)) return;
    clearedMessageId = Math.max(clearedMessageId, through);
    messages = messages.filter(item => item.id > clearedMessageId);
    messagesHaveEarlier = false;
    document.querySelectorAll(".toast .message").forEach(row => {
        if (Number(row.dataset.messageId) <= clearedMessageId) row.remove();
    });
    updateMessages();
}

function receiveMessagePage(result) {
    const incoming = result.messages.filter(item => item.id > clearedMessageId);
    if (result.messages.length && !incoming.length) return; // An old poll completed after Clear History.
    const box = document.querySelector("#messaging-box");
    const latest = messages.length ? messages[messages.length - 1].id : 0;
    const overlap = incoming.length && box ? messages.findIndex(item => item.id === incoming[0].id) : -1;
    if (overlap > 0) {
        // Preserve earlier pages while reading, even as new messages arrive.
        messages = messages.slice(0, overlap).concat(incoming);
    } else {
        messages = incoming;
        messagesHaveEarlier = !!result.hasEarlier;
    }
    if (box) updateMessages(box);
    else if (fetchedMessages) {
        const rows = document.createDocumentFragment();
        for (const item of incoming.slice().reverse()) {
            if (item.id > latest && item.user.id !== localStorage.guystationMessagingId) rows.appendChild(createMessageRow(item));
        }
        if (rows.childElementCount) createToast(rows);
    }
}

function earlierMessages(box, button) {
    const before = messages[0].id;
    button.disabled = true;
    makeRequest("GET", "/message", {omitSystems: true, before}, text => {
        if (!box.isConnected || !messages.length || messages[0].id !== before) return;
        const result = JSON.parse(text);
        const height = box.scrollHeight, position = box.scrollTop;
        messagesHaveEarlier = !!result.hasEarlier;
        messages = result.messages.concat(messages);
        updateMessages(box);
        box.scrollTop = position + box.scrollHeight - height;
    }, () => {
        button.disabled = false;
        createToast("Couldn’t load earlier messages.");
    });
}

function addClearHistory(form) {
    const actions = form.querySelector(".message-actions");
    const ask = createButton("Clear History", () => {
        prompt.hidden = false;
        actions.hidden = true;
        cancel.focus({preventScroll: true});
        prompt.scrollIntoView({block: "nearest"});
    });
    ask.id = "clear-message-history";
    ask.disabled = !messages.length;
    actions.prepend(ask);
    const prompt = document.createElement("div");
    prompt.className = "message-confirm";
    prompt.hidden = true;
    const reset = () => {
        prompt.hidden = true;
        actions.hidden = false;
        cancel.disabled = confirm.disabled = false;
    };
    const cancel = createButton("Cancel", reset);
    const confirm = createButton("Clear History", async () => {
        cancel.disabled = confirm.disabled = true;
        try {
            const response = await fetch("/message", {method: "DELETE", headers: {"X-GuyStation-Clear": "history"}});
            if (!response.ok) throw new Error();
            clearMessageDisplay((await response.json()).through);
        } catch (_) { createToast("Couldn’t clear chat history."); }
        finally { reset(); }
    });
    confirm.id = "confirm-clear-history";
    prompt.append("Delete all messages and shared files for everyone?", cancel, confirm);
    form.appendChild(prompt);
}

/**
 * Display messaging.
 */
function displayMessaging() {
    var form = document.createElement("div");
    form.setAttribute("id", "messaging-form");
    var header = document.createElement("div");
    header.className = "messages-heading";
    header.appendChild(createFormTitle("Messages"));
    var cast = createButton("Cast", function() { window.screenMirror.open(); });
    cast.id = "cast-screen";
    cast.prepend(document.getElementById("cast-icon").content.cloneNode(true));
    header.appendChild(cast);
    if( window.walkie ) header.appendChild(window.walkie.button());
    form.appendChild(header);

    var messagingBox = document.createElement("div");
    messagingBox.setAttribute("id", "messaging-box");
    updateMessages( messagingBox );
    form.appendChild(messagingBox);

    var userId = window.localStorage.guystationMessagingId ? window.localStorage.guystationMessagingId : Math.random().toString(36).substr(2, 9);
    window.localStorage.guystationMessagingId = userId;
    if ( swRegistration && swRegistration.active ) {
        swRegistration.active.postMessage( JSON.stringify( {id: userId}) );
    }
    const sender = window.playerProfiles.sender();
    const usernameInput = createInput("", "username-input", "Name");
    const alias = usernameInput.querySelector("input");
    alias.placeholder = sender.name;
    alias.autocomplete = "off";
    alias.maxLength = 32;
    alias.title = "Use a temporary name until you close Messages";
    usernameInput.firstElementChild.prepend(messageAvatar(sender.icon));
    form.appendChild( usernameInput );
    addMessageComposer(form, alias, userId);
    addClearHistory(form);

    launchModal( form );
    window.screenMirror.updateButtons(cast);
    messagingBox.scrollTop = messagingBox.scrollHeight;

    registerNotification();
}

function messageFileLabel(file) {
    const units = ["B", "KiB", "MiB", "GiB", "TiB"];
    let size = file.size, unit = 0;
    while (size >= 1024 && unit < units.length - 1) {
        size /= 1024;
        unit++;
    }
    return file.name + " (" + (unit < 2 ? Math.ceil(size) : size.toFixed(1)) + " " + units[unit] + ")";
}

function addMessageComposer(form, alias, userId) {
    const contentInput = createInput("", "content-input", "Message");
    const field = contentInput.querySelector("input");
    const picker = document.createElement("input");
    picker.type = "file";
    picker.hidden = true;
    picker.id = "message-file";
    const selection = document.createElement("div");
    selection.id = "message-selection";
    selection.setAttribute("aria-live", "polite");
    const actions = document.createElement("div");
    actions.className = "message-actions";
    let upload;
    const attach = createButton("Attach File", () => {
        if (upload) return upload.abort();
        if (!picker.files.length) return picker.click();
        picker.value = "";
        update();
    });
    attach.id = "attach-message-file";
    const send = createButton("Send", () => {
        if (upload || (!field.value && !picker.files.length)) return;
        const content = field.value;
        const user = {id: userId, name: alias.value.trim()};
        if (picker.files.length) return sendFile(picker.files[0], content, user);
        makeRequest("POST", "/message", {omitSystems: true, message: {content, user}}, null, () => {
            if (!field.value) {
                field.value = content;
                field.dispatchEvent(new Event("input"));
            }
            createToast("Couldn’t send the message. Check your player and connection.");
        });
        field.value = "";
        field.dispatchEvent(new Event("input"));
    });
    send.id = "send-message";
    actions.append(attach, send);
    form.append(contentInput, picker, selection, actions);

    function update() {
        const file = picker.files[0];
        selection.hidden = !file;
        selection.textContent = file ? messageFileLabel(file) : "";
        attach.textContent = upload ? "Cancel Upload" : file ? "Remove File" : "Attach File";
        actions.classList.toggle("sending-file", !!upload);
        field.disabled = alias.disabled = !!upload;
        send.disabled = !!upload || (!field.value && !file);
        send.classList.toggle("inactive", send.disabled && !upload);
        send.classList.toggle("uploading", !!upload);
        if (!upload) {
            send.textContent = "Send";
            send.style.removeProperty("--upload-progress");
        }
    }
    picker.onchange = update;
    field.oninput = field.onchange = update;
    update();

    async function sendFile(file, content, user) {
        const chunkSize = 8 * 1024 * 1024;
        const failure = "Couldn’t send the file. Check your connection and try again.";
        let path, xhr, cancelled = false, offset = 0;
        upload = {abort() {
            cancelled = true;
            // Let the initial request return its ID so we can discard it.
            if (path) xhr.abort();
        }};
        update();
        send.textContent = "0%";

        function post(url, body, expectedStatus) {
            return new Promise((resolve, reject) => {
                xhr = new XMLHttpRequest();
                xhr.open("POST", url);
                xhr.setRequestHeader("X-GuyStation-Upload", "message");
                xhr.setRequestHeader("Content-Type", path ? "application/octet-stream" : "application/json");
                xhr.responseType = "json";
                if (!path) xhr.timeout = 30000;
                else xhr.upload.onprogress = event => {
                    if (!file.size) return;
                    const progress = Math.min(99, Math.floor((offset + event.loaded) / file.size * 100)) + "%";
                    send.style.setProperty("--upload-progress", progress);
                    send.textContent = progress;
                };
                xhr.onloadend = () => {
                    if (xhr.status === expectedStatus) resolve(xhr.response);
                    else reject(new Error(xhr.response && xhr.response.message || failure));
                };
                xhr.send(body);
            });
        }

        try {
            const metadata = {userId: user.id, name: user.name, content, playerId: window.playerProfiles.id(),
                playerDevice: window.playerProfiles.device() || undefined, filename: file.name, size: file.size};
            const start = await post("/message-file", JSON.stringify(metadata), 201);
            if (!start || !/^[a-f0-9]{32}$/.test(start.id)) throw new Error(failure);
            path = "/message-file/" + start.id;
            if (cancelled) throw new Error(failure);
            // One slice at a time bounds memory use and works through upload
            // proxies. An empty file still needs one request to publish it.
            do {
                const end = Math.min(offset + chunkSize, file.size);
                const result = await post(path + "?offset=" + offset, file.slice(offset, end), end === file.size ? 201 : 200);
                if (end < file.size && (!result || !result.ok)) throw new Error(failure);
                offset = end;
            } while (offset < file.size);
            picker.value = field.value = "";
        } catch (error) {
            if (path) fetch(path, {method: "DELETE", headers: {"X-GuyStation-Upload": "message"}, keepalive: true}).catch(() => {});
            if (!cancelled) createToast(error.message || failure);
        } finally {
            upload = null;
            update();
        }
    }
}

function messageAvatar(icon) {
    const avatar = document.createElement("span");
    avatar.className = "message-avatar";
    avatar.setAttribute("aria-hidden", "true");
    window.playerProfiles.showIcon(avatar, icon);
    return avatar;
}

// Captions from the share sheet can include a title and punctuation around a link.
function* webLinks(text) {
    const links = /(^|[\s([{"'<>])((?:https?:\/\/|www\.)[^\s<>"']+|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\b(?::\d+)?(?:[/?#][^\s<>"']*)?)/gi;
    let match;
    while ((match = links.exec(text))) {
        const start = match.index + match[1].length;
        let label = match[2].replace(/[.,;:!?…]+$/, "");
        for (const [left, right] of [["(", ")"], ["[", "]"], ["{", "}"]]) {
            let extra = label.split(right).length - label.split(left).length;
            while (extra-- > 0 && label.endsWith(right)) label = label.slice(0, -1);
        }
        let url;
        try { url = new URL(/^https?:\/\//i.test(label) ? label : "https://" + label); }
        catch (_) { continue; }
        if (!url.hostname || url.username || url.password || !/^https?:$/.test(url.protocol)) continue;
        yield {start, label, url};
    }
}

// Use the same text-only rendering for chat and notifications. Only the
// parsed web address becomes an anchor, never markup from a message.
function createMessageRow(message) {
    const row = document.createElement("div");
    row.className = "message";
    row.dataset.messageId = message.id;
    row.appendChild(messageAvatar(message.user.icon));
    const body = document.createElement("span");
    row.appendChild(body);
    const name = document.createElement("span");
    name.className = "message-name";
    name.textContent = message.user.name + ": ";
    body.appendChild(name);
    const text = String(message.content);
    let offset = 0;
    for( const {start, label, url} of webLinks(text) ) {
        const link = document.createElement("a");
        link.textContent = label;
        link.href = url.href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        body.append(text.slice(offset, start), link);
        offset = start + label.length;
    }
    body.append(text.slice(offset));
    if (message.file && /^[a-f0-9]{32}$/.test(message.file.id)) {
        const link = document.createElement("a");
        link.className = "message-file";
        link.href = "/message-file/" + message.file.id;
        link.download = message.file.name;
        link.textContent = "↓ " + messageFileLabel(message.file);
        if (text) body.appendChild(document.createElement("br"));
        body.appendChild(link);
    }
    return row;
}

/**
 * Update the message display.
 * @param {HTMLElement} messagingBox - The element to put the messages in.
 */
function updateMessages( messagingBox ) {
    if ( !messagingBox ) messagingBox = document.querySelector("#messaging-box");
    if ( !messagingBox ) return;

    var scrollToBottom = false;
    if( messagingBox.scrollHeight - messagingBox.scrollTop <= messagingBox.clientHeight + 1 ) {
        scrollToBottom = true;
    }

    const clear = messagingBox.parentElement && messagingBox.parentElement.querySelector("#clear-message-history");
    if (clear) clear.disabled = !messages.length;
    const rows = document.createDocumentFragment();
    if (messagesHaveEarlier && messages.length) {
        const earlier = createButton("Earlier Messages", () => earlierMessages(messagingBox, earlier));
        earlier.id = "earlier-messages";
        rows.appendChild(earlier);
    }
    for (const message of messages) rows.appendChild(createMessageRow(message));
    messagingBox.replaceChildren(rows);

    if( scrollToBottom ) messagingBox.scrollTop = messagingBox.scrollHeight;
}

/**
 * Ask for permission to send notifications.
 */
function registerNotification() {
    if( window.Notification && Notification.requestPermission && Notification.permission === "default" ) {
        Promise.resolve(Notification.requestPermission()).catch(() => {});
    }
}

function isBookshelfView() {
    return !window.localStorage || window.localStorage.guystationMenuView !== "classic";
}

function requireManualQuitBeforeSwitching() {
    return window.localStorage.guystationRequireManualQuit === "true";
}

function shadowModeEnabled() {
    return !isServer && window.localStorage.guystationShadowMode === "true";
}

function screensaverIdleMinutes() {
    var saved = window.localStorage && window.localStorage.guystationScreensaverMinutes;
    return SCREENSAVER_MINUTES.includes(saved) ? Number(saved) : 5;
}

function updateShadowLocks(locks, oldQuitId) {
    shadowLaunchLocks = locks;
    // A refreshed menu can load the new JS while a pre-update server still
    // has one game running. Keep Power → Quit usable until it can restart.
    if( oldQuitId || (shadowGames[0] && shadowGames[0].legacy) ) {
        updateShadowGames(oldQuitId ? [{quitId: oldQuitId, legacy: true, game: "Shadow Launch", parents: []}] : []);
    }
}

function updateShadowGames(games) {
    shadowGames = games;
    if( shadowViewer && shadowViewer.updateGames ) shadowViewer.updateGames();
    if( shadowSession && shadowSession.quitId && !shadowViewer && !games.some(item => item.quitId === shadowSession.quitId) ) {
        rememberShadowSession(null);
    }
    renderShadowGame();
    updateShadowLaunchButton(document.querySelector(".system.selected .game.selected:not([data-status])"));
    if( !isBookshelfView() ) setMarquee();
    refreshRunningGames();
}

function updateTVGame(response) {
    if( !("tvGame" in response) ) return;
    var previous = tvGame;
    tvGame = response.tvGame;
    if( !tvGame && !previous ) return;
    if( previous && tvGame && previous.tvSessionId === tvGame.tvSessionId && previous.paused === tvGame.paused ) return;
    refreshRunningGames();
}

function refreshRunningGames() {
    updateHomeStopButtons();
    var form = document.querySelector(".modal #power-options-form");
    if( form ) updatePowerRunningGames(form);
    var manager = document.querySelector(".modal #shadow-games-form");
    if( manager ) renderRunningGames(manager);
}

// A Quit All confirmation must never stop replacement games.
function shadowQuitKey() {
    return shadowGames.map(game => game.quitId).sort().join(",");
}

function confirmQuitAllShadows() {
    var ids = shadowGames.map(game => game.quitId);
    if( !ids.length ) return;
    var key = shadowQuitKey();
    var what = ids.length === 1 ? menuGameTitle(shadowGameEntry(shadowGames[0])) : "all " + ids.length + " Shadow games";
    var list;
    if( ids.length > 1 ) {
        list = document.createElement("ul");
        list.className = "shadow-quit-list";
        for( var game of shadowGames ) {
            var item = document.createElement("li");
            item.textContent = menuGameTitle(shadowGameEntry(game));
            var path = document.createElement("small");
            path.textContent = [shelfNames[game.system] || game.system, ...game.parents].join(" › ");
            item.appendChild(path);
            list.appendChild(item);
        }
    }
    displayConfirm("Quit " + what + " for everyone?", function() {
        closeModal();
        if( !socket || !socket.connected ) return alertError("Waiting for a connection to GuyStation");
        if( key !== shadowQuitKey() ) return alertError("The Shadow games changed. Check Power Options.");
        var timer = setTimeout(function() {
            timer = null;
            alertError("Could not confirm quit. Check Power Options.");
        }, 20000);
        var legacy = shadowGames[0].legacy;
        socket.emit(legacy ? "shadow-quit" : "shadow-quit-all", legacy ? {quitId: ids[0]} : {quitIds: ids}, function(reply) {
            if( !timer ) return;
            clearTimeout(timer);
            if( !reply || !reply.ok ) return alertError(reply && reply.error || "Could not quit all Shadow games");
            if( shadowSession && ids.includes(shadowSession.quitId) ) rememberShadowSession(null);
            createToast("All Shadow games ended");
        });
    }, closeModal, list);
}

function updatePowerRunningGames(form) {
    var button = form.querySelector("#manage-shadows");
    if( !tvGame && !shadowGames.length && !runningLocalGames().length ) {
        if( button ) button.remove();
        return;
    }
    if( button ) return;
    button = createButton("Running Management", displayRunningGames);
    button.id = "manage-shadows";
    form.insertBefore(button, form.querySelector("#open-settings"));
}

function runningLocalGames() {
    return window.deviceLaunch && window.deviceLaunch.running ? window.deviceLaunch.running() : [];
}

function canResumeManagedShadow(game) {
    // A ready worker may still be waiting for its owner's first video frame.
    // Only skip the takeover prompt after the owner explicitly left the game.
    return game.sessionId && game.ready && game.paused && !game.playing;
}

function displayRunningGames() {
    var form = document.createElement("div");
    form.id = "shadow-games-form";
    form.appendChild(createFormTitle("Running Management"));
    var list = document.createElement("ul");
    list.className = "shadow-quit-list";
    form.appendChild(list);
    var all = createButton("Quit All Shadow Games", confirmQuitAllShadows);
    all.id = "quit-shadow-game";
    form.appendChild(all);
    launchModal(form);
    renderRunningGames(form);
    // Another screen may have launched a game since the last catalog poll.
    var requestedHash = systemsDictHash;
    makeRequest("GET", "/data", {nonessential: true}, function(text) {
        if( form.closest(".modal") && !makingRequest ) refreshMenuCatalog(text, requestedHash);
    });
}

function renderRunningGames(form) {
    var list = form.querySelector("ul");
    var focused = document.activeElement && document.activeElement.dataset;
    list.replaceChildren();
    form.querySelector("#quit-shadow-game").hidden = !shadowGames.length;
    var games = [...shadowGames, ...runningLocalGames()];
    if( tvGame ) games.unshift(tvGame);
    if( !games.length ) list.textContent = "No games are running.";
    for( let game of games ) {
        let tv = !!game.tvSessionId;
        let local = !!game.localId;
        let id = game.tvSessionId || game.localId || game.quitId;
        let title = tv ? menuGameTitle(game) || shelfNames[game.system] || game.system : menuGameTitle(shadowGameEntry(game));
        var item = document.createElement("li");
        var name = document.createElement("span");
        name.textContent = title;
        var detail = document.createElement("small");
        var state = (tv || local ? !game.paused : game.playing) ? "Playing" : game.ready === false ? "Starting" : "Paused";
        var system = game.game && (shelfNames[game.system] || game.system);
        let device = tv ? "GuyStation" : local ? game.deviceName : "Shadow";
        detail.textContent = [device, system, ...game.parents, state].filter(Boolean).join(" › ");
        name.appendChild(detail);
        let action = canResumeManagedShadow(game) ? "Resume" : "Open";
        var open = createButton(action, () => {
            if( tv ) {
                if( !tvGame || tvGame.tvSessionId !== id ) return alertError("The game on GuyStation changed.");
                closeModal(true);
                return launchGame(game.system, game.game, game.parents, null, !isServer, null, undefined, {tvSessionId: id});
            }
            // The list can change while the user clicks. Never fall back to
            // the selected cover or the last session on this device.
            const current = shadowGames.find(entry => entry.quitId === game.quitId && entry.sessionId === game.sessionId);
            if( !current ) return alertError("This Shadow game changed. Choose it again.");
            if( !socket || !socket.connected ) return alertError("Waiting for a connection to GuyStation");
            closeModal(true);
            openShadowLaunch(null, true, {managedGame: current});
        });
        open.dataset.openId = id;
        open.setAttribute("aria-label", action + " " + title + (tv ? " on " + device : " in Shadow"));
        open.hidden = !tv && !game.sessionId;
        var quit = createButton("Quit", () => {
            if( local ) return displayConfirm("Quit " + title + " on " + device + "?", async function() {
                closeModal(true);
                await window.deviceLaunch.quitLocal(game);
                if( !makingRequest && !document.querySelector(".modal") ) displayRunningGames();
            }, displayRunningGames);
            if( !tv ) return confirmQuitShadow(game);
            displayConfirm("Quit " + title + " on GuyStation for everyone?", function() {
                displayRunningGames();
                if( !tvGame || tvGame.tvSessionId !== id ) return alertError("The game on GuyStation changed.");
                quitGame(false, id);
            }, displayRunningGames);
        });
        quit.dataset.quitId = id;
        quit.setAttribute("aria-label", "Quit " + title + (tv || local ? " on " + device : " in Shadow"));
        item.append(name, open, quit);
        list.appendChild(item);
        if( focused && id === focused.openId ) open.focus({preventScroll: true});
        if( focused && id === focused.quitId ) quit.focus({preventScroll: true});
    }
    if( window.padNavigation ) window.padNavigation.changed();
}

function confirmQuitShadow(game) {
    var name = menuGameTitle(shadowGameEntry(game));
    displayConfirm("Quit " + name + " for everyone?", function() {
        displayRunningGames();
        if( !socket || !socket.connected ) return alertError("Waiting for a connection to GuyStation");
        if( !shadowGames.some(item => item.quitId === game.quitId) ) return alertError("That Shadow game ended.");
        socket.timeout(20000).emit("shadow-quit", {quitId: game.quitId}, function(error, reply) {
            if( error || !reply || !reply.ok ) return alertError(reply && reply.error || "Could not confirm quit.");
            if( shadowSession && shadowSession.quitId === game.quitId ) rememberShadowSession(null);
            createToast(name + " ended");
        });
    }, displayRunningGames);
}

async function toggleLocalFullscreen(form) {
    try {
        if( document.fullscreenElement || document.webkitFullscreenElement ) {
            await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
        } else {
            const fullscreen = window.matchMedia("(display-mode: fullscreen)").matches;
            if( typeof window.guystationSetMenuFullscreen === "function" ) {
                await window.guystationSetMenuFullscreen(!fullscreen);
            } else if( fullscreen ) {
                return createToast("Use F11 or your browser’s fullscreen control to exit.");
            } else {
                const page = document.documentElement;
                const enter = page.requestFullscreen || page.webkitRequestFullscreen;
                if( !enter ) return createToast("This browser doesn’t support page fullscreen.");
                // The browser requires this call directly inside the click.
                await enter.call(page);
            }
        }
        if( form.closest(".modal") ) closeModal();
    } catch(err) {
        createToast("Click or tap the fullscreen button directly to change fullscreen.");
    }
}

/**
 * Display power options for this window, another browser or the station.
 */
function displayPowerOptions() {
    const form = createMenuForm("power-options-form", "Power Options");
    const picker = createMenu(null, [], "power-device", "Device");
    const select = picker.querySelector("select");
    form.appendChild(picker);
    if( window.screenMirror && screenMirror.identify ) form.appendChild(screenMirror.identify(document.createElement("small")));

    const fullscreen = createButton("", toggle);
    fullscreen.id = "menu-fullscreen";
    const restart = createButton("Restart GuyStation", restartDevice);
    restart.id = "restart-guystation";
    const update = createButton("Update GuyStation", () => stationAction("update"));
    update.id = "update-guystation";
    update.disabled = true;
    const reboot = createButton("Reboot Machine", () => stationAction("reboot"));
    reboot.id = "reboot-machine";
    const settings = createButton("Settings", displaySettings);
    settings.id = "open-settings";
    form.append(fullscreen, restart, settings);
    updatePowerRunningGames(form);

    const screenMode = matchMedia("(display-mode: fullscreen)");
    let devices = [], stationFullscreen, stationReported, checkedUpdates = false, pending = false, query = 0;
    const station = () => select.value === "server";
    const local = () => select.value === "self" || (isServer && station());
    const remote = () => devices.find(device => device.id === select.value);
    function render() {
        const target = remote();
        const state = local() ? !!(document.fullscreenElement || document.webkitFullscreenElement || screenMode.matches) :
            station() ? stationFullscreen : target && target.fullscreen;
        fullscreen.textContent = state === null ? "Retry Fullscreen" :
            state === undefined ? "Fullscreen" : state ? "Exit Fullscreen" : "Enter Fullscreen";
        fullscreen.disabled = pending || !select.value || state === undefined;
        restart.disabled = pending || !select.value;
        if( station() ) {
            if( !update.parentNode ) restart.after(update, reboot);
            if( !checkedUpdates ) {
                checkedUpdates = true;
                makeRequest("GET", "/system/has-updates", [], text => {
                    update.disabled = !JSON.parse(text).hasUpdates;
                });
            }
        } else {
            update.remove();
            reboot.remove();
        }
    }
    function populate(screens) {
        devices = screens.filter(screen => !screen.self && !screen.tv);
        const server = screens.find(screen => screen.tv);
        const changed = server && stationReported !== undefined && server.fullscreen !== stationReported;
        stationReported = server && server.fullscreen;
        const before = select.options.length ? select.value : isServer ? "server" : "self";
        const stationName = isServer ? "GuyStation (This Device)" : server && server.name || "GuyStation";
        const options = [new Option(stationName, "server")];
        if( !isServer ) options.unshift(new Option("This Device", "self"));
        for( const device of devices ) options.push(new Option(device.name, device.id));
        // Never direct a pending restart to another screen after a disconnect.
        const available = options.some(option => option.value === before);
        if( !available ) {
            options.unshift(new Option("Choose a Device", ""));
            options[0].disabled = true;
        }
        if( options.length !== select.options.length || options.some((option, i) =>
            option.value !== select.options[i].value || option.text !== select.options[i].text) ) {
            select.replaceChildren(...options);
            select.value = available ? before : "";
        }
        if( changed && station() && !isServer && stationFullscreen !== undefined ) queryStation(null);
        else render();
    }
    function queryStation(value) {
        const request = ++query;
        stationFullscreen = undefined;
        render();
        const done = state => {
            if( query !== request ) return;
            query++;
            clearTimeout(timer);
            stationFullscreen = typeof state === "boolean" ? state : null;
            if( !station() || !form.closest(".modal") ) return;
            render();
            if( value !== null ) {
                if( state === value ) closeModal();
                else alertError("Couldn’t change fullscreen on GuyStation.");
            }
        };
        const timer = setTimeout(() => done(null), 5000);
        if( socket && socket.connected ) socket.emit("menu-fullscreen", value, done);
        else done(null);
    }
    select.onchange = () => {
        if( station() && !isServer ) queryStation(null);
        else render();
    };
    async function send(id, action) {
        const result = await window.deviceLaunch.power(id, action);
        const messages = {
            gesture: "Tap Enter Fullscreen on the other device.",
            unsupported: "Use that browser’s fullscreen control.",
            unavailable: "That device disconnected.",
            unconfirmed: "Couldn’t confirm the change. Check the other device."
        };
        if( result !== "done" ) createToast(messages[result] || "Couldn’t change that screen.");
        return result === "done" || result === "gesture";
    }
    async function toggle() {
        if( fullscreen.disabled ) return;
        if( local() ) return toggleLocalFullscreen(form);
        if( station() ) return queryStation(stationFullscreen === null ? null : !stationFullscreen);
        const device = remote();
        if( !device || pending ) return;
        pending = true;
        render();
        const success = await send(device.id, device.fullscreen ? "exit" : "enter");
        pending = false;
        if( success && form.closest(".modal") && select.value === device.id ) closeModal();
        else render();
    }
    function restartDevice() {
        if( station() ) return stationAction("restart");
        if( local() ) return window.location.reload();
        const device = remote();
        if( !device ) return;
        displayConfirm("Reload GuyStation on " + device.name + "?", () => {
            closeModal();
            send(device.id, "refresh");
        }, closeModal);
    }
    function stationAction(action) {
        if( makingRequest || !station() ) return;
        displayConfirm("Are you sure you want to " + action + " GuyStation?", () => {
            startRequest();
            didRestart = action !== "update";
            makeRequest("GET", "/system/" + action, [], action === "update" ? () => {
                createToast("Please restart GuyStation to apply updates");
                endRequest();
                closeModal();
            } : null, text => {
                let message;
                try { message = JSON.parse(text).message; } catch(err) {}
                createToast(message || (action === "update" ? "Couldn’t update GuyStation." :
                    "Lost connection while waiting for GuyStation to " + action + "."));
                endRequest();
            });
        }, closeModal);
    }
    // Controller Back remounts the same form with its selection intact.
    form.onModalOpen = () => {
        populate(devices);
        const stop = window.deviceLaunch && deviceLaunch.watchPower && deviceLaunch.watchPower(populate);
        if( screenMode.addEventListener ) screenMode.addEventListener("change", render);
        else if( screenMode.addListener ) screenMode.addListener(render);
        document.addEventListener("fullscreenchange", render);
        document.addEventListener("webkitfullscreenchange", render);
        select.onchange();
        return () => {
            query++;
            if( stop ) stop();
            if( screenMode.removeEventListener ) screenMode.removeEventListener("change", render);
            else if( screenMode.removeListener ) screenMode.removeListener(render);
            document.removeEventListener("fullscreenchange", render);
            document.removeEventListener("webkitfullscreenchange", render);
        };
    };
    launchModal(form);
}

// Reflect a save in another tab while preserving edits in an open dialog.
function syncSettingsCheckbox(id, saved) {
    var checkbox = document.querySelector(".modal #" + id);
    if( !checkbox ) return;
    if( checkbox.checked === checkbox.defaultChecked ) checkbox.checked = saved;
    checkbox.defaultChecked = saved;
}

function syncTvWakeSettings(form) {
    if( !window.tvRemotes ) return;
    var all = window.tvRemotes.list().filter(remote => remote.type !== "media");
    var remotes = all.filter(window.tvRemotes.canWake);
    var saved = window.localStorage.guystationWakeRemote;
    if( !remotes.some(remote => remote.id === saved) ) saved = "";
    if( saved !== tvWake.id ) tvWake = {id: saved, buttons: [], next: 0, pending: false};
    var powerOff = window.localStorage.guystationPowerOffRemote;
    if( !all.some(remote => remote.id === powerOff) ) powerOff = "";
    if( powerOff !== tvPowerOff.id ) tvPowerOff = {id: powerOff, pads: new Set()};
    form = form || document.querySelector(".modal #settings-form");
    if( !form ) return;
    syncTvRemoteSelect(form.querySelector("#wake-tv-remote"), remotes, saved, all.length);
    syncTvRemoteSelect(form.querySelector("#power-off-tv-remote"), all, powerOff, all.length);
}

function syncTvRemoteSelect(select, remotes, saved, hasRemotes) {
    var edited = select.dataset.savedValue !== undefined && select.value !== select.dataset.savedValue;
    var value = edited ? select.value : saved;
    select.options.length = 0;
    var hint = hasRemotes ? "Set up wake in Remotes" : "Add a TV in Remotes";
    select.add(new Option(remotes.length ? "Off" : hint, ""));
    for( var remote of remotes ) {
        var duplicate = remotes.some(other => other.id !== remote.id && other.name === remote.name);
        select.add(new Option(duplicate ? remote.name + " (" + remote.ip + ")" : remote.name, remote.id));
    }
    select.disabled = !remotes.length;
    select.value = remotes.some(remote => remote.id === value) ? value : saved;
    select.dataset.savedValue = saved;
}

function displaySettings() {
    var form = createMenuForm("settings-form", "Settings");
    form.appendChild(document.createElement("h3")).textContent = "Browser";
    var classicView = createInput(!isBookshelfView(), "classic-view", "Classic View", "checkbox");
    var classicInput = classicView.querySelector("input");
    form.appendChild(classicView);
    var hapticsInput;
    if( !isServer && isTouch() ) {
        var haptics = createTouchHapticsOption("touch-haptics", false);
        hapticsInput = haptics.querySelector("input");
        form.appendChild(haptics);
    }
    var manualQuit = createInput(requireManualQuitBeforeSwitching(), "require-manual-quit", "Require Quit", "checkbox");
    var manualQuitInput = manualQuit.querySelector("input");
    form.appendChild(manualQuit);
    var remoteInput, shadowInput, speedOverlayInput;
    if( !isServer ) {
        var remoteMode = createInput(window.localStorage.guystationRemoteMode === "true", "remote-mode-checkbox", "Remote Mode", "checkbox");
        remoteInput = remoteMode.querySelector("input");
        form.appendChild(remoteMode);
        var shadowMode = createInput(shadowModeEnabled(), "shadow-mode", "Shadow Mode", "checkbox");
        shadowInput = shadowMode.querySelector("input");
        form.appendChild(shadowMode);
        if( usesDesktopScreencastView() ) {
            var speedOverlay = createInput(speedOverlayEnabled(), "speed-overlay", "Speed Overlay", "checkbox");
            speedOverlay.title = "Show Speed Up over supported games in Screencast and Shadow Launch";
            speedOverlayInput = speedOverlay.querySelector("input");
            form.appendChild(speedOverlay);
        }
    }
    var walkieOption = createInput(window.localStorage.guystationReceiveWalkieTalkie !== "false",
        "receive-walkie-talkie", "Receive Walkie Talkie", "checkbox");
    var walkieInput = walkieOption.querySelector("input");
    form.appendChild(walkieOption);
    var delayMenu = createMenu(screensaverIdleMinutes(), SCREENSAVER_MINUTES, "screensaver-minutes", "Screensaver");
    var delay = delayMenu.querySelector("select");
    for( var option of delay.options ) {
        option.text = option.value === "0" ? "Off" : option.value + (option.value === "1" ? " Minute" : " Minutes");
    }
    delay.dataset.savedValue = delay.value;
    var preview = createButton("Preview", function() {
        if( window.guystationScreensaver ) window.guystationScreensaver.preview();
    });
    preview.type = "button";
    preview.id = "screensaver-preview";
    var saverOptions = document.createElement("div");
    saverOptions.id = "screensaver-options";
    saverOptions.append(delayMenu, preview);
    form.appendChild(saverOptions);
    var tvSettings = {};
    if( window.tvRemotes ) {
        var wakeMenu = createMenu(null, [], "wake-tv-remote", "Wake TV on Controller Press");
        var powerOffMenu = createMenu(null, [], "power-off-tv-remote", "Power Off TV When All Controllers Disconnect");
        tvSettings.guystationWakeRemote = wakeMenu.querySelector("select");
        tvSettings.guystationPowerOffRemote = powerOffMenu.querySelector("select");
        form.append(wakeMenu, powerOffMenu);
        syncTvWakeSettings(form);
        window.tvRemotes.refresh();
    }
    form.appendChild(document.createElement("h3")).textContent = "System";
    launchModal(form);
    makeRequest("GET", "/settings", {}, function(responseText) {
        if( !form.closest(".modal") ) return;
        var json = JSON.parse(responseText);
        var label = createInput( json.windowed, "windowed-checkbox", "Windowed: ", "checkbox" );
        var input = label.querySelector("input");

        form.appendChild(label);
        var dedicated = createInput(json.dedicatedMenuWindow === true, "dedicated-menu-window", "Dedicated Menu Window", "checkbox");
        form.appendChild(dedicated);

        // Create the motion detect game section
        var motionDetectGameLabel = createInput( json.motionDetectGame ? true: false, "motion-detect-game-checkbox", "Motion Detect Game: ", "checkbox");
        var motionDetectInput = motionDetectGameLabel.querySelector("input");
        var motionDetectSection = document.createElement("div");
        motionDetectSection.className = "motion-settings";
        var selected = ( json.motionDetectGame && json.motionDetectGame.system && json.motionDetectGame.game && json.motionDetectGame.parents ) ? json.motionDetectGame : getSelectedValues();
        if( !systemsDict[selected.system] ) selected = getSelectedValues();
        motionDetectSection.appendChild( createSystemMenu( selected.system, false, false, true, false, true, false, false, false, true ) );
        motionDetectSection.appendChild( createFolderMenu( selected.parents, selected.system, false, false, true, true ) );
        motionDetectSection.appendChild( createGameMenu( selected.game, selected.system, false, false, selected.parents, true ) );
        if( !json.motionDetectGame ) motionDetectSection.classList.add("hidden");
        motionDetectInput.onchange = function() {
            if( motionDetectInput.checked ) motionDetectSection.classList.remove("hidden");
            else motionDetectSection.classList.add("hidden");
        }
        form.appendChild( motionDetectGameLabel );
        form.appendChild( motionDetectSection );
        // End motion detect game section

        function stationSettings() {
            var motionDetectGame = null;
            if( motionDetectInput.checked ) {
                motionDetectGame = {
                    system: form.querySelector("#system-select").value,
                    game: form.querySelector("#game-select").value,
                    parents: extractParentsFromFolderMenu(false, form)
                };
            }
            return {
                windowed: input.checked,
                dedicatedMenuWindow: dedicated.querySelector("input").checked,
                motionDetectGame: motionDetectGame
            };
        }
        var savedStation = stationSettings();
        var button = createButton("Update", function() {
            if( button.disabled ) return;
            var next = stationSettings();
            var changes = {};
            for( var key of Object.keys(next) ) {
                if( JSON.stringify(next[key]) !== JSON.stringify(savedStation[key]) ) changes[key] = next[key];
            }
            if( changes.motionDetectGame && !changes.motionDetectGame.game ) {
                alertError("Choose a game for motion detection");
                return;
            }
            var classic = classicInput.checked;
            var quit = manualQuitInput.checked;
            var updateView = classic !== classicInput.defaultChecked;
            var updateQuit = quit !== manualQuitInput.defaultChecked;
            var remote = remoteInput && remoteInput.checked;
            var updateRemote = remoteInput && remote !== remoteInput.defaultChecked;
            var shadow = shadowInput && shadowInput.checked;
            var updateShadow = shadowInput && shadow !== shadowInput.defaultChecked;
            var speedOverlay = speedOverlayInput && speedOverlayInput.checked;
            var updateOverlay = speedOverlayInput && speedOverlay !== speedOverlayInput.defaultChecked;
            var touchHaptics = hapticsInput && hapticsInput.checked;
            var updateHaptics = hapticsInput && !hapticsInput.disabled && touchHaptics !== hapticsInput.defaultChecked;
            var receiveWalkie = walkieInput.checked;
            var updateWalkie = receiveWalkie !== walkieInput.defaultChecked;
            var minutes = delay.value;
            var updateDelay = minutes !== delay.dataset.savedValue;
            var tvChanges = {};
            for( var [preference, select] of Object.entries(tvSettings) ) {
                if( select.value !== select.dataset.savedValue ) tvChanges[preference] = select.value;
            }
            function saved() {
                button.disabled = false;
                savedStation = next;
                if( updateQuit ) {
                    window.localStorage.guystationRequireManualQuit = quit;
                    manualQuitInput.defaultChecked = quit;
                }
                if( updateRemote ) {
                    window.localStorage.guystationRemoteMode = remote;
                    remoteInput.defaultChecked = remote;
                }
                if( updateShadow ) {
                    window.localStorage.guystationShadowMode = shadow;
                    shadowInput.defaultChecked = shadow;
                }
                if( updateOverlay ) {
                    window.localStorage.guystationShadowSpeedButton = speedOverlay;
                    speedOverlayInput.defaultChecked = speedOverlay;
                }
                if( updateHaptics ) {
                    window.localStorage.guystationTouchHaptics = touchHaptics;
                    hapticsInput.defaultChecked = touchHaptics;
                }
                if( updateWalkie ) {
                    window.localStorage.guystationReceiveWalkieTalkie = receiveWalkie;
                    walkieInput.defaultChecked = receiveWalkie;
                    if( window.walkie ) window.walkie.syncListening();
                }
                if( updateDelay ) {
                    window.localStorage.guystationScreensaverMinutes = minutes;
                    delay.dataset.savedValue = minutes;
                    window.dispatchEvent(new Event("screensaverchange"));
                }
                for( var [preference, value] of Object.entries(tvChanges) ) {
                    if( value ) window.localStorage[preference] = value;
                    else window.localStorage.removeItem(preference);
                }
                if( Object.keys(tvChanges).length ) syncTvWakeSettings(form);
                if( updateView ) {
                    window.localStorage.guystationMenuView = classic ? "classic" : "bookshelf";
                    classicInput.defaultChecked = classic;
                    redraw(null, null, null, null, null, null, true);
                }
                alertSuccess("Settings updated");
            }
            // A browser-only edit needs no station write or motion detector restart.
            if( !Object.keys(changes).length ) { saved(); return; }
            button.disabled = true;
            makeRequest("PUT", "/settings", {settings: changes, omitSystems: true}, saved, function() {
                button.disabled = false;
                alertError("Could not update settings");
            });
        });
        button.setAttribute("id", "update-settings-button");

        form.appendChild(button);
    }, function() {
        if( form.closest(".modal") ) alertError("Could not load station settings");
    });
}

// Android can deliver a second link to an already-running menu. Keep a
// viewer or unsaved form intact and open the picker when the user returns.
var pendingPipUrl = "";
function sharePictureInPicture(...parts) {
    for( const text of parts ) {
        if( !text ) continue;
        for( const {label} of webLinks(text) ) {
            if( !/^https?:\/\//i.test(label) ) continue;
            pendingPipUrl = label;
            showPendingPipShare();
            if( pendingPipUrl && document.querySelector(".modal") ) {
                createToast("Shared link ready. Return to the menu to choose a PiP destination.");
            }
            return;
        }
    }
    alertError("Share a web link to open Picture in Picture.");
}

function showPendingPipShare() {
    if( !pendingPipUrl || !socket || makingRequest ) return;
    const open = document.querySelector(".modal #pip-url-input");
    if( !open && (disableMenuControls || document.querySelector(".modal, .black-background")) ) return;
    if( !open ) displayPictureInPicture();
    const field = open || document.querySelector(".modal #pip-url-input");
    field.value = pendingPipUrl;
    pendingPipUrl = "";
    // Clear any saved Browser script associated with the previous URL.
    field.dispatchEvent(new Event("input", {bubbles: true}));
}

/**
 * Display picture in picture.
 */
function displayPictureInPicture() {
    const form = document.createElement("div");
    form.id = "pip-form";
    form.appendChild(createFormTitle("Picture in Picture"));
    const target = createMenu("tv", [], "pip-destination", "PiP To");
    const destination = target.querySelector("select");
    destination.add(new Option("GuyStation", "tv"));
    form.appendChild(target);

    const field = createInput(null, "pip-url-input", "URL");
    const input = field.querySelector("input");
    let bookmark;
    input.oninput = () => { bookmark = null; };
    form.appendChild(field);

    const row = document.querySelector(".system.selected .game.selected:not([data-status]):not([data-is-folder])");
    const selected = row && getSelectedValues();
    if( selected && (selected.system === "browser" || selected.system === "media") ) {
        const {system, game, parents} = selected;
        const entry = getGamesInFolder(parents, system, true)[game];
        const browser = system === "browser";
        if( entry && (browser ? entry.siteUrl : entry.rom) ) {
            const mediaPath = () => "/" + ["systems", system, "games", ...parents, game, entry.rom].map(encodeURIComponent).join("/");
            const url = () => browser ? entry.siteUrl :
                (destination.value === "tv" ? location.protocol + "//localhost" : location.origin) + mediaPath();
            const use = createButton(browser ? "Use Browser" : "Use Media", function() {
                if( this.classList.contains("inactive") ) return;
                input.value = url();
                bookmark = {system, game, parents, entry, url: input.value};
                if( browser ) apply();
            });
            use.className = "pip-source";
            form.appendChild(use);
            destination.addEventListener("change", () => {
                if( bookmark && input.value === bookmark.url ) input.value = bookmark.url = url();
            });
        }
    }

    const sound = document.createElement("div");
    const game = createInput(true, "pip-mute-game-input", "Mute Game", "radio");
    const video = createInput(false, "pip-mute-video-input", "Mute Video", "radio");
    const gameInput = game.querySelector("input");
    gameInput.name = video.querySelector("input").name = "pip-radio";
    sound.className = "pip-sound";
    sound.append(game, video);
    form.appendChild(sound);

    // Only the explicit TV destination can use the station-wide PiP endpoints.
    function command(action, label, payload = {}) {
        if( form.querySelector("button.inactive") ) return;
        if( destination.value !== "tv" ) {
            let source;
            if( action === "start" ) {
                const {system, game, parents} = bookmark || {};
                source = bookmark && input.value === bookmark.url ? {system, game, parents} : {url: input.value.trim()};
            }
            return window.devicePip.send(destination.value, action, source, payload.muteMode);
        }
        const url = action === "mute" ? "/mute-mode" : "/pip/" + action;
        form.querySelectorAll("button").forEach(button => button.classList.add("inactive"));
        makeRequest("POST", url, payload,
            text => standardSuccess(text, label, null, null, null, null, null, null, true), standardFailure);
    }

    function apply() {
        const muteMode = gameInput.checked ? "game" : "browser";
        const url = input.value;
        if( !url.trim() ) return command("mute", "Mute change made", {muteMode});
        const script = bookmark && bookmark.system === "browser" && url === bookmark.url ? bookmark.entry.script : null;
        command("start", "PIP enabled", {url, muteMode, script: script || null});
    }
    const actions = document.createElement("div");
    actions.className = "pip-actions";
    actions.append(createButton("Stop", () => command("stop", "PIP disabled")), createButton("Apply", apply));
    form.appendChild(actions);
    const controls = document.createElement("div");
    controls.className = "pip-controls";
    for( const [action, id, icon, title, label] of [
        ["pause", "pause-pip", "pause", "Pause", "PIP paused"],
        ["fullscreen", "toggle-fs-pip", "expand", "Toggle Fullscreen", "PIP fullscreen toggled"],
        ["play", "play-pip", "play", "Play", "PIP started"]
    ] ) {
        const button = createButton('<i class="fas fa-' + icon + '"></i>', () => command(action, label));
        button.id = id;
        button.title = title;
        button.setAttribute("aria-label", title);
        controls.appendChild(button);
    }
    form.appendChild(controls);
    const unbind = window.devicePip && window.devicePip.bind(form, destination);
    launchModal(form, unbind);
}

function displayQuickResume() {
    startRequest();
    makeRequest("POST", "/quick-resume", {action: "list", omitSystems: true}, function(text) {
        endRequest();
        const {running, playing, items} = JSON.parse(text);
        const form = createMenuForm("quick-resume-form", "Quick Resume");
        function send(action, token, message) {
            if( makingRequest ) return;
            startRequest();
            makeRequest("POST", "/quick-resume", {action, token},
                result => standardSuccess(result, message), error => standardFailure(error));
        }
        if( running ) {
            form.append(createWarning(running.game + " · " + shelfNames[running.system]),
                createButton("Suspend Game", () => send("suspend", running.id, "Game suspended")));
        } else {
            form.appendChild(createWarning(playing ? "Quick Resume is unavailable for the running game or emulator settings." :
                "Start a GBA, SNES or N64 game on GuyStation to suspend it."));
        }
        if( items.length ) {
            const games = document.createElement("select");
            games.id = "suspended-game";
            for( const item of items ) {
                const title = item.parents.concat(item.game).join(" › ");
                games.add(new Option(title + " · " + shelfNames[item.system] + " · " + item.save, item.token));
            }
            const note = createWarning("");
            games.onchange = () => {
                note.textContent = "Suspended " + new Date(items[games.selectedIndex].savedAt).toLocaleString();
            };
            games.onchange();
            form.append(addLabel(games, "Suspended Games"), note, createButton("Resume", () => {
                if( makingRequest ) return;
                const item = items[games.selectedIndex];
                closeModal();
                launchGame(item.system, item.game, item.parents, null, false, null, item.token);
            }), createButton("Discard", () => {
                const item = items[games.selectedIndex];
                displayConfirm("Discard Quick Resume for " + item.game + "? Your in-game save will stay.", () =>
                    send("discard", item.token, "Quick Resume discarded"), () => launchModal(form));
            }));
        } else form.appendChild(createWarning("No suspended games for your active saves."));
        launchModal(form);
    }, error => standardFailure(error));
}

// Switching a system, folder or game replaces its dependent dropdowns.
function selectedSaveSlot(form) {
    return {system: form.querySelector("#system-select").value, parents: extractParentsFromFolderMenu(false, form),
        game: form.querySelector("#game-select").value, save: form.querySelector("#save-select").value};
}

function displaySaveHistory(selected) {
    const form = createMenuForm("save-history-form", "Save History");
    const playerId = window.playerProfiles ? window.playerProfiles.id() : "default";
    const versions = document.createElement("select");
    versions.id = "save-version";
    const note = createWarning("");
    note.setAttribute("aria-live", "polite");
    let sequence = 0;
    function target() {
        return {playerId, ...selectedSaveSlot(form)};
    }
    const restore = createButton("Restore Save", function() {
        if( makingRequest || !versions.value || restore.disabled ) return;
        const item = target();
        item.version = versions.value;
        const date = versions.options[versions.selectedIndex].text;
        displayConfirm('Restore "' + item.save + '" for ' + item.game + ' to ' + date +
            '? Your current progress will be backed up and Quick Resume will be cleared.', function() {
            if( makingRequest ) return;
            startRequest();
            makeRequest("POST", "/save/restore", item, response => standardSuccess(response, "Save restored"),
                response => standardFailure(response), false, true);
        }, () => launchModal(form));
    });
    restore.id = "restore-save";
    form.append(createSystemMenu(selected.system, false, true, true, true, true),
        createFolderMenu(selected.parents, selected.system, false, false, true, true),
        createGameMenu(selected.game, selected.system, false, true, selected.parents, true),
        createSaveMenu(selected.save, selected.system, selected.game, true, selected.parents),
        addLabel(versions, "Version"), note, restore);

    function load() {
        const request = ++sequence;
        versions.length = 0;
        versions.parentNode.hidden = restore.hidden = restore.disabled = true;
        note.textContent = "Loading save history…";
        makeRequest("POST", "/save/history", {...target(), omitSystems: true}, function(response) {
            if( request !== sequence || !form.closest(".modal") ) return;
            const history = JSON.parse(response).versions;
            for( const version of history ) {
                const label = new Date(version.time).toLocaleString();
                const option = new Option(label + (version.current ? " (Current)" : ""), version.id);
                option.disabled = version.current;
                versions.add(option);
            }
            const previous = history.find(version => !version.current);
            versions.parentNode.hidden = !history.length;
            if( previous ) versions.value = previous.id;
            restore.hidden = restore.disabled = !previous;
            note.textContent = previous ? "" : "No earlier saves yet. GuyStation keeps up to 10 versions as you play.";
        }, function() {
            if( request === sequence ) note.textContent = "Could not load save history.";
        });
    }
    form.addEventListener("change", event => { if( event.target !== versions ) load(); });
    launchModal(form);
    load();
}

/**
 * Display the menu to delete a save.
 */
function displayDeleteSave() {
    var form = createMenuForm("delete-save-form", "Delete Save");
    var selected = getSelectedValues(true, true);
    form.appendChild( createSystemMenu( selected.system, false, true, true, true, true ) );
    form.appendChild( createFolderMenu( selected.parents, selected.system, false, false, true, true) );
    form.appendChild( createGameMenu(selected.game, selected.system, false, true, selected.parents, true) );
    form.appendChild( createSaveMenu(selected.save, selected.system, selected.game, true, selected.parents) );
    form.appendChild( createButton( "Delete Save", function(event) {
        if( (!event.detail || event.detail == 1) && !makingRequest ) {
            var systemSelect = document.querySelector(".modal #delete-save-form #system-select");
            var gameSelect = document.querySelector(".modal #delete-save-form #game-select");
            var saveSelect = document.querySelector(".modal #delete-save-form #save-select");
            var system = systemSelect.options[systemSelect.selectedIndex].value;
            var game = gameSelect.options[gameSelect.selectedIndex].value;
            var save = saveSelect.options[saveSelect.selectedIndex].value;
            var parents = extractParentsFromFolderMenu();
            displayConfirm( "Are you sure you want to delete the save \""+save+"\" for " + game + " for " + system + "?", function() { startRequest(); deleteSave(system, game, save, parents); }, closeModal);
        }
    } ) );
    launchModal( form );
}

/**
 * Change the active save or view the selected slot's history.
 */
function displaySelectSave() {
    var form = createMenuForm("change-save-form", "Change Save");
    var selected = getSelectedValues(true, true);
    form.appendChild( createSystemMenu( selected.system, false, true, true, true, true ) );
    form.appendChild( createFolderMenu( selected.parents, selected.system, false, false, true, true) );
    form.appendChild( createGameMenu(selected.game, selected.system, false, true, selected.parents, true) );
    form.appendChild( createSaveMenu(selected.save, selected.system, selected.game, true, selected.parents) );
    form.appendChild( createButton( "Change Save", function(event) {
        if( (!event.detail || event.detail == 1) && !makingRequest ) {
            startRequest();
            const slot = selectedSaveSlot(form);
            changeSave(slot.system, slot.game, slot.save, slot.parents);
        }
    } ) );
    const historyButton = createButton("Save History", function() {
        if( !makingRequest ) displaySaveHistory(selectedSaveSlot(form));
    });
    historyButton.id = "save-history";
    form.insertBefore(historyButton, form.lastElementChild);
    launchModal( form );
}

/**
 * Cycle to the next save.
 * @param {Number} offset - The number of positions to cycle.
 */
function cycleSave(offset) {
    if( !makingRequest ) { 
        var selected = getSelectedValues(true, true);
        if( selected.system && selected.game && selected.save && selected.parents && selected.highlighted ) {
            var saves = Object.keys(getGamesInFolder(selected.parents, selected.system)[selected.game].saves);
            var currentSaveIndex = saves.indexOf( selected.save );
            var nextIndex = getIndex(currentSaveIndex, saves, offset);
            startRequest();
            changeSave( selected.system, selected.game, saves[nextIndex], selected.parents );
        }
    }
}

/**
 * Rename a save.
 */
function displayUpdateSave() {
    var form = createMenuForm("update-save-form", "Update Save");
    var selected = getSelectedValues(true, true);
    form.appendChild( createSystemMenu( selected.system, false, true, true, true, true, null, null, true ) );
    form.appendChild( createFolderMenu( selected.parents, selected.system, false, false, true, true, null, null, null, null, true) );
    form.appendChild( createGameMenu(selected.game, selected.system, false, true, selected.parents, true, null, true) );
    var saveMenu = createSaveMenu(selected.save, selected.system, selected.game, true, selected.parents, true);
    form.appendChild( saveMenu );
    var saveInput = createSaveInput(null, true);
    form.appendChild( saveInput );
    form.appendChild( createButton( "Update Save", function(event) {
        if( (!event.detail || event.detail == 1) && !makingRequest ) {
            startRequest();
            const slot = selectedSaveSlot(form);
            updateSave(slot.system, slot.game, slot.parents, slot.save, form.querySelector("#save-input").value);
        }
    }, [saveInput.firstElementChild.nextElementSibling] ) );
    launchModal( form );
}

/**
 * Display the menu to add a save.
 */
function displayAddSave() {
    var form = createMenuForm("add-save-form", "Add Save");
    var selected = getSelectedValues(true, true);
    form.appendChild( createSystemMenu( selected.system, false, true, true, true, true ) );
    form.appendChild( createFolderMenu( selected.parents, selected.system, false, false, true, true) );
    form.appendChild( createGameMenu(selected.game, selected.system, false, true, selected.parents, true) );
    var saveInput = createSaveInput(null, true);
    form.appendChild( saveInput );
    form.appendChild( createButton( "Add Save", function(event) {
        if( (!event.detail || event.detail == 1) && !makingRequest ) {
            startRequest();
            var systemSelect = document.querySelector(".modal #add-save-form #system-select");
            var gameSelect = document.querySelector(".modal #add-save-form #game-select");
            var saveInput = document.querySelector(".modal #add-save-form #save-input");
            var parents = extractParentsFromFolderMenu();
            addSave( systemSelect.options[systemSelect.selectedIndex].value, gameSelect.options[gameSelect.selectedIndex].value, saveInput.value, parents );
        }
    }, [saveInput.firstElementChild.nextElementSibling] ) );
    launchModal( form );
}

/**
 * Display the menu to delete a game.
 */
function displayDeleteGame() {
    var form = createMenuForm("delete-game-form", "Delete Game");
    var selected = getSelectedValues(null, null, true, false, true);
    form.appendChild( createSystemMenu( selected.system, false, true, true, false, false, true ) );
    form.appendChild( createFolderMenu( selected.parents, selected.system, false, false, true, false, null, true) );
    form.appendChild( createGameMenu(selected.game, selected.system, false, true, selected.parents, false, true) );
    form.appendChild( createButton( "Delete Game", function(event) {
        if( (!event.detail || event.detail == 1) && !makingRequest ) {
            var systemSelect = document.querySelector(".modal #delete-game-form #system-select");
            var gameSelect = document.querySelector(".modal #delete-game-form #game-select");
            var system = systemSelect.options[systemSelect.selectedIndex].value;
            var game = gameSelect.options[gameSelect.selectedIndex].value;
            var parents = extractParentsFromFolderMenu();
            displayConfirm( "Are you sure you want to delete " + game + " for " + system + "?", function() { startRequest(); deleteGame(system, game, parents); }, closeModal )
        }
    } ) );
    launchModal( form );
}

/**
 * Display a confirm modal.
 * @param {string} message - The message to display in the confirm box.
 * @param {Function} yesCallback - The function to execute if yes is selected.
 * @param {Function} noCallback - The function to execute if no is selected.
 * @param {HTMLElement} [details] - Additional information to show before the buttons.
 */
function displayConfirm( message, yesCallback, noCallback, details ) {
    var form = createMenuForm("are-you-sure", "Are You Sure?");
    form.appendChild( createWarning(message) );
    if( details ) form.appendChild(details);
    form.appendChild( createButton( "No", function(event) { if(!event.detail || event.detail == 1) noCallback(event); } ) );
    form.appendChild( createButton( "Yes", function(event) { if(!event.detail || event.detail == 1) yesCallback(event); } ) );
    launchModal(form);
}

/**
 * Display the menu to update a game.
 */
function displayUpdateGame() {
    var form = createMenuForm("update-game-form", "Update Game");
    var selected = getSelectedValues(false, false, false, false, true);
    var selectedGame = getGamesInFolder(selected.parents, selected.system)[selected.game];
    var mediaOnly = false;
    if( selectedGame.isPlaylist ) mediaOnly = true;
    form.appendChild( createSystemMenu( selected.system, true, true, true, false, false ) );
    form.appendChild( createFolderMenu( selected.parents, selected.system, true, false, true, false) );
    form.appendChild( createGameMenu( selected.game, selected.system, true, true, selected.parents, false ) );
    form.appendChild( createDiscButton(form) );
    form.appendChild( createWarning("") );
    form.appendChild( createSystemMenu( selected.system, false, false, false, false, false, false, mediaOnly ) );
    form.appendChild( createFolderMenu( selected.parents, selected.system, false, false, false, false, form) );
    var gameInput = createGameInput();
    form.appendChild( gameInput );
    var romFileInput = createRomFileInput();
    form.appendChild( romFileInput );
    var romDownloadInput = createRomDownloadInput();
    form.appendChild( romDownloadInput );
    form.appendChild( createPlaylistMenu( translateSymlinks(getGamesInFolder(selected.parents, selected.system)[selected.game], selected.system) ) );
    form.appendChild( createRomCandidateMenu( selectedGame.rom, selectedGame.romCandidates ) );
    // Do this here 
    ensureRomInputAndPlaylistSelectIsDisplayedOrHidden( form, true );
    var submit = createButton( "Update Game", function(event) {
        if( (!event.detail || event.detail == 1) && !makingRequest ) {
            var disc = form.querySelector("#disc-inputs");
            if( disc && !disc.value ) return;
            startRequest();
            var oldSystemSelect = document.querySelector(".modal #update-game-form #old-system-select");
            var oldGameSelect = document.querySelector(".modal #update-game-form #old-game-select");
            var systemSelect = document.querySelector(".modal #update-game-form #system-select");
            var gameInput = document.querySelector(".modal #update-game-form #game-input");
            var romFileInput = document.querySelector(".modal #update-game-form #rom-file-input");
            var romDownloadInput = document.querySelector(".modal #update-game-form #rom-download-input");
            var parents = extractParentsFromFolderMenu();
            var oldParents = extractParentsFromFolderMenu(true);
            if( disc ) {
                // A disc replaces the current copy in place. Never send a
                // file, candidate or move left in the alternate editor.
                return updateGame(oldSystemSelect.value, oldGameSelect.value, oldParents,
                    oldSystemSelect.value, "", null, oldParents, false, false, [], null, null, disc.value);
            }
            var isFolder = getGamesInFolder(oldParents, oldSystemSelect.options[oldSystemSelect.selectedIndex].value)[oldGameSelect.options[oldGameSelect.selectedIndex].value].isFolder;
            var isPlaylist = getGamesInFolder(oldParents, oldSystemSelect.options[oldSystemSelect.selectedIndex].value)[oldGameSelect.options[oldGameSelect.selectedIndex].value].isPlaylist;
            var playlistItems = extractItemsfromPlaylistContainer();
            var romCandidateSelect = document.querySelector(".modal #update-game-form #rom-candidate-select");

            var file = romFileInput.files[0];
            updateGame( oldSystemSelect.options[oldSystemSelect.selectedIndex].value, oldGameSelect.options[oldGameSelect.selectedIndex].value, oldParents, systemSelect.options[systemSelect.selectedIndex].value, gameInput.value, file || romDownloadInput.value, parents, isFolder, isPlaylist, playlistItems, romCandidateSelect[romCandidateSelect.selectedIndex] ? romCandidateSelect[romCandidateSelect.selectedIndex].value : "", file && event.currentTarget );
        }
    } );
    submit.id = "update-game-submit";
    form.appendChild(submit);
    launchModal( form );
}

/**
 * Translate symlinked entries into what they actually refernce
 * All that is needed is the name which includes parents to dereference
 * all symlinks are on the same system as what they reference.
 * @param {HTMLElement} gameDictEntry - A playlist entry.
 * @param {string} system - The system the game is on.
 * @returns {Array<Object>} An array of games that are what the playlists .games values point to.
 */
function translateSymlinks(gameDictEntry, system) {
    var gameDictEntries = [];
    if( gameDictEntry.isPlaylist ) {
        var gameDictEntryGameKeys = Object.keys(gameDictEntry.games);
        for(var i=0; i<gameDictEntryGameKeys.length; i++) {
            var pointerGameDictEntry = gameDictEntry.games[ gameDictEntryGameKeys[i] ];
            var path = pointerGameDictEntry.game.split(SERVER_PLAYLIST_SEPERATOR);
            path.shift(); // remove the random string
            var curGameDictEntry = getGamesInFolder( path.slice(0, path.length-1), system)[ path[path.length-1] ];
            curGameDictEntry = JSON.parse(JSON.stringify(curGameDictEntry));
            curGameDictEntry.parents = path.slice(0, path.length-1);
            gameDictEntries.push(curGameDictEntry);
        }
        return gameDictEntries;   
    }
    return [];
}

/**
 * Display the menu to add a game.
 */
function displayAddGame() {
    var form = createMenuForm("add-game-form", "Add Game");
    var current = document.querySelector(".system.selected");
    var selected = !current.querySelector(".game.selected") && gameSystemKeys().includes(current.dataset.system) ?
        {system: current.dataset.system, parents: []} : getSelectedValues(false, false, false, false, true);
    var systemMenu = createSystemMenu(selected.system, false, true, false, false, false);
    form.appendChild(systemMenu);
    var selectedSystem = systemMenu.querySelector("select").value;
    var selectedParents = selected.system === selectedSystem ? selected.parents : [];
    form.appendChild( createFolderMenu( selectedParents, selectedSystem, false, false, false, false) );
    var gameInput = createGameInput(null, true);
    form.appendChild( gameInput );
    form.appendChild( createTypeMenu(null, getTypeOptions( selectedSystem ), true) );
    form.appendChild( createDiscButton(form) );
    var romFileInput = createRomFileInput(false);
    form.appendChild( romFileInput );
    var romDownloadInput = createRomDownloadInput(false);
    form.appendChild( romDownloadInput );

    var playlistMenu = createPlaylistMenu();
    playlistMenu.classList.add("hidden");
    form.appendChild( playlistMenu );
    var submit = createButton( "Add Game", function(event) {
        if( (!event.detail || event.detail == 1) && !makingRequest ) {
            var type = form.querySelector("#type-select").value;
            var disc = form.querySelector("#disc-inputs");
            if( disc && !disc.value ) return;
            startRequest();
            var file = !disc && type === "Game" && form.querySelector("#rom-file-input").files[0];
            var url = !disc && type === "Game" && form.querySelector("#rom-download-input").value;
            addGame( form.querySelector("#system-select").value, form.querySelector("#game-input").value,
                file || url, extractParentsFromFolderMenu(), type === "Folder", type === "Playlist",
                type === "Playlist" ? extractItemsfromPlaylistContainer() : [], file && event.currentTarget, disc && disc.value );
        }
    }, [ gameInput.querySelector("input") ] );
    submit.id = "add-game-submit";
    form.appendChild(submit);
    updateAddGameInputs(form, false);
    launchModal( form );
}

/**
 * Get available type options.
 * @param {string} system - The system.
 */
function getTypeOptions(system) {
    var types = ["Game", "Folder"];
    if( system === "media" ) types.push("Playlist");
    return types;
}

/**
 * Check if a folder contains real games.
 * A playlist is not considered a real game in this instance.
 * @param {Object} games - A standard games object (.games attribute of systems or folder).
 * @returns {boolean} Whether or not the folder contains real games.
 */
function folderContainsRealGames(games) {
    for( var game of Object.keys(games) ) {
        var gameEntry = games[game];
        if( gameEntry.isFolder ) {
            if( folderContainsRealGames(gameEntry.games) ) {
                return true;
            }
        }
        else if( !gameEntry.isPlaylist ) {
            return true;
        }
    }
    return false;
}

// The Cocoa editing buttons and the forms they open must agree on which systems are available.
function gameSystemKeys(includeReadOnly) {
    return Object.keys(systemsDict).filter(key => !nonGameSystems.includes(key) && (includeReadOnly || !systemsDict[key].readOnly));
}

/**
 * Create a select element containing systems.
 * Note: for onlyWithGames and onlyWithRealGames, they also exist on functions "below" systems such as Folders and Games
 * These values should always be the same from the top (systems) down.
 * @param {string} [selected] - The system selected by default.
 * @param {boolean} [old] - True if the old system for chanding (changes the id).
 * @param {boolean} [required] - If the field is required.
 * @param {boolean} [onlyWithGames] - True if we should only show systems with games in the menu - this will get passed to sub menus.
 * @param {boolean} [onlySystemsSupportingSaves] - True if we should only allow systems supporting saves.
 * @param {boolean} [onlyWithRealGames] - True if we should only show systems with real games in the menu - this will get passed to sub menus.
 * @param {boolean} [onlyWithLeafNodes] - True if we only want to show "leaf nodes" (only impacts the game menu) - i.e. empty folders or games - if onlyWithGames is true (which it should be when this is), then we won't ever selected a leaf node as a folder, so that's why it is only needed for the game menu.
 * @param {boolean} [mediaOnly] - True if we want the only system to be media.
 * @param {boolean} [displaySaveOld] - Alter the label for the save to say current.
 * @param {boolean} [includeReadOnly] - Include installed games in a launch-target picker.
 * @returns {HTMLElement} A select element containing the necessary keys wrapped by a label.
 */
function createSystemMenu( selected, old, required, onlyWithGames, onlySystemsSupportingSaves, onlyWithRealGames, onlyWithLeafNodes, mediaOnly, displaySaveOld, includeReadOnly ) {
    var systemsKeys = gameSystemKeys(includeReadOnly).sort();
    if( mediaOnly ) systemsKeys = ["media"];
    if( onlySystemsSupportingSaves ) {
        systemsKeys = systemsKeys.filter( (element) => !nonSaveSystems.includes(element) );
    }
    if( onlyWithGames ) {
        systemsKeys = systemsKeys.filter( (element) => Object.keys(systemsDict[element].games).length > 0 );
    }
    if( onlyWithRealGames ) {
        systemsKeys = systemsKeys.filter( (element) => folderContainsRealGames(systemsDict[element].games) );
    }
    return createMenu( selected, systemsKeys, (old ? "old-" : "") + "system-select", (old ? "Current " : "") + "System: ", function() {
        var system = this.options[this.selectedIndex].value;
        var modal = document.querySelector(".modal");
        var folderSelect = modal.querySelector("#" + (old ? "old-" : "") + "folder-select-container");
        var gameSelect = modal.querySelector("#" + (old ? "old-" : "") + "game-select");
        var typeSelect = modal.querySelector("#type-select");
        if( folderSelect && !gameSelect ) {
            // It's fine if this is a folder, since we are just using it to get parents
            var currentGameElement = document.querySelector(".system[data-system='"+system+"'] .game.selected");
            var selectedParents = [];
            if( currentGameElement ) {
                selectedParents = parentsStringToArray(currentGameElement.getAttribute("data-parents"));
            } 
            folderSelect.parentNode.replaceWith( createFolderMenu( selectedParents, system, old, folderSelect.hasAttribute("required"), onlyWithGames, onlyWithRealGames, null, onlyWithLeafNodes, null, null, displaySaveOld ) );
        }
        if( gameSelect ) {
            var currentGameElement = document.querySelector(".system[data-system='"+system+"'] .game.selected")
            var currentGame = null;
            var selectedParents = null;
            if( currentGameElement 
                && (!onlyWithRealGames || !currentGameElement.hasAttribute("data-is-folder"))
                && (!onlyWithLeafNodes || isLeafElement(currentGameElement, system) ) ) {
                currentGame = decodeURIComponent(currentGameElement.getAttribute("data-game"));
            }
            // next try to look for a folder in the same level as the selected game like we do in getSelected
            else if( currentGameElement ) {
                var folderParents = currentGameElement.getAttribute("data-parents");
                if( onlyWithRealGames ) {
                    currentGameElement = document.querySelector('.system[data-system="'+system+'"] .game[data-parents="'+folderParents+'"]:not([data-is-folder])');
                    if( currentGameElement ) {
                        currentGame = decodeURIComponent(currentGameElement.getAttribute("data-game"));
                    }
                }
                else if(onlyWithLeafNodes) {
                    currentGameElement = Array.prototype.slice.call(document.querySelectorAll('.system[data-system="'+system+'"] .game[data-parents="'+folderParents+'"]')).filter( (el) => isLeafElement(el, system) )[0];
                    if( currentGameElement ) {
                        currentGame = decodeURIComponent(currentGameElement.getAttribute("data-game"));
                    }
                }
            }
            // there is no selected game element in our folder, just find any one
            // we KNOW there is at least one game in there since we filtered earlier - we wouldn't select a system with a game select that has no games/no real games
            if( !currentGame ) { // This could change the value needed for folder select
                var not = onlyWithRealGames ? ":not([data-is-folder])" : ""; // see IMPORTANT NOTE -  you should not  allow a game select with the potentiality of there being nothing to have selected by default
                var currentGameElements = document.querySelectorAll(".system[data-system='"+system+"'] .game" + not);
                if( onlyWithLeafNodes ) {
                    currentGameElements = Array.prototype.slice.call(currentGameElements).filter( el => isLeafElement(el, system) );
                }
                currentGameElement = currentGameElements[0];
                currentGame = decodeURIComponent(currentGameElement.getAttribute("data-game"));
            }
            if( folderSelect ) {
                folderSelect.parentNode.replaceWith( createFolderMenu( parentsStringToArray(currentGameElement.getAttribute("data-parents")), system, old, folderSelect.hasAttribute("required"), onlyWithGames, onlyWithRealGames, null, onlyWithLeafNodes, null, null, displaySaveOld ) );
            }
            // Again, it's fine to use a folder as parents
            var selectedParents = parentsStringToArray(currentGameElement.getAttribute("data-parents"));
            gameSelect.parentNode.replaceWith( createGameMenu( currentGame, system, old, gameSelect.hasAttribute("required"), selectedParents, onlyWithRealGames, onlyWithLeafNodes, displaySaveOld ) );
            var saveSelect = modal.querySelector("#save-select");
            if( saveSelect && !old ) {
                var currentSave = null;
                if( currentGame  ) {
                    var currentSaveElement = document.querySelector(".system[data-system='"+system+"'] .game.selected .current-save");
                    if( currentSaveElement ) { // ensures not a folder
                        currentSave = currentSaveElement.innerText;
                    }
                }
                saveSelect.parentNode.replaceWith( createSaveMenu( currentSave, system, currentGame, saveSelect.hasAttribute("required"), selectedParents, displaySaveOld ) );
            }
        }
        if( typeSelect ) {
            var newTypeSelect = createTypeMenu( typeSelect.options[typeSelect.selectedIndex].value, getTypeOptions(system), typeSelect.getAttribute("required") );
            typeSelect.parentNode.replaceWith(newTypeSelect);
            newTypeSelect.querySelector("#type-select").onchange(); // ensure the proper items are shown
        }

        ensureSystemMenuIsCorrectBasedOnIfOldGameIsPlaylist( modal, old );
        // when we change an old menu - be it system, game or folder, we need to make sure that the new folder menu has all options available
        // to do this, just regenerate the new folder menu
        ensureNewFolderMenuHasCorrectOptions( modal, old );
        ensureRomInputAndPlaylistSelectIsDisplayedOrHidden( modal, old );
    }, required );
}

/**
 * Convert an array of parents to a string.
 * @param {Array<string>} parents - The array of parents.
 * @returns {string} The parents string.
 */
function parentsArrayToString(parents) {
    return encodeURIComponent(parents.join(UUID));
}

/**
 * Convert a string of parents to an array.
 * @param {string} parents - The string of parents.
 * @returns {Array<string>} The parents array.
 */
function parentsStringToArray(parents) {
    return parents.split(UUID).map( (el) => decodeURIComponent(el) ).filter( (el) => el !== "" );
}

/**
 * Create a ROM download input element.
 * @param {boolean} [required] - If the field is required.
 * @returns {HTMLElement} An input element wrapped by a label.
 */
function createRomDownloadInput( required ) {
    return createInput( "", "rom-download-input", "or ROM URL", null, required );
}

/**
 * Create an input element for a game.
 * @param {string} [defaultValue] - The default value of the element.
 * @param {boolean} [required] - If the field is required.
 * @returns {HTMLElement} An input element wrapped by a label.
 */
function createGameInput( defaultValue, required ) {
    return createInput( defaultValue, "game-input", "Game: ", null, required );
}

/**
 * Create a select element containing games.
 * @param {string} [selected] - The game selected by default.
 * @param {string} [system] - The system the game is on.
 * @param {boolean} [old] - True if the old game for chanding (changes the id).
 * @param {boolean} [required] - If the field is required.
 * @param {Array<string>} parents - A list of parent folders for games - options are limited to their contents.
 * @param {boolean} [onlyWithRealGames] - True if we should only show non-folder games in the menu - this will get passed to sub menus.
 * @param {boolean} [onlyWithLeafNodes] - True if we only want to show "leaf nodes" (only impacts the game menu) - i.e. empty folders or games.
 * @param {boolean} [displaySaveOld] - Alter the label for the save to say current.
 * @returns {HTMLElement} A select element containing the necessary keys wrapped by a label.
 */
function createGameMenu( selected, system, old, required, parents, onlyWithRealGames, onlyWithLeafNodes, displaySaveOld ) {
    // Note how we will never include folders in a game select
    var games = getGamesInFolder(parents, system);
    if( onlyWithRealGames ) games = filterGameTypes(games, false);
    if( onlyWithLeafNodes ) {
        var newObj = {};
        for( var game of Object.keys(games) ) {
            if( (games[game].isFolder && !Object.keys(games[game].games).length) || !games[game].isFolder ) {
                newObj[game] = games[game];
            }
        }
        games = newObj;
    }
    var keys = Object.keys(games);
    if( system === "steam" ) keys.sort((a, b) => menuGameTitle(games[a]).localeCompare(menuGameTitle(games[b])));
    var menu = createMenu( selected, keys, (old ? "old-" : "") + "game-select", (old ? "Current " : "") + "Game: ", function() {
        var game = this.options[this.selectedIndex].value;
        var modal = document.querySelector(".modal");
        var system = modal.querySelector("#system-select");
        var currentSystem = system.options[system.selectedIndex].value;
        var saveSelect = modal.querySelector("#save-select");
        if( saveSelect ) {
            var currentSaveElement = document.querySelector('.system[data-system="'+currentSystem+'"] .game[data-game="'+encodeURIComponent(game)+'"] .current-save');
            var currentSave = null;
            if( currentSaveElement ) {
                currentSave = currentSaveElement.innerText;
                // If we're only changing game, parents shouldn't have changed. We'll get a new game menu if parents change.
            }
            saveSelect.parentNode.replaceWith( createSaveMenu( currentSave, currentSystem, game, saveSelect.hasAttribute("required"), parents, displaySaveOld ) );
        }

        ensureSystemMenuIsCorrectBasedOnIfOldGameIsPlaylist( modal, old );
        // when we change an old menu - be it system, game or folder, we need to make sure that the new folder menu has all options available
        // to do this, just regenerate the new folder menu
        ensureNewFolderMenuHasCorrectOptions( modal, old );
        ensureRomInputAndPlaylistSelectIsDisplayedOrHidden( modal, old );
        
    }, required );
    if( system === "steam" ) {
        for( var option of menu.querySelector("select").options ) option.text = menuGameTitle(games[option.value]);
    }
    return menu;
}

/**
 * Ensure the system menu is correct based on if the old game is a playlist.
 * If it is, the only system should be media. Otherwise, any system will fly because this is from an update modal.
 * @param {HTMLElement} [modal] - The modal.
 * @param {boolean} [old] - A check to make sure the old item is the one that changed.
 */
function ensureSystemMenuIsCorrectBasedOnIfOldGameIsPlaylist( modal, old ) {
    if( old && modal ) {
        var oldSystemSelect = modal.querySelector("#old-system-select");
        var oldGameSelect = modal.querySelector("#old-game-select");
        var oldParents = extractParentsFromFolderMenu( true, modal );
        var newSystemSelect =  document.querySelector("#system-select");
        var mediaOnly = false;
        if( getGamesInFolder(oldParents, oldSystemSelect.options[oldSystemSelect.selectedIndex].value )[oldGameSelect.options[oldGameSelect.selectedIndex].value].isPlaylist ) {
            if( newSystemSelect.options[newSystemSelect.selectedIndex].value != "media" ) {
                newSystemSelect.value = "media";
                newSystemSelect.onchange(); // will update folders
            }
            mediaOnly = true;
        }
        // This is an update menu, so we use the same settings as for displayUpdateGame
        newSystemSelect.parentNode.replaceWith( createSystemMenu( mediaOnly ? "media" : newSystemSelect.options[newSystemSelect.selectedIndex].value, false, false, false, false, false, false, mediaOnly ) );
    }
}

/**
 * Ensure the rom input is displayed or hidden properly.
 * @param {HTMLElement} [modal] - The modal.
 * @param {boolean} [old] - A check to make sure the old item is the one that changed.
 */
function ensureRomInputAndPlaylistSelectIsDisplayedOrHidden( modal, old ) {
    if( old && modal ) {
        var oldSystemSelect = modal.querySelector("#old-system-select");
        var oldGameSelect = modal.querySelector("#old-game-select");
        var romFileInput = modal.querySelector("#rom-file-input");
        var romDownloadInput = modal.querySelector("#rom-download-input");
        var playlistSelect = modal.querySelector("#playlist-container");
        var romCandidateSelect = modal.querySelector("#rom-candidate-select");
        var oldParents = extractParentsFromFolderMenu(true, modal);
        var oldSystem = oldSystemSelect.options[oldSystemSelect.selectedIndex].value;
        var oldGame = oldGameSelect.options[oldGameSelect.selectedIndex].value;
        var isFolder = getGamesInFolder(oldParents, oldSystem)[oldGame].isFolder;
        var isPlaylist = getGamesInFolder(oldParents, oldSystem)[oldGame].isPlaylist;
        var romCandidates = getGamesInFolder(oldParents, oldSystem)[oldGame].romCandidates;
        var rom = getGamesInFolder(oldParents, oldSystem)[oldGame].rom;
        var form = oldGameSelect.closest("#update-game-form");
        if( form ) {
            var error = getGamesInFolder(oldParents, oldSystem)[oldGame].discError;
            form.querySelector(".warning").textContent = error || "Leave fields blank to keep their current values.";
            form.classList.toggle("disc-available", !isFolder && !isPlaylist && ["pc", "media"].includes(oldSystem));
            setDiscInput(form, false);
        }
        if( isFolder ) {
            romFileInput.parentNode.classList.add("hidden");
            romDownloadInput.parentNode.classList.add("hidden");
            playlistSelect.parentNode.classList.add("hidden");
        }
        else if( isPlaylist ) {
            romFileInput.parentNode.classList.add("hidden");
            romDownloadInput.parentNode.classList.add("hidden");
            playlistSelect.parentNode.classList.remove("hidden");
        }
        else {
            playlistSelect.parentNode.classList.add("hidden");
            romFileInput.parentNode.classList.remove("hidden");
            romDownloadInput.parentNode.classList.remove("hidden");
        }
        if( !playlistSelect.parentNode.classList.contains("hidden") ) {
            playlistSelect.parentNode.replaceWith( createPlaylistMenu( translateSymlinks(getGamesInFolder(oldParents, oldSystem)[oldGame], oldSystem) ) );
        }
        romCandidateSelect.parentNode.replaceWith( createRomCandidateMenu(rom, romCandidates) );
        romCandidateSelect = modal.querySelector("#rom-candidate-select");
        if( !romCandidates || romCandidates.length < 2 ) {
            romCandidateSelect.parentNode.classList.add("hidden");
        }
        else {
            romCandidateSelect.parentNode.classList.remove("hidden");
        }
    }
}

/**
 * Ensure that the new folder menu has correct options - some can be taken out based on the value
 * of the currently selection item in createFolderMenu for old to prevent a folder from being placed inside itself.
 * However, if we then switch the old game by changing system, game or folder, we want to make sure the new menu updates.
 * @param {HTMLElement} [modal] - The modal.
 * @param {boolean} [old] - A check to make sure the old item is the one that changed.
 */
function ensureNewFolderMenuHasCorrectOptions( modal, old ) {
    if( old && modal && modal.querySelector("#folder-select-container") ) {
        var newParents = extractParentsFromFolderMenu(false, modal);
        var newSystem = modal.querySelector("#system-select");
        // this is like the second options in createFolder in displayUpdateGame
        modal.querySelector("#folder-select-container").parentNode.replaceWith( createFolderMenu(newParents, newSystem.options[newSystem.selectedIndex].value, false, false, false, false, modal ) );
    }
}

/**
 * Get all the games in a folder.
 * This will return folders too.
 * Note how on the server the method we often use, getGameDictEntry will get a game object (of which games is a key),
 * but this will get a the games object. They are similar, and you can get a game object he simply by using the game's
 * parents and then looking up the game by key in the object this function returns.
 * This works well with filterGameTypes
 * @param {Array<string>} parents - The parent folders.
 * @param {string} system - The system the folders are for.
 * @param {boolean} [allowPlaylist] - Allow playlists to count as folders.
 * @returns {Object} The games object for the specified parents.
 */
function getGamesInFolder( parents, system, allowPlaylist ) {
    var parentsCopy = parents.slice(0);
    var games = systemsDict[system].games;
    while( parentsCopy && parentsCopy.length ) {
        var cur = parentsCopy.shift();
        if( games[cur].isPlaylist && !allowPlaylist ) return null; // Playlists do not count as folders for now
        if( cur ) games = games[cur].games;
    }
    return games;
}

/**
 * Get the games in a folder recursively.
 * This function will set the parents on each gameDictEntry.
 * @param {Object} games - A games object (e.g. systems[system].games).
 * @param {Array<Object>} arr - An array that will be populated by the function.
 * @param {Array<string>} parents - The current parents.
 * @param {boolean} excludeFolders - True if we should include folders.
 */
function getGamesInFolderRecursive(games, arr, parents, excludeFolders) {
    for( var game of Object.keys(games) ) {
        var curParents = parents.slice(0);
        var gameEntry = games[game];
        if( gameEntry.isFolder ) {
            if( !excludeFolders ) {
                gameEntry = JSON.parse( JSON.stringify(gameEntry ));
                gameEntry.parents = curParents;
                arr.push( gameEntry );
            }
            curParents.push( gameEntry.game );
            getGamesInFolderRecursive(gameEntry.games, arr, curParents, excludeFolders); // takes care of playlist
        }
        else {
            gameEntry = JSON.parse( JSON.stringify(gameEntry ));
            gameEntry.parents = curParents;
            arr.push( gameEntry );
        }
    }
}

/**
 * Filter a game object to only include folders/games.
 * In this case a playlist is considered a game.
 * @param {Object} games - A games object (e.g. systems[system].games).
 * @param {boolean} [getFolders] - True if we are getting folders, false if we are getting games.
 * @returns {Object} The filtered games object.
 */
function filterGameTypes( games, getFolders ) {
    var newObj = {};
    for( var game of Object.keys(games) ) {
        if( (games[game].isFolder && getFolders) || (!games[game].isFolder && !getFolders) ) {
            newObj[game] = games[game];
        }
    }
    return newObj;
}

/**
 * Remove playlists (Filter out).
 * @param {Object} games - A games object (e.g. systems[system].games).
 * @returns {Object} The filtered games object.
 */
function removePlaylists( games ) {
    var newObj = {};
    for( var game of Object.keys(games) ) {
        if( (!games[game].isPlaylist) ) {
            newObj[game] = games[game];
        }
    }
    return newObj;
}

/**
 * Remove not downloaded (Filter out).
 * @param {Object} games - A games object (e.g. systems[system].games).
 * @returns {Object} The filtered games object.
 */
function removeNotDownloaded( games ) {
    var newObj = {};
    for( var game of Object.keys(games) ) {
        if( (!games[game].status) ) {
            newObj[game] = games[game];
        }
    }
    return newObj;
}

/**
 * Extract a parents array from folder menus.
 * @param {boolen} [old] - True if this is an old list (changes looked for).
 * @param {HTMLElement} [modal] - The modal containing the menus.
 * @param {Array<HTMLElement>} [folderDropdowns] - The dropdowns.
 * @returns {Array<string>} A list of the parents in order.
 */
function extractParentsFromFolderMenu(old, modal, folderDropdowns) {
    if( !modal ) modal = document.querySelector(".modal");
    if( !folderDropdowns ) folderDropdowns = modal.querySelectorAll("#" + (old ? "old-" : "") + "folder-select-container select");
    var parents = [];
    for( var i=0; i<folderDropdowns.length; i++ ) {
        var currentDropdown = folderDropdowns[i];
        var value = currentDropdown.options[currentDropdown.selectedIndex].value;
        if(value) {
            parents.push( value );
        }
    }
    return parents;
}

/**
 * Extract items from a playlist container.
 * @param {HTMLElement} [modal] - The modal containing the playlists.
 * @returns {Array<Array<String>>} An array of arrays of items.
 */
function extractItemsfromPlaylistContainer(modal) {
    if( !modal ) modal = document.querySelector(".modal");
    var tracks = modal.querySelectorAll(".playlist-select-container");
    var playlists = [];
    for( var i=0; i<tracks.length; i++ ) {
        var itemPath = extractParentsFromFolderMenu( false, modal, tracks[i].querySelectorAll("select") );
        if( itemPath.length ) {
            playlists.push( itemPath );
        }
    }
    return playlists
}

/**
 * Create position indicator.
 * @param {number} currentPosition - The current position.
 * @param {number} maxPosition - The max position.
 * @returns {HTMLElement} The position indicator.
 */
function createPositionIndicator(currentPosition, maxPosition) {
    var positionDiv = document.createElement("div");
    positionDiv.classList.add("position-indicator");
    var currentPositionSpan = document.createElement("span");
    currentPositionSpan.classList.add("current-position");
    currentPositionSpan.innerText = currentPosition;
    positionDiv.appendChild(currentPositionSpan);
    positionDiv.innerHTML += "/";
    var maxPositionSpan = document.createElement("span");
    maxPositionSpan.classList.add("max-position");
    maxPositionSpan.innerText = maxPosition;
    positionDiv.appendChild(maxPositionSpan);
    return positionDiv;
}

/**
 * Create a ROM Candidate menu.
 * @param {string} rom - The current ROM. 
 * @param {Array<string>} romCandidates - The list of ROM candidates.
 * @returns {HTMLElement} A ROM candidate dropdown wrapped by a label.
 */
function createRomCandidateMenu( rom, romCandidates ) {
    return createMenu( rom, romCandidates ? romCandidates : [], "rom-candidate-select", "Installed ROM: " );
}

/**
 * Create a playlist menu.
 * @param {Array<HTMLElement>} gameDictEntries - A list of game dict entries with parents included.
 * @returns {HTMLElement} A playlist element (several folder dropdowns) wrapped by a Label.
 */
function createPlaylistMenu( gameDictEntries ) {
    var playlistElement = document.createElement("div");
    playlistElement.setAttribute("id", "playlist-container");
    // Add and Update also build this hidden field on stations without Media.
    if( !systemsDict.media ) return addLabel(playlistElement, "Playlist: ");

    if( !gameDictEntries ) {
        gameDictEntries = [];
    }

    // always have at least one element for adding
    gameDictEntries.push( { game: "", parents: [] } );

    for( var i=0; i<gameDictEntries.length; i++ ) {
        var currentParents = gameDictEntries[i].parents.slice(0);
        currentParents.push(gameDictEntries[i].game);
        var folderMenu = createFolderMenu( currentParents, "media", false, false, true, true, null, true, true, i );
        playlistElement.appendChild(folderMenu);
    }
    
    return addLabel(playlistElement, "Playlist: ");
}

/**
 * Create a menu for folders.
 * @param {Array} parents - A list of the current parents (folders) - it is ok if there are "" items in the parents array, they will be removed.
 * @param {string} system - The system the menu is for.
 * @param {boolen} [old] - True if this is an old list (changes id).
 * @param {boolean} [required] - True if the dropdowns are required.
 * @param {boolean} [onlyWithGames] - True if we should only show systems with games in the menu.
 * @param {boolean} [onlyWithRealGames] - True if we should only show systems with real games in the menu.
 * @param {HTMLElement} [helperElement] - An element that contains other dropdowns (like the old dropdown) that we may need to change.
 * @param {boolean} [onlyWithLeafNodes] - True if we only want to show "leaf nodes" (only impacts the game menu) - i.e. empty folders or games - if onlyWithGames is true (which it should be when this is), then we won't ever selected a leaf node as a folder, so that's why it is only needed for the game menu.
 * @param {boolean} [isForPlaylist] - True if this is a folder menu for a playlist container.
 * @param {number} [playlistId] - The index of the playlist.
 * @param {boolean} [displaySaveOld] - Alter the label for the save to say current.
 * @returns {HTMLElement} An element containing dynamic folder dropdowns wrapped by a label.
 */
function createFolderMenu( parents, system, old, required, onlyWithGames, onlyWithRealGames, helperElement, onlyWithLeafNodes, isForPlaylist, playlistId, displaySaveOld ) {
    // We will have a dropdown for each possible folder
    var count = 0;
    var currentParents = [];
    parents = parents.slice(0);
    parents.push(null); // this will be the value that can be selected as the next child
    var dropdownContainer = document.createElement("span");
    var playlistId;
    if( !isForPlaylist ) {
        dropdownContainer.setAttribute("id", (old ? "old-" : "") + "folder-select-container");
    }
    else {
        if(playlistId == undefined) playlistId = document.querySelectorAll(".modal .playlist-select-container").length;
        dropdownContainer.classList.add("playlist-select-container");
        dropdownContainer.setAttribute("id", "playlist-select-container-" + playlistId);
    }
    for( var parent of parents ) {
        if( parent !== "" ) {
            var isFolder = getGamesInFolder(currentParents, system) ? true : false;

            // If the selected item is a folder, we will have options, but otherwise we will not
            var options = [];
            if( isFolder ) {

                // we can have a folder menu that actually allows leaf nodes to be selected which is what we are doing
                // getGamesInFolder importantly filters out any non-folders like ""
                if( !isForPlaylist ) {
                    // folders only
                    options = Object.keys(filterGameTypes(getGamesInFolder(currentParents, system), true));
                }
                else {
                    options = Object.keys(removePlaylists(getGamesInFolder(currentParents, system)));
                }

                // current selected should always take into account if one or both of these parameters exist
                if( options && onlyWithGames ) {
                    options = options.filter( function(option) {
                        var currentParentsCopy = currentParents.slice(0);
                        currentParentsCopy.push(option);
                        var currentOptionIsFolder = getGamesInFolder(currentParentsCopy, system) ? true : false;
                        if( currentOptionIsFolder )
                            return Object.keys(getGamesInFolder(currentParentsCopy, system)).length > 0;
                        return true; // allow games - they'll be filtered out later
                    } );
                }
                if( options && onlyWithRealGames ) {
                    options = options.filter( function(option) {
                        var currentParentsCopy = currentParents.slice(0);
                        currentParentsCopy.push(option);
                        var currentOptionIsFolder = getGamesInFolder(currentParentsCopy, system) ? true : false;
                        if( currentOptionIsFolder )
                            return folderContainsRealGames(getGamesInFolder(currentParentsCopy, system));
                        return true; // allow games - they'll be filtered out later
                    } );
                }

                if( !helperElement ) helperElement = document.querySelector(".modal");
                // Don't allow a folder to be put inside itself basically
                // if there is an old menu and the current item is a folder
                // make sure we don't allow that folder to become the selected folder in the new menu - i.e. exclude it as an item
                if( !isForPlaylist && !old && helperElement && helperElement.querySelector("#old-game-select") && helperElement.querySelector("#old-folder-select-container") ) {
                    var oldSystem = helperElement.querySelector("#old-system-select");
                    var newSystem = helperElement.querySelector("#system-select");
                    oldSystem = oldSystem.options[oldSystem.selectedIndex].value;
                    newSystem = newSystem.options[newSystem.selectedIndex].value;

                    if( oldSystem == newSystem ) {
                        var oldParents = extractParentsFromFolderMenu(true, helperElement);
                        var oldGameSelect = helperElement.querySelector("#old-game-select");
                        oldParents.push( oldGameSelect.options[oldGameSelect.selectedIndex].value );
                        options = options.filter( function(option) {
                            var currentParentsCopy = currentParents.slice(0);
                            currentParentsCopy.push(option);
                            return JSON.stringify(oldParents) != JSON.stringify(currentParentsCopy);
                        } );
                    }
                }

            }

            if( options.length ) { // there are no subfolders so no dropdown

                options.unshift("");
                var dropdownId;
                if( isForPlaylist ) {
                    dropdownId = "playlist-select-" + playlistId + "-" + count;
                }
                else {
                    dropdownId = (old ? "old-" : "") + "folder-select-" + count;
                }
                var dropdown = createMenu( parent, options, dropdownId, "Select Folder " + count, function() {
                    // get my index
                    // get all my parents including me
                    // redraw the dropdowns with the parents set as such
                    var myIndex = this.getAttribute("id");
                    var modal = document.querySelector(".modal");
                    var digitRegex = /-(\d+)$/;
                    var match = digitRegex.exec(myIndex);
                    myIndex = match[1];
                    var newParents = [];
                    for( var i=0; i<=myIndex; i++ ) {
                        var currentDropdownId = isForPlaylist ? "playlist-select-" + playlistId + "-" : (old ? "old-" : "") + "folder-select-";
                        var currentDropdown = modal.querySelector( "#" + currentDropdownId + i );
                        newParents.push( currentDropdown.options[currentDropdown.selectedIndex].value );
                    }

                    // for a playlist, add another playlist option when the last one gets a selected value
                    var allPlaylistSelects = document.querySelectorAll(".modal .playlist-select-container");
                    if( isForPlaylist ) { 
                        var lastPlaylistId = digitRegex.exec( allPlaylistSelects[allPlaylistSelects.length-1].getAttribute("id") )[1];
                        if( isForPlaylist && (myIndex > 0 || newParents[0] != "") && playlistId == lastPlaylistId ) {
                            document.querySelector(".modal #playlist-container").appendChild( createFolderMenu( [], "media", false, false, true, true, null, true, true, parseInt(lastPlaylistId) + 1 ) );
                        }
                    }

                    var newFolderMenu;
                    // for a playlist, first element set to null, remove 
                    if( isForPlaylist && newParents[0] == "" && allPlaylistSelects.length > 1 ) {
                        this.parentNode.parentNode.parentNode.parentNode.removeChild( this.parentNode.parentNode.parentNode );
                    }
                    else {
                        newFolderMenu = createFolderMenu( newParents, system, old, required, onlyWithGames, onlyWithRealGames, null, onlyWithLeafNodes, isForPlaylist, playlistId, displaySaveOld );
                        this.parentNode.parentNode.parentNode.replaceWith( newFolderMenu );
                    }
                    
                    // select folders further in if we have to due to leafnodes or real games only
                    if( !isForPlaylist && (onlyWithLeafNodes || onlyWithRealGames) ) {
                        newParents = newParents.filter( el => el != "" );
                        var testGameSelect = createGameMenu(null, system, false, false, newParents, onlyWithRealGames, onlyWithLeafNodes);
                        while( !testGameSelect.querySelector("select").options.length ) {
                            var folderSelects = newFolderMenu.querySelectorAll("select");
                            newParents.push(folderSelects[folderSelects.length-1].options[1].value);
                            var oldFolderMenu = newFolderMenu;
                            newFolderMenu = createFolderMenu( newParents, system, old, required, onlyWithGames, onlyWithRealGames, null, onlyWithLeafNodes, isForPlaylist, playlistId, displaySaveOld );
                            oldFolderMenu.replaceWith( newFolderMenu );
                            testGameSelect = createGameMenu(null, system, false, false, newParents, onlyWithRealGames, onlyWithLeafNodes);
                        }
                    }

                    if( !isForPlaylist ) {
                        // If there are any game menus below the folders, trigger them to change
                        var gameSelect = modal.querySelector("#" + (old ? "old-" : "") + "game-select");
                        if( gameSelect ) { // See important note : this means onlyWithGames should be true
                            var parentsForGameMenu = extractParentsFromFolderMenu(old);
                            // Get the game element that is selected - it must be available for this folder though
                            var selectedGameElement = document.querySelector('.system[data-system="'+system+'"] .game.selected[data-parents="'+parentsArrayToString(parentsForGameMenu)+'"]');

                            var selectedGame = null;
                            if( selectedGameElement ) {
                                selectedGame = decodeURIComponent(selectedGameElement.getAttribute("data-game"));
                            }
                            // If onlyWithRealGames or onlyWithLeafNodes is true, and the selected element doesn't mater that criteria, we would next
                            // look for any game in the folder. But that's the same as letting the select menu just not have a valid selected value by default.
                            
                            // See if we can get a selected game within the folder
                            var newGameSelect = createGameMenu(selectedGame, system, old, gameSelect.hasAttribute("required"), parentsForGameMenu, onlyWithRealGames, onlyWithLeafNodes, displaySaveOld);
                            gameSelect.parentNode.replaceWith( newGameSelect );
                            var newGameSelectMenu = newGameSelect.querySelector("select");
                            selectedGame = newGameSelectMenu.options[newGameSelectMenu.selectedIndex].value;

                            var saveSelect = modal.querySelector("#save-select");
                            if( saveSelect && !old ) {
                                var currentSave = null;
                                if( selectedGameElement ) {
                                    var currentSaveElement = selectedGameElement.querySelector(".current-save");
                                    if( currentSaveElement ) currentSave = currentSaveElement.innerText;
                                }
                                saveSelect.parentNode.replaceWith( createSaveMenu( currentSave, system, selectedGame, saveSelect.hasAttribute("required"), parentsForGameMenu, displaySaveOld ) );
                            }
                        }

                        ensureSystemMenuIsCorrectBasedOnIfOldGameIsPlaylist( modal, old );
                        // when we change an old menu - be it system, game or folder, we need to make sure that the new folder menu has all options available
                        // to do this, just regenerate the new folder menu
                        ensureNewFolderMenuHasCorrectOptions( modal, old );
                        ensureRomInputAndPlaylistSelectIsDisplayedOrHidden( modal, old );
                    }
                }, required );
                currentParents.push(parent);
                count++;
                dropdownContainer.appendChild(dropdown);
            }
        }
    }
    return addLabel(dropdownContainer, (old ? "Current " : "") + "Folder: ");
}

/**
 * Create an input element for a ROM file.
 * @param {boolean} [required] - If the field is required.
 * @returns {HTMLElement} An input element wrapped by a label.
 */
function createRomFileInput(required) {
    return createInput( null, "rom-file-input", "ROM File", "file", required );
}

/**
 * Create an input element for a save file.
 * @param {string} [defaultValue] - The default value of the element.
 * @param {boolean} [required] - If the field is required.
 * @returns {HTMLElement} An input element wrapped by a label.
 */
function createSaveInput( defaultValue, required ) {
    return createInput( defaultValue, "save-input", "Save: ", null, required );
}

/**
 * Create a select element containing saves.
 * @param {string} [selected] - The save selected by default.
 * @param {string} system - The system the saves are for.
 * @param {string} game - The game the saves are for.
 * @param {boolean} [required] - If the field is required.
 * @param {Array<string>} parents - The games the saves are for.
 * @param {boolean} [displaySaveOld] - Alter the label for the save to say current.
 * @returns {HTMLElement} - A select element containing the necessary keys wrapped by a label.
 */
function createSaveMenu( selected, system, game, required, parents, displaySaveOld ) {
    return createMenu( selected, Object.keys(getGamesInFolder( parents, system )[game].saves), "save-select", (displaySaveOld ? "Current " : "") + "Save: ", null, required );
}

// The picker lives only as long as this system and type are selected. A late
// response for a removed picker must never change a different import.
function showDiscPicker(form, submit) {
    var updating = form.id === "update-game-form";
    var system = form.querySelector(updating ? "#old-system-select" : "#system-select").value;
    var name = !updating && form.querySelector("#game-input");
    var picker = document.createElement("div");
    picker.id = "disc-inputs";
    var drives = createMenu(null, [], "disc-select", "Disc: ", selectDisc, true);
    var tracks = createMenu(null, [], "disc-track", "Track: ", selectTrack, true);
    var drive = drives.querySelector("select");
    var track = tracks.querySelector("select");
    var feedback = document.createElement("div");
    var status = document.createElement("span");
    status.setAttribute("role", "status");
    var retry = createButton("Scan Again", scan);
    feedback.append(status, retry);
    picker.append(drives, tracks, feedback);
    form.insertBefore(picker, submit);
    var discs;

    function selectTrack() {
        var disc = discs[drive.selectedIndex];
        var item = disc.tracks[track.selectedIndex];
        picker.value = {id: disc.id, track: item.number};
        if( name && (!name.value || name.value === picker.suggestion) ) {
            var title = disc.kind === "windows" ? disc.label || item.title : disc.label + " - " + item.title;
            picker.suggestion = name.value = title.replace(/[_/]+/g, " ").trim();
            name.oninput();
        }
        submit.disabled = false;
    }

    function selectDisc() {
        var disc = discs[drive.selectedIndex];
        tracks.classList.toggle("hidden", disc.kind === "windows");
        tracks.firstElementChild.textContent = disc.kind === "dvd" ? "DVD Title" : "Track";
        track.length = 0;
        var longest = 0;
        for( var item of disc.tracks ) {
            var duration = item.seconds > 0 ? " · " + formatMediaTime(Math.round(item.seconds)) : "";
            track.add(new Option(item.title + duration, item.number));
            if( disc.kind === "dvd" && item.seconds > longest ) {
                longest = item.seconds;
                track.selectedIndex = track.length - 1;
            }
        }
        selectTrack();
    }

    function scan() {
        if( makingRequest ) return;
        picker.value = null;
        submit.disabled = retry.disabled = true;
        drives.classList.add("hidden");
        tracks.classList.add("hidden");
        status.textContent = "Reading the disc on GuyStation…";
        // Use the same storage station as the game request in Samba mode.
        makeRequest("GET", "/disc", {system: system, omitSystems: true}, scanned, scanned, false, true);
    }

    function scanned(text) {
        if( !picker.closest(".modal") ) return;
        retry.disabled = false;
        var result;
        try { result = JSON.parse(text); } catch(err) {}
        if( !result || result.status !== "success" || !Array.isArray(result.discs) ) {
            status.textContent = result && result.message || "Could not read the disc. Check the drive and scan again.";
            return;
        }
        discs = result.discs.filter(disc => disc.tracks && disc.tracks.length);
        if( !discs.length ) {
            status.textContent = system === "pc" ? "Insert a Windows game disc in GuyStation." : "Insert a DVD or audio CD in GuyStation.";
            return;
        }
        drive.length = 0;
        for( var disc of discs ) drive.add(new Option((disc.label || disc.tracks[0].title) + " · " + disc.drive, disc.id));
        drives.classList.remove("hidden");
        status.textContent = updating ? "This replaces the current copy. Leave the disc in until the update finishes." :
            "Leave the disc in the drive until the import finishes.";
        selectDisc();
    }
    scan();
}

function createTypeMenu( selected, options, required ) {
    return createMenu( selected, options, "type-select", "Type: ", function() {
        var form = this.closest("#add-game-form");
        updateAddGameInputs(form, !!form.querySelector("#disc-inputs"));
    }, required );
}

function updateAddGameInputs(form, useDisc) {
    var type = form.querySelector("#type-select").value;
    var system = form.querySelector("#system-select").value;
    var canImport = type === "Game" && (system === "pc" || system === "media");
    useDisc = canImport && useDisc;
    form.classList.toggle("disc-available", canImport);
    form.querySelector("#rom-file-input").parentNode.classList.toggle("hidden", type !== "Game" || useDisc);
    form.querySelector("#rom-download-input").parentNode.classList.toggle("hidden", type !== "Game" || useDisc);
    form.querySelector("#playlist-container").parentNode.classList.toggle("hidden", type !== "Playlist");
    setDiscInput(form, useDisc);
}

function createDiscButton(form) {
    var button = createButton("", function() {
        if( makingRequest ) return;
        var useDisc = !form.querySelector("#disc-inputs");
        if( form.id === "add-game-form" ) updateAddGameInputs(form, useDisc);
        else setDiscInput(form, useDisc);
    });
    button.id = "take-from-disc";
    return button;
}

function setDiscInput(form, useDisc) {
    var discButton = form.querySelector("#take-from-disc");
    var submit = form.querySelector("#add-game-submit, #update-game-submit");
    form.classList.toggle("disc-active", useDisc);
    discButton.setAttribute("aria-expanded", String(useDisc));
    discButton.innerHTML = useDisc ? "Use File or URL" : '<i class="fas fa-compact-disc" aria-hidden="true"></i> Take From Disc';
    var picker = form.querySelector("#disc-inputs");
    if( picker ) {
        var name = form.querySelector("#game-input");
        if( name.value === picker.suggestion ) {
            name.value = "";
            name.oninput();
        }
        picker.remove();
        submit.disabled = false;
    }
    if( useDisc ) showDiscPicker(form, submit);
}

/**
 * Add a label to an element.
 * @param {HTMLElement} element - The element to attach a label to.
 * @param {string} text - The label text.
 * @returns {HTMLElement} A label element wrapping the input element.
 */
function addLabel( element, text ) {
    var label = document.createElement("label");
    var id = element.getAttribute("id");
    label.setAttribute("for", id);
    var labelText = document.createElement("span");
    labelText.innerText = (text || "").replace(/:\s*$/, "");
    label.appendChild(labelText);
    label.appendChild(element);
    return label;
}

/**
 * Create an input element.
 * @param {string} [defaultValue] - The default value of the element.
 * @param {string} [id] - The id of the element.
 * @param {string} [label] - The label text for the element.
 * @param {string} type - The type attribute of the element.
 * @param {boolean} required - If the field is required.
 * @returns {HTMLElement} An input element wrapped by a label.
 */
function createInput( defaultValue, id, label, type, required ) {
    var input = document.createElement("input");
    input.type = type ? type : "text";
    if( defaultValue ) {
        if( type == "checkbox" || type == "radio" ) {
            if( defaultValue ) input.setAttribute("checked", "true");
        }
        else input.value = defaultValue;
    }
    if(id) input.setAttribute("id", id);
    if( required ) {
        input.setAttribute("required", "required");
    }
    return addLabel( input, label );
}

/**
 * Create a select element. 
 * @param {string} [selected] - Which element should be selected by default.
 * @param {Array<string>} options - A list of options for the select.
 * @param {string} [id] - The id of the element.
 * @param {string} [label] - The label text of the menu.
 * @param {Function} [onchange] - The onchange function for the menu.
 * @param {boolean} [required] - If the field is required.
 * @returns {HTMLElement} - A select element wrapped by a label.
 */
function createMenu( selected, options, id, label, onchange, required ) {
    var select = document.createElement("select");
    if(id) select.setAttribute("id", id);
    if( onchange ) {
        select.onchange = onchange;
    }
    if( required ) {
        select.setAttribute("required", "required");
    }
    for(var i=0; i<options.length; i++) {
        var option = document.createElement("option");
        option.value = options[i];
        option.text = options[i];
        if(options[i] == selected) {
            option.selected = "selected";
        }
        select.appendChild(option);
    }
    return addLabel( select, label );
}

/**
 * Create a button element.
 * @param {string} label - The label text of the button 
 * @param {function} [onclick] - The callback function to run on click - it won't be available until all the required fields have a value
 * @param {Array<HTMLElement>} [requiredInputFields] - An array of input fields that are required to have values before this button can be used.
 * @returns {HTMLElement} A button element.
 */
function createButton( label, onclick, requiredInputFields ) {
    var button = document.createElement("button");
    button.innerHTML = label;
    
    if( requiredInputFields ) {
        button.classList.add("inactive");
        var listener = function() { 
            // select fields always have some value
            var allOk = true;
            for( var i=0; i<requiredInputFields.length; i++ ) {
                if( !requiredInputFields[i].value ) {
                    allOk = false;
                    break;
                }
            }
            if( allOk ) {
                button.classList.remove("inactive");
                button.onclick = onclick;
            }
            else {
                button.classList.add("inactive");
                button.onclick = null;
            }
        };
        for( var i=0; i<requiredInputFields.length; i++ ) {
            requiredInputFields[i].onchange = listener;
            requiredInputFields[i].oninput = listener;
        }
    }
    else {
        button.onclick = onclick;
    }

    return button;
}

/**
 * Create a warning.
 * @param {string} text - The text for the warning.
 * @returns {HTMLElement} A div element containing the warning.
 */
function createWarning( text ) {
    var warning = document.createElement("div");
    warning.innerText = text;
    warning.classList.add("warning");
    return warning;
}

/**
 * Create a form title.
 * @param {string} title - The title of the form.
 * @returns {HTMLElement} A h2 element containing the title.
 */
function createFormTitle( title ) {
    var element = document.createElement("h2");
    element.innerText = title;
    return element;
}

function createMenuForm(id, title) {
    const form = document.createElement("div");
    form.id = id;
    form.className = "menu-form";
    form.appendChild(createFormTitle(title));
    return form;
}

/**
 * Launch a modal.
 * @param {HTMLElement} element - The element within the modal.
 * @param {Function} [closeModalCallbackFunction] - A function to set the global closeModalCallback to after any current modal has closed.
 * @param {boolean} [force] - Allow launch during a request - should only happen from a server side request.
 */
function launchModal( element, closeModalCallbackFunction, force ) {
    if( !makingRequest || force ) {
        if( window.guystationScreensaver ) window.guystationScreensaver.reset();
        if( window.padNavigation ) window.padNavigation.rememberParent(element);
        closeModal(force); // Close any current modal
        if( closeModalCallbackFunction ) {
            closeModalCallback = closeModalCallbackFunction;
        }
        var modal = document.createElement("div");
        modal.classList.add("modal");
        modal.appendChild(element);
        keyboardMenuRepeat.direction = null;
        gamepadMenuRepeats.length = 0;
        disableMenuControls = true;
        enableModalControls = true;
        document.body.appendChild(modal);
        if( element.onModalOpen ) closeModalCallback = element.onModalOpen();
        // set timeout to force draw prior
        setTimeout( function() { 
            if( !modal.classList.contains("modal") ) return;
            modal.classList.add("modal-shown");
            document.body.classList.add("modal-open");
        }, 0 );
        modal.onclick = function(e) { e.stopPropagation(); };
        document.body.onclick = function() { closeModal(); };
        if( window.padNavigation ) window.padNavigation.changed();
    }
}

/**
 * Close the modal on the page.
 * @param {boolean} [force] - Allow close during a request - should only happen from a server side request.
 */
function closeModal(force) {
    if( !makingRequest || force ) {
        var modal = document.querySelector(".modal");
        if( modal ) {
            var fromPad = modal.classList.contains("pad-active");
            if( modal.exitTouchFullscreen ) modal.exitTouchFullscreen();
            modal.classList.remove("modal"); // We need to do this as to not get it mixed up with another modal
            modal.classList.add("dying-modal"); // Dummy modal class for css
            modal.classList.remove("modal-shown");
            document.body.classList.remove("modal-open");
            // sometimes a modal callback will check for an active modal, so it is important this comes after
            // we remove the modal class and add dying-modal
            if( closeModalCallback ) {
                closeModalCallback();
                closeModalCallback = null;
            }
            function removeModal() {
                if( modal && modal.parentElement ) {
                    modal.parentElement.removeChild(modal);
                    if( !document.querySelector(".modal") ) {
                        disableMenuControls = false;
                        enableModalControls = false;
                        if( pendingPipUrl ) setTimeout(showPendingPipShare, 0);
                    }
                }
            }
            // A controller can back out twice or reopen a form during the fade.
            if( fromPad ) removeModal();
            else setTimeout(removeModal, 500);
            document.body.onclick = closeMenu;
            if( window.padNavigation ) window.padNavigation.changed();
        }
    }
}

/**
 * Alert that an error took place.
 * @param {string} message - The message to display.
 */
function alertError(message) {
    if( ! message ) message = "An error has ocurred.";
    createToast(message, "failure");
}

/**
 * Alert that a success took place.
 * @param {string} message - The message to display.
 */
function alertSuccess(message) {
    createToast(message, "success");
}

/**
 * Create a toast.
 * @param {string} message - The message to display in the toast.
 * @param {string} [type] - The type of toast (success or failure).
 * @param {boolean} [html] - True if the message is in HTML.
 * @param {HTMLElement} [container] - Keep the message inside a fullscreen viewer.
 */
function createToast(message, type, html, container) {
    var toast = document.createElement("div");
    toast.classList.add("toast");
    if( message && message.nodeType ) toast.appendChild(message);
    else if( html ) toast.innerHTML = message;
    else toast.innerText = message;
    var appendElement = container || document.querySelector(".black-background");
    if( !appendElement && (document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement) ) appendElement = document.querySelector(".screencast-wrapper");
    if( !appendElement ) appendElement = document.body;
    appendElement.appendChild(toast);
    setTimeout( function() { // Timeout for opacity
        toast.classList.add("toast-shown");
        setTimeout( function() { // Timeout until hiding
            toast.classList.remove("toast-shown");
            setTimeout( function() { // Timeout until removing
                toast.remove();
            }, 500 ); // Make sure this matches the css
        }, 4000 )
    }, 0 ); // Set timeout to add the opacity transition
}

function remoteModeAppliesToSystem(system) {
    return !isServer && (system === "browser" || system === "media") && window.localStorage.guystationRemoteMode === "true";
}

function systemLaunchTarget(control) {
    var shelf = control.closest(".system");
    return remoteModeAppliesToSystem(shelf.dataset.system) ? shelf.querySelector(".game.selected") : control;
}

function isLocalBrowserLink(siteUrl) {
    if( !siteUrl ) return false;
    var url;
    try { url = new URL(siteUrl, window.location.href); } catch(err) { return false; }
    if( url.protocol === "file:" ) return true;
    if( url.protocol !== "http:" && url.protocol !== "https:" ) return false;

    var host = url.hostname.replace(/\.$/, "");
    if( host === window.location.hostname.replace(/\.$/, "") ) return true;
    if( host.startsWith("[") ) {
        return host === "[::1]" || /^\[(?:f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):/.test(host);
    }
    if( !host.includes(".") || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".home.arpa") ) return true;
    // URL normalizes IPv4 literals before we check loopback, private and link-local ranges.
    if( !/^\d+\.\d+\.\d+\.\d+$/.test(host) ) return false;
    var octets = host.split(".").map(Number);
    return host === "0.0.0.0" || octets[0] === 127 || octets[0] === 10 ||
        (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
        (octets[0] === 192 && octets[1] === 168) || (octets[0] === 169 && octets[1] === 254);
}

function remoteModeOpensItemLocally(row) {
    return !!row && !row.hasAttribute("data-local-link") && remoteModeAppliesToSystem(gameSourceSystem(row));
}

function localMenuItemLauncher(row, system) {
    if( !row ) return;
    if( system !== "media" && system !== "browser" ) return;
    var game = decodeURIComponent(row.getAttribute("data-game"));
    var parents = parentsStringToArray(row.getAttribute("data-parents"));
    if( system === "browser" ) {
        if( !row.hasAttribute("data-is-folder") ) return function(fromRemoteMode) {
            return openRemoteMediaBrowser(system, fromRemoteMode, {game, parents});
        };
        return;
    }
    var playGroup = row.hasAttribute("data-is-folder") || row.hasAttribute("data-is-playlist");
    if( playGroup ) {
        parents.push(game);
        game = Object.keys(getMediaTracks(system, parents))[0];
    }
    if( game ) return function(fromRemoteMode) {
        if( document.querySelector(".modal #remote-media-form") ) return false;
        autoplayMedia = playGroup;
        displayRemoteMedia(system, game, parents, false, fromRemoteMode);
        return !!document.querySelector(".modal #remote-media-form");
    };
}

// Both a cover press and Launch On use the receiving menu's preferences.
function menuLaunchMode(row, system) {
    if( remoteModeOpensItemLocally(row) ) return "local";
    if( shadowModeEnabled() && !row.hasAttribute("data-local-link") &&
        (!shadowSystems || shadowSystems.has(system)) ) return "shadow";
    return "tv";
}

async function launchOnThisDevice(target, row, reply, prepareSwitch) {
    var mode = target.mode === "screencast" ? "tv" : target.mode === "shadow" ? "shadow" : menuLaunchMode(row, target.system);
    var outcome;
    async function prepare() {
        if( prepareSwitch ) outcome = await prepareSwitch(mode);
        return !outcome;
    }
    if( mode === "local" ) {
        var launch = localMenuItemLauncher(row, target.system);
        if( !launch ) return reply("unavailable");
        if( target.system === "browser" && !/^https?:\/\//i.test(shadowGameEntry(target).siteUrl) ) return reply("unavailable");
        if( !await prepare() ) return reply(outcome);
        var opened = await launch(true);
        return reply(opened ? "started" : target.system === "browser" && typeof gsExtensionRunScript === "undefined" ? "blocked" : "failed");
    }
    if( mode === "shadow" ) {
        if( !await prepare() ) return reply(outcome);
        return openShadowLaunch(row, true, {deviceReply: reply});
    }
    if( shadowLaunchLocks[target.system] ) return reply("locked");
    var cast = target.mode === "screencast" && !isServer;
    var started = await launchGame(target.system, target.game, target.parents, null, cast, null, undefined, {
        beforeLaunch: prepare, onQuitRequired: () => { outcome = "requireQuit"; }
    });
    reply(started ? "started" : outcome || "failed");
}

function launchMenuGameOnServer(row) {
    if( row.hasAttribute("data-status") ) return;
    var system = gameSourceSystem(row);
    var game = decodeURIComponent(row.getAttribute("data-game"));
    var parents = parentsStringToArray(row.getAttribute("data-parents"));
    if( row.hasAttribute("data-is-folder") ) {
        if( system !== "media" ) return;
        parents.push(game);
        game = Object.keys(getMediaTracks(system, parents))[0];
        if( !game ) return;
    }
    launchGame(system, game, parents, null, remoteModeAppliesToSystem(system));
}

// A successful launch redraws the menu, so match taps by game path across DOM replacements.
function activateMenuItem(source, element, selected, clickCount) {
    if( !element || element.hasAttribute("data-status") || element.hasAttribute("data-is-folder") ) {
        menuLaunchTaps.delete(source);
        if( selected && element && element.hasAttribute("data-disc-error") ) alertError(element.dataset.discError);
        if( selected && element && element.hasAttribute("data-is-folder") ) document.querySelector("#launch-game").click();
        return;
    }
    var system = gameSourceSystem(element);
    var game = element.getAttribute("data-game");
    var parents = parentsStringToArray(element.getAttribute("data-parents") || "");
    if( !game && (system === "media" || element.closest(".system").hasAttribute("data-is-recent") ||
        element.closest(".system").hasAttribute("data-is-favorites")) ) {
        menuLaunchTaps.delete(source);
        return;
    }
    if( game !== null ) game = decodeURIComponent(game);
    var target = JSON.stringify([system, game, parents]);
    var now = performance.now();
    var tap = menuLaunchTaps.get(source);
    var doubleTap = !isServer && tap && target === tap.target && (clickCount === 2 || now - tap.time <= DOUBLE_TAP_TIME);
    if( doubleTap ) {
        menuLaunchTaps.delete(source);
    } else {
        tap = { target: target, time: now };
        menuLaunchTaps.set(source, tap);
    }
    var mode = game && menuLaunchMode(element, system);
    if( mode === "local" ) {
        if( selected && !tap.openedLocally && !makingRequest ) {
            var openLocally = localMenuItemLauncher(element, system);
            if( openLocally ) {
                tap.openedLocally = true;
                openLocally(true);
            }
        }
        return tap;
    }
    // Remote Mode gets first choice of local items. The rocket remains an
    // explicit TV launch. Never fall through to the TV if Shadow fails.
    if( mode === "shadow" ) {
        if( selected && !tap.openedShadow && !makingRequest ) {
            tap.openedShadow = true;
            openShadowLaunch(element, true);
        }
        return tap;
    }
    if( selected && !tap.launch ) tap.launch = launchGame(system, game, parents);
    if( doubleTap ) requestMenuScreencast(tap);
    return isServer ? null : tap;
}

function requestMenuScreencast(tap) {
    if( !tap.launch || tap.requested ) return;
    tap.requested = true;
    tap.launch.then(function(launched) {
        if( launched && !makingRequest && !document.querySelector(".modal") ) displayPreferredScreencast();
    });
}

/**
 * Launch a game.
 * @param {string} system - The system to launch the game on.
 * @param {string} game - The game to launch.
 * @param {Array<string>} parents - The parents of the game to launch.
 * @param {Function} [callback] - The optional callback function.
 * @param {boolean} [withScreencast] - Open the viewer for an explicit server launch, including on touch clients.
 * @param {string} [previousMediaTrack] - The track the open media player is advancing from.
 * @param {string} [resumeToken] - Load the selected Quick Resume for this active save.
 * @param {object} [launchContext] - Playback owner, TV session or local callbacks for switching viewers after a launch check.
 * @returns {Promise<boolean>} Whether the requested game launched successfully.
 */
function launchGame( system, game, parents, callback, withScreencast, previousMediaTrack, resumeToken, launchContext ) {
    if( makingRequest ) return Promise.resolve(false);
    if( socket && socket.connected && shadowLaunchLocks[system] ) {
        alertError(shadowLaunchLocks[system]);
        return Promise.resolve(false);
    }
    var {beforeLaunch, onQuitRequired, ...context} = launchContext || {};
    var target = {system, game, parents, ...context};
    // Connecting a screencast and loading controls can outlast a profile switch.
    if( !target.playerId && window.playerProfiles ) target.playerId = window.playerProfiles.id();
    if( resumeToken ) target.resumeToken = resumeToken;
    if( target.tvSessionId || requireManualQuitBeforeSwitching() ) {
        target.requireManualQuit = true;
        if( previousMediaTrack ) target.previousMediaTrack = previousMediaTrack;
    }
    return new Promise(function(resolve) {
        var openedViewer;
        function complete() {
            if( makingRequest ) { resolve(false); return; }
            startRequest(); // Most other functions do this prior since they need to do other things
            var doLaunch = function() {
                makeRequest( "POST", "/launch", target,
                function( responseText ) {
                    var response = JSON.parse(responseText);
                    // An idle catalog poll while the viewer is connecting must not close it before launch.
                    if( openedViewer ) remoteModeViewer = openedViewer;
                    standardSuccess(response, resumeToken ? "Game resumed" : "Game launched", null, null, null, null, null, null, true);
                    resolve(true);
                    if( callback ) callback(response);
                },
                function(responseText) {
                    if( openedViewer && document.querySelector(".modal #remote-screencast-form") === openedViewer ) closeModal(true);
                    standardFailure(responseText);
                    resolve(false);
                });
            };
            // Steam uses Steam Input. A connected server already applied the viewing device's controls.
            if( system === "steam" || (peerConnections.length && isServer) ) doLaunch();
            else {
                autoloadEzProfiles(function() {
                    var controls = gameEzControls(target);
                    if( controls ) target.gameControls = controls;
                    doLaunch();
                });
            }
        }
        function prepareLaunch() {
            if( !beforeLaunch ) return connectAndLaunch();
            beforeLaunch().then(ready => ready ? connectAndLaunch() : resolve(false)).catch(() => resolve(false));
        }
        function connectAndLaunch() {
            if( !isServer && (withScreencast || (window.localStorage.guystationRemoteMode === "true" && !isTouch())) ) {
                var existingViewer = document.querySelector(".modal #remote-screencast-form");
                displayPreferredScreencast(function() {
                    if( !existingViewer ) openedViewer = document.querySelector(".modal #remote-screencast-form");
                    complete();
                }, function() { resolve(false); });
            }
            else complete();
        }
        if( target.requireManualQuit ) {
            startRequest();
            makeRequest("POST", "/launch/check", Object.assign({omitSystems: true}, target), function() {
                endRequest();
                prepareLaunch();
            }, function(responseText) {
                standardFailure(responseText);
                if( onQuitRequired ) onQuitRequired();
                resolve(false);
            });
        }
        else prepareLaunch();
    });
}

/**
 * Quit a game.
 * @param {boolean} [quitModalOnCallback] - True if the modal should be quit after a successful request (used by the browser modal).
 * @param {string} [tvSessionId] - Only quit this specific TV session.
 */
function quitGame(quitModalOnCallback, tvSessionId) {
    if( !makingRequest ) {
        startRequest(); // Most other functions do this prior since they need to do other things
        makeRequest( "POST", "/quit", tvSessionId ? {tvSessionId} : {},
        function( responseText ) { standardSuccess(responseText, "Game quit", null, null, null, null, null, null, quitModalOnCallback ? false : true); },
        function( responseText ) { standardFailure( responseText ) } );
    }
}

/**
 * Go home (suspend a game).
 */
function goHome() {
    if( makingRequest ) return Promise.resolve(false);
    return new Promise(function(resolve) {
        startRequest(); // Most other functions do this prior since they need to do other things
        makeRequest( "POST", "/home", {},
        function( responseText ) { 
            try {
                var message = JSON.parse(responseText);
                updateTVGame(message);
                systemsDict = message.systems;
                if( fullscreenPip != message.fullscreenPip ) {
                    fullscreenPip = message.fullscreenPip;
                    toggleButtons();
                }
                if( message && message.didPause === false ) {
                    goToPlayingGame(); // this won't redraw if we are already on the item. But why would we need it to?
                }
            }
            catch(err) {}
            endRequest();
            resolve(true);
        },
        function( responseText ) { standardFailure( responseText ); resolve(false); } );
    });
}

function openHeldMenuAction(button) {
    if( button.disabled || makingRequest || disableMenuControls || gameInputActive ) return;
    if( button.id === "go-home" ) window.deviceLaunch.openHome();
    else if( button.id === "quit-game" ) displayRunningGames();
}

// These menus can be dismissed just like a local Back press. Keep editors,
// drafts, transfers and in-progress Shadow launches on the receiving screen.
function isReadOnlyMenu(modal) {
    if( !modal || document.getElementById("pad-keyboard") ) return false;
    if( modal.querySelector("#power-options-form, #shadow-games-form, #quick-resume-form, #save-history-form, " +
        "#remote-media-form-screenshots, #launch-on-form, #shadow-launch-form #manage-shadows") ) return true;
    return canDismissMenuPanel(modal.querySelector("#tv-remotes-form, #messaging-form:not([hidden]), #pip-form"));
}

function canDismissMenuPanel(panel) {
    if( !panel || panel.querySelector(".tv-editor, .sending-file, #walkie-talkie[data-state=live], #walkie-talkie[data-state=waiting]") ) return false;
    return !Array.from(panel.querySelectorAll("input:not([type=radio]):not([type=checkbox]), textarea")).some(field => field.value);
}

// A targeted Browser quit must close only the linked tab, even when the
// originating menu has a dialog open behind the player.
function returnFromLocalBrowser() {
    if( makingRequest || pendingScreencastOpen ) return "busy";
    if( typeof gsExtensionHome === "function" ) return gsExtensionHome();
    if( localBrowserPlayer && localBrowserPlayer.popup && !localBrowserPlayer.popup.closed ) {
        localBrowserPlayer.popup.close();
        window.focus();
        return true;
    }
    return !document.hidden;
}

// Home affects only the chosen screen. Closing a viewer releases its own
// controllers. The TV's /home route is the only one that pauses the TV game.
async function goHomeOnThisDevice(guard) {
    if( makingRequest || pendingScreencastOpen ) return "busy";
    if( window.guystationScreensaver ) window.guystationScreensaver.reset();
    var modal = document.querySelector(".modal");
    if( isReadOnlyMenu(modal) ) {
        closeModal(true);
        closeMenu();
        if( isServer && (gameInputActive || fullscreenPip || (tvGame && !tvGame.paused)) ) return goHome();
        if( !isServer && localBrowserPlayer ) return returnFromLocalBrowser();
        return true;
    }
    if( modal ) {
        if( isServer && modal.querySelector("#remote-media-form[data-is-server-launched]") ) return goHome();
        if( shadowViewer && !shadowViewer.ready ) return "busy";
        if( modal.querySelector("#mirror-viewer") && window.screenMirror && window.screenMirror.closeViewer ) {
            return window.screenMirror.closeViewer();
        }
        if( !modal.querySelector("#remote-media-form, #remote-screencast-form, #mirror-viewer, #browser-controls-form") ) {
            // Pause a foreground TV game without discarding the form behind it.
            if( isServer && (gameInputActive || fullscreenPip) ) return goHome();
            if( !isServer && localBrowserPlayer ) return returnFromLocalBrowser();
            return "form";
        }
        var address = modal.querySelector("#address-bar");
        var textFields = modal.querySelectorAll("#forward-input, #screencast-rtmp-input, #twitch-stream-name-input, #twitch-stream-game-input");
        if( document.querySelector(".black-background #edit-button .fa-check, #pad-keyboard") ||
            (address && !navigating && address.value !== currentAddress) ||
            Array.from(textFields).some(field => field.value !== field.defaultValue) ) return "form";
        var video = modal.querySelector("#remote-media-form video");
        if( video ) {
            video.pause();
            if( document.pictureInPictureElement === video ) await document.exitPictureInPicture().catch(() => {});
        }
        if( modal !== document.querySelector(".modal") || (guard && !guard()) ) return "busy";
        closeModal(true);
        closeMenu();
        return true;
    }
    closeMenu();
    if( isServer ) return goHome();
    return returnFromLocalBrowser();
}

/**
 * Add a game.
 * @param {string} system - The system the game is on.
 * @param {string} game - The name of the game.
 * @param {object|string} [file] - A file object or file url.
 * @param {Array<string>} parents - The parents of a game.
 * @param {boolean} [isFolder] - True if the "game" is a folder.
 * @param {boolean} [isPlaylist] - True if the "game" is a playlist.
 * @param {Array<Array<string>>} playlistItems - The items in the playlist.
 * @param {HTMLButtonElement} [uploadButton] - The button that shows progress for a local file upload.
 * @param {{id:string, track:number}} [disc] - A selection from the station's optical drive.
 */
function addGame( system, game, file, parents, isFolder, isPlaylist, playlistItems, uploadButton, disc ) {
    var parameters = { system, game, parents: JSON.stringify(parents), isFolder: isFolder || "",
        isPlaylist: isPlaylist || "", playlistItems: JSON.stringify(playlistItems) };
    if( disc ) parameters.disc = JSON.stringify(disc);
    else parameters.file = file || "";
    makeRequest("POST", "/game", parameters,
        responseText => standardSuccess(responseText, disc ? "Disc import started" : "Game successfully added"),
        responseText => standardFailure(responseText), true, true, false, uploadButton);
}

/**
 * Update a game.
 * @param {string} oldSystem - The current system.
 * @param {string} oldGame - The current game name.
 * @param {Array<string>} oldParents - The current parents of a game.
 * @param {string} [system] - The system the game is on.
 * @param {string} [game] - The name of the game.
 * @param {object} [file] - A file object.
 * @param {Array<string>} parents - The parents of a game.
 * @param {boolean} [isFolder] - True if the "game" is a folder.
 * @param {boolean} [isPlaylist] - True if the "game" is a playlist.
 * @param {Array<Array<string>>} playlistItems - The items in the playlist.
 * @param {string} [romCandidate] - The ROM candidate for PC games.
 * @param {HTMLButtonElement} [uploadButton] - The button that shows progress for a local file upload.
 * @param {{id:string, track:number}} [disc] - The replacement disc or track selected on the station.
 */
function updateGame( oldSystem, oldGame, oldParents, system, game, file, parents, isFolder, isPlaylist, playlistItems, romCandidate, uploadButton, disc ) {
    var parameters = {oldSystem, oldGame, oldParents: JSON.stringify(oldParents), system, game, parents: JSON.stringify(parents)};
    if( disc ) parameters.disc = JSON.stringify(disc);
    else Object.assign(parameters, {file: file || "", isFolder: isFolder || "", isPlaylist: isPlaylist || "",
        playlistItems: JSON.stringify(playlistItems), romCandidate: romCandidate || ""});
    // Send disc updates through the player so both stations can check for playback.
    makeRequest( "PUT", "/game", parameters,
    function( responseText ) {
        var newSystem = system || oldSystem;
        var newGame = game || oldGame;
        standardSuccess(responseText, disc ? "Disc import started" : "Game successfully updated", oldSystem, newSystem, oldGame, newGame, oldParents, parents);
    },
    function( responseText ) { standardFailure( responseText ) }, true, !disc, false, uploadButton );
}

/**
 * Delete a game.
 * @param {string} system - The system the game is on.
 * @param {string} game - The name of the game.
 * @param {Array<string>} parents - The parents of the game.
 */
function deleteGame( system, game, parents ) {
    makeRequest( "DELETE", "/game", { "system": system, "game": game, "parents": parents }, 
    function( responseText ) {
        standardSuccess(responseText, "Game successfully deleted", system, null, game, null, parents, null);
    },
    function( responseText ) { standardFailure( responseText ) }, false, true );
}

/**
 * Add a save.
 * @param {string} system - The system the game is on.
 * @param {string} game - The name of the game.
 * @param {string} save - The name of the save to add.
 * @param {Array<string>} parents - The parents of a game.
 */
function addSave( system, game, save, parents ) {
    makeRequest( "POST", "/save", { "system": system, "game": game, "save": save, "parents": parents }, 
    function( responseText ) { standardSuccess(responseText, "Save successfully added") },
    function( responseText ) { standardFailure( responseText ) }, false, true );
}

/**
 * Update a save.
 * @param {string} system - The system the game is on.
 * @param {string} game - The name of the game.
 * @param {Array<string>} parents - The parents of a game.
 * @param {string} oldSave - The old name of the save.
 * @param {string} save - The new name of the save.
 */
function updateSave( system, game, parents, oldSave, save ) {
    makeRequest( "PUT", "/save", { "system": system, "game": game, "save": save, "parents": parents, "oldSave": oldSave }, 
    function( responseText ) { standardSuccess(responseText, "Save successfully updated") },
    function( responseText ) { standardFailure( responseText ) }, false, true );
}

/**
 * Change the current save.
 * @param {string} system - The system the game is on.
 * @param {string} game - The name of the game.
 * @param {string} save - The name of the save to switch to.
 * @param {Array<string>} parents - The parents of a game.
 */
function changeSave( system, game, save, parents ) {
    makeRequest( "PATCH", "/save", { "system": system, "game": game, "save": save, "parents": parents }, 
    function( responseText ) { standardSuccess(responseText, "Save successfully changed") },
    function( responseText ) { standardFailure( responseText ) }, false, true );
}

/**
 * Delete a save.
 * @param {string} system - The system the game is on.
 * @param {string} game - The name of the game.
 * @param {string} save - The name of the save to delete.
 * @param {Array<string>} parents - The parents of a game.
 */
function deleteSave( system, game, save, parents ) {
    makeRequest( "DELETE", "/save", { "system": system, "game": game, "save": save, "parents": parents }, 
    function( responseText ) { standardSuccess(responseText, "Save successfully deleted") },
    function( responseText ) { standardFailure( responseText ) }, false, true );
}

/**
 * Standard success function for a request.
 * @param {string|Object} response - The server response, as JSON text or an already parsed object.
 * @param {string} [message] - the message to display.
 * @param {string} [oldSystemName] - the old name of the system if it changed.
 * @param {string} [newSystemName] - the new name of the system if it changed (null if it was deleted).
 * @param {string} [oldGameName] - the old name of the game if it changed.
 * @param {string} [newGameName] - the new name of the game if it changed (null if it was deleted).
 * @param {Array} [oldParents] - the old parents if it changed.
 * @param {Array} [newParents] - the new parents if it changed.
 * @param {boolean} [preventModalClose] - true if the modal should not close.
 */
function standardSuccess( response, message, oldSystemName, newSystemName, oldGameName, newGameName, oldParents, newParents, preventModalClose ) {
    if( typeof response === "string" ) response = JSON.parse(response);
    updateTVGame(response);
    if( response.systems ) {
        if( window.playerProfiles ) window.playerProfiles.sync(response.player);
        systemsDict = response.systems;
        systemsDictHash = response.systemsDictHash;
        systemsDictHashNoPlaytimeInfo = response.systemsDictHashNoPlaytimeInfo;
    }
    fullscreenPip = response.fullscreenPip;
    redraw(oldSystemName, newSystemName, oldGameName, newGameName, oldParents, newParents);
    if(message) alertSuccess(message);
    endRequest();
    if( !preventModalClose) closeModal();
}

/**
 * Standard failure function for a request.
 * @param {string} responseText - The response from the server.
 * @param {boolean} async - True if we don't have to update makingRequest.
 */
function standardFailure( responseText, async ) {
    // No redraw since still in modal
    var message = "";
    try {
        message = JSON.parse(responseText).message;
    }
    catch(err) {}
    alertError(message); 
    if( !async ) endRequest();
}

/**
 * Start making a request.
 */
function startRequest() {
    if( !makingRequest ) {
        headerMarqueeTimeout = setTimeout(function() {
            var wordmark = document.getElementById("wordmark");
            var bounds = wordmark.getBoundingClientRect();
            var speed = HEADER_MARQUEE_PIXELS_PER_SECOND;
            // Start the train at its resting position along the full route across the screen.
            wordmark.style.setProperty("--wordmark-left", bounds.left + "px");
            wordmark.style.animationDuration = (window.innerWidth + bounds.width) / speed + "s";
            wordmark.style.animationDelay = -(window.innerWidth - bounds.left) / speed + "s";
            document.body.classList.add("loading-train");
        }, HEADER_MARQUEE_TIMEOUT_TIME);
    }
    makingRequest = true;
    var modal = document.querySelector(".modal");
    if( modal ) {
        var buttons = modal.querySelectorAll("button");
        for(var i=0; i<buttons.length; i++) {
            buttons[i].classList.add("inactive");
        }
    }
}

/**
 * End making a request.
 */
function endRequest() {
    makingRequest = false;
    if( pendingPipUrl ) setTimeout(showPendingPipShare, 0);
    clearTimeout(headerMarqueeTimeout);
    document.body.classList.remove("loading-train");
    var modal = document.querySelector(".modal");
    if( modal ) {
        var buttons = modal.querySelectorAll("button");
        for(var i=0; i<buttons.length; i++) {
            buttons[i].classList.remove("inactive");
        }
    }
}

/**
 * Make a request.
 * @param {string} type - "GET" or "POST".
 * @param {string} url - The url to make the request to.
 * @param {object} parameters - An object with keys being parameter keys and values being parameter values to send with the request.
 * @param {function} callback - Callback function to run upon request completion.
 * @param {function} errorCallback - Error callback function to run upon request failure.
 * @param {boolean} useFormData - True if we should use form data instead of json.
 * @param {boolean} sambaMode - True if we should make the request to the GuyStation that this GuyStation has mounted the system directoy of (can't update symlinks on a samba mount).
 * @param {boolean} noWebsockets - True if we should not allow websockets to be used.
 * @param {HTMLButtonElement} [button] - The button that shows request progress.
 * @param {boolean} [checkedEdit] - The player station has approved this Samba edit.
 */
function makeRequest(type, url, parameters, callback, errorCallback, useFormData, sambaMode, noWebsockets, button, checkedEdit) {
    if( type !== "GET" && window.playerProfiles && /^\/(launch|quick-resume|recent|favorite|save|media|players|message)(?:\/|$)/.test(url) ) {
        parameters.playerId = parameters.playerId || window.playerProfiles.id();
    }
    var storageEdit = sambaMode && sambaUrl && type !== "GET";
    if( storageEdit && !checkedEdit && (url === "/game" || url === "/save" || url === "/save/restore") ) {
        // Only send names to the player station. The file still goes directly
        // to the storage host, which also checks its own running games.
        var check = {omitSystems: true};
        if( url === "/save/restore" ) check.restoreSave = true;
        for( var key of ["system", "game", "parents", "oldSystem", "oldGame", "oldParents"] ) {
            if( parameters[key] !== undefined ) check[key] = parameters[key];
        }
        return makeRequest("POST", "/game/check-edit", check, function() {
            makeRequest(type, url, parameters, callback, errorCallback, useFormData, sambaMode, noWebsockets, button, true);
        }, errorCallback);
    }
    // Writes belong on the storage host. Its Steam shelf and playing state belong to that host too.
    if( storageEdit ) parameters.omitSystems = true;
    parameters.systemsDictHash = systemsDictHash;
    var parameterKeys = Object.keys(parameters);

    // Use the same request identity for socket GETs, HTTP writes and direct
    // Samba uploads. A query parameter is available before the file is parsed.
    var device = window.playerProfiles && window.playerProfiles.device();
    if( type === "GET" && window.playerProfiles && callback && (url === "/data" || url === "/players") ) {
        var route = url, ready = callback;
        callback = function(text) {
            // Another tab may have pinned this browser or returned it to the TV.
            if( device === window.playerProfiles.device() ) return ready(text);
            makeRequest(type, route, parameters, ready, errorCallback, useFormData, sambaMode, noWebsockets);
        };
    }
    if( device ) url += (url.includes("?") ? "&" : "?") + "playerDevice=" + device;
    if( type == "GET" && parameterKeys.length ) {
        var parameterArray = [];
        for( var i=0; i<parameterKeys.length; i++ ) {
            parameterArray.push( parameterKeys[i] + "=" + parameters[parameterKeys[i]] );
        }
        url += (url.includes("?") ? "&" : "?") + parameterArray.join("&");
    }

    if( socket && type == "GET" && !sambaMode && !noWebsockets ) {
        socket.emit( "request", { url: url, method: type, headers: [] }, function(responseText) {
            try {
                var status = JSON.parse(responseText).status;
                if( status == "success" ) {
                    if(callback) callback(responseText);
                }
                else {
                    if( errorCallback ) errorCallback(responseText);
                }
            }
            catch(err) {
                if( errorCallback ) errorCallback(responseText);
            }
        } );
        return;
    }

    var hostname = (sambaMode && sambaUrl) ? sambaUrl : window.location.hostname;
    url = window.location.protocol + "//" + hostname + ":8080" + url;
   
    var xhttp = new XMLHttpRequest();
    var originalLabel;
    if( button ) {
        if( useFormData ) {
            originalLabel = button.textContent;
            button.textContent = "Uploading…";
        }
        button.classList.add("uploading");
        xhttp.upload.onprogress = function(event) {
            var total = event.lengthComputable && event.total;
            var fileSize = useFormData && parameters.file && parameters.file.size;
            if( !total && !fileSize ) return;
            // With only the file size, loaded also counts multipart headers. Wait for load to show 100%.
            var percent = Math.min(total ? 100 : 99, Math.floor(event.loaded * 100 / (total || fileSize))) + "%";
            if( useFormData ) button.textContent = "Uploading " + percent;
            button.style.setProperty("--upload-progress", percent);
        };
        xhttp.upload.onload = function() {
            if( useFormData ) button.textContent = "Processing…";
            button.style.setProperty("--upload-progress", "100%");
        };
    }
    xhttp.open(type, url, true);
    if( window.location.protocol === "https:" ) xhttp.withCredentials = true;

    if( type != "GET" && parameterKeys.length ) {
        if( !useFormData ) {
            xhttp.setRequestHeader("Content-type", "application/json");
        }
    } 

    xhttp.onreadystatechange = function() {
        if( this.readyState == 4 ) {
            if( button ) {
                if( useFormData ) button.textContent = originalLabel;
                button.style.removeProperty("--upload-progress");
                button.classList.remove("uploading");
            }
            if( this.status == 200 ) {
                if( callback && storageEdit ) {
                    // Read the edited library through the station that will actually launch the game.
                    // If that read fails, keep its last catalog. The write itself already succeeded.
                    makeRequest("GET", "/data", {}, callback, function() {
                        callback(JSON.stringify({status: "success", fullscreenPip: fullscreenPip}));
                    }, false, false, true);
                } else if( callback ) { callback(this.responseText); }
            }
            else {
                if( errorCallback ) { errorCallback(this.responseText); }
            }
        }
    }    
    if( type != "GET" && Object.keys(parameters).length ) {
        var sendParameters;
        if( useFormData ) {
            sendParameters = new FormData();
            for ( var key in parameters ) {
                sendParameters.append(key, parameters[key]);
            }
        }
        else {
            sendParameters = JSON.stringify(parameters);
        }
        xhttp.send( sendParameters );
    }
    else {
        xhttp.send();
    }
}

// A Shadow emulator cannot see the viewer's physical pad. Translate its EZ
// profile here, where we know which browser button or axis the device exposed.
function shadowPhysicalPad(pad, profile, overrides, layout) {
    if( !isLocalTvController(pad) ) return null;
    var ids = /Vendor:\s*(\w+)\s+Product:\s*(\w+)/i.exec(pad.id) || /^([\da-f]{1,4})-([\da-f]{1,4})-/i.exec(pad.id);
    var device = ids && ids.slice(1).map(id => id.padStart(4, "0").toLowerCase()).join("-");
    if( !device && /Nintendo Wii Remote Pro Controller/i.test(pad.id) ) device = "057e-0330";
    var buttons = Object.values(PADCODES).slice(0, -2); // Last two entries are the touch sticks.
    var axes = Object.values(AXISCODES);
    var names = EZ_EMULATOR_CONFIG_BUTTONS.slice(0, -1); // Screenshot is keyboard-only.
    names.splice(10, 0, "Home");
    var found = false, priorities = new Map(), outputs = new Map();
    for( var [index, name] of names.entries() ) {
        var axis = index - buttons.length;
        var target = axis < 0 ? String(index) : "a" + Math.floor(axis / 2);
        var sign = axis < 0 ? "" : name.slice(-1);
        var sources = [];
        var priority = 0;
        if( name !== "Home" && typeof profile[name] === "string" ) {
            priority = 1;
            for( var binding of parseEzButtonString(profile[name]) ) {
                if( binding.type !== "button" && binding.type !== "axis" ) continue;
                if( binding.vendor ) {
                    var id = (binding.vendor + "-" + binding.product).toLowerCase();
                    if( id === "0003-0003" || id !== device ) continue;
                }
                var source = pad.mapping === "standard" && binding.chrome || binding.button;
                if( !/^\d+[+-]?$/.test(source) ) continue;
                sources.push(source);
                found = true;
            }
        }
        // Explicit virtual remaps take priority over EZ Config. An omitted
        // control keeps its default, while a cleared control stays unbound.
        if( overrides[target] !== undefined ) {
            priority = 2;
            sources = [String(overrides[target]).replace(/^a/, "") + sign];
        } else if( !priority ) {
            sources = [axis < 0 ? Object.keys(layout).find(key => layout[key] === index) || target : target.slice(1) + sign];
        }
        if( name === "Home" ) priority = 3;
        if( !outputs.has(target) ) outputs.set(target, {
            type: axis < 0 ? 1 : 3, code: axis < 0 ? buttons[index] : axes[Math.floor(axis / 2)], sources: [], value: 0
        });
        for( var input of sources ) {
            priorities.set(input, Math.max(priorities.get(input) || 0, priority));
            outputs.get(target).sources.push({input, sign, priority});
        }
    }
    if( !found ) return null; // Keyboard, virtual controller or a different physical device.
    for( var output of outputs.values() ) {
        output.sources = output.sources.filter(source => source.priority === priorities.get(source.input));
    }
    // Combine multiple bindings so releasing one source doesn't drop an
    // action another source still holds. Update both halves of a stick at once.
    var levels = new Map();
    return function(input, value, controllerNum) {
        if( input.startsWith("a") ) {
            levels.set(input.slice(1) + "-", Math.max(0, -value));
            levels.set(input.slice(1) + "+", Math.max(0, value));
        } else levels.set(input, value ? MAX_JOYSTICK_VALUE : 0);
        for( var output of outputs.values() ) {
            var low = 0, high = 0;
            for( var source of output.sources ) {
                var level = levels.get(source.input) || 0;
                if( source.sign === "-" ) low = Math.max(low, level);
                else high = Math.max(high, level);
            }
            var next = output.type === 3 ? high - low : Number(high >= AXIS_MIN_TO_BE_BUTTON * MAX_JOYSTICK_VALUE);
            if( output.value === next ) continue;
            output.value = next;
            sendRTCMessage({path: "/screencast/gamepad", body: {controllerNum, profileMapped: true,
                event: {type: output.type, code: output.code, value: next}, counter: screencastCounter++, timestamp: Date.now()}});
        }
    };
}

/**
 * Send screencast buttons to a server from a client gamepad (not the virtual gamepad).
 * This function translates the client gamepad button with the button mapping.
 * @param {string} clientButton - Either the button number or the axis number and a direction.
 * @param {boolean} [down] - Optional parameter to force a direction (used for axis whose states aren't tracked in gamepadButtonsDown)
 * @param {number} [clientControllerNum] - The client controller index that we should inform the server of (may be 1 even if 2 controllers connected).
 * @param {number} [actualControllerNum] - The actual controller index on the client.
 */
function sendButtonsToServer( clientButton, down, clientControllerNum, actualControllerNum ) {
    if( !clientControllerNum ) clientControllerNum = 0;
    if( clientControllerNum < 0 ) return;
    // we send the codes that correspond with the buttons numbers. So padcodes have A as button 0, so when
    // the client controller presses button 0, we send A, which means button 0 on the server unless a mapping specifies otherwise
    // i is the client controller button
    var slot = screencastPadSlots.indexOf(actualControllerNum);
    var screencastControllerMap = screencastControllerMaps[slot] || (!shadowViewer && screencastControllerMaps[actualControllerNum]) || [];
    var switchMap = switch2ScreencastButtonMaps.get(actualControllerNum);
    var profile = shadowViewer && shadowViewer.padProfiles && shadowViewer.padProfiles[clientControllerNum];
    if( profile ) {
        // The departing pad may already be absent from getGamepads() when
        // we release its held inputs. Each pad has independent stick state.
        if( shadowViewer.padMaps[clientControllerNum] === undefined ) {
            shadowViewer.padMaps[clientControllerNum] = shadowPhysicalPad(getClientGamepads()[actualControllerNum],
                profile, screencastControllerMap, switchMap || {});
        }
        var mapPad = shadowViewer.padMaps[clientControllerNum];
        if( mapPad ) {
            var input = String(clientButton);
            if( /[+-]$/.test(input) ) return; // The full axis event follows.
            var value = input.startsWith("a") ? gamepadAxisLastValues[actualControllerNum][input.slice(1)] :
                down !== undefined ? down : gamepadButtonsDown[actualControllerNum][input];
            return mapPad(input, value, clientControllerNum);
        }
    }
    var scMapKeys = Object.keys(screencastControllerMap); // the keys here are the buttons for the fake controller created on the server, the values are the buttons on the client controller
    var serverButtonsForClientButton = scMapKeys.filter( el => screencastControllerMap[el] == clientButton );
    // Shadow uses the same virtual button labels as touch. Translate physical
    // positions only for defaults. Remapping A must not move Home or the D-pad.
    var fallback = shadowViewer && switchMap && switchMap[clientButton] !== undefined ? switchMap[clientButton] : clientButton;
    var validDefault = /^a\d+$/.test(clientButton) ? Number(clientButton.slice(1)) < Object.keys(AXISCODES).length :
        /^\d+$/.test(clientButton) && Number(clientButton) < Object.keys(PADCODES).length;
    if( validDefault && !screencastControllerMap[fallback] && (!shadowViewer || !serverButtonsForClientButton.length) ) {
        serverButtonsForClientButton.push(fallback);
    }
    if( !shadowViewer && switch2ScreencastActive && !scMapKeys.length && switchMap && switchMap[clientButton] !== undefined ) {
        serverButtonsForClientButton = [switchMap[clientButton]];
    }
    // also make sure it is a valid server button range
    try {
        if( !clientButton.toString().match(/^a/) ) {
            for( var k=0; k<serverButtonsForClientButton.length; k++ ) {
                // note whether the client axis or button, it is mapped to a server button, and thus serverButtonsForClientButton[k] will always be a number indicating the button number on the server
                var buttonCode = Object.values(PADCODES)[serverButtonsForClientButton[k]];
                sendRTCMessage( {"path": "/screencast/gamepad", "body": { "event": { "type": 0x01, "code": buttonCode, "value": down !== undefined ? down : gamepadButtonsDown[actualControllerNum][clientButton] }, "id": socket.id, "controllerNum": clientControllerNum, "counter": screencastCounter, "timestamp": Date.now() } } );
                screencastCounter++;
                if( buttonCode == PADCODES["🏠"] && !shadowViewer && !switch2ScreencastActive ) {
                    sendRTCMessage( { "path": "/screencast/buttons", "body": { "down": down !== undefined ? down : gamepadButtonsDown[actualControllerNum][clientButton], "buttons": [27], "counter": screencastCounter, "timestamp": Date.now() } } );
                    screencastCounter++;
                }
            }
        }
        // this is a full axis being sent on the client (not just an axis direction) - it must be mapped to a server axis
        // we don't allow client buttons to be mapped to a server axis.
        else {
            for( var k=0; k<serverButtonsForClientButton.length; k++ ) {
                var index = parseInt( serverButtonsForClientButton[k].replace("a","") );
                var axisCode = Object.values(AXISCODES)[index];
                sendRTCMessage( {"path": "/screencast/gamepad", "body": { "event": { "type": 0x03, "code": axisCode, "value": gamepadAxisLastValues[actualControllerNum][ parseInt(clientButton.replace("a","")) ] }, "id": socket.id, "controllerNum": clientControllerNum, "counter": screencastCounter, "timestamp": Date.now() } } );
                screencastCounter++;
            }
        }
    }
    catch(err) {
         /* this is ok, we might have tried to send an axis or button that does not exist on the server (when we forward exactly the button number or axis when there is no map) */ 
    }
}

function releaseScreencastPad(slot, index, disconnected) {
    var port = Math.min(currentConnectedVirtualControllers - 1, slot);
    var buttons = gamepadButtonsDown[index] || {};
    for( var button of Object.keys(buttons) ) {
        if( buttons[button] ) sendButtonsToServer(button, false, port, index);
    }
    var axes = gamepadAxisLastValues[index] || {};
    for( var axis of Object.keys(axes) ) {
        if( axes[axis] ) {
            axes[axis] = 0;
            sendButtonsToServer("a" + axis, undefined, port, index);
        }
    }
    delete gamepadButtonsDown[index];
    delete gamepadAxisLastValues[index];
    if( shadowViewer && shadowViewer.padMaps ) delete shadowViewer.padMaps[slot];
    if( disconnected ) {
        delete screencastPadSlots[slot];
        switch2ScreencastButtonMaps.delete(index);
    }
}

function setSwitch2ScreencastActive(active) {
    if( switch2ScreencastActive === active ) return;
    // Release with the old layout before the next poll sends held controls in the new one.
    if( !shadowViewer ) screencastPadSlots.forEach((index, slot) => releaseScreencastPad(slot, index));
    switch2ScreencastActive = active;
}

function releaseScreencastControllers() {
    document.querySelectorAll(".black-background .key-button").forEach(button => button.releaseTouches());
    screencastPadSlots.forEach((index, slot) => releaseScreencastPad(slot, index));
    screencastPadSlots = [];
    switch2ScreencastButtonMaps.clear();
    autoExpandScreencastPads = null;
    currentConnectedVirtualControllers = 0;
}

function captureGamepadBinding(form, pad, index, now, single) {
    var input = document.activeElement;
    if( !input || !form.contains(input) ) return;
    var label = input.parentElement;
    var ezControl = EZ_EMULATOR_CONFIG_BUTTONS[label.getAttribute("data-ez-button")];
    var virtualButton = label.getAttribute("data-virtual-button");
    if( (!ezControl && virtualButton === null) || ezControl === "Screenshot" ) return;
    if( pendingDpadAxis && pendingDpadAxis.index !== index ) return;

    var pressed = gamepadButtonsPressed[index];
    var keys = Object.keys(pressed).filter(key => pressed[key]);
    if( !keys.length && !pendingDpadAxis ) return;
    if( ezControl ) {
        var bindings = keys.map(key => ezGamepadBinding(key, pad));
        var button = bindings.find(binding => binding.startsWith("button("));
        var binding = button || bindings[0];
        if( !button && ["Up", "Down", "Left", "Right"].includes(ezControl) ) {
            if( !pendingDpadAxis ) pendingDpadAxis = {input, index, id: pad.id, binding, time: now};
            if( now - pendingDpadAxis.time < DPAD_BUTTON_WAIT ) return;
            binding = pendingDpadAxis.binding;
        }
        appendEzBinding(input, binding);
    } else if( virtualButton.startsWith("a") ) {
        var axis = keys.find(key => /[+-]$/.test(key));
        if( !axis ) return;
        input.value = "a" + axis.slice(0, -1);
    } else {
        input.value = keys.find(key => /^\d+$/.test(key)) || keys[0];
    }
    if( single ) return true;
    var inputs = Array.from(form.querySelectorAll(".controller-inputs:not([hidden]) input"));
    focusNextInput(inputs[inputs.indexOf(input) + 1]);
}

// Keep a request tied to its original selection if the user changes TVs mid-wake.
async function requestTvWake(selection, now) {
    selection.pending = true;
    selection.next = now + TV_WAKE_COOLDOWN_MS;
    try {
        if( tvPowerOff.id === selection.id || tvPowerOff.pendingId === selection.id ) {
            tvPowerOff.ignoreDisconnectUntil = 0;
            if( tvPowerOff.pending ) await tvPowerOff.pending;
        }
        if( selection === tvWake ) await window.tvRemotes.wake(selection.id);
    } catch(err) {
        selection.next = 0;
        console.warn("TV wake failed", err.message);
    } finally {
        selection.pending = false;
    }
}

// A viewer's virtual pad on the server must not control the server's TV.
function isLocalTvController(pad) {
    return pad && !/GuyStation Gamepad|Vendor: 0003 Product: 0003/i.test(pad.id);
}

function scheduleTvPowerOff(now = performance.now(), confirmed = true) {
    // A local helper may disconnect the controller for the same Minus + R press.
    if( now < tvPowerOff.ignoreDisconnectUntil ) return;
    tvPowerOff.confirmed = confirmed;
    tvPowerOff.deadline = now + TV_DISCONNECT_DELAY_MS;
}

// The server menu can see a Bluetooth connection even if the button that
// established it was released before the browser received a gamepad.
function localTvGamepadsChanged(snapshot) {
    var previous = localTvPadCount;
    localTvPadCount = snapshot ? snapshot.count : null;
    if( !snapshot ) return;
    if( localTvPadCount ) {
        tvPowerOff.deadline = 0;
        tvPowerOff.confirmed = false;
        var now = performance.now();
        if( !snapshot.initial && snapshot.bluetoothConnected && tvWake.id &&
            !tvWake.pending && now >= tvWake.next ) requestTvWake(tvWake, now);
    } else if( !snapshot.initial && previous > 0 && tvPowerOff.id ) {
        tvPowerOff.pads.clear();
        scheduleTvPowerOff();
    }
}

// Some browsers hide their gamepad list while a game or another tab has focus.
// Only a real disconnect event can confirm the last pad went away in that case.
function suspendTvDisconnectPolling() {
    tvPowerOff.foreground = false;
    if( !tvPowerOff.confirmed ) tvPowerOff.deadline = 0;
}

function tvPowerShortcutTarget() {
    // A wireless receiver can stay connected permanently. An explicit power
    // chord can use the wake TV without opting into disconnect automation.
    var target = tvPowerOff.id || tvWake.id;
    return target && !isServer && window.localStorage.guystationRemoteMode === "true" ? target : "";
}

function tvSelectButton(pad) {
    // Linux exposes Back at index 6 on an unmapped F710 in XInput mode.
    if( pad.mapping !== "standard" && pad.buttons.length === 11 &&
        /Logitech.*F710|Vendor: 046d Product: c21f/i.test(pad.id) ) return 6;
    return TV_MINUS_BUTTON;
}

function powerOffTvOnDisconnect(gamepads, foreground, now) {
    var state = tvPowerOff;
    var shortcutTarget = tvPowerShortcutTarget();
    if( !state.id && !shortcutTarget ) {
        state.shortcutPad = undefined;
        state.shortcutRequested = false;
        return;
    }
    if( !gamepads && localTvPadCount === null ) {
        state.pads.clear();
        state.deadline = 0;
        state.foreground = false;
        return;
    }
    var hadPads = state.pads.size > 0;
    if( foreground ) state.pads.clear();
    var shortcutPad;
    for( var i = 0; gamepads && i < gamepads.length; i++ ) {
        var pad = gamepads[i];
        if( !isLocalTvController(pad) || pad.connected === false ) continue;
        state.pads.add(i);
        if( shortcutTarget && pad.buttons && buttonPressed(pad.buttons[tvSelectButton(pad)]) &&
            buttonPressed(pad.buttons[TV_R_BUTTON]) ) shortcutPad = i;
    }
    // The browser can turn off the TV even when no local helper disconnects the pad.
    if( shortcutPad !== undefined ) {
        if( state.shortcutPad === undefined && !state.pending ) state.shortcutRequested = true;
        state.ignoreDisconnectUntil = now + TV_DISCONNECT_DELAY_MS;
    }
    state.shortcutPad = shortcutPad;
    if( state.pads.size || localTvPadCount > 0 ) {
        state.deadline = 0;
        state.confirmed = false;
    } else if( state.id && foreground && state.foreground && hadPads ) {
        scheduleTvPowerOff(now, false);
    } else if( !foreground && !state.confirmed ) {
        state.deadline = 0;
    }
    state.foreground = foreground;
    if( !state.shortcutRequested && (!state.deadline || now < state.deadline) ) return;
    var target = state.shortcutRequested ? shortcutTarget : state.id;
    if( !target ) { state.shortcutRequested = false; return; }
    if( state.pending || (target === tvWake.id && tvWake.pending) ) return;
    state.shortcutRequested = false;
    state.deadline = 0;
    if( target === tvWake.id ) tvWake.next = 0;
    state.pendingId = target;
    state.pending = window.tvRemotes.powerOff(target)
        .catch(err => console.warn("TV power off failed", err.message))
        .finally(() => { state.pending = null; state.pendingId = ""; });
}

function wakeTvOnControllerPress(gamepads, now) {
    if( !tvWake.id ) return;
    tvWake.buttons.length = gamepads.length;
    var pressed = false;
    for( var i = 0; i < gamepads.length; i++ ) {
        var pad = gamepads[i];
        if( !isLocalTvController(pad) || pad.connected === false ) {
            delete tvWake.buttons[i];
            continue;
        }
        var previous = tvWake.buttons[i];
        if( !previous || previous.id !== pad.id ) {
            previous = tvWake.buttons[i] = {id: pad.id, buttons: []};
        }
        for( var j = 0; j < pad.buttons.length; j++ ) {
            var down = buttonPressed(pad.buttons[j]);
            if( down && !previous.buttons[j] ) {
                // Give the other half of Minus + R a moment to arrive before waking the TV.
                if( (j === tvSelectButton(pad) || j === TV_R_BUTTON) && tvPowerShortcutTarget() ) {
                    previous.wakeAt = now + TV_POWER_CHORD_MS;
                } else pressed = true;
            }
            previous.buttons[j] = down;
        }
        if( previous.wakeAt && now >= previous.wakeAt ) pressed = true;
        if( pressed || tvPowerOff.shortcutPad !== undefined ) previous.wakeAt = 0;
    }
    if( tvPowerOff.shortcutPad !== undefined || tvPowerOff.shortcutRequested ) return;
    if( pressed && !tvWake.pending && now >= tvWake.next ) requestTvWake(tvWake, now);
}

// Only the host menu receives this handoff. Browser focus can flicker on launch
// and during capture, and virtual controllers are visible to Chrome too.
function setGameInputActive(active) {
    if( !isServer || active === gameInputActive ) return;
    if( window.guystationScreensaver ) window.guystationScreensaver.reset();
    gameInputActive = active;
    sampleHeldGameInputs = !active;
    heldGameInputs.length = 0;
    gamepadMenuRepeats.length = profileTaps.length = heldMenuLaunches.length = 0;
    keyboardMenuRepeat = {};
    menuLaunchTaps.clear();
}

function canNavigateWithGamepad() {
    return !disableMenuControls && !gameInputActive && !(isServer && makingRequest);
}

/**
 * Manage gamepad input.
 */
function manageGamepadInput() {
    var nextPoll = GAMEPAD_INTERVAL;
    try {
        var gamepads = getClientGamepads(null);
        var focused = document.hasFocus();
        // Browser Controls has a video preview, but no forwarded controller.
        var isScreencast = focused && document.querySelector(".screencast-wrapper") &&
            !document.querySelector(".modal #browser-controls-form");
        var isJoypadConfigForm = focused && document.querySelector("#joypad-config-form");
        var isMedia = focused && document.querySelector(".modal #remote-media-form");
        var now = performance.now();
        powerOffTvOnDisconnect(gamepads, focused && !document.hidden, now);
        gamepads = gamepads || [];
        wakeTvOnControllerPress(gamepads, now);
        var navigation = window.padNavigation;
        if( navigation ) navigation.poll(gamepads, focused, !gameInputActive && !isScreencast && !isMedia);
        if( pendingDpadAxis ) {
            var pendingPad = gamepads[pendingDpadAxis.index];
            if( !isJoypadConfigForm || pendingDpadAxis.input !== document.activeElement ||
                !pendingPad || pendingPad.connected === false || pendingPad.id !== pendingDpadAxis.id ) {
                pendingDpadAxis = null;
            }
        }
        // Discard pending taps when leaving the menu or removing a controller.
        var menuReady = focused && canNavigateWithGamepad();
        var shadowShortcuts = menuReady && shadowModeEnabled() && !(window.padKeyboard && window.padKeyboard.active());
        padHomeTimers.forEach(function(timer, index) {
            if( !shadowShortcuts || !gamepads[index] || gamepads[index].connected === false ) clearPadHome(index);
        });
        var menuPadCount = menuReady ? gamepads.length : 0;
        gamepadMenuRepeats.length = menuPadCount;
        profileTaps.length = menuPadCount;
        heldMenuLaunches.length = menuPadCount;
        var refreshAxes = now - lastGamepadAxisRefresh >= GAMEPAD_AXIS_REFRESH_INTERVAL;
        if( refreshAxes ) lastGamepadAxisRefresh = now;

        // Release inputs before a missing or unfocused pad can leave them held on the host.
        for( var slot=0; slot<screencastPadSlots.length; slot++ ) {
            var index = screencastPadSlots[slot];
            if( index == null ) continue;
            var pad = gamepads[index];
            if( focused && pad && pad.connected !== false ) continue;
            releaseScreencastPad(slot, index, !pad || pad.connected === false);
        }
        for (var i=0; gamepads && i<gamepads.length; i++) {
            var gp = gamepads[i];
            if( !gp || gp.connected === false ) {
                delete gamepadMenuRepeats[i];
                delete heldGameInputs[i];
                delete profileTaps[i];
                delete heldMenuLaunches[i];
                menuLaunchTaps.delete(i);
                delete gamepadButtonsDown[i];
                delete gamepadAxisLastValues[i];
                continue;
            }
            nextPoll = isScreencast && currentConnectedVirtualControllers > 0 ? SCREENCAST_GAMEPAD_INPUT_INTERVAL : GAMEPAD_INPUT_INTERVAL;
            // An earlier pad in this poll may already have launched a game.
            var isMenu = menuReady && canNavigateWithGamepad() && gp.buttons;
            if(!gamepadButtonsDown[i] || !focused) {
                gamepadButtonsDown[i] = {};
                gamepadAxisLastValues[i] = {};
            }
            // reset each time
            gamepadButtonsPressed[i] = {};

            if( !focused ) continue;

            // determine which controller should be sent to the server. If we connect two virtual contollers
            // controller 1 will go to controller 1 and 2 will go to 2, if one, then both will go to one.
            var clientControllerNum = -1;
            if( isScreencast && currentConnectedVirtualControllers ) {
                if( gp.mapping === "standard" ) switch2ScreencastButtonMaps.set(i, switch2StandardButtonMap);
                else if( /Nintendo Wii Remote Pro Controller|Vendor: 057e Product: 0330/i.test(gp.id) ) {
                    switch2ScreencastButtonMaps.set(i, switch2RawWiiUButtonMap);
                } else switch2ScreencastButtonMaps.delete(i);
                slot = screencastPadSlots.indexOf(i);
                if( slot === -1 ) {
                    slot = screencastPadSlots.findIndex(index => index == null);
                    if( slot === -1 ) slot = screencastPadSlots.length;
                    if( (autoExpandScreencastPads || shadowViewer) && slot >= currentConnectedVirtualControllers ) {
                        // Some browsers expose a controller without a connection event.
                        if( shadowViewer && autoExpandScreencastPads ) autoExpandScreencastPads();
                        continue;
                    }
                    screencastPadSlots[slot] = i;
                    gamepadButtonsDown[i] = {};
                    gamepadAxisLastValues[i] = {};
                }
                clientControllerNum = Math.min(currentConnectedVirtualControllers - 1, slot);
            }

            // Check the gamepad's buttons
            // First we will determine what buttons are pressed, then we will use those buttons
            var padPressed = false;
            for( var j=0; j<gp.buttons.length; j++ ) {
                if( isScreencast && navigation && navigation.consumed(i, j) ) continue;
                if( ( !gamepadButtonsDown[i][j] && buttonPressed(gp.buttons[j]) ) || ( gamepadButtonsDown[i][j] && !buttonPressed(gp.buttons[j]) ) ) {
                    if( !gamepadButtonsDown[i][j] ) {
                        gamepadButtonsDown[i][j] = true;
                        gamepadButtonsPressed[i][j] = true;
                        padPressed = true;
                    }
                    else {
                        gamepadButtonsDown[i][j] = false;
                    }
                    if( isScreencast ) sendButtonsToServer( j, undefined, clientControllerNum, i );
                }
            }

            // Check the gamepad's axes
            for( var j=0; j<gp.axes.length; j++ ) {

                // the axis is mapped to a button
                var direction = gp.axes[j] >= 0 ? "+" : "-";
                var previousValue = gamepadAxisLastValues[i][j] || 0;
                var previousDirection = previousValue >= 0 ? "+" : "-";
                // Refresh axes once a second even when small changes stay below the movement threshold.
                var forceUpdate = refreshAxes;
                if( Math.abs(gp.axes[j]) >= AXIS_MIN_TO_BE_BUTTON && ( Math.abs(previousValue/MAX_JOYSTICK_VALUE) < AXIS_MIN_TO_BE_BUTTON || previousDirection != direction ) ) {
                    var oppositeDirection = direction == "+" ? "-" : "+";
                    if( isScreencast ) {
                        sendButtonsToServer( j + direction, true, clientControllerNum, i );
                        // in case we rapidly switched directions and it didn't get cleared out
                        sendButtonsToServer( j + oppositeDirection, false, clientControllerNum, i );
                    }
                    gamepadButtonsDown[i][ j + direction ] = true;
                    gamepadButtonsPressed[i][ j + direction ] = true;
                    padPressed = true;
                    // in case we rapidly switched directions and it didn't get cleared out
                    gamepadButtonsDown[i][ j + oppositeDirection ] = false;
                    gamepadButtonsPressed[i][ j + oppositeDirection ] = false;
                    forceUpdate = true;
                }
                else if( Math.abs(gp.axes[j]) < AXIS_MIN_TO_BE_BUTTON && Math.abs(gamepadAxisLastValues[i][j]/MAX_JOYSTICK_VALUE) >= AXIS_MIN_TO_BE_BUTTON ) {
                    if( isScreencast ) {
                        sendButtonsToServer( j + "+", false, clientControllerNum, i );
                        sendButtonsToServer( j + "-", false, clientControllerNum, i );
                    }
                    gamepadButtonsDown[i][ j + "+" ] = false;
                    gamepadButtonsDown[i][ j + "-" ] = false;
                    forceUpdate = true;
                }

                // the axis is mapped to an axis
                var serverAxisValue = Math.round(gp.axes[j] * MAX_JOYSTICK_VALUE);
                // if within 1, its ok, unless it is 0
                if( forceUpdate || (!gamepadAxisLastValues[i][j] && gamepadAxisLastValues[i][j] !== 0) || screencastAxisMoved(gamepadAxisLastValues[i][j], serverAxisValue) || (serverAxisValue == 0 && gamepadAxisLastValues[i][j] != 0) ) {
                    gamepadAxisLastValues[i][j] = serverAxisValue;

                    if( isScreencast ) sendButtonsToServer( "a" + j, undefined, clientControllerNum, i ); // the client button is "a" + j, could be multiple server buttons
                }
            }

            // The first press wakes the menu. Reuse the return-from-game
            // guard so holding that button or stick cannot activate anything.
            if( padPressed && window.guystationScreensaver && window.guystationScreensaver.controller(now) ) {
                heldGameInputs[i] = Object.keys(gamepadButtonsDown[i]).filter(key => gamepadButtonsDown[i][key]);
                continue;
            }
            if( tvPowerOff.shortcutPad === i ) {
                delete profileTaps[i];
                continue;
            }
            var menuMap = navigation && (isMenu || isMedia) ? navigation.bindings(gp) : joyMapping;
            // Handle the menu controls
            if( isMenu ) {
                // On return, ignore only the controls carried over from the game.
                // A held stick must not disable other buttons or another player.
                var down = gamepadButtonsDown[i];
                if( sampleHeldGameInputs ) heldGameInputs[i] = Object.keys(down).filter(key => down[key]);
                if( heldGameInputs[i] ) {
                    heldGameInputs[i] = heldGameInputs[i].filter(key => down[key]);
                    for( var key of heldGameInputs[i] ) delete gamepadButtonsPressed[i][key];
                    if( !heldGameInputs[i].length ) delete heldGameInputs[i];
                }
                if( shadowShortcuts ) {
                    // On raw Wii U pads 16 is D-pad Right. Only use known Home buttons.
                    var home = gp.mapping === "standard" ? 16 :
                        /Nintendo Wii Remote Pro Controller|Vendor: 057e Product: 0330|GuyStation Gamepad/i.test(gp.id) ? 10 : -1;
                    if( gamepadButtonsPressed[i][home] ) {
                        padHomeTimers.set(i, startMenuHome(i));
                        continue;
                    }
                    if( padHomeTimers.get(i) != null && !down[home] ) {
                        clearTimeout(padHomeTimers.get(i));
                        padHomeTimers.set(i, null);
                    }
                }
                if( navigation && navigation.handle(gp, i, now, true) ) continue;
                // A or Start - launch a game (no need to quit a game, since they should have escape mapped to a key so they can go back to the menu)
                var launchButtons = (menuMap.A || []).concat(menuMap.Start || []);
                if( launchButtons.some(button => gamepadButtonsPressed[i][button]) ) {
                    heldMenuLaunches[i] = activateMenuItem(i, document.querySelector(".system.selected .game.selected"), true);
                    continue;
                }
                if( heldMenuLaunches[i] ) {
                    if( !launchButtons.some(button => gamepadButtonsDown[i][button]) ) {
                        delete heldMenuLaunches[i];
                    } else if( now - heldMenuLaunches[i].time >= SCREENCAST_TIME ) {
                        requestMenuScreencast(heldMenuLaunches[i]);
                        delete heldMenuLaunches[i];
                    }
                }
                // Double-tap R or L to cycle autoload profiles.
                if( menuMap.R && menuMap.R.some(el => gamepadButtonsPressed[i][el]) &&
                    !(menuMap.Select && menuMap.Select.some(el => gamepadButtonsDown[i][el])) ) {
                    handleProfileTap(i, false, now);
                }
                else if( menuMap.L && menuMap.L.some(el => gamepadButtonsPressed[i][el]) ) {
                    handleProfileTap(i, true, now);
                }
                moveGamepadMenu(i, now, menuMap);
            }
            else if( navigation && navigation.handle(gp, i, now, false) ) continue;
            else if( isJoypadConfigForm && !focusInterval ) {
                captureGamepadBinding(isJoypadConfigForm, gp, i, now);
            }
            // Check if we are controlling media
            else if( isMedia ) {
                if( isMedia.remoteModeHome && gp.mapping === "standard" ) {
                    // On raw controllers this index can be a D-pad direction.
                    if( gamepadButtonsPressed[i][16] && isMedia.remoteModeHome(i, true) ) break;
                    if( !gamepadButtonsDown[i][16] ) isMedia.remoteModeHome(i, false);
                }
                // A or Start - will pause/play
                if( (menuMap.A && menuMap.A.some(el => gamepadButtonsPressed[i][el])) ||
                    (menuMap.Start && menuMap.Start.some(el => gamepadButtonsPressed[i][el])) ) {
                    var video = document.querySelector(".modal #remote-media-form video");
                    if( video ) runLocalMediaAction(video, "playPause");
                }

                // Select will go full screen
                if( menuMap.Select && menuMap.Select.some(el => gamepadButtonsPressed[i][el]) ) {
                    fullscreenRemoteMedia();
                }

                // Right trigger will go to next
                if( menuMap.R2 && menuMap.R2.some(el => gamepadButtonsPressed[i][el]) ) playNextMedia(1);
                if( menuMap.L2 && menuMap.L2.some(el => gamepadButtonsPressed[i][el]) ) playNextMedia(-1);
            }
        }
        if( menuReady ) sampleHeldGameInputs = false;
    }
    catch( err ) {
        console.log(err);
        nextPoll = GAMEPAD_INTERVAL;
    }
    gamepadPollTimeout = setTimeout(manageGamepadInput, nextPoll);
}

/**
 * Focus on the next input.
 * @param {HTMLElement} nextInput - The next input to focus on.
 */
function focusNextInput( nextInput ) {
    if( nextInput ) {
        if( focusInterval ) {
            clearTimeout(focusInterval);
            focusInterval = null;
        }
        focusInterval = setTimeout( function() { nextInput.focus(); focusInterval=null; }, FOCUS_NEXT_INTERVAL );
    } 
}

// A held input accelerates on its own controller. Releasing it rearms the next tap.
function shouldRepeatMenuMove(state, direction, now) {
    if( direction == null ) {
        state.direction = null;
        return false;
    }
    if( state.direction === direction && now < state.nextMove ) return false;
    state.speed = state.direction === direction ? Math.max(0.3, state.speed / 1.075) : 1;
    state.direction = direction;
    state.nextMove = now + BLOCK_MENU_MOVE_INTERVAL * state.speed;
    return true;
}

function moveGamepadMenu(index, now, mapping = joyMapping) {
    var repeat = gamepadMenuRepeats[index];
    if( !repeat ) repeat = gamepadMenuRepeats[index] = {save: {}, move: {}};
    var down = gamepadButtonsDown[index];
    var ignored = heldGameInputs[index];
    function held(control) {
        return mapping[control] && mapping[control].some(key => down[key] && !(ignored && ignored.includes(String(key))));
    }

    var save = null;
    if( held("R2") ) save = 1;
    else if( held("L2") ) save = -1;
    if( save && !document.querySelector(".system.selected .game.selected") ) save = null;
    if( shouldRepeatMenuMove(repeat.save, save, now) ) cycleSave(save);

    var direction = null;
    if( held("Right") || held("Axis X+") ) direction = "Right";
    else if( held("Left") || held("Axis X-") ) direction = "Left";
    else if( held("Up") || held("Axis Y-") ) direction = "Up";
    else if( held("Down") || held("Axis Y+") ) direction = "Down";
    if( !shouldRepeatMenuMove(repeat.move, direction, now) ) return;
    moveMenuDirection(direction);
}

/**
 * Determine if a button is pressed.
 * @param {*} b - An object to test.
 */
function buttonPressed(b) {
    if (typeof(b) == "object") {
        return b.pressed;
    }
    return b == 1.0;
}

/**
 * Listen for a speech input.
 */
function speechInput() {
    voiceRecording = true;
    toggleButtons();
    var speechRecognition = new webkitSpeechRecognition();
    var transcript;
    speechRecognition.onresult = function(event) {
        transcript = event.results[0][0].transcript;
        console.log(transcript);
        var playMatch = transcript.match(/^(play|watch|listen) (.+)/i);
        if( playMatch ) {
            var game = playMatch[2];
            var doFullscreen = game.match(/full\s?screen$/);
            game = game.replace(/full\s?screen$/,"");
            var search = normalizeSearchTerm(game);
            function lookForMatch( gameEntries, system ) {
                for( var i=0; i<gameEntries.length; i++ ) {
                    if( normalizeSearchTerm(menuGameTitle(gameEntries[i])).match(search) ) {
                        launchGame( system, gameEntries[i].game, gameEntries[i].parents, function() {
                            if( doFullscreen ) requestMediaFullscreen(document.querySelector(".modal #remote-media-form .video-container"));
                        } );
                        return true;
                    }
                }
                return false;
            }
            var arr = [];
            currentSearch = game;
            makeRequest( "GET", "/data", { systemsDictForce: true }, function(responseText) {
                currentSearch = "";
                var tempDict = JSON.parse(responseText).systems;
                var currentSystem = tempDict[document.querySelector(".system.selected").getAttribute("data-system")];
                if( currentSystem ) getGamesInFolderRecursive(currentSystem.games, arr, []);
                var found = currentSystem && lookForMatch(arr, currentSystem.system);
                if( !found ) {
                    var keys = Object.keys(tempDict);
                    for( var i=0; i<keys.length; i++ ) {
                        arr = [];
                        getGamesInFolderRecursive( tempDict[keys[i]].games, arr, [] );
                        found = lookForMatch( arr, keys[i] );
                        if( found ) break;
                    }
                }
            });
        }
        else {
            if( transcript.match(/^stop|quit/i) ) quitGame();
            else if( transcript.match(/^(go )?home/i) ) goHome();
            else if( transcript.match(/^full\s?screen/) ) fullscreenRemoteMedia();
            else {
                var searchMatch = transcript.match(/^search (.+)/);
                if( searchMatch ) {
                    launchGame("browser", null, [], function() {
                        makeRequest("POST", "/browser/navigate", {url: searchMatch[1]});
                    });
                }
            }
        }
    };
    speechRecognition.onend = function() {
        voiceRecording = false;
        if( transcript ) guystationSpeakTranscript(transcript).catch(err => console.error("Voice feedback failed", err));
        toggleButtons();
    }
    speechRecognition.start();
}

function setMenuMotionDetectGame(selection) {
    motionSettingApplied = true;
    clearInterval( captureInterval );
    var previous = document.querySelector(".md-video");
    if( previous ) {
        if( previous.srcObject ) previous.srcObject.getTracks().forEach(track => track.stop());
        previous.remove();
    }
    if( !selection || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia ) return;
    var video = document.createElement("video");
    video.classList.add("md-video");
    video.autoplay = true;
    video.muted = true;
    document.body.appendChild(video);
    navigator.mediaDevices.getUserMedia({audio: false, video: {
        width: VIDEO_DETECTION_WIDTH,
        height: VIDEO_DETECTION_HEIGHT
    }}).then( function(stream) {
        if( !video.isConnected ) {
            stream.getTracks().forEach(track => track.stop());
            return;
        }
        video.srcObject = stream;
        var canvas = document.createElement("canvas");
        canvas.width = VIDEO_DETECTION_WIDTH;
        canvas.height = VIDEO_DETECTION_HEIGHT;
        var context = canvas.getContext('2d');
        // this means, there will be more color iff there is motion
        captureInterval = setInterval( capture, CAPTURE_INTERVAL );
        // check every 500 ms
        var setOnce = false; // need to make at least once capture to diff against
        function capture() {
            if( video.readyState < 2 ) return;
            context.globalCompositeOperation = 'difference';
            context.drawImage(video, 0, 0, VIDEO_DIFF_WIDTH, VIDEO_DIFF_HEIGHT);
            var imageScore = 0;
            var imageData = context.getImageData(0, 0, VIDEO_DIFF_WIDTH, VIDEO_DIFF_HEIGHT);

            for (var i = 0; i < imageData.data.length; i += 4) {
                var r = imageData.data[i] / 3;
                var g = imageData.data[i + 1] / 3;
                var b = imageData.data[i + 2] / 3;
                var pixelScore = r + g + b;

                if (pixelScore >= PIXEL_SCORE_THRESHOLD) {
                    imageScore++;
                }
            }
            if (imageScore >= IMAGE_SCORE_THRESHOLD) {
                if( setOnce ) {
                    if( !document.hidden && !makingRequest && !document.querySelector(".playing") ) {
                        launchGame(selection.system, selection.game, selection.parents, function(response) {
                            motionDetectGameLaunched = response.itemLaunched === true;
                        });
                    }
                    motionDetectGameStillCounter = 0;
                }
            }
            else if( setOnce ) {
                motionDetectGameStillCounter++;
                if( motionDetectGameLaunched && motionDetectGameStillCounter == MOTION_DETECT_STILL_QUIT_THRESHOLD ) {
                    quitGame();
                }
            }
            context.globalCompositeOperation = 'source-over';
            context.drawImage(video, 0, 0, VIDEO_DIFF_WIDTH, VIDEO_DIFF_HEIGHT);
            setOnce = true;
        }
    }).catch(function(err) {
        if( video.isConnected ) {
            if( video.srcObject ) video.srcObject.getTracks().forEach(track => track.stop());
            video.remove();
            console.error("Could not start motion detection", err);
        }
    });
}

// Handles mobile input
// Taken from here: https://stackoverflow.com/questions/2264072/detect-a-finger-swipe-through-javascript-on-the-iphone-and-android

document.addEventListener('touchstart', handleTouchStart, false);        
document.addEventListener('touchmove', handleTouchMove, false);
document.addEventListener('touchend', handleTouchEnd, false);

var xDown = null;                                                        
var yDown = null;
var xUp = null;
var yUp = null;

/**
 * Get the touches that occurred.
 * @param {Event} evt - The touch event.
 * @returns {Array} The touches from the event.
 */
function getTouches(evt) {
  return evt.touches ||             // browser API
         evt.originalEvent.touches; // jQuery
}

/**
 * Handle the touch start event.
 * @param {Event} evt - the touch event.
 */
function handleTouchStart(evt) {
    if( isBookshelfView() ) return;
    clearTimeout(touchResetTimeout);
    const firstTouch = getTouches(evt)[0];                                      
    xDown = firstTouch.clientX;                                      
    yDown = firstTouch.clientY;
    if( touchCount < MAX_TOUCH_COUNT ) touchCount++; // need xTouchCount and yTouchCount or direction track                              
};

/**
 * Handle the touch move event.
 * @param {Event} evt - The touch event.
 */
function handleTouchMove(evt) {
    if ( ! xDown || ! yDown || disableMenuControls || isBookshelfView() ) {
        return;
    }

    xUp = evt.touches[0].clientX;                                    
    yUp = evt.touches[0].clientY;

    if ( ! xDown || ! yDown || !xUp || !xDown || disableMenuControls ) {
        return;
    }
    
    var xDiff = xDown - xUp;
    var yDiff = yDown - yUp;

    if( Math.abs(xDiff) > TOUCH_NEEDED || Math.abs(yDiff) > TOUCH_NEEDED ) {
        xDown = xUp;
        yDown = yUp;
        var prevTouchDirection = touchDirection;
        if ( Math.abs( xDiff ) > Math.abs( yDiff ) ) {/*most significant*/
            if ( xDiff > 0 ) {
                touchDirection = "left";
                if( touchDirection != prevTouchDirection ) touchCount = 1;
                moveMenu(-1/**touchCount*/); // only one move
            } else {
                touchDirection = "right";
                if( touchDirection != prevTouchDirection ) touchCount = 1;
                moveMenu(1/**touchCount*/);
            }
            xDown = null; // only one per touch                   
        } else {
            if ( yDiff > 0 ) {
                touchDirection = "down";
                if( touchDirection != prevTouchDirection ) touchCount = 1;
                moveSubMenu(1*touchCount);
            } else {
                touchDirection = "up";
                if( touchDirection != prevTouchDirection ) touchCount = 1;
                moveSubMenu(-1*touchCount);
            }                                                                 
        }
    }
};

/**
 * Handle the touch end event.
 */
function handleTouchEnd() {
    clearTimeout(touchResetTimeout);
    touchResetTimeout = setTimeout( function() {
        /* reset values */
        xDown = null;
        yDown = null;   
        xUp = null;
        yUp = null;
        touchCount = 0;
        touchDirection = null;
    }, TOUCH_TIMEOUT_TIME );
}

window.addEventListener("wheel", event => scrollWheel(event), { passive: false });

/**
 * Scroll the menus on scroll.
 * @param {Event} event - The scroll event.
 */
function scrollWheel( event ) {
    if( isBookshelfView() ) return; // The bookshelf handles gestures inside its own viewport.
    if( event.target.classList.contains("game-preview-summary") ) return;
    if( disableMenuControls ) return;

    if( Math.abs(event.deltaY) >= SCROLL_NEEDED ) {
        moveSubMenu( Math.floor(event.deltaY > 0 ? 1 : -1) );
    }

    if( Math.abs(event.deltaX) >= SCROLL_NEEDED ) {
        moveMenu( Math.floor(event.deltaX > 0 ? 1 : -1) );
    }

    event.stopPropagation();
    event.preventDefault();
}


// Screencast section

// WebRTC protocol
// Offer - Answer (exchanging descriptions - includes information about each peer)
// Exchange ICE Candidates (ways to connect)
// Connection is made and remote streams handled with ontrack

var localStream = null;
var captureSizeInterval = null;
var hostCapture = null;
var peerConnections = [];

/**
 * Get the displayMedia from the correct location.
 * Chrome versions 70-71 have getDisplayMedia under the navigator object rather than
 * navigator.mediaDevices.
 * In those versions, the "Experimental Web Platform features" flag needs to be enabled.
 */
function getDisplayMedia() {
    // Include the host's cursor so the viewer sees the pointer used by the remote app.
    // Chromium otherwise caps future frames at the desktop size when sharing began.
    var options = { video: {
        cursor: "always", frameRate: { ideal: 60 }, width: { ideal: 8192 }, height: { ideal: 8192 }
    }, audio: false };
    if( navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia ) {
        return navigator.mediaDevices.getDisplayMedia(options);
    }
    return navigator.getDisplayMedia(options);
}

/**
 * Connect to the signal server.
 * @param {boolean} isStreamer - True if this is being called from the menuPage of guystation > we stream from guystation.
 * @param {HTMLVideoElement} [video] - The interactive video on the receiving client.
 */
function connectToSignalServer( isStreamer, video ) {

    if( !isStreamer ) {
        screencastViewerId = socket.id;
        setScreencastSpeed(null);
    }
    var event = "connect-screencast-" + (isStreamer ? "streamer" : "client");
    socket.emit( event, { noDataChannel: !isStreamer && isKaiOs() } );
    socket.off('sdp', handleRemoteSdp).on('sdp', handleRemoteSdp);
    socket.off('ice', handleRemoteIce).on('ice', handleRemoteIce);

    if( isStreamer ) {
        startHostCapture().catch(errorHandler);
    }
    else {
        socket.off("screencast-capture-ended", handleCaptureEnded).on("screencast-capture-ended", handleCaptureEnded);
        if( stopScreencastPointer ) stopScreencastPointer();
        screencastCounter = 0;
        stopScreencastPointer = bindScreencastPointer(video);
    }

}

function handleCaptureEnded() {
    if( !screencastViewerId ) return;
    stopConnectionToPeer(false, "server");
    createToast("Screen sharing ended on the host. Open Screen Share to try again.");
}

// A viewer can leave while either browser capture request is still pending.
async function startHostCapture() {
    if( hostCapture ) return;
    if( window.guystationScreensaver ) window.guystationScreensaver.reset();
    var capture = { stream: null };
    hostCapture = capture;
    function endCapture() {
        if( hostCapture !== capture ) return;
        stopHostCapture();
        socket.emit("screencast-capture-ended");
    }
    try {
        var stream = await getDisplayMedia();
        if( hostCapture !== capture ) {
            stream.getTracks().forEach(track => track.stop());
            return;
        }
        capture.stream = stream;
        var video = stream.getVideoTracks()[0];
        video.onended = endCapture;
        video.contentHint = CONTENT_HINT;
        var audio;
        try {
            audio = await navigator.mediaDevices.getUserMedia({ audio: {
                echoCancellation: false, noiseSuppression: false, latency: { ideal: 0.01 }, autoGainControl: false
            } });
        } catch(err) { errorHandler(err); } // A host without an audio input can still share video.
        if( hostCapture !== capture ) {
            if( audio ) audio.getTracks().forEach(track => track.stop());
            return;
        }
        if( audio ) audio.getAudioTracks().forEach(track => stream.addTrack(track));
        localStream = stream;
        watchCaptureSize(video);
        socket.emit("streamer-media-ready", { audio: !!stream.getAudioTracks().length });
    } catch(err) {
        endCapture();
        throw err;
    }
}

function stopHostCapture() {
    clearInterval(captureSizeInterval);
    if( hostCapture && hostCapture.stream ) hostCapture.stream.getTracks().forEach(track => track.stop());
    hostCapture = null;
    localStream = null;
}

/**
 * Start a connection to the peer.
 * Peer connection should already be defined.
 * This should be initially called by the menuPage (using puppeteer evaluate) after it detects a client connect to it.
 * Once the server is connected to the client, the client will connect to the server automaitcally as seen in the handle functions
 * @param {boolean} [isStreamer] - True if this is the streamer, false if this is the client.
 * @param {string} [id] - The id of the peer (this is only relevant for the server).
 * @param {boolean} [noDataChannel] - True if no data channel should be used.
 */
function startConnectionToPeer( isStreamer, id, noDataChannel ) {
    if( !id ) id = "server";
    var peerConnection = new RTCPeerConnection({ iceServers: [{
        urls: "stun:stun.l.google.com:19302"
    }] });
    var peer = { id: id, peerConnection: peerConnection, pendingIce: [] };
    peerConnections.push(peer);
    // https://developer.mozilla.org/en-US/docs/Web/API/RTCPeerConnection/onicecandidate
    // onicecandidate is not called when you do addIceCandidate. It is called whenever
    // it is deemed necessary that you send your ice candidates to the signal server
    // (usually after you have sent an offer or an answer).
    peerConnection.onicecandidate = function(event) {gotIceCandidate(id, event)};
    peerConnection.oniceconnectionstatechange = function() {handlePotentialDisconnect(id)};
    // Only the receiver will need to worry about what happens when it gets a remote stream
    if( !isStreamer ) {
        peerConnection.ontrack = gotRemoteStream;
        peerConnection.ondatachannel = receiveChannelCallback;
    }
    // Only the streamer needs to add its own local sctream
    if( isStreamer ) {
        peerConnection.ondatachannel = receiveChannelCallback;
        peerConnection.addTrack(localStream.getVideoTracks()[0]);
        var audio = localStream.getAudioTracks()[0];
        if( audio ) {
            peer.audioTrack = audio.clone(); // Each viewer has an independent mute setting.
            peerConnection.addTrack(peer.audioTrack);
        }
        // the offerer MUST create the data channel
        if( !noDataChannel ) {
            var tmpChannel = peerConnection.createDataChannel("guystation-channel");
            tmpChannel.onmessage = event => handleReceiveMessage(event, peer);
        }
        // the streamer will create an offer once it creates its peer connection
        peerConnection.createOffer().then(function(data) {createdDescription(peer, data)}).catch(errorHandler);
    }
}

/**
 * Handle receiving a data channel from a peer.
 * @param {Object} event - The event from channel creation.
 */
function receiveChannelCallback(event) {
    sendChannel = event.channel;
    // The user may have entered Controller Only before the data channel
    // opened, or stayed in the touch view through a peer reconnection.
    function connected() {
        if( sendChannel === event.channel && document.querySelector(".black-background.controller-only") ) {
            sendControllerOnly(true);
        }
    }
    if( sendChannel.readyState === "open" ) connected();
    else sendChannel.onopen = connected;
}

function sendControllerOnly(enabled) {
    if( sendChannel && sendChannel.readyState === "open" ) {
        sendChannel.send(JSON.stringify({path: "/screencast/controller-only", body: enabled}));
    }
}

/**
 * Handle receiving a message.
 * param {Object} event - An event with the data we need.
 */
function handleReceiveMessage(event, peer) {
    if( !peerConnections.includes(peer) ) return;
    var data = JSON.parse(event.data);
    if( data.path === "/screencast/controller-only" ) {
        if( typeof data.body === "boolean" ) setControllerOnly(peer, data.body);
        return;
    }
    guystationPerform(data.path, data.body, peer.id);
}

// Detach only this viewer's senders, never stop the shared capture tracks.
// Serializing replacements keeps a quick exit from leaving the preview paused.
function setControllerOnly(peer, enabled) {
    if( !peer.mediaSenders ) {
        peer.mediaSenders = peer.peerConnection.getSenders().map(sender => ({sender, track: sender.track}));
    }
    peer.mediaUpdate = (peer.mediaUpdate || Promise.resolve()).then(async function() {
        if( !peerConnections.includes(peer) ) return;
        await Promise.all(peer.mediaSenders.map(({sender, track}) => sender.replaceTrack(enabled ? null : track)));
        if( !enabled && peer.scale && peerConnections.includes(peer) ) await setScaleDownBy(peer.id, peer.scale);
    }).catch(errorHandler);
    return peer.mediaUpdate;
}

// Direct touch and pointer events normally use the socket. Never fall back to TV input
// while Shadow Launch is starting, reconnecting or releasing held controls.
function emitScreencastInput(path, body, ack) {
    var viewer = shadowViewer;
    if( !viewer ) {
        if( ack ) socket.emit(path, body, ack);
        else socket.emit(path, body);
        return;
    }
    if( !viewer.ready || !socket.connected ) {
        if( ack ) ack();
        return;
    }
    var home = path === "/screencast/gamepad" && body.event.type === 1 && body.event.code === PADCODES["🏠"];
    var escape = path === "/screencast/buttons" && body.buttons.includes(27);
    if( home || (escape && (!viewer.gameEscape || viewer.guest)) ) {
        // Finish this poll before releasing pads and removing the viewer.
        if( home ? body.event.value : body.down ) Promise.resolve().then(function() {
            if( shadowViewer === viewer ) closeModal(true);
        });
        return;
    }
    if( viewer.guest && path !== "/screencast/gamepad" && path !== "/screencast/buttons" ) {
        if( ack ) ack();
        return;
    }
    var message = { token: viewer.token, path: path, body: body };
    if( ack ) socket.emit("shadow-input", message, ack);
    else socket.emit("shadow-input", message);
}

/**
 * Send a message over RTC.
 * @param {message} The message to send.
 */
function sendRTCMessage(message) {
    if( shadowViewer ) return emitScreencastInput(message.path, message.body);
    if( !sendChannel || sendChannel.readyState !== "open" ) makeRequest("POST", message.path, Object.assign({ omitSystems: true }, message.body, { id: screencastViewerId || socket.id }));
    else sendChannel.send(JSON.stringify(message));
}

function savedScreencastScale() {
    var saved = Number(window.localStorage.guystationScaleDownFactor);
    return SCALE_OPTIONS.includes(saved) ? saved : AUTO_SCALE;
}

/**
 * Apply this viewer's scale to the current capture track. Serialize updates so a
 * resize or a quick second selection uses fresh RTP sender parameters.
 */
async function setScaleDownBy(id, factor) {
    var peer = peerConnections.find(el => el.id === id);
    if( !peer ) return;
    if( factor !== AUTO_SCALE ) {
        factor = Number(factor);
        if( !Number.isFinite(factor) || factor < 1 ) return;
    }
    peer.scale = factor;
    clearTimeout(peer.scaleTimer);
    peer.scaleUpdate = (peer.scaleUpdate || Promise.resolve()).catch(errorHandler).then(function() {
        var pc = peer.peerConnection;
        if( pc.signalingState !== "stable" || !pc.remoteDescription ) return;
        var sender = pc.getSenders().find(el => el.track && el.track.kind === "video");
        if( !sender ) return;
        var params = sender.getParameters();
        if( !params.encodings || !params.encodings.length ) {
            clearTimeout(peer.scaleTimer);
            peer.scaleTimer = setTimeout(() => setScaleDownBy(id, peer.scale).catch(errorHandler), SCALE_DOWN_TIMEOUT);
            return;
        }

        var scale = peer.scale;
        if( scale === AUTO_SCALE ) {
            var size = sender.track.getSettings();
            var longEdge = Math.max(size.width, size.height);
            var shortEdge = Math.min(size.width, size.height);
            scale = Math.max(1, longEdge / 1280, shortEdge / 720) || 1;
        }
        params.encodings[0].scaleResolutionDownBy = scale;
        params.degradationPreference = "maintain-framerate";
        return sender.setParameters(params).catch(function(err) {
            if( err.name !== "NotSupportedError" ) throw err;
            // Some senders support scaling but reject a degradation preference.
            var scaleOnly = sender.getParameters();
            scaleOnly.encodings[0].scaleResolutionDownBy = scale;
            return sender.setParameters(scaleOnly);
        });
    });
    return peer.scaleUpdate;
}

/**
 * Set the screencast mute.
 * @param {string} id - The id of the peer to scale.
 * @param {boolean} mute - True if the stream should be muted to save speed/reduce jitter buffer delay.
 */
function setScreencastMute( id, mute ) {
    var peer = peerConnections.find(el => el.id === id);
    if( peer && peer.audioTrack ) peer.audioTrack.enabled = !mute;
}

// Keep each viewer's automatic scale in step with the captured monitor.
function watchCaptureSize(track) {
    clearInterval(captureSizeInterval);
    var previous = track.getSettings();
    captureSizeInterval = setInterval(function() {
        var size = track.getSettings();
        if( size.width === previous.width && size.height === previous.height ) return;
        previous = size;
        for( var peer of peerConnections ) {
            if( peer.scale === AUTO_SCALE ) setScaleDownBy(peer.id, AUTO_SCALE).catch(errorHandler);
        }
    }, 1000);
}

/**
 * Handle a potential disconnect.
 * @param {string} [id] - The id of the peer that we lost connection to.
 */
function handlePotentialDisconnect( id ) {
    var peer = peerConnections.find(el => el.id === id);
    if( peer && ["disconnected", "failed"].includes(peer.peerConnection.iceConnectionState) ) {
        stopConnectionToPeer(false, id, isServer ? true : false, didGetStream ? true : false); // note we pretend we are not the streamer even if we are here.
        // this will close the connection, but then it will call all the server functions we need to allow for
        // another connection to take place. Then, the server will try to stop the connection on the menuPage, but
        // it will not pass any of the checks, since peerConnection will already be null as will localStream
    }
}

function closeScreencastPeer(id) {
    var peer = peerConnections.find(el => el.id === id);
    if( !peer ) return;
    peer.peerConnection.ontrack = peer.peerConnection.ondatachannel = null;
    peer.peerConnection.onicecandidate = peer.peerConnection.oniceconnectionstatechange = null;
    peer.peerConnection.close();
    if( peer.audioTrack ) peer.audioTrack.stop();
    clearTimeout(peer.scaleTimer);
    peerConnections = peerConnections.filter(el => el !== peer);
}

/**
 * Stop the peer connection.
 * Since the connection will always be closed from the client, if this is the client
 * this will tell the server to stop too once it has closed.
 * @param {boolean} isStreamer - True if this is the streamer, or we want to pretend that we are
 * @param {string} id - The id of the peer to stop the connection to.
 * @param {boolean} [useIdAsSocketId] - send the id as the socket id - this is what the server will read as the id to stop the connection to. So when we are pretending to not be the server, we should set this to the peer id. When are the client, it should be our socket id.
 * @param {boolean} tryAgain - True if we should try again.
 */
function stopConnectionToPeer( isStreamer, id, useIdAsSocketId, tryAgain ) {
    if( !isStreamer && shadowViewer ) return;
    if( !isStreamer && !isServer ) releaseScreencastControllers();
    closeScreencastPeer(id);
    if( !isStreamer ) {
        if( stopScreencastPointer ) stopScreencastPointer();
        stopScreencastPointer = null;
        sendChannel = null;
        clearInterval(resetCancelStreamingInterval);
        clearInterval(rtmpStatusInterval); // either way, stop rtmp status interval check
        
        // stop letting the server know we exist once it stops expecting us
        // this will only stop the server if this is the last connection
        var form = document.querySelector(".modal #remote-screencast-form");
        var reconnect = tryAgain && form ? form.reconnect : null;
        var viewerId = useIdAsSocketId ? id : screencastViewerId || socket.id;
        screencastViewerId = null;
        resumedScreencastSocketId = null;
        if( socket.auth ) delete socket.auth.screencast;
        setScreencastSpeed(null);
        // Reuse the displayed video and controls after the host releases the old stream.
        makeRequest("GET", "/screencast/stop", { id: viewerId }, reconnect, reconnect);
        if( form && !reconnect ) {
            closeModalCallback = null; // we don't need to call stop connection again
            closeModal();
        }
    }
    // stop streaming if this was the last connection
    else if( !peerConnections.length ) {
        stopHostCapture();
        autoloadEzProfiles();
    }
}
 
// The viewer can receive either the offer or an ICE candidate first.
function getSignalingPeer(id) {
    if( !isServer && screencastViewerId && id === "server" && !peerConnections.length ) startConnectionToPeer(false);
    return peerConnections.find(peer => peer.id === id);
}

/**
 * Handle an offer/answer in WebRTC protocol.
 * Note how this expects data modified by the server to have some identification metadata.
 * @param {Object} data - A peer ID and some sdp data.
 * @param {string} data.id - The peer id.
 * @param {Object} data.sdp - The data associated with the offer/answer.
 */
function handleRemoteSdp(data) {
    var peer = getSignalingPeer(data.id);
    if( !peer ) return;
    var peerConnection = peer.peerConnection;

    // Set the information about the remote peer set in the offer/answer
    peerConnection.setRemoteDescription(new RTCSessionDescription(data.sdp)).then(function() {
        for( var candidate of peer.pendingIce.splice(0) ) {
            peerConnection.addIceCandidate(candidate).catch(errorHandler);
        }
        // If this was an offer sent from guystation, respond to the it
        if( data.sdp.type == "offer" ) {
            // Send an answer
            peerConnection.createAnswer().then(function(data) {createdDescription(peer, data)}).catch(errorHandler);
        }
        else if( data.sdp.type === "answer" ) {
            // An older viewer supplies its scale through the scale endpoint.
            return setScaleDownBy(data.id, peer.scale || data.scale || 1);
        }
    }).catch(errorHandler);
}

/**
 * Handle receiving information about and ICE candidate in the WebRTC protocol.
 * Note: this can happen simulatneously with the offer/call although theoretically happens after.
 * Note how this expects data modified by the server to have some identification metadata.
 * @param {Object} data - A peer ID and some ice data.
 * @param {string} data.id - The peer id.
 * @param {Object} data.sdp - The data associated with the ice candidates.
 */
function handleRemoteIce(data) {
    var peer = getSignalingPeer(data.id);
    if( !peer ) return;
    if( peer.peerConnection.remoteDescription ) {
        peer.peerConnection.addIceCandidate(data.ice).catch(errorHandler);
    }
    else {
        peer.pendingIce.push(data.ice);
    }
}

/**
 * Handle when we have successfully determined one of our OWN ice candidates.
 * @param {string} id - The id of the peer.
 * @param {Event} event - The event that triggers this handler.
 */
function gotIceCandidate(id, event) {
    if(event.candidate != null) {
        // alert the signal server about this ice candidate
        socket.emit("ice", {id: id, candidate: event.candidate});
    }
}

/**
 * Handle when the local description has been successfully determined.
 * @param {Object} peer - The peer that requested the description.
 * @param {Object} description - A generated local description necessary to include in an offer/answer.
 */
function createdDescription(peer, description) {
    if( !peerConnections.includes(peer) ) return;
    var peerConnection = peer.peerConnection;
    // remove the max birate cap for availableOutgoingBitrate
    var arr = description.sdp.split('\r\n');
    arr.forEach((str, i) => {
        if (/^a=fmtp:\d*/.test(str)) {
            arr[i] = str + ';x-google-max-bitrate=20000;x-google-min-bitrate=0';
        }
        else if (/^a=mid:(1|video)/.test(str)) {
            arr[i] += '\r\nb=AS:20000';
        }
    });
    description = new RTCSessionDescription({
        type: description.type,
        sdp: arr.join('\r\n'),
    });
    peerConnection.setLocalDescription(description).then(function() {
        if( !peerConnections.includes(peer) ) return;
        var message = {id: peer.id, description: peerConnection.localDescription};
        if( description.type === "answer" ) message.scale = savedScreencastScale();
        socket.emit("sdp", message);
    }).catch(errorHandler);
}

/**
 * Handler for when a remote stream has been found.
 * @param {Event} event - The event that triggered the stream.
 */
function gotRemoteStream(event) {
    didGetStream = true;
    if( "jitterBufferTarget" in event.receiver ) event.receiver.jitterBufferTarget = 0;
    else if( "playoutDelayHint" in event.receiver ) event.receiver.playoutDelayHint = 0;
    var stream = new MediaStream( [event.track] );
    if( event.track.kind === "video" ) {
        document.querySelector(".modal #remote-screencast-form video, .modal #browser-controls-form video, .black-background video").srcObject = stream;
    }
    else {
        document.querySelector(".modal #remote-screencast-form audio, .modal #browser-controls-form audio, .black-background audio").srcObject = stream;
        if( window.localStorage.guystationScreencastMute === "true" ) {
            makeRequest("POST", "/screencast/mute", { id: screencastViewerId || socket.id, mute: true, omitSystems: true });
        }
    }
}

/**
 * The error handler for Screencast.
 * @param {Error} error - The error.
 */
function errorHandler(error) {
    console.log(error);
}


// End screencast section

// The menu page will always start and stop rtmp.
// When the client indiciates they want to start, the server will tell the menuPage
// When the server detects we need to stop (no more clients), it will tell the menuPage
// The menuPage will communicate back with the server as need be.
/**
 * Stream to RTMP.
 * This is done on the server.
 * This will significantly decrease data transfer time between the webrtc stream and ffmpeg.
 * @param {string} url - The rtmp url to stream to. 
 */
function streamToRtmp( url ) {
    if( !isServer ) return;
    if( !localStream ) return;
    socket.emit("rtmp-start", url);

    var startRecording = function() {
        rtmpRecorder = new MediaRecorder(localStream, {mimeType: "video/webm\;codecs=h264", audioBitsPerSecond: 44100}); // if there is already a media recorder, this will still have its state
        rtmpRecorder.start(MEDIA_RECORDER_TIMESLICE);
        rtmpRecorder.ondataavailable = function(e) {
            socket.emit("rtmp-binarydata", e.data);
        }
    }
    if( rtmpRecorder ) {
        try {
            rtmpRecorder.onstop = startRecording;
            rtmpRecorder.stop();
        }
        catch(err) {
            console.log(err);
            // ok
            startRecording();
        }
    }
    else {
        startRecording();
    }
}

/**
 * Stop streaming to RTMP.
 */
function stopStreamtoRtmp() {
    if( !isServer ) return;

    if( rtmpRecorder ) {
        try {
            rtmpRecorder.onstop = null;
            rtmpRecorder.stop();
        }
        catch(err) {
            // ok
        }
    }
    socket.emit("rtmp-stop");
}

// polyfill
if (window.NodeList && !NodeList.prototype.forEach) {
   NodeList.prototype.forEach = Array.prototype.forEach;
}
/**
 * Polyfill for `ChildNode.replaceWith()`
 *
 * @see  https://developer.mozilla.org/en-US/docs/Web/API/ChildNode/replaceWith
 */
function replaceWith()
{
    "use-strict";
 
    var parent = this.parentNode;
    var i = arguments.length;
    var currentNode;
 
    if (!parent) {
        return;
    }
 
    // If there are no arguments.
    if (!i) {
        parent.removeChild(this);
    }
 
    // i-- decrements i and returns the value of i before the decrement.
    while (i--) {
        currentNode = arguments[i];
        if (typeof currentNode !== "object") {
            currentNode = this.ownerDocument.createTextNode(currentNode);
        } else if (currentNode.parentNode) {
            currentNode.parentNode.removeChild(currentNode);
        }
 
        // The value of "i" below is after the decrement.
        if (!i) {
            /**
             * If currentNode is the first argument
             *   (currentNode === arguments[0]).
             */
            parent.replaceChild(currentNode, this);
        } else {
            /**
             * If currentNode isn't the first.
             */
            parent.insertBefore(currentNode, this.previousSibling);
        }
    }
}
 
 
if (!Element.prototype.replaceWith) {
    Element.prototype.replaceWith = replaceWith;
}
 
if (!CharacterData.prototype.replaceWith) {
    CharacterData.prototype.replaceWith = replaceWith;
}
 
if (!DocumentType.prototype.replaceWith) {
    DocumentType.prototype.replaceWith = replaceWith;
}
 
/* <> */
/**
 * ChildNode.after() polyfill
 * Adapted from https://github.com/jserz/js_piece/blob/master/DOM/ChildNode/after()/after().md
 * @author Chris Ferdinandi
 * @license MIT
 */
 (function (elem) {

	// Check if element is a node
	// https://github.com/Financial-Times/polyfill-service
	var isNode = function (object) {

		// DOM, Level2
		if (typeof Node === 'function') {
			return object instanceof Node;
		}

		// Older browsers, check if it looks like a Node instance)
		return object &&
			typeof object === "object" &&
			object.nodeName &&
			object.nodeType >= 1 &&
			object.nodeType <= 12;

	};

	// Add after() method to prototype
	for (var i = 0; i < elem.length; i++) {
		if (!window[elem[i]] || 'after' in window[elem[i]].prototype) continue;
		window[elem[i]].prototype.after = function () {
			var argArr = Array.prototype.slice.call(arguments);
			var docFrag = document.createDocumentFragment();

			for (var n = 0; n < argArr.length; n++) {
				docFrag.appendChild(isNode(argArr[n]) ? argArr[n] : document.createTextNode(String(argArr[n])));
			}

			this.parentNode.insertBefore(docFrag, this.nextSibling);
		};
	}

})(['Element', 'CharacterData', 'DocumentType']);
