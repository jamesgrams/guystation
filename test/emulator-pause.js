const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

const source = fs.readFileSync(require.resolve("../src/index.js"), "utf8");
const original = { pid: 21 };
const next = { pid: 42 };
const commands = [];
const context = vm.createContext({
    currentSystem: "ps1", currentEmulator: original, MEDIA: "media", SYSTEM_DOS: "dos", recordCurrentPlaytime: () => {},
    pendingGameLaunches: 0, needToRefocusGame: false, stopLaunchCover() {},
    isBrowserOrClone: () => false, ensureProperResolution: async () => {},
    SLEEP_HALF_COMMAND: "delay", PAUSE_COMMAND: "pause ", RESUME_COMMAND: "resume "
});
for( const name of ["pauseGame", "resumeGame", "goHome", "gameHasInput", "syncMenuInput", "screencastPrepare", "screencastFix",
    "startPip", "stopGuystation", "quitGame"] ) {
    vm.runInContext(source.match(new RegExp("^(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], context);
}

async function run() {
    // The user can quit and launch a new emulator while Home is waiting for focus.
    context.execPromise = async command => {
        if( command === "delay" ) context.currentEmulator = next;
        else commands.push(command);
    };
    await context.pauseGame(original);
    context.currentEmulator = original;
    await context.resumeGame();
    assert.deepStrictEqual(commands, []);

    context.execPromise = async command => { if( command !== "delay" ) commands.push(command); };
    await context.pauseGame(next);
    await context.resumeGame();
    assert.deepStrictEqual(commands, ["pause 42", "resume 42"]);

    const signals = [];
    next.signalWine = signal => signals.push(signal);
    await context.pauseGame(next);
    await context.resumeGame();
    assert.deepStrictEqual(signals, ["SIGSTOP", "SIGCONT"]);
    commands.splice(2);
    delete next.signalWine;

    context.execPromise = async command => {
        if( command === "delay" ) context.recordCurrentPlaytime = () => {};
        else commands.push(command);
    };
    await context.pauseGame(next);
    assert.deepStrictEqual(commands, ["pause 42", "resume 42"]);

    // A game or browser title can change while a hardware Home event waits for
    // window focus, including when the menu was already visible.
    let stopped = 0, focused = 0;
    const inputStates = [];
    Object.assign(context, {
        currentEmulator: true, currentSystem: "browser", currentGameStart: 10, dedicatedMenuWindow: true,
        isBrowserOrClone: system => system === "browser", browsePage: null,
        stopFullscreenChecks() {}, menuPageIsActive: async () => true, syncPipWindow() {},
        menuPage: {isClosed: () => false, bringToFront: async () => { focused++; },
            evaluate: async (fn, active) => inputStates.push(active)},
        pauseRemoteMedia() {}, stopUpdatePlaytime() { stopped++; context.recordCurrentPlaytime = null; },
        ensurePipNotFullscreen: async () => {
            context.recordCurrentPlaytime = () => {};
            context.currentGameStart = 20;
            return true;
        }
    });
    assert.strictEqual((await context.goHome()).didPause, false);
    assert.strictEqual(context.currentGameStart, 20);
    assert.strictEqual(focused, 0);
    assert.strictEqual(stopped, 0);
    context.ensurePipNotFullscreen = async () => {};
    await context.goHome();
    assert.strictEqual(context.currentGameStart, null);
    assert.strictEqual(stopped, 1);
    assert.strictEqual(focused, 1);

    // A queued final write may finish after the next game takes focus.
    context.recordCurrentPlaytime = () => {};
    context.stopUpdatePlaytime = async () => {
        context.currentEmulator = original;
        context.currentGameStart = 30;
        context.recordCurrentPlaytime = () => {};
    };
    assert.strictEqual((await context.goHome()).didPause, false);
    assert.strictEqual(context.currentGameStart, 30);
    assert.strictEqual(focused, 2);

    // Escape during DOSBox startup can reach Home before the game takes focus.
    const dos = { pid: 84, menuRequested: false };
    Object.assign(context, {
        currentEmulator: dos, currentSystem: "dos", currentGameStart: 40, recordCurrentPlaytime: () => {},
        ensurePipNotFullscreen: async () => { assert.strictEqual(dos.menuRequested, true); },
        menuPageIsActive: async () => true,
        stopUpdatePlaytime: async () => { context.recordCurrentPlaytime = null; },
        execPromise: async command => { if( command !== "delay" ) commands.push(command); }
    });
    const focusBeforeDos = focused;
    assert.strictEqual((await context.goHome()).didPause, true);
    assert.strictEqual(commands.pop(), "pause 84");
    assert.strictEqual(focused - focusBeforeDos, 2);
    assert.strictEqual(context.currentGameStart, null);
    assert.strictEqual(dos.menuRequested, true);

    // Starting capture briefly brings the menu forward. An already focused
    // Chrome window must not skip the game's pause or accept input in the gap.
    Object.assign(context, {
        currentSystem: "ps1", currentEmulator: original, currentGameStart: 50,
        currentGame: "Game", currentParentsString: "", SEPARATOR: "/", recordCurrentPlaytime: () => {},
        systemsDict: {}, players: {playing: {systems: {ps1: {name: "device game"}}}},
        fullscreenPip: false, properResolution: "1080", properEmulatorResolution: null,
        ensurePipNotFullscreen() {}, readEmulatorResolution: async system => {
            assert.strictEqual(system, context.players.playing.systems.ps1);
            return "1080";
        }, hideSharingPrompt() {},
        launchGame: async (...args) => {
            assert.strictEqual(args[8], context.players.playing);
            original.menuRequested = false;
            context.currentGameStart = 60;
            await context.syncMenuInput();
        }
    });
    inputStates.length = 0;
    await context.screencastPrepare(false);
    assert.strictEqual(commands.pop(), "pause 21");
    assert.strictEqual(context.needToRefocusGame, true);
    await context.screencastFix(false);
    assert.deepStrictEqual(inputStates, [true, true]);
    await context.goHome();
    assert.strictEqual(inputStates.pop(), false);

    // A game can exit while capture is reading the display mode.
    await context.launchGame("ps1", "Game", false, [], true, false, undefined, undefined, context.players.playing);
    context.properEmulatorResolution = null;
    context.readEmulatorResolution = async () => {
        context.currentEmulator = context.currentGameStart = null;
        await context.syncMenuInput();
        return "720";
    };
    await context.screencastPrepare(false);
    assert.strictEqual(context.needToRefocusGame, false);
    assert.strictEqual(context.properEmulatorResolution, null);
    assert.strictEqual(inputStates.pop(), false);

    // PiP opens Chrome before going Home. Even a failed navigation must wait
    // for the speed key to come up before transferring keyboard focus.
    const events = [];
    const speed = {stop: async () => {
        await Promise.resolve();
        events.push("release");
    }};
    Object.assign(context, {
        currentEmulator: {pid: 63, speed, menuRequested: false}, currentGameStart: 61,
        releasePipVideo: async () => { events.push("release video"); }, pipVideo: null,
        pipPage: {isClosed: () => false, bringToFront: () => events.push("focus Chrome"),
            goto: async () => { throw new Error("bad URL"); }},
        closePage: async () => {}, ERROR_MESSAGES: {invalidUrl: "bad URL"},
        launchGame: async () => { events.push("resume"); }
    });
    assert.strictEqual(await context.startPip("bad URL"), "bad URL");
    assert.deepStrictEqual(events, ["release", "release video", "focus Chrome", "resume"]);

    // A profile edit may have removed the system from the menu. Quit still
    // has to give the emulator a chance to finish saving before forcing exit.
    events.length = 0;
    Object.assign(context, {
        currentEmulator: {pid: 65, killFirst: true, speed, removeListener() {}},
        players: {}, systemsDict: {}, blankCurrentGame() {}, updateTwitchStream() {},
        disableQuitMotionDetectGameOnIdle() {}, KILL_FIRST_COMMAND: "close ", KILL_COMMAND: "kill ",
        execPromise: async command => { events.push(command); }
    });
    assert.strictEqual(await context.quitGame(), false);
    assert.deepStrictEqual(events, ["release", "resume 65", "close 65", "delay", "kill 65"]);

    // The TV display outlives the server. Release any held key before exiting.
    events.length = 0;
    Object.assign(context, {
        currentEmulator: {pid: 66, speed},
        discImports: {shutdown() { events.push("stop disc jobs"); }},
        stoppingGuystation: false, shadowLaunch: {shutdown() { events.push("stop Shadow"); }},
        localTvGamepads: null, expressStatic: null, expressDynamic: null, switch2Stream: {stop() {}},
        muteSubscription: null, ensureMuteTimeout: null, clearTimeout, hotwordRecording: null,
        socketsServer: null, youtubeDial: {close() {}}, browser: null, SIGTERM: "SIGTERM",
        process: {pid: 100, removeListener() {}, kill(pid, signal) { events.push([pid, signal]); }}
    });
    await Promise.all([context.stopGuystation(), context.stopGuystation()]);
    assert.deepStrictEqual(events, ["stop disc jobs", "release", "stop Shadow", [100, "SIGTERM"]]);
}

run().catch(error => { console.error(error); process.exitCode = 1; });
