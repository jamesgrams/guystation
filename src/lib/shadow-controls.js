"use strict";

const fs = require("fs").promises;
const fsExtra = require("fs-extra");
const path = require("path");
const childProcess = require("child_process");
const execFile = require("util").promisify(childProcess.execFile);
const {inputNames} = require("./x11map");
const {citraSaveMetadataPath} = require("./game-files");
const {readEzNativeIni, readBlastemConfig} = require("./ez-config-files");
const {translateEzKey, releaseVbamShortcut, setMupenDirection, setDesmumeControls,
    setPcsxrControls, updateCitraStick} = require("./ez-bindings");

// Use one keyboard on the private X server. A Linux virtual pad would also be
// visible to the game on the TV and could change its controller numbering.
const shadowKeys = {
    A: 88, B: 90, X: 83, Y: 65, L: 81, R: 87, L2: 67, R2: 86, L3: 68, R3: 69,
    Start: 13, Select: 32, Up: 38, Down: 40, Left: 37, Right: 39, Screenshot: 187,
    "Axis X-": 74, "Axis X+": 76, "Axis Y-": 73, "Axis Y+": 75,
    "Axis X2-": 70, "Axis X2+": 72, "Axis Y2-": 84, "Axis Y2+": 71
};
const directions = {"Axis X-": "Left", "Axis X+": "Right", "Axis Y-": "Up", "Axis Y+": "Down"};
const digital = new Set(["gba", "snes", "nes", "sg", "nds", "undertale"]);
const configFiles = {
    gba: ".config/visualboyadvance-m/vbam.ini", snes: ".config/snes9x/snes9x.conf",
    nes: ".fceux/fceux.cfg", n64: ".config/mupen64plus/mupen64plus.cfg", sg: ".config/blastem/blastem.cfg",
    nds: ".config/desmume/config", psp: ".config/ppsspp/PSP/SYSTEM/controls.ini",
    ps1: ".pcsxr/plugins/dfinput.cfg", "3ds": ".config/citra-emu/qt-config.ini",
    ps2: "pcsx2/bin/inis/OnePAD2.ini"
};

async function readBiosSettings(file, flat) {
    const data = await fs.readFile(file, "utf8").catch(err => {
        if (err.code !== "ENOENT") throw err;
        return "";
    });
    return readEzNativeIni(data, flat, "=").values;
}

async function linkCitraSave(home, sourceHome, save, target) {
    const archive = path.relative(home, target);
    const sidecar = citraSaveMetadataPath(save, target);
    const privateDir = path.dirname(sidecar);
    await fs.mkdir(privateDir, {recursive: true});
    // Citra keeps its format information BESIDE the archive. Without it,
    // a game can ask Citra to format a save that already contains progress.
    let formatted = false;
    try {
        formatted = (await fs.stat(sidecar)).size > 0;
    } catch (err) {
        if (err.code !== "ENOENT") throw err;
    }
    if (!formatted) {
        const original = path.join(sourceHome, archive) + ".metadata";
        try {
            if ((await fs.stat(original)).size > 0) {
                await fs.copyFile(original, sidecar);
                formatted = true;
            }
        } catch (err) {
            if (err.code !== "ENOENT") throw err;
        }
    }
    // Some games never generate format metadata. Preserve existing files
    // once before exposing an unformatted archive to a fresh Citra profile.
    const backup = path.join(privateDir, "before-format");
    if (!formatted && !await fsExtra.pathExists(backup)) {
        const files = (await fs.readdir(save)).filter(file => file !== "screenshots" && file !== "nand_tmp");
        if (files.length) {
            const temp = await fs.mkdtemp(path.join(privateDir, "backup-"));
            try {
                for (const file of files) await fsExtra.copy(path.join(save, file), path.join(temp, file));
                await fs.rename(temp, backup);
            } catch (err) {
                await fsExtra.remove(temp);
                throw err;
            }
        }
    }
    // A dangling link is intentional for a new archive. Citra will create
    // the sidecar through it when the title first formats its save.
    await fs.mkdir(path.dirname(target), {recursive: true});
    await fs.symlink(sidecar, target + ".metadata");
    await fs.symlink(path.join(home, "nand-data"), target, "dir");
}

async function prepareCitra({home, sourceHome, env, save, rom, metadata}, settings, keys) {
    if (!env || env.HOME !== home) throw new Error("Citra requires the private Shadow Launch home.");
    const tool = path.join(path.dirname(metadata.command), "citra");
    const {stdout} = await execFile(tool, ["--save-path=" + rom], {env, timeout: 10000});
    const target = stdout.trim();
    const sdmc = path.join(home, ".local/share/citra-emu/sdmc/Nintendo 3DS");
    if (!path.isAbsolute(target) ||
        !/^[a-f\d]{32}\/[a-f\d]{32}\/title\/[a-f\d]{8}\/[a-f\d]{8}\/data\/00000001$/i.test(path.relative(sdmc, target))) {
        throw new Error("Citra could not locate this game's save on the private SD card.");
    }
    await linkCitraSave(home, sourceHome, save, target);
    settings.Controls = {"profiles\\size": 1, profile: 0, "profiles\\1\\button_power": "[empty]"};
    settings.UI = {firstStart: "false", confirmClose: "false", calloutFlags: 1, "Updater\\check_for_update_on_start": "false"};
    const controls = Object.entries(metadata.config.controls);
    for (const [control, binding] of controls) {
        const [section, field] = binding.keys;
        if (binding.type === "axis") {
            if (settings[section][field]) continue;
            const directions = controls.filter(([, info]) => info.keys[1] === field);
            settings[section][field] = updateCitraStick("", directions, keys);
        } else {
            const key = translateEzKey("3ds", shadowKeys[control], control === "Screenshot");
            settings[section][field] = control === "Screenshot" ? '"' + key + '"' : '"code:' + key + ',engine:keyboard"';
        }
    }
    for (const group of [settings.UI, settings.Controls]) {
        for (const field of Object.keys(group)) group[field + "\\default"] = "false";
    }
}

async function preparePcsxr({home, sourceHome, save}, settings, controls, keys) {
    setPcsxrControls(settings, controls, keys, 0);
    settings.PAD2 = {DevNum: -1};
    // Honor the selected BIOS without touching the installed profile, memory
    // cards or plugin settings. The worker mounts sourceHome read-only.
    const source = path.join(sourceHome, ".pcsxr");
    const profile = path.join(home, ".pcsxr");
    const previous = await readBiosSettings(path.join(source, "pcsxr.cfg"), true);
    const config = readEzNativeIni("", true, " = ");
    Object.assign(config.values, {
        Bios: previous.Bios || "HLE", BiosDir: previous.BiosDir || path.join(source, "bios/"),
        PluginsDir: path.join(profile, "plugins/"), Gpu: "libpeopsxgl.so", Spu: "libDFSound.so",
        Cdr: "libDFCdrom.so", Sio1: "libBladeSio1.so", Net: "Disabled", Pad1: "libDFInput.so",
        Pad2: "libDFInput.so", Mcd1: path.join(save, "card1.mcd"), Mcd2: path.join(save, "card2.mcd"), PsxAuto: 1
    });
    await fs.writeFile(path.join(profile, "pcsxr.cfg"), config.stringify(), {flag: "wx"});
}

async function preparePcsx2({home, sourceHome, metadata}) {
    const source = path.join(sourceHome, "pcsx2/bin");
    const folder = path.join(home, "pcsx2/bin");
    const write = (name, text) => fs.writeFile(path.join(folder, name), text, {flag: "wx"});
    const {Filenames, Folders} = await readBiosSettings(path.join(source, "inis/PCSX2_ui.ini"), false);
    const bios = Filenames && Filenames.BIOS;
    if (!bios || path.basename(bios) !== bios || bios === "." || bios === "..") {
        throw new Error("Select a BIOS in PCSX2 before using Shadow Launch.");
    }
    const biosFolder = Folders && Folders.UseDefaultBios === "disabled" && Folders.Bios || "bios";
    const biosSource = path.resolve(source, biosFolder);
    // PCSX2 writes NVM and MEC files beside the ROM. Only the BIOS itself
    // can be shared read-only, so give it a private directory for those files.
    await fs.mkdir(path.join(folder, "bios"));
    await fs.access(path.join(biosSource, bios));
    await fs.symlink(path.join(biosSource, bios), path.join(folder, "bios", bios));
    await write("portable.ini", "RunWizard=0\n");
    const config = readEzNativeIni("", false, "=");
    config.values.Filenames = {...Filenames, PAD: "libonepad.so", GS: "libGSdx.so"};
    config.values.ProgramLog = {Visible: "disabled"};
    config.values.GSWindow = {DefaultToFullscreen: "enabled", AlwaysHideMouse: "enabled"};
    await write("inis/PCSX2_ui.ini", "AskOnBoot=disabled\nCdvdSource=ISO\n" + config.stringify());
    await write("inis/GSdx.ini", "Renderer = 13\nextrathreads = 2\n");
    await write("inis/spu2-x.ini", "[OUTPUT]\nOutput_Module=SDLAudio\n[SDL]\nHostApi=pulseaudio\n");
    // OnePAD reads fields in order with fscanf, including the seven headers.
    const pad = readEzNativeIni("", true, " = ");
    Object.assign(pad.values, {first_time_wizard: 0, log: 0, options: 0, mouse_sensibility: 100,
        ff_intensity: 32767, "uid[0]": 0, "uid[1]": 0});
    for (const [control, binding] of Object.entries(metadata.config.controls)) {
        if (binding.values) pad.values["PAD 0:KEYSYM " + translateEzKey("ps2", shadowKeys[control])] = binding.values[0];
    }
    await write("inis/OnePAD2.ini", pad.stringify());
    await write("inis/PCSX2_keys.ini", "Sys_TakeSnapshot = " + translateEzKey("ps2", shadowKeys.Screenshot, true) + "\n");
}

async function prepareShadowControls(spec) {
    const {system, home, sourceHome, metadata, save} = spec;
    if (!Object.prototype.hasOwnProperty.call(configFiles, system)) return;
    if (!path.isAbsolute(home) || (sourceHome && path.resolve(home) === path.resolve(sourceHome))) {
        throw new Error("Shadow Launch requires its own home directory.");
    }
    if (["ps1", "psp", "3ds"].includes(system) && (!save || !path.isAbsolute(save))) {
        throw new Error("Shadow Launch requires a game save directory.");
    }
    const file = path.join(home, configFiles[system]);
    const directory = path.dirname(file);
    await fs.mkdir(directory, {recursive: true});
    if (system === "ps2") return preparePcsx2(spec);
    // Start from clean settings so no joystick shortcuts or other games' save
    // paths survive. BlastEm needs its bundled hardware and video defaults.
    const config = system === "sg" ?
        readBlastemConfig(await fs.readFile(path.join(path.dirname(metadata.command), "default.cfg"), "utf8")) :
        readEzNativeIni("", system === "nes", system === "nes" || system === "n64" ? " = " : "=");
    const settings = config.values;
    if (["nds", "ps1", "3ds"].includes(system)) {
        const keys = {};
        for (const control of Object.keys(metadata.config.controls)) {
            const name = system === "nds" && directions[control] || control;
            keys[control] = [{type: "key", button: shadowKeys[name]}];
        }
        if (system === "3ds") await prepareCitra(spec, settings, keys);
        else if (system === "ps1") await preparePcsxr(spec, settings, metadata.config.controls, keys);
        else {
            settings.JOYKEYS = {Debug: 0xffff, Lid: 0xffff};
            setDesmumeControls(settings, metadata.config.controls, keys);
            const windowConfig = readEzNativeIni("", false, "=");
            windowConfig.values.Config = {ScreenshotKey: translateEzKey("nds", shadowKeys.Screenshot, true)};
            windowConfig.values.Window = {Scale2x: 0, Fullscreen: "true"};
            windowConfig.values.View = {ScreenLayout: 1};
            await fs.writeFile(file + ".cfg", windowConfig.stringify(), {flag: "wx"});
        }
        return fs.writeFile(file, config.stringify(), {flag: "wx"});
    }
    if (system === "gba") {
        settings.General = {IniVersion: 2};
        settings.Joypad = {Default: 1, SDLGameControllerMode: 0};
        settings.ui = {allowJoystickBackgroundInput: 0};
        settings.Sound = {AudioAPI: "sdl_audio"};
    } else if (system === "snes") {
        settings.Input = {ControllerPort0: "joypad"};
        settings.Emulation = {SaveSRAMEveryNSeconds: 2};
        // Xvfb has no usable monitor refresh rate for automatic audio timing.
        settings.Sound = {AutomaticInputRate: "false", InputRate: 31950};
    } else if (system === "nes") {
        // FCEUX prefers the Qt BIOS and falls back to its legacy directory.
        // Link only the user's read-only disk BIOS into the private profile.
        if (sourceHome) {
            for (const folder of [".config/fceux-guystation", ".fceux"]) {
                const bios = path.join(sourceHome, folder, "disksys.rom");
                if (!await fsExtra.pathExists(bios)) continue;
                await fs.symlink(bios, path.join(directory, "disksys.rom"));
                break;
            }
        }
        settings["SDL.Fullscreen"] = 1;
        settings["SDL.Input.0"] = "GamePad.0";
        settings["SDL.Hotkeys.IncreaseSpeed"] = 0; // "=" takes a screenshot.
        for (let i = 0; i < 4; i++) {
            const prefix = "SDL.Input.GamePad." + i;
            settings[prefix + "DeviceType"] = i ? "None" : "Keyboard";
            settings[prefix + "DeviceNum"] = 0;
            settings[prefix + "TurboA"] = settings[prefix + "TurboB"] = 0;
        }
    } else if (system === "n64") {
        settings["Video-General"] = {Fullscreen: "True", ScreenWidth: 1280, ScreenHeight: 720};
        // Mupen's default F and G shortcuts clash with the C-stick bindings.
        settings.CoreEvents = {Version: "1.000000", "Kbd Mapping Fast Forward": 0, "Kbd Mapping Gameshark": 0};
        for (let i = 1; i <= 4; i++) {
            settings["Input-SDL-Control" + i] = {
                version: "2.000000", mode: 0, device: -1, name: '"Keyboard"', plugin: 2,
                plugged: i === 1 ? "True" : "False", mouse: "False"
            };
        }
    } else if (system === "sg") {
        settings.bindings = {keys: {space: "gamepads.1.mode"}};
    } else if (system === "psp") {
        await fs.symlink(save, path.join(directory, "../SAVEDATA"), "dir");
        // Apply GuyStation's audio buffer default to the new private profile.
        const profile = "[General]\nFirstRun = False\n[Graphics]\nGraphicsBackend = 0 (OPENGL)\n[Sound]\nAudioBufferSize = 4096\n";
        await fs.writeFile(path.join(directory, "ppsspp.ini"), profile, {flag: "wx"});
    }
    // Follow each system's existing EZ Config mapping, including which
    // shoulder is turbo, which triggers are L/R, and how N64 axes are paired.
    for (const [control, binding] of Object.entries(metadata.config.controls)) {
        const name = digital.has(system) && directions[control] || control;
        const key = translateEzKey(system, shadowKeys[name], name === "Screenshot");
        if (key === "") continue;
        if (system === "sg") {
            settings.bindings.keys[key] = binding.values[0].replace("gamepads.n.", "gamepads.1.");
        } else if (system === "nes") {
            settings[binding.keys[0]] = key;
        } else {
            const [section, field] = binding.keys;
            if (!settings[section]) settings[section] = {};
            const values = settings[section];
            if (system === "gba") {
                releaseVbamShortcut(settings, key);
                values[field] = name === "Screenshot" ? "61:0" : key;
            } else if (system === "snes") values[field] = "Keyboard " + key;
            else if (system === "psp") values[field] = "1-" + key;
            else if (name === "Screenshot") values[field] = key;
            else if (binding.type === "axis") values[field] = setMupenDirection(values[field], binding.selfPosition, "key", key);
            else values[field] = "key(" + key + ")";
        }
    }
    await fs.writeFile(file, config.stringify(), {flag: "wx"});
}

// Match the touch labels and the GuyStation Virtual Controller EZ profile.
// The client translates physical button positions before sending these codes.
const padButtons = {
    0x130: "A", 0x131: "B", 0x133: "X", 0x134: "Y", 0x136: "L", 0x137: "R",
    0x138: "L2", 0x139: "R2", 0x13a: "Select", 0x13b: "Start", 0x13c: "Home",
    0x13d: "L3", 0x13e: "R3", 0x220: "Up", 0x221: "Down", 0x222: "Left", 0x223: "Right"
};
const axes = {0: "Axis X", 1: "Axis Y", 3: "Axis X2", 4: "Axis Y2"};
const mediaKeys = {A: 32, B: 32, Start: 32, X: 70, Y: 77, L: 37, R: 39, Left: 37, Right: 39, Up: 38, Down: 40};
const browserKeys = {A: "mouse1", B: "mouse3", Start: 32, Select: 9, X: 13, Y: 70,
    L: 33, R: 34, Left: 37, Right: 39, Up: 38, Down: 40};

function createShadowControls({system, env, onHome, onError, onScroll, spawn = childProcess.spawn}) {
    if (!env || !/^:\d+$/.test(env.DISPLAY) || Number(env.DISPLAY.slice(1)) < 191 ||
        !env.XAUTHORITY || !path.isAbsolute(env.XAUTHORITY)) {
        throw new Error("Shadow inputs require a private display.");
    }
    // One persistent X connection avoids spawning a process for each stick
    // sample. Only constants, mapped key names and bounded numbers reach stdin.
    const child = spawn("xdotool", ["-"], {env, stdio: ["pipe", "ignore", "ignore"]});
    let closed = false;
    function lost() {
        if (closed) return;
        closed = true;
        controls.close();
        if (onError) onError(new Error("Shadow Launch lost its connection to the private display."));
    }
    child.once("error", lost);
    child.once("exit", lost);
    child.stdin.on("error", lost);
    function write(command) {
        if (!closed) child.stdin.write(command + "\n");
    }
    const controls = createShadowBindings({system, onHome, onScroll,
        send(key, down) {
            if (typeof key === "string") write((down ? "mousedown " : "mouseup ") + key.slice(-1));
            else write((down ? "keydown" : "keyup") + " --delay 0 " + inputNames[key]);
        },
        move(x, y, relative) {
            write((relative ? "mousemove_relative -- " : "mousemove ") + x + " " + y);
        },
        wheel(x, y) {
            for (const [amount, negative] of [[x, 6], [y, 4]]) {
                if (amount) write("click --delay 1 --repeat " + Math.abs(amount) + " " + (amount < 0 ? negative : negative + 1));
            }
        }
    });
    return {input: controls.input, release: controls.release, close() {
        if (closed) return;
        controls.close();
        closed = true;
        child.stdin.end();
    }};
}

// Decode the same viewer packets for the private X display and a captured
// Chrome tab. Each destination supplies its own input transport.
function createShadowBindings({system, onHome, onScroll, send, move, wheel}) {
    const held = new Map();
    let closed = false, motion, scrolling = false;
    const velocity = [0, 0], scroll = [0, 0];
    function dispatch(key, down) {
        if (key === "Home") {
            if (down) onHome();
        } else send(key, down);
    }
    // Shared keys, e.g. left stick and D-pad, stay pressed until the last
    // source releases. A direct reversal must release the old direction first.
    function bind(source, key) {
        const previous = held.get(source);
        if (previous === key) return;
        held.delete(source);
        const active = new Set(held.values());
        if (previous && !active.has(previous)) dispatch(previous, false);
        if (key) {
            held.set(source, key);
            if (!active.has(key)) dispatch(key, true);
        }
    }
    async function moveBrowser() {
        if (velocity[0] || velocity[1]) move(velocity[0], velocity[1], true);
        // Keep at most one scroll in flight so a busy page can't build up
        // a queue of movement after the stick returns to center.
        if (onScroll && !scrolling && (scroll[0] || scroll[1])) {
            scrolling = true;
            try { await onScroll(scroll[0], scroll[1]); }
            finally { scrolling = false; }
        }
    }
    function browserStick(axis, value) {
        const strength = Math.max(0, Math.min(1, (Math.abs(value) - 20) / 108));
        const speed = Math.sign(value) * Math.ceil(strength * strength * (axis < 2 ? 18 : 25));
        if (axis < 2) velocity[axis] = speed;
        else scroll[axis - 3] = speed;
        if (!velocity[0] && !velocity[1] && !scroll[0] && !scroll[1]) {
            clearInterval(motion);
            motion = null;
        } else if (!motion) {
            motion = setInterval(moveBrowser, 16);
        }
    }
    const keys = system === "browser" ? browserKeys : system === "media" ? mediaKeys :
        system === "scummvm" ? {...browserKeys, Start: 116, Select: 27, Y: 32, L: 76, R: 83} :
        system === "undertale" ? {...shadowKeys, A: 90, B: 88, X: 67, Start: 67} : shadowKeys;
    function gamepad({controllerNum = 0, event}) {
        if (controllerNum !== 0 || !event || !Number.isInteger(event.code)) return;
        const {type, code, value} = event;
        if (type === 1 && padButtons[code] && [0, 1, true, false].includes(value)) {
            const control = padButtons[code];
            bind("pad" + code, value ? (control === "Home" ? "Home" : keys[control]) : undefined);
        } else if (type === 3 && axes[code] && Number.isFinite(value)) {
            if (system === "browser" || (system === "scummvm" && code < 2)) return browserStick(code, value);
            const control = axes[code] + (value < 0 ? "-" : "+");
            const name = digital.has(system) || system === "media" ? directions[control] : control;
            // Both mobile and gamepad axes have a full deflection of 128.
            bind("axis" + code, Math.abs(value) >= 51 ? keys[name] : undefined);
        }
    }
    function pointer({xPercent, yPercent, button, down, wheelX, wheelY}) {
        if (Number.isFinite(xPercent) && Number.isFinite(yPercent)) {
            const pixel = (v, size) => Math.min(size - 1, Math.max(0, Math.floor(v * size)));
            move(pixel(xPercent, 1280), pixel(yPercent, 720), false);
        }
        const index = ["left", "middle", "right"].indexOf(button) + 1;
        if (index && typeof down === "boolean") bind("pointer" + index, down ? "mouse" + index : undefined);
        const steps = n => Number.isInteger(n) ? Math.max(-8, Math.min(8, n)) : 0;
        const x = steps(wheelX), y = steps(wheelY);
        if (x || y) wheel(x, y);
    }
    function input(message) {
        if (closed || !message || !message.body) return;
        const {path, body} = message;
        if (path === "/screencast/gamepad") gamepad(body);
        else if (path === "/screencast/pointer" || path === "/screencast/mouse") pointer(body);
        else if (path === "/screencast/buttons" && Array.isArray(body.buttons) && typeof body.down === "boolean") {
            for (const key of body.buttons) {
                if (Number.isInteger(key) && inputNames[key]) bind("key" + key, body.down ? (key === 27 ? "Home" : key) : undefined);
            }
        }
    }
    function release() {
        clearInterval(motion);
        motion = null;
        velocity.fill(0);
        scroll.fill(0);
        for (const key of new Set(held.values())) dispatch(key, false);
        held.clear();
    }
    function close() {
        if (closed) return;
        release();
        closed = true;
    }
    return {input, release, close};
}

module.exports = {prepareShadowControls, createShadowControls, createShadowBindings, shadowKeys};
