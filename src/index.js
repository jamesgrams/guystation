/**
 * @file    Index for the GuyStation application
 * @author  James Grams
 * Please note: You should be in the main the guystation directory when running this file.
 */

const express = require('express');
const puppeteer = require('puppeteer');
const proc = require( 'child_process' );
const {randomBytes} = require("crypto");
const fs = require('fs');
const fsExtra = require('fs-extra');
const { findLaunchRom, selectSaveLink, readMetadataFile, updateMetadataFile, emulatorArguments,
    restoreCitraMetadata, ensureVbamSaveOverrides } = require("./lib/game-files");
const { createShadowSession, shadowComputer } = require("./lib/shadow-session");
const {graphicsCommand, emulatorGraphics} = require("./lib/shadow-desktop");
const {createSpeedControl, configureSpeed, citraSpeedAvailable} = require("./lib/emulator-speed");
const saveHistory = require("./lib/save-history");
const quickResume = require("./lib/quick-resume");
const {startShadowBrowser, isShadowTarget, tabCaptureArgs, createStationPage} = require("./lib/shadow-browser");
const {createMediaPreviews} = require("./lib/media-previews");
const {preparePcInstaller, signalWineGames, wineDisplayArgs} = require("./lib/pc-installer");
const {startWineMidi} = require("./lib/pc-audio");
const {createDiscImporter, rollbackDisc, interrupted: interruptedDisc, message: discMessage} = require("./lib/disc-import");
const {ensureWinePrefix, prepareWindowsGame, startDiscDesktop, installerEnvironment} = require("./lib/disc-windows");
const {createPipVideo} = require("./lib/pip-video");
const {createSwitch2Stream} = require("./lib/switch2-stream");
const {createTvRemoteRouter, controlBrowserMedia, navigationKeys, remoteGameKeyArgs, remotePointerWindow} = require("./lib/tv-remotes");
const {watchLocalTvGamepads} = require("./lib/local-tv-gamepads");
const {createSteamLibrary} = require("./lib/steam-library");
const {launchSteamSession, launchSteamLibrary, readSteamAccount} = require("./lib/steam-session");
const {eligibleMediaVideo} = require("./lib/media-video");
const {gameSearchQuery, gameFallbackQuery, selectGameMatch, preferredGamePlatform} = require("./lib/igdb");
const util = require('util');
const exec = util.promisify(proc.exec);
const execFile = util.promisify(proc.execFile);
const path = require('path');
const {downloadUrl, downloadFile} = require("./lib/game-download");
const {isYoutubeUrl, downloadYoutube} = require("./lib/youtube-download");
const os = require('os');
const headlessSession = process.env.GUYSTATION_HEADLESS === "1";
const desktopAccount = headlessSession
    ? require("./lib/headless-account")(process.cwd())
    : { username: proc.execFileSync("logname", { encoding: "utf8" }).trim() };
const desktopHome = desktopAccount.homedir || path.join("/home", desktopAccount.username);
if( headlessSession ) {
    process.env.GUYSTATION_USER = desktopAccount.username;
    process.env.HOME = desktopHome;
}
const multer = require('multer');
const upload = multer({ dest: '/tmp/', defParamCharset: 'utf8' });
// IO Sockets server for screen
const server = require('http').createServer();
const io = require('./lib/socket-server')(server, {
    isLocalGame: ({system, game, parents}) => {
        const entry = getGameDictEntry(system, game, parents);
        return !!entry && entry.game === game && !entry.status && !entry.isFolder;
    },
    resolvePip: resolveDevicePip,
    pipWorker: () => startShadowBrowser(browser)
});
const axios = require('axios');
const robot = require("../node_modules/.guystation/screencast-pointer.node");
const {moveRelativePointer} = robot;
if( !moveRelativePointer ) throw new Error("Run sh scripts/build-native.sh to update GuyStation's X11 input helpers.");
const ioctl = require("ioctl");
const uinput = require("./lib/uinput");
const ScreencastInputQueue = require("./lib/screencast-input");
const uinputStructs = require("./lib/uinput_structs");
const isBinaryFile = require("isbinaryfile").isBinaryFile;
const {
    translateEzKey, updateCitraStick, setDesmumeControls, setMupenDirection,
    mupenPorts, updateMupenDevices, setPcsxrControls, releaseVbamShortcut
} = require("./lib/ez-bindings");
const { readEzNativeIni, readBlastemConfig, orderOnepadConfig } = require("./lib/ez-config-files");
const x11InputNames = require("./lib/x11map").inputNames;
const volumeKeys = require("./lib/x11map").volumeKeys;
const XKB_MODIFIERS = {
    16: "LFSH", 1001: "RTSH", 17: "LCTL", 1002: "RCTL",
    18: "LALT", 1003: "RALT", 91: "LWIN", 92: "RWIN"
};
const { stringify } = require('querystring');
const ppssppGamepadCode = require("./lib/ppssppmap").gamepadCode;
const generatePpssppControllersMap = require("./lib/ppssppmap").generateControllerMap;
const Porcupine = require("@picovoice/porcupine-node");
const recorder = require("node-record-lpcm16");
const hash = require("object-hash");

const PORT = 8080;
const SOCKETS_PORT = 3000;
const STATIC_PORT = 80;
const ASSETS_DIR = "assets";
const CURRENT_SAVE_DIR = "current";
const DEFAULT_SAVE_DIR = "default";
const SCREENSHOTS_DIR = "screenshots";
const NAND_TMP_DIR = "nand_tmp";
const SYSTEMS_DIR = "systems";
const SYSTEMS_TMP_DIR = "systems_tmp";
const GAMES_DIR = "games";
const SAVES_DIR = "saves";
const WORKING_DIR = process.cwd();
const SEPARATOR = path.sep;
const PLAYLIST_SEPERATOR = "2wt21ionvmae7ugc10bme9"; // make sure this is the same value as on the frontend - don't let this start with 0
const METADATA_FILENAME = "metadata.json";
const SYSTEMS_DIR_FULL = WORKING_DIR + SEPARATOR + SYSTEMS_DIR;
const steamLibrary = createSteamLibrary(desktopHome);
const steamHistoryPath = path.join(WORKING_DIR, "steam-history.json");
const Players = require("./lib/players");
const players = new Players(path.join(WORKING_DIR, "players.json"));
let steamCatalogRevision;
let catalogPreviewsChanged = false;
const mediaPreview = createMediaPreviews(path.join(SYSTEMS_DIR_FULL, "media", "previews"), () => { catalogPreviewsChanged = true; });
const SUCCESS = "success";
const FAILURE = "failure";
const SPACE = " ";
// https://stackoverflow.com/questions/3050518/what-http-status-response-code-should-i-use-if-the-request-is-missing-a-required
const HTTP_SEMANTIC_ERROR = 422;
const HTTP_OK = 200;
const HTTP_TEMPORARILY_UNAVAILABLE = 503;
const INDEX_PAGE = "index.html";
const LOCALHOST = "localhost";
let IP = "";
const IP_TRIES = 10;
const IP_WAIT = 2000;
const ESCAPE_DOUBLE_TAP_MS = 500;
const KILL_COMMAND = "kill -9 ";
const KILL_FIRST_COMMAND = "kill ";
const RESUME_COMMAND = "kill -CONT ";
const PAUSE_COMMAND = "kill -STOP ";
const SLEEP_HALF_COMMAND = "sleep 0.5";
const MAX_ACTIVATE_TRIES = 30;
// Retry ten times in the first second, then once a second as before.
const STARTUP_ACTIVATE_TRIES = MAX_ACTIVATE_TRIES + 9;
const FOCUS_CHROMIUM_COMMAND = "wmctrl -a 'Chrom'";
const NAND_ROM_FILE_PLACEHOLDER = "ROM_FILE_PLACEHOLDER";
const BROWSER = "browser";
const MEDIA = "media";
const MENU = "menu";
const GOOGLE_SEARCH_URL = "https://google.com/search?q=";
const HTTP = "http://";
const UP = "up";
const DOWN = "down";
const SCROLL_AMOUNT_MULTIPLIER = 0.8;
const LINUX_CHROME_PATH = "/usr/bin/google-chrome";
const HOMEPAGE = "https://game103.net";
const INVALID_CHARACTERS = ["/"];
const GET_RESOLUTION_COMMAND = "xrandr | grep -A 100 'connected primary' | grep '*' | tr -s ' ' |cut -d' ' -f 2 | sed -n '1p'"; // e.g. "1920x1080"
const SET_RESOLUTION_COMMAND = "xrandr --output $(xrandr --listmonitors | grep '*' | tr -s ' ' | cut -d' ' -f 5) --mode ";
const GET_NUM_MONITORS_COMMAND = "xrandr --listmonitors | grep 'Monitors: ' | cut -d' ' -f 2";
const CHECK_TIMEOUT = 100;
const ACTIVE_WINDOW_COMMAND = "xdotool getwindowfocus getwindowname";
const PAGE_TITLE = "GuyStation - Google Chrome";
const CHECK_MEDIA_PLAYING_INTERVAL = 100;
const ENTIRE_SCREEN = "Entire screen";
const SCREEN_ONE = "Screen 1"; // Screen 1 will always be the primary monitor
const IS_SERVER_PARAM = "is_server";
const STREAMING_HEARTBEAT_TIME = 10000; // after 10 seconds of no response from the client, we will force close the stream
const GIT_FETCH_COMMAND = "git -C ~/guystation fetch";
const GIT_UPDATES_AVAILABLE_COMMAND = 'if [ $(git -C ~/guystation rev-parse HEAD) != $(git -C ~/guystation rev-parse @{u}) ]; then echo "1"; else echo "0"; fi;';
const GIT_PULL_COMMAND = "git -C ~/guystation pull";
const START_GUYSTATION_COMMAND = headlessSession ? "npm start" : "sudo npm --prefix=~/guystation start";
const RESTART_GUYSTATION_COMMAND = 'sleep 5; ' + START_GUYSTATION_COMMAND + ' -- "$@" 2>&1 | logger &';
const NPM_INSTALL_COMMAND = "sudo npm --prefix=~/guystation install";
const REBOOT_GUYSTATION_COMMAND = "reboot";
const ONE_WEEK_MILLISECONDS = 604800000;
// these are the platform ids of systems in the igdb api
// by defining them, we prevent a lookup
const PLATFORM_LOOKUP = {
    "nds": [20],
    "n64": [4],
    "wii": [5],
    "ps1": [7],
    "ps2": [7, 8], // preserve searches for existing PS1 games in the PS2 library
    "nes": [18],
    "snes": [19],
    "nds": [20],
    "ngc": [21],
    "gba": [33, 22, 24], // gb, gbc, & gba
    "psp": [38],
    "3ds": [37, 137], // 3ds & new 3ds
    "pc": [6, 13], // pc & dos
    "dos": [6, 13],
    "sg": [29]
}
const IGDB_CLIENT_ID = process.env.GUYSTATION_IGDB_CLIENT_ID;
const IGDB_CLIENT_SECRET = process.env.GUYSTATION_IGDB_CLIENT_SECRET;
const TWITCH_CODE = process.env.GUYSTATION_TWITCH_CODE;
const DEFAULT_TWITCH_GAME_NAME = "GuyStation";
const IGDB_PATH = "igdb.json";
const TWITCH_PATH = "twitch.json";
const SETTINGS_PATH = "settings.json";
const TWITCH_STREAM_PATH = "twitch-stream.json";
const IGDB_TWITCH_OAUTH_URL= `https://id.twitch.tv/oauth2/token?client_id=${IGDB_CLIENT_ID}&client_secret=${IGDB_CLIENT_SECRET}&grant_type=client_credentials`;
const TWITCH_CODE_TO_TOKEN_URL = `https://id.twitch.tv/oauth2/token?client_id=${IGDB_CLIENT_ID}&client_secret=${IGDB_CLIENT_SECRET}&code=${TWITCH_CODE}&grant_type=authorization_code&redirect_uri=http://localhost`;
const TWITCH_REFRESH_TOKEN_URL = `https://id.twitch.tv/oauth2/token?grant_type=refresh_token&client_id=${IGDB_CLIENT_ID}&client_secret=${IGDB_CLIENT_SECRET}&refresh_token=`;
const TWITCH_CATEGORIES_ENDPOINT = "https://api.twitch.tv/helix/search/categories?first=1&query=";
const TWITCH_GAMES_ENDPOINT = "https://api.twitch.tv/helix/games?name=";
const TWITCH_VALIDATION_ENDPOINT = "https://id.twitch.tv/oauth2/validate";
const TWITCH_CHANNELS_ENDPOINT = "https://api.twitch.tv/helix/channels";
const GAMES_ENDPOINT = "https://api.igdb.com/v4/games";
const IGDB_MATCH_VERSION = 2;
const IGDB_REQUEST_INTERVAL_MS = 270;
const pendingGamePreviews = new Map();
const gamePreviewRetryAfter = new Map();
let gamePreviewQueue = Promise.resolve();
const IGDB_HEADERS = { 
    'Content-Type': 'text/plain'
}
const TWITCH_HEADERS = {
    'Content-Type': 'application/json',
    'Host': 'id.twitch.tv'
}
const TWITCH_API_HOST = "api.twitch.tv";
const COVER_FILENAME = "cover.jpg";
const USER_DATA_DIR = "../chrome";
const STATUS_FILE = USER_DATA_DIR + SEPARATOR + "Default" + SEPARATOR + "Preferences";
// sharing prompt either starts with http://localhost or GuyStation on older chrome
const SHARING_PROMPT = "is sharing your screen.";
const HEADLESS_SHARING_PROMPT_TITLE = "^(http://localhost(:[0-9]+)?|localhost(:[0-9]+)?|GuyStation) is sharing your screen[.]$";
const SHARING_PROMPT_DELAY_TIME = 100;
const SHARING_PROMPT_MAX_TRIES = 5;
const SYSTEM_3DS = '3ds';
const SYSTEM_N64 = 'n64';
const SYSTEM_GBA = 'gba';
const SYSTEM_NDS = "nds";
const SYSTEM_SNES = "snes";
const SYSTEM_NES = "nes";
const SYSTEM_NGC = "ngc";
const SYSTEM_PS1 = "ps1";
const SYSTEM_PS2 = "ps2";
const SYSTEM_PSP = "psp";
const SYSTEM_WII = "wii";
const SYSTEM_SG = "sg";
const SYSTEM_PC = "pc";
const SYSTEM_DOS = "dos";
const UINPUT_PATH = "/dev/uinput";
const UINPUT_MODE = "w+";
const VIRTUAL_GAMEPAD_NAME = "GuyStation Gamepad";
const SHARING_PROMPT_TRANSPARENT_COMMAND = "xprop -id $(wmctrl -l | grep '"+ SHARING_PROMPT +"' | cut -d ' ' -f 1) -format _NET_WM_WINDOW_OPACITY 32c -set _NET_WM_WINDOW_OPACITY 0x00000000";
const SHARING_PROMPT_GET_WINDOW_INFO_COMMAND = "xwininfo -id $(xdotool search --name '" + SHARING_PROMPT + "')";
const SHARING_PROMPT_MOVE_WINDOW = "xdotool windowmove $(xdotool search --name '"+ SHARING_PROMPT +"') ";
const SHARING_PROMPT_MINIMUM = 0;
const SHARING_PROMPT_MAXIMUM = 10000;
const SHARING_PROMPT_TOP_AREA = 200;
const FAILSAFE_TRIES_INTERVAL = 1000;
const FULLSCREEN_STATE = "_NET_WM_STATE_FULLSCREEN";
const HIDDEN_STATE = "_NET_WM_STATE_HIDDEN";
const FAKE_MICROPHONE_COMMAND = "modprobe snd_aloop";
const LIST_SOURCE_OUTPUTS_COMMAND = "pacmd list-source-outputs";
const MOVE_SOURCE_OUTPUT_COMMAND = "pacmd move-source-output ";
const GET_DEFAULT_AUDIO_DEVICE_COMMAND = "pacmd list-sinks | grep -A 100000 '* index'";
const GET_DEFAULT_MICROPHONE_COMMAND = "pacmd list-sources | grep '* index'";
const GET_CARD_BY_INDEX_COMMAND = "pacmd list-cards | grep -A 100000 'index: ";
const GET_CARD_BY_INDEX_END_COMMAND = "'";
const SET_CARD_PROFILE_COMMAND = "pacmd set-card-profile ";
const CARD_PROFILE_OFF = " off";
const GOOGLE_CHROME_AUDIO_IDENTIFIER = "google-chrome";
const PACMD_PREFIX = headlessSession ? "" : 'export PULSE_RUNTIME_PATH="/run/user/$(id --user $(logname))/pulse/" && sudo -u $(logname) -E ';
const STATUS_DOWNLOADING = "downloading";
const STATUS_ROM_FAILED = "failed";
const STRING_TYPE = "string";
const OBJECT_TYPE = "object";
const CHROMIUM_ARG = "--chromium";
const SAMBA_FLAG = "--smb";
const REQUEST_LOCKED_CHECK_TIME = 100;
const RELOAD_MENU_PAGE_INTERVAL = 14400000; // 4 hours
const RELOAD_MENU_PAGE_MORE_TIME_NEEDED = 600000; // 10 minutes
const BROWSE_SCRIPT_INTERVAL = 3000;
const BROWSE_LINE_TRIES = 4;
const CLOSE_PAGE_TIMEOUT = 2000;
const CLOUDFLARE_COOKIE = "__cf_bm";

const CONFIG_JOINER = ",";
const CONTROL_STRING = "$CONTROL";
const KEY_CONTROL_TYPE = "key";
const AXIS_CONTROL_TYPE = "axis";
const BUTTON_CONTROL_TYPE = "button";
const DIRECTION_PLUS = "+";
const NES_JOYSTICK = "Joystick";
const NES_KEYBOARD = "Keyboard";
const NES_DEVICE_TYPE_KEY = "SDL.Input.GamePad.0DeviceType";
const NES_DEVICE_NUM_KEY = "SDL.Input.GamePad.0DeviceNum";
const DEFAULT_PSP_CONTROLLER_ID = "default";
const EZ_CONTROL_PATH = "profiles.json";
const NGC_GAMEPAD = "evdev/0/Gamepad";
const NGC_VIRTUAL_KEYBOARD = "XInput2/0/Virtual core pointer";
const NGC_PAD_KEY = "GCPad1";
const NGC_DEVICE_TYPE_KEY = "Device";
const NGC_IS_KEYBOARD_INDICATOR = "Buttons/A";
const WII_PAD_KEY = "Wiimote1";
const WII_CLASSIC_KEY = "Extension";
const WII_CLASSIC_VALUE = "Classic";
const WII_NUNCHUK_VALUE = "Nunchuk";
const WII_SOURCE_KEY = "Source";
const WII_SOURCE_EMULATED = 1;
const HOTKEY_PAD_KEY = "Hotkeys";
const SNES_MANUAL_CONTROLLER = "Joypad 0";
const SCREENSHOT_CONTROL = "Screenshot";
const WATCH_FOLDERS_INTERVAL = 3000;
const BLANK_PAGE = "about:blank";
const CHROME_NAME = /application\.name = \"(Google )?Chrom/;
const MUTE_MODES = {
    none: "none",
    game: "game",
    browser: "browser",
    all: "all"
}
const ENSURE_MUTE_TIMEOUT_TIME = 6000;
const LEFT = "left";
const RIGHT = "right";
const BROWSER_GAMEPAD_PATH = "browser-gamepad.json";
// Pass the menu's keyboard straight to Puppeteer. Browser games don't need
// to fetch GuyStation assets or allow external scripts in their page policy.
const browserGamepadScript = `(${startBrowserGamepadCursor})(${require("../assets/pad-keyboard")},
    ${JSON.stringify(fs.readFileSync(path.join(__dirname, "../assets/pad-keyboard.css"), "utf8"))},
    ${browserTextTarget}, ${JSON.stringify(GOOGLE_SEARCH_URL)})`;
const SIGTERM = 'SIGTERM';
const UPDATE_PLAYTIME_INTERVAL = 60000; // 1 minute
const VOICE_KEYWORDS = ["bumblebee"];
const VOICE_SENSITIVITIES = VOICE_KEYWORDS.map( el => 0.75 );
const VOICE_RECORDER_TYPE = "arecord";
const VOICE_SAMPLE_RATE_HERTZ = 16000;
const SORT_PLAYTIME = "totalPlaytime";
const SORT_RECENT = "mostRecentPlaytime";
const STOPWORDS = ["i", "me", "my", "myself", "we", "our", "ours", "ourselves", "you", "your", "yours", "yourself", "yourselves", "he", "him", "his", "himself", "she", "her", "hers", "herself", "it", "its", "itself", "they", "them", "their", "theirs", "themselves", "what", "which", "who", "whom", "this", "that", "these", "those", "am", "is", "are", "was", "were", "be", "been", "being", "have", "has", "had", "having", "do", "does", "did", "doing", "a", "an", "the", "and", "but", "if", "or", "because", "as", "until", "while", "of", "at", "by", "for", "with", "about", "against", "between", "into", "through", "during", "before", "after", "above", "below", "to", "from", "in", "out", "over", "under", "again", "further", "then", "once", "here", "there", "when", "where", "why", "how", "all", "any", "both", "each", "few", "more", "most", "other", "some", "such", "no", "nor", "not", "only", "own", "same", "so", "than", "too", "very", "s", "t", "can", "will", "just", "don", "should", "now", "on", "off", "up", "down"];

const SAMBA_SAVE_NAND_TRIES = 3;
const SAMBA_SAVE_NAND_TIME = 10000;
const DISCONNECT_CONTROLLER_TIMEOUT = 30000;
const SW_FILE = path.join(__dirname, '../assets/sw.js');

const DEFAULT_PROFILES_DICT = {
    "GuyStation Virtual Controller": {
        "A":"button(0)-0003-0003",
        "B":"button(1)-0003-0003",
        "X":"button(2)-0003-0003",
        "Y":"button(3)-0003-0003",
        "L":"button(4)-0003-0003",
        "R":"button(5)-0003-0003",
        "L2":"button(6)-0003-0003",
        "R2":"button(7)-0003-0003",
        "Select":"button(8)-0003-0003",
        "Start":"button(9)-0003-0003",
        "L3":"button(11)-0003-0003",
        "R3":"button(12)-0003-0003",
        "Up":"button(13)-0003-0003",
        "Down":"button(14)-0003-0003",
        "Left":"button(15)-0003-0003",
        "Right":"button(16)-0003-0003",
        "Axis X-":"axis(0-)-0003-0003",
        "Axis X+":"axis(0+)-0003-0003",
        "Axis Y-":"axis(1-)-0003-0003",
        "Axis Y+":"axis(1+)-0003-0003",
        "Axis X2-":"axis(2-)-0003-0003",
        "Axis X2+":"axis(2+)-0003-0003",
        "Axis Y2-":"axis(3-)-0003-0003",
        "Axis Y2+":"axis(3+)-0003-0003",
        "Screenshot": ""
    }
};

const ERROR_MESSAGES = {
    "noSystem" : "System does not exist",
    "noGame": "Game does not exist",
    "gameBeingPlayed": "Please quit the current game first",
    "noRomFile": "No ROM found for game",
    "noRunningGame": "No game currently running",
    "usingReservedSaveName": "You can't use the name 'current' for a save",
    "saveAlreadyExists": "A save with that name already exists",
    "saveDoesNotExist": "Save does not exist",
    "noFileInUpload": "No file or filename were found in the upload request",
    "locationDoesNotExist": "The location specified does not exist",
    "gameAlreadyExists": "A game with that name already exists",
    "anotherRequestIsBeingProcessed": "Another request is already being processed",
    "gameNameRequired": "A name is required to add a new game",
    "romFileRequired": "A ROM file is required to add a new game",
    "saveNameRequired": "A name is required to add a new save",
    "saveAlreadySelected": "Save already selected",
    "browsePageClosed": "The browser is closed",
    "browsePageInvalidCoordinates": "Invalid click coordinates",
    "browseInvalidDirection": "Invalid scroll direction",
    "browsePageNotFound": "The specified page was not found",
    "nonEmptyDirectory": "A folder with items inside it can't be deleted",
    "convertGameToFolder": "A game can't be converted to a folder",
    "convertFolderToGame": "A folder can't be converted to a game",
    "convertPlaylistToFolder": "A playlist can't be converted to a game",
    "convertFolderToPlaylist": "A folder can't be converted to a playlist",
    "convertPlaylistToGame": "A playlist can't be converted to a game",
    "convertGameToPlaylist": "A game can't be converted to a playlist",
    "folderHasGameBeingPlayed": "This folder has games in it that are being played",
    "folderCantBeUnderItself": "A folder can't be moved under itself",
    "invalidCharacterInName": "Invalid character in name",
    "menuPageClosed": "The menu page is closed",
    "invalidButton": "Button does not exist",
    "noMediaPlaying": "No media is playing",
    "playlistItemsRequired": "Playlist items are required",
    "invalidSymlink": "The desired link does not exist",
    "playlistsOnlyForMedia": "Playlists are only allowed for media",
    "folderContainsPlaylistsOnlyForMedia": "This folder contains playlists which are only allowed for media",
    "invalidPlaylistItem": "In invalid item was included in the playlist",
    "addFolderToPlaylist": "A folder can't be added to a playlist",
    "addPlaylistToPlaylist": "A playlist can't be added to a playlist",
    "symlinkToItemBeingPlayed": "Please stop playing any references to this track",
    "playlistHasGameBeingPlayed": "This playlist has tracks in it that are being played",
    "connectionAlreadyExists": "A connection already exists",
    "screencastAlreadyStarted": "The screencast has already started",
    "screencastNotStarted": "The screencast is not running yet",
    "clientAndServerAreNotBothConnected": "The client and server are not both ready",
    "invalidParents": "Invalid parents",
    "noGamesForMediaOrBrowser": "Media and Browser have no games",
    "alreadyFetchedWithinWeek": "Info has already been fetched this week",
    "noGameInfo": "No game info available",
    "noApiKey": "No IGDB API credentials",
    "invalidFileName": "Invalid file name",
    "genericError": "An uncaught error ocurred",
    "invalidMessage": "Invalid message",
    "couldNotCreateGamepad": "Could not create a gamepad",
    "gamepadNotConnected": "Gamepad not connected",
    "downloadRomError": "An error ocurred downloading the ROM",
    "invalidUrl": "Invalid URL",
    "romNotYetDownloaded": "ROM still downloading",
    "romFailedDownload": "This ROM failed to download. Please try again",
    "configNotAvailable": "This emulator is unavailable for configuration",
    "invalidProfile": "Invalid profile",
    "noUrl": "No URL for site",
    "invalidSiteJson": "Invalid JSON for site",
    "siteUrlRequired": "The siteUrl key is required for site JSON",
    "couldNotSetScale": "Could not set scale",
    "couldNotSetMute": "Could not set mute",
    "invalidFilepath": "Invalid filepath",
    "couldNotFetchIGDBInfo": "Could not fetch IGDB information",
    "pipPageClosed": "The PIP page is closed",
    "couldNotFindVideo": "Could not find video on page",
    "couldNotMuteProperly": "Could not mute properly",
    "invalidMuteMode": "Invalid mute mode",
    "invalidSeconds": "Invalid timestamp",
    "invalidTrack": "Invalid track number",
    "alreadyStreamingRtmp": "Already streaming RTMP",
    "rtmpUrl": "Please enter a RTMP url",
    "twitchNoValidate": "Could not validate Twitch",
    "notStreamingRTMP": "No current RTMP stream",
    "noTwitchCode": "No Twitch code found",
    "invalidTwitchCode": "Invalid Twitch code",
    "couldNotFetchTwitchInfo": "Could not fetch Twitch information",
    "couldNotFindTwitchUsername": "Could not find Twitch username",
    "anotherTwitchRequest": "Twitch request outdated",
    "invalidRomCandidate": "Invalid ROM candidate",
    "pcStillLoading": "PC still loading",
    "streamCurrentlyFetching": "Info currently being fetching",
    "watchTimeMedia": "Timestamp can only be set for media",
    "playlistTrack": "Tracks can only be set for playlists"
}

// We will only allow for one request at a time for app
let requestLocked = false;
let hookLocked = false;

let currentSystem = null;
let currentGame = null;
let currentParentsString = null;
let currentEmulator = null;
let tvSessionId = null;
let currentGameStart = null;
let pendingGameLaunches = 0;
let launchCover = null;
const shadowLaunch = createShadowSession({
    tvSystem: () => currentEmulator && currentSystem,
    busy: () => requestLocked || pendingGameLaunches > 0 || stoppingGuystation,
    resolve: resolveShadowGame,
    authorize: authorizeShadowPlayer,
    monitorWineInstall,
    browserWorker: () => startShadowBrowser(browser),
    onLocksChanged: locks => io.emit("shadow-locks", locks),
    onGamesChanged: games => io.emit("shadow-games", games),
    recordLaunch: ({system, game, parents, playerId}) => recordItemLaunch(system, game, parents, {id: playerId}, (players.catalogs.get(playerId) || {}).systems),
    recordTime: ({system, game, parents, playerId}, start, end) => recordPlaytime(system, game, parents, start, end, {id: playerId})
});
let recordCurrentPlaytime = null;
let currentPlaytimeInterval = null;

let systemsDict = {};
let systemsDictHash = "";
let systemsDictHashNoPlaytimeInfo = "";
let profilesDict = {};
const gameEz = require("./lib/game-ez").createGameEz({
    home: desktopHome,
    journal: path.join(desktopHome, ".local/state/guystation/ez-restore.json"),
    configFor: async system => {
        // A different player can hide this system after a station restart.
        if( systemsDict[system] ) return systemsDict[system].config;
        if( typeof system === "string" && /^[a-z0-9]+$/.test(system) ) return (await readSystemMetadata(system)).config;
    },
    setControls
});

let browser = null;
let menuPage = null;
let dedicatedMenuWindow = false;
let stoppingGuystation = false;
let hotwordRecording = null;
let pipPage = null;
let pipVideo = null;
let pipWindowParent = 0;
let muteMode = null;
let previousMuteMode = MUTE_MODES.none;
let browsePage = null;
let youtubeCastPage = null;
let properResolution = null;
let clearMediaPlayingInterval = null;
let needToRefocusGame = false;
let gamepadFileDescriptors = [];
let properEmulatorResolution = null;
let fullscreenCheckTimer = null;
let pcInstaller;
let ensureMuteTimeout = null;
let mutePulseOptions;
let muteSubscription = null;
let muteWrites = Promise.resolve();
let queuedMuteWrite = null;
let browserAudioSeparated = false;
let fullscreenPip = false;
let needToRefocusPip = false;
let browserControlsCache = null;
const browserGamepadBindings = new WeakMap();
const browserMouseButtonOwners = new Map();
let currentTwitchRequest = 0;
let expressStatic = null;
let expressDynamic = null;
let socketsServer = null;
let localTvGamepads;
let streamIsFetching = false;
const screencastInputQueues = new Map();
const screencastMenuEscapes = new Set();
const screencastGameEscapes = new Set();
const escapeTaps = new Map();
const localEscapeSource = Symbol("local keyboard");
let localEscapeDown = false;
let sendingGameEscape = false;
let screencastKeyboardWrite = Promise.resolve();
let screencastModifierKeycodes;

let sambaIndex = process.argv.indexOf(SAMBA_FLAG);
let sambaOn = sambaIndex != -1;
let sambaUrl = "";
let sambaCatalogHash;
let sambaSystemMetadata;
if( sambaIndex != -1 ) {
    sambaUrl = process.argv[sambaIndex+1];
}

const WINE_PREFIX = path.resolve(process.env.WINEPREFIX || path.join(desktopHome, ".wine"));
const VOICE_KEYWORD_PATHS = [path.join(desktopHome, "guystation/helper/bumblebee.ppn")];

const MessageHistory = require("./lib/message-files");
const chat = new MessageHistory(path.join(desktopHome, ".local/share/guystation/messages"));

let ppssppControllersMap;

/**************** Express ****************/

const app = express();
const staticApp = express();
const youtubeDial = require("./lib/youtube-dial")({
    name: "GuyStation", port: PORT, launch: launchYoutubeCast, running: youtubeCastRunning, stop: stopYoutubeCast
});
app.use("/dial", youtubeDial.router);
const switch2Stream = createSwitch2Stream(active => io.emit("switch2-controller-active", active), undefined, goHome);
const tvRemoteRouter = createTvRemoteRouter(path.join(WORKING_DIR, "tv-remotes.json"),
    () => io.emit("tv-remotes-changed"), undefined, sendMediaCommand, io);
const androidRelease = require("./lib/android-release")(path.join(WORKING_DIR, "android", "build"));
for( const router of [app, staticApp] ) router.get("/app/android", androidRelease);
for( const router of [app, staticApp] ) router.use("/stream/switch2", switch2Stream.router);
for( const router of [app, staticApp] ) router.use("/tv-remote", tvRemoteRouter);
const messageFiles = chat.router(async (body, file, active) => {
    const view = await playerView(body.playerDevice, false);
    const player = view ? view.player : players.current;
    if( body.playerId !== player.id ) return "The active player changed. Refresh GuyStation and try again.";
    if( !active() ) return "Chat was cleared during the upload.";
    return sendMessage({user: {id: body.userId, name: body.name}, content: body.content}, player, file);
});
for( const router of [app, staticApp] ) router.use("/message-file", messageFiles);
for( const router of [app, staticApp] ) router.delete("/message", async (req, res) => {
    if( req.get("X-GuyStation-Clear") !== "history" || !req.socket ) return res.sendStatus(403);
    try {
        const through = chat.lastId;
        const removal = chat.clear();
        io.emit("message-history-cleared", through);
        await removal;
        res.json({through});
    } catch (err) {
        res.status(500).json({message: "Couldn’t clear the chat history."});
    }
});

// Middleware to allow cors from any origin
app.use(function(req, res, next) {
    res.header("Access-Control-Allow-Origin", "*");
    res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept");
    res.header('Access-Control-Allow-Methods', 'PUT, POST, GET, DELETE, OPTIONS, PATCH');
    next();
});

app.use( "/"+ASSETS_DIR+"/", express.static(ASSETS_DIR) );
app.use( "/"+SYSTEMS_DIR+"/", express.static(SYSTEMS_DIR) );
app.get( "/sw.js", (request, response) => response.sendFile(SW_FILE) );
staticApp.use( "/"+ASSETS_DIR+"/", express.static(ASSETS_DIR) );
staticApp.use( "/"+SYSTEMS_DIR+"/", express.static(SYSTEMS_DIR) );
staticApp.get( "/sw.js", (request, response) => response.sendFile(SW_FILE) );
for( const router of [app, staticApp] ) {
    router.get("/message-icon/:key", serveMessageIcon);
    router.get("/steam/art/:id", async (request, response) => {
        try {
            const cover = await steamLibrary.readCover(request.params.id);
            if( cover ) return response.type(cover.type).send(cover.data);
        } catch(err) { console.warn("Could not read Steam artwork", err.message); }
        response.sendStatus(404);
    });
}

app.use( express.json({limit: '20000mb'}) );

// A device chooses a profile on the storage station. The client-supplied
// playerId is only a stale-dialog check, never a save directory.
async function playerList(device) {
    if( !sambaOn ) return players.list(device);
    const {data} = await axios.get(HTTP + sambaUrl + ":" + PORT + "/players", {
        params: {omitSystems: true, playerDevice: device}, timeout: 4000
    });
    return data.players;
}

async function playerView(device, scan = true) {
    if( device === undefined ) return;
    if( typeof device !== "string" || !/^[a-f0-9]{32}$/.test(device) ) throw new Error("Invalid device.");
    const list = await playerList(device);
    if( !list.tv ) throw new Error("Update the storage station to use separate players.");
    if( !list.independent ) return;
    let player = list.profiles.find(profile => profile.id === list.active);
    if( !player ) throw new Error("The selected player is unavailable.");
    if( sambaOn ) {
        // Validate the shared ID before it can become part of a mounted path.
        const remote = new Players();
        remote.follow(player);
        player = remote.current;
    }
    const cached = players.catalogs.get(player.id);
    const view = {device, player};
    if( cached && (cached.player === player || JSON.stringify(cached.player) === JSON.stringify(player)) ) Object.assign(view, cached);
    else if( scan ) await getData(false, false, false, view);
    return view;
}

app.use(async (req, res, next) => {
    const device = req.query.playerDevice;
    const body = req.body || {};
    const postingMessage = req.method === "POST" && req.path === "/message";
    const scoped = postingMessage || /^\/(launch|quick-resume|save|media|recent|favorite|players|game|disc|data|data-quick|controls|controls-multiple)(\/|$)/.test(req.path);
    req.view = undefined;
    req.tvPlayback = false;
    try {
        if( body.tvPlayback === true ) {
            if( device || !players.playing || !currentEmulator || currentSystem !== MEDIA ||
                body.playerId !== players.playing.player.id || body.system !== MEDIA ||
                !["/launch", "/launch/check", "/media/track", "/media/timestamp"].includes(req.path) ) {
                return writeActionResponse(req, res, "The playback session on GuyStation changed.");
            }
            req.view = players.playing;
            req.tvPlayback = true;
        } else if( device !== undefined && (scoped || !body.omitSystems && !req.query.omitSystems) ) {
            req.view = await playerView(device, !postingMessage && req.path !== "/data" && req.path !== "/players");
        }
    } catch(err) {
        return writeActionResponse(req, res, "Could not load this device's player. Refresh GuyStation and try again.");
    }
    const player = req.view ? req.view.player : players.current;
    if( scoped && body.playerId && body.playerId !== player.id ) {
        return writeActionResponse(req, res, "The active player changed. Refresh GuyStation and try again.");
    }
    next();
});

app.get("/players", async (req, res) => {
    try {
        const list = await playerList(req.query.playerDevice);
        writeActionResponse(req, res, false, {players: list});
    } catch(err) {
        writeActionResponse(req, res, "Could not load players from the shared library.");
    }
});

app.post("/players", async (req, res) => {
    if( requestLocked ) return writeLockedResponse(req, res);
    const device = req.query.playerDevice;
    if( !device && (currentEmulator || pendingGameLaunches) && ["switch", "create"].includes(req.body.action) ) {
        return writeActionResponse(req, res, "Quit the game on GuyStation before switching players.");
    }
    requestLocked = true;
    try {
        if( sambaOn ) {
            await axios.post(HTTP + sambaUrl + ":" + PORT + "/players", {...req.body, omitSystems: true},
                {params: {playerDevice: device}, timeout: 30000});
        } else {
            await players.change(req.body, device);
        }
        req.view = await playerView(device, false);
        await getData(false, false, false, req.view);
        writeActionResponse(req, res, false);
    } catch(err) {
        const remote = err.response && err.response.data;
        writeActionResponse(req, res, remote && remote.message || (err.code ? "Could not update players." : err.message));
    } finally {
        requestLocked = false;
    }
});

app.post("/favorite", async (req, res) => {
    if( requestLocked ) return writeLockedResponse(req, res);
    const {system, game, parents, favorite} = req.body;
    const catalog = req.view ? req.view.systems : systemsDict;
    if( typeof favorite !== "boolean" || !Array.isArray(parents) ||
        ![system, game, ...parents].every(name => typeof name === "string" && name && name !== "." && name !== ".." && !/[\/\0]/.test(name)) ||
        !Object.prototype.hasOwnProperty.call(catalog, system) || isInvalidGame(system, game, parents, catalog) ||
        getGameDictEntry(system, game, parents, catalog).game !== game ) {
        return writeActionResponse(req, res, ERROR_MESSAGES.noGame);
    }
    requestLocked = true;
    try {
        await updateGameMetaData(system, game, parents, () => ({favorite: favorite || null}), req.view && req.view.player);
        await getData(false, false, false, req.view);
        writeActionResponse(req, res, false);
    } catch(err) {
        writeActionResponse(req, res, "Could not update Favorites.");
    } finally {
        requestLocked = false;
    }
});

// Endpoint to serve the basic HTML needed to run this app
app.get("/", async function(request, response) {
    console.log("app serving / (GET)");
    request.url = "/"+ASSETS_DIR+"/"+INDEX_PAGE;
    staticApp.handle(request, response);
});

// Endpoint to serve the basic HTML needed to run this app
staticApp.get("/", async function(request, response) {
    console.log("staticApp serving / (GET)");
    request.url = "/"+ASSETS_DIR+"/"+INDEX_PAGE;
    staticApp.handle(request, response);
});

// Get Data
app.get("/data", async function(request, response) {
    console.log("app serving /data (GET)");
    try {
        await getData(false, request.query.noPlaying, request.query.nonessential, request.view);
    } catch(err) {
        console.warn("Could not load the library", err.message);
        return writeActionResponse(request, response, "Could not load the player library.");
    }
    writeResponse( request, response, SUCCESS, {} );
});

// Get Data without reloading
// Helpful for samba mode
app.get("/data-quick", async function(request, response) {
    console.log("app serving /data-quick (GET)");
    writeResponse( request, response, SUCCESS, {} );
});

// Check before the client opens a screencast or applies controller profiles.
app.post("/launch/check", function(request, response) {
    const changed = request.body.tvSessionId !== undefined && changedTVSession(request);
    writeActionResponse(request, response, changed || manualQuitConflict(request.body, request.view));
});

// Launch a game
app.post("/launch", async function(request, response) {
    console.log("app serving /launch (POST) with body: " + JSON.stringify(request.body));
    if( ! requestLocked ) {
        requestLocked = true;
        try {
            // Library edits go to the Samba server. Resolve this launch from its latest catalog.
            const view = request.view;
            if( sambaOn && request.body.game && request.body.system !== "steam" ) {
                if( view ) await getData(false, false, false, view);
                else await refreshSambaLaunchData();
            }
            const player = view ? view.player : players.current;
            // Another client may have launched a game since this browser checked.
            let errorMessage = request.body.tvSessionId !== undefined && changedTVSession(request);
            if( !errorMessage && request.body.requireManualQuit === true ) errorMessage = manualQuitConflict(request.body, request.view);
            if( request.body.playerId && request.body.playerId !== player.id ) {
                errorMessage = "The active player changed. Refresh GuyStation and try again.";
            }
            if( !errorMessage ) errorMessage = await launchGame(request.body.system, request.body.game, null, request.body.parents, false, false, request.body.gameControls, request.body.resumeToken, view);
            // A native emulator can exit or fail to spawn while its window is being activated.
            const running = currentEmulator && (currentEmulator === true || (currentSystem === "steam"
                ? currentEmulator.running
                : currentEmulator.pid && currentEmulator.exitCode === null && !currentEmulator.signalCode));
            const itemLaunched = Boolean(!errorMessage && request.body.game && currentSystem === request.body.system && running);
            if( !itemLaunched && !errorMessage && request.body.resumeToken !== undefined ) {
                errorMessage = "The emulator closed before Quick Resume finished. Your state has been kept.";
            }
            if( itemLaunched ) {
                await recordItemLaunch(request.body.system, request.body.game, request.body.parents, player, view && view.systems)
                    .catch(err => console.error("Could not save recent launch", err));
            }
            await getData(false, false, false, view);
            requestLocked = false;
            writeActionResponse( request, response, errorMessage, {itemLaunched} );
        }
        catch(err) {
            console.log(err);
            requestLocked = false;
            writeActionResponse( request, response, ERROR_MESSAGES.genericError );
        }
    }
    else {
        writeLockedResponse( request, response );
    }
});

// Read the list only when Cocoa opens it. No catalog polling or ROM hashing
// is needed to maintain a second index of suspended games.
app.post("/quick-resume", async function(request, response) {
    if( requestLocked || pendingGameLaunches ) return writeLockedResponse(request, response);
    requestLocked = true;
    try {
        const {action, token} = request.body;
        // A browser following the TV has no independent catalog, but it still
        // must not suspend a game launched by a different player.
        const viewer = request.view || (request.query.playerDevice ? {player: players.current} : undefined);
        if( action === "list" ) {
            const session = currentEmulator && currentEmulator.quickResume;
            const owner = players.playing ? players.playing.player : players.current;
            const running = session && (!viewer || viewer.player.id === owner.id) ?
                {id: session.id, system: session.system, game: currentGame} : null;
            return writeActionResponse(request, response, false, {running, playing: !!currentEmulator, items: await suspendedGames(request.view)});
        }
        if( action === "suspend" ) {
            const error = await suspendCurrentGame(token, viewer);
            await getData(false, false, false, request.view);
            return writeActionResponse(request, response, error);
        }
        if( action === "discard" ) {
            const item = (await suspendedGames(request.view)).find(entry => entry.token === token);
            if( !item ) return writeActionResponse(request, response, "Quick Resume changed. Reopen Quick Resume.");
            await quickResume.discard(await activeResumeSave(item.system, item.game, item.parents, request.view), token);
            return writeActionResponse(request, response, false);
        }
        return writeActionResponse(request, response, ERROR_MESSAGES.noGame);
    } catch(err) {
        console.warn("Quick Resume:", err.message);
        writeActionResponse(request, response, err.code ? "Could not access Quick Resume. Check your save folder." : err.message);
    } finally { requestLocked = false; }
});

// Quit a game
app.post("/quit", async function(request, response) {
    console.log("app serving /quit (POST) with body: " + JSON.stringify(request.body));
    if( ! requestLocked ) {
        requestLocked = true;
        try {
            const changed = request.body.tvSessionId !== undefined && changedTVSession(request);
            let errorMessage = changed || await quitGame();
            await getData(false, false, false, request.view);
            requestLocked = false;
            writeActionResponse( request, response, errorMessage );
        }
        catch(err) {
            console.log(err);
            requestLocked = false;
            writeActionResponse( request, response, ERROR_MESSAGES.genericError );
        }
    }
    else {
        writeLockedResponse( request, response );
    }
});

// Return to home for a game
app.post("/home", async function(request, response) {
    console.log("app serving /home (POST) with body: " + JSON.stringify(request.body));
    if( ! requestLocked ) {
        requestLocked = true;
        try {
            let errorMessage = await goHome();
            await getData(false, false, false, request.view);
            requestLocked = false;

            if( errorMessage.didPause === true || errorMessage.didPause === false ) {
                writeResponse( request, response, SUCCESS, errorMessage );
            }
            else {
                writeActionResponse( request, response, errorMessage );
            }
        }
        catch(err) {
            console.log(err);
            requestLocked = false;
            writeActionResponse( request, response, ERROR_MESSAGES.genericError );
        }
    }
    else {
        writeLockedResponse( request, response );
    }
});

// A Samba menu sends the write to the storage host, but the shadow game
// using this slot belongs to the player station. Check both ends.
app.post("/game/check-edit", rejectProtectedEdit, function(request, response) {
    const {system, game, parents, restoreSave} = request.body;
    if( restoreSave && Array.isArray(parents) && isBeingPlayed(system, game, parents) ) {
        return writeActionResponse(request, response, ERROR_MESSAGES.gameBeingPlayed);
    }
    writeActionResponse(request, response, false);
});

// Listing is read-only and works while the emulator is paused. Restoring
// also goes through the same shadow and Samba guards as the other save edits.
app.post("/save/history", async function(request, response) {
    await handleSaveHistory(request, response, false, request.view);
});

app.use("/save", rejectProtectedEdit);
// A phone or Pi connected to a Samba station doesn't have the desktop's
// ?smb= URL. Have the storage station manage its own current-save link.
app.all(["/save", "/save/restore"], async (req, res, next) => {
    if( !sambaOn || !["POST", "PUT", "PATCH", "DELETE"].includes(req.method) ) return next();
    if( requestLocked || pendingGameLaunches ) return writeLockedResponse(req, res);
    const {system, game, parents} = req.body;
    if( !Array.isArray(parents) || isBeingPlayed(system, game, parents) ) {
        return writeActionResponse(req, res, ERROR_MESSAGES.gameBeingPlayed);
    }
    requestLocked = true;
    try {
        await axios({method: req.method, url: HTTP + sambaUrl + ":" + PORT + req.path,
            params: {playerDevice: req.query.playerDevice}, data: {...req.body, omitSystems: true}, timeout: 30000});
        await getData(false, false, false, req.view);
        writeActionResponse(req, res, false);
    } catch(err) {
        const remote = err.response && err.response.data;
        writeActionResponse(req, res, remote && remote.message || "Could not update the save on the storage station.");
    } finally { requestLocked = false; }
});

app.post("/save/restore", async function(request, response) {
    await handleSaveHistory(request, response, true, request.view);
});

// Add a save
app.post("/save", async function(request, response) {
    console.log("app serving /save (POST) with body: " + JSON.stringify(request.body));
    if( ! requestLocked ) {
        requestLocked = true;
        try {
            let errorMessage = await newSave( request.body.system, request.body.game, request.body.save, null, request.body.parents, request.view );
            await getData(false, false, false, request.view);
            requestLocked = false;
            writeActionResponse( request, response, errorMessage );
        }
        catch(err) {
            console.log(err);
            requestLocked = false;
            writeActionResponse( request, response, ERROR_MESSAGES.genericError );
        }
    }
    else {
        writeLockedResponse( request, response );
    }
});

// Update the current save
app.put("/save", async function(request, response) {
    console.log("app serving /save (PUT) with body: " + JSON.stringify(request.body));
    if( ! requestLocked ) {
        requestLocked = true;
        try {
            let errorMessage = await updateSave( request.body.system, request.body.game, request.body.parents, request.body.oldSave, request.body.save, request.view );
            await getData(false, false, false, request.view);
            requestLocked = false;
            writeActionResponse( request, response, errorMessage );
        }
        catch(err) {
            console.log(err);
            requestLocked = false;
            writeActionResponse( request, response, ERROR_MESSAGES.genericError );
        }
    }
    else {
        writeLockedResponse( request, response );
    }
});

// Change the current save
app.patch("/save", async function(request, response) {
    console.log("app serving /save/ (PUT) with body: " + JSON.stringify(request.body));
    if( ! requestLocked ) {
        requestLocked = true;
        try {
            let errorMessage = await changeSave( request.body.system, request.body.game, request.body.save, null, request.body.parents, request.view );
            await getData(false, false, false, request.view);
            requestLocked = false;
            writeActionResponse( request, response, errorMessage );
        }
        catch(err) {
            console.log(err);
            requestLocked = false;
            writeActionResponse( request, response, ERROR_MESSAGES.genericError );
        }
    }
    else {
        writeLockedResponse( request, response );
    }
});

// Delete a save
app.delete("/save", async function(request, response) {
    console.log("app serving /save (DELETE) with body: " + JSON.stringify(request.body));
    if( ! requestLocked ) {
        requestLocked = true;
        try {
            let errorMessage = await deleteSave( request.body.system, request.body.game, request.body.save, request.body.parents, request.view );
            await getData(false, false, false, request.view);
            requestLocked = false;
            writeActionResponse( request, response, errorMessage );
        }
        catch(err) {
            console.log(err);
            requestLocked = false;
            writeActionResponse( request, response, ERROR_MESSAGES.genericError );
        }
    }
    else {
        writeLockedResponse( request, response );
    }
});

const discImports = createDiscImporter({
    progressChanged() { catalogPreviewsChanged = true; },
    async refresh() {
        while( requestLocked && !stoppingGuystation ) await sleep(REQUEST_LOCKED_CHECK_TIME);
        if( !stoppingGuystation ) await getData();
    }
});

// Only the storage station owns the drive, the scan IDs and the running
// import. Phones and other browsers on a Samba station have no ?smb= URL.
async function storageDiscRequest(request, fields) {
    const scan = request.method === "GET";
    const params = {playerDevice: request.query.playerDevice};
    if( scan ) Object.assign(params, {system: request.query.system, omitSystems: true});
    try {
        const {data} = await axios({
            method: request.method, url: HTTP + sambaUrl + ":" + PORT + (scan ? "/disc" : "/game"),
            params, data: scan ? undefined : {...fields, omitSystems: true}, timeout: scan ? 120000 : 60000
        });
        if( data && data.status === SUCCESS && (!scan || Array.isArray(data.discs)) ) {
            return {error: false, discs: data.discs};
        }
    } catch(err) {
        const remote = err.response && err.response.data;
        if( remote && typeof remote.message === "string" && remote.message ) return {error: remote.message};
    }
    return {error: "Could not contact the storage station for the disc import."};
}

app.get("/disc", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if( (req.view ? req.view.player : players.current).blocked.length ) {
        return writeActionResponse(req, res, "Switch to an unrestricted player to edit the library.");
    }
    try {
        if( sambaOn ) {
            const {error, discs} = await storageDiscRequest(req);
            return writeActionResponse(req, res, error, {discs});
        }
        const discs = await discImports.scan(req.query.system);
        writeActionResponse(req, res, false, {discs});
    } catch(err) { writeActionResponse(req, res, discMessage(err)); }
});

async function addDiscGame(request) {
    const {system, game, parents, disc, isFolder, isPlaylist, file, romCandidate, oldSystem, oldGame, oldParents} = request.body;
    const replace = request.method === "PUT";
    const title = replace ? oldGame : game;
    const catalog = request.view ? request.view.systems : systemsDict;
    if( (!replace && request.method !== "POST") || request.file || file || romCandidate || isFolder || isPlaylist ||
        ![SYSTEM_PC, MEDIA].includes(system) || !catalog[system] ) return "Choose a disc for a Windows game or Media item.";
    let selection, folders;
    try {
        selection = JSON.parse(disc);
        folders = JSON.parse(parents);
        if( replace && (oldSystem !== system || (game && game !== oldGame) ||
            JSON.stringify(JSON.parse(oldParents)) !== JSON.stringify(folders)) ) {
            return "Rename or move the game separately from replacing its disc.";
        }
    } catch(err) { return "Choose a valid disc and folder."; }
    const validName = name => typeof name === "string" && name.trim() && !/[\\/\0]/.test(name) &&
        name !== "." && name !== ".." && !Object.prototype.hasOwnProperty.call(Object.prototype, name);
    if( !validName(title) ) return "Enter a valid game or track name.";
    if( !Array.isArray(folders) || !folders.every(validName) ) return ERROR_MESSAGES.invalidParents;
    for( let i = 0; i < folders.length; i++ ) {
        const parent = getGameDictEntry(system, folders[i], folders.slice(0, i), catalog);
        if( !parent || !parent.isFolder ) return ERROR_MESSAGES.invalidParents;
    }
    const entry = getGameDictEntry(system, title, folders, catalog);
    if( replace ) {
        if( !entry || entry.isFolder || entry.isPlaylist ) return "Select an existing game or track to update.";
        if( hasPendingDownload(entry) ) return ERROR_MESSAGES.romNotYetDownloaded;
        if( isBeingPlayed(system, title, folders) ) return ERROR_MESSAGES.gameBeingPlayed;
        if( system === MEDIA && hasSymlinksBeingPlayed(system, title, folders, catalog) ) return ERROR_MESSAGES.symlinkToItemBeingPlayed;
    } else if( entry ) return ERROR_MESSAGES.gameAlreadyExists;
    if( sambaOn ) {
        const fields = {system, game, parents, disc};
        if( replace ) Object.assign(fields, {oldSystem, oldGame, oldParents});
        return (await storageDiscRequest(request, fields)).error;
    }
    const directory = generateGameDir(system, title, folders);
    try {
        const root = await fsExtra.realpath(generateGamesDir(system));
        if( await fsExtra.realpath(path.dirname(directory)) !== path.join(root, ...folders) ) return ERROR_MESSAGES.invalidParents;
        await discImports.start(system, selection, directory, {replace});
        return false;
    } catch(err) { return err.code === "EEXIST" ? ERROR_MESSAGES.gameAlreadyExists : discMessage(err); }
}

// Add or update a game. Only Multer can supply a temporary filesystem
// path. The ordinary form field holds a URL or an existing path string.
app.post("/game", upload.single("file"), rejectProtectedEdit, editGame);
app.put("/game", upload.single("file"), rejectProtectedEdit, editGame);
async function editGame(request, response) {
    let ownsLock = false;
    try {
        if( requestLocked ) return writeLockedResponse(request, response);
        const body = request.body;
        const file = request.file || body.file;
        if( !request.file && file != null && typeof file !== "string" ) {
            return writeActionResponse(request, response, ERROR_MESSAGES.invalidFileName);
        }
        if( body.disc !== undefined ) {
            requestLocked = ownsLock = true;
            const error = await addDiscGame(request);
            if( !error ) await getData(false, false, false, request.view);
            return writeActionResponse(request, response, error);
        }
        const fields = [body.system, body.game, file, JSON.parse(body.parents),
            body.isFolder, body.isPlaylist, JSON.parse(body.playlistItems)];
        requestLocked = ownsLock = true;
        const errorMessage = request.method === "POST" ? await addGame(...fields) :
            await updateGame(body.oldSystem, body.oldGame, JSON.parse(body.oldParents), ...fields, body.romCandidate);
        await getData(false, false, false, request.view);
        writeActionResponse(request, response, errorMessage);
    } catch(err) {
        console.log(err);
        writeActionResponse(request, response, ERROR_MESSAGES.genericError);
    } finally {
        if( ownsLock ) requestLocked = false;
        // Finish processing even if the browser disconnects mid-import.
        if( request.file ) await fsExtra.unlink(request.file.path).catch(err => {
            if( err.code !== "ENOENT" ) console.warn("Could not clean up game upload", err.message);
        });
    }
}

// Delete a game
app.delete("/game", rejectProtectedEdit, async function(request, response) {
    console.log("app serving /game (DELETE) with body: " + JSON.stringify(request.body));
    if( ! requestLocked ) {
        requestLocked = true;
        try {
            let errorMessage = await deleteGame( request.body.system, request.body.game, request.body.parents, false, false, request );
            await getData(false, false, false, request.view);
            requestLocked = false;
            writeActionResponse( request, response, errorMessage );
        }
        catch(err) {
            console.log(err);
            requestLocked = false;
            writeActionResponse( request, response, ERROR_MESSAGES.genericError );
        }
    }
    else {
        writeLockedResponse( request, response );
    }
});

// Send a message
app.post("/message", function(request, response) {
    console.log("app serving /message (POST)");
    const errorMessage = sendMessage(request.body.message, request.view ? request.view.player : players.current);
    writeActionResponse( request, response, errorMessage );
});

// Poll only for changes and page back through older messages on demand.
app.get("/message", function(request, response) {
    response.set("Cache-Control", "private, no-store");
    try {
        writeResponse(request, response, SUCCESS, chat.page(request.query));
    } catch (err) {
        writeResponse(request, response, FAILURE, {message: "Couldn’t load chat history."}, 500);
    }
});

// Get input for the a browser
app.get("/browser/url", async function(request, response) {
    console.log("app serving /browser/url");
    // Don't worry about locking for these
    let url = await getUrl();
    if( !Object.values(ERROR_MESSAGES).includes(url) ) {
        writeResponse( request, response, SUCCESS, {url: url} );
    }
    else {
        writeResponse( request, response, FAILURE, {message: url});
    }
});

// Navigate the browser to a page
app.post("/browser/navigate", async function(request, response) {
    console.log("app serving /browser/navigate");
    let errorMessage = await navigate( request.body.url );
    writeActionResponse( request, response, errorMessage );
});

// Refresh the browser page
app.get("/browser/refresh", async function(request, response) {
    console.log("app serving /browser/refresh");
    let errorMessage = await refresh();
    writeActionResponse( request, response, errorMessage );
});

// Scroll
app.post("/browser/scroll", async function(request, response) {
    console.log("app serving /browser/scroll");
    let errorMessage = await scroll( request.body.direction );
    writeActionResponse( request, response, errorMessage );
});

// Forward
app.get("/browser/forward", async function(request, response) {
    console.log("app serving /browser/forward");
    let errorMessage = await goForward();
    writeActionResponse( request, response, errorMessage );
});

// Back
app.get("/browser/back", async function(request, response) {
    console.log("app serving /browser/back");
    let errorMessage = await goBack();
    writeActionResponse( request, response, errorMessage );
});

// Get browse tabs
app.get("/browser/tabs", async function(request, response) {
    console.log("app serving /browser/tabs");
    let tabs = await getBrowseTabs();
    if( !Object.values(ERROR_MESSAGES).includes(tabs) ) {
        writeResponse( request, response, SUCCESS, {tabs: tabs} );
    }
    else {
        writeResponse( request, response, FAILURE, {message: tabs});
    }
});

// Change browse tabs
app.put("/browser/tab", async function(request, response) {
    console.log("app serving /browser/tab");
    let errorMessage = await switchBrowseTab(request.body.id);
    writeActionResponse( request, response, errorMessage );
});

// Close a browse tab
app.delete("/browser/tab", async function(request, response) {
    console.log("app serving /browser/tab");
    let errorMessage = await closeBrowseTab(request.body.id);
    writeActionResponse( request, response, errorMessage );
});

// Add a browse tab
app.post("/browser/tab", async function(request, response) {
    console.log("app serving /browser/tab");
    let errorMessage = await launchBrowseTab();
    writeActionResponse( request, response, errorMessage );
});

// Connect the menu page to the signal server
app.get("/screencast/connect", async function(request, response) {
    console.log("app serving /screencast/connect");
    // don't allow screencast to start while we're trying to do something else
    if( ! requestLocked ) {
        requestLocked = true;
        try {
            let errorMessage = await connectScreencast( request.query.id, parseInt(request.query.numControllers) );
            requestLocked = false;
            if( errorMessage ) writeActionResponse( request, response, errorMessage );
            else writeResponse( request, response, SUCCESS, { numControllers: Object.keys(gamepadFileDescriptors[request.query.id] || {}).length } );
        }
        catch(err) {
            console.log(err);
            requestLocked = false;
            writeActionResponse( request, response, ERROR_MESSAGES.genericError );
        }
    }
    else {
        writeLockedResponse( request, response );
    }
});

// Stop screencast
app.get("/screencast/stop", async function(request, response) {
    console.log("app serving /screencast/stop");
    let errorMessage = await stopScreencast( request.query.id );
    writeActionResponse( request, response, errorMessage );
});

// Reset screencast cancel timeout
app.get("/screencast/reset-cancel", async function(request, response) {
    console.log("app serving /screencast/reset-cancel");
    let errorMessage = resetScreencastTimeout( request.query.id );
    writeActionResponse( request, response, errorMessage );
});

// Send a click event in a screencast
app.post("/screencast/mouse", async function(request, response) {
    console.log("app serving /screencast/mouse with body: " + JSON.stringify(request.body));
    let errorMessage = await performScreencastMouse( request.body.xPercent, request.body.yPercent, request.body.button, request.body.down, parseInt(request.body.counter), parseInt(request.body.timestamp), request.body.id );
    writeActionResponse( request, response, errorMessage );
});

// Press some buttons on a screencast
app.post("/screencast/buttons", async function(request, response) {
    console.log("app serving /screencast/buttons with body: " + JSON.stringify(request.body));
    let errorMessage = await performScreencastButtons( request.body.buttons, request.body.down, parseInt(request.body.counter), parseInt(request.body.timestamp), request.body.id );
    writeActionResponse( request, response, errorMessage );
});

// Press some gamepad input on a screencast
app.post("/screencast/gamepad", async function(request, response) {
    console.log("app serving /screencast/gamepad with body: " + JSON.stringify(request.body));
    let errorMessage = await performScreencastGamepad( request.body.event, request.body.id, parseInt(request.body.controllerNum), parseInt(request.body.counter), parseInt(request.body.timestamp) );
    writeActionResponse( request, response, errorMessage );
});

// Set the scale down by of the screencast
app.post("/screencast/scale", async function(request, response) {
    console.log("app serving /screencast/scale with body: " + JSON.stringify(request.body));
    let errorMessage = await setScreencastScale( request.body.id, request.body.factor );
    writeActionResponse( request, response, errorMessage );
});

// Set the mute of the screencast
app.post("/screencast/mute", async function(request, response) {
    console.log("app serving /screencast/mute with body: " + JSON.stringify(request.body));
    let errorMessage = await setScreencastMute( request.body.id, request.body.mute );
    writeActionResponse( request, response, errorMessage );
});

// Local media playback and opening a saved Browser URL do not go through /launch.
app.post("/recent", async function(request, response) {
    const {system, game, parents} = request.body;
    const catalog = request.view && request.view.systems;
    if( ![MEDIA, BROWSER].includes(system) || typeof game !== "string" || !Array.isArray(parents) ||
        !parents.every(parent => typeof parent === "string") || isInvalidGame(system, game, parents, catalog) ) {
        return writeActionResponse(request, response, ERROR_MESSAGES.noGame);
    }
    const entry = getGameDictEntry(system, game, parents, catalog);
    if( entry.status === STATUS_DOWNLOADING || entry.status === STATUS_ROM_FAILED ||
        (system === BROWSER ? !entry.siteUrl : !(entry.rom || entry.isPlaylist)) ) {
        return writeActionResponse(request, response, ERROR_MESSAGES.noGame);
    }
    try {
        await recordItemLaunch(system, game, parents, request.view && request.view.player, catalog);
        await getData(false, false, false, request.view);
        writeActionResponse(request, response, false);
    } catch(err) {
        console.error("Could not save recent launch", err);
        writeActionResponse(request, response, ERROR_MESSAGES.genericError);
    }
});

// Set the seconds played
app.post("/media/timestamp", async function(request, response) {
    console.log("app serving /media/timestamp with body: " + JSON.stringify(request.body));
    let errorMessage = await updateWatchPosition( request.body.system, request.body.game, JSON.parse(request.body.parents), request.body.seconds, request.view );
    writeActionResponse( request, response, errorMessage );
});

// Set the track position for a playlist
app.post("/media/track", async function(request, response) {
    console.log("app serving /media/track with body: " + JSON.stringify(request.body));
    let errorMessage = await updateTrackPosition( request.body.system, request.body.game, JSON.parse(request.body.parents), request.body.track, request.view );
    writeActionResponse( request, response, errorMessage );
});

// Update the system
app.get("/system/update", async function(request, response) {
    console.log("app serving /system/update");
    if( ! requestLocked ) {
        requestLocked = true;
        try {
            let errorMessage = await updateGuystation();
            requestLocked = false;
            writeActionResponse( request, response, errorMessage );
        }
        catch(err) {
            console.log(err);
            requestLocked = false;
            writeActionResponse( request, response, ERROR_MESSAGES.genericError );
        }
    }
    else {
        writeLockedResponse( request, response );
    }
});

// Check if the system has updates available
app.get("/system/has-updates", async function(request, response) {
    console.log("app serving /system/update");
    let hasUpdates = await guystationHasUpdates();
    writeResponse( request, response, SUCCESS, {hasUpdates: hasUpdates} );
});

// Restart the system
app.get("/system/restart", async function(request, response) {
    console.log("app serving /system/update");
    if( ! requestLocked ) {
        requestLocked = true;
        try {
            let errorMessage = restartGuystation();
            requestLocked = false;
            writeActionResponse( request, response, errorMessage );
        }
        catch(err) {
            console.log(err);
            requestLocked = false;
            writeActionResponse( request, response, ERROR_MESSAGES.genericError );
        }
    }
    else {
        writeLockedResponse( request, response );
    }
});

// Reboot the system
app.get("/system/reboot", async function(request, response) {
    console.log("app serving /system/reboot");
    if( ! requestLocked ) {
        requestLocked = true;
        try {
            let errorMessage = rebootGuystation();
            requestLocked = false;
            writeActionResponse( request, response, errorMessage );
        }
        catch(err) {
            console.log(err);
            requestLocked = false;
            writeActionResponse( request, response, ERROR_MESSAGES.genericError );
        }
    }
    else {
        writeLockedResponse( request, response );
    }
});

// Change the controls for a system
app.post("/controls", async function(request, response) {
    console.log("app serving /controls with body: " + JSON.stringify(request.body));
    if( ! requestLocked ) {
        requestLocked = true;
        try {
            let errorMessage = await gameEz.defaults(io => setControls(request.body.systems, request.body.values,
                request.body.controller, request.body.nunchuk, request.body.noExtension, io, request.view && request.view.systems));
            requestLocked = false;
            writeActionResponse( request, response, errorMessage );
        }
        catch(err) {
            console.log(err);
            requestLocked = false;
            writeActionResponse( request, response, ERROR_MESSAGES.genericError );
        }
    }
    else {
        writeLockedResponse( request, response );
    }
});

// Change the controls for multiple controllers
app.post("/controls-multiple", async function(request, response) {
    console.log("app serving /controls-multiple with body: " + JSON.stringify(request.body));
    if( ! requestLocked ) {
        requestLocked = true;
        try {
            let errorMessage = await gameEz.defaults(io => setMultipleControls(request.body.controllers, io, request.view && request.view.systems));
            requestLocked = false;
            writeActionResponse( request, response, errorMessage );
        }
        catch(err) {
            console.log(err);
            requestLocked = false;
            writeActionResponse( request, response, ERROR_MESSAGES.genericError );
        }
    }
    else {
        writeLockedResponse( request, response );
    }
});

// add an ez control profile
app.post("/profile", async function(request, response) {
    console.log("app serving /profile with body: " + JSON.stringify(request.body));
    if( ! requestLocked ) {
        requestLocked = true;
        try {
            let errorMessage = await addEzControlProfile( request.body.name, request.body.profile );
            requestLocked = false;
            writeActionResponse( request, response, errorMessage );
        }
        catch(err) {
            console.log(err);
            requestLocked = false;
            writeActionResponse( request, response, ERROR_MESSAGES.genericError );
        }
    }
    else {
        writeLockedResponse( request, response );
    }
});

// delete an ez control profile
app.delete("/profile", async function(request, response) {
    console.log("app serving /profile with body: " + JSON.stringify(request.body));
    if( ! requestLocked ) {
        requestLocked = true;
        try {
            let errorMessage = await deleteEzControlProfile( request.body.name );
            requestLocked = false;
            writeActionResponse( request, response, errorMessage );
        }
        catch(err) {
            console.log(err);
            requestLocked = false;
            writeActionResponse( request, response, ERROR_MESSAGES.genericError );
        }
    }
    else {
        writeLockedResponse( request, response );
    }
});

// get all ez control profiles
app.get("/profiles", async function(request, response) {
    console.log("app serving /profiles");
    try {
        await loadEzControlsProfiles();
        writeResponse( request, response, SUCCESS, { "profiles": profilesDict } );
    }
    catch(err) {
        console.log(err);
        writeActionResponse( request, response, ERROR_MESSAGES.genericError );
    }
});

// get the samba flag
app.get("/samba", async function(request, response) {
    console.log("app serving /samba");
    writeResponse( request, response, SUCCESS, {"samba": sambaOn} );
} );

// Start PIP
app.post("/pip/start", async function(request, response) {
    console.log("app serving /pip/start");
    if( ! requestLocked ) {
        requestLocked = true;
        try {
            let errorMessage = await startPip( request.body.url, request.body.muteMode, request.body.script );
            requestLocked = false;
            writeActionResponse( request, response, errorMessage );
        }
        catch(err) {
            console.log(err);
            requestLocked = false;
            writeActionResponse( request, response, ERROR_MESSAGES.genericError );
        }
    }
    else {
        writeLockedResponse( request, response );
    }
});

// Stop PIP
app.post("/pip/stop", async function(request, response) {
    console.log("app serving /pip/stop");
    if( ! requestLocked ) {
        requestLocked = true;
        try {
            let errorMessage = await stopPip();
            requestLocked = false;
            writeActionResponse( request, response, errorMessage );
        }
        catch(err) {
            console.log(err);
            requestLocked = false;
            writeActionResponse( request, response, ERROR_MESSAGES.genericError );
        }
    }
    else {
        writeLockedResponse( request, response );
    }
});

// Toggle Fullscreen PIP
app.post("/pip/fullscreen", async function(request, response) {
    console.log("app serving /pip/fullscreen");
    if( ! requestLocked ) {
        requestLocked = true;
        try {
            let errorMessage = await toggleFullscreenPip();
            requestLocked = false;
            writeActionResponse( request, response, errorMessage );
        }
        catch(err) {
            console.log(err);
            requestLocked = false;
            writeActionResponse( request, response, ERROR_MESSAGES.genericError );
        }
    }
    else {
        writeLockedResponse( request, response );
    }
});

// Play pip
app.post("/pip/play", async function(request, response) {
    console.log("app serving /pip/play");
    try {
        let errorMessage = await controlPipVideo("play");
        writeActionResponse( request, response, errorMessage );
    }
    catch(err) {
        console.log(err);
        writeActionResponse( request, response, ERROR_MESSAGES.genericError );
    }
});

// Pause pip
app.post("/pip/pause", async function(request, response) {
    console.log("app serving /pip/pause");
    try {
        let errorMessage = await controlPipVideo("pause");
        writeActionResponse( request, response, errorMessage );
    }
    catch(err) {
        console.log(err);
        writeActionResponse( request, response, ERROR_MESSAGES.genericError );
    }
});

// Change the mute mode
app.post("/mute-mode", async function(request, response) {
    console.log("app serving /mute-mode");
    try {
        let errorMessage = await setMuteMode( request.body.muteMode );
        writeActionResponse( request, response, errorMessage );
    }
    catch(err) {
        console.log(err);
        writeActionResponse( request, response, ERROR_MESSAGES.genericError );
    }
});

// Pause pip
app.post("/listen", async function(request, response) {
    console.log("app serving /listen");
    try {
        let errorMessage = await listenMic();
        writeActionResponse( request, response, errorMessage );
    }
    catch(err) {
        console.log(err);
        writeActionResponse( request, response, ERROR_MESSAGES.genericError );
    }
});

// Start RTMP
app.post("/rtmp/start", async function(request, response) {
    console.log("app serving /rtmp/start with body: " + JSON.stringify(request.body));
    try {
        let errorMessage = await startRtmp( request.body.url );
        writeActionResponse( request, response, errorMessage );
    }
    catch(err) {
        console.log(err);
        writeActionResponse( request, response, ERROR_MESSAGES.genericError );
    }
});

// Stop RTMP
app.post("/rtmp/stop", async function(request, response) {
    console.log("app serving /rtmp/stop");
    try {
        let errorMessage = await stopRtmp();
        writeActionResponse( request, response, errorMessage );
    }
    catch(err) {
        console.log(err);
        writeActionResponse( request, response, ERROR_MESSAGES.genericError );
    }
});

// RTMP status
app.get("/rtmp/status", function(request, response) {
    console.log("app serving /rtmp/status");
    writeResponse( request, response, SUCCESS, {"rtmp": rtmpOn()} );
});

// stream
app.post("/twitch/info", async function(request, response) {
    console.log("app serving /twitch/info with body: " + JSON.stringify(request.body));
    try {
        let errorMessage = await updateTwitchStreamInfo( request.body.name, request.body.game );
        writeActionResponse( request, response, errorMessage );
    }
    catch(err) {
        console.log(err);
        writeActionResponse( request, response, ERROR_MESSAGES.genericError );
    }
});

// get twitch info
app.get("/twitch/info", async function(request, response) {
    console.log("app serving /twitch/info");
    try {
        let streamInfo = await getTwitchStreamInfo() || {};
        writeResponse( request, response, SUCCESS, { 
            "name": streamInfo.name, 
            "game": streamInfo.game, 
            "twitch": (TWITCH_CODE || (await fsExtra.exists(TWITCH_STREAM_PATH))) ? true : false } 
        );
    }
    catch(err) {
        console.log(err);
        writeActionResponse( request, response, ERROR_MESSAGES.genericError );
    }
});

// endpoints for settings

// get settings
app.get("/settings", async function(request, response) {
    console.log("app serving /settings");
    try {
        let settings = await readSettings();
        writeResponse( request, response, SUCCESS, settings );
    }
    catch(err) {
        console.log(err);
        writeActionResponse( request, response, ERROR_MESSAGES.genericError );
    }
});

// update settings
app.put("/settings", async function(request, response) {
    console.log("app serving /settings with body: " + JSON.stringify(request.body));
    try {
        await updateSettings( request.body.settings );
        writeActionResponse( request, response );
    }
    catch(err) {
        console.log(err);
        writeActionResponse( request, response, ERROR_MESSAGES.genericError );
    }
});

// endpoints to set up to stream what is coming through the microphone and webcam

// set up the proper microphone input to the stream
app.get("/stream/microphone", async function(request, response) {
    await bindMicrophoneToChromeInput();
    writeResponse( request, response, SUCCESS );
} );

// Create the fake microphone
if(!headlessSession && process.argv.indexOf(CHROMIUM_ARG) == -1) {
    createFakeMicrophone();
}

// START PROGRAM (Launch Browser and Listen)
expressStatic = staticApp.listen(STATIC_PORT); // Launch the static assets first, so the browser can access them
process.on(SIGTERM, stopGuystation);
startGuystation().catch(err => {
    console.error("GuyStation startup failed", err);
    return stopGuystation();
});

async function startGuystation() {
    IP = await getIp();
    if( !sambaOn ) await players.load();
    await getData(true);
    await gameEz.recover().catch(err => console.warn("Could not restore game controls:", err.message));
    await launchBrowser();
    // Only this machine's menu owns its physical controllers and TV choices.
    // A Bluetooth pad can use its first press to connect before Chrome sees it.
    let localPads;
    function reportPads(state) {
        if( stoppingGuystation || !menuPage || menuPage.isClosed() ) return;
        menuPage.evaluate(snapshot => {
            if( typeof localTvGamepadsChanged === "function" ) localTvGamepadsChanged(snapshot);
        }, state).catch(() => {}); // A reload gets a fresh baseline on load.
    }
    localTvGamepads = watchLocalTvGamepads(state => {
        localPads = state;
        reportPads(state);
    });
    menuPage.on("load", () => {
        syncMenuInput();
        if( localPads ) reportPads({count: localPads.count, initial: true, bluetoothConnected: false});
    });
    socketsServer = server.listen(SOCKETS_PORT);
    expressDynamic = app.listen(PORT);
    if( process.argv.indexOf(CHROMIUM_ARG) === -1 ) setMuteMode(MUTE_MODES.none).catch(console.error);
    // The headless microphone carries game sound.
    if( !headlessSession ) {
        try { detectHotword(); }
        catch(err) { console.error("Voice input unavailable", err); }
    }
}

async function stopGuystation() {
    if( stoppingGuystation ) return;
    stoppingGuystation = true;
    await discImports.shutdown();
    youtubeDial.close();
    stopLaunchCover();
    if( currentEmulator && currentEmulator.speed ) await currentEmulator.speed.stop();
    await shadowLaunch.shutdown();
    if( currentSystem === "steam" && currentEmulator ) await currentEmulator.resume().catch(console.error);
    if( localTvGamepads ) localTvGamepads.close();
    if( expressStatic ) expressStatic.close();
    if( expressDynamic ) expressDynamic.close();
    await switch2Stream.stop();
    if( muteSubscription ) muteSubscription.kill();
    clearTimeout(ensureMuteTimeout);
    if( hotwordRecording ) hotwordRecording.stop();
    if( socketsServer ) socketsServer.close();
    try {
        if( browser && browser.isConnected() ) await browser.close();
    }
    finally {
        // Restore the default signal handler before terminating the server.
        process.removeListener(SIGTERM, stopGuystation);
        process.kill(process.pid, SIGTERM);
    }
}

/**************** Express & Puppeteer Functions ****************/

/**
 * Determine if a game is not available.
 * Note: In this case, a folder is NOT a game but a playlist is a game.
 * @param {string} system - The system the game is on.
 * @param {string} game - The game to play.
 * @param {Array<string>} parents - An array of parent directories for the game.
 * @returns {(boolean|string)} False if the game is available, or an error message if it is not.
 */
function isInvalidGame( system, game, parents, catalog = systemsDict ) {
    if( !system || !catalog[system] ) {
        return ERROR_MESSAGES.noSystem;
    }
    // Check to make sure there is a game, it exists, and it is not a folder
    else if( !game || !getGameDictEntry(system, game, parents, catalog) || getGameDictEntry(system, game, parents, catalog).isFolder ) {
        return ERROR_MESSAGES.noGame;
    }
    return false;
}

function rejectProtectedEdit(request, response, next) {
    const {system, game, oldSystem, oldGame} = request.body;
    let {parents, oldParents} = request.body;
    let error;
    if( (request.view ? request.view.player : players.current).blocked.length && request.path === "/game" ) error = "Switch to an unrestricted player to edit the library.";
    else if( system === "steam" || oldSystem === "steam" ) error = "Manage Steam games and saves in Steam";
    else {
        try {
            if( typeof parents === "string" ) parents = JSON.parse(parents);
            if( typeof oldParents === "string" ) oldParents = JSON.parse(oldParents);
            if( shadowLaunch.protects(system, game, parents) || shadowLaunch.protects(oldSystem, oldGame, oldParents) ) {
                error = "Quit the shadow game before editing it or changing its save.";
            }
        } catch(err) { error = ERROR_MESSAGES.invalidParents; }
    }
    if( !error ) return next();
    if( request.file ) fs.unlink(request.file.path, err => {
        if( err ) console.warn("Could not clean up rejected upload", err.message);
    });
    writeActionResponse(request, response, error);
}

/**
 * Determine if a name is invalid.
 * @param {string} name - The name to check for validity.
 * @returns {(boolean|string)} False if the name is ok, or an error message if it is not.
 */
function isInvalidName( name ) {
    for( let invalidCharacter of INVALID_CHARACTERS ) {
        if( name.includes(invalidCharacter) ) {
            return ERROR_MESSAGES.invalidCharacterInName;
        }
    }
    return false;
}

/**
 * Determine is a file name is valid for a ROM.
 * @param {string} file - The name of the file.
 * @returns {(boolean|string)} False if the name is ok, or an error message if it is not.
 */
function isInvalidFileName( file ) {
    if( file == METADATA_FILENAME || file == COVER_FILENAME || file === "guystation-players" || file === ".save-history" ) {
        return ERROR_MESSAGES.invalidFileName;
    }
    return false;
}

/**
 * Write a standard response for when an action is taken.
 * @param {Response} response - The response object.
 * @param {string} errorMessage - The error message from running the code.
 * @param {Object} [result] - Additional fields for a successful action.
 */
function writeActionResponse( request, response, errorMessage, result ) {
    if( errorMessage ) {
        writeResponse( request, response, FAILURE, { "message": errorMessage }, HTTP_SEMANTIC_ERROR );
    }
    else {
        writeResponse( request, response, SUCCESS, result );
    }
}

/**
 * Write a response indicating that the request is locked.
 * @param {Response} response - The response object.
 */
function writeLockedResponse( request, response ) {
    writeResponse( request, response, FAILURE, { "message": ERROR_MESSAGES.anotherRequestIsBeingProcessed}, HTTP_TEMPORARILY_UNAVAILABLE );
}

/**
 * Send a response to the user.
 * @param {Request} request - The request object.
 * @param {Response} response - The response object.
 * @param {string} status - The status of the request.
 * @param {Object} object - An object containing values to include in the response.
 * @param {number} code - The HTTP response code (defaults to 200).
 * @param {string} contentType - The content type of the response (defaults to application/json).
 */
function writeResponse( request, response, status, object, code, contentType ) {
    if( !code ) { code = HTTP_OK; }
    if( !contentType ) { contentType = "application/json"; }
    if( !object ) { object = {}; }
    response.writeHead(code, {'Content-Type': 'application/json'});
    
    let structure = request.body && Object.keys(request.body).length ? request.body : request.query;
    // Status polls never consume the library, even if its hash changed during play.
    let omitSystems = structure.omitSystems === true || structure.omitSystems === "true";
    const view = request.tvPlayback ? null : request.view;
    const revision = view ? view.hash : systemsDictHash;
    const libraryUnchanged = structure.nonessential && structure.systemsDictHash && structure.systemsDictHash === revision;
    const responseSystemsDict = omitSystems || libraryUnchanged ? null : (view ? view.systems : systemsDict);
    const responseObject = Object.assign({status, systems: responseSystemsDict, systemsDictHash: revision,
        systemsDictHashNoPlaytimeInfo: view ? view.menuHash : systemsDictHashNoPlaytimeInfo, fullscreenPip, ip: IP}, object);
    if( responseSystemsDict ) responseObject.player = view ? view.player : players.published || players.current;
    // Home and Resume can change the TV's state without changing any covers.
    if( !omitSystems && !structure.noPlaying && ["/data", "/data-quick", "/launch", "/home", "/quit", "/quick-resume", "/players"].includes(request.path) ) {
        responseObject.tvGame = runningTVGame(view);
    }
    response.end(JSON.stringify(responseObject));
}

/**
 * Remove Chrome's knowledge that it crashed.
 */
function removeChromeCrashed() {
    try {
        let chromeStatus = JSON.parse(fs.readFileSync(STATUS_FILE));
        chromeStatus.profile.exit_type = "none";
        chromeStatus.profile.exited_cleanly = true;
        fs.writeFileSync(STATUS_FILE, JSON.stringify(chromeStatus));
    }
    catch(err) { console.log(err.message); }
}

// Chrome's 1.5-second Escape shortcut fires before the menu's hold-to-quit
// action. Keep Puppeteer's existing feature list in the same Chrome switch.
function reserveMenuEscape(options) {
    const prefix = "--disable-features=";
    const disabled = puppeteer.defaultArgs({headless: false}).find(arg => arg.startsWith(prefix));
    if( disabled ) options.ignoreDefaultArgs.push(disabled);
    options.args.push((disabled ? disabled + "," : prefix) + "PressAndHoldEscToExitBrowserFullscreen");
}

/**
 * Launch a puppeteer browser.
 */
async function launchBrowser() {
    removeChromeCrashed();
    // the autoselect chrome code just uses a c++ string find to find the matching share (when you call getDisplayMedia, look at the label under the option)
    // when there is only one monitor, there is no label for the screen, so it is called Entire screen
    // when there are multiple, the label is "Screen 1" for the primary monitor
    let numMonitors = parseInt(await execPromise(GET_NUM_MONITORS_COMMAND));
    let settings = await readSettings();
    dedicatedMenuWindow = settings.dedicatedMenuWindow === true;
    const menuUrl = new URL("http://" + LOCALHOST + ":" + STATIC_PORT + "/?" + IS_SERVER_PARAM);
    if( sambaOn ) menuUrl.searchParams.set("smb", sambaUrl);
    if( dedicatedMenuWindow ) menuUrl.searchParams.set("app_window", "1");
    let options = {
        headless: false,
        handleSIGTERM: false,
        pipe: true,
        defaultViewport: null,
        args: [
            '--enable-remote-extensions',
            '--no-sandbox',
            '--disable-infobars',
            '--start-maximized',
            // A TV controlled by a gamepad may never get a browser click
            // before receiving its first Walkie Talkie transmission.
            '--autoplay-policy=no-user-gesture-required',
            '--disable-blink-features=AutomationControlled',
            ...tabCaptureArgs,
            // Request immediate playout for screencast viewers that support it.
            '--force-fieldtrials=WebRTC-ForceSendPlayoutDelay/min_ms:0,max_ms:0/',
            `--auto-select-desktop-capture-source=${numMonitors > 1 ? SCREEN_ONE : ENTIRE_SCREEN}` // this has to be like this otherwise the launcher will not read the argument. It has to do with node.js processes and how they handle quotes with shell=true. 
        ],
        ignoreDefaultArgs: ["--disable-extensions"],
        userDataDir: USER_DATA_DIR
    };
    reserveMenuEscape(options);
    if( dedicatedMenuWindow ) {
        options.args.push("--app=" + menuUrl.href);
        // Restore Puppeteer's controller bindings on history navigation in the app's browser.
        options.args.push("--disable-back-forward-cache");
        options.ignoreDefaultArgs.push("about:blank");
    }
    if( headlessSession ) options.args.push("--disable-gpu");
    if( !settings.windowed ) options.args.push("--start-fullscreen");
    options.executablePath = LINUX_CHROME_PATH;
    if( process.argv.includes(CHROMIUM_ARG) ) {
        // puppeteer-core uses the installed browser. Keep earlier local Chromium installs usable.
        const cache = path.join(__dirname, "../node_modules/puppeteer/.local-chromium");
        const bundled = fs.existsSync(cache) ? fs.readdirSync(cache).sort().reverse()
            .map(dir => path.join(cache, dir, "chrome-linux/chrome")) : [];
        options.executablePath = [process.env.CHROMIUM_BIN, "/usr/bin/chromium", "/usr/bin/chromium-browser",
            "/snap/bin/chromium", ...bundled].find(file => file && fs.existsSync(file));
        if( !options.executablePath ) throw new Error("Install Chromium or set CHROMIUM_BIN to use --chromium.");
    }
    browser = await puppeteer.launch(options);
    let context = await browser.defaultBrowserContext();
    await context.overridePermissions(menuUrl.origin, ['microphone','camera']);
    if( dedicatedMenuWindow ) {
        const target = await browser.waitForTarget(t => t.type() === "page" && t.url() === menuUrl.href);
        menuPage = await target.page();
        await menuPage.waitForFunction(url => location.href === url && document.readyState === "complete", {}, menuUrl.href);
    }
    else {
        [menuPage] = await browser.pages();
        await createPipPage();
    }
    await exposeFunctions();
    menuPage.once("close", stopGuystation);
    browser.once("disconnected", stopGuystation);
    await menuPage.bringToFront();

    browser.on("targetcreated", async target => {
        if( isShadowTarget(target) ) return;
        const page = await target.page();
        if( !page ) return;
        if( pipPage && target.opener() === pipPage.target() ) {
            await closePage(page);
            return;
        }
        if( dedicatedMenuWindow && target.opener() === menuPage.target() ) await applyBrowserWindowMode(page).catch(console.error);
        async function onBrowseLoad() {
            if( page === pipPage || page === menuPage || page.isClosed() || isShadowTarget(target) || page.url() === BLANK_PAGE ) return;
            if( dedicatedMenuWindow && await isActivePage(page) ) browsePage = page;
            await addGamepadControls(page);
        }
        page.on("domcontentloaded", () => onBrowseLoad().catch(console.error));
        // A link can finish loading before Puppeteer attaches to its new tab.
        await onBrowseLoad().catch(console.error);
    });

    if( !dedicatedMenuWindow ) await menuPage.goto(menuUrl.href);
    // Chrome needs an initial user gesture. F13 has no menu action and,
    // unlike Tab, leaves Enter free to launch the highlighted game.
    await menuPage.keyboard.press("F13");

    browser.on("targetdestroyed", async target => {
        if( stoppingGuystation || isShadowTarget(target) || (target.type() !== "page" && target.type() !== "other") ) return;
        if( dedicatedMenuWindow && (!browsePage || target !== browsePage.target()) ) return;
        const closedTab = browsePage;
        const tabs = await browseTabs();
        let next = tabs[0];
        for( const tab of tabs ) {
            if( await isActivePage(tab) ) {
                next = tab;
                break;
            }
        }
        if( browsePage !== closedTab || stoppingGuystation ) return;
        browsePage = next && !next.isClosed() ? next : tabs.find(tab => !tab.isClosed()) || null;
        if( !browsePage && isBrowserOrClone(currentSystem) ) {
            await blankCurrentGame();
            await menuPage.bringToFront();
        }
        else if( browsePage && !dedicatedMenuWindow ) {
            await browsePage.bringToFront();
        }
    });

    //setTimeout( reloadMenuPage, RELOAD_MENU_PAGE_INTERVAL );
}

/**
 * Expose functions to the menu page.
 */
async function exposeFunctions() {
    if( !menuPage || menuPage.isClosed() ) return ERROR_MESSAGES.menuPageClosed;
    // Only the station's own menu can allow LAN discovery and playback.
    await menuPage.exposeFunction("guystationYoutubeCast", async action => {
        if( action === "enable" && !stoppingGuystation ) await youtubeDial.start();
        if( action === "disable" ) youtubeDial.close();
        if( action === "open" ) return launchYoutubeCast("");
        return youtubeDial.enabled();
    });
    await menuPage.exposeFunction("guystationSetMenuFullscreen", fullscreen => applyBrowserWindowMode(menuPage, fullscreen === true));
    await menuPage.exposeFunction("guystationGetMotionDetectGame", async () =>
        getMotionDetectGame((await readSettings()).motionDetectGame));
    await menuPage.exposeFunction("guystationSpeakTranscript", async transcript => {
        await execFile("spd-say", ["--wait", "--", transcript]);
    });
    await menuPage.exposeFunction( "guystationPerform", (path, body, peerId) => {
        switch(path) {
            case "/screencast/mouse":
                performScreencastMouse( body.xPercent, body.yPercent, body.button, body.down, parseInt(body.counter), parseInt(body.timestamp), peerId || body.id );
                break;
            case "/screencast/buttons":
                performScreencastButtons( body.buttons, body.down, parseInt(body.counter), parseInt(body.timestamp), peerId || body.id );
                break;
            case "/screencast/gamepad":
                performScreencastGamepad( body.event, peerId || body.id, parseInt(body.controllerNum), parseInt(body.counter), parseInt(body.timestamp), peerId );
                break;
            break;
        }
    } );
}

function getMotionDetectGame(selection) {
    if( !selection ) return null;
    const { system, game, parents = [] } = selection;
    if( !Array.isArray(parents) || isInvalidGame(system, game, parents) ) return null;
    return { system, game, parents };
}

/**
 * Disable auto quitting the motion detect game on motion detect idle.
 * @returns {Promise<boolean|string>} A promise containing error message if there is one or false.
 */
async function disableQuitMotionDetectGameOnIdle() {
    if( !menuPage || menuPage.isClosed() ) return Promise.resolve(ERROR_MESSAGES.menuPageClosed);
    await menuPage.evaluate( () => {
        motionDetectGameLaunched = false;
    } );
    return Promise.resolve(false);
}

/**
 * Write settings.
 * @param {Object} settings - The settings object to write.
 * @returns {Promise} A promise containing false.
 */
async function writeSettings( settings ) {
    await fsExtra.writeFile( SETTINGS_PATH, JSON.stringify(settings) );
    if( menuPage && !menuPage.isClosed() ) {
        // A navigating menu reads the saved selection when its new document loads.
        await menuPage.evaluate(selection => {
            if( typeof setMenuMotionDetectGame === "function" ) setMenuMotionDetectGame(selection);
        }, getMotionDetectGame(settings.motionDetectGame)).catch(console.error);
    }
    return Promise.resolve(false);
}

/**
 * Update settings.
 * @param {Object} settings - The settings object to update.
 * @returns {Promise} A promise containing false.
 */
async function updateSettings( settings ) {
    let currentSettings = await readSettings();
    currentSettings = Object.assign( currentSettings, settings );
    await writeSettings( currentSettings );
    return Promise.resolve(false);
}

/**
 * Read settings.
 * @returns {Promise<Object>} A promise containing the settings object.
 */
async function readSettings() {
    if( !(await fsExtra.exists( SETTINGS_PATH )) ) await writeSettings({});
    return Promise.resolve(JSON.parse( await fsExtra.readFile( SETTINGS_PATH ) ) );
}

/**
 * Reload the menu page.
 * This is to try to prevent memory leaks.
 * We will add a little more time if we think they are interacting with the server menu page.
 */
async function reloadMenuPage() {
    let interactingWithMenuPage = await menuPage.evaluate( () => isInteractionHappening() );
    if( interactingWithMenuPage || !( await menuPageIsActive() ) ) {
        setTimeout( reloadMenuPage, RELOAD_MENU_PAGE_MORE_TIME_NEEDED );
    }
    else {
        await menuPage.reload();
        setTimeout( reloadMenuPage, RELOAD_MENU_PAGE_INTERVAL );
    }
}

/**
 * Get the current address of the browse page.
 * @returns {Promise<string>} A promise containing the current page or an error message.
 */
async function getUrl() {
    if( !browsePage || browsePage.isClosed() ) {
        return Promise.resolve( ERROR_MESSAGES.browsePageClosed );
    }

    return Promise.resolve(browsePage.url());
}

// Runs in Chrome. Follow focus through web components and same-origin frames.
function browserTextTarget(checkOnly = false) {
    // The keyboard deliberately keeps its draft inside a closed shadow root.
    // Check focus without exposing the draft or its contents to the page.
    if( checkOnly && typeof document.guystationDraftFocused === "function" && document.guystationDraftFocused() ) {
        return document.hasFocus();
    }
    let target = document.activeElement;
    while( target ) {
        const child = target.shadowRoot || (target.tagName === "IFRAME" && target.contentDocument);
        if( !child || !child.activeElement ) break;
        target = child.activeElement;
    }
    if( !target || target.disabled || target.readOnly || !(target.isContentEditable ||
        target.tagName === "TEXTAREA" || (target.tagName === "INPUT" &&
        /^(text|search|email|url|tel|password|number)$/.test(target.type))) ) target = null;
    return checkOnly ? !!target && document.hasFocus() : target;
}

// Send one Unicode edit to the focused page. Never type into an OS window,
// another game, a paused Browser session or a Shadow Launch tab.
async function sendBrowserText(text, stillViewing = () => true) {
    if( typeof text !== "string" || !text.length || text.length > 16384 ) return "Enter between 1 and 16,384 characters.";
    const started = currentGameStart;
    const active = () => stillViewing() && !pendingGameLaunches && currentGameStart === started && isBrowserOrClone(currentSystem) && gameHasInput();
    if( !active() ) return "Open a Browser game first.";
    try {
        for( const page of await browseTabs() ) {
            if( !await isActivePage(page) ) continue;
            for( const frame of page.frames() ) {
                if( !await frame.evaluate(browserTextTarget, true).catch(() => false) ) continue;
                if( !await isActivePage(page) || !active() ) break;
                await page.keyboard.sendCharacter(text);
                return false;
            }
        }
    } catch(err) {
        return "Could not send text. Select the field again.";
    }
    return "Select a text field on the web page first.";
}

/**
 * Add gamepad controls to a page.
 * @param {Page} page - The page to add controls to.
 * @returns {Promise<(boolean|string)>} A promise that is false if the action was successful or contains an error message if not.
 */
async function addGamepadControls( page ) {
    if( !page || page.isClosed() ) {
        return Promise.resolve( ERROR_MESSAGES.browsePageClosed );
    }

    // Puppeteer keeps exposed functions across navigations. A redirect can start a new
    // document while the bindings for the previous document are still being installed.
    let bindings = browserGamepadBindings.get(page);
    if( !bindings ) {
        bindings = bindActions();
        browserGamepadBindings.set(page, bindings);
    }
    await bindings;
    await page.evaluate(browserGamepadScript);

    async function bindActions() {
        let mouseGeneration = 0;
        function releaseMouse() {
            mouseGeneration++;
            for( const [button, owner] of browserMouseButtonOwners ) {
                if( owner === page ) {
                    robot.mouseToggle(UP, button);
                    browserMouseButtonOwners.delete(button);
                }
            }
        }
        page.once("close", releaseMouse);
        page.on("framenavigated", frame => {
            if( frame === page.mainFrame() ) releaseMouse();
        });
        await page.exposeFunction("guystationReleaseMouse", releaseMouse);
        await page.exposeFunction( "guystationMouse", async (dx, dy, button, down) => {
            if( !page || page.isClosed() ) {
                return Promise.resolve( ERROR_MESSAGES.browsePageClosed );
            }
            if( !Number.isInteger(dx) || !Number.isInteger(dy) || Math.abs(dx) > 80 || Math.abs(dy) > 80 ) return false;
            if( button && button !== LEFT && button !== RIGHT ) return false;
            const position = robot.getMousePos();
            const { width, height } = robot.getScreenSize();
            const x = Math.max(0, Math.min(position.x + dx, width - 1));
            const y = Math.max(0, Math.min(position.y + dy, height - 1));
            if( button && down ) {
                const generation = mouseGeneration;
                await moveSharingPromptFrom(x, y);
                if( generation !== mouseGeneration || page.isClosed() ) return false;
            }
            robot.moveMouse(x, y);
            if( button && down && browserMouseButtonOwners.get(button) !== page ) {
                if( browserMouseButtonOwners.has(button) ) robot.mouseToggle(UP, button);
                robot.mouseToggle(DOWN, button);
                browserMouseButtonOwners.set(button, page);
            } else if( button && !down && browserMouseButtonOwners.get(button) === page ) {
                robot.mouseToggle(UP, button);
                browserMouseButtonOwners.delete(button);
            }

            return Promise.resolve(false);
        } );

        // navigate the page
        await page.exposeFunction( "guystationNavigate", async forward => {
            if( !page || page.isClosed() ) {
                return Promise.resolve( ERROR_MESSAGES.browsePageClosed );
            }

            if( forward ) await page.goForward();
            else await page.goBack();

            return Promise.resolve(false);
        });

        // Some searches listen for a real Enter key instead of a form submission.
        await page.exposeFunction("guystationBrowserEnter", async () => {
            if( !page.isClosed() && await page.evaluate(browserTextTarget, true) ) await page.keyboard.press("Enter");
        });

        // switch tabs
        await page.exposeFunction( "guystationSwitchTab", async (forward) => {
            const tabs = await browseTabs();
            const index = tabs.indexOf(page);
            if( index < 0 ) return;
            const next = tabs[(index + (forward ? 1 : -1) + tabs.length) % tabs.length];
            await switchBrowseTab(next.mainFrame()._id);
        } );

        // get joy mapping
        if( !browserControlsCache ) {
            try {
                browserControlsCache = JSON.parse(await fsExtra.readFile(BROWSER_GAMEPAD_PATH));
            }
            catch(err) {}
        }
        await page.exposeFunction( "guystationGetJoyMapping", () => {
            return browserControlsCache;
        } );
        await page.evaluateOnNewDocument(browserGamepadScript);
    }

}

// Runs in each Browser game's main document.
async function startBrowserGamepadCursor(createKeyboard, styles, textTarget, searchUrl) {
    if( window !== window.top || document.guystationSetBrowserMapping ) return;
    const previousButtons = new Map();
    const streamShoulders = new Map();
    const cursorMotion = new Map();
    const scrollMotion = new Map();
    let forwardingToSwitch = false;
    let joyMapping, keyboard, typing;
    function resetInput() {
        if( keyboard ) keyboard.cancel();
        previousButtons.clear();
        streamShoulders.clear();
        cursorMotion.clear();
        scrollMotion.clear();
        return guystationReleaseMouse().catch(() => {});
    }
    document.guystationSetBrowserMapping = function(mapping) {
        joyMapping = mapping;
        return resetInput();
    };
    try {
        const initialMapping = await guystationGetJoyMapping();
        if( !joyMapping ) joyMapping = initialMapping || {};
    } catch(err) {
        delete document.guystationSetBrowserMapping;
        throw err;
    }
    keyboard = createKeyboard(styles);
    document.guystationDraftFocused = keyboard.draftFocused;
    window.addEventListener("blur", resetInput);
    window.addEventListener("gamepaddisconnected", event => {
        if( typing && event && event.gamepad && event.gamepad.index !== typing.index ) return;
        return resetInput();
    });

    function openKeyboard(pad, index) {
        const target = textTarget();
        const rich = target && target.isContentEditable;
        const selection = rich && target.ownerDocument.getSelection();
        const range = selection && selection.rangeCount && target.contains(selection.anchorNode) &&
            target.contains(selection.focusNode) && selection.getRangeAt(0).cloneRange();
        const field = rich ? document.createElement("textarea") : target || document.createElement("input");
        const options = {target};
        if( !target ) {
            options.title = "Search or enter a web address";
            options.done = "Go";
        } else if( rich ) {
            // Insert at the original caret. Replacing the editor's entire
            // textContent would discard its formatting, links and mentions.
            field.value = range ? range.toString() : "";
            options.title = "Insert text";
        } else {
            options.enter = true;
        }
        options.apply = (value, enter, start, end) => {
            if( !target ) {
                const query = value.trim();
                if( !query ) return;
                let url;
                try {
                    if( /^https?:\/\//i.test(query) ) url = new URL(query);
                    else if( /^(?:localhost|[\w-]+(?:\.[\w-]+)+)(?::\d+)?(?:[/?#]|$)/i.test(query) ) {
                        url = new URL("https://" + query);
                    }
                } catch(err) { /* Treat an incomplete address as a search. */ }
                location.assign(url ? url.href : searchUrl + encodeURIComponent(query));
                return;
            }
            if( !target.isConnected || target.disabled || target.readOnly ) return;
            target.focus({preventScroll: true});
            if( textTarget() !== target ) return;
            if( rich ) {
                if( range ) {
                    if( range.toString() === value ) return;
                    selection.removeAllRanges();
                    selection.addRange(range);
                }
                target.ownerDocument.execCommand("insertText", false, value);
                return;
            }
            if( target.value !== value ) {
                // Web frameworks can install a value setter on the instance.
                // Use Chrome's own setter so the following edit is observed.
                const view = target.ownerDocument.defaultView;
                const type = target.tagName === "TEXTAREA" ? view.HTMLTextAreaElement : view.HTMLInputElement;
                Object.getOwnPropertyDescriptor(type.prototype, "value").set.call(target, value);
                target.dispatchEvent(new view.InputEvent("input", {bubbles: true, composed: true, inputType: "insertReplacementText"}));
                target.dispatchEvent(new view.Event("change", {bubbles: true}));
            }
            if( target.selectionStart != null ) target.setSelectionRange(start, end);
            if( enter && textTarget() === target ) guystationBrowserEnter().catch(() => {});
        };
        if( keyboard.open(field, () => {
            typing = null;
            previousButtons.clear();
        }, options) ) {
            typing = {index, map: keyboard.bindings(pad, joyMapping)};
            cursorMotion.clear();
            scrollMotion.clear();
            streamShoulders.clear();
            return guystationReleaseMouse();
        }
    }

    function typeWithPad(current, previous) {
        const held = (key, state) => (typing.map[key] || []).some(button => state.has(String(button)));
        const action = ["A", "B", "X", "Y", "Start", "L", "R"].find(key => held(key, current) && !held(key, previous));
        if( action ) return keyboard.press(action);
        const axes = {Left: "Axis X-", Right: "Axis X+", Up: "Axis Y-", Down: "Axis Y+"};
        const direction = Object.keys(axes).find(key => held(key, current) || held(axes[key], current));
        const now = performance.now();
        if( direction && (direction !== typing.direction || now >= typing.repeat) ) {
            keyboard.press(direction);
            typing.repeat = now + (direction === typing.direction ? 95 : 300);
        }
        typing.direction = direction;
    }

    function heldButtons(pad) {
        const held = new Set();
        for( let i = 0; i < pad.buttons.length; i++ ) {
            const button = pad.buttons[i];
            if( typeof button === "number" ? button === 1 : button.pressed ) held.add(String(i));
        }
        for( let i = 0; i < pad.axes.length; i++ ) {
            if( Math.abs(pad.axes[i]) > 0.5 ) held.add(i + (pad.axes[i] > 0 ? "+" : "-"));
        }
        return held;
    }

    function motionDelta(states, index, x, y, maxSpeed) {
        const length = Math.hypot(x, y);
        const deadzone = 0.16;
        if( length <= deadzone ) {
            states.delete(index);
            return [0, 0];
        }

        const now = performance.now();
        let motion = states.get(index);
        if( !motion || now - motion.time > 100 || x * motion.x + y * motion.y <= 0 ) {
            motion = {start: now, time: now - 10, remainderX: 0, remainderY: 0};
            states.set(index, motion);
        }
        // A light tilt stays precise. Limit initial speed so a D-pad tap or a
        // quick full-stick push can nudge the cursor before it accelerates.
        const tilt = (Math.min(1, length) - deadzone) / (1 - deadzone);
        const ramp = Math.min(1, (now - motion.start) / 400);
        const speed = Math.min(80 * tilt + (maxSpeed - 80) * tilt * tilt, 60 + (maxSpeed - 60) * ramp * ramp);
        // Keep even delayed polls within the mouse binding's 80-pixel limit.
        const distance = speed * Math.min(36, now - motion.time) / 1000;
        motion.time = now;
        motion.x = x;
        motion.y = y;
        // Preserve subpixel movement between polls and normalize diagonals.
        motion.remainderX += distance * x / length;
        motion.remainderY += distance * y / length;
        const dx = Math.round(motion.remainderX) || 0;
        const dy = Math.round(motion.remainderY) || 0;
        motion.remainderX -= dx;
        motion.remainderY -= dy;
        return [dx, dy];
    }

    async function handlePad(pad, index) {
        const current = heldButtons(pad);
        if( typing ) {
            if( typing.index !== index ) return;
            const previous = previousButtons.get(index) || current;
            previousButtons.set(index, current);
            return typeWithPad(current, previous);
        }
        // EZ Config can bind either buttons or signed axes to any direction.
        function strength(...keys) {
            let value = 0;
            for( const key of keys ) {
                for( const binding of joyMapping[key] || [] ) {
                    const match = /^(\d+)([+-])$/.exec(binding);
                    if( match ) value = Math.max(value, (pad.axes[match[1]] || 0) * (match[2] === "+" ? 1 : -1));
                    else if( current.has(String(binding)) ) return 1;
                }
            }
            return value;
        }
        // On local Stream, wait for release before treating a lone shoulder as a
        // browser shortcut. L + R belongs to the console even if pressed in sequence.
        const shoulders = document.guystationSwitch2Shoulders && document.guystationSwitch2Shoulders(pad);
        if( shoulders != null ) {
            const last = streamShoulders.get(index);
            current.delete("4");
            current.delete("5");
            if( last === 1 && !(shoulders & 1) ) current.add("4");
            if( last === 2 && !(shoulders & 2) ) current.add("5");
            if( shoulders ) streamShoulders.set(index, last === 3 ? 3 : shoulders);
            else streamShoulders.delete(index);
        }
        // A button held while bringing a Browser window forward is not a new click.
        const previous = previousButtons.get(index) || current;
        previousButtons.set(index, current);
        const held = (key, state = current) => (joyMapping[key] || []).some(button => state.has(String(button)));
        const pressed = key => held(key) && !held(key, previous);
        const changed = key => held(key) !== held(key, previous);

        if( pressed("R") || pressed("L") ) return guystationSwitchTab(pressed("R"));
        if( pressed("R2") || pressed("L2") ) return guystationNavigate(pressed("R2"));
        if( pressed("X") ) return openKeyboard(pad, index);

        const [scrollX, scrollY] = motionDelta(scrollMotion, index,
            strength("Axis X2+") - strength("Axis X2-"), strength("Axis Y2+") - strength("Axis Y2-"), 1600);
        // Each frame supplies its own small step. Avoid queuing page animations
        // that would keep scrolling after the stick returns to center.
        if( scrollX || scrollY ) window.scrollBy({left: scrollX, top: scrollY, behavior: "instant"});

        const [dx, dy] = motionDelta(cursorMotion, index,
            strength("Right", "Axis X+") - strength("Left", "Axis X-"),
            strength("Down", "Axis Y+") - strength("Up", "Axis Y-"), 2160);
        const left = changed("A"), right = changed("B");
        if( left ) await guystationMouse(dx, dy, "left", held("A"));
        if( right ) await guystationMouse(left ? 0 : dx, left ? 0 : dy, "right", held("B"));
        if( (dx || dy) && !left && !right ) await guystationMouse(dx, dy);
    }

    async function poll() {
        let interval = 50;
        try {
            if( !!document.guystationSwitch2Active !== forwardingToSwitch ) {
                forwardingToSwitch = !!document.guystationSwitch2Active;
                await resetInput();
            }
            const getPads = navigator.getGamepads || navigator.webkitGetGamepads;
            const pads = !forwardingToSwitch && getPads && document.hasFocus() ? getPads.call(navigator) : [];
            if( typing && !pads[typing.index] ) await resetInput();
            for( let i = 0; i < pads.length; i++ ) {
                if( !pads[i] || !pads[i].buttons ) {
                    previousButtons.delete(i);
                    streamShoulders.delete(i);
                    cursorMotion.delete(i);
                    scrollMotion.delete(i);
                    continue;
                }
                interval = 10;
                await handlePad(pads[i], i);
            }
        } catch(err) {
            if( err.name === "SecurityError" ) return;
            console.error(err);
        }
        if( scrollMotion.size && interval === 10 ) window.requestAnimationFrame(poll);
        else setTimeout(poll, interval);
    }
    poll();
}

/**
 * Navigate to a url.
 * @param {string} url - The url to navigate to.
 * @returns {Promise<(boolean|string)>} A promise that is false if the action was successful or contains an error message if not.
 */
async function navigate( url ) {
    if( !browsePage || browsePage.isClosed() ) {
        return Promise.resolve( ERROR_MESSAGES.browsePageClosed );
    }

    try {
        await browsePage.goto( url ) ;
    }
    catch(err) {
        try {
            await browsePage.goto( HTTP + url );
        }
        catch(err) {
            await browsePage.goto(GOOGLE_SEARCH_URL + url);
        }
    }
    return Promise.resolve(false);
}

/**
 * Refresh a url.
 * @returns {Promise<(boolean|string)>} A promise that is false if the action was successful or contains an error message if not.
 */
async function refresh() {
    if( !browsePage || browsePage.isClosed() ) {
        return Promise.resolve( ERROR_MESSAGES.browsePageClosed );
    }

    try {
        await browsePage.goto( browsePage.url() ) ;
    }
    catch(err) {}
    return Promise.resolve(false);
}

/**
 * Scroll the browser page up or down.
 * @param {string} direction - The direction to scroll.
 * @returns {Promise<(boolean|string)>} A promise that is false if the action was successful or contains an error message if not.
 */
async function scroll(direction) {
    if( !browsePage || browsePage.isClosed() ) {
        return Promise.resolve( ERROR_MESSAGES.browsePageClosed );
    }
    if( !direction || (direction != UP && direction != DOWN) ) {
        return Promise.resolve( ERROR_MESSAGES.browseInvalidDirection ) ;
    }

    let scrollAmount = SCROLL_AMOUNT_MULTIPLIER;
    if( direction == UP ) {
        scrollAmount =  -SCROLL_AMOUNT_MULTIPLIER;
    }

    try {
        await browsePage.evaluate( (scrollAmount) => { window.scrollBy(0, scrollAmount * window.innerHeight) }, scrollAmount );
    }
    catch(err) {}
    return Promise.resolve(false);
}

/**
 * Go forward in the browser.
 * This function will be a no-op if the browser cannot go forward.
 * @returns {Promise<(boolean|string)>} A promise that is false if the action was successful or contains an error message if not.
 */
async function goForward() {
    if( !browsePage || browsePage.isClosed() ) {
        return Promise.resolve( ERROR_MESSAGES.browsePageClosed );
    }

    try {
        await browsePage.goForward();
    }
    catch(err) {}
    return Promise.resolve(false);
}

/**
 * Go back in the browser.
 * This function will be a no-op if the browser cannot go back.
 * @returns {Promise<(boolean|string)>} A promise that is false if the action was successful or contains an error message if not.
 */
async function goBack() {
    if( !browsePage || browsePage.isClosed() ) {
        return Promise.resolve( ERROR_MESSAGES.browsePageClosed );
    }

    try {
        await browsePage.goBack();
    }
    catch(err) {}
    return Promise.resolve(false);
}

async function applyBrowserWindowMode(page, fullscreen) {
    // No argument follows the saved launch preference. A null request only
    // reads the live window state for another device's Power menu.
    if( fullscreen === undefined ) fullscreen = !(await readSettings()).windowed;
    const session = await page.target().createCDPSession();
    try {
        const {windowId, bounds} = await session.send("Browser.getWindowForTarget");
        const isFullscreen = bounds.windowState === "fullscreen";
        if( fullscreen === null ) return isFullscreen;
        if( isFullscreen !== fullscreen ) {
            await session.send("Browser.setWindowBounds", {windowId, bounds: {windowState: fullscreen ? "fullscreen" : "normal"}});
        }
        return fullscreen;
    }
    finally {
        await session.detach();
    }
}

/**
 * Launch a browse tab.
 * @param {string} url - The url to launch the browse tab to.
 * @param {Array<string>} script - An array of strings to be evaluated on the browse page.
 * @param {ChildProcess} [cover] - The menu snapshot for an initial Browser launch.
 * @param {boolean} [television] - Open YouTube's TV player in this page only.
 * @returns {Promise<boolean>} A promise containing false when completed.
 */
async function launchBrowseTab( url, script, cover, television = false ) {
    const page = dedicatedMenuWindow ? await createStationPage(browser) : await browser.newPage();
    browsePage = page;
    await addGamepadControls(page).catch(console.error);
    if( dedicatedMenuWindow ) {
        await applyBrowserWindowMode(page).catch(console.error);
        await page.bringToFront();
    }
    try {
        if( cover ) {
            // The load event and custom scripts can take much longer than the
            // first visible frame. Never hold the menu for either of them.
            page.once("domcontentloaded", async () => {
                if( cover !== launchCover ) return;
                try {
                    const paint = await page.waitForFunction(
                        () => performance.getEntriesByName("first-contentful-paint").length > 0,
                        {timeout: 2200, polling: 50});
                    await paint.dispose();
                } catch(err) { /* Navigation changed or the page closed. */ }
                stopLaunchCover(cover);
            });
        }
        if( television ) {
            // Desktop YouTube does not register DIAL pairing codes.
            await page.setUserAgent("Mozilla/5.0 (SMART-TV; Linux; Tizen 6.5) AppleWebKit/537.36 (KHTML, like Gecko) 85.0.4183.93/6.5 TV Safari/537.36");
            await navigateYoutubeCast(page, url);
            youtubeCastPage = page;
            page.once("close", () => { if( youtubeCastPage === page ) youtubeCastPage = null; });
        }
        else await page.goto(url ? url : HOMEPAGE);
        if( script ) {
            await runScript( page, script );
        }
    }
    catch(err) {
        if( cover ) stopLaunchCover(cover);
        if( television ) {
            if( !page.isClosed() ) await closePage(page).catch(() => {});
            throw err;
        }
    }
    return Promise.resolve(false);
}

async function startBrowserSession(system, game, parents, view, url, script, television = false) {
    await toggleSoundCardProfile();
    const cover = game || television ? await startLaunchCover("browser") : null;
    await launchBrowseTab(url, script, cover, television);
    currentSystem = system;
    currentGame = game;
    currentParentsString = parents.join(SEPARATOR);
    players.playing = view;
    currentEmulator = true;
    currentGameStart = Date.now();
    await startUpdatePlaytime();
    await updateMute();
    return false;
}

function youtubeCastRunning() {
    return !!(youtubeCastPage && !youtubeCastPage.isClosed() && currentSystem === BROWSER &&
        currentEmulator && !currentGame && /^https:\/\/www\.youtube\.com\/tv(?:[/?#]|$)/.test(youtubeCastPage.url()));
}

async function navigateYoutubeCast(page, url) {
    const response = await page.goto(url, {waitUntil: "domcontentloaded", timeout: 15000});
    if( !response || !response.ok() || page.isClosed() || !youtubeDial.enabled() ||
        !/^https:\/\/www\.youtube\.com\/tv(?:[/?#]|$)/.test(page.url()) ) throw new Error("YouTube TV unavailable.");
}

// DIAL requests may only open the TV app on an idle station, or pair with
// that same player. They must never take over a game or a regular browser tab.
async function launchYoutubeCast(pairingCode) {
    if( stoppingGuystation || requestLocked || pendingGameLaunches || !youtubeDial.enabled() ||
        !menuPage || menuPage.isClosed() || fullscreenPip || pipVideo || players.current.blocked.includes(BROWSER) ||
        !systemsDict[BROWSER] || shadowLaunch.conflict(BROWSER) ) return false;
    const existing = youtubeCastRunning() && youtubeCastPage === browsePage ? youtubeCastPage : null;
    if( !existing && (currentEmulator || browsePage) ) return false;
    requestLocked = true;
    try {
        if( !existing && !await menuPageIsActive() ) return false;
        const ready = await menuPage.evaluate(() => !window.screenMirror.active() &&
            !document.querySelector(".black-background, .modal > :not(#mirror-picker):not(#messaging-form)"));
        if( !ready || stoppingGuystation || !youtubeDial.enabled() || pendingGameLaunches ||
            (existing ? !youtubeCastRunning() || existing !== browsePage : currentEmulator || browsePage) ) return false;
        const url = new URL("https://www.youtube.com/tv?theme=cl");
        if( pairingCode ) url.searchParams.set("pairingCode", pairingCode);
        pendingGameLaunches++;
        try {
            await syncMenuInput();
            if( existing ) {
                if( pairingCode ) await navigateYoutubeCast(existing, url.href);
                await existing.bringToFront();
                currentGameStart = Date.now();
            } else await startBrowserSession(BROWSER, null, [], undefined, url.href, null, true);
            return true;
        } finally {
            pendingGameLaunches--;
            await syncMenuInput();
        }
    } catch(err) {
        // Navigation errors may include a private pairing code.
        stopLaunchCover();
        console.warn("Could not open the YouTube TV player.");
        return false;
    } finally { requestLocked = false; }
}

async function stopYoutubeCast() {
    if( requestLocked || pendingGameLaunches || !youtubeCastRunning() ) return false;
    const page = youtubeCastPage;
    // targetdestroyed restores the menu only if this was the last tab.
    await closePage(page);
    return page.isClosed();
}

/**
 * Run a script on a page. 
 * @param {Page} page - The puppeteer page. 
 * @param {Array<string>} script - An array of strings to be evaluated on the page.
 * @returns {Promise<boolean>} A promise containing false when completed.
 */
async function runScript( page, script ) {
    for( let scriptLine of script ) {
        for( let i=0; i<BROWSE_LINE_TRIES; i++ ) {
            await page.waitForTimeout(BROWSE_SCRIPT_INTERVAL);
            try {
                await page.evaluate(scriptLine);
                break;
            }
            catch(err) {/*ok*/}
        }
    }
    return Promise.resolve(false);
}

async function browseTabs() {
    return (await browser.pages()).filter(page => page !== menuPage && page !== pipPage &&
        !page.isClosed() && !isShadowTarget(page.target()));
}

function isActivePage(page) {
    return page.evaluate(appWindow => appWindow ? document.hasFocus() : document.visibilityState === "visible", dedicatedMenuWindow).catch(() => false);
}

/**
 * Get the currently open browse tabs.
 * @returns {Promise<(Array<Object>|string)>} A promise that contains an array of object with titles and ids or an error message if there is an error.
 */
async function getBrowseTabs() {
    if( !browsePage || browsePage.isClosed() ) {
        return Promise.resolve( ERROR_MESSAGES.browsePageClosed );
    }

    let response = [];
    for( const page of await browseTabs() ) {
        try {
            let data = { title: await page.title(), id: page.mainFrame()._id };
            if( await isActivePage(page) ) data.active = true;
            response.push(data);
        }
        catch(err) {}
    }

    return Promise.resolve(response);
}

/**
 * Close a page.
 * Newer versions of puppeteer seem to hang on trying to close
 * pages in older versions of Chrome. They close the page, but they
 * just never complete the function. So we use a promise race to create
 * a timeout.
 * @param {Page} page - The page to close.
 * @returns {Promise} The promise that resolves once the page is closed or there is a timeout.
 */
function closePage( page ) {
    return Promise.race([
        page.close(),
        new Promise( (resolve, reject) => setTimeout(() => resolve(), CLOSE_PAGE_TIMEOUT) )
    ]);
}

/**
 * Close a browse tab.
 * @param {string} id - The id of the tab to close.
 * @returns {Promise<(boolean|string)>} A promise that is false if the action was successful or contains an error message if not.
 */
async function closeBrowseTab(id) {
    if( !browsePage || browsePage.isClosed() ) {
        return Promise.resolve( ERROR_MESSAGES.browsePageClosed );
    }

    for( const page of await browseTabs() ) {
        if( page.mainFrame()._id === id ) {
            try {
                await closePage( page );
            }
            catch(err) {}
            return Promise.resolve(false);
        }
    }

    return Promise.resolve( ERROR_MESSAGES.browsePageNotFound );
}

/**
 * Close all tabs for browsing.
 * @returns {Promise<(boolean|string)>} A promise that is false if the action was successful or contains an error message if not.
 */
async function closeBrowseTabs() {
    if( !browsePage || browsePage.isClosed() ) {
        return Promise.resolve( ERROR_MESSAGES.browsePageClosed );
    }

    for( const page of await browseTabs() ) {
        try {
            await closePage(page);
        }
        catch(err) {/*ok*/}
    }
    await menuPage.bringToFront();

    return Promise.resolve(false);
}

/**
 * Switch the current browse tab.
 * @param {string} id - The id of the tab to switch to.
 * @returns {Promise<(boolean|string)>} A promise that is false if the action was successful or contains an error message if not.
 */
async function switchBrowseTab(id) {
    if( menuPage.isClosed() ) {
        return Promise.resolve( ERROR_MESSAGES.browsePageClosed );
    }

    for( const page of await browseTabs() ) {
        if( page.mainFrame()._id === id ) {
            await page.bringToFront();
            browsePage = page;
            return Promise.resolve(false);
        }
    }

    return Promise.resolve( ERROR_MESSAGES.browsePageNotFound );
}


/**************** Data Functions ****************/

async function readSystemMetadata(system) {
    const metadata = await fsExtra.readFile(generateMetaDataLocation(system), "utf8");
    return JSON.parse(metadata.replace(/\/home\/james\b|james/g, placeholder =>
        JSON.stringify(placeholder === "james" ? desktopAccount.username : desktopHome).slice(1, -1)));
}

async function refreshSambaLaunchData() {
    // Checking the cached revision avoids a second full scan on ordinary launches.
    try {
        const {data} = await axios.get(HTTP + sambaUrl + ":" + PORT + "/data-quick?omitSystems=true", { timeout: 2000 });
        if( sambaCatalogHash && data.systemsDictHash === sambaCatalogHash ) return;
    } catch(err) {
        // getData can also read the mounted library when the server API is unavailable.
    }
    await getData();
}

/**
 * Generate data about available options to the user.
 * The result is cached.
 * This should be called again if the file structure is edited.
 * @param {boolean} [startup] - True if called on startup.
 * @param {boolean} [noPlaying] - True if no playing indiciation should be made.
 * @param {boolean} [nonessential] - True if it is not essential that we update (saves processing).
 */
async function getData( startup, noPlaying, nonessential, view ) {
    let newSystemsDict = {};
    const scanningFor = view ? view.player : players.current;
    async function scanSteam() {
        return steamLibrary.scan().catch(err => {
            console.warn("Could not scan the local Steam library", err.message);
            return null;
        });
    }
    // Only the storage station receives progress callbacks. Keep polling
    // a shared transfer through completion, even during a screencast.
    function pendingTransfer(folder) {
        for( const name in folder.games ) {
            const item = folder.games[name];
            if( item.status === "downloading" || (item.games && pendingTransfer(item)) ) return true;
        }
        return false;
    }
    if( nonessential && clientSocketIds.length && !catalogPreviewsChanged && !(view && view.stale) &&
        (view ? view.steamRevision : steamCatalogRevision) !== undefined &&
        !(sambaOn && Object.values(view ? view.systems : systemsDict).some(pendingTransfer)) ) {
        const installedSteam = await scanSteam();
        const previous = view ? view.systems : systemsDict;
        if( JSON.stringify(installedSteam) === (view ? view.steamRevision : steamCatalogRevision) ) return previous;
        // Avoid rescanning a mounted library during screencast just to update a local Steam installation.
        newSystemsDict = {...previous};
        await publishCatalog(installedSteam);
        return;
    }
    // During a cast, each independent player reuses their own catalog. A
    // launch, exit or library edit must invalidate the other players' copies
    // even after the TV has refreshed its own playing badges and artwork.
    if( !nonessential || catalogPreviewsChanged ) {
        for( const cached of players.catalogs.values() ) cached.stale = true;
    }
    if( !view ) catalogPreviewsChanged = false;

    async function publishCatalog(installedSteam) {
        if( installedSteam === undefined ) installedSteam = await scanSteam();
        // A previous catalog can contain a shelf for a Steam installation that was removed.
        delete newSystemsDict.steam;
        if( installedSteam ) {
            let history = {};
            try { history = await readMetadataFile(steamHistoryPath); }
            catch(err) { if( err.code !== "ENOENT" ) console.warn("Could not read Steam playtime", err.message); }
            const games = {};
            for( const {appId, name, coverPath} of installedSteam ) {
                const metadata = players.progress(history[appId] || {}, view ? view.player : players.current);
                const item = {game: appId, title: name, playtimeInfo: getTotalPlaytime(metadata)};
                if( metadata.favorite ) item.favorite = true;
                if( Number.isFinite(metadata.lastLaunched) ) item.lastLaunched = metadata.lastLaunched;
                if( coverPath ) item.cover = {url: "/steam/art/" + appId, width: 600, height: 900};
                if( !noPlaying && isBeingPlayed("steam", appId, []) ) item.playing = true;
                games[appId] = item;
            }
            const shelf = {system: "steam", readOnly: true, games};
            if( !noPlaying && isBeingPlayed("steam", null, []) ) shelf.playing = true;
            newSystemsDict.steam = shelf;
        }
        // A slow scan from before a profile switch must never replace the new catalog.
        if( !view && !sambaOn && scanningFor !== players.current ) return;
        const profile = view ? view.player : players.current;
        if( view ) {
            for( const system of profile.blocked ) delete newSystemsDict[system];
        } else players.catalog(newSystemsDict);
        const revision = hash([profile, newSystemsDict]);
        const systemsDictNoPlaytimeInfo = JSON.parse(JSON.stringify(newSystemsDict));
        for( let system in systemsDictNoPlaytimeInfo ) {
            deleteKeyRecursive(systemsDictNoPlaytimeInfo[system].games, "playtimeInfo");
            deleteKeyRecursive(systemsDictNoPlaytimeInfo[system].games, "lastLaunched");
            deleteKeyRecursive(systemsDictNoPlaytimeInfo[system].games, "seconds");
            deleteKeyRecursive(systemsDictNoPlaytimeInfo[system].games, "track");
            // Redraw the wheel without a “Changes detected” toast at each step.
            deleteKeyRecursive(systemsDictNoPlaytimeInfo[system].games, "percent");
        }
        const menuHash = hash([profile, systemsDictNoPlaytimeInfo]);
        const snapshot = {player: profile, systems: newSystemsDict, hash: revision, menuHash, stale: false,
            steamRevision: JSON.stringify(installedSteam)};
        players.catalogs.set(profile.id, snapshot);
        if( view ) {
            Object.assign(view, snapshot);
            // A remote launch or edit can also change what is playing on the TV.
            if( !nonessential ) catalogPreviewsChanged = true;
        } else {
            systemsDict = newSystemsDict;
            systemsDictHash = revision;
            systemsDictHashNoPlaytimeInfo = menuHash;
            steamCatalogRevision = snapshot.steamRevision;
        }
    }

    function setCurrentPlaying() {
        if( !newSystemsDict[currentSystem] ) return;
        if( !currentGame ) {
            newSystemsDict[currentSystem].playing = true;
        }
        else if( currentSystem && currentGame ) {
            let currentParents = currentParentsString.split(SEPARATOR).filter(el => el != '');
            let gameDictEntry = getGameDictEntry(currentSystem, currentGame, currentParents, newSystemsDict);
            // If the current game is a playlist, set it's parent (the playlist) to playing
            if( currentParents.length ) {
                let parentGameDictEntry = getGameDictEntry(currentSystem, currentParents.slice(currentParents.length-1)[0], currentParents.slice(0, currentParents.length-1), newSystemsDict);
                if( parentGameDictEntry && parentGameDictEntry.isPlaylist ) {
                    gameDictEntry = parentGameDictEntry;
                }
            }
            if( gameDictEntry ) gameDictEntry.playing = true;
        }
    }

    // samba mode, rather than reading files on a remote server (slow), ask for the information we need from the samba host
    if( sambaOn ) {
        try {
            const {data: json} = await axios.get( HTTP + sambaUrl + ":" + PORT + "/data" + (nonessential ? "?nonessential=1" : ""),
                {timeout: 5000, params: view ? {playerDevice: view.device} : undefined} );
            const sharedSystems = Object.keys(json.systems).filter(system => system !== "steam");
            if( view && (!json.player || json.player.id !== view.player.id) ) throw new Error("The shared player changed.");
            if( !view && json.player && json.player.id !== players.current.id && currentEmulator ) {
                // The TV on this station still owns its original save until Quit.
                return;
            }
            if( !view ) players.follow(json.player);
            // Use the server's game catalog and resolve emulator commands and settings for this player.
            let metadata = sambaSystemMetadata;
            if( view || !metadata || !sambaCatalogHash || sambaCatalogHash !== json.systemsDictHash ) {
                metadata = new Map(await Promise.all(sharedSystems.map(async system =>
                    [system, await readSystemMetadata(system)])));
            }
            for( const system of sharedSystems ) {
                const games = json.systems[system].games;
                deleteKeyRecursive(games, "playing");
                newSystemsDict[system] = { ...metadata.get(system), system, games };
            }

            if( !noPlaying ) setCurrentPlaying();
            await publishCatalog();
            if( !view ) {
                sambaCatalogHash = json.systemsDictHash;
                sambaSystemMetadata = metadata;
            }
            return;
        }
        catch(err) {
            if( view ) throw err;
            sambaCatalogHash = null;
            newSystemsDict = {};
            console.log(err);
        }
    }

    try {
        for( const system of await fsExtra.readdir(SYSTEMS_DIR_FULL) ) {
            if( system === "steam" ) continue;
            const systemData = await readSystemMetadata(system);
            systemData.system = system;
            let games = [];
            const gamesDir = generateGamesDir(system);
            try {
                games = (await fsExtra.readdir(gamesDir, {withFileTypes: true})).filter(file => file.isDirectory()).map(dir => dir.name);
            }
            catch( err ) {
                if( !sambaOn ) await fsExtra.mkdir(gamesDir);
            }
            if( view && scanningFor.blocked.includes(system) ) continue;
            systemData.games = await generateGames(system, games, [], startup, noPlaying, view || {player: scanningFor});
            if( !noPlaying && isBeingPlayed(system, null, []) ) systemData.playing = true;
            newSystemsDict[system] = systemData;
        }
    } catch(err) {
        if( !sambaOn ) throw err;
        // Keep the last shared games when the mount is offline. Steam remains independently usable.
        console.warn("Could not read the mounted library", err.message);
        newSystemsDict = JSON.parse(JSON.stringify(systemsDict));
        for( const system of Object.values(newSystemsDict) ) {
            delete system.playing;
            deleteKeyRecursive(system.games, "playing");
        }
        if( !noPlaying ) setCurrentPlaying();
    }

    await publishCatalog();
    return Promise.resolve(false);
}

/**
 * Delete key recursive from a systemsDict like object.
 * @param {Array<Object>} - An array of game objects.
 * @param {string} key - The key to delete.
 */
function deleteKeyRecursive(games, key) {
    for( let gameName in games ) {
        let game = games[gameName];
        delete game[key];
        if( game.isFolder || game.isPlaylist ) {
            deleteKeyRecursive(game.games, key);
        }
    }
}

/**
 * Generate the information about games for a system.
 * This function calls itself recusively to find subdirectories.
 * @param {string} system - The system the games are on.
 * @param {Array<string>} games - The games we want to look at (likely just everything in the games folder).
 * @param {Array<string>} [parents] - An array of parent folders.
 * @param {boolean} startup - True if called on startup.
 * @param {boolean} noPlaying - True if no playing indicator should be added.
 * @returns {Promise<Object>} An object containing games for a system or for a a specific set of parents within a system.
 */
async function generateGames(system, games, parents=[], startup, noPlaying, view) {
    let gamesDict = {};
    // For each of the games
    for( let game of games ) {
        // copy the parents array so other calls don't mess it up
        let curParents = parents.slice(0);
        // Create an object the hold the game data
        let gameData = {};
        gameData.game = game;
        
        const gameDir = generateGameDir(system, game, curParents);
        let metadataFileContents;
        try {
            metadataFileContents = await readMetadataFile(generateGameMetaDataLocation(system, game, curParents));
        } catch(err) {
            if( err.code === "ENOTDIR" ) continue;
            if( err.code !== "ENOENT" ) {
                console.warn("Could not read game metadata in", gameDir, err.message);
                continue;
            }
        }

        if( !metadataFileContents || metadataFileContents.isPlaylist ) {
            let entries;
            try {
                entries = await fsExtra.readdir(gameDir, {withFileTypes: true});
            } catch(err) {
                if( err.code !== "ENOENT" && err.code !== "ENOTDIR" ) console.warn("Could not read game folder", gameDir, err.message);
                continue;
            }
            const children = entries.filter(entry => entry.name !== METADATA_FILENAME && (entry.isDirectory() || entry.isSymbolicLink()));
            gameData.games = await generateGames(system, children.map(entry => entry.name), curParents.concat(game), startup, noPlaying, view);
            if( !metadataFileContents ) {
                gameData.isFolder = true;
                gameData.playtimeInfo = getTotalPlaytime(gameData);
            } else if( !Object.keys(gameData.games).length ) {
                // An unreadable track can reappear on the next scan. Only remove a genuinely empty playlist.
                if( !sambaOn && system === MEDIA && entries.every(entry => entry.name === METADATA_FILENAME) ) {
                    await deleteGame(system, game, curParents, true, true);
                }
                continue;
            }
        }

        if( metadataFileContents ) {
            if( system === MEDIA && !sambaOn && Object.prototype.hasOwnProperty.call(metadataFileContents, "mediaSourceUrl") ) {
                try {
                    await updateGameMetaData(system, game, curParents, () => ({mediaSourceUrl: null}));
                } catch(err) {
                    console.warn("Could not remove old Media source from", gameDir, err.code || err.message);
                }
            }
            gameData.rom = metadataFileContents.rom;
            if( system === SYSTEM_PC && typeof metadataFileContents.wineUseDesktopSize === "boolean" ) {
                gameData.wineUseDesktopSize = metadataFileContents.wineUseDesktopSize;
            }
            if( system === SYSTEM_PC && Number.isInteger(metadataFileContents.wineAudioLatencyMs) &&
                metadataFileContents.wineAudioLatencyMs >= 10 && metadataFileContents.wineAudioLatencyMs <= 200 ) {
                gameData.wineAudioLatencyMs = metadataFileContents.wineAudioLatencyMs;
            }
            if( metadataFileContents.disc ) gameData.disc = metadataFileContents.disc;
            if( metadataFileContents.discImport ) gameData.discImport = true;
            if( metadataFileContents.discError ) gameData.discError = metadataFileContents.discError;
            gameData.installer = metadataFileContents.installer;
            gameData.romCandidates = metadataFileContents.romCandidates;
            gameData.isPlaylist = metadataFileContents.isPlaylist;
            const progress = players.progress(metadataFileContents, view && view.player);
            gameData.playtimeInfo = getTotalPlaytime(progress);
            if( progress.favorite ) gameData.favorite = true;
            if( Number.isFinite(progress.lastLaunched) ) gameData.lastLaunched = progress.lastLaunched;
            if( progress.seconds ) gameData.seconds = progress.seconds;
            if( progress.track ) gameData.track = progress.track;
            if( metadataFileContents.siteUrl ) {
                gameData.siteUrl = metadataFileContents.siteUrl;
                if( metadataFileContents.script ) {
                    gameData.script = metadataFileContents.script;
                }
            }
            if( metadataFileContents.status ) gameData.status = metadataFileContents.status;
            if( metadataFileContents.percent ) gameData.percent = metadataFileContents.percent;
            if( !gameData.isPlaylist ) {
                try {
                    if( metadataFileContents.cover ) gameData.cover = metadataFileContents.cover;
                    if( metadataFileContents.releaseDate ) gameData.releaseDate = metadataFileContents.releaseDate;
                    if( metadataFileContents.name ) gameData.name = metadataFileContents.name;
                    if( metadataFileContents.summary ) gameData.summary = metadataFileContents.summary;
                    const isMedia = system === MEDIA;
                    if( isMedia || isBrowserOrClone(system) ) {
                        let canPreview = !gameData.status && (isMedia ? gameData.rom : gameData.siteUrl);
                        if( canPreview && isMedia ) {
                            const locateFile = sambaOn ? launchRomLocation : generateRomLocation;
                            canPreview = await eligibleMediaVideo(locateFile(system, game, gameData.rom, curParents));
                        }
                        if( canPreview ) {
                            // Playlist track keys include an index and the path to the original item.
                            const itemTitle = isMedia ? game.split(PLAYLIST_SEPERATOR).pop() : game;
                            const hasCover = gameData.cover && gameData.cover.url;
                            const preview = await mediaPreview(isMedia ? null : gameData.siteUrl, itemTitle,
                                !sambaOn && !!process.env.GUYSTATION_TMDB_READ_TOKEN, system, !sambaOn && !hasCover);
                            if( preview && (!preview.favicon || !hasCover) ) Object.assign(gameData, preview);
                        }
                    } else if( !sambaOn ) fetchGameData( system, game, curParents, metadataFileContents );
                }
                catch(err) { /*ok*/ }
            }

            // this will only ever be for a real game - only things we want to save will be at this point
            if( startup && !sambaOn && gameData.status == STATUS_DOWNLOADING ) {
                // A replacement leaves the old ROM in place until the new file is complete.
                let restored;
                try {
                    if( gameData.discImport ) await rollbackDisc(gameDir, metadataFileContents.discImport);
                    restored = await findLaunchRom(gameData, name => launchRomLocation(system, game, name, curParents));
                } catch(err) {
                    console.warn("Could not recover the interrupted transfer in", gameDir, err.message);
                }
                if( restored ) delete gameData.status;
                else gameData.status = STATUS_ROM_FAILED;
                delete gameData.percent;
                const recovery = {status: gameData.status || null, percent: null};
                if( gameData.discImport ) {
                    recovery.discError = gameData.discError = interruptedDisc;
                    if( restored ) {
                        recovery.discImport = null;
                        delete gameData.discImport;
                    }
                }
                await updateGameMetaData(system, game, curParents, recovery);
            }
        }

        if( !gameData.isFolder && !gameData.isPlaylist ) {
            let savesInfo = await generateSaves(system, game, curParents, view);
            gameData.currentSave = savesInfo.currentSave;
            gameData.saves = savesInfo.savesDict;
            const owner = view ? view.player : players.current;
            if( owner.id !== "default" ) gameData.saveOwner = owner.id;

            // If this game is being played, indicate as such
            if( !noPlaying && isBeingPlayed( system, game, curParents ) ) {
                gameData.playing = true;
            }
        }
        else if( gameData.isPlaylist ) {
            // similar to isBeingPlayedRecursive by gameDict isn't loaded yet
            // so we can't use that
            let tempParents = parents.slice(0);
            tempParents.push(game);
            for( let childGame of Object.keys(gameData.games) ) {
                if( !noPlaying && isBeingPlayed(system, childGame, tempParents) ) {
                    gameData.playing = true; // we will have two items playing with a playlist
                    break;
                }
            }
        }

        // Add this game to the dictionary of games for this system
        gamesDict[game] = gameData;
    }
    return Promise.resolve(gamesDict);
}

/**
 * Generate the information about saves for a game.
 * This function will create data (and files) if necessary.
 * @param {string} system - The system the game is on.
 * @param {string} game - The game we want to get saves information for.
 * @param {Array<string>} parents - An array of parent folders for a game.
 * @returns {Promise<Object>} A promise containing an object with a currentSave key containing the current save and a savesDict key containing the saves information.
 */
async function generateSaves( system, game, parents, view ) {
    // Pin the entire scan to this path, including repairs if a profile switches mid-read.
    const savesDir = generateSavesDir(system, game, parents, view);
    const current = path.join(savesDir, CURRENT_SAVE_DIR);
    let saves = [];
    // Try to read all the saves in the saves directory
    // save states are handled from within the emulator itself
    try {
        saves = (await fsExtra.readdir(savesDir, {withFileTypes: true})).filter(file => file.isDirectory() && file.name !== CURRENT_SAVE_DIR && file.name != SCREENSHOTS_DIR && file.name != NAND_TMP_DIR).map(dir => dir.name);
    }
    // If there is no saves directory, make one and make a default save
    catch(err) {
        if( !sambaOn ) await fsExtra.ensureDir(savesDir);
    }
    // We need at least one save
    if( !sambaOn && !saves.length ) {
        await fsExtra.ensureDir(path.join(savesDir, DEFAULT_SAVE_DIR, SCREENSHOTS_DIR));
        saves.push( DEFAULT_SAVE_DIR );
    }

    // Create the dictionary for saves
    let savesDict = {};
    // Get the contents of the screenshots for the save
    for( let save of saves ) {
        let screenshotsDir = path.join(savesDir, save, SCREENSHOTS_DIR);
        let saveData = {};
        saveData.save = save;
        saveData.screenshots = [];

        // Get the screenshots
        try {
            saveData.screenshots = await fsExtra.readdir(screenshotsDir);
        }
        // Make the screenshots directory if it doesn't exist
        catch(err) {
            if( !sambaOn ) await fsExtra.ensureDir(screenshotsDir);
        }

        // Add the save to the saves directory
        savesDict[save] = saveData;
    }

    let currentSave = await getCurrentSave(system, game, parents, current);
    // if the current save isn't working -- i.e. the symlink is messed up, get another one.
    // we know there will be at least one, since if there were 0 we already created one
    if( !currentSave && sambaOn ) {
        // CIFS can expose the server's current-save symlink as a directory. Only the storage host manages it.
        const previous = getGameDictEntry(system, game, parents, view && view.systems);
        if( previous && saves.includes(previous.currentSave) ) currentSave = previous.currentSave;
        else if( saves.length === 1 ) currentSave = saves[0];
    } else if( !currentSave ) {
        currentSave = await selectSaveLink(current, saves[0], saves);
    }

    return Promise.resolve({ savesDict: savesDict, currentSave: currentSave });
}

/**
 * Generate the full directory for a system.
 * @param {string} system - The system to get the directory of.
 * @returns {string} The directory of the system (e.g. /home/user/guystation/systems/gba).
 */
function generateSystemDir(system) {
    return SYSTEMS_DIR_FULL + SEPARATOR + system;
}

/**
 * Generate the metadata location for a system.
 * @param {string} system - the system to get metadata for.
 * @returns {string} The metadata file location for a system (e.g. /home/user/guystation/systems/gba/metadata.json).
 */
function generateMetaDataLocation(system) {
    return generateSystemDir(system) + SEPARATOR + METADATA_FILENAME;
}

/**
 * Generate the full directory for games of a system.
 * @param {string} system - The system the game is on.
 * @returns {string} The directory of the system games (e.g. /home/user/guystation/systems/gba/games).
 */
function generateGamesDir(system) {
    return generateSystemDir(system) + SEPARATOR + GAMES_DIR;
}

/**
 * Generate the full directory for a game.
 * @param {string} system - The system the game is on.
 * @param {string} game - The game to get the directory of.
 * @param {Array<string>} [parents] - Parent directories for the game.
 * @returns {string} The directory of the game (e.g. /home/user/guystation/systems/gba/games/super-mario-world).
 */
function generateGameDir(system, game, parents) {
    let parentsPart = "";
    if( parents && parents.length ) {
        parentsPart = SEPARATOR + parents.join(SEPARATOR);
    }
    return generateGamesDir(system) + parentsPart + SEPARATOR + game;
}

/**
 * Generate the full path for a ROM.
 * @param {string} system - The system the game is on.
 * @param {string} game - The game to get the ROM for.
 * @param {string} rom - The ROM's filename.
 * @param {Array<string>} [parents] - Parent directories for the game.
 * @returns {string} The ROM filepath for the game (e.g. /home/user/guystation/systems/gba/games/super-mario-world/mario-world.gba).
 */
function generateRomLocation(system, game, rom, parents) {
    if( rom && rom.match(/^\//) ) return rom; // absolute path
    return generateGameDir(system, game, parents) + SEPARATOR + rom;
}

// PC games on a Samba share can store an absolute path from another player's home.
function launchRomLocation(system, game, rom, parents) {
    if( rom && rom.startsWith("/home/") && !rom.startsWith(desktopHome + SEPARATOR) ) {
        return rom.replace(/^\/home\/[^/]+/, () => desktopHome);
    }
    return generateRomLocation(system, game, rom, parents);
}

/**
 * Generate the full path for the metadata of a game.
 * @param {string} system - The system the game is on.
 * @param {string} game - The game.
 * @param {Array<string>} [parents] - Parent directories for the game.
 * @returns {string} The metadata filepath for the game (e.g. /home/user/guystation/systems/gba/games/super-mario-world/metadata.json).
 */
function generateGameMetaDataLocation(system, game, parents) {
    return generateGameDir(system, game, parents) + SEPARATOR + METADATA_FILENAME;
}

/**
 * Update a games metadata.
 * To delete a key, set its value to null.
 * @param {string} system - The system the game is on.
 * @param {string} game - The game.
 * @param {Array<string>} [parents] - Parent directories for the game.
 * @param {Object|Function} content - Fields to merge, or a function that derives them from existing metadata.
 * @returns {Promise} A promise containing false.
 */
function updateGameMetaData(system, game, parents, content, player) {
    content = players.changes(content, player);
    if( system === "steam" ) {
        return updateMetadataFile(steamHistoryPath, history => {
            const metadata = history[game] || {};
            const changes = typeof content === "function" ? content(metadata) : content;
            return { [game]: { ...metadata, ...changes } };
        }, true);
    }
    return updateMetadataFile(generateGameMetaDataLocation(system, game, parents), content);
}

function recordItemLaunch(system, game, parents = [], player, catalog) {
    if( system === MEDIA && parents.length ) {
        const parentGame = parents[parents.length - 1];
        const parentFolders = parents.slice(0, -1);
        const parent = getGameDictEntry(system, parentGame, parentFolders, catalog);
        if( parent && parent.isPlaylist ) {
            game = parentGame;
            parents = parentFolders;
        }
    }
    const lastLaunched = Date.now();
    // The functional update only writes existing metadata if a launch races with removal.
    return updateGameMetaData(system, game, parents, () => ({ lastLaunched }), player);
}

/**
 * Generate the full directory for game saves.
 * @param {string} system - The system the game is on.
 * @param {string} game - The game to get the directory of.
 * @param {Array<string>} [parents] - Parent directories for the game.
 * @returns {string} The directory of the game saves (e.g. /home/user/guystation/systems/gba/games/super-mario-world/saves).
 */
function generateSavesDir(system, game, parents, view) {
    const root = generateGameDir(system, game, parents);
    const id = (view ? view.player : players.current).id;
    return id === "default" ? root + SEPARATOR + SAVES_DIR : path.join(root, "guystation-players", id, SAVES_DIR);
}

/**
 * Generate the full directory for a game save.
 * @param {string} system - The system the game is on.
 * @param {string} system - The game the save if for.
 * @param {string} save - The save directory to get.
 * @param {Array<string>} [parents] - Parent directories for the game.
 * @returns {string} The directory of the save (e.g. /home/user/guystation/systems/gba/games/super-mario-world/saves/default).
 */
function generateSaveDir(system, game, save, parents, view) {
    return generateSavesDir(system, game, parents, view) + SEPARATOR + save;
}

/**
 * Generate the full directory for the screenshots for a save.
 * @param {string} system - The system the game is on.
 * @param {string} system - The game the screenshots are for.
 * @param {string} save - The save directory.
 * @param {Array<string>} [parents] - Parent directories for the game.
 * @returns {string} The directory of the screenshots (e.g. /home/user/guystation/systems/gba/games/super-mario-world/saves/default/screenshots).
 */
function generateScreenshotsDir(system, game, save, parents, view) {
    return generateSaveDir(system, game, save, parents, view) + SEPARATOR + SCREENSHOTS_DIR;
}

/**
 * Get the entry of systems dict for a game.
 * @param {string} system - The system the game is on.
 * @param {string} game - The game the entry we want are for.
 * @param {Array<string>} parents - Parent directories for the game.
 * @param {Object} [alternateDict] - An alternate dict to use other than systemsDict.
 * @returns {(null|Object)} An object representing the game or null if one is not found.
 */
function getGameDictEntry(system, game, parents, alternateDict) {
    const catalog = alternateDict || systemsDict;
    if( !game || !catalog[system] ) return null;
    let games = catalog[system].games;
    for( const parent of parents ) {
        if( !games || !games[parent] ) return null;
        games = games[parent].games;
    }
    return (games && games[game]) || null;
}

/**
 * Determine if the system is a browser system or a browser clone.
 * @param {string} system - The system. 
 * @returns {boolean} True if the system is browser or a clone.
 */
function isBrowserOrClone( system ) {
    return system === BROWSER;
}

async function launchSteam(game = null, parents, view) {
    const library = game === null;
    if( !Array.isArray(parents) || parents.length || (!library && (typeof game !== "string" || !/^[1-9]\d{0,9}$/.test(game))) ) {
        return "Select an installed Steam game";
    }
    try {
        if( isBeingPlayed("steam", game, []) ) {
            const session = currentEmulator;
            await session.focus();
            if( currentEmulator !== session ) return false;
            session.menuRequested = false;
        } else {
            let target;
            if( library ) {
                target = await steamLibrary.getClient();
                if( !target ) return "Steam is not set up on this station";
            } else {
                const installed = await steamLibrary.scan(true);
                target = installed && installed.find(item => item.appId === game);
                if( !target ) return "This Steam game is no longer installed on this station";
            }
            if( currentEmulator ) {
                const error = await quitGame();
                if( error ) return error;
            }
            properEmulatorResolution = null;
            await saveCurrentResolution();
            const options = {username: desktopAccount.username, launcher: target.launcher};
            if( !library ) await startLaunchCover();
            const session = library ? await launchSteamLibrary(options) : await launchSteamSession({...options, appId: game});
            currentEmulator = session;
            players.playing = view;
            session.menuRequested = false;
            currentSystem = "steam";
            currentGame = game;
            currentParentsString = "";
            currentGameStart = null;
            session.once("exit", async () => {
                if( currentEmulator !== session ) return;
                try {
                    await blankCurrentGame();
                    if( !currentEmulator && menuPage && !menuPage.isClosed() ) await menuPage.bringToFront();
                } catch(err) { console.warn("Could not return from Steam", err.message); }
            });
            updateTwitchStream();
        }
        if( !library && currentGameStart === null ) {
            currentGameStart = Date.now();
            await startUpdatePlaytime();
        }
        await ensurePipNotFullscreen();
        await updateMute();
        await syncPipWindow();
        return false;
    } catch(err) {
        stopLaunchCover();
        console.warn("Steam launch", err.message);
        return err.message || "Could not launch the Steam game";
    }
}

// Chrome can report focus while an emulator is accepting the very same pad.
// A paused game is still "playing" in the catalog. The Steam Library has no
// playtime clock, and the in-page media player handles its own controls.
function gameHasInput() {
    return !!currentEmulator && currentSystem !== MEDIA &&
        (currentGameStart !== null || currentEmulator.menuRequested === false);
}

async function syncMenuInput() {
    if( !menuPage || menuPage.isClosed() ) return;
    const blocked = pendingGameLaunches > 0 || gameHasInput() || (!!currentEmulator && needToRefocusGame);
    await menuPage.evaluate(active => {
        if( typeof setGameInputActive === "function" ) setGameInputActive(active);
    }, blocked).catch(() => {}); // A navigating menu gets a fresh snapshot on load.
}

// Resolve all paths and commands from this station's catalog. A remote player
// can request an item and saved profiles, never supply a file or command.
async function authorizeShadowPlayer(request, system) {
    const view = await playerView(request.playerDevice);
    const player = view ? view.player : players.current;
    if( request.playerId && request.playerId !== player.id ) throw new Error("The active player changed. Refresh GuyStation and try again.");
    if( player.blocked.includes(system) ) throw new Error("This system is blocked for the current player.");
    return view;
}

// Device PiP never takes over the TV's PiP tab, focus or audio. Resolve
// bookmarks on the station so playback scripts stay with the signed-in tab.
async function resolveDevicePip(source) {
    const invalid = () => {
        const message = "Choose an available Browser or Media item, or enter an HTTP or HTTPS video page.";
        throw Object.assign(new Error(message), {userMessage: message});
    };
    const system = source.url !== undefined ? BROWSER : source.system;
    if( system !== BROWSER && system !== MEDIA ) invalid();
    const view = await authorizeShadowPlayer(source, system);
    let entry;
    if( source.url === undefined ) {
        const {game, parents} = source;
        const validPart = name => typeof name === "string" && name && name !== "." && name !== ".." && !/[\/\0]/.test(name);
        if( !Array.isArray(parents) || ![game, ...parents].every(validPart) ) invalid();
        entry = getGameDictEntry(system, game, parents, view && view.systems);
        if( !entry || entry.game !== game || entry.isFolder || entry.status ) invalid();
        if( system === MEDIA ) {
            if( !validPart(entry.rom) ) invalid();
            const path = ["systems", MEDIA, "games", ...parents, game, entry.rom].map(encodeURIComponent).join("/");
            return {kind: "video", url: "/" + path, title: entry.title || game};
        }
    }
    let url;
    try { url = new URL(entry ? entry.siteUrl : source.url); } catch (_) { invalid(); }
    if( !/^https?:$/.test(url.protocol) || url.username || url.password || /\/stream\.html$/i.test(url.pathname) ) invalid();
    return {kind: "browser", siteUrl: url.href, title: entry ? entry.title || entry.game : url.host,
        script: entry && entry.script};
}

// Both launchers use the same local prefix and installer discovery. The
// station owns catalog writes even when the installer runs in a private PID namespace.
async function monitorWineInstall({game, parents}, {prefix, entry, launchRom}) {
    if( pcInstaller ) pcInstaller.stop();
    pcInstaller = null;
    if( !entry || (entry.installer && launchRom.name !== entry.installer) ) return;
    pcInstaller = await preparePcInstaller({
        prefix, game, entry, filename: generateGameMetaDataLocation(SYSTEM_PC, game, parents),
        interval: WATCH_FOLDERS_INTERVAL, refresh: () => getData()
    }).catch(err => console.warn("Couldn't monitor this Wine installation:", err.message));
    return pcInstaller;
}

async function resolveShadowGame(item) {
    const {system, profileNames = [], gameProfiles = []} = item;
    let {game, parents, extension} = item;
    if( sambaOn && !item.playerDevice && system !== "steam" ) await refreshSambaLaunchData();
    const view = await authorizeShadowPlayer(item, system);
    // A handoff moves the controls. The save and subsequent playtime ticks
    // continue to belong to the player who started this game.
    item.playerId = (view ? view.player : players.current).id;
    const catalog = view ? view.systems : systemsDict;
    const invalid = isInvalidGame(system, game, parents, catalog);
    if( invalid ) throw new Error(invalid);
    if( system === "steam" ) {
        if( parents.length || !/^[1-9]\d{0,9}$/.test(game) ) throw new Error("Select an installed Steam game.");
        const account = await readSteamAccount(desktopAccount.username);
        return {system, account, ...await steamLibrary.shadowGame(game)};
    }
    let entry = getGameDictEntry(system, game, parents, catalog);
    if( system === MEDIA && entry.isPlaylist ) {
        const tracks = Object.keys(entry.games || {});
        parents = parents.concat(game);
        game = tracks[Number(entry.track)] || tracks[0];
        if( !game ) throw new Error(ERROR_MESSAGES.playlistItemsRequired);
        entry = entry.games[game];
    }
    if( entry.discImport ) throw new Error(entry.discError || "Wait for the disc import to finish.");
    if( entry.status === STATUS_DOWNLOADING ) throw new Error(ERROR_MESSAGES.romNotYetDownloaded);
    if( entry.status === STATUS_ROM_FAILED ) throw new Error(ERROR_MESSAGES.romFailedDownload);
    if( system === BROWSER ) {
        const url = new URL(entry.siteUrl);
        if( !/^https?:$/.test(url.protocol) || /\/stream\.html$/i.test(url.pathname) ) {
            throw new Error("Open this item with the regular launcher.");
        }
        return {system, siteUrl: url.href, script: entry.script};
    }
    const launchRom = await findLaunchRom(entry, name => launchRomLocation(system, game, name, parents),
        sambaOn ? SYSTEMS_DIR_FULL : null);
    if( !launchRom ) throw new Error(ERROR_MESSAGES.noRomFile);
    const rom = launchRom.location;
    if( system === MEDIA ) return {system, rom};
    const metadata = await readSystemMetadata(system);
    if( system === SYSTEM_PC || system === SYSTEM_DOS ) {
        return shadowComputer({system, metadata, launchRom, entry, winePrefix: WINE_PREFIX,
            directory: generateGameDir(system, game, parents), gamesRoot: generateGamesDir(system)});
    }
    await fsExtra.access(metadata.command, fs.constants.X_OK);
    const saves = await fsExtra.realpath(generateSavesDir(system, game, parents, {player: {id: item.playerId}}));
    const save = await fsExtra.realpath(path.join(saves, CURRENT_SAVE_DIR));
    if( path.dirname(save) !== saves || !(await fsExtra.stat(save)).isDirectory() ) {
        throw new Error("Select a valid save before using Shadow Launch.");
    }
    const args = emulatorArguments(metadata, launchRom, generateGameDir(system, game, parents),
        save, path.join(save, SCREENSHOTS_DIR));
    // Snapshot the same named profiles as a regular launch. Never write the
    // host emulator configuration or accept a binding object from a viewer.
    const profiles = await fsExtra.readJson(EZ_CONTROL_PATH).catch(() => null);
    const keyboardProfile = profiles && profiles["Virtual Keyboard"];
    function savedProfile(name) {
        if( !name || !profiles || !Object.prototype.hasOwnProperty.call(profiles, name) ) return null;
        const profile = profiles[name];
        return profile && typeof profile === "object" && !Array.isArray(profile) ? profile : null;
    }
    const controllerProfiles = profileNames.map(savedProfile);
    for( let i = 0; i < gameProfiles.length; i++ ) {
        controllerProfiles[i] = savedProfile(gameProfiles[i] && gameProfiles[i].name) || controllerProfiles[i] || null;
    }
    const extensions = system === "wii" ? controllerProfiles.map((profile, i) =>
        (gameProfiles[i] && gameProfiles[i].extension) ||
        (profile && (profile.noExtension ? "None" : profile.nunchuk ? "Nunchuk" : "Classic"))) : undefined;
    if( extensions && extensions[0] ) extension = extensions[0];
    return {system, rom, metadata, save, args, extension, extensions, keyboardProfile, controllerProfiles, sourceHome: desktopHome};
}

// Only wait for the menu snapshot, never for the transition to finish. The
// helper verifies the active Chrome window and has its own hard timeout.
async function startLaunchCover(mode) {
    stopLaunchCover();
    if( !process.env.DISPLAY || !browser || !browser.process() ) return null;
    const args = [String(browser.process().pid)];
    if( mode ) args.push(mode);
    const cover = proc.spawn(path.resolve("node_modules/.guystation/launch-transition"), args,
        {stdio: ["pipe", "pipe", "ignore"]});
    launchCover = cover;
    cover.stdin.on("error", () => {}); // The X window may have already closed.
    await new Promise(resolve => {
        const timer = setTimeout(() => { stopLaunchCover(cover); resolve(); }, 150);
        const done = () => {
            clearTimeout(timer);
            if( cover === launchCover ) launchCover = null;
            resolve();
        };
        cover.once("error", done); // Existing installations may not have rebuilt the helper yet.
        cover.once("exit", done);
        cover.stdout.once("data", () => { clearTimeout(timer); resolve(); });
    });
    return cover === launchCover ? cover : null;
}

function stopLaunchCover(cover = launchCover) {
    if( !cover || cover !== launchCover ) return;
    launchCover = null;
    cover.stdin.end();
}

async function activeResumeSave(system, game, parents, view) {
    const entry = getGameDictEntry(system, game, parents, view && view.systems);
    const save = await saveHistory.activeSlot(generateSavesDir(system, game, parents, view), entry && entry.currentSave);
    if( !entry || path.basename(save) !== entry.currentSave ) {
        throw new Error("Select a valid save for Quick Resume.");
    }
    return save;
}

async function suspendedGames(view) {
    const items = [];
    const catalog = view ? view.systems : systemsDict;
    const player = view ? view.player : players.current;
    async function visit(system, games, parents) {
        for( const [game, entry] of Object.entries(games) ) {
            if( entry.isFolder ) await visit(system, entry.games, parents.concat(game));
            else if( entry.currentSave && quickResume.supports(system, catalog[system].command, entry.rom) &&
                !isInvalidGame(system, game, parents, catalog) ) {
                const dir = generateSaveDir(system, game, entry.currentSave, parents, view);
                const info = await quickResume.info(dir).catch(() => null);
                if( info ) items.push({system, game, parents, save: entry.currentSave, ...info});
            }
        }
    }
    for( const system of ["snes", "gba", "n64"] ) {
        if( catalog[system] && !player.blocked.includes(system) ) await visit(system, catalog[system].games, []);
    }
    return items.sort((a, b) => b.savedAt - a.savedAt);
}

async function suspendCurrentGame(token, view) {
    const emulator = currentEmulator;
    const session = emulator && emulator.quickResume;
    const playingView = players.playing;
    const owner = playingView ? playingView.player : players.current;
    if( !session || session.id !== token || (view && view.player.id !== owner.id) ) {
        return "The running game changed. Reopen Quick Resume.";
    }
    const parents = currentParentsString.split(SEPARATOR).filter(Boolean);
    // Suspending from the TV menu must still write to the launching player's save.
    const save = await activeResumeSave(currentSystem, currentGame, parents, playingView);
    if( session.save !== save ) return "The active save changed. Your game is still open.";
    const playing = () => emulator === currentEmulator && emulator.exitCode === null && !emulator.signalCode;
    const paused = emulator.menuRequested;
    pendingGameLaunches++;
    try {
        await syncMenuInput();
        await quickResume.suspend(session, async keys => {
            // Home stops the emulator with SIGSTOP. Wake only this process
            // and verify its focused window before sending the save shortcut.
            if( !playing() ) throw new Error("The running game changed.");
            if( paused ) emulator.kill("SIGCONT");
            // SDL minimizes Mupen on focus loss. The window manager also
            // lists minimized top-level windows, unlike a visible-only search.
            const {stdout} = await execFile("wmctrl", ["-lp"]);
            const windows = stdout.trim().split("\n").map(row => row.trim().split(/\s+/))
                .filter(fields => Number(fields[2]) === emulator.pid);
            if( windows.length !== 1 ) throw new Error("Open the game and close any emulator dialogs first.");
            const window = windows[0][0];
            await execFile("xdotool", ["windowactivate", "--sync", window], {timeout: 2000});
            if( !await activeGameWindow(emulator, true) || !playing() ) throw new Error("Could not focus the running game.");
            await execFile("xdotool", ["key", "--clearmodifiers", "--delay", "65", ...keys]);
        }, playing);
        if( !playing() ) return "The game closed while suspending.";
        return await quitGame();
    } catch(err) {
        if( paused && playing() ) {
            emulator.kill("SIGSTOP");
            await menuPage.bringToFront().catch(console.error);
        }
        if( err.code ) return "Couldn't suspend this game. Check the emulator window and save folder.";
        throw err;
    } finally {
        pendingGameLaunches--;
        await syncMenuInput();
    }
}

// Cover validation, slow startups, resumes and the gap between games. Playlists
// and NAND setup can recursively launch a game before the outer call completes.
async function launchGame(system, game, restart, parents = [], dontSaveResolution, forceNoNand, gameControls, resumeToken, view) {
    const player = view ? view.player : players.current;
    if( player.blocked.includes(system) ) return "This system is blocked for the current player.";
    if( currentEmulator && (players.playing || view) && isBeingPlayed(system, game, parents) &&
        (players.playing ? players.playing.player : players.current).id !== player.id ) {
        return "Another player has this game open on GuyStation. Quit it before starting your own save.";
    }
    const unavailable = shadowLaunch.conflict(system);
    if( unavailable ) return unavailable;
    pendingGameLaunches++;
    try {
        await syncMenuInput();
        return await openGame(system, game, restart, parents, dontSaveResolution, forceNoNand, gameControls, resumeToken, view);
    } catch(err) {
        stopLaunchCover();
        throw err;
    } finally {
        pendingGameLaunches--;
        await syncMenuInput();
    }
}

/**
 * Launch a game.
 * @param {string} system - The system to run the game on.
 * @param {string} [game] - The game to run. This is null if we just want to launch the emulator.
 * @param {boolean} [restart] - If true, the game will be reloaded no matter what. If false, and the game is currently being played, it will just be brought to focus.
 * @param {Array<string>} [parents] - An array of parent folders for a game.
 * @param {boolean} [dontSaveResolution] - True if we should not save the home menu resolution.
 * @param {boolean} [forceNoNand] - Do not update nand symlinks.
 * @returns {Promise<(boolean|string)>} A promise containing an error message if there was an error, or false if there was not.
 */
async function openGame(system, game, restart=false, parents=[], dontSaveResolution, forceNoNand, gameControls, resumeToken, view) {
    const catalog = view ? view.systems : systemsDict;
    if( resumeToken !== undefined && (!game || !Array.isArray(parents) ||
        ![system, game, ...parents].every(part => typeof part === "string" && part && part !== "." && part !== ".." && !/[\/\0]/.test(part)) ||
        !["snes", "gba", "n64"].includes(system)) ) return ERROR_MESSAGES.noGame;
    if( system === "steam" ) return launchSteam(game, parents, view);

    let launchRom;
    let noGame = false;
    if( game === null && system != MEDIA ) {
        noGame = true;
    }

    // Error check
    let gameDictEntry;
    if( !noGame ) {
        let isInvalid = isInvalidGame( system, game, parents, catalog );
        if( isInvalid ) {
            return Promise.resolve(isInvalid);
        }
        gameDictEntry = getGameDictEntry(system, game, parents, catalog);
        if( gameDictEntry.discImport ) return gameDictEntry.discError || "Wait for the disc import to finish.";
        if( gameDictEntry.status == STATUS_DOWNLOADING ) {
            return Promise.resolve(ERROR_MESSAGES.romNotYetDownloaded);
        }
        else if( gameDictEntry.status == STATUS_ROM_FAILED ) {
            return Promise.resolve(ERROR_MESSAGES.romFailedDownload);
        }
        if( !isBrowserOrClone(system) && !gameDictEntry.isPlaylist ) {
            launchRom = await findLaunchRom(gameDictEntry, name => launchRomLocation(system, game, name, parents), sambaOn ? SYSTEMS_DIR_FULL : null);
            if( !launchRom ) return ERROR_MESSAGES.noRomFile;
        }
        if( system == MEDIA && (!menuPage || menuPage.isClosed())) {
            return Promise.resolve(ERROR_MESSAGES.menuPageClosed);
        }
        else if( isBrowserOrClone(system) && !gameDictEntry.siteUrl ) {
            return Promise.resolve(ERROR_MESSAGES.noUrl);
        } 
    }
    else if( !catalog[system] ) return ERROR_MESSAGES.noSystem;

    if( system === SYSTEM_PS1 ) {
        try { await fsExtra.access(catalog[system].command, fs.constants.X_OK); }
        catch(err) { return "Install PlayStation support on this station with sh scripts/install-ps1.sh"; }
    }

    // Verify the requested save and the actual cartridge before replacing a running game.
    let resumeState, resumeSave;
    if( resumeToken !== undefined ) {
        if( !launchRom || !quickResume.supports(system, catalog[system].command, launchRom.name) ) return ERROR_MESSAGES.noGame;
        if( isBeingPlayed(system, game, parents) ) return "Quit or suspend the running game before loading its Quick Resume.";
        try {
            resumeSave = await activeResumeSave(system, game, parents, view);
            resumeState = await quickResume.load(resumeSave, resumeToken, system, launchRom.location);
        } catch(err) {
            return err.code ? "Couldn't read Quick Resume for this save." : err.message;
        }
    }

    // Call on the first child if this is a playlist
    if( !noGame && gameDictEntry.isPlaylist ) {
        const trackParents = parents.concat(game);
        const tracks = Object.keys(gameDictEntry.games);
        const playing = tracks.find(track => isBeingPlayed(system, track, trackParents));
        const track = playing || tracks[Number(gameDictEntry.track)] || tracks[0];
        if( !track ) return ERROR_MESSAGES.playlistItemsRequired;
        return launchGame(system, track, false, trackParents, false, false, gameControls, undefined, view);
    }

    // Restart unless restart is false, we have a current emulator, and we are playing the game we selected
    let activateTries = STARTUP_ACTIVATE_TRIES;
    if( !isBeingPlayed(system, game, parents) || restart || !currentEmulator ) {
        // Disc games prepare their own selected prefix when mounting the CD.
        if( system === SYSTEM_PC && !(gameDictEntry && gameDictEntry.disc) ) {
            try { await ensureWinePrefix(WINE_PREFIX); }
            catch(err) { return err.userMessage; }
        }
        let ps1LaunchDir, ps1Discs;
        if( system === SYSTEM_PS1 && !noGame ) {
            try {
                ps1LaunchDir = await fsExtra.mkdtemp(path.join(os.tmpdir(), "guystation-ps1-"));
                const {stdout} = await execFile("python3", [path.join(__dirname, "../scripts/ps1-media.py"), launchRom.location, ps1LaunchDir]);
                ps1Discs = JSON.parse(stdout);
            }
            catch(err) {
                if( ps1LaunchDir ) await fsExtra.remove(ps1LaunchDir);
                return (err.stderr || "Could not prepare the PS1 disc image").trim();
            }
        }
        // Keeping the mounted player preserves fullscreen and PiP between tracks.
        const keepMediaPlayer = system === MEDIA && currentSystem === MEDIA && currentParentsString === parents.join(SEPARATOR) && !restart;
        if( currentEmulator ) {
            const quitError = await quitGame(keepMediaPlayer);
            if( quitError ) {
                if( ps1LaunchDir ) await fsExtra.remove(ps1LaunchDir);
                return quitError;
            }
        }
        properEmulatorResolution = null;

        let pcLaunch;
        if( system === SYSTEM_PC && !noGame ) {
            try {
                pcLaunch = await prepareWindowsGame({prefix: WINE_PREFIX, directory: generateGameDir(system, game, parents),
                    entry: gameDictEntry, rom: launchRom});
            } catch(err) { return err.userMessage || "Could not prepare this game in Wine. Check the game files and Wine settings."; }
        }

        let command = catalog[system].command;
        if( noGame && catalog[system].frontendCommand ) command = catalog[system].frontendCommand;
        if( noGame && system === SYSTEM_N64 && path.basename(command) === "m64py" ) {
            await execFile("python", [path.join(__dirname, "../scripts/configure-m64py.py")]);
        }
        if( system === SYSTEM_PSP ) {
            await execFile("python3", [path.join(__dirname, "../scripts/configure-ppsspp.py")]).catch(console.error);
        }

        if( isBrowserOrClone(system) ) {
            let gameDictEntry = getGameDictEntry( system, game, parents, catalog );
            let script = null;
            if( gameDictEntry ) {
                script = gameDictEntry.script;
            }
            return startBrowserSession(system, game, parents, view, noGame ? null : gameDictEntry.siteUrl,
                !noGame && script ? script : null);
        }
        else if( system == MEDIA ) {
            await launchRemoteMedia( system, game, parents, view );
            currentSystem = system;
            currentGame = game;
            currentParentsString = parents.join(SEPARATOR);
            players.playing = view;
            currentEmulator = true; // Kind of hacky... but will pass for playing
            currentGameStart = Date.now();
            await startUpdatePlaytime();
            await updateMute();
            return Promise.resolve(false);
        }

        // Get the screen dimensions
        if( !dontSaveResolution && !properResolution ) await saveCurrentResolution();

        // If the symlink to the save directory is the same for all games, update the symlink from
        // the all games folder to this specific game.
        // Also update it if it uses NAND symlinks at all. This will account for if we've
        // copied files onto a system or used SAMBA to share files and we're starting a game.
        let nandPromise = null;
        if( (!forceNoNand || system === SYSTEM_WII) && !noGame && catalog[system].nandPathCommand ) {
            nandPromise = await updateNandSymlinks( system, game, null, parents, forceNoNand ? null : async () => {
                await launchGame(system, game, true, parents, dontSaveResolution, true, gameControls, undefined, view);
                return Promise.resolve(false);
            }, view );
        }

        let arguments = noGame ? [] : emulatorArguments(catalog[system], launchRom,
            generateGameDir(system, game, parents), generateSaveDir(system, game, CURRENT_SAVE_DIR, parents, view),
            generateScreenshotsDir(system, game, CURRENT_SAVE_DIR, parents, view));

        let env = process.env;
        if( system === SYSTEM_PC ) env = pcLaunch ? pcLaunch.env : {...env, WINEPREFIX: WINE_PREFIX};
        if( system === SYSTEM_DOS || (system === SYSTEM_PC && !noGame) ) {
            env = { ...env, GUYSTATION_GAME_WINDOW: process.pid + "-" + Date.now() };
        }
        if( system === SYSTEM_DOS ) {
            // Let the window manager fullscreen DOSBox. SDL 1.2's native fullscreen takes
            // an exclusive keyboard and mouse grab, including when the game regains focus.
            env.DOSBOX_SDL_FULLSCREEN = "false";
            env.DOSBOX_SDL_OUTPUT = "opengl";
            env.DOSBOX_SDL_AUTOLOCK = "false";
            // X11 can have a connected display without a designated primary monitor.
            const {stdout} = await execFile("xrandr", ["--current"]);
            const mode = stdout.match(/ connected primary (\d+x\d+)[+-]/) || stdout.match(/ connected (\d+x\d+)[+-]/);
            if( mode ) env.DOSBOX_SDL_WINDOWRESOLUTION = mode[1];
        }
        if( system === SYSTEM_PS1 ) {
            env = { ...env, HOME: desktopHome };
            if( ps1Discs ) {
                arguments = /\.exe$/i.test(ps1Discs[0]) ? [ps1Discs[0]] : ["-cdfile", ps1Discs[0]];
                env.GUYSTATION_PS1_SAVE = generateSaveDir(system, game, CURRENT_SAVE_DIR, parents, view);
                if( ps1Discs.length > 1 ) env.GUYSTATION_PS1_DISCS = ps1Discs.join("\n");
            }
        }
        if( system === SYSTEM_GBA ) {
            // A custom, read-only override file should not block other games.
            await ensureVbamSaveOverrides(path.join(desktopHome, ".config/visualboyadvance-m"))
                .catch(err => console.warn("Could not update VBA-M save overrides:", err.message));
        }
        if( system === SYSTEM_NES && path.basename(command) === "fceux" ) {
            const library = "libguystation-fceux.so";
            env = { ...env,
                LD_LIBRARY_PATH: [path.resolve("node_modules/.guystation"), env.LD_LIBRARY_PATH].filter(Boolean).join(":"),
                LD_PRELOAD: [library, env.LD_PRELOAD].filter(Boolean).join(" ")
            };
        }
        const wiiSave = nandPromise && nandPromise.wiiSave;
        const historySlot = wiiSave ? wiiSave.slot : !noGame && system !== SYSTEM_PC && system !== SYSTEM_DOS &&
            await saveHistory.begin(generateSavesDir(system, game, parents, view), gameDictEntry.currentSave);
        if( wiiSave ) await saveHistory.record(historySlot);
        if( !noGame ) {
            const dolphin = system === SYSTEM_NGC || system === SYSTEM_WII;
            // Batch mode opens only the renderer. Selecting the system itself
            // still opens Dolphin's library and settings.
            if( dolphin ) arguments.unshift("-b");
            await startLaunchCover(dolphin ? "dolphin" : undefined);
        }
        // Stage controls after quitting the previous game, including its final
        // config writes. A refocus never touches the running game's bindings.
        let restoreControls, resumeSession, speedPlan, midi, discDesktop;
        try {
            if( !noGame && system === SYSTEM_DOS && path.basename(command) === "dosbox" ) speedPlan = configureSpeed(system, "").plan;
            if( catalog[system].config ) {
                const allowSpeed = !noGame && (system !== SYSTEM_3DS ||
                    await citraSpeedAvailable(desktopHome, nandPromise && nandPromise.nandSavePath));
                try {
                    restoreControls = await gameEz.apply(system, noGame ? null : gameControls, catalog,
                        allowSpeed ? plan => { speedPlan = plan; } : null);
                } catch(err) {
                    // A read-only shortcut file shouldn't prevent an ordinary
                    // launch. The EZ journal rolls back any partial override.
                    if( !allowSpeed ) throw err;
                    console.warn("Retrying launch without Speed Up:", err.message);
                    speedPlan = undefined;
                    restoreControls = await gameEz.apply(system, gameControls, catalog);
                }
            }
            if( launchRom && quickResume.supports(system, command, launchRom.name) ) {
                try {
                    const save = await activeResumeSave(system, game, parents, view);
                    if( resumeState && save !== resumeSave ) throw new Error("Your active save changed. Reopen Quick Resume.");
                    resumeSession = await quickResume.prepare({system, save, home: desktopHome, rom: launchRom.location, state: resumeState});
                    if( system === SYSTEM_GBA ) arguments.push(...resumeSession.args);
                    else arguments.unshift(...resumeSession.args);
                    env = {...env, ...resumeSession.env};
                } catch(err) {
                    // Ordinary launches still work with custom emulator profiles.
                    if( resumeState ) {
                        if( restoreControls ) await restoreControls();
                        stopLaunchCover();
                        return err.code === "EEXIST" ? "VBA-M slot 9 is occupied. Your state has been kept." :
                            err.code ? "Couldn't prepare Quick Resume. Your state has been kept." : err.message;
                    }
                    console.warn("Quick Resume unavailable:", err.message);
                }
            }
            const options = {detached: true, stdio: 'ignore', env};
            if( !noGame && (system === SYSTEM_NDS || (headlessSession && [SYSTEM_DOS, SYSTEM_PS2].includes(system))) ) {
                // A successful VirtualGL probe clears the software override for this game only.
                options.env = {...env};
                const graphics = await emulatorGraphics(system, command, arguments, options.env, headlessSession ? "headless" : "desktop");
                command = graphics.command;
            }
            if( system === SYSTEM_PC ) {
                if( pcLaunch && pcLaunch.dataPath ) arguments.push(pcLaunch.dataPath);
                const settings = pcLaunch ? pcLaunch.settings : gameDictEntry;
                if( launchRom ) arguments.push(...wineDisplayArgs(settings, launchRom, properResolution));
                if( settings && settings.wineAudioLatencyMs && !env.PULSE_LATENCY_MSEC ) {
                    options.env = {...env, PULSE_LATENCY_MSEC: String(settings.wineAudioLatencyMs)};
                }
                if( gameDictEntry && gameDictEntry.disc ) options.env = await installerEnvironment(launchRom, options.env);
                if( pcLaunch && pcLaunch.desktop ) {
                    // Older installations may not yet have Xephyr. Wine can
                    // still run directly on displays that accept the mode.
                    discDesktop = await startDiscDesktop(options.env, pulseMuteOptions().env, pcLaunch.scaledDepth).catch(err =>
                        console.warn("PC compatibility display unavailable:", err.message));
                    if( !discDesktop && pcLaunch.indexed ) {
                        stopLaunchCover();
                        if( restoreControls ) await restoreControls();
                        return "Couldn't open a 256-color display. Check that Xvfb and Openbox are installed on GuyStation.";
                    }
                    if( discDesktop ) {
                        options.env = discDesktop.env;
                        if( !pcLaunch.scaledDepth ) command = await graphicsCommand(system, command, arguments, options.env,
                            path.resolve("node_modules/.guystation/virtualgl"));
                    }
                }
                // Installers often open additional files relative to their working directory.
                if( launchRom ) {
                    options.cwd = path.dirname(launchRom.location);
                    midi = await startWineMidi(launchRom.location, pulseMuteOptions())
                        .catch(err => console.warn("Wine MIDI unavailable:", err.message));
                }
                // A fast installer may finish before the first poll.
                await monitorWineInstall({game, parents}, {prefix: env.WINEPREFIX, entry: gameDictEntry, launchRom});
            }
            currentEmulator = proc.spawn(command, arguments, options);
            if( discDesktop ) currentEmulator.once("close", discDesktop.stop);
            if( system === SYSTEM_PC && !noGame ) {
                // Wine's /wait launcher and the actual game have separate PIDs.
                currentEmulator.signalWine = signal => {
                    if( midi ) {
                        if( signal === "SIGKILL" ) midi.stop();
                        else midi.signal(signal);
                    }
                    signalWineGames(env.GUYSTATION_GAME_WINDOW, signal);
                };
                if( midi ) currentEmulator.once("close", midi.stop);
            }
            if( system === SYSTEM_PC && pcInstaller && currentEmulator.pid ) pcInstaller.start(currentEmulator);
            // A profile edit can hide this system before Quit. Keep the
            // emulator's shutdown behavior with the process that needs it.
            currentEmulator.killFirst = catalog[system].killFirst;
            if( speedPlan ) {
                const emulator = currentEmulator;
                emulator.speed = createSpeedControl(speedPlan, {
                    env, focused: () => activeGameWindow(emulator, true),
                    publish(state) {
                        for( const id of clientSocketIds ) io.to(id).emit("screencast-speed", state);
                    }
                });
            }
            players.playing = view;
            if( resumeSession ) {
                currentEmulator.quickResume = resumeSession;
                currentEmulator.once("close", () => resumeSession.close().catch(console.error));
            }
        } catch(err) {
            if( discDesktop ) discDesktop.stop();
            if( midi ) midi.stop();
            if( resumeSession ) await resumeSession.close();
            if( restoreControls ) await restoreControls();
            if( ps1LaunchDir ) await fsExtra.remove(ps1LaunchDir);
            throw err;
        }
        if( restoreControls ) {
            currentEmulator.restoreControls = restoreControls;
            currentEmulator.once("exit", () => restoreControls().catch(console.error));
            currentEmulator.once("error", function() {
                if( !this.pid ) restoreControls().catch(console.error);
            });
        }
        if( historySlot && currentEmulator.pid ) {
            // Keep this listener on explicit Quit too. Some emulators only
            // flush SRAM or memory cards during shutdown.
            const emulator = currentEmulator;
            emulator.historyDone = new Promise(done => emulator.once("exit", () => done(saveHistory.record(historySlot, wiiSave))));
        }
        currentEmulator.menuRequested = false;
        if( env.GUYSTATION_GAME_WINDOW ) currentEmulator.windowEnv = env;
        if( system === SYSTEM_PC && !noGame ) {
            // Wine may open a new game window, then drop fullscreen when it
            // changes the display mode. Recheck after the resize has settled.
            const emulator = currentEmulator;
            let settle;
            const changes = proc.spawn("xprop", ["-spy", "-root", "_NET_ACTIVE_WINDOW", "_NET_CLIENT_LIST",
                "_NET_DESKTOP_GEOMETRY"], {stdio: ["ignore", "pipe", "ignore"]});
            const fitWindow = () => {
                if( emulator !== currentEmulator || emulator.menuRequested || stoppingGuystation ) return;
                execFile("python3", ["scripts/game-window.py", "--active"], {env: emulator.windowEnv}).catch(console.error);
            };
            changes.on("error", console.error);
            changes.stdout.on("data", () => {
                clearTimeout(settle);
                settle = setTimeout(fitWindow, 850);
            });
            emulator.once("close", () => {
                clearTimeout(settle);
                changes.kill();
            });
        }
        if( ps1LaunchDir ) currentEmulator.once("close", () => fsExtra.remove(ps1LaunchDir).catch(console.error));
        currentEmulator.on('exit', blankCurrentGame);
        currentEmulator.once("error", function(err) {
            console.error("Emulator error", err.message);
            // A failed spawn has no PID and never emits exit.
            if( this === currentEmulator && !this.pid ) blankCurrentGame().catch(console.error);
        });

        currentGame = game;
        currentSystem = system;
        currentParentsString = parents.join(SEPARATOR);
        currentGameStart = Date.now();
        await startUpdatePlaytime();
        updateTwitchStream();
        await updateMute();

        if( !noGame && (catalog[system].fullScreenButtons ) ) {
            activateTries = 1; // We know the program since we waited until we could full screen
            // I guess the only time this would come into play is if we failed to full screen
            // due to this program not opening. I think it is best we don't wait another X tries
            // in that case.
            const emulator = currentEmulator;
            for( let i=0; i<STARTUP_ACTIVATE_TRIES; i++ ) {
                if( !emulator || emulator !== currentEmulator || emulator.menuRequested ) return false;
                try {
                    await execPromise( catalog[system].activateCommand );
                    if( emulator !== currentEmulator || emulator.menuRequested ) return false;
                    if( catalog[system].fullScreenButtons ) {
                        const keys = catalog[system].fullScreenButtons.map(key =>
                            /^f\d+$/i.test(key) ? key.toUpperCase() : key.toLowerCase() === "enter" ? "Return" : key);
                        await execFile("xdotool", ["key", keys.join("+")]);
                    }
                    break;
                }
                catch(err) { await sleep(i < 10 ? 100 : 1000); }
            }
        }

        if( nandPromise && nandPromise.promise ) { // This will essentially relaunch the game
            let val = await nandPromise.promise;
            return val;
        }
    }
    else if( currentEmulator !== true ) {
        // Home may have paused the splash before the game window was created.
        currentEmulator.menuRequested = false;
        if( system === SYSTEM_DOS ) currentEmulator.kill("SIGCONT");
    }

    if( catalog[system].activateCommand ) {
        const emulator = currentEmulator;
        let command = catalog[system].activateCommand;
        if( noGame && catalog[system].frontendActivateCommand ) command = catalog[system].frontendActivateCommand;
        
        for( let i=0; i<activateTries; i++ ) {
            if( !emulator || currentEmulator !== emulator || emulator.menuRequested ) return false;
            try {
                await exec(command, {env: emulator.windowEnv || process.env});
                await updateMute();
                break;
            }
            catch(err) { await sleep(i < 10 ? 100 : 1000); }
        }
        try {
            if( currentEmulator !== emulator || emulator.menuRequested ) return false;
            if( system !== SYSTEM_DOS ) await resumeGame();
            if( currentEmulator !== emulator || emulator.menuRequested ) return false;
            if( currentGameStart === null ) {
                currentGameStart = Date.now();
                await startUpdatePlaytime();
            }
        }
        catch(err) {/*ok*/}
    }
    else if( isBrowserOrClone(system) ) {
        if ( browsePage && !browsePage.isClosed() ) {
            await updateMute();
            await browsePage.bringToFront();
            if( currentGameStart === null ) {
                currentGameStart = Date.now();
                await startUpdatePlaytime();
            }
        }
    }
    else if( system == MEDIA ) {
        if( menuPage && !menuPage.isClosed() ) {
            await updateMute();
            resumeRemoteMedia();
            if( currentGameStart === null ) {
                currentGameStart = Date.now();
                await startUpdatePlaytime();
            }
        }
    }

    stopFullscreenChecks();
    if( catalog[system].fullScreenFailsafe && !noGame ) {
        const emulator = catalog[system];
        let attempts = 0;
        const checkFullscreen = async function() {
            const timer = fullscreenCheckTimer;
            try {
                const state = (await execPromise(emulator.failsafeStateCheck)).toString();
                if( timer !== fullscreenCheckTimer ) return;
                const hidden = state.includes(HIDDEN_STATE);
                if( hidden ) {
                    const mode = await readEmulatorResolution(emulator);
                    if( timer !== fullscreenCheckTimer ) return;
                    if( mode ) properEmulatorResolution = mode;
                }
                if( properEmulatorResolution ) {
                    const desktopMode = (await execPromise(GET_RESOLUTION_COMMAND)).toString().trim();
                    if( timer !== fullscreenCheckTimer ) return;
                    if( desktopMode !== properEmulatorResolution ) {
                        await execPromise(SET_RESOLUTION_COMMAND + properEmulatorResolution);
                    }
                }
                if( timer === fullscreenCheckTimer && !state.includes(FULLSCREEN_STATE) ) {
                    await execPromise(emulator.fullScreenFailsafe);
                }
                if( timer === fullscreenCheckTimer && hidden ) await execPromise(emulator.activateCommand);
            }
            catch(err) { /* The emulator window may still be opening. */ }
            if( timer === fullscreenCheckTimer && ++attempts < MAX_ACTIVATE_TRIES ) {
                fullscreenCheckTimer = setTimeout(checkFullscreen, FAILSAFE_TRIES_INTERVAL);
            }
        };
        fullscreenCheckTimer = setTimeout(checkFullscreen, FAILSAFE_TRIES_INTERVAL);
    }

    await ensurePipNotFullscreen();
    await syncPipWindow();
    if( currentEmulator && currentEmulator.speed && !currentEmulator.menuRequested && !stoppingGuystation ) await currentEmulator.speed.start();
    return Promise.resolve(false);
}

/**
 * Quit the game currently being played.
 * @returns {Promise<(boolean|string)>} A promise containing an error message if there was an error or false if there was not.
 */
async function quitGame(keepMediaPlayer = false) {

    stopLaunchCover();
    stopFullscreenChecks();

    if( currentEmulator && currentEmulator.speed ) await currentEmulator.speed.stop();
    if(currentEmulator) {
        if( currentSystem === "steam" ) {
            try { await currentEmulator.quit(); }
            catch(err) { return err.message || "Could not close the Steam game"; }
            await ensureProperResolution();
        }
        else if(!isBrowserOrClone(currentSystem) && currentSystem != MEDIA) {
            currentEmulator.removeListener('exit', blankCurrentGame);
            try {
                // First perform a normal kill command. This can trigger a save for some emulators.
                if( currentEmulator.killFirst ) {
                    try {
                        try {
                            await execPromise( RESUME_COMMAND + currentEmulator.pid );
                        }
                        catch(err) {
                            console.log(err);
                        }
                        await execPromise( KILL_FIRST_COMMAND + currentEmulator.pid );
                        await execPromise( SLEEP_HALF_COMMAND );
                    }
                    catch(err) {
                        console.log(err);
                    }
                }
                if( currentEmulator.signalWine ) currentEmulator.signalWine("SIGKILL");
                await execPromise( KILL_COMMAND + currentEmulator.pid );
            }
            catch(err) {
                console.log(err);
                /* This is probably because the process quit without us knowing */
            }
            if( currentEmulator.restoreControls ) await currentEmulator.restoreControls();
            if( currentEmulator.historyDone ) await Promise.race([currentEmulator.historyDone, sleep(3000)]);
            await ensureProperResolution();
        }
        else if( currentSystem == MEDIA ) {
            let errorMessage = await closeRemoteMedia(keepMediaPlayer);
            if( errorMessage ) return Promise.resolve(errorMessage);
        }
        else if( browsePage && !browsePage.isClosed() ) {
            await closeBrowseTabs(); // this will call blankCurrentGame unlike for media and non-browser games
        }
        players.playing = undefined;
        currentEmulator = null;
        tvSessionId = null;
        currentGame = null;
        currentParentsString = null;
        currentSystem = null;
        currentGameStart = null;
        needToRefocusGame = false;
        await stopUpdatePlaytime();
        await syncMenuInput();
        updateTwitchStream();
        await disableQuitMotionDetectGameOnIdle();

        await menuPage.bringToFront(); // for pip
        await syncPipWindow();
        return Promise.resolve(false);
    }
    else {
        return Promise.resolve(ERROR_MESSAGES.noRunningGame);
    }
}

/**
 * Blank all the values from the current game.
 * This is typically called when a game is quit NOT through GuyStation.
 * (although it is called when a browser game is quit through GuyStation).
 * @returns {Promise} A promise containing false.
 */
async function blankCurrentGame() {
    stopLaunchCover();
    stopFullscreenChecks();
    if( currentEmulator && currentEmulator.speed ) currentEmulator.speed.stop();

    currentGame = null;
    currentSystem = null;
    currentParentsString = null;
    players.playing = undefined;
    currentEmulator = null;
    tvSessionId = null;
    currentGameStart = null;
    needToRefocusGame = false;
    await stopUpdatePlaytime();
    await syncMenuInput();

    await disableQuitMotionDetectGameOnIdle();
    updateTwitchStream();
    await ensureProperResolution(); // need this here in case we quit the game without calling quitGame
    // A native window can close without a /quit request to refresh the menu.
    if( !currentEmulator ) await getData();
    if( pipWindowParent && await menuPageIsActive() ) await syncPipWindow();
    return Promise.resolve(false);
}

function recordPlaytime(system, game, parents, start, end, player) {
    return updateGameMetaData(system, game, parents, metadata => {
        const sessions = metadata.sessions || [];
        const update = { sessions };
        // Preserve legacy history before playtime advances. A playlist track, internal
        // refocus, or failed startup can create a session without a successful item launch.
        if( !Number.isFinite(metadata.lastLaunched) ) {
            update.lastLaunched = getTotalPlaytime(metadata).mostRecentPlaytime;
        }
        const session = sessions.find(entry => Array.isArray(entry) && entry[0] === start);
        if( session ) session[1] = Math.max(session[1] || start, start, end);
        else sessions.push([start, Math.max(start, end)]);
        return update;
    }, player).catch(err => console.error("Could not save playtime for", system, game, err));
}

function startUpdatePlaytime() {
    const previous = stopUpdatePlaytime();
    if( !currentEmulator || !currentSystem || !currentGame ) return previous;
    const system = currentSystem, game = currentGame, start = currentGameStart;
    const parents = currentParentsString.split(SEPARATOR).filter(Boolean);
    const player = players.playing ? players.playing.player : players.current;
    const record = () => recordPlaytime(system, game, parents, start, Date.now(), player);
    recordCurrentPlaytime = record;
    currentPlaytimeInterval = setInterval(record, UPDATE_PLAYTIME_INTERVAL);
    return record();
}

/**
 * Stop updating the playtime.
 */
function stopUpdatePlaytime() {
    clearInterval( currentPlaytimeInterval );
    const record = recordCurrentPlaytime;
    recordCurrentPlaytime = null;
    if( record ) return record();
}

/**
 * Update the watch position
 * @param {string} system - The system of the game to see if it's being played.
 * @param {string} game - The game to check if it's being played.
 * @param {Array<string>} parents - An array of parent folders for a game.
 * @param {number} seconds the current watch seconds.
 * @returns {Promise<(boolean|string)>} A promise containing an error message if there is one, otherwise false.
 */
async function updateWatchPosition( system, game, parents, seconds, view ) {
    let isInvalid = isInvalidGame( system, game, parents, view && view.systems );
    if( isInvalid ) {
        return Promise.resolve(isInvalid);
    }
    if( system !== MEDIA ) return Promise.resolve(ERROR_MESSAGES.watchTimeMedia)
    if( !parseInt(seconds) ) return Promise.resolve(ERROR_MESSAGES.invalidSeconds);

    let updateObj = { seconds };
    await updateGameMetaData( system, game, parents, updateObj, view && view.player );
    return Promise.resolve(false);
}

/**
 * Update the track position
 * @param {string} system - The system of the game to see if it's being played.
 * @param {string} game - The game to check if it's being played.
 * @param {Array<string>} parents - An array of parent folders for a game.
 * @param {number} track the current track.
 * @returns {Promise<(boolean|string)>} A promise containing an error message if there is one, otherwise false.
 */
async function updateTrackPosition( system, game, parents, track, view ) {
    let isInvalid = isInvalidGame( system, game, parents, view && view.systems );
    if( isInvalid ) {
        return Promise.resolve(isInvalid);
    }
    if( system !== MEDIA ) return Promise.resolve(ERROR_MESSAGES.watchTimeMedia);
    if( !parseInt(track) && parseInt(track) !== 0 ) return Promise.resolve(ERROR_MESSAGES.invalidTrack);
    let gameDictEntry = getGameDictEntry(system, game, parents, view && view.systems);
    if( !gameDictEntry || !gameDictEntry.isPlaylist ) return Promise.resolve(ERROR_MESSAGES.playlistTrack);

    let updateObj = { track };
    await updateGameMetaData( system, game, parents, updateObj, view && view.player );
    return Promise.resolve(false);
}

/**
 * Check if a game is currently being played.
 * @param {string} system - The system of the game to see if it's being played.
 * @param {string} game - The game to check if it's being played.
 * @param {Array<string>} parents - An array of parent folders for a game.
 * @returns {boolean} True if the game is being played; false if it is not.
 */
function isBeingPlayed(system, game, parents) {
    return (currentSystem == system && currentGame == game && parents.join(SEPARATOR) == currentParentsString && currentEmulator);
}

// Track one TV session across Home/Resume, even for Browser and Media where
// currentEmulator is a boolean. Never expose a title hidden by this profile.
function runningTVGame(view) {
    const catalog = view ? view.systems : systemsDict;
    if( !currentEmulator || !currentSystem || !catalog[currentSystem] ) return null;
    const parents = currentParentsString ? currentParentsString.split(SEPARATOR) : [];
    let game = currentGame;
    if( game && currentSystem === MEDIA && parents.length ) {
        const parent = getGameDictEntry(currentSystem, parents[parents.length - 1], parents.slice(0, -1), catalog);
        if( parent && parent.isPlaylist ) game = parents.pop();
    }
    const entry = game && getGameDictEntry(currentSystem, game, parents, catalog);
    if( game && !entry ) return null;
    if( !tvSessionId ) tvSessionId = randomBytes(16).toString("hex");
    return {system: currentSystem, game, parents, title: entry && entry.title,
        tvSessionId, paused: currentGameStart === null && currentEmulator.menuRequested !== false};
}

function changedTVSession(request) {
    const current = runningTVGame(request.view);
    const {tvSessionId, system, game, parents} = request.body;
    if( !current || current.tvSessionId !== tvSessionId || (request.path !== "/quit" &&
        (system !== current.system || game !== current.game || JSON.stringify(parents) !== JSON.stringify(current.parents))) ) {
        return "The game on GuyStation changed. Check Running Management.";
    }
    return false;
}

function manualQuitConflict({system, game, parents = [], previousMediaTrack}, view) {
    const unavailable = shadowLaunch.conflict(system);
    if( unavailable ) return unavailable;
    if( !Array.isArray(parents) ) return ERROR_MESSAGES.invalidParents;
    if( !currentEmulator || isBeingPlayed(system, game, parents) ) return false;
    if( system === MEDIA ) {
        if( previousMediaTrack && isBeingPlayed(system, previousMediaTrack, parents) ) return false;
        // Opening the active playlist resumes its current track.
        const playlist = getGameDictEntry(system, game, parents, view && view.systems);
        if( playlist && playlist.isPlaylist && playlist.games[currentGame] &&
            isBeingPlayed(system, currentGame, parents.concat(game)) ) return false;
    }
    return ERROR_MESSAGES.gameBeingPlayed;
}

/**
 * Check if anything within a folder (not playlist) is being played.
 * @param {string} system - The system of the game to see if it's being played.
 * @param {string} game - The game to check if it's being played.
 * @param {Array<string>} parents - An array of parent folders for a game.
 * @returns {boolean} True if the game is being played; false if it is not.
 */
function isBeingPlayedRecursive(system, folder, parents) {
    let curGameDictEntry = getGameDictEntry(system, folder, parents);
    for( let game of Object.keys(curGameDictEntry.games) ) {
        let gameDict = curGameDictEntry.games[game];
        let curParents = parents.slice(0);
        curParents.push(folder);
        if( !gameDict.isFolder ) {
            if ( isBeingPlayed(system, gameDict.game, curParents) ) return true;
        }
        else {
            if (isBeingPlayedRecursive(system, game, curParents)) return true;
        }
    }
    return false;
}

async function handleSaveHistory(request, response, restore, view = request.view) {
    const {system, game, parents, save, version} = request.body;
    const catalog = view ? view.systems : systemsDict;
    const valid = part => typeof part === "string" && part && part !== "." && part !== ".." && !/[\/\0]/.test(part);
    const fail = message => writeActionResponse(request, response, message);
    if( !Array.isArray(parents) || ![system, game, save, ...parents].every(valid) ||
        save === CURRENT_SAVE_DIR || [BROWSER, MEDIA, SYSTEM_PC, SYSTEM_DOS, "steam"].includes(system) ||
        !Object.prototype.hasOwnProperty.call(catalog, system) || catalog[system].readOnly ) {
        return fail(ERROR_MESSAGES.saveDoesNotExist);
    }
    const entry = getGameDictEntry(system, game, parents, catalog);
    if( !entry || entry.isFolder || entry.isPlaylist || !entry.saves ||
        !Object.prototype.hasOwnProperty.call(entry.saves, save) ) return fail(ERROR_MESSAGES.saveDoesNotExist);
    if( restore ) {
        if( requestLocked || pendingGameLaunches ) return writeLockedResponse(request, response);
        if( isBeingPlayed(system, game, parents) || shadowLaunch.protects(system, game, parents) ) {
            return fail(ERROR_MESSAGES.gameBeingPlayed);
        }
        requestLocked = true;
    }
    try {
        const slot = generateSaveDir(system, game, save, parents, view);
        const relative = path.relative(SYSTEMS_DIR_FULL, slot);
        if( relative.startsWith(".." + path.sep) ||
            await fsExtra.realpath(slot) !== path.join(await fsExtra.realpath(SYSTEMS_DIR_FULL), relative) ) {
            return fail(ERROR_MESSAGES.saveDoesNotExist);
        }
        if( !restore ) {
            const versions = await saveHistory.list(slot);
            return writeActionResponse(request, response, false, {versions});
        }
        await saveHistory.restore(slot, version);
        writeActionResponse(request, response, false);
    } catch(err) {
        console.warn("Save history:", err.message);
        fail(restore ? "Could not restore this version. Check the save history and try again." : "Could not read save history.");
    } finally {
        if( restore ) requestLocked = false;
    }
}

/**
 * Get the current save for a game.
 * @param {string} system - The system the game is for.
 * @param {string} game - The game to get the current save for.
 * @param {Array<string>} parents - An array of parent folders for a game.
 * @returns {Promise<(boolean|string)>} A promise containing the name of the current save or false if the save couldn't be fetched.
 */
async function getCurrentSave(system, game, parents, currentSaveDir = generateSaveDir(system, game, CURRENT_SAVE_DIR, parents)) {

    try {
        let readLink = await fsExtra.readlink( currentSaveDir );
        if( !(await fsExtra.exists(currentSaveDir)) ) {
            return Promise.resolve(false);
        }
        return Promise.resolve(path.basename( readLink ));
    }
    catch( err ) {
        return Promise.resolve(false);
    }

}

/**
 * Create a new save.
 * @param {string} system - The system the game is on.
 * @param {string} game - The game to create a save for.
 * @param {string} save - The name of the new save.
 * @param {boolean} force - Skip error check.
 * @param {Array<string>} [parents] - An array of parent folders for a game.
 * @returns {Promise<(boolean|string)>} A promise containing an error message if there was an error, otherwise false.
 */
async function newSave(system, game, save, force, parents=[], view) {

    if( !force ) {
        // Error check
        var invalidName = isInvalidName( save );
        if( invalidName ) return Promise.resolve(invalidName);
        // Make sure the game is valid
        let isInvalid = isInvalidGame( system, game, parents, view && view.systems );
        if( isInvalid ) return Promise.resolve(isInvalid);
        // This name is reserved (current)
        if( save == CURRENT_SAVE_DIR ) {
            return Promise.resolve(ERROR_MESSAGES.usingReservedSaveName);
        }
        // Make sure the name is not already being used
        if( getGameDictEntry(system, game, parents, view && view.systems).saves[save] ) {
            return Promise.resolve(ERROR_MESSAGES.saveAlreadyExists);
        }
        // Make sure there is a save
        if( !save ) return Promise.resolve(ERROR_MESSAGES.saveNameRequired);
    }

    // Create a new save directory
    const mkdir = force ? fsExtra.ensureDir : fsExtra.mkdir;
    await mkdir( generateSaveDir( system, game, save, parents, view ) );
    // Create the screenshots directory for the save
    // Since we don't want spoilers for other saves, keep screenshots save specific
    await mkdir( generateScreenshotsDir( system, game, save, parents, view ) );

    return Promise.resolve(false);
}

/**
 * Update a save.
 * This function only allows a name to be updated. A save can't be transferred inter-game.
 * @param {string} system - The system the game is on.
 * @param {string} game - The game to create a save for.
 * @param {Array<string>} [parents] - An array of parent folders for a game.
 * @param {string} oldSave - The name of the old save.
 * @param {string} save - The new name of the save.
 * @returns {Promise<(boolean|string)>} A promise containing an error message if there was an error, otherwise false.
 */
async function updateSave(system, game, parents=[], oldSave, save, view) {

    // Everything the same is a no-op like updateGame
    if( save == oldSave ) return Promise.resolve(false);

    // Error check
    var invalidName = isInvalidName( save );
    if( invalidName ) return Promise.resolve(invalidName);
    // Make sure the game is valid
    let isInvalid = isInvalidGame( system, game, parents, view && view.systems );
    if( isInvalid ) return Promise.resolve(isInvalid);
    if( isBeingPlayed(system, game, parents) ) return ERROR_MESSAGES.gameBeingPlayed;
    // This name is reserved (current)
    if( save == CURRENT_SAVE_DIR ) {
        return Promise.resolve(ERROR_MESSAGES.usingReservedSaveName);
    }
    // Make sure the name is not already being used
    if( getGameDictEntry(system, game, parents, view && view.systems).saves[save] ) {
        return Promise.resolve(ERROR_MESSAGES.saveAlreadyExists);
    }
    // Make sure there is a save
    if( !save ) return Promise.resolve(ERROR_MESSAGES.saveNameRequired);
    // Make sure the old save exists
    if( !getGameDictEntry(system, game, parents, view && view.systems).saves[oldSave] ) {
        return Promise.resolve(ERROR_MESSAGES.saveDoesNotExist);
    }

    // update the symlinks
    let currentSave = await getCurrentSave( system, game, parents, generateSaveDir(system, game, CURRENT_SAVE_DIR, parents, view) );

    // move the save directory
    let oldSaveDir = generateSaveDir( system, game, oldSave, parents, view );
    let saveDir = generateSaveDir( system, game, save, parents, view );
    await fsExtra.move( oldSaveDir, saveDir );
    try {
        await saveHistory.rename(oldSaveDir, saveDir);
    } catch(err) {
        await fsExtra.move(saveDir, oldSaveDir);
        throw err;
    }

    if( currentSave == oldSave ) {
        // force is true since gamedict hasn't been updated
        await changeSave( system, game, save, true, parents, view );
    }

    return Promise.resolve(false);
}

/**
 * Switch the current save.
 * @param {string} system - The system the game is on.
 * @param {string} game - The game to change saves for.
 * @param {string} save - The name of the save.
 * @param {boolean} force - Skip error check.
 * @param {Array<string>} [parents] - An array of parent folders for a game.
 * @returns {Promise<(boolean|string)>} A promise containing an error message if there was an error, otherwise false.
 */
async function changeSave(system, game, save, force, parents=[], view) {

    if( !force ) {
        // Error check
        var invalidName = isInvalidName( save );
        if( invalidName ) return Promise.resolve(invalidName);
        // Make sure the game is valid
        let isInvalid = isInvalidGame( system, game, parents, view && view.systems );
        if( isInvalid ) return Promise.resolve(isInvalid);
        // Can't change the save of a playing game
        if( isBeingPlayed( system, game, parents ) ) {
            return Promise.resolve(ERROR_MESSAGES.gameBeingPlayed);
        }
        // We need the save file to exist
        if( !getGameDictEntry(system, game, parents, view && view.systems).saves[save] ) {
            return Promise.resolve(ERROR_MESSAGES.saveDoesNotExist);
        }
        if( getGameDictEntry(system, game, parents, view && view.systems).currentSave == save ) {
            return Promise.resolve(ERROR_MESSAGES.saveAlreadySelected);
        }
    }

    let currentSaveDir = generateSaveDir( system, game, CURRENT_SAVE_DIR, parents, view );
    await selectSaveLink(currentSaveDir, save);

    return Promise.resolve(false);
}

/**
 * Delete a save.
 * @param {string} system - The name of the system.
 * @param {string} game - The name of the game.
 * @param {string} save - The name of the save.
 * @param {Array<string>} [parents] - An array of parent folders for a game.
 * @returns {Promise<(boolean|string)>} - A promise containing an error message if there was an error, otherwise false.
 */
async function deleteSave(system, game, save, parents=[], view) {

    // Error check
    var invalidName = isInvalidName( save );
    if( invalidName ) return Promise.resolve(invalidName);
    // Make sure the game is valid
    let isInvalid = isInvalidGame( system, game, parents, view && view.systems );
    if( isInvalid ) return Promise.resolve(isInvalid);
    // Can't change the save of a playing game
    if( isBeingPlayed( system, game, parents ) ) {
        return Promise.resolve(ERROR_MESSAGES.gameBeingPlayed);
    }
    // We need the save file to exist
    if( !getGameDictEntry(system, game, parents, view && view.systems).saves[save] ) {
        return Promise.resolve(ERROR_MESSAGES.saveDoesNotExist);
    }

    let savesDir = generateSavesDir( system, game, parents, view );
    let saveDir = generateSaveDir( system, game, save, parents, view );

    // Delete the save
    await fsExtra.remove( saveDir );
    await saveHistory.remove(saveDir);
        
    // Check if the symbolic link is now broken
    let currentSave = await getCurrentSave( system, game, parents, generateSaveDir(system, game, CURRENT_SAVE_DIR, parents, view) );
    if( !currentSave ) {

        // If it is, try to switch to the default directory
        let defaultSaveDir = generateSaveDir( system, game, DEFAULT_SAVE_DIR, parents, view );
        if( await fsExtra.exists( defaultSaveDir ) ) {
            await changeSave( system, game, DEFAULT_SAVE_DIR, null, parents, view );
        }
        // If the default directory does not exist, try to switch to any other save
        else {
            let currentSaves = (await fsExtra.readdir(savesDir, {withFileTypes: true})).filter(file => file.isDirectory()).map(dir => dir.name);
            if( currentSaves.length ) {
                await changeSave( system, game, currentSaves[0], null, parents, view );
            }
            // Otherwise, create the default directory and switch to that save
            else {
                // force is true, since we know there is no other directory and we know we want to make the save
                await newSave( system, game, DEFAULT_SAVE_DIR, true, parents, view );
                await changeSave( system, game, DEFAULT_SAVE_DIR, true, parents, view );
            }
        }
        
    }

    return Promise.resolve(false);
}

/**
 * Add a game.
 * @param {string} system - The system to add the game on.
 * @param {string} game - The game name to add.
 * @param {(object|string)} [file] - The file object (from upload) or a url path.
 * @param {Array<string>} [parents] - An array of parent folders for a game.
 * @param {boolean} [isFolder] - True if we are actually making a folder.
 * @param {boolean} [isPlaylist] - True if the game is a playlist (will function similarly to a folder).
 * @param {Array<Array<string>>} [playlistItems] - The items in the playlist.
 * @param {boolean} [isSymlink] - True if the game is a symlink to another game.
 * @param {Object} [symlink] - Information about the symlink.
 * @param {string} [symlink.system] - The system the game this will symlink to is on.
 * @param {string} [symlink.game] - The game this will symlink to.
 * @param {Array<string>} [symlink.parents] - The parents of the game this will symlink to.
 * @param {boolean} [force] - True if the symlink validity check should be skipped.
 * @returns {Promise<(boolean|string)>} A promise containing an error message if there was an error, false if there was not.
 */
async function addGame( system, game, file, parents=[], isFolder, isPlaylist, playlistItems, isSymlink, symlink, force ) {

    // Error check
    // Make sure the game is valid
    if( !force ) {
        if( !systemsDict[system] ) return Promise.resolve(ERROR_MESSAGES.noSystem);
        if( getGameDictEntry(system, game, parents) ) return Promise.resolve(ERROR_MESSAGES.gameAlreadyExists);
        if( !isSymlink && parents.length && !getGameDictEntry(system, parents[parents.length-1], parents.slice(0, parents.length-1) ) ) return Promise.resolve(ERROR_MESSAGES.invalidParents);
        if( !game ) return Promise.resolve(ERROR_MESSAGES.gameNameRequired);
        var invalidName = isInvalidName( game );
        if( invalidName ) return Promise.resolve(invalidName);
        if( (!file || (typeof file != STRING_TYPE && (!file.path || !file.originalname))) && !isFolder && !isPlaylist && !isSymlink ) return Promise.resolve(ERROR_MESSAGES.romFileRequired);
        if( typeof file === STRING_TYPE && file.match(/^\//) && !(await fsExtra.exists(file)) ) return Promise.resolve(ERROR_MESSAGES.invalidFilepath);
        if( isPlaylist && system != MEDIA ) return Promise.resolve(ERROR_MESSAGES.playlistsOnlyForMedia);
        if( (!playlistItems || !playlistItems.length) && isPlaylist ) return Promise.resolve(ERROR_MESSAGES.playlistItemsRequired);
        if( isPlaylist ) {
            let playlistItemsError = errorCheckValidPlaylistItems( playlistItems );
            if( playlistItemsError ) return Promise.resolve(playlistItemsError);
        }
        if( isSymlink && !getGameDictEntry(symlink.system, symlink.game, symlink.parents)) return Promise.resolve(ERROR_MESSAGES.invalidSymlink);
    }

    // This is the function to run once we are done and have the rom.
    let runWhenDone = async function() {
        // Update the data (this will take care of making all the necessary directories for the game as well as updating the data)
        if( !force ) await getData();

        if( !isFolder && !isPlaylist && !isSymlink ) {
            // Do this AFTER running get data, so we know we are all set with the save directories
            await updateNandSymlinks(system, game, null, parents);
        }
    };

    // Make the directory for the game
    if( !isSymlink ) {
        let gameDir = generateGameDir( system, game, parents );
        await fsExtra.mkdir( gameDir );

        // regular game
        if( !isFolder && !isPlaylist ) {

            let errorMessage;
            // browser, we just append the siteUrl to the metadata.json
            if(isBrowserOrClone(system)) {
                if( typeof file == STRING_TYPE )
                    await fsExtra.writeFile(generateGameMetaDataLocation(system, game, parents), JSON.stringify({"siteUrl": file}));
                else {
                    try {
                        let uploadedContent = await fsExtra.readFile(file.path);
                        let uploadedJson = JSON.parse(uploadedContent);
                        if( !uploadedJson.siteUrl ) errorMessage = ERROR_MESSAGES.siteUrlRequired;
                        await fsExtra.writeFile(generateGameMetaDataLocation(system, game, parents), uploadedContent);
                    }
                    // invalid JSON file
                    catch(err) {
                        errorMessage = ERROR_MESSAGES.invalidSiteJson;
                    }
                }
            }
            else {
                // Move the rom into the directory
                // We don't need a promise for this one
                // and the async failure has a different behavior than the sync one
                // Async, we'll just note the ROM download failed to the user as opposed to deleting the game
                // immediately.
                if( typeof file == STRING_TYPE && file.match(/^\//) ) await fsExtra.writeFile(generateGameMetaDataLocation(system, game, parents), JSON.stringify({"rom": file}));
                else if( typeof file == STRING_TYPE ) errorMessage = await downloadRom( file, system, game, parents, runWhenDone );
                else errorMessage = await saveUploadedRom( file, system, game, parents );
            }
            if( errorMessage ) {
                // Delete the game directory
                await fsExtra.remove( gameDir );
                // Return the error message
                return Promise.resolve(errorMessage);
            }
        }
        else if( isPlaylist ) {
            await addSymlinksToPlaylist( system, game, parents, playlistItems );
        }
    }
    else if( isSymlink ) {
        // create the symlink
        await fsExtra.symlink( generateGameDir( symlink.system, symlink.game, symlink.parents ), generateGameDir( system, game, parents ), 'dir' );
    }

    // Update the data (this will take care of making all the necessary directories for the game as well as updating the data)
    // browser uses strings, but it doesn't perform a download
    if( typeof file != STRING_TYPE || isBrowserOrClone(system) || file.match(/^\//) ) await runWhenDone();
    else if( !force ) await getData(); // Run get data now, so we can have an updated gamesDict even if we haven't finished downloading yet

    return Promise.resolve(false);
}

/**
 * Check if playlist items are valid.
 * @param {Array<Array<string>>} playlistItems - The items in the playlist.
 * @returns {(boolean|string)} An error message if there was an error, otherwise false.
 */
function errorCheckValidPlaylistItems( playlistItems ) {
    for( let playlistItem of playlistItems ) {
        if( !playlistItem.length ) {
            return ERROR_MESSAGES.invalidPlaylistItem;
        }
        let gameDictEntry = getGameDictEntry( MEDIA, playlistItem[playlistItem.length-1], playlistItem.slice(0, playlistItem.length-1));
        if( !gameDictEntry ) {
            return ERROR_MESSAGES.invalidPlaylistItem;
        }
        if( gameDictEntry.isFolder ) {
            return ERROR_MESSAGES.addFolderToPlaylist;
        }
        if( gameDictEntry.isPlaylist ) {
            return ERROR_MESSAGES.addPlaylistToPlaylist;
        }
    }
    return false;
}

/**
 * Add symlinks (tracks) to a playlist.
 * @param {string} system - The system for the playlist.
 * @param {string} game - The name of the playlist.
 * @param {Array<string>} parents - The parents of the playlist.
 * @param {Array<Array<string>} playlistItems - The items in the playlist.
 * @returns {Promise<boolean>} - False
 */
async function addSymlinksToPlaylist( system, game, parents, playlistItems ) {
    let parentsOfSymlinks = parents.slice(0);
    parentsOfSymlinks.push(game); // there is no check for parents existence in the gameDict addGame
    let indexPrefix = "0".repeat(playlistItems.length); // this will preserve order
    for( let playlistItem of playlistItems ) {
        // The name is the order, plus the seperator, plus the items path (parents + game) joined by the separator
        let symlinkName =  indexPrefix + PLAYLIST_SEPERATOR + playlistItem.join(PLAYLIST_SEPERATOR);
        await addGame( system, symlinkName, null, parentsOfSymlinks, false, false, null, true, {
            system: system,
            game: playlistItem[playlistItem.length-1],
            parents: playlistItem.slice(0, playlistItem.length-1)
        }, true );
        indexPrefix = indexPrefix.slice(0, -1);
    }
    // Make note that it is a playlist
    await updateGameMetaData( system, game, parents, { isPlaylist: true } );
    return Promise.resolve(false);
}

/**
 * Delete playlist symlinks.
 * @param {string} system - The system for the playlist.
 * @param {string} game - The name of the playlist.
 * @param {Array<string>} parents - The parents of the playlist.
 * @returns {Promise<boolean>} - False
 */
async function deletePlaylistSymlinks( system, game, parents ) {
    let playlist = getGameDictEntry( system, game, parents );
    let parentsOfSymlinks = parents.slice(0);
    parentsOfSymlinks.push(game);
    for( let game of Object.keys(playlist.games) ) {
        await deleteGame( system, game, parentsOfSymlinks, true );
    }
    return Promise.resolve(false);
}

/**
 * Get all the symlinks to an item.
 * Calls itself recursively.
 * @param {string} system - The system the item is on (media).
 * @param {string} game - The name of the item.
 * @param {Array<string>} [parents] - The parents of the item.
 * @param {Array<string>} curGames - The current list of games (e.g. systemsDict[system].games) in the search.
 * @param {Array<string>} [curParents] - The current parents in the search.
 * @param {Array<Object>} [gameDictEntries] - An array that will be populated with the gameDictEntries and ultimately returned.
 * @returns {Array<Object>} An array of gameDictEntries that are the symlinks to the item - these are special and will have their own .parents defined.
 */
function getAllSymlinksToItem( system, game, parents=[], curGames=[], curParents=[], gameDictEntries=[] ) {
    for( let curGame of Object.keys(curGames) ) {
        let curGameDictEntry = curGames[curGame];
        if( curGameDictEntry.isFolder ) {
            let tempCurParents = curParents.slice(0);
            tempCurParents.push(curGame);
            getAllSymlinksToItem( system, game, parents, curGameDictEntry.games, tempCurParents, gameDictEntries );
        }
        // found a playlist, check for matches
        else if( curGameDictEntry.isPlaylist ) {
            for( let curTrack of Object.keys(curGameDictEntry.games) ) {
                let curTrackEntry = curGameDictEntry.games[curTrack];
                // see if the track is a symlink to the item
                let curTrackPath = curTrackEntry.game.split(PLAYLIST_SEPERATOR);
                curTrackPath.shift();
                let gamePath = parents.slice(0);
                gamePath.push(game);
                // We assume they are the same system
                if( JSON.stringify(gamePath) == JSON.stringify(curTrackPath) ) {
                    let curTrackEntryCopy = JSON.parse(JSON.stringify(curTrackEntry) );
                    let tempCurParents = curParents.slice(0);
                    tempCurParents.push(curGame);
                    curTrackEntryCopy.parents = tempCurParents;
                    gameDictEntries.push( curTrackEntryCopy );
                }
            }
        }
    }
    
    return gameDictEntries;
}

/**
 * Get the NAND save path for a game on a system that requires a specific structure.
 * @param {string} system - The system the game is on.
 * @param {string} game - The name of the game.
 * @param {Array<string>} [parents] - An array of parent folders for a game.
 * @returns {Promise<string>} A promise containing the path or an empty string if there is none.
 */
async function getNandPath( system, game, parents, view ) {
    const catalog = view ? view.systems : systemsDict;
    if( catalog[system].nandPathCommand ) {
        let nandPathCommand = catalog[system].nandPathCommand.replace(NAND_ROM_FILE_PLACEHOLDER, generateRomLocation( system, game, getGameDictEntry(system, game, parents, catalog).rom, parents ).replace("'", "'\"'\"'"));
        let nandSavePath = (await execPromise(nandPathCommand)).toString().replace("\n","");
        if( catalog[system].badNandPath && nandSavePath === catalog[system].badNandPath ) return "";
        return Promise.resolve(nandSavePath);
    }
    return Promise.resolve("");
}

/**
 * Update the save symlinks to the NAND folders for systems that need a specific file structure in place for saves.
 * Some systems like the Wii and 3DS require a specific file structure for saves
 * as such, we have to make a symlink from that directory to the current directory in systems
 * On add game, we'll look to see if the title currently has any save data in it, and copy it if it does
 * When we update a game, if the name is changed, the current symlink will break and will have to be updated
 * When we update a game, if the rom is changed, the save path is changed, and we'll want to do what we do on create
 *      except we'll want to place what we have currently in the directory of the old rom and remove any symlink
 * @param {string} system - The system the game is on
 * @param {string} game - The name of the game
 * @param {string} [oldRomNandPath] - The old Nand path of the ROM.
 * @param {Array<string>} parents - Wn array of parent folders for a game
 * @param {Function} [relaunch] - The function to call to relaunch the game.
 * @returns {Promise} Contains false.
 */
async function updateNandSymlinks( system, game, oldRomNandPath, parents, relaunch, view ) {
    const catalog = view ? view.systems : systemsDict;
    // Make sure this is a system with the special file structure needed
    if( catalog[system].nandPathCommand ) {
        let nandSavePath = await getNandPath( system, game, parents, view );
        if( !nandSavePath ) return;
        let currentSaveDir = generateSaveDir( system, game, CURRENT_SAVE_DIR, parents, view );

        // If the rom file has changed, we want to leave behind our current save data in the old rom location
        // because it will not work with the new rom. To do this, we'll have to remove the old symlink, make a directory,
        // and move the current save's contents
        if( oldRomNandPath && (await fsExtra.exists(oldRomNandPath)) ) {
            // The oldRom path will be a symlink that may or may not be broken (depending on if the name changed)
            try {
                await fsExtra.unlink(oldRomNandPath);
            }
            catch(err) { /*I don't know why it wouldn't be a symlink, but they could have been messing with the files*/}
            // Make a directory
            try {
                await fsExtra.mkdir(oldRomNandPath);
            }
            catch(err) {/*should be ok*/}
            let currentSaveDirContents = await fsExtra.readdir(currentSaveDir);
            // Place the current save contents in the old rom's directory, and we should have no save content
            // in our guystation save directory now
            for( let currentFile of currentSaveDirContents ) {
                if( currentFile != SCREENSHOTS_DIR && currentFile != NAND_TMP_DIR ) {
                    await fsExtra.move( currentSaveDir + SEPARATOR + currentFile, nandSavePath + SEPARATOR + currentFile );
                }
            }
        }

        let isSymbolicLink = false;
        try {
            let lstat = await fsExtra.lstat(nandSavePath);
            isSymbolicLink = lstat.isSymbolicLink();
        }
        catch(err) {/*ok*/}
        // If there is an existing save for the new rom
        if( (await fsExtra.exists(nandSavePath)) || isSymbolicLink ) {
            // check if it is a symlink
            // this would be the case if we updated the game name only and we're looking at the same directory
            // no need to try to copy files (from what is now a broken link)
            if( !isSymbolicLink ) {
                // We found some current contents in an actual directory (add game or rom file changed)
                // Move the contents of the directory to our new directory
                // Basically, there was a non-guystation save for the game
                let currentFiles = await fsExtra.readdir(nandSavePath);
                for(let currentFile of currentFiles) {
                    await fsExtra.move( nandSavePath + SEPARATOR + currentFile, currentSaveDir + SEPARATOR + currentFile );
                }
                // Delete the current directory, we'll add a symlink
                await fsExtra.remove( nandSavePath );
            }
            else {
                // Unlink the old broken symlink
                // There is a case where the link might not be broken
                // If we are adding/updating a new game with a rom we already have.
                // This is kind of silly to do, but it this is the case, we'll basically
                // just be taking over the game with the rom and getting rid of the existing symlinks.
                // The data will be safe in their guystation directories.
                // We can't have two guystation games linked to the same game in the NAND structure, so
                // the user will have to deal with that manually.
                // The link would also be broken if we are readding a game we once broke if we didn't take care
                // of that in deleteGame
                // This will also occur when we have to update symlinks for systems like the PSP
                // in which there is no per-game directory, so we have to update the savedata directory
                // whenever we change games. The savedata directory will be a symlink from one game and then
                // it will be replaced by another game.
                await fsExtra.unlink( nandSavePath );
            }
        }
        // Make the necessary directories to set up nandSavePath
        // try /home, /home/james, /home/james/.local, etc.
        let nandSavePathParts = nandSavePath.split(SEPARATOR);
        let madeDir = false;
        for( let i=2; i<nandSavePathParts.length; i++ ) {
            let currentParts = [];
            for( let j=0; j<i; j++ ) {
                currentParts.push( nandSavePathParts[j] );
            }
            let path = currentParts.join(SEPARATOR);

            // make the directory if it does not exist
            if( path && !(await fsExtra.exists(path)) ) {
                await fsExtra.mkdir(path);
                madeDir = true;
            }
        }
        // Now, create the symlink
        // With Wii, there is a limited NAND memory size. We can't symlink the screenshots directory as that gets us too big.
        let linkSaveDir = currentSaveDir, wiiSave;
        if( system == SYSTEM_WII ) {
            const entry = getGameDictEntry(system, game, parents, catalog);
            wiiSave = await saveHistory.prepareWii(generateSavesDir(system, game, parents, view),
                entry && entry.currentSave, path.join(WORKING_DIR, SYSTEMS_TMP_DIR));
            linkSaveDir = wiiSave.folder;
        }
        await fsExtra.symlink( linkSaveDir, nandSavePath, 'dir');

        // A game first saved in Shadow Launch already has a formatted archive.
        // Restore its format on the TV before Citra gets a chance to recreate it.
        if( system === SYSTEM_3DS && await restoreCitraMetadata(currentSaveDir, nandSavePath) ) return {nandSavePath};

        if( relaunch && sambaOn && madeDir && ( system == SYSTEM_3DS || system == SYSTEM_WII ) ) {
            // this is the first time launching the game on samba mode.
            // the emulator will create a new .metadata file (3ds, dolphin)
            // and in doing so, it will delete the save file
            // as such, we need to watch for this file, and if it exists, copy back
            // the original save file and restart.
            let monitorFolder = nandSavePath.split(SEPARATOR);
            monitorFolder.pop();
            monitorFolder = monitorFolder.join(SEPARATOR);
            let startingLength = (await fsExtra.readdir(monitorFolder)).length;
            const realSaveDir = wiiSave ? wiiSave.slot : await fsExtra.realpath(currentSaveDir);
            const backup = await fsExtra.mkdtemp(path.join(os.tmpdir(), "guystation-nand-"));
            try {
                await fsExtra.copy(realSaveDir, backup, {
                    filter: source => source !== path.join(realSaveDir, SCREENSHOTS_DIR)
                });
            } catch(err) {
                await fsExtra.remove(backup);
                throw err;
            }
            const promise = (async () => {
                try {
                    for( let tries = 0; tries <= SAMBA_SAVE_NAND_TRIES; tries++ ) {
                        if( (await fsExtra.readdir(monitorFolder)).length !== startingLength ) {
                            await quitGame();
                            await fsExtra.copy(backup, realSaveDir);
                            await relaunch();
                            break;
                        }
                        if( tries < SAMBA_SAVE_NAND_TRIES ) await sleep(SAMBA_SAVE_NAND_TIME);
                    }
                    await fsExtra.remove(backup);
                } catch(err) {
                    console.warn("Could not finish NAND recovery. Retained backup at", backup, err.message);
                }
                return false;
            })();
            return {promise, wiiSave, nandSavePath};
        }
        if( wiiSave ) return {wiiSave};
        if( system === SYSTEM_3DS ) return {nandSavePath};
    }

    return Promise.resolve(false);
}

/**
 * Save an uploaded file.
 * @param {Object} file - A file object from the upload.
 * @param {string} system - The system the game is on.
 * @param {string} game - The game the ROM is for.
 * @param {Array<string>} parents - An array of parent folders for a game.
 * @param {string} destinationSystem - Choose the new format before moving an updated game.
 * @returns {Promise<(boolean|string)>} An error message if there was an error, false if there was not.
 */
async function saveUploadedRom( file, system, game, parents, destinationSystem = system ) {
    if( !file.originalname || !file.path ) return ERROR_MESSAGES.noFileInUpload;
    const gameDir = generateGameDir(system, game, parents);
    const name = file.originalname;
    if( /[\\/\0]/.test(name) || name === "." || name === ".." || name.toLowerCase() === SAVES_DIR ||
        isInvalidFileName(name.toLowerCase()) ) return ERROR_MESSAGES.invalidFileName;
    if( file.size === 0 ) return "The uploaded game file is empty.";
    if( !await fsExtra.pathExists(gameDir) ) return ERROR_MESSAGES.locationDoesNotExist;

    // Stage on the destination volume. Keep the previous companion files
    // until the complete replacement and its metadata have been installed.
    const installed = [];
    let stage, keepBackup = false;
    async function install(source, target) {
        const existing = await fsExtra.lstat(target).catch(err => {
            if( err.code !== "ENOENT" ) throw err;
        });
        if( existing && existing.isDirectory() && (await fsExtra.lstat(source)).isDirectory() ) {
            for( const child of await fsExtra.readdir(source) ) {
                await install(path.join(source, child), path.join(target, child));
            }
            return;
        }
        if( existing && !existing.isFile() ) throw new Error("The game contains a conflicting folder or link.");
        const backup = existing && path.join(stage, "old-" + installed.length);
        if( backup ) await fsExtra.rename(target, backup);
        installed.push({target, backup});
        await fsExtra.rename(source, target);
    }
    try {
        stage = await fsExtra.mkdtemp(path.join(gameDir, ".guystation-upload-"));
        let rom = name, romCandidates = null;
        const archive = await gameArchiveType(file);
        if( archive && destinationSystem !== SYSTEM_PS1 ) {
            const bundle = destinationSystem === SYSTEM_PC || destinationSystem === SYSTEM_DOS;
            const {root, filename, candidates} = await unpackGetLargestFile(file.path, path.join(stage, "files"), destinationSystem, archive);
            rom = bundle ? filename : path.basename(filename);
            if( bundle ) {
                romCandidates = candidates;
                for( const child of await fsExtra.readdir(root) ) {
                    await install(path.join(root, child), path.join(gameDir, child));
                }
            } else await install(path.join(root, filename), path.join(gameDir, rom));
        } else {
            // The PS1 launcher opens the ZIP itself to resolve M3U/CUE tracks.
            if( archive === "zip" && !/\.zip$/i.test(name) ) rom += ".zip";
            // Multer and the library can reside on different filesystems.
            // Complete any cross-device copy before replacing the old file.
            const payload = path.join(stage, "payload");
            await fsExtra.move(file.path, payload);
            await install(payload, path.join(gameDir, rom));
        }
        await updateGameMetaData(system, game, parents, {rom, romCandidates, installer: null, status: null, percent: null,
            disc: null, discImport: null, discError: null});
        return false;
    } catch(err) {
        for( const {target, backup} of installed.reverse() ) {
            try {
                await fsExtra.remove(target);
                if( backup ) await fsExtra.rename(backup, target);
            } catch(restoreError) {
                keepBackup = true;
                console.warn("Could not restore the previous game. Kept backups in", stage, restoreError.message);
            }
        }
        if( err.userMessage ) return err.userMessage;
        console.warn("Could not save the game", err.message);
        return "Could not save the game files. Check available space and folder permissions.";
    } finally {
        if( stage && !keepBackup ) await fsExtra.remove(stage).catch(err => console.warn("Could not clean up game files", err.message));
    }
}

/**
 * Start a background import only after the destination directory is final.
 * Keep the old ROM playable if the transfer or validation fails.
 */
async function downloadRom(url, system, game, parents, callback) {
    if( !downloadUrl(url) ) return ERROR_MESSAGES.invalidUrl;
    try {
        // A URL can replace a failed disc import. Only a real disc job can
        // be cancelled by Delete Game while the transfer is in progress.
        await updateGameMetaData(system, game, parents, {status: STATUS_DOWNLOADING, percent: 0,
            discImport: null, discError: null});
    } catch(err) {
        return ERROR_MESSAGES.downloadRomError;
    }
    downloadRomBackground(url, system, game, parents, callback).catch(err => {
        console.warn("Could not finish the game download:", err.code || "check the game directory");
    });
    return false;
}

// Old absolute paths belong to Wine or an external library. A multi-file
// archive can also reuse the previous executable as a companion file.
async function removeReplacedRom(system, game, parents, previous) {
    if( !previous || previous !== path.basename(previous) || previous === "." || previous === ".." ||
        isInvalidFileName(previous) || previous === SAVES_DIR ) return;
    const metadata = await readMetadataFile(generateGameMetaDataLocation(system, game, parents));
    if( !metadata.rom || metadata.romCandidates || metadata.installer || metadata.rom === previous ) return;
    const file = generateRomLocation(system, game, previous, parents);
    if( path.resolve(file) === path.resolve(generateRomLocation(system, game, metadata.rom, parents)) ) return;
    await fsExtra.unlink(file).catch(err => {
        if( err.code !== "ENOENT" ) console.warn("Could not remove the previous ROM:", err.code);
    });
}

async function downloadRomBackground(url, system, game, parents, callback) {
    let directory, file, percent = 0, updates = Promise.resolve();
    const youtube = system === MEDIA && isYoutubeUrl(url);
    const report = value => {
        const next = Math.min(99, Math.floor(value));
        if( !Number.isFinite(next) || next <= percent || (next < 99 && next - percent < 2) ) return;
        percent = next;
        // Stream events can arrive while a previous write is still pending.
        // Drain them before installing the file or marking a transfer failed.
        updates = updates.then(async () => {
            const entry = getGameDictEntry(system, game, parents);
            if( entry && entry.status === STATUS_DOWNLOADING ) entry.percent = next;
            await updateGameMetaData(system, game, parents, meta =>
                meta.status === STATUS_DOWNLOADING ? {percent: next} : {});
        }).catch(() => {}); // A progress indicator is optional.
    };
    try {
        try {
            directory = await fsExtra.mkdtemp(path.join(os.tmpdir(), "guystation-download-"));
            const fetchFile = youtube ? downloadYoutube : downloadFile;
            file = await fetchFile(url, directory, report);
        } catch(err) {
            // Do not put expiring URLs, tokens or downloader output in logs or metadata.
            console.warn(youtube ? "YouTube import failed." : "File download failed.", err.code || "");
        }
        await updates;
        while( requestLocked ) await new Promise(resolve => setTimeout(resolve, REQUEST_LOCKED_CHECK_TIME));
        requestLocked = true;
        try {
            const before = await readMetadataFile(generateGameMetaDataLocation(system, game, parents));
            if( before.status !== STATUS_DOWNLOADING ) return;
            let error = ERROR_MESSAGES.downloadRomError;
            if( file ) {
                try { error = await saveUploadedRom(file, system, game, parents); }
                catch (_) { error = ERROR_MESSAGES.downloadRomError; }
            }
            if( error ) {
                const restored = before.rom && await fsExtra.pathExists(generateRomLocation(system, game, before.rom, parents));
                await updateGameMetaData(system, game, parents, {status: restored ? null : STATUS_ROM_FAILED, percent: null});
                await getData();
                return;
            }
            await removeReplacedRom(system, game, parents, before.rom);
            if( callback ) await callback();
            else await getData();
        } finally {
            requestLocked = false;
        }
    } finally {
        if( directory ) await fsExtra.remove(directory);
    }
}

/**
 * Honor explicit archive names, including from multipart or Content-Disposition.
 * Some download URLs have no useful extension, so also check common signatures.
 */
async function gameArchiveType(file) {
    const ext = path.extname(file.originalname).slice(1).toLowerCase();
    if( /^(zip|rar|7z|tar|tgz|gz|bz2|xz|tbz2?|txz|lha|lzh)$/.test(ext) ) return ext;
    if( /^(exe|msi|iso|com|bat)$/.test(ext) ) return null;
    const handle = await fs.promises.open(file.path, "r");
    try {
        const header = Buffer.alloc(6);
        await handle.read(header, 0, header.length, 0);
        const hex = header.toString("hex");
        if( /^(504b0304|504b0506|504b0708)/.test(hex) ) return "zip";
        if( hex === "377abcaf271c" ) return "7z";
        if( hex === "526172211a07" ) return "rar";
        return null;
    } finally { await handle.close(); }
}

/**
 * Extract privately and find launchable files throughout the directory tree.
 * Keep PC/DOS files together so relative paths inside installers still work.
 */
async function unpackGetLargestFile(file, root, system, archive) {
    const fail = userMessage => { throw Object.assign(new Error(userMessage), {userMessage}); };
    await fsExtra.mkdir(root);
    try {
        const flags = ["-q", "-D", "-s", "-k", "skip", "-p", "", "-o", root];
        // A ZIP can itself contain an ISO. Keep the disc image intact.
        if( archive === "zip" ) flags.push("-nr");
        await execFile("unar", [...flags, path.resolve(file)]);
    } catch(err) {
        if( err.code === "ENOENT" ) fail("Install unar on GuyStation to unpack games.");
        fail("Could not extract the game. Check the archive, password protection and available space.");
    }

    // Remove only archive copies of reserved names. Recheck at each level
    // when peeling off redundant wrapper directories, including Mac exports.
    async function contents(folder) {
        const children = [];
        for( const entry of await fsExtra.readdir(folder, {withFileTypes: true}) ) {
            const name = entry.name.toLowerCase();
            if( name === "__macosx" || name === ".ds_store" || name === "thumbs.db" || name.startsWith("._") ||
                (folder === root && (isInvalidFileName(name) || name === SAVES_DIR)) ) {
                await fsExtra.remove(path.join(folder, entry.name));
            } else if( entry.isFile() || entry.isDirectory() ) children.push(entry);
            else fail("Game archives can only contain files and folders.");
        }
        return children;
    }
    let entries = await contents(root);
    while( entries.length === 1 && entries[0].isDirectory() ) {
        root = path.join(root, entries[0].name);
        entries = await contents(root);
    }

    const formats = {
        pc: /^(exe|msi)$/, dos: /^(exe|com|bat)$/, gba: /^(gba|gbc?|sgb)$/, nds: /^nds$/,
        nes: /^(nes|fds|unf|unif)$/, snes: /^(smc|sfc|fig|swc|bs)$/, n64: /^(n64|v64|z64|ndd)$/,
        sg: /^(bin|gen|md|smd|sms|gg)$/, "3ds": /^(3ds|3dsx|cci|cxi|cia|app)$/,
        ngc: /^(iso|gcm|rvz|gcz|wia|ciso|dol|elf)$/, wii: /^(iso|wbfs|rvz|gcz|wia|ciso|wad|dol|elf)$/,
        psp: /^(iso|cso|pbp|chd|elf)$/, ps2: /^(iso|bin|chd|cso|gz|elf|mdf|nrg)$/,
        media: /^(mp4|m4v|mkv|webm|mov|avi|mpg|mpeg|ogv|mp3|flac|ogg|opus|wav|m4a|aac)$/
    };
    const format = formats[system];
    const candidates = [];
    let largest = 0, filename;
    async function visit(folder, children) {
        for( const entry of children ) {
            const location = path.join(folder, entry.name);
            if( entry.isDirectory() ) {
                await visit(location, await contents(location));
                continue;
            }
            const ext = path.extname(entry.name).slice(1).toLowerCase();
            if( format ? !format.test(ext) : !await isBinaryFile(location) ) continue;
            const {size} = await fsExtra.stat(location);
            if( !size ) continue;
            const relative = path.relative(root, location);
            candidates.push(relative);
            if( size > largest ) {
                largest = size;
                filename = relative;
            }
        }
    }
    await visit(root, entries);
    if( !filename ) fail(system === SYSTEM_PC ? "The archive contains no Windows EXE or MSI." :
        system === SYSTEM_DOS ? "The archive contains no DOS EXE, COM or BAT." :
        "The archive contains no supported file for this system.");
    return {root, filename, candidates};
}

// Moving a parent folder during a transfer would orphan its download.
function hasPendingDownload(entry) {
    return !!entry && (entry.status === STATUS_DOWNLOADING ||
        (entry.isFolder && Object.values(entry.games || {}).some(hasPendingDownload)));
}

/**
 * Check if a track has any items to it being played.
 * @param {string} system - The system for the track.
 * @param {string} game - The track name.
 * @param {Array<string>} parents - The parents of the track.
 * @returns {boolean} True if a track has symlinks being played, otherwise false.
 */
function hasSymlinksBeingPlayed( system, game, parents, catalog = systemsDict ) {
    let symlinks = getAllSymlinksToItem( system, game, parents, catalog[MEDIA].games );
    for( let symlink of Object.keys(symlinks) ) {
        let symlinkEntry = symlinks[symlink];
        if( isBeingPlayed(MEDIA, symlinkEntry.game, symlinkEntry.parents) ) {
            return true;
        }
    }
    return false;
}

/**
 * Update a game.
 * @param {string} oldSystem - The old system for the game - needed so we know what we're updating.
 * @param {string} oldGame - The old name for the game - needed so we know what we're updating.
 * @param {Array<string>} [oldParents] - The old array of parent folders for a game.
 * @param {string} [system] - The new system for the game - null if the same.
 * @param {string} [game] - The new name for the game - null if the same.
 * @param {(object|string)} [file] - The file object (from upload) or a url path.
 * @param {Array<string>} [parents] - An array of parent folders for a game. Note that we expect this to be defined and identical if not changed, rather than blank like game and system.
 * @param {boolean} [isFolder] - True if this game is really a folder of other games.
 * @param {boolean} [isPlaylist] - True if the game is a playlist (will function similarly to a folder).
 * @param {Array<Array<string>>} [playlistItems] - The items in the playlist.
 * @param {string} [romCandidate] - The new romCandidate to use for PC games.
 * @returns {Promise<(boolean|string)>} A promise containing an error message if there was an error, false if there was not.
 */
async function updateGame( oldSystem, oldGame, oldParents=[], system, game, file, parents=[], isFolder, isPlaylist, playlistItems, romCandidate ) {

    // Error check
    // Make sure the game and system are valid for old
    if( game ) {
        var invalidName = isInvalidName( game );
        if( invalidName ) return Promise.resolve(invalidName);
    }
    isInvalid = isInvalidGame( oldSystem, oldGame, oldParents ); // A playlist and game are valid games (can be launched), but a folder is not
    if( isInvalid ) {
        // Check to see if it is a folder
        let gameDictEntry = getGameDictEntry(oldSystem, oldGame, oldParents);
        if( gameDictEntry ) {
            if( isPlaylist ) {
                return Promise.resolve(ERROR_MESSAGES.convertFolderToPlaylist);
            }
            else if( !isFolder ) {
                return Promise.resolve(ERROR_MESSAGES.convertFolderToGame); // this could also be the case if trying to convert to playlist
            }
            // check to make sure we aren't moving the folder underneath itself
            else if( isFolder && (!system || oldSystem == system) ) {
                let testOldParents = oldParents.slice(0);
                testOldParents.push(oldGame);
                let matching = true;
                for( let i=0; i<testOldParents.length; i++ ) {
                    if( !parents[i] || testOldParents[i] != parents[i] ) {
                        matching = false;
                    }
                }
                if( matching ) {
                    return Promise.resolve(ERROR_MESSAGES.folderCantBeUnderItself);
                }
            }
            // changing folder is OK
        }
        else {
            return Promise.resolve(isInvalid);
        }
    }
    // The old game is a game, but they are trying to convert to a folder
    else if( isFolder ) {
        let gameDictEntry = getGameDictEntry(oldSystem, oldGame, oldParents);
        if( gameDictEntry.isPlaylist ) return Promise.resolve(ERROR_MESSAGES.convertPlaylistToFolder);
        return Promise.resolve(ERROR_MESSAGES.convertGameToFolder);
    }
    else {
        let gameDictEntry = getGameDictEntry(oldSystem, oldGame, oldParents);
        if( gameDictEntry.isPlaylist && !isPlaylist ) {
            return Promise.resolve(ERROR_MESSAGES.convertPlaylistToGame)
        }
        else if( !gameDictEntry.isPlaylist && isPlaylist ) {
            return Promise.resolve(ERROR_MESSAGES.convertGameToPlaylist);
        }
        else if( file && typeof file === STRING_TYPE && file.match(/^\//) && !(await fsExtra.exists(file)) ) {
            return Promise.resolve(ERROR_MESSAGES.invalidFilepath);
        } 
    }
    // Don't allow updates while still trying to download
    if( hasPendingDownload(getGameDictEntry(oldSystem, oldGame, oldParents)) ) {
        return Promise.resolve(ERROR_MESSAGES.romNotYetDownloaded);
    }
    // Can't change the save of a playing game
    if( isBeingPlayed( oldSystem, oldGame, oldParents ) ) {
        return Promise.resolve(ERROR_MESSAGES.gameBeingPlayed);
    }
    if( isFolder && isBeingPlayedRecursive(oldSystem, oldGame, oldParents)) {
        return Promise.resolve(ERROR_MESSAGES.folderHasGameBeingPlayed);
    }
    // Make sure the new game doesn't already exist
    if( system && !systemsDict[system] ) return Promise.resolve(ERROR_MESSAGES.noSystem);
    if( game && getGameDictEntry(system ? system : oldSystem, game, parents ? parents : oldParents) ) return ERROR_MESSAGES.gameAlreadyExists;
    else if( !game && ((parents && JSON.stringify(parents) != JSON.stringify(oldParents)) || system && system != oldSystem) && getGameDictEntry(system ? system : oldSystem, oldGame, parents) ) return ERROR_MESSAGES.gameAlreadyExists;
    if( isPlaylist && system != MEDIA ) return Promise.resolve(ERROR_MESSAGES.playlistsOnlyForMedia);
    if( isFolder && oldSystem == MEDIA && system != MEDIA ) {
        let gameDictEntry = getGameDictEntry(oldSystem, oldGame, oldParents);
        if( containsPlaylist(gameDictEntry) ) {
            return Promise.resolve(ERROR_MESSAGES.folderContainsPlaylistsOnlyForMedia);
        }
    }
    if( (!playlistItems || !playlistItems.length) && isPlaylist ) return Promise.resolve(ERROR_MESSAGES.playlistItemsRequired);
    if( isPlaylist ) {
        let playlistItemsError = errorCheckValidPlaylistItems( playlistItems );
        if( playlistItemsError ) return Promise.resolve(playlistItemsError);
    }
    if( !isPlaylist && !isFolder && oldSystem == MEDIA && (system == MEDIA || system == null) ) {
        if( hasSymlinksBeingPlayed( oldSystem, oldGame, oldParents ) ) {
            return Promise.resolve(ERROR_MESSAGES.symlinkToItemBeingPlayed);
        }
    }
    // isBeingPlayedRecursive will work here since playlists are only one level deep folders
    if( isPlaylist && isBeingPlayedRecursive(oldSystem, oldGame, oldParents)) {
        return Promise.resolve(ERROR_MESSAGES.playlistHasGameBeingPlayed);
    }
    if( !file && romCandidate ) {
        let gameDictEntry = getGameDictEntry(oldSystem, oldGame, oldParents);
        if( !Array.isArray(gameDictEntry.romCandidates) || !gameDictEntry.romCandidates.includes(romCandidate) ) {
            return Promise.resolve(ERROR_MESSAGES.invalidRomCandidate);
        }
    }

    // Get the current game directory
    let oldGameDir = generateGameDir( oldSystem, oldGame, oldParents );

    let oldRomNandPath = "";

    // Just clear out and reload symlinks for playlists
    if( isPlaylist ) {
        await deletePlaylistSymlinks( oldSystem, oldGame, oldParents );
        await addSymlinksToPlaylist( oldSystem, oldGame, oldParents, playlistItems );
    }

    let download;

    // This function will run once we are sure we have the ROM downloaded
    let runWhenDone = async function() {
        await getData();

        // Do this AFTER running get data, so we can pass the checked in addGame
        // Do this AFTER running get data, so we know we are all set with the save directories
        if( !isFolder && !isPlaylist ) {
            await updateNandSymlinks(system ? system : oldSystem, game ? game : oldGame, oldRomNandPath, parents ? parents : oldParents);
        }
        else if( isFolder ) { // Media doesn't have nand links
            await ensureNandSymlinks(system ? system : oldSystem, game ? game : oldGame, parents ? parents : oldParents, getGameDictEntry(system ? system : oldSystem, game ? game : oldGame, parents ? parents : oldParents) );
        }
    }

    // Update the rom file if necessary 
    if( file && !isFolder && !isPlaylist ) {

        let errorMessage;
        // Set the browser site url
        if( isBrowserOrClone(oldSystem) ) {
            if( typeof file == STRING_TYPE ) {
                await updateGameMetaData( oldSystem, oldGame, oldParents, {siteUrl: file} );
            }
            else {
                try {
                    let uploadedContent = await fsExtra.readFile(file.path);
                    let uploadedJson = JSON.parse(uploadedContent);
                    if( !uploadedJson.siteUrl ) errorMessage = ERROR_MESSAGES.siteUrlRequired;
                    if( !uploadedJson.script ) uploadedJson.script = null;
                    await updateGameMetaData( oldSystem, oldGame, oldParents, uploadedJson );
                }
                // invalid JSON file
                catch(err) {
                    errorMessage = ERROR_MESSAGES.invalidSiteJson;
                }
            }
        }
        else {
            const previous = getGameDictEntry(oldSystem, oldGame, oldParents).rom;
            if( previous ) oldRomNandPath = await getNandPath(oldSystem, oldGame, oldParents);
            if( typeof file === STRING_TYPE ) {
                if( file.startsWith("/") ) {
                    await updateGameMetaData(oldSystem, oldGame, oldParents, {
                        rom: file, status: null, percent: null, installer: null, romCandidates: null,
                        discImport: null, discError: null
                    });
                } else {
                    if( !downloadUrl(file) ) return ERROR_MESSAGES.invalidUrl;
                    download = file;
                }
            } else {
                errorMessage = await saveUploadedRom(file, oldSystem, oldGame, oldParents, system || oldSystem);
            }
            if( !errorMessage && !download ) await removeReplacedRom(oldSystem, oldGame, oldParents, previous);
        }
        if( errorMessage ) return errorMessage;
    }
    if( !file && romCandidate ) { // for PC games
        await updateGameMetaData( oldSystem, oldGame, oldParents, {rom: romCandidate} );
    }
    // Move some of the directories around
    if( (system && oldSystem != system) || (game && oldGame != game) || (oldParents.join(SEPARATOR) != parents.join(SEPARATOR)) ) {
        // Use the system command because node fs can't move directories
        let gameDir = generateGameDir( system ? system : oldSystem, game ? game : oldGame, parents ? parents : oldParents ); // update the game directory
        await fsExtra.move( oldGameDir, gameDir );
        // Update the symlink for the game
        // Force, since we've just updated the directory
        if( !isFolder && !isPlaylist ) {
            await changeSave( system ? system : oldSystem, game ? game : oldGame, getGameDictEntry(oldSystem, oldGame, oldParents).currentSave, true, parents ? parents : oldParents );
        }
        else if( !isPlaylist ) {
            await ensureSaveSymlinks( system ? system : oldSystem, game ? game : oldGame, parents ? parents : oldParents, getGameDictEntry(oldSystem, oldGame, oldParents), oldSystem, oldGame, oldParents );
        }
        // Otherwise, we have to update the symlinks of all the children directories

        if( !isFolder && !isPlaylist ) {
            fetchGameData( system ? system : oldSystem, game ? game : oldGame, parents ? parents : oldParents, null, true );
        }
    }

    // Delete from playlists if transitioning from media
    if( oldSystem == MEDIA && system != MEDIA ) {
        let symlinks = getAllSymlinksToItem( oldSystem, oldGame, oldParents, systemsDict[MEDIA].games );
        for( let symlink of Object.keys(symlinks) ) {
            let symlinkEntry = symlinks[symlink];
            await deleteGame( MEDIA, symlinkEntry.game, symlinkEntry.parents, true );
            // If the playlist is empty, it will be deleted when we regenerate the data.
        }
    }
    if( !isFolder && !isPlaylist ) { // Playlists can't be symlinked to
        await updatePlaylistSymlinksToItem( game ? game : oldGame, parents ? parents : oldParents, oldGame, oldParents );
    }
    else if( isFolder ) { // Playlists don't have items that can be symlinked to
        await ensurePlaylistSymlinks(parents ? parents : oldParents, game ? game : oldGame, oldParents, oldGame, getGameDictEntry(oldSystem, oldGame, oldParents) );
    }

    if( download ) {
        const error = await downloadRom(download, system || oldSystem, game || oldGame, parents || oldParents, runWhenDone);
        if( error ) return error;
        await getData();
    } else await runWhenDone();

    return Promise.resolve(false);
}

/**
 * Check if a folder contains a playlist.
 * @param {Object} gameDictEntry - The game dict entry for the folder.
 * @returns {boolean} True if the folder contains a playlist, false if not.
 */
function containsPlaylist(gameDictEntry) {
    for( let game of Object.keys(gameDictEntry.games) ) {
        let curGameDictEntry = gameDictEntry.games[game];
        if( curGameDictEntry.isPlaylist ) {
            return true;
        }
        else if( curGameDictEntry.isFolder ) {
            if( containsPlaylist(curGameDictEntry) ) return true;
        }
    }
    return false;
}

/**
 * Ensure the nand symlinks are all valid for a folder.
 * @param {string} system - The name of the system the game is for.
 * @param {string} folder - The name of the folder the system uses.
 * @param {Array<string>} parents - Parent directories for the folder.
 * @param {Object} gameDictEntry The game dict entry for the old system / old game (since this is run prior to calling getData in updateGame).
 * @returns {Promise} A promise containing false.
 */
async function ensureNandSymlinks( system, folder, parents, gameDictEntry ) {
    for( let game of Object.keys(gameDictEntry.games) ) {
        let curGameDictEntry = gameDictEntry.games[game];
        let curParents = parents.slice(0);
        curParents.push( folder );
        // This is a real game
        if( !curGameDictEntry.isFolder && !curGameDictEntry.isPlaylist ) {
            // Note: there will be no oldRamPath, because we updated the folder, thus the rom never changes for these
            await updateNandSymlinks( system, curGameDictEntry.game, null, curParents );
        }
        else if( curGameDictEntry.isFolder ) {
            await ensureNandSymlinks( system, game, curParents, curGameDictEntry );
        }
    }
    return Promise.resolve(false);
}

/**
 * Ensure the save symlinks are all valid for a folder.
 * @param {string} system - The name of the system the game is for.
 * @param {string} folder - The name of the folder the system uses.
 * @param {Array<string>} parents - Parent directories for the folder.
 * @param {Object} gameDictEntry - The game dict entry for the old system / old game (since this is run prior to calling getData in updateGame).
 * @param {string} oldSystem - The old system - needed to get the game dict entry.
 * @param {string} oldFolder - The old folder - needed to get the game dict entry.
 * @param {Array<string>} oldParents - The old parents - needed to get the game dict entry.
 * @returns {Promise} - A promise containing false.
 */
async function ensureSaveSymlinks( system, folder, parents, gameDictEntry, oldSystem, oldFolder, oldParents ) {
    for( let game of Object.keys(gameDictEntry.games) ) {
        let curGameDictEntry = gameDictEntry.games[game];
        let curParents = parents.slice(0);
        let curOldParents = oldParents.slice(0);
        curParents.push( folder );
        curOldParents.push( oldFolder );

        // This is a real game
        // this is the problem - we are passing in the new parents but that means the entries dont exist
        // but we need the new parents to pass to changeSave forced since the directories have already moved
        if( !curGameDictEntry.isFolder && !curGameDictEntry.isPlaylist ) {
            await changeSave( system, curGameDictEntry.game, getGameDictEntry( oldSystem, curGameDictEntry.game, curOldParents ).currentSave, true, curParents );
        }
        else if( curGameDictEntry.isFolder ) {
            await ensureSaveSymlinks( system, game, curParents, curGameDictEntry, oldSystem, game, curOldParents );
        }
    }
    return Promise.resolve();
}

 /**
  * Ensure playlist symlinks are valid.
  * @param {Array<string>} parents - The parents of the folder we are looking at.
  * @param {string} folder - The new name of the folder we are looking at.
  * @param {Array<string>} oldParents - The old parents of the folder we are looking at.
  * @param {string} oldFolder - The old name of the folder we are looking at - as this function calls itself recursively, this will be the same as the new folder.
  * @param {Object} gameDictEntry - The gameDictEntry for the folder we are looking at.
  * @returns {Promise<boolean>} - False
  */
async function ensurePlaylistSymlinks( parents, folder, oldParents, oldFolder, gameDictEntry ) {
    for( let game of Object.keys(gameDictEntry.games) ) {
        let curGameDictEntry = gameDictEntry.games[game];
        let curParents = parents.slice(0);
        let curOldParents = oldParents.slice(0);
        curParents.push( folder );
        curOldParents.push( oldFolder );

        if( !curGameDictEntry.isFolder && !curGameDictEntry.isPlaylist ) { // playlists can't be symlinked to
            // names of sub items will not have changed
            await updatePlaylistSymlinksToItem( curGameDictEntry.game, curParents, curGameDictEntry.game, curOldParents );
        }
        // we don't want to look for the symlinks of symlinks so don't look in playlist
        else if( curGameDictEntry.isFolder ) {
            await ensurePlaylistSymlinks( curParents, game, curOldParents, game, curGameDictEntry ); // the old and new folder names are the same now since we aren't at the level of the folder being edited
        }
    }
    return Promise.resolve(false);
}

/**
 * Update playlist symlinks to an item.
 * The assumed system is media.
 * @param {string} game - The new name of the game.
 * @param {Array<string>} parents - The new parents of the game.
 * @param {string} oldGame - The old name of the game.
 * @param {Array<string>} oldParents - The old parents of the game.
 */
async function updatePlaylistSymlinksToItem( game, parents, oldGame, oldParents ) {
    // get all the symlinks to the old game
    let symlinks = getAllSymlinksToItem( MEDIA, oldGame, oldParents, systemsDict[MEDIA].games );
    for( let symlink of Object.keys(symlinks) ) {
        let symlinkEntry = symlinks[symlink];
        let symlinkPath = symlinkEntry.game.split(PLAYLIST_SEPERATOR);
        symlinkPath.shift(); // removes random id
        let newPath = parents.slice(0);
        newPath.push(game);
        // remember what this is! parents+game joined by seperator (because we can't store it in json because it is a symlink)
        // prepended by the order and a separator
        let newGameName = symlinkEntry.game.substring(0,symlinkEntry.game.lastIndexOf(symlinkPath.join(PLAYLIST_SEPERATOR))) + newPath.join(PLAYLIST_SEPERATOR);
        
        await deleteGame( MEDIA, symlinkEntry.game, symlinkEntry.parents, true );
        // we need to force since this will temporarily be an invalid symlink
        await addGame( MEDIA, newGameName, null, symlinkEntry.parents, false, false, null, true, {
            system: MEDIA,
            game: game,
            parents: parents
        }, true);
    }
    return Promise.resolve(false);
}

/**
 * Delete a game.
 * @param {string} system - The game the system is on.
 * @param {string} game - The game to delete.
 * @param {Array<string>} [parents] - An array of parent folders for a game.
 * @param {boolean} [force] - True if the game validity check should be skipped.
 * @param {boolean} isPlaylist - Overwrite the default isPlaylist value when force is used.
 * @param {Object} [request] - The requesting device for a disc cancellation.
 * @returns {Promise<boolean|string>} A promise containing an error message if there was an error, false if there was not.
 */
async function deleteGame( system, game, parents=[], force, isPlaylist=false, request ) {
    let isFolder = false;
    // The TV catalog may not yet include an import started by another player.
    const deviceEntry = request && request.view && getGameDictEntry(system, game, parents, request.view.systems);
    const view = deviceEntry && deviceEntry.discImport ? request.view : undefined;
    const catalog = view ? view.systems : systemsDict;
    const entry = !force && getGameDictEntry(system, game, parents, catalog);

    // Error check
    if( !force ) {
        var invalidName = isInvalidName( game );
        if( invalidName ) return Promise.resolve(invalidName);

        // Make sure the game and system are valid
        const isInvalid = isInvalidGame( system, game, parents, catalog );
        if( isInvalid ) {
            // Check to see if it is a folder
            if( entry ) {
                if( Object.keys(entry.games).length ) {
                    if( !force ) return Promise.resolve(ERROR_MESSAGES.nonEmptyDirectory);
                }
                else {
                    isFolder = true;
                }
            }
            else {
                return Promise.resolve(isInvalid);
            }
        }
        else if( entry.isPlaylist ) isPlaylist = true;
        // Delete Game can cancel the specific disc read, never a download
        // or an entire folder with an import still in progress.
        if( !entry.discImport && hasPendingDownload(entry) ) {
            return Promise.resolve(ERROR_MESSAGES.romNotYetDownloaded);
        }
        // Can't change the save of a playing game
        if( isBeingPlayed( system, game, parents ) ) {
            return Promise.resolve(ERROR_MESSAGES.gameBeingPlayed);
        }
        if( !isPlaylist && !isFolder && system == MEDIA ) {
            if( hasSymlinksBeingPlayed( system, game, parents, catalog ) ) {
                return Promise.resolve(ERROR_MESSAGES.symlinkToItemBeingPlayed);
            }
        }
        if( entry.discImport && sambaOn ) return (await storageDiscRequest(request, {system, game, parents})).error;
        // isBeingPlayedRecursive will work here since playlists are only one level deep folders
        // we don't have to check for this for folders since we can't delete empty folders
        if( isPlaylist && isBeingPlayedRecursive(system, game, parents)) {
            return Promise.resolve(ERROR_MESSAGES.playlistHasGameBeingPlayed);
        }
    }

    if( !isFolder && !isPlaylist ) {
        // If this is a NAND game, make sure we have a directory in place
        // in case they want to play the game outside of guystation
        let nandPath = await getNandPath( system, game, parents, view );
        if( nandPath && (await fsExtra.exists(nandPath)) ) {
            try {
                await fsExtra.unlink(nandPath);
                await fsExtra.mkdir(nandPath);
            }
            catch(err) { /*It's already a directory for some reason*/ }
        }

        // Recusively delete all the symlinks in the playlist
        if( system == MEDIA ) {
            let symlinks = getAllSymlinksToItem( system, game, parents, catalog[MEDIA].games );
            for( let symlink of Object.keys(symlinks) ) {
                let symlinkEntry = symlinks[symlink];
                await deleteGame( MEDIA, symlinkEntry.game, symlinkEntry.parents, true );
                // If the playlist is empty, it will be deleted when we regenerate the data.
            }
        }
    }
    
    if( entry && entry.discImport ) {
        await discImports.cancel(generateGameDir(system, game, parents));
    }
    await fsExtra.remove( generateGameDir( system, game, parents ) );
    
    if( !force ) await getData();

    return Promise.resolve(false);
}

/**
 * Save the current screen resolution.
 * @returns {Promise} - A promise containing false.
 */
async function saveCurrentResolution() {
    properResolution = (await execPromise(GET_RESOLUTION_COMMAND)).toString().trim();
    return Promise.resolve(false);
}

function stopFullscreenChecks() {
    clearTimeout(fullscreenCheckTimer);
    fullscreenCheckTimer = null;
}

async function readEmulatorResolution(emulator) {
    const mode = (await execPromise(emulator.getResolutionCommand || GET_RESOLUTION_COMMAND)).toString().trim();
    return /^\d+x\d+$/.test(mode) ? mode : null;
}

/**
 * Ensure that the screen is set to its proper resolution.
 * This is mainly in place to deal with emulators that change the screen
 * resolution (Mupen64Plus). From what I have seen SDL_Quit should restore
 * the resolution, but it looks like sometimes that does not get called while
 * other times it does. This might have something to do with pausing the application
 * and/or using kill -9. Nonetheless, this should restore the proper resolution.
 * @returns {Promise} - A promise containing false.
 */
async function ensureProperResolution() {
    if( properResolution ) {
        let currentResolution = (await execPromise(GET_RESOLUTION_COMMAND)).toString().trim();
        if( currentResolution != properResolution ) {
            try {
                await execPromise(SET_RESOLUTION_COMMAND + properResolution);
            }
            catch(err) {/*ok for now*/}
        }
    }
    return Promise.resolve(false);
}

/**
 * Freeze the game process.
 * This is only for programs.
 * @returns {Promise} - A promise containing false.
 */
async function pauseGame(emulator, playtime = recordCurrentPlaytime) {
    if( !emulator || emulator !== currentEmulator || playtime !== recordCurrentPlaytime ) return false;
    if( currentSystem === "steam" ) {
        if( currentGame && !stoppingGuystation ) await emulator.pause();
    } else if( !isBrowserOrClone(currentSystem) && currentSystem != MEDIA ) {
        await ensureProperResolution(); // Instantly get the right resolution
        await execPromise( SLEEP_HALF_COMMAND ); // give time to go back to the menu
        if( emulator === currentEmulator && playtime === recordCurrentPlaytime ) {
            if( emulator.signalWine ) emulator.signalWine("SIGSTOP");
            await execPromise( PAUSE_COMMAND + emulator.pid );
        }
    }
    return Promise.resolve(false);
}

/**
 * Continue the game process.
 * This is only for programs.
 * @returns {Promise} - A promise containing false.
 */
async function resumeGame() {
    const emulator = currentEmulator;
    if(emulator && currentSystem !== "steam" && !isBrowserOrClone(currentSystem) && currentSystem != MEDIA) {
        await execPromise( SLEEP_HALF_COMMAND ); // give time to load to avoid button press issues
        if( emulator === currentEmulator && !emulator.menuRequested ) {
            if( emulator.signalWine ) emulator.signalWine("SIGCONT");
            await execPromise( RESUME_COMMAND + emulator.pid );
        }
    }
    return Promise.resolve(false);
}

// Navigation and keyboard input follow the station's foreground activity.
// Playback buttons can still operate a player minimized behind the menu.
async function sendMediaCommand(action, value, target, cancelled = () => false) {
    if( !menuPage || menuPage.isClosed() ) throw new Error(ERROR_MESSAGES.menuPageClosed);
    const pointer = action === "pointer";
    if( pointer && (!target || pendingGameLaunches) ) throw new Error("The player changed. Reopen the air mouse.");
    if( pendingGameLaunches ) return {active: false};
    const menu = menuPage;
    const pip = fullscreenPip ? pipPage : null;
    const emulator = currentEmulator;
    const started = currentGameStart;
    const playing = gameHasInput();
    const key = action === "key" ? value : navigationKeys.get(action);
    const unchanged = () => !pendingGameLaunches && menuPage === menu && (fullscreenPip ? pipPage : null) === pip && currentEmulator === emulator &&
        currentGameStart === started && gameHasInput() === playing;
    function checkTarget(destination) {
        if( !unchanged() || !destination || (target !== undefined && target !== destination) || (pointer && cancelled()) ) {
            throw new Error(pointer ? "The player changed. Reopen the air mouse." : "The player changed. Reopen the keyboard.");
        }
    }
    async function pointAt(destination, page) {
        const unavailable = () => new Error("Bring the selected window to the front on GuyStation first.");
        const focused = () => page.evaluate(() => document.hasFocus()).catch(() => false);
        // Chrome can keep a tab visible behind another window. Native games
        // use the X11 helper, which checks the cached focus ID on every move.
        if( page ) {
            if( !await focused() ) throw unavailable();
        } else if( !emulator.pointerFocus ) {
            emulator.pointerFocus = await activeGameWindow(emulator, true).catch(() => null);
            if( !emulator.pointerFocus ) throw unavailable();
        }
        checkTarget(destination);
        const {dx, dy, click} = value;
        const position = robot.getMousePos();
        const {width, height} = robot.getScreenSize();
        const scale = width / 1920;
        const x = Math.max(0, Math.min(width - 1, Math.round(position.x + dx * scale)));
        const y = Math.max(0, Math.min(height - 1, Math.round(position.y + dy * scale)));
        if( page ) {
            if( position.x !== x || position.y !== y ) robot.moveMouse(x, y);
        } else if( emulator.menuRequested || !robot.moveRelativePointer(Number(emulator.pointerFocus), x, y, 0, 0, false) ) {
            emulator.pointerFocus = null;
            throw unavailable();
        }
        if( click ) {
            // Hovering can change focus or bring up an overlay. Recheck the
            // actual window, player and pointer before sending either button.
            const hit = await remotePointerWindow(x, y).catch(() => null);
            if( !hit || (page ? !await focused() : hit !== await activeGameWindow(emulator).catch(() => null)) ) throw unavailable();
            if( page === menu ) checkTarget((await station("status")).target);
            checkTarget(destination);
            const now = robot.getMousePos();
            if( now.x !== x || now.y !== y || (!page && emulator.menuRequested) ) throw unavailable();
            try { robot.mouseToggle(DOWN, click); }
            finally { robot.mouseToggle(UP, click); }
        }
        return {sent: true};
    }
    if( pip || (playing && isBrowserOrClone(currentSystem)) ) {
        const destination = pip ? "pip" : "browser:" + started;
        checkTarget(destination);
        if( pointer ) {
            for( const page of pip ? [pip] : await browseTabs() ) {
                if( await isActivePage(page) ) return pointAt(destination, page);
            }
            throw new Error("Bring the Browser tab to the front on GuyStation first.");
        }
        if( action === "text" ) {
            if( pip ) throw new Error("Use individual keys in fullscreen PiP.");
            const error = await sendBrowserText(value, unchanged);
            if( error ) throw new Error(error);
            return {sent: true};
        }
        try {
            for( const page of pip ? [pip] : await browseTabs() ) {
                if( !await isActivePage(page) ) continue;
                const state = await controlBrowserMedia(page, pip ? "Picture in Picture" : currentGame, action, () =>
                    unchanged() && isActivePage(page), value);
                if( state.active ) state.target = destination;
                return state;
            }
            return {active: false};
        } catch(err) {
            throw new Error("Could not control the active Browser tab. Try again.");
        }
    }
    if( playing ) {
        const state = {active: false, target: "game:" + (started || currentSystem), title: currentGame || currentSystem};
        checkTarget(state.target);
        if( pointer ) return pointAt(state.target);
        if( action === "text" ) throw new Error("Use individual keys in this game.");
        if( key ) {
            const window = await activeGameWindow(emulator, true).catch(() => null);
            checkTarget(state.target);
            if( !window || emulator.menuRequested ) throw new Error("Bring the game to the front on GuyStation first.");
            await execFile("xdotool", remoteGameKeyArgs(window, key)).catch(() => {
                throw new Error("Could not send the key to the game.");
            });
        }
        return state;
    }
    const station = command => menu.evaluate(action => controlStationMedia(action), command).catch(() => {
        throw new Error("Could not control the GuyStation menu. Try again.");
    });
    if( !key && action !== "text" && !pointer ) return station(action);
    const state = await station("status");
    checkTarget(state.target);
    if( pointer ) return pointAt(state.target, menu);
    if( action === "text" ) {
        if( state.target !== "menu" || !await menu.evaluate(browserTextTarget, true) ) {
            throw new Error("Select a text field in the GuyStation menu first.");
        }
        checkTarget(state.target);
        await menu.keyboard.sendCharacter(value);
        return {sent: true};
    }
    // A real key press respects focused fields, dialogs, and the visible media
    // player's own shortcuts without activating a hidden player.
    await menu.keyboard.press(key);
    return state.target === "media" ? station("status") : state;
}

/**
 * Launch remote media like a game
 * @param {string} system - The system the media is on (should be "media").
 * @param {string} game - The name of the media.
 * @param {Array<string>} parents - The parents of the media.
 * @returns {(boolean|string)} An error message if there was an error, false if there was not.
 */
async function launchRemoteMedia( system, game, parents, view ) {
    if( view ) {
        // Send just the selected folder to the TV. Its own menu must keep
        // its player's restrictions, media positions and library.
        const folder = parents.length && getGameDictEntry(system, parents[parents.length-1], parents.slice(0, -1), view.systems);
        const entries = folder ? folder.games : view.systems[system].games;
        const playback = {entries, isPlaylist: !!(folder && folder.isPlaylist), playerId: view.player.id};
        await menuPage.evaluate((system, game, parents, playback) => {
            displayRemoteMedia(system, game, parents, true, false, playback);
        }, system, game, parents, playback);
        await checkRemoteMedia(system, game, parents);
        return false;
    }
    // You are calling launch which is calling quit but async so before quit can remove the modal callback the “new game” has already launched which will trigger the modal (there can only be one modal at a time)
    // to close IFF the new game is media which will then call quit.
    await menuPage.evaluate( (system, game, parents, newDict) => {
        // We need to make sure the menu page has the latest version of system dict in memory
        if( JSON.stringify(newDict) != JSON.stringify(systemsDict) ) {
            systemsDict = newDict;
            redraw();
        }
        displayRemoteMedia(system, game, parents, true) 
    }, system, game, parents, systemsDict);
    await checkRemoteMedia( system, game, parents );
    return Promise.resolve(false);
}

/**
 * Pause remote media.
* @returns {(boolean|string)} An error message if there was an error, false if there was not.
 */
async function pauseRemoteMedia() {
    if(currentEmulator && currentSystem == MEDIA) {
        if( menuPage && !menuPage.isClosed() ) {
            await menuPage.evaluate( () => minimizeRemoteMedia() );
            return Promise.resolve(false);
        }
        return Promise.resolve(ERROR_MESSAGES.menuPageClosed);
    }
    else {
        return Promise.resolve(ERROR_MESSAGES.noMediaPlaying);
    }
}

/**
 * Resume remote media.
 * @returns {(boolean|string)} An error message if there was an error, false if there was not.
 */
async function resumeRemoteMedia() {
    if(currentEmulator && currentSystem == MEDIA) {
        if( menuPage && !menuPage.isClosed() ) {
            await menuPage.evaluate( () => maximizeRemoteMedia() );
            return Promise.resolve(false);
        }
        return Promise.resolve(ERROR_MESSAGES.menuPageClosed);
    }
    else {
        return Promise.resolve(ERROR_MESSAGES.noMediaPlaying);
    }
}

/**
 * Destroy remote media state.
 * @returns {(boolean|string)} An error message if there was an error, false if there was not.
 */
async function destroyRemoteMedia() {
    if( menuPage && !menuPage.isClosed() ) {
        await menuPage.evaluate( () => removeRemoteMediaPlaceholder() );
        await Promise.resolve(false);
    }
    else {
        Promise.resolve(ERROR_MESSAGES.menuPageClosed);
    }
}

/**
 * Close remote media.
 * @returns {(boolean|string)} An error message if there was an error, false if there was not.
 */
async function closeRemoteMedia(keepMediaPlayer = false) {
    let errorMessage = await clearCheckRemoteMedia();
    if( !errorMessage ) {
        if( menuPage && !menuPage.isClosed() ) {
            if( !keepMediaPlayer ) {
                await menuPage.evaluate( () => {
                    const form = document.querySelector(".modal #remote-media-form[data-is-server-launched]");
                    if( form ) {
                        form.stopTracking();
                        closeModalCallback = null;
                        closeModal(true);
                    }
                } );
            }
            await destroyRemoteMedia(); // destory any instances of remote media placeholders
            await stopUpdatePlaytime();
            await disableQuitMotionDetectGameOnIdle();
            return Promise.resolve(false);
        }
        else {
            return Promise.resolve( ERROR_MESSAGES.menuPageClosed );
        }
    }
    else {
        return Promise.resolve(errorMessage);
    }
}

/**
 * Begin checking for remote media status.
 * @param {string} system - The system the media is on.
 * @param {string} game - The media name.
 * @param {Array<string>} parents - the parents of the media.
 * @returns {(boolean|string)} An error message if there was an error, false if there was not.
 */
async function checkRemoteMedia( system, game, parents ) {
    clearMediaPlayingInterval = setInterval( async function() {
        if( !menuPage || menuPage.isClosed() ) {
            await quitGame();
            return;
        }
        let isPlaying = await menuPage.evaluate( (system, game, parents) => isRemoteMediaPlaying(system, game, parents), system, game, parents );
        if( !isPlaying ) {
            // Sanity checks to make sure we are still on the same game
            if( currentEmulator && currentSystem == system && currentGame == game && currentParentsString == parents.join(SEPARATOR) ) {
                await quitGame();
            }
        }
    }, CHECK_MEDIA_PLAYING_INTERVAL );
    return Promise.resolve(false);
}

/**
 * Stop checking for remote media status.
 * @returns {Promise<(boolean|string)>} An error message if there was an error, false if there was not.
 */
async function clearCheckRemoteMedia() {
    clearInterval( clearMediaPlayingInterval );
    return Promise.resolve(false);
}

/**
 * Determine if the menu page is active.
 * @returns {Promise<boolean>} A promise containing true if the menu page is active.
 */
async function menuPageIsActive() {
    if( dedicatedMenuWindow ) return isActivePage(menuPage);
    return (await execPromise(ACTIVE_WINDOW_COMMAND)).toString().startsWith(PAGE_TITLE);
}

/**
 * Hide the host browser's sharing notice after desktop capture starts.
 */
async function hideSharingPrompt() {
    if( headlessSession ) {
        // Openbox has no compositor. Minimize the notice even if the menu or emulator has focus.
        try {
            await execFile("xdotool", ["search", "--sync", "--onlyvisible", "--name", HEADLESS_SHARING_PROMPT_TITLE,
                "windowminimize", "%@"], { timeout: 2000 });
        }
        catch(err) {
            // Some browser versions never map a notice.
            if( !err.killed ) console.warn("Could not minimize the sharing notice:", err.message);
        }
        return;
    }

    // Use transparency on the desktop to avoid focus flicker in N64 and 3DS games.
    for( let i=0; i<SHARING_PROMPT_MAX_TRIES; i++ ) {
        if( (await execPromise(ACTIVE_WINDOW_COMMAND)).includes(SHARING_PROMPT) ) {
            await execPromise(SHARING_PROMPT_TRANSPARENT_COMMAND);
            break;
        }
        await menuPage.waitForTimeout(SHARING_PROMPT_DELAY_TIME);
    }
}

/**
 * Go to the home menu.
 * @returns {Promise<(boolean|string)>} An error message if there was an error, or an object indicating if we paused if not.
 */
async function goHome(temporary = false) {
    stopLaunchCover();
    const emulator = currentEmulator;
    const playtime = recordCurrentPlaytime;
    const leavingGame = gameHasInput();
    const leavingDos = leavingGame && currentSystem === SYSTEM_DOS;
    const gameChanged = () => emulator !== currentEmulator || playtime !== recordCurrentPlaytime;
    if( !menuPage || menuPage.isClosed() ) {
        return Promise.resolve(ERROR_MESSAGES.menuPageClosed);
    }

    if( emulator && emulator !== true ) emulator.menuRequested = true;
    stopFullscreenChecks();

    if( emulator && emulator.speed ) await emulator.speed.stop();
    await ensurePipNotFullscreen();

    const needsPause = leavingGame || !await menuPageIsActive();
    if( gameChanged() ) return { didPause: false };
    if( !dedicatedMenuWindow ) await execPromise(FOCUS_CHROMIUM_COMMAND);
    try {
        if( gameChanged() ) return { didPause: false };
        await menuPage.bringToFront();
        if( gameChanged() ) return { didPause: false };
        // these functions will check if they are applicable
        // so don't worry about returning their error messages, because some will inevitably have them
        if( needsPause ) {
            await pauseGame(emulator, playtime);
            if( gameChanged() ) return { didPause: false };
            // A DOS game can map its main window while Home is waiting to pause the splash.
            if( leavingDos && emulator.menuRequested ) await menuPage.bringToFront();
            if( currentEmulator && isBrowserOrClone(currentSystem) && browsePage && !browsePage.isClosed() ) await browsePage.evaluate( () => document.exitFullscreen() );
        }
        if( !gameChanged() ) await pauseRemoteMedia();
    }
    catch(err) {
        if( currentSystem === "steam" ) console.warn("Could not pause the Steam game:", err.message);
    }

    if( gameChanged() ) return { didPause: false };
    currentGameStart = null;
    await stopUpdatePlaytime();
    if( emulator !== currentEmulator || recordCurrentPlaytime !== null ) return { didPause: false };
    if( !temporary ) await syncMenuInput();
    await syncPipWindow();

    return Promise.resolve( { "didPause": needsPause } );
}

/**
 * Get the total playtime.
 * @param {Object} game - The game object as returned from the server.
 * @returns {Object} An object with a key for totalPlaytime, totalSessions, and most recent playtime.
 */
 function getTotalPlaytime(game) {
    let totalPlaytime = 0;
    let totalSessions = 0;
    let mostRecentPlaytime = 0;
    if( game.isFolder ) {
        let gameKeys = Object.keys(game.games);
        for( let i=0; i<gameKeys.length; i++ ) {
            let result = game.games[gameKeys[i]].playtimeInfo;
            totalPlaytime += result.totalPlaytime;
            totalSessions += result.totalSessions;
            mostRecentPlaytime = Math.max(mostRecentPlaytime, result.mostRecentPlaytime);
        }
    }
    else if( Array.isArray(game.sessions) ) {
        for( const session of game.sessions ) {
            if( !Array.isArray(session) || !session[0] || !session[1] ) continue;
            const start = Number(session[0]), end = Number(session[1]);
            if( !Number.isFinite(start) || !Number.isFinite(end) ) continue;
            totalPlaytime += Math.max(0, end - start);
            totalSessions += 1;
            mostRecentPlaytime = Math.max(mostRecentPlaytime, end);
        }
    }
    return {
        totalPlaytime: totalPlaytime,
        totalSessions: totalSessions,
        mostRecentPlaytime: mostRecentPlaytime
    };
}

/**
 * Sleep.
 * @param {string} ms - The number of milliseconds to sleep.
 * @returns {Promise} A promise that resolves after sleeping.
 */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Refresh game previews in the background. Several catalog scans may request the
 * same game, and IGDB limits how quickly we can rematch an existing library.
 */
function fetchGameData(system, game, parents, currentMetadata, force) {
    const platforms = PLATFORM_LOOKUP[system];
    if( sambaOn || !platforms || !IGDB_CLIENT_ID || !IGDB_CLIENT_SECRET ) return;
    if( currentMetadata && (currentMetadata.status || (!force && gamePreviewIsFresh(currentMetadata))) ) return;
    const filename = generateGameMetaDataLocation(system, game, parents);
    if( pendingGamePreviews.has(filename) ) return pendingGamePreviews.get(filename);
    if( !force && gamePreviewRetryAfter.get(filename) > Date.now() ) return;
    gamePreviewRetryAfter.delete(filename);

    const job = gamePreviewQueue.then(async () => {
        const metadata = await readMetadataFile(filename);
        if( metadata.status || metadata.isPlaylist || (!force && gamePreviewIsFresh(metadata)) ) return;
        await refreshGamePreview(system, game, parents, platforms, metadata);
    }).catch(err => {
        if( err.code !== "ENOENT" ) gamePreviewRetryAfter.set(filename, Date.now() + 5 * 60 * 1000);
    }).finally(() => pendingGamePreviews.delete(filename));
    pendingGamePreviews.set(filename, job);
    gamePreviewQueue = job.then(() => sleep(IGDB_REQUEST_INTERVAL_MS));
    return job;
}

function gamePreviewIsFresh(metadata) {
    return metadata.igdbMatchVersion === IGDB_MATCH_VERSION && metadata.lastFetched > Date.now() - ONE_WEEK_MILLISECONDS;
}

async function refreshGamePreview(system, game, parents, platforms, metadata) {
    const query = gameSearchQuery(game, platforms);
    if( !query ) return;
    const headers = await getIgdbHeaders();
    if( typeof headers === "string" ) throw new Error("IGDB authentication unavailable");
    async function candidatesFor(payload) {
        const {data} = await axios.post(GAMES_ENDPOINT, payload, {headers, timeout: 10000});
        if( !Array.isArray(data) ) throw new Error("Invalid IGDB response");
        return data;
    }
    const candidates = await candidatesFor(query);
    const preferredPlatform = preferredGamePlatform(system, metadata.rom);
    let match = selectGameMatch(game, platforms, candidates, preferredPlatform);
    if( !match ) {
        const fallback = gameFallbackQuery(game, platforms);
        if( fallback ) {
            await sleep(IGDB_REQUEST_INTERVAL_MS);
            const additional = await candidatesFor(fallback);
            match = selectGameMatch(game, platforms, candidates.concat(additional), preferredPlatform);
        }
    }
    let cover = null;
    if( match && match.cover ) {
        const {image_id, width, height} = match.cover;
        if( typeof image_id === "string" && /^[\w-]+$/.test(image_id) &&
            Number.isInteger(width) && width > 0 && Number.isInteger(height) && height > 0 ) {
            const filename = path.join(generateGameDir(system, game, parents), COVER_FILENAME);
            const url = "/" + path.relative(WORKING_DIR, filename).split(path.sep).map(encodeURIComponent).join("/") + "?image=" + image_id;
            cover = {url, width, height};
            if( !metadata.cover || metadata.cover.url !== url || !await fsExtra.pathExists(filename) ) {
                const image = await axios.get("https://images.igdb.com/igdb/image/upload/t_cover_big/" + image_id + ".jpg", {
                    responseType: "arraybuffer", timeout: 10000, maxContentLength: 4 * 1024 * 1024
                });
                const bytes = image.data;
                if( !Buffer.isBuffer(bytes) || bytes[0] !== 0xff || bytes[1] !== 0xd8 ) throw new Error("Invalid IGDB artwork");
                const temporary = filename + "." + process.pid + ".tmp";
                try {
                    await fsExtra.writeFile(temporary, bytes);
                    await fsExtra.rename(temporary, filename);
                } finally {
                    await fsExtra.remove(temporary);
                }
            }
        }
    }
    await updateGameMetaData(system, game, parents, current => {
        if( current.rom !== metadata.rom || current.status || current.isPlaylist ) return {};
        return {
            igdbMatchVersion: IGDB_MATCH_VERSION,
            igdbGameId: match && match.id,
            lastFetched: Date.now(),
            name: match && match.name,
            summary: (match && match.summary) || null,
            releaseDate: (match && match.first_release_date) || null,
            cover
        };
    });
    catalogPreviewsChanged = true;
}

/**
 * Get the IGDB headers.
 * @returns {Promise<Object|string>} - The object that can be uses as the headers for IGDB requests or an error message.
 */
async function getIgdbHeaders() {
    if( !IGDB_CLIENT_ID || !IGDB_CLIENT_SECRET ) {
        return Promise.resolve(ERROR_MESSAGES.noApiKey);
    }

    let timeSeconds = Math.floor(Date.now()/1000);
    let needsFetch = false;
    let igdbContent = {};
    try {
        igdbContent = JSON.parse( (await fsExtra.readFile(IGDB_PATH)).toString() );
        let expires = igdbContent.expires;
        if( timeSeconds >= expires ) {
            needsFetch = true;
        }
    }
    catch(err) {
        // file malformed or does not exist
        needsFetch = true;
    }

    if( needsFetch ) {
        try {
            let fetched = await axios.post( IGDB_TWITCH_OAUTH_URL, null, {timeout: 10000} );
            if( fetched.data ) {
                igdbContent = fetched.data;
                igdbContent.expires = igdbContent.expires_in + timeSeconds;
                delete igdbContent.expires_in;
                delete igdbContent.token_type;
                igdbContent.Authorization = "Bearer " + igdbContent.access_token;
                delete igdbContent.access_token;
                await fsExtra.writeFile( IGDB_PATH, JSON.stringify(igdbContent) );
            }
            else {
                return Promise.resolve(ERROR_MESSAGES.couldNotFetchIGDBInfo);
            }
        }
        catch(err) {
            return Promise.resolve(ERROR_MESSAGES.couldNotFetchIGDBInfo);
        }
    }

    delete igdbContent.expires;
    igdbContent["Client-ID"] = IGDB_CLIENT_ID;
    return Promise.resolve(Object.assign( igdbContent, IGDB_HEADERS ));
}

/**
 * Get the Twitch headers.
 * We need a user access token as opposed to an app access token.
 * https://dev.twitch.tv/docs/authentication/getting-tokens-oauth/#oauth-authorization-code-flow
 * @returns {Promise<Object|string>} - The object that can be uses as the headers for Twitch requests or an error message.
 */
async function getTwitchHeaders() {
    if( !IGDB_CLIENT_ID || !IGDB_CLIENT_SECRET ) {
        return Promise.resolve(ERROR_MESSAGES.noApiKey);
    }

    let twitchContent = null;
    // refresh the token
    try {
        twitchContent = JSON.parse( await fsExtra.readFile(TWITCH_PATH).toString() );
        let fetched = await axios.post( TWITCH_REFRESH_TOKEN_URL + twitchContent.refresh_token );
        if( fetched.data ) {
            twitchContent = {
                refresh_token: fetched.data.refresh_token,
                access_token: fetched.data.access_token
            }
            await fsExtra.writeFile( TWITCH_PATH, JSON.stringify(twitchContent) );
        }
        else {
            return Promise.resolve(ERROR_MESSAGES.couldNotFetchTwitchInfo);
        }
    }
    // get a new token
    catch(err) {
        if( !TWITCH_CODE ) return Promise.resolve(ERROR_MESSAGES.noTwitchCode);
        // We have a code, we need to fetch the access tokens for the first time
        try {
            let fetched = await axios.post( TWITCH_CODE_TO_TOKEN_URL );
            if( fetched.data ) {
                twitchContent = {
                    refresh_token: fetched.data.refresh_token,
                    access_token: fetched.data.access_token
                }
                await fsExtra.writeFile( TWITCH_PATH, JSON.stringify(twitchContent) );
            }
            else {
                return Promise.resolve(ERROR_MESSAGES.invalidTwitchCode);
            }
        }
        catch(err) {
            return Promise.resolve(ERROR_MESSAGES.invalidTwitchCode);
        }
    }

    return Promise.resolve(Object.assign( {
        "Authorization": "Bearer " + twitchContent.access_token,
        "Client-Id": IGDB_CLIENT_ID
    }, TWITCH_HEADERS ));
}

/**
 * Check if updates are available.
 * @returns {Promise<boolean>} A promise containing true if updates are available.
 */
async function guystationHasUpdates() {
    try {
        await execPromise( GIT_FETCH_COMMAND );
        let updatesAvailable = parseInt((await execPromise( GIT_UPDATES_AVAILABLE_COMMAND )).toString());
        if( updatesAvailable ) {
            return Promise.resolve(true);
        }
        else {
            return Promise.resolve(false);
        }
    }
    catch(err) {
        return Promise.resolve(false);
    }
}

/**
 * Update guystation to the latest version.
 * @returns {Promise<boolean>} False.
 */
async function updateGuystation() {
    await execPromise( GIT_PULL_COMMAND );
    await execPromise( NPM_INSTALL_COMMAND );
    return Promise.resolve(false);
}

/**
 * Restart guystation.
 * @returns {boolean|string} An error message if there is an error, false if not.
 */
function restartGuystation() {
    if( currentEmulator || shadowLaunch.running() ) {
        return ERROR_MESSAGES.gameBeingPlayed;
    }
    for( let id of clientSocketIds ) {
        disconnectVirtualGamepad( id ); // Disconnect the virtual gamepad.
    }
    proc.spawn("sh", ["-c", RESTART_GUYSTATION_COMMAND, "guystation-restart", ...process.argv.slice(2)], { detached: true });
    setImmediate(stopGuystation);
    return false;
}

/**
 * Reboot the computer guystation is running on.
 * @returns {boolean} False.
 */
function rebootGuystation() {
    try {
        proc.execSync( REBOOT_GUYSTATION_COMMAND );
    }
    catch(err) { /* seems like this command throws an error all the time, but it's probably safe to ignore */ }
    return false;
}

// Chat is polled every second. Serve each uploaded thumbnail separately
// while it's referenced by the current chat history.
function serveMessageIcon(req, res) {
    chat.icon(req.params.key, res);
}

/**
 * Send a message.
 * @param {Object} message - The message object to send.
 * @param {Object} message.user - The user who sent the message.
 * @param {string} [message.user.name] - Temporary display name for this conversation.
 * @param {string} message.user.id - The sending browser's notification ID.
 * @param {string} message.content - The content of the message.
 * @param {Object} player - The active profile on the sending device.
 * @param {Object} [file] - A completed upload owned by the server.
 * @returns {boolean|string} An error message if there is an error, false if not.
 */
function sendMessage(message, player, file) {
    if( !message || typeof message.content !== "string" || (!message.content && !file) || !message.user ||
        typeof message.user.id !== "string" || !message.user.id ) {
        return ERROR_MESSAGES.invalidMessage;
    }
    const alias = typeof message.user.name === "string" ? message.user.name.trim().slice(0, 32) : "";
    const user = {id: message.user.id, name: alias || player.name};
    const entry = {user, content: message.content};
    let photo;
    // Snapshot the sender at send time. A profile edit must not relabel earlier messages.
    if( player.icon && player.icon.startsWith("data:image/jpeg;base64,") ) {
        photo = Buffer.from(player.icon.slice("data:image/jpeg;base64,".length), "base64");
        user.icon = "/message-icon/" + hash(player.icon);
    }
    else if( player.icon ) user.icon = player.icon;
    try { chat.append(entry, photo, file); }
    catch (err) { return "Couldn’t save the message. Check the station’s free space."; }
    return false;
}

/**
 * Set controls for multiple controllers.
 * @param {Array} controllers - An array with values that can be used for setControls.
 * @returns {Promise} A promise containing false.
 */
async function setMultipleControls( controllers, io, catalog ) {
    controllers = controllers.slice().sort((a, b) => b.controller - a.controller);
    for( let controller of controllers ) {
        const error = await setControls( controller.systems, controller.values, controller.controller, controller.nunchuk, controller.noExtension, io, catalog );
        if( error ) return error;
    }
    return Promise.resolve(false);
}

/**
 * Set the controls for a system.
 * Note: We have a limited number of controls available, this is supposed to be a quick method to try
 * to set as many as possible.
 * For buttons a key will simply be the keycode, a gamepad button will be the button number, and the axis will be a number followed by a plus or minus sign.
 * example:
 * setControls( "n64", {
 *   {
 *     "A": [
 *       {
 *         "button": 1,
 *         "type": "button"
 *       },
 *       {
 *         "button": [118],
 *         "type": "key"
 *       }
 *     ],
 *     "Axis X-": [
 *       {
 *         "button": ["0-"],
 *         "type": "axis"
 *       }
 *     ]
 *   }
 * } );
 * @param {Array<string>} system - The systems to set controls for.
 * @param {Object} values - An object with keys being GuyStation buttons and values being an array of objects (each item is another control) containing a key for type and the button (can be axis+-/key) to set them to, or an array for multiple values (will be inserted for each $CONTROL in the control format) relating to a single control (note: we really only should ever receive one value, and we'll only use the first value - search for controlButtons for more).
 * @param {number} [controller] - The controller number to set controls for. 0,1,2, etc.
 * @param {boolean} [nunchuk] - True if we are setting the Wii to use the nunchuk extension.
 * @param {boolean} [noExtension] - True if there should be no Wii extension.
 * @returns {Promise<boolean|string>} A promise containing an error message if there is an error, false if not.
 */
async function setControls( systems, values, controller=0, nunchuk=false, noExtension=false, io=fsExtra, catalog=systemsDict ) {
    if( systems.includes("steam") ) return "Configure Steam controllers with Steam Input";

    for( let system of systems ) {

        if( !catalog[system] && system !== MENU ) return Promise.resolve(ERROR_MESSAGES.noSystem);

        if( isBrowserOrClone(system) || system === MENU ) { // browser is a simple, special case as it is controlled completely by us
            // unset keys will be deleted (search for: delete no control)
            let controlsObj = {};
            for( let key in values ) {
                for( let value of values[key] ) {
                    if( value && (value.type === AXIS_CONTROL_TYPE || value.type === BUTTON_CONTROL_TYPE) ) {
                        if( !controlsObj[key] ) controlsObj[key] = [];
                        let newVal = (value.chrome || value.chrome === 0) ? value.chrome : value.button;
                        if( typeof newVal === OBJECT_TYPE ) newVal = newVal[0];
                        controlsObj[key].push( newVal );
                    }
                }
            }
            if( isBrowserOrClone(system) ) {
                await fsExtra.writeFile( BROWSER_GAMEPAD_PATH, JSON.stringify(controlsObj) );
                browserControlsCache = controlsObj;
                if( browser ) {
                    await Promise.all((await browseTabs()).map(page => page.evaluate(mapping => {
                        if( document.guystationSetBrowserMapping ) return document.guystationSetBrowserMapping(mapping);
                    }, controlsObj).catch(() => {})));
                }
            }
            else {
                await menuPage.evaluate( (controlsObj) => {
                    window.localStorage.guystationJoyMapping = controlsObj;
                    joyMapping = JSON.parse(window.localStorage.guystationJoyMapping);
                }, JSON.stringify(controlsObj) );
            }
            continue;
        }
        // end browser special section

        if( !catalog[system].config ) return Promise.resolve(ERROR_MESSAGES.configNotAvailable);
        const controllers = catalog[system].config.controllers;
        if( controller && (!controllers || !controllers[controller]) ) continue;
        // Existing installations may still list four ports for the two-port OnePAD plugin.
        if( system === SYSTEM_PS2 && controller >= 2 ) continue;

        // Read all the config files
        let configFiles = await Promise.all(catalog[system].config.files.map( async file => {
            if( !(await io.exists(file)) ) {
                await io.ensureDir(path.dirname(file));
                if( system === SYSTEM_SG ) {
                    const defaults = path.join(path.dirname(catalog[system].command), "default.cfg");
                    if( await fsExtra.pathExists(defaults) ) return fsExtra.readFile(defaults, "utf8");
                }
                return "";
            }

            return io.readFile(file, "utf8");
        } ));

        const rootOnly = system === SYSTEM_NES || system === SYSTEM_PS2;
        const separator = rootOnly || system === SYSTEM_PSP || system === SYSTEM_NGC ? " = " : "=";
        const documents = configFiles.map(text => system === SYSTEM_SG ? readBlastemConfig(text) : readEzNativeIni(text, rootOnly, separator));
        const configs = documents.map(document => document.values);
        let controls = catalog[system].config.controls;
        if( system === SYSTEM_PS1 ) {
            setPcsxrControls(configs[0], controls, values, Number(controller));
            const result = documents[0].stringify();
            if( result !== configFiles[0] ) await io.writeFile(catalog[system].config.files[0], result);
            continue;
        }
        // control formats will map the common user expect values of "key", "button", and "axis" to whatever they are listed as in the ini file (e.g. "Keyboard")
        let controlFormat = catalog[system].config.controlFormat;
        let citraProfilePrefix;
        if( system == SYSTEM_3DS ) {
            let config = configs[0];
            if( !config.Controls ) config.Controls = {};
            if( !config.UI ) config.UI = {};

            let profileCount = Number(config.Controls["profiles\\size"]);
            if( !Number.isInteger(profileCount) || profileCount < 1 ) {
                // Citra reads old single-profile files directly from Controls until it creates the array.
                for( const key of Object.keys(config.Controls) ) {
                    if( key.startsWith("profiles\\") || key === "profile" || key === "profile\\default" ) continue;
                    const target = "profiles\\1\\" + key;
                    if( !(target in config.Controls) ) config.Controls[target] = config.Controls[key];
                }
                profileCount = 1;
                config.Controls["profiles\\size"] = profileCount;
            }
            const selected = Number(config.Controls.profile);
            const active = config.Controls["profile\\default"] !== "true" && Number.isInteger(selected)
                ? Math.max(0, Math.min(selected, profileCount - 1)) : 0;
            citraProfilePrefix = "profiles\\" + (active + 1) + "\\";
        }

        if( system === SYSTEM_NDS ) setDesmumeControls(configs[0], controls, values);
        const bindingsByAction = new Map();
        const updatedSticks = new Set();
        const previousPorts = system === SYSTEM_N64 ? mupenPorts(configs[0], controllers) : null;
        let seenFinalValues = {};
        // for each of the controls listed
        for( let control in controls ) {

            // get the value of the control from the values object
            // this is what we will set the value to
            // we have two seperate objects, the usercontrol object provided by the user telling us what to enter
            // and the controlInfo object from the system metadata guiding us on how to enter it
            if( system === SYSTEM_NDS && controls[control].keyboardKeys ) continue;
            let userControls = values[control];

            if( userControls ) {
                let controlParts = [];
                let keyControlParts = [];
                const controlInfo = { ...controls[control], actualControl: control };
                let config = controlInfo.iniIndex ? configs[controlInfo.iniIndex] : configs[0];

                // we know we he have keys for everything, but we might not have nunchukKeys
                const useNunchukKeys = system === SYSTEM_WII && nunchuk && control !== SCREENSHOT_CONTROL;
                if( useNunchukKeys && !controlInfo.nunchukKeys ) continue;
                if( system === SYSTEM_3DS && controlInfo.controlsRegex ) {
                    const [section, firstProfileKey] = controlInfo.keys;
                    const name = firstProfileKey.replace("profiles\\1\\", citraProfilePrefix);
                    if( !updatedSticks.has(name) ) {
                        const directions = Object.entries(controls).filter(([, info]) => info.keys[1] === firstProfileKey);
                        const useDefault = config[section][name + "\\default"] === "true";
                        config[section][name] = updateCitraStick(useDefault ? "" : config[section][name], directions, values);
                        config[section][name + "\\default"] = false;
                        updatedSticks.add(name);
                    }
                    continue;
                }

                // values need to be cleared out that are currently mapped to this control
                // only keyboard keys are valid for PS2 right now
                // Sega Genesis also has the user controls as the keys
                if( controlInfo.values ) {
                    if( system === SYSTEM_SG ) {
                        let index = 0;
                        let newValues = {};
                        for( let keySet of [controlInfo.buttonKeys, controlInfo.axisKeys, controlInfo.keyboardKeys] ) {
                            if( keySet ) {
                                // while ps2 games have all their keys at the root, we have to drill down to all the options for bindings for sega genesis
                                let configRoot = config;
                                for( let i=0; i<keySet.length; i++) {
                                    let currentKey = keySet[i];
                                    if( controller && controllers && currentKey.match(controllers[0]) ) currentKey = keySet[i].replace(controllers[0], controllers[controller]);
                                    if( !(currentKey in configRoot) ) configRoot[currentKey] = {};
                                    configRoot = configRoot[currentKey];
                                }
                                let value = controlInfo.values[0];
                                if( controllers && value.match(".n.") && index === 2 ) value = value.replace(".n.", "."+(parseInt(controllers[controller]) + 1)+"."); // THIS IS SPECIAL CUSTOM CODE FOR SEGA GENESIS SINCE CONTROLLER 0 IS 0 IN SOME PLACES AND 1 IN OTHERS
                                // we have drilled down to axes or buttons, now get each one
                                // delete no control
                                for( let keyName in configRoot ) {
                                    if( configRoot[keyName] === value ) { // for each control that can be set, we're going to delete what's there. keeping with the principal that if it is not set in config, it is removed.
                                        if( !seenFinalValues[value] ) {
                                            delete configRoot[keyName];
                                        }
                                    }
                                }
                                newValues[value] = true;
                            }
                            index++;
                        }
                        // Now for the next mapping that maps to this button (e.g. axis to left, we won't re-delete the previous values)
                        Object.assign( seenFinalValues, newValues );
                    }
                    else if( system === SYSTEM_PS2 ) {
                        // delete anything currently mapped to that control
                        // delete no control
                        let configKeys = Object.keys(config);
                        let value = controlInfo.values[0];
                        for(let configKey of configKeys) {
                            if( configKey.match( catalog[system].config.keyMatch + controller ) && config[configKey] == value ) {
                                // this will delete everything at first, but it will not delete keys again after we set them
                                if( !seenFinalValues[value] ) delete config[configKey];
                            }
                        }
                        seenFinalValues[value] = true;
                    }
                }
                
                if( !userControls.length ) userControls = [{}]; // this will clear out the key
                for( let userControl of userControls ) {

                    // Screenshot only allows keys (not buttons or axis)
                    if( userControl.type && userControl.type !== KEY_CONTROL_TYPE && control === SCREENSHOT_CONTROL ) continue;

                    // in this case, the values in the ini are actually the controls for the emulator
                    // the keys are all at the root level for ps2
                    // we have to drill down to the keys for genesis
                    if( controlInfo.values ) {
                        // If multiple user controls (buttons is an array), they should just be entered as another entry.
                        // If there are duplicate keys, that should just mean one control goes to multiple different genesis controls
                        if( system == SYSTEM_SG ) {
                            let keySet = userControl.type === KEY_CONTROL_TYPE ? controlInfo.keyboardKeys : userControl.type === AXIS_CONTROL_TYPE ? controlInfo.axisKeys : controlInfo.buttonKeys;
                            if( keySet ) {
                                let configRoot = config;
                                for( let i=0; i<keySet.length; i++) {
                                    let currentKey = keySet[i];
                                    if( controller && controllers && currentKey.match(controllers[0]) ) currentKey = keySet[i].replace(controllers[0], controllers[controller]);
                                    if( !(currentKey in configRoot) ) configRoot[currentKey] = {};
                                    configRoot = configRoot[currentKey];
                                }
                                let value = controlInfo.values[0];
                                if( controllers && value.match(".n.") && userControl.type === KEY_CONTROL_TYPE ) value = value.replace(".n.", "."+(parseInt(controllers[controller]) + 1)+"."); // THIS IS SPECIAL CUSTOM CODE FOR SEGA GENESIS SINCE CONTROLLER 0 IS 0 IN SOME PLACES AND 1 IN OTHERS
                                let newKey = translateButton( system, userControl, controlInfo, controlFormat, null, config, controllers, controller );
                                if( newKey ) configRoot[newKey] = value;
                            }
                        }
                        else if( system == SYSTEM_PS2 ) {
                            // PS2 only allows key values right now
                            if( userControl.type == KEY_CONTROL_TYPE ) {
                                let newKey = translateButton( system, userControl, controlInfo, controlFormat, null, config, controllers, controller );
                                if( newKey ) config[newKey] = controlInfo.values[0];
                            }
                        }
                        continue;
                    }

                    // we might have sections for both keyboard keys and gamepad keys
                    // the default keys are always gamepad
                    // note that this is different to when we can set multiple controls, both keyboard and gamepad,
                    // to a button. This is when in the config, they are actually in two seperate places.
                    let keys = controlInfo.keys;
                    if( useNunchukKeys ) keys = controlInfo.nunchukKeys;
                    let curControlParts = controlParts;
                    if( userControl.type == KEY_CONTROL_TYPE && controlInfo.keyboardKeys ) {
                        keys = controlInfo.keyboardKeys;
                        curControlParts = keyControlParts;
                    }

                    // we are going to get the innermost nested object and set it's value
                    let configSetting = config;
                    for( let i=0; i<keys.length - 1; i++) {
                        let currentKey = keys[i];
                        if( controller && controllers && currentKey.match(controllers[0]) ) currentKey = keys[i].replace(controllers[0], controllers[controller]);
                        if( !(currentKey in configSetting) ) configSetting[currentKey] = {};

                        configSetting = configSetting[currentKey];
                    }

                    let finalKey = keys[keys.length-1];
                    if( system === SYSTEM_3DS ) {
                        finalKey = finalKey.replace("profiles\\1\\", citraProfilePrefix);
                        configSetting[finalKey + "\\default"] = false;
                    }
                    // we may have a slightly different path for the specific controller
                    if( controller && controllers && finalKey.match(controllers[0]) ) finalKey = finalKey.replace(controllers[0], controllers[controller]);

                    if( curControlParts.length && system !== SYSTEM_GBA && system !== SYSTEM_PSP ) continue;
                    let binding = translateButton( system, userControl, controlInfo, controlFormat, configSetting[finalKey], config, controllers, controller, nunchuk, noExtension, catalog );
                    if( !binding && userControl !== userControls[userControls.length - 1] ) continue;
                    if( !binding && system === SYSTEM_N64 && controlInfo.controlsRegex ) {
                        binding = setMupenDirection(configSetting[finalKey], controlInfo.selfPosition);
                    }
                    if( system === SYSTEM_GBA || system === SYSTEM_PSP ) {
                        // Several form fields can feed one action, such as the GBA D-pad and left stick.
                        if( !bindingsByAction.has(finalKey) ) bindingsByAction.set(finalKey, []);
                        curControlParts = bindingsByAction.get(finalKey);
                        if( binding && !curControlParts.includes(binding) ) curControlParts.push(binding);
                    }
                    else if( binding ) curControlParts.push(binding);

                    const value = curControlParts.join(CONFIG_JOINER);
                    if( value ) configSetting[finalKey] = value;
                    else if( system === SYSTEM_3DS ) configSetting[finalKey] = control === SCREENSHOT_CONTROL ? "" : "[empty]";
                    else delete configSetting[finalKey];
                    // This needs to be here since the indicator key isn't updated until above
                    if( system === SYSTEM_SNES ) {
                        correctJoystickDevice( config, controllers, controller, [SNES_MANUAL_CONTROLLER, controlInfo.keys[controlInfo.keys.length-1]], /^Keyboard/, [SNES_MANUAL_CONTROLLER, controlInfo.keys[controlInfo.keys.length-1]], /(?<=Joystick )\d+/, 1 );
                    }
                }
            }
        }

        if( system === SYSTEM_N64 && Object.keys(values).some(key => controls[key] && key !== SCREENSHOT_CONTROL) ) {
            updateMupenDevices(configs[0], controllers, Number(controller), previousPorts);
        }
        for( const [index, document] of documents.entries() ) {
            let result = document.stringify();
            if( system === SYSTEM_PS2 && index === 0 && Object.keys(values).some(key => controls[key] && controls[key].values) ) {
                result = orderOnepadConfig(result);
            }
            if( result !== configFiles[index] ) await io.writeFile(catalog[system].config.files[index], result);
        }

    }
    return Promise.resolve(false);
}

/**
 * Translate a control from the user to what the emulator expects.
 * The user will send us a key code, a button number, or an axis+-. These then, will be mapped
 * to what the emulator expects.
 * @param {string} system - The system the controls are for.
 * @param {Object} userControl - The control information set by the user including a type key and an array of, or just a string for the button key. It can also include keys for vendor and product code for the controller.
 * @param {Object} controlInfo - The control info guide for how to put the result in the config file.
 * @param {string} controlFormat - The format for the control.
 * @param {string} currentControlValue - The current control value for the config setting. We might need to include some of it in the new value.
 * @param {Object} config - The root config object.
 * @param {Array} [controllers] - Different controller values for each player.
 * @param {number} [controller] - The controller index.
 * @param {boolean} [nunchuk] - True if the Wii extension is for a nunchuk.
 * @param {boolean} [noExtension] - True if there should be no Wii extension.
 * @returns {string} The translated value for the emulator.
 */
function translateButton( system, userControl, controlInfo, controlFormat, currentControlValue, config, controllers, controller=0, nunchuk=false, noExtension=false, catalog ) {
    let controlButtons = userControl.button;
    if( typeof controlButtons != OBJECT_TYPE ) controlButtons = [controlButtons];

    // we can have different format's for different types for more flexibility if need be
    if( typeof controlFormat == OBJECT_TYPE ) controlFormat = controlFormat[userControl.type];
    // we can have different formats for the type of button
    // for example, if we are mapping an axis on the user controller to an axis on the emulator controller
    // we may have a different format than if we are mapping an axis on the user controller to a button on the emalator controller
    if( typeof controlFormat == OBJECT_TYPE ) controlFormat = controlFormat[controlInfo.type ? controlInfo.type : BUTTON_CONTROL_TYPE];

    if( !controlFormat ) return ""; // empty control or unsupported input type

    controlButtons = [controlButtons[0]];
    if( userControl.type === KEY_CONTROL_TYPE ) {
        const key = translateEzKey(system, controlButtons[0], controlInfo.actualControl === SCREENSHOT_CONTROL);
        if( key === "" ) return "";
        controlButtons[0] = key;
    }
    // For n64, we use key(keycode)
    if( system == SYSTEM_N64 ) {
        if( controlInfo.actualControl == SCREENSHOT_CONTROL ) {
            if( !config.CoreEvents.Version ) config.CoreEvents.Version = "1.000000";
            controlFormat = CONTROL_STRING;
        } else {
            const pad = config[controllers[controller]];
            // The bundled SDL plugin discards a controller section without its version.
            if( !pad.version ) pad.version = "2.000000";
            if( pad.plugged === undefined ) pad.plugged = "True";
            pad.mode = 0;
        }
        if( controlInfo.controlsRegex ) return setMupenDirection(currentControlValue, controlInfo.selfPosition, userControl.type, controlButtons[0]);
    }
    // gba expects uppercase key names
    else if( system == SYSTEM_GBA && userControl.type == KEY_CONTROL_TYPE ) {
        const key = controlButtons[0];
        releaseVbamShortcut(config, key);
        // wxWidgets accepts a numeric key:modifier pair, including punctuation
        // that would otherwise be a binding separator or an escape character.
        if( key.length === 1 && ",;='[]\\".includes(key) ) controlButtons[0] = key.charCodeAt(0) + ":0";
    }
    // snes expects x11 key names and a space between the axis and direction
    else if( system == SYSTEM_SNES ) {
        if( userControl.type !== KEY_CONTROL_TYPE ) {
            if( !controlFormat ) return ""; // will delete
            controlFormat = controlFormat.replace("1", controller+1);
            if( userControl.type == AXIS_CONTROL_TYPE ) {
                controlButtons = controlButtons.map( function(button) {
                    let axis = button.substring(0, button.length-1);
                    let direction = button.substring(button.length-1);
                    return axis + " " + direction;
                } );
            }
        }
    }
    // For 3ds
    else if( system == SYSTEM_3DS ) {
        if( userControl.type == KEY_CONTROL_TYPE ) {
            if( controlInfo.actualControl == SCREENSHOT_CONTROL ) {
                controlFormat = CONTROL_STRING;
            }
        }
        // for mapping a user axis to a button
        else if ( userControl.type == AXIS_CONTROL_TYPE && (!controlInfo.type || controlInfo.type == BUTTON_CONTROL_TYPE) ) {
            // add the direction
            controlButtons = controlButtons.map( function(button) {
                let axis = button.substring(0, button.length-1);
                let direction = button.substring(button.length-1);
                return axis + ",direction:" + direction + ",threshold:" + (direction === "-" ? "-0.5" : "0.5");
            } );
        }

    }
    // FCEUX's screenshot shortcut is independent of the player's input device.
    else if( system === SYSTEM_NES && controlInfo.actualControl !== SCREENSHOT_CONTROL ) {

        let controllerKey = NES_DEVICE_TYPE_KEY;
        let deviceNumKey = NES_DEVICE_NUM_KEY;
        if( controller && controllers && controllerKey.match(controllers[0]) ) {
            controllerKey = controllerKey.replace(controllers[0], controllers[controller]);
            deviceNumKey = deviceNumKey.replace(controllers[0], controllers[controller]);
        }
        config[controllerKey] = userControl.type === KEY_CONTROL_TYPE ? NES_KEYBOARD : NES_JOYSTICK;
        config[deviceNumKey] = controller;

        if( userControl.type == AXIS_CONTROL_TYPE ) {
            // https://github.com/TASVideos/fceux/blob/5be92d3ee50fcdc04ec4d727cef5201fa8fba378/src/attic/pc/sdl.c#L354
            controlButtons = controlButtons.map( function(button) {
                let axis = button.substring(0, button.length-1);
                let direction = button.substring(button.length-1);
                return 0x8000|axis|(direction == DIRECTION_PLUS ? 0 : 0x4000);
            } );
        }

        correctJoystickDevice( config, controllers, controller, [NES_DEVICE_TYPE_KEY], NES_KEYBOARD, [NES_DEVICE_NUM_KEY], /\d+/ ); 
    }
    // for psp
    else if( system == SYSTEM_PSP ) {
        if( userControl.type == AXIS_CONTROL_TYPE || userControl.type == BUTTON_CONTROL_TYPE ) {

            if( !ppssppControllersMap ) ppssppControllersMap = generatePpssppControllersMap( (catalog || systemsDict)[SYSTEM_PSP].controllerDbLocation );

            let controller = ppssppControllersMap[ DEFAULT_PSP_CONTROLLER_ID ];
            // perform the similar functions to get an sdl-like guid
            if( userControl.vendor && userControl.product ) {
                // the values are hex values, we need them to be denoted as such internally
                let vendorId = parseInt("0x" + userControl.vendor);
                let productId = parseInt("0x" + userControl.product);
                let lookupString = 
                    padZeros( (vendorId & 0xFF).toString(16), 2 ) + 
                    padZeros( (vendorId >> 8).toString(16), 2 ) + "-" +
                    padZeros( (productId & 0xFF).toString(16), 2 ) + 
                    padZeros( (productId >> 8).toString(16), 2 );
                if( ppssppControllersMap[lookupString] ) {
                    controller = ppssppControllersMap[ lookupString ];
                }
            }

            const code = ppssppGamepadCode(controller, userControl.type, controlButtons[0], userControl.chrome);
            if( code == null ) return "";
            controlButtons = [code];
        }
    }
    else if( system == SYSTEM_PS2 ) {
        if( controlInfo.actualControl == SCREENSHOT_CONTROL ) {
            controlFormat = CONTROL_STRING;
        }
        else {
            controlFormat = controlFormat.replace("0", controller);
        }
    }
    else if( system == SYSTEM_SG ) {
        if( userControl.type == AXIS_CONTROL_TYPE ) {
            controlButtons = controlButtons.map( el => el.replace("-",".negative").replace("+",".positive") );
        }
    }
    // gamecube and wii
    else if( system == SYSTEM_NGC || system == SYSTEM_WII ) {
        let padKey = system == SYSTEM_NGC ? NGC_PAD_KEY : WII_PAD_KEY;
        let nonControllerPadKey = padKey;
        if( controller && controllers && padKey.match(controllers[0]) ) padKey = padKey.replace(controllers[0], controllers[controller]);
        
	    if( controlInfo.actualControl != SCREENSHOT_CONTROL) {
            if( !config[padKey] ) config[padKey] = {};

            config[padKey][NGC_DEVICE_TYPE_KEY] = NGC_GAMEPAD.replace("0", controller);

            if( system == SYSTEM_WII ) {
                config[padKey][WII_CLASSIC_KEY] = nunchuk ? WII_NUNCHUK_VALUE : WII_CLASSIC_VALUE;
                if( noExtension ) delete config[padKey][WII_CLASSIC_KEY];
                config[padKey][WII_SOURCE_KEY] = WII_SOURCE_EMULATED;
            }

            correctJoystickDevice( config, controllers, controller, [nonControllerPadKey, NGC_DEVICE_TYPE_KEY], /^XInput2/, [nonControllerPadKey, NGC_DEVICE_TYPE_KEY], /(?<=evdev\/)\d+/ ); 
        }

        // dolphin uses x11 map for keys
        if( userControl.type == KEY_CONTROL_TYPE ) {
            if( controlInfo.actualControl != SCREENSHOT_CONTROL) config[padKey][NGC_DEVICE_TYPE_KEY] = NGC_VIRTUAL_KEYBOARD;//.replace("0", controller); Multiple keyboards probably isn't what we'd excpect, so keep at 0 for device num
            else config[HOTKEY_PAD_KEY][NGC_DEVICE_TYPE_KEY] = NGC_VIRTUAL_KEYBOARD;
            correctJoystickDevice( config, controllers, controller, [nonControllerPadKey, NGC_DEVICE_TYPE_KEY], /^XInput2/, [nonControllerPadKey, NGC_DEVICE_TYPE_KEY], /(?<=evdev\/)\d+/ ); 
        }
    }

    // replace each instance of control string
    for( let controlButton of controlButtons ) {
        controlFormat = controlFormat.replace(CONTROL_STRING, controlButton);
    }
    // get rid of any extra control strings
    // we shouldn't need this. but it is a failsafe
    while( controlFormat.indexOf(CONTROL_STRING) != -1 ) controlFormat = controlFormat.replace(CONTROL_STRING,"");

    // 3DS needs them wrapped in quotes
    if( system == SYSTEM_3DS ) controlFormat = '"' + controlFormat + '"';

    return controlFormat;
}

/**
 * Correct the joystick devices.
 * Say you set player 1 to use a keyboard. Well, now if player 2 is a joystick,
 * it needs to be the joystick in port 1 rather than port 2.
 * Note this only sets those higher. i.e. if you set player 2 to joystick,
 * player 1 will not be impacted at all.
 * The value in the higher controller num should obviously already be set for this function to work.
 * @param {Object} config - The config object for the system. 
 * @param {Array} controllers - The array of controllers from the metadata.json. 
 * @param {number} controller - The controller index we are setting. 
 * @param {Array} indicatorPath - The path to the value that we'll use to see if the current controller is a keyboard.
 * @param {Regex} indicatorRegex - The regular expression to match against the value at indicatorPath to return a value if it is a keyboard.
 * @param {Array} keyPath - The path to the value that we need to change to the actual device.
 * @param {Regex} replaceRegex - The regular expression to use to replace the value located at keyPath.
 * @param {number} [actualDeviceStart] - The actual device to start on.
 */
function correctJoystickDevice( config, controllers, controller, indicatorPath, indicatorRegex, keyPath, replaceRegex, actualDeviceStart=0 ) {
    if( controllers && (controller || controller === 0) ) {
        let actualDevice = actualDeviceStart;
        for( let i=0; i<controllers.length; i++ ) {
            // Update the paths with the correct controller
            let curIndicatorPath = JSON.parse(JSON.stringify(indicatorPath));
            let curKeyPath = JSON.parse(JSON.stringify(keyPath));
            let indicatorConfig = config;
            for( let j=0; j<curIndicatorPath.length; j++ ) {
                if( curIndicatorPath[j].match(controllers[0]) ) curIndicatorPath[j] = curIndicatorPath[j].replace(controllers[0], controllers[i]);
                if( j < curIndicatorPath.length - 1 ) indicatorConfig = indicatorConfig[curIndicatorPath[j]];
                if( !indicatorConfig ) continue;
            }
            let keyConfig = config;
            for( let j=0; j<curKeyPath.length; j++ ) {
                if( curKeyPath[j].match(controllers[0]) ) curKeyPath[j] = curKeyPath[j].replace(controllers[0], controllers[i]);
                if( j < curKeyPath.length - 1 ) keyConfig = keyConfig[curKeyPath[j]];
                if( !keyConfig ) continue;
            }
            if( !indicatorConfig || !keyConfig ) continue;
            if( !(curIndicatorPath[curIndicatorPath.length-1] in indicatorConfig) || !(curKeyPath[curKeyPath.length-1] in keyConfig) ) continue;
            if( i >= controller ) keyConfig[curKeyPath[curKeyPath.length-1]] = keyConfig[curKeyPath[curKeyPath.length-1]].toString().replace(replaceRegex, actualDevice); // actual device is increased throughout the loop
            actualDevice++;
            // If the previous device uses a key for the A button, assume that it is a keyboard
            if( indicatorConfig[curIndicatorPath[curIndicatorPath.length-1]].match(indicatorRegex) ) {
                actualDevice--;
            }
        }
    }
}

/**
 * Pad a number with the specified number of zeros.
 * @param {number} number - The number to pad.
 * @param {number} totalDigits - The number of digits the number should have.
 * @returns {string} - The padded number
 */
function padZeros( number, totalDigits ) {
    for( let i=0; i<totalDigits; i++ ) {
        number = "0" + number.toString();
    }
    number = number.slice(-totalDigits);
    return number;
}

/**
 * Create the virtual gamepad.
 * Modified from here: https://github.com/hyamanieu/node-custom-virtual-gamepads/blob/master/app/virtual_gamepad.js
 * @param {string} id - The id of the connecting client.
 * @param {number} controllerNum - The controller number from a particular client.
 * @returns {Promise<boolean|string>} A promise containing an error message if there is an error, false if not.
 */
async function createVirtualGamepad( id, controllerNum ) {
    let gamepadFileDescriptor;
    try {
        gamepadFileDescriptor = await fsExtra.open(UINPUT_PATH, UINPUT_MODE);
        // This is currently set to be the same order as PADCODES on the client, and thus the default
        // order that linux expects.
        // Note that the button number is just the buttons order when they are sorted by their hex value
        // as registered with GuyStation and the emulators
        // We strongly recommend that users autoload a profile that will include a 1-1 mapping
        // e.g. (A in dolphin is button 0, B is button 1)
        // The client will detect a button press, say 2.
        // The client will see that button 2 is mapped to button 4.
        // The client will see button 4 is Y in PADCODES, and thus send a Y press to the server
        // Since this is the same order as PADCODES, we will see that Y is indeed button 4, and press it
        // button 4 may not actually be Y to the emulator, button 4 will be whatever it is set to in the EZ config
        ioctl(gamepadFileDescriptor, uinput.UI_SET_EVBIT, uinput.EV_KEY);
        ioctl(gamepadFileDescriptor, uinput.UI_SET_KEYBIT, uinput.BTN_A);
        ioctl(gamepadFileDescriptor, uinput.UI_SET_KEYBIT, uinput.BTN_B);
        ioctl(gamepadFileDescriptor, uinput.UI_SET_KEYBIT, uinput.BTN_X);
        ioctl(gamepadFileDescriptor, uinput.UI_SET_KEYBIT, uinput.BTN_Y);
        ioctl(gamepadFileDescriptor, uinput.UI_SET_KEYBIT, uinput.BTN_TL);
        ioctl(gamepadFileDescriptor, uinput.UI_SET_KEYBIT, uinput.BTN_TR);
        ioctl(gamepadFileDescriptor, uinput.UI_SET_KEYBIT, uinput.BTN_TL2);
        ioctl(gamepadFileDescriptor, uinput.UI_SET_KEYBIT, uinput.BTN_TR2);
        ioctl(gamepadFileDescriptor, uinput.UI_SET_KEYBIT, uinput.BTN_SELECT);
        ioctl(gamepadFileDescriptor, uinput.UI_SET_KEYBIT, uinput.BTN_START);
        ioctl(gamepadFileDescriptor, uinput.UI_SET_KEYBIT, uinput.BTN_MODE);
        ioctl(gamepadFileDescriptor, uinput.UI_SET_KEYBIT, uinput.BTN_THUMBL);
        ioctl(gamepadFileDescriptor, uinput.UI_SET_KEYBIT, uinput.BTN_THUMBR);
        ioctl(gamepadFileDescriptor, uinput.UI_SET_KEYBIT, uinput.BTN_DPAD_UP);
        ioctl(gamepadFileDescriptor, uinput.UI_SET_KEYBIT, uinput.BTN_DPAD_DOWN);
        ioctl(gamepadFileDescriptor, uinput.UI_SET_KEYBIT, uinput.BTN_DPAD_LEFT);
        ioctl(gamepadFileDescriptor, uinput.UI_SET_KEYBIT, uinput.BTN_DPAD_RIGHT);
        ioctl(gamepadFileDescriptor, uinput.UI_SET_EVBIT, uinput.EV_ABS);
        ioctl(gamepadFileDescriptor, uinput.UI_SET_ABSBIT, uinput.ABS_X);
        ioctl(gamepadFileDescriptor, uinput.UI_SET_ABSBIT, uinput.ABS_Y);
        ioctl(gamepadFileDescriptor, uinput.UI_SET_ABSBIT, uinput.ABS_RX);
        ioctl(gamepadFileDescriptor, uinput.UI_SET_ABSBIT, uinput.ABS_RY);
        // hat axis
        //ioctl(gamepadFileDescriptor, uinput.UI_SET_ABSBIT, uinput.ABS_HAT0X);
        //ioctl(gamepadFileDescriptor, uinput.UI_SET_ABSBIT, uinput.ABS_HAT0Y);
        let uidev = new uinputStructs.uinput_user_dev;
        let uidev_buffer = uidev.ref();
        uidev_buffer.fill(0);
        uidev.name = Array.from(VIRTUAL_GAMEPAD_NAME);
        uidev.id.bustype = uinput.BUS_USB;
        uidev.id.vendor = 0x3;
        uidev.id.product = 0x3;
        uidev.id.version = 2;
        for( let axis of [uinput.ABS_X, uinput.ABS_Y, uinput.ABS_RX, uinput.ABS_RY/*, uinput.ABS_HAT0X, uinput.ABS_HAT0Y*/] ) {
            uidev.absmax[axis] = 128;
            uidev.absmin[axis] = -128;
            uidev.absfuzz[axis] = 0;
            uidev.absflat[axis] = 15;
        }
        await fsExtra.write(gamepadFileDescriptor, uidev_buffer, 0, uidev_buffer.length, null);
        ioctl(gamepadFileDescriptor, uinput.UI_DEV_CREATE);
    }
    catch(err) {
        if( gamepadFileDescriptor !== undefined ) await fsExtra.close(gamepadFileDescriptor).catch(console.error);
        return ERROR_MESSAGES.couldNotCreateGamepad;
    }
    if( !gamepadFileDescriptors[id] ) gamepadFileDescriptors[id] = {};
    gamepadFileDescriptors[id][controllerNum] = gamepadFileDescriptor;
    return false;
}

/**
 * Disconnect the virtual gamepad.
 * Modified from here: https://github.com/hyamanieu/node-custom-virtual-gamepads/blob/master/app/virtual_gamepad.js
 * @param {string} id - The id of the connecting client.
 * @returns {Promise<boolean|string>} A promise containing an error message if there is an error, false if not.
 */
async function disconnectVirtualGamepad( id ) {
    let idControllers = gamepadFileDescriptors[id];
    if( !idControllers ) {
        return Promise.resolve(ERROR_MESSAGES.gamepadNotConnected);
    }
    delete gamepadFileDescriptors[id];
    for( let controllerNum in idControllers ) {
        let gamepadFileDescriptor = idControllers[controllerNum];
        ioctl(gamepadFileDescriptor, uinput.UI_DEV_DESTROY);
        await fsExtra.close(gamepadFileDescriptor);
    }
    return Promise.resolve(false);
}

/**
 * Create a gamepad event.
 * Modified from here: https://github.com/hyamanieu/node-custom-virtual-gamepads/blob/master/app/virtual_gamepad.js
 * @param {Object} event - The gamepad event from the client.
 * @param {Object} gamepadFileDescriptor - The file descriptor for the current controller.
 * @returns {Promise} A promise containing false.
 */
async function createGamepadEvent(event, gamepadFileDescriptor) {
    if( gamepadFileDescriptor ) {
        let now = Date.now();
        let ev = new uinputStructs.input_event;
        ev.type = event.type;
        ev.code = event.code;
        ev.value = event.value;
        ev.time.tv_sec = Math.floor(now / 1000);
        ev.time.tv_usec = (now % 1000) * 1000;
        let ev_buffer = ev.ref();
        let sync = new uinputStructs.input_event;
        sync.type = 0;
        sync.code = 0;
        sync.value = 0;
        sync.time.tv_sec = ev.time.tv_sec;
        sync.time.tv_usec = ev.time.tv_usec;
        let ev_end_buffer = sync.ref();
        try {
            await fsExtra.write(gamepadFileDescriptor, ev_buffer, 0, ev_buffer.length, null);
        }
        catch(err) {}
        try {
            await fsExtra.write(gamepadFileDescriptor, ev_end_buffer, 0, ev_end_buffer.length, null);
        }
        catch(err) {}
    }
    return Promise.resolve();
}

/**
 * Add an EZ Control Profile.
 * @param {string} name - The name of the profile.
 * @param {Object} profile - The profile info.
 * @returns {Promise<(boolean|string)>} A promise containing an error message if there is one or false if there is not.
 */
async function addEzControlProfile( name, profile ) {
    if( !name || !profile ) return Promise.resolve(ERROR_MESSAGES.invalidProfile);
    await loadEzControlsProfiles();
    profilesDict[name] = profile;
    await saveEzControlsProfiles();
    return Promise.resolve(false);
}

/**
 * Delete an EZ Control Profile.
 * @param {string} name - The name of the profile.
 * @returns {Promise<(boolean|string)>} A promise containing an error message if there is one or false if there is not.
 */
async function deleteEzControlProfile( name ) {
    if( !name ) return Promise.resolve(ERROR_MESSAGES.invalidProfile);
    await loadEzControlsProfiles();
    delete profilesDict[name];
    await saveEzControlsProfiles();
    return Promise.resolve(false);
}

/**
 * Load EZ Controls Profiles.
 * @returns {Promise} False.
 */
async function loadEzControlsProfiles() {
    if( !(await fsExtra.exists( EZ_CONTROL_PATH )) ) await saveEzControlsProfiles();
    profilesDict = JSON.parse( await fsExtra.readFile( EZ_CONTROL_PATH ) );
    return Promise.resolve(false);
}

/**
 * Save EZ Controls Profiles.
 * @returns {Promise} A promise containing false.
 */
async function saveEzControlsProfiles() {
    if( !(await fsExtra.exists( EZ_CONTROL_PATH )) ) {
        // Add the default profile
        profilesDict = DEFAULT_PROFILES_DICT;
    }
    await fsExtra.writeFile( EZ_CONTROL_PATH, JSON.stringify(profilesDict) );
    return Promise.resolve(false);
}

function gameUsesEscape() {
    return currentEmulator && !fullscreenPip &&
        (currentSystem === SYSTEM_PC || currentSystem === SYSTEM_DOS || currentSystem === "steam");
}

// Keep physical key repeats, different viewers and separate plays of a game
// from combining into one double tap.
function doubleGameEscape(source) {
    const previous = escapeTaps.get(source);
    const now = Date.now();
    if( previous && previous.emulator === currentEmulator && previous.playtime === recordCurrentPlaytime &&
        now - previous.time <= ESCAPE_DOUBLE_TAP_MS ) {
        escapeTaps.delete(source);
        return true;
    }
    const tap = {emulator: currentEmulator, playtime: recordCurrentPlaytime, time: now};
    escapeTaps.set(source, tap);
    setTimeout(() => {
        if( escapeTaps.get(source) === tap ) escapeTaps.delete(source);
    }, ESCAPE_DOUBLE_TAP_MS).unref();
    return false;
}

function localEscape(down) {
    // XInput observes the real keyboard and the X11 events we send for a viewer.
    if( (down && sendingGameEscape) || down === localEscapeDown ) return;
    localEscapeDown = down;
    if( down && (!gameUsesEscape() || doubleGameEscape(localEscapeSource)) ) return homeFromEscape();
}

async function homeFromEscape() {
    if( hookLocked || !(currentEmulator || fullscreenPip) ) return;
    hookLocked = true;
    try {
        if( !await switch2Stream.consumesMappedEscape() ) await goHome();
    }
    catch(err) { console.error(err); }
    finally { hookLocked = false; }
}

// One byte per Escape transition. Closing the parent pipe stops the helper.
const escapeMonitor = proc.spawn(path.resolve("node_modules/.guystation/escape-monitor"), [],
    {stdio: ["pipe", "pipe", "inherit"]});
escapeMonitor.stdout.on("data", states => {
    for( const state of states ) localEscape(state === 1);
});
escapeMonitor.on("error", err => console.error("Cannot monitor Escape. Run npm run install to rebuild the helper.", err));
escapeMonitor.on("exit", () => {
    if( !stoppingGuystation ) console.error("Escape monitor stopped. Check the X11 display and XInput extension.");
});

// Signal server section
let streamerMediaReady = false;
let clientJoined = false;
let SERVER_ID = "server";
let serverSocketId;
let clientSocketIds = [];
let clientNoDataChannels = {};
const screencastPointers = new Map();
const screencastViewers = new Map();
let startedClientIds = [];
const cancelStreamingTimeouts = new Map();
let disconnectControllerTimeouts = {};
// The signal server is also used as an rmtp converter, those variables are below
let ffmpegProcess = null;
let feedStream = false;
io.on('connection', function(socket) {
    shadowLaunch.attach(socket);
    socket.emit("shadow-systems", shadowLaunch.supportedSystems);
    socket.emit("shadow-players", shadowLaunch.playerCounts);
    socket.emit("shadow-locks", shadowLaunch.locks());
    socket.emit("shadow-games", shadowLaunch.games());
    socket.emit("switch2-controller-active", switch2Stream.isActive());
    socket.on("menu-fullscreen", async (fullscreen, reply) => {
        if( typeof reply !== "function" ) return;
        if( (fullscreen !== null && typeof fullscreen !== "boolean") || stoppingGuystation ||
            !menuPage || menuPage.isClosed() ) return reply(null);
        try { reply(await applyBrowserWindowMode(menuPage, fullscreen)); }
        catch(err) { reply(null); }
    });
    socket.on("connect-screencast-streamer", function() {
        if( !serverSocketId && cancelStreamingTimeouts.size ) {
            console.log("screencast streamer connected");
            serverSocketId = socket.id;
        }
    } );
    // we have to wait for the following two events until we are ready
    // to start streaming
    socket.on("streamer-media-ready", function(media) {
        if( socket.id !== serverSocketId ) return;
        console.log("screencast media ready");
        streamerMediaReady = true;

        // we need to wait until Chrome is recording before we can do this.
        if( !media || media.audio !== false ) bindOutputToChromeInput();

        if( clientJoined ) {
            for( let clientSocketId of clientSocketIds.filter( el => !startedClientIds.includes(el) ) ) {
                startScreencast(clientSocketId);
            }
        }
    } );
    socket.on("screencast-capture-ended", function() {
        if( socket.id !== serverSocketId ) return;
        for( const id of Array.from(cancelStreamingTimeouts.keys()) ) {
            io.to(id).emit("screencast-capture-ended");
            stopScreencast(id).catch(console.error);
        }
    });
    function attachViewer(id, token) {
        socket.screencastViewerId = id;
        screencastViewers.set(id, {token, socket});
        socket.notifyViewerChange();
        socket.emit("screencast-viewer", {id, token});
        socket.emit("screencast-speed", currentEmulator && currentEmulator.speed ?
            currentEmulator.speed.state() : {shadow: false, available: false, active: false});
    }
    // A signaling reconnect can leave WebRTC and the original controller ports alive.
    // Reattach before Socket.IO replays buffered inputs. The viewer ID alone is not proof of ownership.
    const resume = socket.handshake.auth && socket.handshake.auth.screencast;
    const previous = resume && screencastViewers.get(resume.id);
    if( previous && previous.token === resume.token && cancelStreamingTimeouts.has(resume.id) ) {
        const id = resume.id;
        previous.socket.leave(id);
        socket.join(id);
        if( startedClientIds.includes(id) && !screencastPointers.has(id) ) {
            screencastPointers.set(id, {heldButtons: new Set(), pending: Promise.resolve()});
        }
        attachViewer(id, previous.token);
    }
    socket.on("connect-screencast-client", function(message) {
        // Capture can fail before the viewer receives its connect response.
        if( !cancelStreamingTimeouts.has(socket.id) ) {
            socket.emit("screencast-capture-ended");
            return;
        }
        attachViewer(socket.id, randomBytes(16).toString("hex"));
        if( !clientSocketIds.includes(socket.id) ) {
            console.log("screencast client connected");
            clientSocketIds.push(socket.id);
            if( message.noDataChannel ) clientNoDataChannels[socket.id] = true;
            // the client will only connect
            // this will always happen after the server connect
            // since client connect is the success function when we call to server connect
            // as such, we can now tell the server to start the stream
            clientJoined = true;
            if( streamerMediaReady ) {
                for( let clientSocketId of clientSocketIds.filter( el => !startedClientIds.includes(el) ) ) {
                    startScreencast(clientSocketId);
                }
            }
        }
    } );
    socket.on("sdp", function(message) {
        if( socket.id == serverSocketId ) {
            io.to(message.id).emit("sdp", { "id": SERVER_ID, "sdp": message.description });
        }
        else if( clientSocketIds.includes(socket.screencastViewerId) ) {
            io.to(serverSocketId).emit("sdp", { "id": socket.screencastViewerId, "sdp": message.description, "scale": message.scale } );
        }
    } );
    socket.on("ice", function(message) {
        if( socket.id == serverSocketId ) {
            io.to(message.id).emit("ice", { "id": SERVER_ID, "ice": message.candidate });
        }
        else if( clientSocketIds.includes(socket.screencastViewerId) ) {
            io.to(serverSocketId).emit("ice", { "id": socket.screencastViewerId, "ice": message.candidate } );
        }
    } );
    // all some requests to come through socket.io too
    // these are requests that we want to be fast
    // websockets are faster than http requests
    // We will usually try to use UDP for these (WebRTC), but sometimes we need a response
    // That's why these are kept around with the ack function.
    socket.on("/screencast/speed", function(body) {
        const id = socket.screencastViewerId;
        if( body && clientSocketIds.includes(id) && !stoppingGuystation && !pendingGameLaunches && gameHasInput() &&
            currentEmulator.speed && !currentEmulator.menuRequested ) currentEmulator.speed.tap(body.generation, id);
    });
    socket.on("/screencast/buttons", function(body, ack) {
        performScreencastButtons( body.buttons, body.down, parseInt(body.counter), parseInt(body.timestamp), socket.screencastViewerId || socket.id );
        if(ack) ack();
    } );
    socket.on("/screencast/gamepad", function(body, ack) {
        const id = socket.screencastViewerId || socket.id;
        const controller = body.id && body.id !== socket.id ? body.id : id;
        performScreencastGamepad( body.event, controller, parseInt(body.controllerNum), parseInt(body.counter), parseInt(body.timestamp), id );
        if(ack) ack();
    } );
    socket.on("/screencast/pointer", function(event, ack) {
        const id = socket.screencastViewerId || socket.id;
        let pointer = screencastPointers.get(id);
        if( !pointer || !event ) {
            if( ack ) ack();
            return;
        }
        // Await display and sharing-prompt lookups in arrival order, including quick click pairs.
        pointer.pending = pointer.pending.then(() => applyScreencastPointer(id, pointer, event))
            .catch(err => console.log(err.message));
        if( ack ) pointer.pending.then(() => ack());
    });
    // Order a draft with its viewer's clicks. A separate HTTP request could
    // otherwise insert the draft into the field selected before the last tap.
    socket.on("/browser/text", function(text, ack) {
        if( typeof ack !== "function" ) return;
        const id = socket.screencastViewerId || socket.id;
        const pointer = screencastPointers.get(id);
        if( !pointer ) return ack("Wait for the Browser preview to connect.");
        const started = currentGameStart;
        const stillViewing = () => screencastPointers.get(id) === pointer && currentGameStart === started;
        pointer.pending = pointer.pending.then(() => sendBrowserText(text, stillViewing))
            .then(ack, () => ack("Could not send text to the browser."));
    });
    socket.on("disconnect", () => {
        const id = socket.screencastViewerId || socket.id;
        const viewer = screencastViewers.get(id);
        if( viewer && viewer.socket !== socket ) return;
        stopScreencastPointer(id);
        if( currentEmulator && currentEmulator.speed && clientSocketIds.includes(id) ) currentEmulator.speed.disconnect(id);
        // The viewer may leave while its keydown is still waiting for Chrome.
        if( screencastInputQueues.has(id) || screencastMenuEscapes.has(id) || screencastGameEscapes.has(id) ) {
            queueScreencastKeys([27], false, id);
        }
    });
    // generalized request handler through socket.io
    // body should contain method and url keys
    // https://stackoverflow.com/questions/33090091/is-it-possible-to-call-express-router-directly-from-code-with-a-fake-request
    socket.on("request", function(body, ack) {
        app.handle(body, {
            end: function(responseString) {
                ack(responseString);
            },
            setHeader: function() {},
            getHeader: function() {return ""},
            headers: []
        });
    } );

    // rtmp endpoints
    socket.on("error", function(err) {
        console.log(err);
    });
    socket.on("rtmp-start", function( destination ) {
        try {
            if( rtmpOn() ) return;
            let ops = [
                '-i','-',
                '-c:v', 'copy',   // video codec config: low latency, adaptive bitrate
                '-c:a', 'aac', '-ar', 44100, '-b:a', "44k", // audio codec config: sampling frequency (11025, 22050, 44100), bitrate 64 kbits
                '-bufsize', '5000',
                '-f', 'flv', destination
            ];
            ffmpegProcess = proc.spawn("ffmpeg", ops);
            feedStream = function(data) {
                try {
                    ffmpegProcess.stdin.write(data);
                }
                catch(err) {
                    console.log(err);
                    // ok, may happen
                }
            }
            ffmpegProcess.stderr.on('data', function( data ) {
                console.log( "ffmpeg stderr: " + data);
            });
            ffmpegProcess.on("error", function(e) {
                console.log( "ffmpeg error " + e );
                feedStream = false;
                // if feedStream is nullified because of an error, and we are still receiving media recorder information,
                // stop the stream on the menuPage. This will stop sending unecessary information.
                // this will stop the recorder on the menuPage, then call the stop endpoint to set feedStream to false.
                stopRtmp();
            });
            ffmpegProcess.on("exit", function(e) {
                console.log( "ffmpeg exit " + e );
                feedStream = false;
                stopRtmp();
            });
        }
        catch(err) {
            console.log(err);
        }
    });
    socket.on("rtmp-binarydata", function( data ) {
        try {
            if( !feedStream ) {
                return;
            }
            feedStream( data );
        }
        catch(err) {
            console.log(err);
        }
    });
    socket.on("rtmp-stop", function() {
        try {
            feedStream = false;
            if( ffmpegProcess ) {
                try {
                    ffmpegProcess.stdin.end();
                    ffmpegProcess.kill("SIGINT");
                }
                catch(err) {
                    console.log(err);
                }
                ffmpegProcess = null;
            }
        }
        catch(err) {
            console.log(err);
        }
    });
} );
process.on('uncaughtException', function(err) {
    console.log(err);
    // Note: after client disconnect, the subprocess will cause an Error EPIPE, which can only be caught this way.
});


/**
 * Reset the streaming timeout heartbeat time.
 * @param {string} [id] - The id of the client.
 * @returns {boolean} Returns false.
 */
function resetScreencastTimeout( id, connecting=false ) {
    if( !connecting && !cancelStreamingTimeouts.has(id) ) return false;
    clearTimeout(cancelStreamingTimeouts.get(id));
    cancelStreamingTimeouts.set(id, setTimeout(() => stopScreencast(id).catch(console.error), STREAMING_HEARTBEAT_TIME));
    return false;
}

/**
 * Connect the menuPage to the signal server.
 * @param {string} id - The id of the socket asking the menuPage to connect.
 * @param {number} [noController] - True if we should not create a controller.  
 * @returns {Promise<(boolean|string)>} An error message if there is one or false if there is not.
 */
async function connectScreencast( id, numControllers ) {
    if( !menuPage || menuPage.isClosed() ) {
        return Promise.resolve(ERROR_MESSAGES.menuPageClosed);
    }

    resetScreencastTimeout(id, true);
    // this is extra security beyond oniceconnectionstatechange in case the connection never happens
    // so it never disconnects

    // connect the virtual gamepad if necessary
    clearTimeout(disconnectControllerTimeouts[id]);
    delete disconnectControllerTimeouts[id];
    for( let i=0; i<Math.min(numControllers, 4); i++ ) {
        if( !gamepadFileDescriptors[id] || gamepadFileDescriptors[id][i] === undefined ) {
            if( await createVirtualGamepad(id, i) ) break;
        }
    }

    // do not connect again if we are already connected
    if( serverSocketId ) {
        return Promise.resolve(false);
    }

    await screencastPrepare(startedClientIds.length);
    if( !cancelStreamingTimeouts.has(id) ) return ERROR_MESSAGES.screencastNotStarted;

    // focus on guy station
    await menuPage.evaluate( () => connectToSignalServer(true) );

    return Promise.resolve(false);
}

/**
 * Prepare for the screencast to start.
 * It will make some changes, and here we prepare
 * to make them in screencastFix.
 * @param {boolean} alreadyStarted - True if the screencast has already started.
 * @returns {Promise<(boolean)>} A promise containing false.
 */
async function screencastPrepare(alreadyStarted) {
    if( typeof alreadyStarted === 'undefined' ) alreadyStarted = startedClientIds.length;
    // starting a screencast will activate the home tab
    // it is best to predict that and to it anyway
    if( (currentEmulator || fullscreenPip) && !alreadyStarted && (gameHasInput() ||
        !await menuPageIsActive() || await menuPage.evaluate(() => isRemoteMediaActive())) ) {
        const currentlyFullscreenPip = fullscreenPip;
        const game = currentEmulator;
        const playtime = recordCurrentPlaytime;
        const catalog = players.playing ? players.playing.systems : systemsDict;
        if( !currentlyFullscreenPip && !properEmulatorResolution && catalog[currentSystem] ) {
            // Mupen can restore the menu's display mode as soon as its window loses focus.
            const resolution = await readEmulatorResolution(catalog[currentSystem]);
            if( game !== currentEmulator || playtime !== recordCurrentPlaytime ) return false;
            properEmulatorResolution = resolution;
        }

        needToRefocusGame = !currentlyFullscreenPip && !!game;
        await goHome();

        if( currentlyFullscreenPip ) {
            needToRefocusPip = true;
        }
        else if( game && game === currentEmulator ) {
            if( !properResolution ) await saveCurrentResolution();
            if( properEmulatorResolution && properResolution !== properEmulatorResolution ) {
                try {
                    await execPromise(SET_RESOLUTION_COMMAND + properEmulatorResolution);
                }
                catch(err) {}
            }
        }
    }

    return Promise.resolve(false);
}

/**
 * Start the menuPage's screencast.
 * @param {string} id - The socket id of the client to start screencasting to.
 * @returns {Promise<(boolean|string)>} An error message if there is one or false if there is not.
 */
async function startScreencast( id ) {
    if( !menuPage || menuPage.isClosed() ) {
        return Promise.resolve(ERROR_MESSAGES.menuPageClosed);
    }
    if( !serverSocketId || !clientSocketIds.length ) {
        return Promise.resolve(ERROR_MESSAGES.clientAndServerAreNotBothConnected );
    }
    if( startedClientIds.includes( id ) ) {
        return Promise.resolve(ERROR_MESSAGES.screencastAlreadyStarted);
    }
    // failsafe
    endScreencastInput(id);
    let currentStartedClientIdsLength = startedClientIds.length; 
    startedClientIds.push(id);
    screencastPointers.set(id, { heldButtons: new Set(), pending: Promise.resolve() });
    await menuPage.evaluate( (id, noDataChannel) => startConnectionToPeer(true, id, noDataChannel), id, clientNoDataChannels[id] );

    await screencastFix(currentStartedClientIdsLength);

    return Promise.resolve(false);
}

/**
 * Starting the screencast will change some things we don't
 * want changed (e.g. adding the screen being shared toolbar). This function will fix them.
 * @param {boolean} alreadyStarted - True if the screencast has already started.
 * @returns {Promise<(boolean)>} A promise containing false.
 */
async function screencastFix(alreadyStarted) {
    if( typeof alreadyStarted === 'undefined' ) alreadyStarted = startedClientIds.length;
    if( !alreadyStarted ) await hideSharingPrompt();

    // we can return to the game now
    if( currentEmulator && !alreadyStarted && needToRefocusGame ) {
        needToRefocusGame = false;
        await launchGame( currentSystem, currentGame, false, currentParentsString.split(SEPARATOR).filter(el => el != ''), true, false, undefined, undefined, players.playing );
    }
    else if( !alreadyStarted && needToRefocusPip ) {
        // this will check to make sure the pip video is indeed still there
        await toggleFullscreenPip();
    }
    else if( !alreadyStarted ) await goHome(); // focus on chrome from any screen share info popups

    Promise.resolve(false);
}

/**
 * Stop the menuPage's screencast iff there are no more clients.
 * @param {string} id - The id of the client that no longer needs the stream.
 * @returns {Promise<(boolean|string)>} An error message if there is one or false if there is not.
 */
async function stopScreencast(id) {
    stopScreencastPointer(id);
    if( !cancelStreamingTimeouts.has(id) ) {
        return Promise.resolve(ERROR_MESSAGES.screencastNotStarted);
    }

    console.log( "stopping: " + id );
    clientSocketIds = clientSocketIds.filter( el => el != id );
    delete clientNoDataChannels[id];
    startedClientIds = startedClientIds.filter( el => el != id );
    clearTimeout(cancelStreamingTimeouts.get(id));
    cancelStreamingTimeouts.delete(id);
    const viewer = screencastViewers.get(id);
    if( viewer ) {
        if( viewer.socket.id !== id ) viewer.socket.leave(id);
        delete viewer.socket.screencastViewerId;
        screencastViewers.delete(id);
        viewer.socket.notifyViewerChange();
    }
    if( currentEmulator && currentEmulator.speed ) currentEmulator.speed.disconnect(id);
    endScreencastInput(id);

    // Give the user 30 seconds to try to reconnect before unplugging their controller
    disconnectControllerTimeouts[id] = setTimeout( function() {
        delete disconnectControllerTimeouts[id];
        disconnectVirtualGamepad( id ); // Disconnect the virtual gamepad.
    }, DISCONNECT_CONTROLLER_TIMEOUT);

    // A second viewer may have reserved capture before joining WebRTC signaling.
    const lastViewer = !cancelStreamingTimeouts.size;
    if( lastViewer ) {
        streamerMediaReady = false;
        clientJoined = false;
        serverSocketId = null;
        if( needToRefocusGame ) {
            needToRefocusGame = false;
            await syncMenuInput();
        }
        for( const clientId of screencastInputQueues.keys() ) endScreencastInput(clientId);
    }
    if( !menuPage || menuPage.isClosed() ) return ERROR_MESSAGES.menuPageClosed;
    try {
        await menuPage.evaluate((id, last) => {
            if( last ) stopConnectionToPeer(true, id);
            else closeScreencastPeer(id);
        }, id, lastViewer);
    }
    catch(err) { console.log(err); }
    if( !lastViewer || cancelStreamingTimeouts.size ) return false;
    try {
        if( await menuPageIsActive() ) await ensureProperResolution(); // we might have gone home and changed to resolution in preparation to go back to the emulator. If there was an error, we might not have gone back to the emulator. In this case, once the reset timeout fails, we should make sure we have the correct resolution.
    }
    catch(err) { /* ok */ }
    if( !cancelStreamingTimeouts.size ) await stopRtmp();
    return Promise.resolve(false);
}

// Use the primary output's bounds on multi-monitor hosts.
let pointerDisplayBounds;
let pointerBoundsReadAt = 0;
async function getScreencastPoint(xPercent, yPercent) {
    if( !pointerDisplayBounds || Date.now() - pointerBoundsReadAt >= 1000 ) {
        pointerBoundsReadAt = Date.now();
        pointerDisplayBounds = execPromise("xrandr --current").then(output => {
            let geometry = / connected (primary )?(\d+)x(\d+)([+-]\d+)([+-]\d+)/;
            let outputs = output.split("\n").map(line => line.match(geometry)).filter(Boolean);
            let primary = outputs.find(match => match[1]) || outputs[0];
            if( !primary ) throw new Error("Could not determine screen bounds for the screencast pointer");
            let [width, height, left, top] = primary.slice(2).map(Number);
            return { width, height, left, top };
        });
    }
    let { width, height, left, top } = await pointerDisplayBounds;
    return {
        x: left + Math.min(width - 1, Math.floor(xPercent * width)),
        y: top + Math.min(height - 1, Math.floor(yPercent * height))
    };
}

let alignedMouseWindow;
function moveScreencastMouse(x, y) {
    const target = currentGameStart !== null && currentEmulator && currentEmulator.relativeMouseWindow;
    if( target && moveRelativePointer &&
        moveRelativePointer(Number(target.id), x, y, target.left, target.top, target !== alignedMouseWindow) ) {
        alignedMouseWindow = target;
        return;
    }
    alignedMouseWindow = null;
    robot.moveMouse(x, y);
}

function releaseScreencastButton(heldButtons, button) {
    if( !heldButtons.delete(button) ) return;
    for( let pointer of screencastPointers.values() ) {
        if( pointer.heldButtons.has(button) ) return;
    }
    robot.mouseToggle(UP, button);
}

function stopScreencastPointer(id) {
    let pointer = screencastPointers.get(id);
    if( !pointer ) return;
    screencastPointers.delete(id);
    pointer.heldButtons.forEach(button => releaseScreencastButton(pointer.heldButtons, button));
}

async function applyScreencastPointer(id, pointer, event) {
    let { xPercent, yPercent, button, down, wheelX, wheelY } = event;
    if( !Number.isFinite(xPercent) || !Number.isFinite(yPercent) ||
        xPercent < 0 || xPercent > 1 || yPercent < 0 || yPercent > 1 ) return;
    const wheel = wheelX !== undefined || wheelY !== undefined;
    if( wheel ) {
        // Each wheel step emits a native button press and release.
        if( button !== undefined || down !== undefined || !Number.isInteger(wheelX) || !Number.isInteger(wheelY) ||
            Math.abs(wheelX) > 8 || Math.abs(wheelY) > 8 || (!wheelX && !wheelY) ) return;
    } else if( button !== undefined || down !== undefined ) {
        if( !["left", "middle", "right"].includes(button) || typeof down !== "boolean" ) return;
    }
    try {
        if( screencastPointers.get(id) !== pointer ) return;
        let { x, y } = await getScreencastPoint(xPercent, yPercent);
        if( down || wheel ) await moveSharingPromptFrom(x, y);
        if( screencastPointers.get(id) !== pointer ) return;
        // On X11 a position change also drags any buttons already held.
        moveScreencastMouse(x, y);
        if( wheel ) {
            // DOM positive deltas scroll right/down. The X11 helper uses left/up.
            robot.scrollMouse(-wheelX, -wheelY);
        } else if( down && !pointer.heldButtons.has(button) ) {
            robot.mouseToggle(DOWN, button);
            pointer.heldButtons.add(button);
        }
    }
    finally {
        if( down === false ) releaseScreencastButton(pointer.heldButtons, button);
    }
}

/**
 * Perform a click on guystation.
 * Works for left click, right click, and middle click.
 * @param {number} xPercent - The percentage x offset on which to perform the click.
 * @param {number} yPercent - The percentage y offset on which to perform the click.
 * @param {string} button - left, right, or middle.
 * @param {boolean} [down] - True if we are pushing the mouse down, false if up.
 * @param {number} counter - The current screencast counter for commands.
 * @param {number} timestamp - The timestamp for the event.
 * @param {string} [id] - The viewer whose input sequence contains this event.
 * @returns {Promise<(boolean|string)>} A promise that is false if the action was successful or contains an error message if not.
 */
async function performScreencastMouse( xPercent, yPercent, button, down, counter, timestamp, id ) {
    if( xPercent < 0 || yPercent < 0 || xPercent > 1 || yPercent > 1 ) {
        return Promise.resolve( ERROR_MESSAGES.browsePageInvalidCoordinates );
    }

    try {
        let { x, y } = await getScreencastPoint(xPercent, yPercent);
        queueScreencastEvent( () => performMouse(x, y, button, down), id, counter, timestamp );
    }
    catch(err) {
        return err.message;
    }
    
    return Promise.resolve(false);
}

async function moveSharingPromptFrom(x, y) {
    try {
        let windowInfo = (await execPromise(SHARING_PROMPT_GET_WINDOW_INFO_COMMAND)).toString();
        let [, windowLeft, windowTop, windowWidth, windowHeight] = windowInfo.match(/Absolute upper-left X:\s+(-?\d+).*Absolute upper-left Y:\s+(-?\d+).*Width:\s+(\d+).*Height:\s+(\d+)/s).map(Number);
        // the click is within the window, so move the window before we perform the click
        if( x > windowLeft && x < (windowLeft + windowWidth) && y > windowTop && y < (windowTop + windowHeight) ) {
            await execPromise(SHARING_PROMPT_MOVE_WINDOW + windowLeft + " " + (windowTop > SHARING_PROMPT_TOP_AREA ? SHARING_PROMPT_MINIMUM : SHARING_PROMPT_MAXIMUM));
        }
    }
    catch(err) {
        // ok not streaming
    }
}

/**
 * Peform an action with the mouse on screen.
 * @param {number} x - The x coordinate.
 * @param {number} y - The y coordinate.
 * @param {string} button - left, right, or middle.
 * @param {boolean} [down] - True if we are pushing the mouse down, false if up.
 * @returns {Promise} A promise containing false.
 */
async function performMouse( x, y, button, down ) {
    await moveSharingPromptFrom(x, y);
    moveScreencastMouse(x, y);
    robot.mouseToggle(down ? DOWN : UP, button);
    return Promise.resolve(false);
}

/**
 * Perform a button key down or up on a screencast.
 * @param {Array<Number>} buttons - An array of button keycodes to press.
 * @param {boolean} [down] - True if we are pushing the buttons down, false if up.
 * @param {number} counter - The current screencast counter for commands.
 * @param {number} timestamp - The timestamp for the event.
 * @param {string} [id] - The viewer whose input sequence contains this event.
 * @returns {Promise<(boolean|string)>} A promise that is false if the action was successful or contains an error message if not.
 */
async function performScreencastButtons( buttons, down, counter, timestamp, id ) {
    queueScreencastEvent( () => {
        const keys = buttons.filter(button => Number.isInteger(button) && x11InputNames[button]);
        if( keys.length ) return queueScreencastKeys(keys, down, id);
    }, id, counter, timestamp );
    return false;
}

// All viewers share the keyboard, including older clients without sequence numbers.
function queueScreencastKeys(keys, down, id) {
    screencastKeyboardWrite = screencastKeyboardWrite.then(() => writeScreencastKeys(keys, down, id))
        .catch(err => console.error(err));
    return screencastKeyboardWrite;
}

// Focus can change to Chrome between checking the menu and sending a key.
// Only target a window belonging to this game, including Wine and Steam children.
async function activeGameWindow(emulator, followFocus = false) {
    const window = (await execFile("xdotool", ["getactivewindow"])).stdout.trim();
    if( !/^[1-9]\d*$/.test(window) || emulator !== currentEmulator ) return;
    if( currentSystem === "steam" ) {
        if( !await emulator.ownsWindow(window) ) return;
    } else {
        const pid = (await execFile("xdotool", ["getwindowpid", window])).stdout.trim();
        if( !/^[1-9]\d*$/.test(pid) ) return;
        // Wine can open the game in a different process from its launcher.
        if( Number(pid) !== emulator.pid ) {
            const tag = emulator.windowEnv && emulator.windowEnv.GUYSTATION_GAME_WINDOW;
            if( !tag ) return;
            const env = await fs.promises.readFile("/proc/" + pid + "/environ", "utf8");
            if( !env.split("\0").includes("GUYSTATION_GAME_WINDOW=" + tag) ) return;
        }
    }
    if( emulator !== currentEmulator ) return;
    if( !followFocus ) return window;
    // GTK and other toolkits can receive keyboard events on a child window.
    // Only follow X keyboard focus inside the verified game window.
    const focus = (await execFile("xdotool", ["getwindowfocus", "-f"])).stdout.trim();
    if( !/^[1-9]\d*$/.test(focus) ) return;
    if( focus !== window ) {
        const {stdout} = await execFile("xwininfo", ["-id", window, "-tree"]);
        if( !stdout.split("\n").some(line => /^\s*0x/i.test(line) && parseInt(line, 16) === Number(focus)) ) return;
    }
    if( emulator === currentEmulator ) return focus;
}

async function sendGameEscape(emulator) {
    const window = await activeGameWindow(emulator);
    if( !window || emulator !== currentEmulator || !gameUsesEscape() ) return;
    sendingGameEscape = true;
    try {
        // The press can destroy a Wine dialog. Release the X11 key even when
        // that window no longer exists, or Escape can stay down and repeat.
        await execFile("xdotool", ["keydown", "--window", window, "--delay", "0", "Escape",
            "sleep", "0.04", "keyup", "--delay", "0", "Escape"]);
    } finally { sendingGameEscape = false; }
}

async function screencastEscape(down, id) {
    if( !down && screencastGameEscapes.delete(id) ) return;
    if( down ) {
        if( !menuPage || menuPage.isClosed() || screencastMenuEscapes.has(id) || screencastGameEscapes.has(id) ) return;
        const emulator = currentEmulator;
        const onMenu = await menuPage.evaluate(() => document.hasFocus() && !isRemoteMediaActive());
        if( emulator !== currentEmulator ) return;
        if( gameUsesEscape() && (!onMenu || gameHasInput()) ) {
            screencastGameEscapes.add(id);
            if( doubleGameEscape(id) ) return homeFromEscape();
            if( !onMenu ) await sendGameEscape(emulator);
            return;
        }
        // Escape during play returns Home. Only a press that starts on the menu
        // participates in the menu's double-tap and hold-to-quit shortcuts.
        if( fullscreenPip || !onMenu || gameHasInput() ) return homeFromEscape();
        escapeTaps.delete(id);
        screencastMenuEscapes.add(id);
        if( screencastMenuEscapes.size > 1 ) return;
    } else if( !screencastMenuEscapes.delete(id) || screencastMenuEscapes.size ) return;
    if( !menuPage || menuPage.isClosed() ) return;
    // A native Escape can dismiss Chrome's fullscreen window before JavaScript
    // gets the event. Dispatch only inside GuyStation, including the key release.
    await menuPage.evaluate(pressed => {
        const target = document.activeElement || document;
        target.dispatchEvent(new KeyboardEvent(pressed ? "keydown" : "keyup", {
            key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true, cancelable: true
        }));
    }, down);
}

async function writeScreencastKeys(keys, down, id) {
    if( keys.includes(27) ) {
        // A menu reload must not swallow the other keys in a mixed release.
        await screencastEscape(down, id).catch(err => console.error(err));
        keys = keys.filter(key => key !== 27);
        if( !keys.length ) return;
    }
    if( headlessSession ) {
        // The private Openbox session has no desktop volume-key handler.
        const keyboardKeys = [];
        for( const key of keys ) {
            if( !volumeKeys[key] ) keyboardKeys.push(key);
            else if( down ) await adjustHeadlessVolume(volumeKeys[key]);
        }
        if( !keyboardKeys.length ) return;
        keys = keyboardKeys;
    }
    const env = process.env.DISPLAY ? process.env : { ...process.env, DISPLAY: ":0.0" };
    // xdotool adds a left modifier when asked for a right modifier by keysym.
    // Use the display's physical keycodes so releasing either side leaves the other held.
    if( !screencastModifierKeycodes && keys.some(key => XKB_MODIFIERS[key]) ) {
        try {
            const {stdout} = await execFile("xkbcomp", ["-w", "0", "-xkb", env.DISPLAY, "-"], {env});
            screencastModifierKeycodes = {};
            for( const [button, name] of Object.entries(XKB_MODIFIERS) ) {
                const match = stdout.match(new RegExp("^\\s*<" + name + ">\\s*=\\s*(\\d+);", "m"));
                if( match ) screencastModifierKeycodes[button] = match[1];
            }
        } catch(err) {
            // Fall back to keysyms if the display cannot supply an XKB keymap.
        }
    }
    const names = keys.map(key => (screencastModifierKeycodes || {})[key] || x11InputNames[key]);
    await execFile("xdotool", [down ? "keydown" : "keyup", "--delay", "0", ...names], {env});
}

async function adjustHeadlessVolume(key) {
    const sink = process.env.PULSE_SINK;
    if( key === "XF86AudioMute" ) {
        await execFile("pactl", ["set-sink-mute", sink, "toggle"]);
        return;
    }
    // Ubuntu 18.04's pactl lacks get-sink-volume. pacmd dumps a raw volume with 65536 = 100%.
    const {stdout} = await execFile("pacmd", ["dump"]);
    const prefix = "set-sink-volume " + sink + " ";
    const line = stdout.split("\n").find(line => line.startsWith(prefix));
    if( !line ) throw new Error("Could not read the volume of " + sink);
    const percent = Math.round(Number(line.slice(prefix.length)) * 100 / 65536);
    const next = Math.max(0, Math.min(100, percent + (key === "XF86AudioRaiseVolume" ? 5 : -5)));
    await execFile("pactl", ["set-sink-volume", sink, next + "%"]);
}

/**
 * Perform a virtual gamepad event.
 * @param {Object} event - The event generated by the client.
 * @param {string} id - The id of the streaming client.
 * @param {number} [controllerNum] - The controller number to use from the particular id.
 * @param {number} counter - The current screencast counter for commands.
 * @param {number} timestamp - The timestamp for the event.
 * @param {string} [viewerId] - The input sequence owner when addressing a shared controller.
 * @returns {boolean|string} False if the action was successful or an error message if not.
 */
async function performScreencastGamepad( event, id, controllerNum=0, counter, timestamp, viewerId=id ) {
    let idControllers = gamepadFileDescriptors[id];
    // set to not make a new controller, so use the first controller
    if( !idControllers ) idControllers = Object.values(gamepadFileDescriptors)[0];
    let gamepadFileDescriptor = idControllers && idControllers[controllerNum];
    // Consume the sequence number even if this client has no virtual controller.
    queueScreencastEvent( () => {
        if( gamepadFileDescriptor ) return createGamepadEvent(event, gamepadFileDescriptor);
    }, viewerId, counter, timestamp );
    return gamepadFileDescriptor ? false : ERROR_MESSAGES.gamepadNotConnected;
}

function endScreencastInput(id) {
    let queue = screencastInputQueues.get(id);
    const release = () => queueScreencastKeys([27], false, id);
    if( queue ) {
        screencastInputQueues.delete(id);
        queue.end(release);
    } else release();
}

async function queueScreencastEvent(action, id, counter, timestamp) {
    // Older HTTP callers can send an individual action without a sequence number.
    if( !Number.isSafeInteger(counter) || counter < 0 ) {
        try { await action(); }
        catch(err) { console.error(err); }
        return;
    }
    let queue = screencastInputQueues.get(id);
    if( !queue ) {
        queue = new ScreencastInputQueue();
        screencastInputQueues.set(id, queue);
    }
    queue.add(action, counter, timestamp);
}

/**
 * Set the screencast scale down by factor.
 * @param {string} id - The client to scale down for.
 * @param {number} factor - The factor to scale the screencast down by for better performance.
 * @returns {Promise<boolean|string>} A promise containing false if the action was successful or an error message if not.
 */
async function setScreencastScale( id, factor ) {
    if( !menuPage || menuPage.isClosed() ) {
        return Promise.resolve(ERROR_MESSAGES.menuPageClosed);
    }

    try {
        await menuPage.evaluate( (id, factor) => setScaleDownBy(id, factor), id, factor );
        return Promise.resolve(false);
    }
    catch(err) {
        return Promise.resolve(ERROR_MESSAGES.couldNotSetScale);
    }
}

/**
 * Set the screencast mute.
 * @param {string} id - The client to scale down for.
 * @param {boolean} mute - Whether to set mute or not.
 * @returns {Promise<boolean|string>} A promise containing false if the action was successful or an error message if not.
 */
async function setScreencastMute( id, mute ) {
    if( !menuPage || menuPage.isClosed() ) {
        return Promise.resolve(ERROR_MESSAGES.menuPageClosed);
    }

    try {
        await menuPage.evaluate( (id, mute) => setScreencastMute(id, mute), id, mute );
        return Promise.resolve(false);
    }
    catch(err) {
        return Promise.resolve(ERROR_MESSAGES.couldNotSetMute);
    }
}

/**
 * Instruct the menuPage to start streaming RTMP.
 * @param {string} url - The URL of the menuPage.
 * @returns {Promise<boolean|string>} A promise containing an error message if there is one or false if there is not.
 */
async function startRtmp( url ) {
    if( !menuPage || menuPage.isClosed() ) {
        return Promise.resolve(ERROR_MESSAGES.menuPageClosed);
    }
    if( rtmpOn() ) {
        return Promise.resolve(ERROR_MESSAGES.alreadyStreamingRtmp);
    }
    if( !url.match(/^rtmp:\/\//) ) {
        return Promise.resolve(ERROR_MESSAGES.rtmpUrl);
    }


    await menuPage.evaluate( (url) => {
        streamToRtmp( url );
    }, url);
    updateTwitchStream();

    return Promise.resolve(false);
}

/**
 * Instruct the menuPage to stop streaming RTMP.
 * @returns {Promise<boolean|string>} A promise containing an error message if there is one or false if there is not.
 */
async function stopRtmp() {
    if( !menuPage || menuPage.isClosed() ) {
        return Promise.resolve(ERROR_MESSAGES.menuPageClosed);
    }

    await menuPage.evaluate( () => {
        stopStreamtoRtmp();
    });

    return Promise.resolve(false);
}

/**
 * Check if RTMP is currently streaming.
 * @returns {boolean} True if we are streaming, false if not.
 */
function rtmpOn() {
    // feedStream should be sufficient. Given queueing, they'd usually be on the same page
    // the only time they wouldn't would be on an error/disconnect when it is the menuPage
    // that calls out to stop even though we instantly canceled out feedStream. Should be ok, because
    // the user won't restart faster than the menu page and server sending a couple of near-instant
    // socket messages to each other.
    // even if they did, they'd get the already started error message, since the ffmpegProcess would still be there
    // they couldn't restart
    return (feedStream || ffmpegProcess) ? true : false;
}

/**
 * Update a Twitch Stream's title and category.
 * @returns {Promise<boolean|string>} A promise containing an error message if there is one or false if there is not.
 */
async function updateTwitchStream() {
    if( !rtmpOn() ) return Promise.resolve(ERROR_MESSAGES.notStreamingRTMP);
    currentTwitchRequest ++; // this way we can cancel out other requests
    let myTwitchRequest = currentTwitchRequest;

    // Get the twitch headers - refresh the access token
    let headers = await getTwitchHeaders();
    if( typeof headers === STRING_TYPE ) return Promise.resolve(headers); // An error ocurred

    if( myTwitchRequest != currentTwitchRequest ) return Promise.resolve(ERROR_MESSAGES.anotherTwitchRequest);

    let userId = null;
    // validate for updating the account
    // https://dev.twitch.tv/docs/authentication
    try {
        let userInfo = await axios.get( TWITCH_VALIDATION_ENDPOINT, { headers: headers } );
        if( userInfo.data && userInfo.data.user_id ) {
            userId = userInfo.data.user_id;
        }
        else {
            return Promise.resolve(ERROR_MESSAGES.couldNotFindTwitchUsername);
        }
    }
    catch(err) {
        return Promise.resolve(ERROR_MESSAGES.twitchNoValidate);
    }

    if( myTwitchRequest != currentTwitchRequest ) return Promise.resolve(ERROR_MESSAGES.anotherTwitchRequest);

    headers.Host = TWITCH_API_HOST;

    // Search for the category
    let custom = await getTwitchStreamInfo();
    const steamGame = currentSystem === "steam" && getGameDictEntry("steam", currentGame, []);
    let gameName = custom.game || (steamGame && steamGame.title) || currentGame;
    let streamName = custom.name ? custom.name : gameName;
    let gameId = 0;
    if( gameName ) {
        let gameInfo = await axios.get( TWITCH_GAMES_ENDPOINT + gameName, { headers: headers } );
        if( gameInfo.data && gameInfo.data.data && gameInfo.data.data.length ) {
            gameId = gameInfo.data.data[0].id;
        }
        else {
            gameInfo = await axios.get( TWITCH_CATEGORIES_ENDPOINT + gameName, { headers: headers } );
            if( gameInfo.data && gameInfo.data.data && gameInfo.data.data.length ) {
                gameId = gameInfo.data.data[0].id;
            }
        }
    }

    if( myTwitchRequest != currentTwitchRequest ) return Promise.resolve(ERROR_MESSAGES.anotherTwitchRequest);

    // Update the stream
    await axios.patch( TWITCH_CHANNELS_ENDPOINT, {
        "broadcaster_id": userId,
        "game_id": gameId,
        "title": streamName ? streamName : DEFAULT_TWITCH_GAME_NAME
    }, { headers: headers } );

    return Promise.resolve(false);
}

/**
 * Update the Custom Stream name for Twitch.
 * @param {string} name - The name of the stream.
 * @param {string} game - The name of the game being played.
 */
async function updateTwitchStreamInfo( name, game ) {
    await fsExtra.writeFile( TWITCH_STREAM_PATH, JSON.stringify({
        name: name,
        game: game
    }) );
    updateTwitchStream();
}

/**
 * Get the current Twitch stream name.
 * @returns {Promise<Object>} An Object containing the name and game of the twitch stream.
 */
async function getTwitchStreamInfo() {
    try {
        return JSON.parse( await fsExtra.readFile(TWITCH_STREAM_PATH) );
    }
    catch(err) {
        return null; // no name set
    }
}

/**
* Create a fake microphone, so Chrome will allow us to record audio.
* Calling this again should not create a new Microphone.
*/
function createFakeMicrophone() {
    proc.execSync(FAKE_MICROPHONE_COMMAND);
}

/**
 * Toggle the sound card profile on and off.
 * This is needed to fix a bug where there is lag 
 * in playing sound from a Microphone (Capture Card).
 * Just needs to be done once Chrome is opened.
 * https://askubuntu.com/questions/145935/get-rid-of-0-5s-latency-when-playing-audio-over-bluetooth-with-a2dp
 */
async function toggleSoundCardProfile() {
    try {
        let sourceString = (await execPromise(PACMD_PREFIX + GET_DEFAULT_AUDIO_DEVICE_COMMAND)).toString();
        // We will get the default sink and then find the source that is set up to be monitoring that
        let cardIndex = sourceString.match(/card:\s(\d+)/)[1];
        let cardString = (await execPromise(PACMD_PREFIX + GET_CARD_BY_INDEX_COMMAND + cardIndex + GET_CARD_BY_INDEX_END_COMMAND)).toString();
        let activeProfile = cardString.match(/active\sprofile:\s<([^>]+)/)[1];

        await execPromise(PACMD_PREFIX + SET_CARD_PROFILE_COMMAND + cardIndex + CARD_PROFILE_OFF);
        await execPromise(PACMD_PREFIX + SET_CARD_PROFILE_COMMAND + cardIndex + " " + activeProfile);
    }
    catch(err) {
        console.log(err);
    }
}

/**
* Bind the audio output to the Chrome input.
*/
async function bindOutputToChromeInput() {
    try {
        // get the source output
        // because we get the latest added one, we know we get the right source output
        // (each tab is a seperate source output)
        let sourceOutputIndex = await getLatestChromeSourceOutput();
        if( sourceOutputIndex ) {
            // Now get the source
            let sourceString = (await execPromise(PACMD_PREFIX + GET_DEFAULT_AUDIO_DEVICE_COMMAND)).toString();
            // We will get the default sink and then find the source that is set up to be monitoring that
            let sourceIndex = sourceString.match(/monitor\ssource:\s(\d+)/)[1];

            // Now we set the source of the source output to be the monitor which is what Chrome reads as the microphone.
            await execPromise(PACMD_PREFIX + MOVE_SOURCE_OUTPUT_COMMAND + sourceOutputIndex + " " + sourceIndex);
        }
    }
    catch(err) {
        console.log(err);
    }
}

/**
 * Get the latest chrome source output.
 * Whenever we use a microphone on Chrome, a source output
 * will be set up. They are added in ascending order, so we just
 * get the latest one here and we know we have the right output, so
 * long as this is called very close to when Chrome starts listening
 * to the microphone.
 * @returns {Promise<String>} - The index of the chrome source output or null if there is none.
 */
async function getLatestChromeSourceOutput() {
    try {
        // get the source outputs
        let sourceOutputs = (await execPromise(PACMD_PREFIX + LIST_SOURCE_OUTPUTS_COMMAND)).toString();
        if( sourceOutputs ) {
            // find Chrome's output source
            let chromeOutputIndex = sourceOutputs.lastIndexOf(GOOGLE_CHROME_AUDIO_IDENTIFIER);
            if( chromeOutputIndex != -1 ) {
                sourceOutputs = sourceOutputs.substring(0, chromeOutputIndex);
                let sourceOutputIndexes = sourceOutputs.match(/index: \d+/g).map( m => m.match(/\d+/)[0] );
                let sourceOutputIndex = sourceOutputIndexes[sourceOutputIndexes.length-1];

                return Promise.resolve(sourceOutputIndex);
            }

        }
    }
    catch(err) {
        console.log(err);
    }
    return Promise.resolve(null);
}

// End signal server section

/**
 * Bind the microphone to chrome input.
 * This should be called when we want to send the actual microphone
 * to the chrome page as we do when opening the stream page.
 * @returns {Promise} A promise containing false.
 */
async function bindMicrophoneToChromeInput() {
    try {
        // get the source output
        // because we get the latest added one, we know we get the right source output
        // (each tab is a seperate source output)
        let sourceOutputIndex = await getLatestChromeSourceOutput();
        if( sourceOutputIndex ) {
            // Now get the source
            let sourceString = (await execPromise(PACMD_PREFIX + GET_DEFAULT_MICROPHONE_COMMAND)).toString();
            let sourceIndex = sourceString.match(/\d+/)[0];

            // Now we set the source of the source output to be the default microphone device (which may be the hdmi reader card).
            await execPromise(PACMD_PREFIX + MOVE_SOURCE_OUTPUT_COMMAND + sourceOutputIndex + " " + sourceIndex);
        }
    }
    catch(err) {
        console.log(err);
    }
    return Promise.resolve(false);
}

/**
 * Set the saved mute mode.
 * @param {string} mode - The mute mode.
 * @returns {Promise<boolean>} A promise containing false or an error message if the mute mode is invalid.
 */
async function setMuteMode( mode ) {
    if( ! Object.values(MUTE_MODES).filter(el => el === mode).length ) return Promise.resolve(ERROR_MESSAGES.invalidMuteMode);

    if( muteMode === MUTE_MODES.all || muteMode === MUTE_MODES.none ) previousMuteMode = muteMode;
    muteMode = mode;
    return updateMute();
}

/**
 * Ensure that the mute mode we have set is being followed.
 * @returns {Promise<boolean|string>} A promise containing false if successful or an error message if there is one.
 */
async function updateMute() {
    if( stoppingGuystation ) return false;
    clearTimeout(ensureMuteTimeout);
    // Browser media elements can appear after launch without creating a new Pulse stream.
    let checks = 2;
    function checkAgain() {
        if( stoppingGuystation ) return;
        refreshMute();
        if( --checks ) ensureMuteTimeout = setTimeout(checkAgain, ENSURE_MUTE_TIMEOUT_TIME);
    }
    ensureMuteTimeout = setTimeout(checkAgain, ENSURE_MUTE_TIMEOUT_TIME);
    return refreshMute();
}

function pulseMuteOptions() {
    if( !mutePulseOptions ) {
        const env = { ...process.env, LC_ALL: "C" };
        const options = { env };
        if( !headlessSession ) {
            // Use the logged-in player's Pulse server even when GuyStation runs under sudo.
            const account = proc.execFileSync("getent", ["passwd", desktopAccount.username], {encoding: "utf8"}).trim().split(":");
            if( process.getuid() === 0 ) {
                options.uid = Number(account[2]);
                options.gid = Number(account[3]);
            }
            env.HOME = account[5];
            if( !env.PULSE_RUNTIME_PATH ) env.PULSE_RUNTIME_PATH = "/run/user/" + account[2] + "/pulse";
        }
        mutePulseOptions = options;
    }
    return mutePulseOptions;
}

function watchMuteStreams(options) {
    if( muteMode === MUTE_MODES.none || !muteMode ) {
        if( muteSubscription ) muteSubscription.kill();
        muteSubscription = null;
        return;
    }
    if( muteSubscription || stoppingGuystation ) return;
    const listener = proc.spawn("pactl", ["subscribe"], {...options, stdio: ["ignore", "pipe", "ignore"]});
    muteSubscription = listener;
    const lines = require("readline").createInterface({input: listener.stdout});
    lines.on("line", line => {
        // Changing the mute bit also emits events. Only a new playback stream needs routing.
        if( listener === muteSubscription && /^Event 'new' on sink-input #\d+$/.test(line) ) refreshMute();
    });
    listener.on("error", err => console.error(err.message));
    listener.once("close", () => {
        if( muteSubscription !== listener ) return;
        muteSubscription = null;
        if( !stoppingGuystation ) {
            clearTimeout(ensureMuteTimeout);
            ensureMuteTimeout = setTimeout(refreshMute, ENSURE_MUTE_TIMEOUT_TIME);
        }
    });
}

// Serialize mode changes and collapse bursts of new streams into one pending scan.
function refreshMute() {
    if( stoppingGuystation ) return Promise.resolve(false);
    if( !queuedMuteWrite ) {
        queuedMuteWrite = muteWrites.then(() => {
            queuedMuteWrite = null;
            return applyMute();
        });
        muteWrites = queuedMuteWrite;
    }
    return queuedMuteWrite;
}

async function applyMute() {
    try {
        const options = pulseMuteOptions();
        watchMuteStreams(options);
        const mode = muteMode;
        const splitPages = (mode === MUTE_MODES.game || mode === MUTE_MODES.browser) &&
            (isBrowserOrClone(currentSystem) || currentSystem === MEDIA);
        // A PiP video muted inside Chrome may have no Pulse stream until it is unmuted.
        if( splitPages || browserAudioSeparated || mode === MUTE_MODES.none ) {
            await handleWithinBrowserMute(splitPages, mode);
            browserAudioSeparated = splitPages;
        }
        const {stdout} = await execFile("pactl", ["list", "sink-inputs"], options);
        for( const entry of stdout.split(/^Sink Input #/m).slice(1) ) {
            const index = entry.match(/^\d+/);
            const muted = entry.match(/^\s*Mute: (yes|no)$/m);
            const name = entry.match(/application\.name = "[^"\n]*"/);
            if( !index || !muted || !name ) continue;
            const chrome = CHROME_NAME.test(name[0]);
            const shouldMute = !splitPages && (mode === MUTE_MODES.all ||
                (mode === MUTE_MODES.game && !chrome) || (mode === MUTE_MODES.browser && chrome));
            if( shouldMute !== (muted[1] === "yes") ) {
                try {
                    await execFile("pactl", ["set-sink-input-mute", index[0], shouldMute ? "1" : "0"], options);
                } catch(err) {
                    // The game can close this stream between the listing and the write.
                    if( !/No such entity/.test(err.stderr || "") ) throw err;
                }
            }
        }

        return Promise.resolve(false);
    }
    catch(err) {
        return Promise.resolve(ERROR_MESSAGES.couldNotMuteProperly);
    }

}

/**
 * Handle when pages within the browser need to be muted or not.
 * @param {boolean} separateVideo - Apply the mute choice to individual pages.
 * @param {string} mode - The mute mode for this update.
 */
async function handleWithinBrowserMute( separateVideo, mode ) {
    for( const page of await browser.pages() ) {
        if( isShadowTarget(page.target()) ) continue;
        const mutePage = separateVideo && (mode === MUTE_MODES.game ? page !== pipPage : page === pipPage);
        try {
            await setPageMute(page, mutePage);
        }
        catch(err) {
            if( !page.isClosed() ) throw err;
        }
    }
}

/**
 * Set elements on a page to be muted or not.
 * @param {Page} page - The puppeteer page to mute/unmute. 
 * @param {boolean} shouldMute - Whether we should mute or not.
 */
async function setPageMute( page, shouldMute ) {
    if( page !== pipPage ) {
        await page.evaluate(mute => {
            for( const media of document.querySelectorAll("video,audio") ) media.muted = mute;
        }, shouldMute);
        return;
    }
    await Promise.all(page.frames().map(async frame => {
        let timer;
        try {
            // A navigating or unsupported frame may never furnish a script context.
            // Skip this scan without scheduling a stale mute after the mode changes.
            const context = await Promise.race([frame.executionContext(),
                new Promise(resolve => { timer = setTimeout(() => resolve(null), 1000); })]);
            if( !context ) return;
            await context.evaluate(mute => {
                const changed = Symbol.for("guystation.pipMuted");
                const roots = [document];
                for( const root of roots ) {
                    for( const el of root.querySelectorAll("*") ) {
                        if( el.shadowRoot ) roots.push(el.shadowRoot);
                        if( !(el instanceof HTMLMediaElement) ) continue;
                        if( mute && !el.muted ) {
                            el.muted = true;
                            el[changed] = true;
                        } else if( !mute && el[changed] ) {
                            // Preserve the site's own muted previews and controls.
                            el.muted = false;
                            delete el[changed];
                        }
                    }
                }
            }, shouldMute);
        } catch(err) {
            if( !frame.isDetached() && !page.isClosed() && !/context.*destroyed|cannot find context/i.test(err.message) ) throw err;
        } finally { clearTimeout(timer); }
    }));
}

async function createPipPage() {
    const page = dedicatedMenuWindow ? await createStationPage(browser) : await browser.newPage();
    pipPage = page;
    page.once("close", () => {
        if( pipPage === page ) {
            const restoreAudio = pipVideo && !stoppingGuystation &&
                (muteMode === MUTE_MODES.game || muteMode === MUTE_MODES.browser);
            releasePipVideo().catch(console.error);
            pipPage = null;
            fullscreenPip = false;
            pipWindowParent = 0;
            if( restoreAudio ) setMuteMode(previousMuteMode).catch(console.error);
        }
    });
}

async function releasePipVideo() {
    const player = pipVideo;
    pipVideo = null;
    if( player ) await player.dispose();
}

async function syncPipWindow() {
    if( !dedicatedMenuWindow || !pipPage || pipPage.isClosed() ) return;
    try {
        const {stdout} = await execFile("python3", ["scripts/pip-window.py", String(browser.process().pid), String(pipWindowParent)]);
        pipWindowParent = Number(stdout.trim()) || 0;
    }
    catch(err) {
        // Chrome or the active game may have closed during the focus change.
    }
}

/**
 * Start PIP mode.
 * @param {string} url - The url containing the video we want to PIP.
 * @param {string} pipMuteMode - The mute mode to set (should be browser or game).
 * @param {Array<string>} [script] - A script to run on the page that will allow us to get to the video.
 * @returns {Promise} - A promise containing false or an error message if there is one.
 */
async function startPip( url, pipMuteMode, script ) {
    const wasOnMenu = !gameHasInput() && await menuPageIsActive();
    const pipRefocusGame = !fullscreenPip && currentEmulator &&
        (!wasOnMenu || await menuPage.evaluate(() => isRemoteMediaActive()));
    const replacingVideo = !!pipVideo;
    let started = false;
    let page;
    let player;
    try {
        // Chrome can receive repeating speed keys as soon as it takes focus,
        // including when the video fails to load before we reach goHome().
        if( currentEmulator && currentEmulator.speed ) await currentEmulator.speed.stop();
        await releasePipVideo();
        if( !pipPage || pipPage.isClosed() ) await createPipPage();
        page = pipPage;
        await page.bringToFront();
        await page.goto(url, {waitUntil: "domcontentloaded"});
        if( script ) {
            await runScript( page, script );
        }
        // ad blocker
        try {
            await page.evaluate(() => {
                const clear = (() => {
                    const defined = v => v !== null && v !== undefined;
                    const timeout = setInterval(() => {
                        const ad = [...document.querySelectorAll('.ad-showing')][0];
                        if (defined(ad)) {
                            const video = document.querySelector('video');
                            if (defined(video)) {
                                video.currentTime = video.duration;
                            }
                        }
                    }, 500);
                    return function() {
                        clearTimeout(timeout);
                    }
                })();
            });
        }
        catch(err) {
            // ok
        }
        try {
            player = createPipVideo(page);
            await player.start();
        }
        catch(err) {
            return err.userMessage || ERROR_MESSAGES.couldNotFindVideo;
        }
        if( page.isClosed() ) return ERROR_MESSAGES.pipPageClosed;
        pipVideo = player;
        fullscreenPip = false;
        await goHome(!!pipRefocusGame);
        if( pipRefocusGame && currentEmulator ) {
            await launchGame(currentSystem, currentGame, false, currentParentsString.split(SEPARATOR).filter(Boolean), true, false, undefined, undefined, players.playing);
        }
        if( page.isClosed() ) return ERROR_MESSAGES.pipPageClosed;
        const originalMode = muteMode || MUTE_MODES.none;
        const muteError = await setMuteMode(pipMuteMode);
        if( muteError ) {
            if( muteMode === pipMuteMode ) await setMuteMode(originalMode);
            return muteError;
        }
        if( page.isClosed() ) return ERROR_MESSAGES.pipPageClosed;
        started = true;
    }
    catch(err) {
        return player ? ERROR_MESSAGES.genericError : ERROR_MESSAGES.invalidUrl;
    }
    finally {
        if( !started && player ) {
            if( pipVideo === player ) pipVideo = null;
            await player.dispose();
        }
        if( !started ) {
            if( page && !page.isClosed() ) {
                if( dedicatedMenuWindow ) await closePage(page);
                else await page.goto(BLANK_PAGE);
            }
            fullscreenPip = false;
            if( replacingVideo && (muteMode === MUTE_MODES.game || muteMode === MUTE_MODES.browser) ) {
                await setMuteMode(previousMuteMode);
            }
            if( wasOnMenu ) await menuPage.bringToFront();
            else if( pipRefocusGame && currentEmulator ) await launchGame(currentSystem, currentGame, false, currentParentsString.split(SEPARATOR).filter(Boolean), true, false, undefined, undefined, players.playing);
        }
    }
    return Promise.resolve(false);
}

/**
 * Stop Picture in Picture mode.
 * @returns {Promise} A promise containing an error message if there is one or false if there is not.
 */
async function stopPip() {
    const page = pipPage;
    if( !page || page.isClosed() ) return setMuteMode(previousMuteMode);

    if( pipVideo ) await pipVideo.run("stop").catch(() => {});
    await releasePipVideo();
    const wasFullscreen = fullscreenPip;
    fullscreenPip = false;
    if( wasFullscreen ) await goHome();

    if( !page.isClosed() ) {
        if( dedicatedMenuWindow ) await closePage(page);
        else await page.goto(BLANK_PAGE);
    }
    return setMuteMode(previousMuteMode);
}

async function toggleFullscreenPip() {
    if( !pipVideo || !pipPage || pipPage.isClosed() ) return ERROR_MESSAGES.pipPageClosed;
    if( fullscreenPip ) {
        const error = await ensurePipNotFullscreen();
        if( !error ) await goHome();
        return error;
    }
    await goHome();
    if( !pipPage || pipPage.isClosed() ) return ERROR_MESSAGES.pipPageClosed;
    await pipPage.bringToFront();
    const error = await controlPipVideo("fullscreen");
    if( error ) await goHome();
    else fullscreenPip = true;
    return error;
}

async function ensurePipNotFullscreen() {
    const error = await controlPipVideo("pip");
    if( !error ) fullscreenPip = false;
    return error;
}

async function controlPipVideo(action) {
    if( !pipVideo || !pipPage || pipPage.isClosed() ) return ERROR_MESSAGES.pipPageClosed;
    try {
        await pipVideo.run(action);
        return false;
    } catch(err) {
        return err.userMessage || ERROR_MESSAGES.couldNotFindVideo;
    }
}

/**
 * Make the microphone on GuyStation listen for input.
 * @returns {Promise<boolean|string>} A promise containing an error message if there is one or false if there is not.
 */
async function listenMic() {
    if( !menuPage || menuPage.isClosed() ) {
        return Promise.resolve(ERROR_MESSAGES.menuPageClosed);
    }

    await menuPage.evaluate( () => {
        speechInput();
    });

    return Promise.resolve(false);
}

/**
 * Detect a hotword.
 * Modified from here: https://github.com/Picovoice/porcupine/blob/master/demo/nodejs/mic.js
 */
 function detectHotword() {
    let handle = new Porcupine(
        VOICE_KEYWORD_PATHS,
        VOICE_SENSITIVITIES
    );

    let recorderType = VOICE_RECORDER_TYPE;

    const frameLength = handle.frameLength;
    const sampleRate = handle.sampleRate;

    hotwordRecording = recorder.record({
        sampleRate: sampleRate,
        channels: 1,
        audioType: "raw",
        recorder: recorderType,
        sampleRateHertz: VOICE_SAMPLE_RATE_HERTZ
    });

    let frameAccumulator = [];

    hotwordRecording.stream().on("data", (data) => {
        // Two bytes per Int16 from the data buffer
        let newFrames16 = new Array(data.length / 2);
        for (let i = 0; i < data.length; i += 2) {
            newFrames16[i / 2] = data.readInt16LE(i);
        }

        // Split the incoming PCM integer data into arrays of size Porcupine.frameLength. If there's insufficient frames, or a remainder,
        // store it in 'frameAccumulator' for the next iteration, so that we don't miss any audio data
        frameAccumulator = frameAccumulator.concat(newFrames16);
        let frames = chunkArray(frameAccumulator, frameLength);

        if (frames[frames.length - 1].length !== frameLength) {
            // store remainder from divisions of frameLength
            frameAccumulator = frames.pop();
        }
        else {
            frameAccumulator = [];
        }

        for (let frame of frames) {
            let index = handle.process(frame);
            if (index !== -1) {
                console.log(`Detected '${VOICE_KEYWORDS[index]}'`);
                listenMic();
            }
        }
    });

    console.log(`Listening for wake word(s): ${VOICE_KEYWORDS}`);
    process.stdin.resume();
}

/**
 * Chunk an array.
 */
 function chunkArray(array, size) {
    return Array.from({ length: Math.ceil(array.length / size) }, (v, index) =>
        array.slice(index * size, index * size + size)
    );
}

/**
 * Execute a command and return its standard output.
 * @param {string} command - The command to run.
 * @returns {string} The stdout of the command.
 */
async function execPromise( command ) {
    let output = await exec(command);
    return Promise.resolve(output.stdout);
}

/**
 * Get the current IP address
 * @returns {Promise<string>} A promise containing an IP address.
 */
function getIp() {
    return new Promise( (resolve, reject) => {
        let ipTries = 0;
        let waitForIp = async function() {
            ipTries++;
            try {
                for( const addresses of Object.values(os.networkInterfaces()) ) {
                    const ipv4 = (addresses || []).find(addr => !addr.internal &&
                        (addr.family === "IPv4" || addr.family === 4) && !addr.address.startsWith("127."));
                    if( ipv4 ) return resolve(ipv4.address);
                }
            }
            catch(err) {}
            if( ipTries < IP_TRIES ) setTimeout( waitForIp, IP_WAIT );
            else resolve("");
        }
        waitForIp();
    } );
}
