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
for( const name of ["pauseGame", "resumeGame", "goHome", "gameHasInput", "syncMenuInput", "screencastPrepare", "screencastFix"] ) {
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

    context.execPromise = async command => {
        if( command === "delay" ) context.recordCurrentPlaytime = () => {};
        else commands.push(command);
    };
    await context.pauseGame(next);
    assert.deepStrictEqual(commands, ["pause 42", "resume 42"]);

    // A game or browser title can change while a hardware Home event waits for
    // window focus, including when the menu was already visible.
    let stopped = 0, focused = 0, keyboardsClosed = 0;
    const inputStates = [];
    Object.assign(context, {
        currentEmulator: true, currentSystem: "browser", currentGameStart: 10, dedicatedMenuWindow: true,
        isBrowserOrClone: system => system === "browser", browsePage: null,
        stopFullscreenChecks() {}, menuPageIsActive: async () => true, blankOnboardInstance() { keyboardsClosed++; }, syncPipWindow() {},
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
    assert.strictEqual(keyboardsClosed, 1);

    // A queued final write may finish after the next game opens its keyboard.
    context.recordCurrentPlaytime = () => {};
    context.stopUpdatePlaytime = async () => {
        context.currentEmulator = original;
        context.currentGameStart = 30;
        context.recordCurrentPlaytime = () => {};
    };
    assert.strictEqual((await context.goHome()).didPause, false);
    assert.strictEqual(context.currentGameStart, 30);
    assert.strictEqual(keyboardsClosed, 1);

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
        systemsDict: {ps1: {}}, fullscreenPip: false, properResolution: "1080", properEmulatorResolution: null,
        ensurePipNotFullscreen() {}, readEmulatorResolution: async () => "1080", hideSharingPrompt() {},
        launchGame: async () => {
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
    await context.launchGame();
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
}

run().catch(error => { console.error(error); process.exitCode = 1; });
