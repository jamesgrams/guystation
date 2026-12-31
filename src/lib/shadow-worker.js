"use strict";

// Only run as the session manager's sandboxed IPC child. All X11 clients,
// including the input bridge, use the private desktop's environment.
const fs = require("fs-extra");
const path = require("path");
const {pathToFileURL} = require("url");
const {spawn, execFile} = require("child_process");
const {promisify} = require("util");
const {createShadowDesktop, emulatorGraphics} = require("./shadow-desktop");
const {prepareShadowControls, prepareShadowSpeed, createShadowControls, shadowPadKeys} = require("./shadow-controls");
const {createSpeedControl} = require("./emulator-speed");
const {translateEzKey} = require("./ez-bindings");
const {readEzNativeIni} = require("./ez-config-files");
const {inheritSettings} = require("./shadow-preferences");
const {prepareWindowsGame, startDiscDesktop, installerEnvironment} = require("./disc-windows");
const {signalWineGames, wineDisplayArgs} = require("./pc-installer");
const run = promisify(execFile);
const wait = promisify(setTimeout);

let desktop, controls, speed, emulator, gameWindow, gamePage, paused, closing;
let computerEnv, wineEnv, scaledDisplay;
const send = (type, data) => {
    if (process.connected) process.send({type, data}, () => {});
};
const wmctrl = args => run("wmctrl", args, {env: desktop.env, timeout: 2000});
const running = () => emulator && emulator.pid && emulator.exitCode === null && emulator.signalCode === null;

async function close(error) {
    if (closing) return;
    closing = true;
    send("ended", error && error.message);
    if (speed) await speed.stop();
    if (controls) controls.close();
    if (running()) {
        const stopped = new Promise(resolve => emulator.once("exit", resolve));
        if (paused) signalGame("SIGCONT");
        // A window close lets emulators flush their battery-backed saves.
        if (gameWindow) {
            await wmctrl(["-ic", gameWindow]).catch(() => {});
            await Promise.race([stopped, wait(2500)]);
        }
        if (running()) {
            signalGame("SIGTERM");
            await Promise.race([stopped, wait(1000)]);
        }
    }
    // Let the private wineserver flush registry changes before its namespace
    // disappears. Never signal the station's wineserver.
    if (wineEnv) await run("wineserver", ["-w"], {env: wineEnv, timeout: 2500}).catch(() => {});
    if (scaledDisplay) await scaledDisplay.stop();
    if (desktop) await desktop.close().catch(() => {});
    process.exit(0);
}

async function prepareDolphin({system, extension, extensions, metadata, rom, sourceHome}, env) {
    const wii = system === "wii";
    const config = path.join(env.XDG_CONFIG_HOME, "dolphin-emu");
    const inPrivateHome = dir => path.resolve(dir).startsWith(path.resolve(env.HOME) + path.sep);
    if (!path.isAbsolute(env.HOME) || (sourceHome && path.resolve(env.HOME) === path.resolve(sourceHome)) ||
        !inPrivateHome(config) || (wii && !inPrivateHome(env.XDG_DATA_HOME))) {
        throw new Error("Dolphin requires the private Shadow Launch home.");
    }
    const device = "Device = XInput2/0/Virtual core pointer";
    const pad = [];
    // Snapshot emulation and picture preferences. Device selection, save paths,
    // window geometry and rendering/audio backends belong to the private desktop.
    async function inherit(file, config, groups) {
        if (!sourceHome) return;
        const text = await fs.readFile(path.join(sourceHome, ".config/dolphin-emu", file), "utf8").catch(() => "");
        inheritSettings(config.values, readEzNativeIni(text, false, " = ").values, groups);
    }
    const main = readEzNativeIni("[Core]\n[Interface]\nConfirmStop = False\n[Analytics]\nPermissionAsked = True\nEnabled = False\n", false, " = ");
    const gfx = readEzNativeIni("", false, " = ");
    await inherit("Dolphin.ini", main, {
        Core: "CPUThread CPUCore Fastmem AccurateCPUCache SyncOnSkipIdle SyncGPU MMU FPRF AccurateNaNs AccurateFmadds " +
            "TimingVariance EmulationSpeed OverclockEnable Overclock SelectedLanguage OverrideRegionSettings " +
            "DSPHLE AudioStretch AudioStretchMaxLatency AudioFillGaps AudioPreservePitch AudioBufferSize AudioLatency",
        DSP: "Volume EnableJIT",
        Interface: "OnScreenDisplayMessages"
    });
    await inherit("GFX.ini", gfx, {
        Settings: "AspectRatio CustomAspectRatioWidth CustomAspectRatioHeight Crop wideScreenHack InternalResolution " +
            "MaxInternalResolution MSAA SSAA FastDepthCalc SafeTextureCacheColorSamples EnableGPUTextureDecoding " +
            "EnablePixelLighting DisableFog BackendMultithreading ShaderCompilationMode ShaderCache SaveTextureCacheToState",
        Enhancements: "ForceTextureFiltering MaxAnisotropy OutputResampling ForceTrueColor DisableCopyFilter ArbitraryMipmapDetection",
        Hacks: "EFBAccessEnable EFBAccessDeferInvalidation BBoxEnable ForceProgressive EFBToTextureEnable XFBToTextureEnable " +
            "DeferEFBCopies ImmediateXFBEnable SkipDuplicateXFBs EFBScaledCopy EFBEmulateFormatChanges VertexRounding"
    });
    if (wii) {
        const tool = path.join(path.dirname(metadata.command), "dolphin-emu-nogui");
        const {stdout} = await run(tool, ["--save-path=" + rom], {env, timeout: 10000});
        const nand = stdout.trim();
        if (!/^\/title\/[0-9a-f]{8}\/[0-9a-f]{8}\/data\/?$/i.test(nand)) {
            throw new Error("Dolphin could not locate this Wii game's save.");
        }
        const target = path.join(env.XDG_DATA_HOME, "dolphin-emu/Wii", nand);
        await fs.ensureDir(path.dirname(target));
        await fs.symlink(path.join(env.HOME, "nand-data"), target, "dir");
    }
    const allowed = ["Classic", "Nunchuk", "None"];
    const fallback = allowed.includes(extension) ? extension : "Classic";
    for (const [index, buttons] of shadowPadKeys(system, metadata).entries()) {
        const attachment = Array.isArray(extensions) && allowed.includes(extensions[index]) ? extensions[index] : fallback;
        pad.push("[" + metadata.config.controllers[index] + "]", device);
        if (wii) pad.push("Source = 1", "Extension = " + attachment);
        else main.values.Core["SIDevice" + index] = 6; // standard GameCube controller
        for (const [control, binding] of Object.entries(metadata.config.controls)) {
            if (!buttons[control]) continue;
            const keys = wii && attachment !== "Classic" ? binding.nunchukKeys : binding.keys;
            if (!keys || (attachment === "None" && keys[1].startsWith("Nunchuk/"))) continue;
            // Dolphin uses XKeysymToString's canonical names for page keys.
            const code = buttons[control];
            const name = code === 33 ? "Prior" : code === 34 ? "Next" : translateEzKey(system, code, false);
            pad.push(keys[1] + " = " + name);
        }
    }
    await fs.outputFile(path.join(config, wii ? "WiimoteNew.ini" : "GCPadNew.ini"), pad.join("\n") + "\n");
    await fs.outputFile(path.join(config, "Hotkeys.ini"), "[Hotkeys]\n" + device + "\nGeneral/Take Screenshot = equal\n");
    await fs.outputFile(path.join(config, "Dolphin.ini"), main.stringify());
    const graphics = gfx.stringify();
    if (graphics) await fs.outputFile(path.join(config, "GFX.ini"), graphics);
}

async function launchSteam({engine, directory, runtime}, env) {
    const scumm = engine === "scummvm";
    if (!scumm && engine !== "undertale") throw new Error("Unsupported Steam game.");
    const executable = path.join(directory, scumm ? "scummvm" : "runner");
    const save = path.join(env.HOME, "steam-save");
    const args = [];
    if (scumm) {
        // SDL 1.2 otherwise interprets absolute viewer coordinates as
        // relative mouse deltas after the game repositions its own pointer.
        env.SDL_MOUSE_RELATIVE = "0";
        // Use the game's own target (which can differ from its gameid), but
        // keep video settings private and only expose its regular Saves folder.
        const configs = (await fs.readdir(directory)).filter(name => /^scummvm-.*\.ini$/i.test(name));
        const name = configs.find(file => /-opengl\.ini$/i.test(file)) || configs[0];
        if (!name) throw new Error("Steam's ScummVM configuration is missing.");
        const original = await fs.readFile(path.join(directory, name), "utf8");
        const section = original.match(/^\[([\w-]+)\]\s*$/gm);
        const target = section && section.find(line => !/^\[scummvm\]/i.test(line));
        if (!target || !/^gameid=[\w-]+\s*$/im.test(original)) throw new Error("Unknown ScummVM game.");
        const config = path.join(env.HOME, "scummvm.ini");
        // The private display has a Pulse sink and no hardware MIDI port.
        await fs.writeFile(config, original.replace(/^last_fullscreen_mode_(width|height)=.*$/gm, "")
            .replace(/^savepath=.*$/gmi, () => "savepath=" + save)
            .replace(/^music_driver=alsa\s*$/gmi, "music_driver=auto"));
        args.push("-c", config, "--fullscreen", "--path=" + path.dirname(directory),
            "--savepath=" + save, target.trim().slice(1, -1));
    } else {
        await fs.ensureDir(env.XDG_CONFIG_HOME);
        await fs.symlink(save, path.join(env.XDG_CONFIG_HOME, "UNDERTALE"), "dir");
    }
    // Prefer the host graphics and audio stack. Older Linux binaries may
    // also need libraries shipped with the game or Steam's Linux runtime.
    const libraries = [path.join(directory, scumm ? "libs" : "lib")];
    for (const arch of ["i386-linux-gnu", "x86_64-linux-gnu"]) {
        libraries.unshift("/lib/" + arch, "/usr/lib/" + arch);
        libraries.push(path.join(runtime, "lib", arch), path.join(runtime, "usr/lib", arch));
    }
    env.LD_LIBRARY_PATH = libraries.join(":");
    if (!closing) emulator = spawn(executable, args, {env, cwd: directory, stdio: ["ignore", "ignore", "inherit"]});
}

function signalGame(signal) {
    // Wine's /wait process is only a launcher. The game itself runs in a
    // different process, sometimes under winevdm for a 16-bit executable.
    if (wineEnv) signalWineGames(computerEnv.GUYSTATION_GAME_WINDOW, signal);
    if (running()) emulator.kill(signal);
}

async function computerOptions({system, wine, args}) {
    computerEnv = {...desktop.env, GUYSTATION_GAME_WINDOW: path.basename(desktop.env.HOME)};
    if (system === "dos") {
        // Only this game uses the private display. SDL can keep fullscreen
        // through DOS mode switches without grabbing input from the TV.
        return {...computerEnv, DOSBOX_SDL_FULLSCREEN: "true", DOSBOX_SDL_OUTPUT: "opengl",
            DOSBOX_SDL_AUTOLOCK: "false", DOSBOX_SDL_FULLRESOLUTION: "1280x720", SDL_MOUSE_RELATIVE: "0"};
    }
    const {entry, prefix, winePrefix, launchRom, directory} = wine;
    const game = await prepareWindowsGame({prefix: winePrefix, directory, entry, rom: launchRom, host: computerEnv});
    let env = game.env;
    if (env.WINEPREFIX !== prefix) throw new Error("The Windows installation changed. Reopen Shadow Launch.");
    const settings = game.settings;
    if (game.dataPath) args.push(game.dataPath);
    args.push(...wineDisplayArgs(settings, launchRom, "1280x720"));
    if (settings.wineAudioLatencyMs) env.PULSE_LATENCY_MSEC = String(settings.wineAudioLatencyMs);
    if (entry.disc) env = await installerEnvironment(launchRom, env);
    // Xvfb already provides the single video mode that older 3D games need.
    // Fixed-size games need a second, smaller display and a scaled presenter.
    if (game.scaledDepth) {
        try {
            scaledDisplay = await startDiscDesktop(env, env, game.scaledDepth);
            env = scaledDisplay.env;
            delete env.GUYSTATION_VIRTUALGL;
        } catch (err) {
            if (game.indexed) throw err;
            console.warn("PC compatibility display unavailable:", err.message);
        }
    }
    wineEnv = env;
    return env;
}

async function launchEmulator(spec) {
    const {metadata, system, args} = spec;
    const computer = system === "pc" || system === "dos";
    const env = computer ? await computerOptions(spec) : {...desktop.env};
    if (system === "ps2") args.push("--nogui");
    if (system === "ps1") {
        const directory = await fs.mkdtemp(path.join(env.HOME, "ps1-"));
        const {stdout} = await run("python3", [path.resolve(__dirname, "../../scripts/ps1-media.py"),
            spec.rom, directory], {env});
        const discs = JSON.parse(stdout);
        args.splice(0, args.length, ...(/\.exe$/i.test(discs[0]) ? [discs[0]] : ["-cdfile", discs[0]]));
        env.GUYSTATION_PS1_SAVE = spec.save;
        if (discs.length > 1) env.GUYSTATION_PS1_DISCS = discs.join("\n");
    }
    if (system === "ngc" || system === "wii") {
        await prepareDolphin(spec, env);
        // Openbox already mapped the renderer fullscreen. Dolphin's own
        // fullscreen request would toggle it back to windowed mode.
        const fullscreen = args.indexOf("Dolphin.Display.Fullscreen=True");
        if (fullscreen !== -1) args[fullscreen] = "Dolphin.Display.Fullscreen=False";
        args.unshift("-b");
    }
    if (system === "nes" && path.basename(metadata.command) === "fceux") {
        env.LD_LIBRARY_PATH = path.resolve(__dirname, "../../node_modules/.guystation");
        env.LD_PRELOAD = "libguystation-fceux.so";
    }
    const {command, hardwareGraphics} = await emulatorGraphics(system, metadata.command, args, env, "shadow");
    await prepareShadowControls({...spec, home: env.HOME, env, hardwareGraphics});
    const plan = await prepareShadowSpeed(system, env.HOME).catch(err => console.warn("Speed Up unavailable:", err.message));
    if (plan) speed = createSpeedControl(plan, {
        shadow: true, env: desktop.env, holdKey: plan.modifier ? undefined : controls.holdKey, focused: () => !closing && !paused && running(),
        publish: state => send("speed", state)
    });
    if (closing) return;
    emulator = spawn(command, args, {env, cwd: computer ? path.dirname(spec.rom) : undefined, stdio: "ignore"});
}

async function waitForGame(spec) {
    const steam = spec.system === "steam";
    const dolphin = spec.system === "ngc" || spec.system === "wii";
    let repairAt, fullscreenSince;
    emulator.once("error", close);
    emulator.once("exit", (code, signal) => {
        if (closing) return;
        if (steam && !gameWindow) return close(new Error("This Steam game could not start on the private display. Try the regular launcher."));
        close(code || signal ? new Error("The shadow game exited unexpectedly (" + (signal || "code " + code) + ").") : null);
    });
    const attempts = 100 + (spec.wine && spec.wine.bootTimeout || 0) / 150;
    for (let i = 0; i < attempts && !closing; i++) {
        await wait(150);
        if (spec.system === "dos" || spec.system === "pc") {
            if (scaledDisplay) {
                // The presenter exists before Wine has even booted.
                // Wait for a real window on the nested display before pausing.
                const guest = await run("wmctrl", ["-l"], {env: wineEnv, timeout: 2000}).catch(() => null);
                if (!guest || !guest.stdout.trim()) continue;
            }
            // SDL replaces its splash and Wine can own several child windows.
            // Use the same tagged-window matcher and resize logic as the TV.
            const args = [path.resolve(__dirname, "../../scripts/game-window.py")];
            if (spec.system === "dos") args.push("--dosbox");
            const options = {env: computerEnv, timeout: 3000};
            const found = await run("python3", args, options).catch(() => null);
            if (!found) continue;
            const active = await run("xdotool", ["getactivewindow"], options).catch(() => null);
            if (!active || !/^\d+$/.test(active.stdout.trim())) continue;
            gameWindow = active.stdout.trim();
            return;
        }
        const {stdout} = await wmctrl(["-lpGx"]);
        const windows = stdout.trim().split("\n").map(line => line.split(/\s+/)).filter(fields =>
            (Number(fields[2]) === emulator.pid || (steam && fields[2] === "0" &&
                /^(UNDERTALE|ScummVM\b)/i.test(fields.slice(9).join(" ")))) &&
            Number(fields[5]) > 100 && Number(fields[6]) > 80);
        if (dolphin) {
            // Dolphin maps a blank window before boot. The renderer title
            // gains CPU and video details at core startup.
            const renderer = windows.find(fields => fields.slice(9).includes("|"));
            if (!renderer) {
                fullscreenSince = null;
                continue;
            }
            const id = renderer[0];
            const state = await run("xprop", ["-id", id, "WM_WINDOW_ROLE", "_NET_WM_STATE"],
                {env: desktop.env, timeout: 2000}).catch(() => null);
            if (!state || !state.stdout.includes('"renderer"')) {
                fullscreenSince = null;
                continue;
            }
            const now = Date.now();
            if (gameWindow !== id) {
                // A remap can retire this window between wmctrl and xprop.
                try { await wmctrl(["-ia", id]); } catch (_) { continue; }
                gameWindow = id;
                fullscreenSince = null;
                repairAt = now + 750;
            }
            if (!state.stdout.includes("_NET_WM_STATE_FULLSCREEN") ||
                Number(renderer[5]) !== 1280 || Number(renderer[6]) !== 720) {
                fullscreenSince = null;
                if (now >= repairAt) {
                    await wmctrl(["-ir", id, "-b", "add,fullscreen"]).catch(() => {});
                    repairAt = now + 750;
                }
                continue;
            }
            // Require consecutive observations of the final geometry. A
            // deliberately dark intro must not hold up launch indefinitely.
            if (!fullscreenSince) fullscreenSince = now;
            else if (now - fullscreenSince >= 3500 || await desktop.hasGamePicture()) return;
            continue;
        }
        if (!windows.length) continue;
        gameWindow = windows[0][0];
        await wmctrl(["-ia", gameWindow]);
        if (spec.engine === "undertale") {
            for (let i = 0; i < 3 && !closing; i++) {
                await wait(750);
                const options = {env: desktop.env, timeout: 2000};
                const state = await run("xprop", ["-id", gameWindow, "_NET_WM_STATE"], options);
                if (state.stdout.includes("_NET_WM_STATE_FULLSCREEN")) break;
                await run("xdotool", ["key", "--window", gameWindow, "--delay", "100", "F4"], options);
            }
        } else await wmctrl(["-ir", gameWindow, "-b", "add,fullscreen"]);
        return;
    }
    if (!closing) throw new Error(dolphin ? "Dolphin did not open a fullscreen game window." :
        "The emulator did not open a game window.");
}

async function launchMedia(spec) {
    const page = gamePage = await desktop.browser.newPage();
    await page.bringToFront();
    page.once("close", () => close());
    await page.goto(pathToFileURL(spec.rom).href, {waitUntil: "domcontentloaded"});
    await page.evaluate(async () => {
        const media = document.querySelector("video,audio");
        if (!media) throw new Error("Chrome cannot play this file.");
        media.style.cssText = "width:100vw;height:100vh;object-fit:contain;background:black";
        media.controls = true;
        media.focus();
        await media.play();
    });
}

async function launch(spec) {
    if (spec.system === "ngc" || spec.system === "wii") {
        // VirtualGL sizes its backing surface when Dolphin creates its EGL
        // window. Resizing later can leave the picture clipped to 640x480.
        await fs.outputFile(path.join(process.env.XDG_CONFIG_HOME, "openbox/rc.xml"),
            '<openbox_config xmlns="http://openbox.org/3.4/rc"><applications>' +
            '<application role="renderer" class="dolphin-emu"><fullscreen>yes</fullscreen></application>' +
            '</applications></openbox_config>');
    }
    // Only Media plays inside Chrome. Its fullscreen hint otherwise floats
    // over the emulator during the first few seconds of the stream.
    desktop = await createShadowDesktop({onSignal: data => send("signal", data), onExit: close,
        fullscreenBrowser: spec.system === "media"});
    if (closing) return;
    controls = createShadowControls({
        system: spec.engine || spec.system, metadata: spec.metadata, keyboardProfile: spec.keyboardProfile,
        controllerProfiles: spec.controllerProfiles,
        env: desktop.env, onHome: () => send("home"), onError: close
    });
    if (spec.system === "media") await launchMedia(spec);
    else {
        if (spec.system === "steam") await launchSteam(spec, {...desktop.env});
        else await launchEmulator(spec);
        if (!closing) await waitForGame(spec);
    }
    // A client can disconnect or decline WebRTC before the first offer.
    // Keep a newly opened game paused until its owner actually watches.
    if (!closing) {
        await setPaused(true);
        send("ready");
    }
}

async function setPaused(value) {
    if (!!paused === value) return;
    paused = value;
    if (running()) signalGame(value ? "SIGSTOP" : "SIGCONT");
    if (gamePage) await gamePage.evaluate(pause => {
        const media = document.querySelector("video,audio");
        if (!media) return;
        if (pause && !media.paused) {
            media.dataset.shadowResume = "1";
            media.pause();
        } else if (!pause && media.dataset.shadowResume) {
            delete media.dataset.shadowResume;
            media.play().catch(() => {});
        }
    }, value);
}

// Each device has one stream, identified by its first player, and can
// control several emulator ports. Releasing a viewer must release all
// its keys, while adding a controller must preserve existing holds.
const viewers = new Map();
function assignPorts(player, generation, players = [player]) {
    const previous = viewers.get(player);
    if (previous) {
        for (const port of previous.players) {
            if (previous.generation !== generation || !players.includes(port)) controls.release(port);
        }
    }
    if (players.length) viewers.set(player, {generation, players});
    else viewers.delete(player);
}

async function handleGuest(type, data) {
    const {player, generation} = data;
    if (!viewers.has(0) || !Number.isInteger(player) || player < 1 || player > 3) return;
    const guest = viewers.get(player);
    if (type === "watch" && guest && guest.generation >= generation) return;
    if (type !== "watch" && (!guest || guest.generation !== generation)) return;
    try {
        if (type === "watch" || type === "controllers") {
            assignPorts(player, generation, data.players);
            if (type === "watch") await desktop.watch(player, generation);
        } else if (type === "signal") {
            await desktop.signal(data);
        } else if (type === "unwatch") {
            assignPorts(player, generation, []);
            await desktop.unwatch(player);
        }
    } catch (err) {
        // A bad SDP answer from one viewer must not quit everyone else's game.
        assignPorts(player, generation, []);
        await desktop.unwatch(player).catch(() => {});
        send("peer-error", {player, generation, error: "Could not connect to the shadow game. Try joining again."});
    }
}

async function handle({type, data}) {
    if (closing) return;
    if (data && data.player !== undefined && data.player !== 0 &&
        (type === "watch" || type === "unwatch" || type === "signal" || type === "controllers")) return handleGuest(type, data);
    const watching = viewers.has(0);
    if (type === "launch") await launch(data);
    else if (type === "watch") {
        assignPorts(0, undefined, data ? data.players : undefined);
        if (!data || !data.waitForVideo) await setPaused(false);
        await desktop.watch();
    } else if (watching && type === "controllers") {
        assignPorts(0, undefined, data.players);
    } else if (watching && type === "play") {
        await setPaused(false);
        if (speed) await speed.start();
    } else if (watching && type === "speed" && speed && !paused) {
        await speed.tap(data);
    } else if (type === "home" || type === "unwatch") {
        viewers.clear();
        if (speed) await speed.stop();
        controls.release();
        await setPaused(true);
        await desktop.unwatch();
    } else if (watching && type === "signal") await desktop.signal(data);
    else if (watching && type === "input" && data && data.body) {
        const {controllerNum = 0} = data.body;
        for (const viewer of viewers.values()) {
            if (viewer.players.includes(controllerNum)) return controls.input(data);
        }
    }
}

// Preserve the ordering of pause, resume and ICE negotiation. Quit can
// interrupt a slow boot, even while there is no game window.
let queue = Promise.resolve();
process.on("message", message => {
    if (message.type === "quit") close();
    else queue = queue.then(() => handle(message)).catch(close);
});
process.once("disconnect", () => close());
process.once("SIGTERM", () => close());
