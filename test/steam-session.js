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

async function run() {
    await checkSnapDispatch();
    await checkLibrary();
    const {calls, platform, state} = fixture();
    // The URI dispatcher exits before Proton has a game window.
    setTimeout(() => { state.alive = true; state.windows = [{id: "0xa1"}]; }, 15);
    const session = await launchSteamSession(options, platform);
    assert.deepStrictEqual(calls, [["player", "snap", "440"], ["focus", "0xa1"]]);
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
