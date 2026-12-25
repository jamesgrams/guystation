const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const {EventEmitter} = require("events");
const {launchSteamSession, launchSteamLibrary} = require("../src/lib/steam-session");

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const options = {appId: "440", username: "player", launcher: "snap"};

function fixture() {
    const child = new EventEmitter(), calls = [];
    const state = {alive: false, windows: []};
    let preparedFor;
    const platform = {
        readAccount: async name => ({name, uid: 1000}),
        async prepareControllerSettings(account) {
            await delay(1);
            preparedFor = account;
        },
        async dispatch(account, launcher, appId) {
            assert.strictEqual(preparedFor, account, "prepare the player's settings before opening a game or the Library");
            calls.push([account.name, launcher, appId]);
            setTimeout(() => child.emit("exit", 0), 1);
            return child;
        },
        async inspectGame(appId, uid) {
            assert.strictEqual(appId, options.appId);
            assert.strictEqual(uid, 1000);
            return state;
        },
        async inspectLibrary(uid) {
            assert.strictEqual(uid, 1000);
            return state;
        },
        activate: async id => calls.push(["focus", id]),
        close: async id => calls.push(["close", id]),
        minimize: async id => calls.push(["minimize", id]),
        sleep: delay, startupTimeout: 150, quitTimeout: 40, pollInterval: 4
    };
    return {platform, child, calls, state};
}

async function checkSnapDispatch() {
    const source = fs.readFileSync(require.resolve("../src/lib/steam-session"), "utf8");
    const functionText = source.match(/^async function dispatch\([^]*?^\}/m)[0];
    for( const uid of [0, 1000] ) {
        const env = {DISPLAY: ":7", XAUTHORITY: "/tmp/GuyStation desktop/auth", PULSE_SERVER: "unix:/tmp/gs-audio",
            DBUS_SESSION_BUS_ADDRESS: "unix:path=/tmp/unrelated-service-bus"};
        let command, args, options;
        const dispatch = vm.runInNewContext("(" + functionText + ")", {
            process: {getuid: () => uid, env}, path,
            spawn(file, argv, config) {
                command = file; args = Array.from(argv); options = config;
                return {pid: 1234, unref() {}};
            }
        });
        await dispatch({name: "player", home: "/home/player", uid: 1000}, "snap", "440");
        assert.strictEqual(options.env.DBUS_SESSION_BUS_ADDRESS, "unix:path=/run/user/1000/bus");
        if( uid === 0 ) {
            assert.strictEqual(command, "/usr/bin/sudo");
            assert.deepStrictEqual(args.splice(0, 8), ["-n", "-H", "-u", "player", "--", "/usr/bin/env",
                "XDG_RUNTIME_DIR=/run/user/1000", "DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/1000/bus"]);
            command = args.shift();
        }
        assert.strictEqual(command, "/usr/bin/systemd-run");
        for( const flag of ["--user", "--wait", "--setenv=DISPLAY=:7", "--setenv=XAUTHORITY=/tmp/GuyStation desktop/auth",
            "--setenv=PULSE_SERVER=unix:/tmp/gs-audio", "--setenv=DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/1000/bus"] ) {
            assert(args.includes(flag), flag);
        }
        assert.deepStrictEqual(args.slice(-6), ["/usr/bin/snap", "run", "steam", "-silent", "-applaunch", "440"]);
        await dispatch({name: "player", home: "/home/player", uid: 1000}, "snap", null);
        assert.deepStrictEqual(args.slice(-4), ["/usr/bin/snap", "run", "steam", "steam://open/games"]);
    }
    // Node 12 does not emit the later ChildProcess "spawn" event. Use real,
    // harmless processes here to check successful and failed spawn behavior.
    const account = {name: "player", home: "/home/player", uid: 1000};
    for( const file of ["/bin/true", "/missing-guystation-steam-fixture"] ) {
        const dispatch = vm.runInNewContext("(" + functionText + ")", {
            process: {getuid: () => 1000, env: {}}, path,
            spawn: () => require("child_process").spawn(file, [], {stdio: "ignore"})
        });
        if( file === "/bin/true" ) assert((await dispatch(account, "snap", null)).pid);
        else await assert.rejects(dispatch(account, "snap", null), {code: "ENOENT"});
    }
}

async function checkLibraryWindows() {
    const source = fs.readFileSync(require.resolve("../src/lib/steam-session"), "utf8");
    const functionText = source.match(/^async function inspectLibrary\([^]*?^\}/m)[0];
    const candidates = [
        ["0x01", "steam.steam", "Steam"], ["0x02", "steam.steam", "Sign in to Steam"],
        ["0x03", "steam.steam", "Friends List"], ["0x04", "steam_app_440.steam_app_440", "Steam"],
        ["0x05", "chromium.Chromium", "Steam"], ["0x06", "steam.Steam", "Steam"],
        ["0x07", "steam.steam", "Steam"], ["0x08", "steam.steam", "Steam"],
        ["0x09", "steamwebhelper.steam", "Steam"], ["0x0a", "steam.Steam", "Steam - Library"]
    ];
    const inspect = vm.runInNewContext("(" + functionText + ")", {
        commandOptions: {}, fs,
        async exec(command, args) {
            if( command === "wmctrl" ) return {stdout: candidates.map(([id, cls, title], index) =>
                [id, 0, process.pid, 10, 10, 600 + index, 400, cls, "test-host", title].join(" ")).join("\n")};
            assert.strictEqual(command, "xprop");
            if( args[1] === "0x06" ) return {stdout: "WM_TRANSIENT_FOR(WINDOW): window id # 0x01"};
            if( args[1] === "0x07" ) return {stdout: "_NET_WM_WINDOW_TYPE(ATOM) = _NET_WM_WINDOW_TYPE_DIALOG"};
            if( args[1] === "0x08" ) return {stdout: "STEAM_GAME(CARDINAL) = 440"};
            if( args[1] === "0x09" ) return {stdout: "_NET_WM_WINDOW_TYPE(ATOM) = _NET_WM_WINDOW_TYPE_NORMAL\nSTEAM_GAME(CARDINAL) = 769"};
            if( args[1] === "0x0a" ) return {stdout: "STEAM_GAME(CARDINAL) = 0"};
            return {stdout: "_NET_WM_WINDOW_TYPE(ATOM) = _NET_WM_WINDOW_TYPE_NORMAL"};
        }
    });
    const state = await inspect(process.getuid());
    assert(state.alive);
    assert.deepStrictEqual(Array.from(state.windows, window => window.id), ["0x0a", "0x09", "0x01"]);
    assert(!(await inspect(process.getuid() + 1)).alive);
}

async function checkLibrary() {
    await checkLibraryWindows();
    for( const alreadyOpen of [true, false] ) {
        const {calls, platform, state} = fixture();
        function open() { state.alive = true; state.windows = [{id: "0x01"}]; }
        if( alreadyOpen ) open();
        else setTimeout(open, 15);
        const session = await launchSteamLibrary(options, platform);
        const library = ["player", "snap", null];
        assert.deepStrictEqual(calls, [library, ["focus", "0x01"]]);
        assert.strictEqual(await session.pause(), false);
        assert(await session.ownsWindow(1));
        state.windows = [{id: "0x02"}]; // main window was replaced while viewing the Store
        await session.focus();
        assert.deepStrictEqual(calls.slice(2), [library, ["focus", "0x02"]]);
        await session.quit();
        assert.deepStrictEqual(calls.slice(4), [["minimize", "0x02"]]);
        assert(!session.running);
        assert(state.alive);
    }
    const failed = fixture();
    failed.platform.startupTimeout = 30;
    await assert.rejects(launchSteamLibrary(options, failed.platform), /did not open the Library window.*sign-in/);
    const closed = fixture();
    closed.state.alive = true; closed.state.windows = [{id: "0x1"}];
    const session = await launchSteamLibrary(options, closed.platform);
    const exit = new Promise(resolve => session.once("exit", resolve));
    closed.state.alive = false; closed.state.windows = [];
    const timer = setTimeout(() => { throw new Error("Missing natural Library exit"); }, 150);
    await exit;
    clearTimeout(timer);
    assert(!session.running);
}

async function checkMouseWindow() {
    const source = fs.readFileSync(require.resolve("../src/lib/steam-session"), "utf8");
    const {platform} = fixture();
    let listing = "0x42 0 101 1920 0 1280 720 scummvm.ScummVM host Game";
    platform.inspectGame = vm.runInNewContext("(" + source.match(/^async function inspectGame\([^]*?^\}/m)[0] + ")", {
        commandOptions: {}, isGameReaper: async () => true,
        async exec(command) {
            if (command === "ps") return {stdout: "100 1 S reaper\n101 100 S scummvm"};
            if (command === "wmctrl") return {stdout: listing};
            return {stdout: "STEAM_GAME(CARDINAL) = 440"};
        }
    });
    platform.isGameReaper = async () => true;
    const session = await launchSteamSession(options, platform);
    assert.strictEqual(session.relativeMouseWindow.id, "0x42");
    assert.strictEqual(session.relativeMouseWindow.left, 1920);
    listing = "0x43 0 3 0 0 1280 720 scummvm.scummvm host Game"; // namespace-local PID
    await session.focus();
    assert.strictEqual(session.relativeMouseWindow.id, "0x43");
    listing = "0x44 0 101 0 0 1280 720 other.other host ScummVM";
    await session.focus();
    assert.strictEqual(session.relativeMouseWindow, null, "match the window class, never the title");
    platform.inspectGame = async () => ({alive: false, windows: []});
    await session.quit();
}

async function checkUndertaleFullscreen() {
    const source = fs.readFileSync(require.resolve("../src/lib/steam-session"), "utf8");
    const keys = [];
    let title = "Steam", fullscreen = false;
    const checkGameFullscreen = vm.runInNewContext("(" + source.match(/^async function checkGameFullscreen\([^]*?^\}/m)[0] + ")", {
        commandOptions: {},
        async exec(command, args) {
            if( command === "xprop" ) {
                assert.strictEqual(args[1], "0x42");
                return {stdout: 'WM_NAME(STRING) = "' + title + '"\n_NET_WM_STATE(ATOM) = ' +
                    (fullscreen ? "_NET_WM_STATE_FULLSCREEN, _NET_WM_STATE_FOCUSED" : "_NET_WM_STATE_FOCUSED")};
            }
            assert.strictEqual(command, "xdotool");
            keys.push(Array.from(args));
        }
    });
    const shortcut = {title: "UNDERTALE", key: "F4"};
    await checkGameFullscreen("0x42", shortcut);
    assert.deepStrictEqual(keys, [], "never toggle a Steam dialog");
    title = "UNDERTALE";
    fullscreen = true;
    assert(await checkGameFullscreen("0x42", shortcut));
    assert.deepStrictEqual(keys, [], "do not toggle a fullscreen window back to windowed");

    const {platform, state} = fixture();
    state.alive = true;
    state.windows = [{id: "0x41"}];
    platform.inspectGame = async id => {
        assert.strictEqual(id, "391540");
        return state;
    };
    const checks = [];
    platform.checkGameFullscreen = async (id, rule) => {
        checks.push(id);
        fullscreen = checks.length > 2; // first press was too early for the runner
        return checkGameFullscreen(id, rule);
    };
    const session = await launchSteamSession({...options, appId: "391540"}, platform);
    session.menuRequested = true;
    await delay(25);
    assert.deepStrictEqual(checks, [], "no fullscreen input while at Home");
    state.windows = [{id: "0x42"}];
    await session.focus();
    session.menuRequested = false;
    for( let i = 0; i < 30 && checks.length < 3; i++ ) await delay(5);
    assert.deepStrictEqual(checks, ["0x42", "0x42", "0x42"]);
    const key = ["key", "--window", "0x42", "--delay", "100", "F4"];
    assert.deepStrictEqual(keys, [key, key], "target the current game window and verify before retrying");
    state.alive = false;
    state.windows = [];
    await session.quit();

    const other = fixture();
    other.platform.checkGameFullscreen = async id => checks.push(id);
    other.state.alive = true;
    other.state.windows = [{id: "0x55"}];
    const another = await launchSteamSession(options, other.platform);
    await delay(25);
    assert(!checks.includes("0x55"), "unconfigured games never receive fullscreen shortcuts");
    other.state.alive = false;
    other.state.windows = [];
    await another.quit();
}

async function checkGamePause() {
    const {platform, state, calls} = fixture();
    state.alive = true;
    state.windows = [{id: "0x000000ab", pid: "3"}]; // namespace-local PID, not a host process to signal
    state.reapers = ["500"];
    const processes = {
        500: {name: "reaper", parent: "400"},
        501: {name: "bwrap", parent: "500"},
        502: {name: "game", parent: "501"},
        503: {name: "already stopped", parent: "502", state: "T"},
        504: {name: "steamwebhelper", parent: "501"},
        505: {name: "shared client child", parent: "504"},
        506: {name: "no longer a child", parent: "1"}
    };
    state.members = new Set(Object.keys(processes));
    platform.isGameReaper = async () => state.alive;
    platform.processInfo = (pid, uid) => {
        assert.strictEqual(uid, 1000);
        return {started: pid, state: "S", ...processes[pid]};
    };
    platform.signal = (pid, signal) => calls.push([signal, pid]);
    platform.close = async id => { calls.push(["close", id]); state.alive = false; state.windows = []; };
    const session = await launchSteamSession(options, platform);
    assert(await session.ownsWindow("171"));
    assert(!await session.ownsWindow("0x42"));
    assert(!await session.ownsWindow("invalid"));
    const stopped = [["SIGSTOP", "501"], ["SIGSTOP", "502"]];
    const resumed = [["SIGCONT", "501"], ["SIGCONT", "502"]];
    assert(await session.pause());
    assert(await session.pause());
    assert.deepStrictEqual(calls.slice(1), stopped);
    processes[502].started = "different process";
    state.windows = [{id: "0x42"}];
    assert(!await session.ownsWindow(171));
    assert(await session.ownsWindow(66));
    await session.focus();
    await session.resume();
    assert.deepStrictEqual(calls.slice(3), [["SIGCONT", "501"], ["focus", "0x42"]]);

    // A partially failed freeze must immediately release every process already stopped.
    const signal = platform.signal;
    platform.signal = (pid, type) => {
        if( pid === "502" ) throw new Error("Cannot stop game");
        signal(pid, type);
    };
    await assert.rejects(session.pause(), /Cannot stop game/);
    assert.deepStrictEqual(calls.slice(5), [["SIGSTOP", "501"], ["SIGCONT", "501"]]);
    platform.signal = signal;

    // A focus request can arrive while a delayed Home pause is enumerating PIDs.
    const inspect = platform.inspectGame;
    let release;
    platform.inspectGame = () => new Promise(resolve => { release = () => resolve(state); });
    const pending = session.pause();
    platform.inspectGame = inspect;
    await session.focus();
    release();
    assert.strictEqual(await pending, false);
    assert.deepStrictEqual(calls.slice(7), [["focus", "0x42"]]);
    assert(await session.pause());
    calls.length = 0;
    platform.inspectGame = async () => { throw new Error("Cannot open display."); };
    await assert.rejects(session.focus(), /Cannot open display/);
    await assert.rejects(session.quit(), /Cannot open display/);
    assert.deepStrictEqual(calls, [], "inspection failure should leave the game stopped");
    platform.inspectGame = inspect;
    platform.activate = async () => { throw new Error("Cannot activate"); };
    await assert.rejects(session.focus(), /Cannot activate/);
    assert.deepStrictEqual(calls.splice(0), [...resumed, ...stopped]);
    const close = platform.close;
    platform.close = async () => {};
    await assert.rejects(session.quit(), /finish quitting/);
    assert.deepStrictEqual(calls.splice(0), [...resumed, ...stopped]);

    // Shutdown or another explicit resume supersedes an earlier failed attempt.
    platform.activate = async () => { await session.resume(); throw new Error("Cannot activate"); };
    await assert.rejects(session.focus(), /Cannot activate/);
    assert.deepStrictEqual(calls.splice(0), resumed);
    platform.close = close;
    assert(await session.pause());
    await session.quit();
    assert.deepStrictEqual(calls, [...stopped, ...resumed, ["close", "0x42"]]);
    assert(!await session.ownsWindow(66));
    assert(!await session.pause());
}

async function checkWindowListingErrors() {
    const {platform, state, calls} = fixture();
    const inspect = platform.inspectGame;
    const waits = [];
    platform.sleep = async ms => waits.push(ms);
    state.alive = true;
    state.windows = [{id: "0x11"}];
    const session = await launchSteamSession(options, platform);
    platform.inspectGame = async () => { throw new Error("Cannot open display."); };
    await assert.rejects(session.quit(), /Cannot open display/);
    assert.deepStrictEqual(waits, []);
    // Even a persistent X11 error cannot be interpreted as a successful quit.
    platform.inspectGame = async () => { throw new Error("BadWindow (invalid Window parameter)"); };
    await assert.rejects(session.quit(), /BadWindow/);
    assert(waits.length && waits.reduce((sum, ms) => sum + ms, 0) < 1000);
    assert(session.running);
    assert.deepStrictEqual(calls, [["focus", "0x11"]]);
    let stale = true;
    platform.inspectGame = async (...args) => {
        if( stale ) {
            stale = false;
            throw new Error("BadDrawable (invalid Pixmap or Window parameter)");
        }
        return inspect(...args);
    };
    state.windows = [{id: "0x22"}];
    platform.close = async id => { calls.push(["close", id]); state.alive = false; state.windows = []; };
    await session.quit();
    assert.deepStrictEqual(calls.slice(1), [["close", "0x22"]]);
    assert(!session.running);
}

async function run() {
    await checkSnapDispatch();
    await checkLibrary();
    await checkMouseWindow();
    await checkUndertaleFullscreen();
    await checkGamePause();
    await checkWindowListingErrors();
    const {calls, platform, state} = fixture();
    // The URI dispatcher exits before Proton has a game window.
    setTimeout(() => { state.alive = true; state.windows = [{id: "0xa1"}]; }, 15);
    const session = await launchSteamSession(options, platform);
    assert.deepStrictEqual(calls, [["player", "snap", "440"], ["focus", "0xa1"]]);
    assert.strictEqual(await session.pause(), false, "a window alone is not proof of host PID ownership");
    assert(session.running);
    state.windows = [{id: "0xb2"}];
    await session.focus();
    assert.deepStrictEqual(calls[2], ["focus", "0xb2"]);
    await assert.rejects(session.quit(), /finish quitting/);
    assert.deepStrictEqual(calls[3], ["close", "0xb2"]);
    assert(session.running);
    let naturalExits = 0;
    session.on("exit", () => naturalExits++);
    platform.close = async () => { state.alive = false; state.windows = []; };
    await session.quit();
    assert(!session.running);
    assert.strictEqual(naturalExits, 0);

    // Reattach to a running title rather than launching a duplicate copy.
    const attached = fixture();
    attached.state.alive = true;
    setTimeout(() => { attached.state.windows = [{id: "0xbb"}]; }, 12);
    const running = await launchSteamSession(options, attached.platform);
    assert.deepStrictEqual(attached.calls, [["focus", "0xbb"]]);
    attached.state.windows = [];
    await assert.rejects(running.focus(), /window/);
    const exited = new Promise(resolve => running.once("exit", resolve));
    attached.state.alive = false;
    const timeout = setTimeout(() => { throw new Error("Missing natural Steam exit"); }, 500);
    await exited;
    clearTimeout(timeout);
    assert(!running.running);

    function failedDispatch() {
        const failed = fixture();
        failed.platform.dispatch = async () => {
            setTimeout(() => failed.child.emit("exit", 1), 1);
            return failed.child;
        };
        return failed;
    }
    const forwarded = failedDispatch();
    setTimeout(() => { forwarded.state.alive = true; forwarded.state.windows = [{id: "0xab"}]; }, 16);
    const pending = await launchSteamSession(options, forwarded.platform);
    forwarded.state.alive = false;
    forwarded.state.windows = [];
    await pending.quit();
    await assert.rejects(launchSteamSession(options, failedDispatch().platform), /did not open.*status 1/);
    await assert.rejects(launchSteamSession({...options, launcher: "native"}, failedDispatch().platform), /^Error: Steam launcher exited with status 1$/);
    const missing = fixture();
    missing.platform.dispatch = async () => {
        setTimeout(() => missing.child.emit("error", new Error("spawn ENOENT")), 1);
        return missing.child;
    };
    await assert.rejects(launchSteamSession(options, missing.platform), /^Error: spawn ENOENT$/);
    await assert.rejects(launchSteamSession(options, fixture().platform), /sign-in/);
    const crashed = fixture();
    crashed.state.alive = true;
    setTimeout(() => { crashed.state.alive = false; }, 12);
    await assert.rejects(launchSteamSession(options, crashed.platform), /exited before opening/);
    await assert.rejects(launchSteamSession({...options, appId: "440 --anything"}, platform), /Invalid Steam AppID/);
}

run().catch(error => { console.error(error); process.exitCode = 1; });
