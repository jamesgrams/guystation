"use strict";

const assert = require("assert");
const os = require("os");
const path = require("path");
const vm = require("vm");
const fs = require("fs-extra");
const {createGameEz} = require("../src/lib/game-ez");
const {createSpeedControl, configureSpeed, citraSpeedAvailable} = require("../src/lib/emulator-speed");
const {readEzNativeIni} = require("../src/lib/ez-config-files");
const {prepareShadowControls, prepareShadowSpeed, createShadowBindings} = require("../src/lib/shadow-controls");

async function lifecycle() {
    const events = [], states = [];
    let focus = true;
    const env = {DISPLAY: ":208"};
    const options = {env, focused: async () => focus, publish: state => states.push(state),
        run: async (cmd, args, opts) => {
            assert.strictEqual(cmd, "xdotool");
            assert.strictEqual(opts.env, env);
            events.push([args[0], args[args.length - 1]]);
        }};
    const speed = createSpeedControl({hold: "F12", label: "Fast"}, options);
    assert(!speed.state().available);
    speed.start();
    const generation = speed.state().generation;
    await speed.tap("wrong game", "p1");
    assert(!events.length);
    await speed.tap(generation, "p1");
    assert(speed.state().active);
    await speed.disconnect("p2");
    assert(speed.state().active);
    focus = false;
    await speed.disconnect("p1");
    await speed.tap(generation, "p1");
    assert(!speed.state().active);
    assert.deepStrictEqual(events, [["keydown", "F12"], ["keyup", "F12"]]);
    focus = true;
    await speed.tap(generation, "p1");
    await speed.stop();
    assert(!states[states.length - 1].available);
    speed.start();
    assert.notStrictEqual(generation, speed.state().generation);
    await speed.tap(generation, "p1");
    assert.strictEqual(events.length, 4);
    const next = speed.state().generation;
    await Promise.all([speed.tap(next, "p1"), speed.tap(next, "p1")]);
    assert(!speed.state().active);
    assert.strictEqual(events.length, 6);
    // Leaving during the asynchronous focus check must cancel the press.
    let resume;
    const checking = new Promise(resolve => { resume = resolve; });
    const slow = createSpeedControl({hold: "F1"}, {...options, focused: () => checking});
    slow.start();
    const tap = slow.tap(slow.state().generation, "p1");
    await Promise.resolve();
    const stop = slow.stop();
    resume(true);
    await Promise.all([tap, stop]);
    assert.strictEqual(events.length, 6);

    // Disconnect can race an in-progress focus check, queued taps and
    // reconnecting to the same game with the same socket.
    const verify = new Promise(resolve => { resume = resolve; });
    const reconnect = createSpeedControl({hold: "F1"}, {...options, focused: () => verify});
    reconnect.start();
    const press = () => reconnect.tap(reconnect.state().generation, "viewer");
    const pending = press();
    await Promise.resolve();
    const queued = press();
    const leaving = reconnect.disconnect("viewer");
    const resumed = press();
    resume(true);
    await Promise.all([pending, queued, leaving, resumed]);
    assert.deepStrictEqual(events.slice(6), [["keydown", "F1"]]);
    await reconnect.stop();

    const toggle = createSpeedControl({toggle: "Tab", label: "Fast"}, {...options, shadow: true});
    toggle.start();
    assert(toggle.state().shadow);
    await toggle.tap(toggle.state().generation);
    await toggle.stop();
    assert.deepStrictEqual(events.slice(-2), [["key", "Tab"], ["key", "Tab"]]);
    const cycle = createSpeedControl(configureSpeed("nes", "").plan, options);
    cycle.start();
    for (const label of ["2×", "4×", "1×", "2×"]) {
        await cycle.tap(cycle.state().generation, "p2");
        assert.strictEqual(cycle.state().label, label);
    }
    await cycle.stop();
    assert.deepStrictEqual(events.slice(-5).map(e => e[1]), ["Page_Up", "BackSpace", "Page_Down", "Page_Up", "Page_Down"]);

    // A disconnected owner's reset must wait for the game to regain
    // focus. A new owner's successful speed change cancels that reset.
    const desktop = createSpeedControl({toggle: "Tab", label: "Fast"}, options);
    desktop.start();
    cycle.start();
    await desktop.tap(desktop.state().generation, "p1");
    await cycle.tap(cycle.state().generation, "p1");
    focus = false;
    const count = events.length;
    await desktop.disconnect("p1");
    await cycle.disconnect("p1");
    assert.strictEqual(events.length, count);
    focus = true;
    await cycle.tap(cycle.state().generation, "p2");
    await new Promise(resolve => setTimeout(resolve, 1100));
    assert(!desktop.state().active);
    assert.strictEqual(cycle.state().label, "4×");
    assert.deepStrictEqual(events.slice(count), [["key", "BackSpace"], ["key", "Tab"]]);
    focus = false;
    await cycle.disconnect("p2");
    focus = true;
    await cycle.start();
    assert(!cycle.state().active);
    assert.deepStrictEqual(events.slice(-1), [["key", "Page_Down"]]);
    await cycle.stop();
    await desktop.stop();

    const sent = [];
    const controls = createShadowBindings({system: "nds", send: (code, down) => sent.push([code, down])});
    const ds = createSpeedControl({hold: "w"}, {...options, holdKey: controls.holdKey});
    ds.start();
    await ds.tap(ds.state().generation);
    for (const value of [1, 0]) controls.input({path: "/screencast/gamepad", body: {event: {type: 1, code: 0x137, value}}});
    assert.deepStrictEqual(sent, [[87, true]]);
    await ds.stop();
    assert.deepStrictEqual(sent, [[87, true], [87, false]]);
    controls.close();

    const dosKeys = [];
    const dos = createSpeedControl(configureSpeed("dos", "").plan, {...options,
        run: async (cmd, args) => dosKeys.push(args)});
    dos.start();
    await dos.tap(dos.state().generation);
    await dos.stop();
    assert.deepStrictEqual(dosKeys, [["keydown", "Alt_L", "keydown", "F12", "keyup", "Alt_L"],
        ["keyup", "--delay", "0", "F12"]]);
}

async function stationInput() {
    const source = await fs.readFile(require.resolve("../src/index"), "utf8");
    const events = [];
    const handlers = {};
    const host = vm.createContext({
        socket: {id: "new-socket", screencastViewerId: "viewer", on(name, fn) { handlers[name] = fn; }},
        clientSocketIds: [], pendingGameLaunches: 0, stoppingGuystation: false, gameHasInput: () => true,
        currentEmulator: {speed: {tap: (...args) => events.push(args)}}
    });
    vm.runInContext(source.match(/^    socket\.on\("\/screencast\/speed",[^]*?^    \}\);/m)[0], host);
    const press = () => handlers["/screencast/speed"]({generation: "run", key: "Escape"});
    press();
    host.clientSocketIds.push("viewer");
    host.pendingGameLaunches = 1;
    press();
    host.pendingGameLaunches = 0;
    host.stoppingGuystation = true;
    press();
    host.stoppingGuystation = false;
    host.currentEmulator.menuRequested = true;
    press();
    host.currentEmulator.menuRequested = false;
    press();
    host.currentEmulator = true;
    press();
    assert.deepStrictEqual(events, [["run", "viewer"]]);
}

async function profiles(home) {
    const ini = text => readEzNativeIni(text, false, "=").values;
    const configs = {
        gba: "[Joypad/1]\nSpeed=Joy1-Button5\n[Sound]\nAudioAPI=sdl_audio\n[preferences]\nspeedupFrameSkip=9\n",
        snes: "[Shortcuts]\nScreenshot=Keyboard equal\nEmuTurbo=Unset\n",
        nds: "[KEYS]\nBoost=0\n[JOYKEYS]\nBoost=517\n",
        n64: "[CoreEvents]\nKbd Mapping Fast Forward = 102\n",
        sg: "bindings {\n keys {\n  f1 ui.toggle_fullscreen\n }\n}\n",
        psp: "[ControlMapping]\nCircle = 10-202\n",
        ps1: "[EMU]\nEMU_SCREENSHOT=61,0,0\n",
        ps2: "Sys_TakeSnapshot = =\n",
        wii: "[Hotkeys]\nDevice = XInput2/0/Virtual core pointer\nGeneral/Take Screenshot = equal\n",
        "3ds": "[Renderer]\nframe_limit=100\n", nes: "SDL.Hotkeys.Turbo = Tab\n"
    };
    configs.ngc = configs.wii;
    for (const [system, text] of Object.entries(configs)) {
        const staged = configureSpeed(system, text);
        assert(staged, system);
        assert.deepStrictEqual(configureSpeed(system, staged.text), staged, system + " duplicate staging");
    }
    const gba = ini(configureSpeed("gba", configs.gba).text);
    assert.strictEqual(gba["Joypad/1"].Speed, "Joy1-Button5,F12");
    assert.strictEqual(gba.preferences.speedupThrottle, "200");
    assert.strictEqual(gba.preferences.speedupFrameSkip, "0");
    assert.strictEqual(gba.preferences.speedupThrottleFrameSkip, "1");
    const openal = configureSpeed("gba", configs.gba.replace("sdl_audio", "openal") +
        "throttle=100\nframeSkip=0\nspeedupThrottle=100\nspeedupThrottleFrameSkip=0\n");
    assert.deepStrictEqual(openal.plan, {hold: "F12", label: "2×"});
    const prefs = ini(openal.text).preferences;
    assert.deepStrictEqual([prefs.throttle, prefs.frameSkip], ["100", "0"]);
    assert.deepStrictEqual([prefs.speedupThrottle, prefs.speedupFrameSkip, prefs.speedupThrottleFrameSkip], ["200", "0", "1"]);
    assert.deepStrictEqual(configureSpeed("gba", openal.text), openal);
    assert.strictEqual(ini(configureSpeed("nds", configs.nds).text).JOYKEYS.Boost, "517");
    assert(configureSpeed("ps1", configs.ps1).text.includes("EMU_FASTFORWARDS=65289,0,0"));
    assert.deepStrictEqual(configureSpeed("sg", configs.sg).plan.speeds.map(step => step.key), ["F2", "F3", "F4", "F6"]);
    assert.strictEqual(configureSpeed("wii", configs.wii, true).plan.hold, "Pause");
    const otherPad = ini(configureSpeed("gba", "[Joypad]\nDefault=2\n" + configs.gba).text);
    assert.strictEqual(otherPad["Joypad/1"].Speed, "Joy1-Button5");
    assert.strictEqual(otherPad["Joypad/2"].Speed, "F12");
    const wiimote = "[Wiimote2]\nDevice=XInput2/0/Virtual core pointer\nClassic/Buttons/A=Pause\n";
    assert(!configureSpeed("wii", configs.wii, false, wiimote));
    assert(!configureSpeed("ngc", "", false, "[GCPad1]\nButtons/B=Tab\n"));
    assert(!configureSpeed("ps2", configs.ps2, false, "PAD 1:KEYSYM 0x0000FF09 = 0x10\n"));
    const citra = configs["3ds"] + "[Controls]\nprofiles\\1\\button_x=\"button:2,engine:sdl\"\n";
    assert.strictEqual(configureSpeed("3ds", citra).plan.toggle, "ctrl+z");
    assert.strictEqual(configureSpeed("3ds", configs["3ds"]).plan.toggle, "Pause");
    const citraStick = citra + "profiles\\1\\circle_pad=\"up:engine$0keyboard$1code$090,engine:analog_from_button\"\n";
    assert.strictEqual(configureSpeed("3ds", citraStick).plan.toggle, "Pause");
    assert(!configureSpeed("3ds", citraStick + "profiles\\1\\button_a=\"code:16777224,engine:keyboard\"\n"));
    assert(!configureSpeed("gba", "[Joypad/1]\nA=F12\n"));
    assert(!configureSpeed("psp", "[ControlMapping]\nStart = 1-61\n"));
    assert(!configureSpeed("n64", configs.n64 + "[Input-SDL-Control1]\nX Axis = key(102,109)\n"));
    assert(!configureSpeed("snes", "[Shortcuts]\nScreenshot=Keyboard F12\n"));
    assert(!configureSpeed("nds", configs.nds, false, "[Config]\nScreenshotKey=F12\n"));
    assert(!configureSpeed("browser", ""));
    const target = "/sdmc/title/00040000/ab002211/data/00000001";
    assert(await citraSpeedAvailable(home, target));
    await fs.outputFile(path.join(home, ".config/citra-emu/custom/00040000AB002211.ini"),
        "[Renderer]\nframe_limit\\use_global=false\n");
    assert(!await citraSpeedAvailable(home, target));

    const journal = path.join(home, "restore.json");
    const padFile = path.join(home, ".config/dolphin-emu/WiimoteNew.ini");
    const shortcuts = path.join(home, ".config/dolphin-emu/Hotkeys.ini");
    const originalPad = wiimote.replace("Pause", "Tab");
    await fs.outputFile(padFile, originalPad);
    await fs.outputFile(shortcuts, configs.wii);
    const dolphin = createGameEz({home, journal, configFor: () => ({files: [padFile, shortcuts]}),
        setControls: (systems, values, port, nunchuk, none, io) => io.writeFile(padFile, wiimote)});
    let conflicting;
    const undo = await dolphin.apply("wii", [{values: {}}], {}, plan => { conflicting = plan; });
    assert.strictEqual(conflicting, undefined);
    assert.strictEqual(await fs.readFile(shortcuts, "utf8"), configs.wii);
    assert.strictEqual(await prepareShadowSpeed("wii", home), undefined);
    await undo();
    assert.strictEqual(await fs.readFile(padFile, "utf8"), originalPad);
    assert.strictEqual((await prepareShadowSpeed("wii", home)).hold, "Pause");
    const legacy = path.join(home, ".fceux/fceux.cfg");
    const qt = path.join(home, ".config/fceux-guystation/fceux.cfg");
    const make = () => createGameEz({home, journal, configFor: () => ({files: [legacy]})});
    await fs.outputFile(legacy, "SDL.Hotkeys.Screenshot = 61\n");
    await fs.outputFile(qt, configs.nes);
    let plan;
    const restore = await make().apply("nes", null, {}, value => { plan = value; });
    assert.strictEqual(plan.speeds.length, 3);
    assert((await fs.readFile(qt, "utf8")).includes("SDL.Hotkeys.Speed2x = PgUp"));
    assert.strictEqual(await fs.readFile(legacy, "utf8"), "SDL.Hotkeys.Screenshot = 61\n");
    await restore();
    assert.strictEqual(await fs.readFile(qt, "utf8"), configs.nes);
    await make().apply("nes", [], {}, () => {});
    await fs.appendFile(qt, "SDL.Volume = 35\n");
    await make().recover();
    assert.strictEqual(await fs.readFile(qt, "utf8"), configs.nes + "SDL.Volume = 35\n");

    for (const system of ["nes", "nds", "gba", "n64", "snes", "psp", "ps1"]) {
        const metadata = require("../systems/" + system + "/metadata.json");
        const spec = {system, metadata, home: path.join(home, "shadow"), sourceHome: home, save: path.join(home, "save")};
        await prepareShadowControls(spec);
        const plan = await prepareShadowSpeed(system, spec.home);
        assert(plan, system + " Shadow speed");
        if (system === "n64") assert.strictEqual(plan.hold, "F1");
    }
    assert.strictEqual(await fs.readFile(qt, "utf8"), configs.nes + "SDL.Volume = 35\n");
}

(async () => {
    await lifecycle();
    await stationInput();
    const home = await fs.mkdtemp(path.join(os.tmpdir(), "gs-speed-test-"));
    try { await profiles(home); }
    finally { await fs.remove(home); }
    console.log("Emulator speed controls passed");
})().catch(err => { console.error(err); process.exitCode = 1; });
