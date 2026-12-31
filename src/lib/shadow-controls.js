"use strict";

const fs = require("fs").promises;
const fsExtra = require("fs-extra");
const path = require("path");
const childProcess = require("child_process");
const execFile = require("util").promisify(childProcess.execFile);
const {inputNames} = require("./x11map");
const {citraSaveMetadataPath, ensureVbamSaveOverrides} = require("./game-files");
const {readEzNativeIni, readBlastemConfig} = require("./ez-config-files");
const {configureSpeed} = require("./emulator-speed");
const {inheritSettings, readShadowPreferences} = require("./shadow-preferences");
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
// The keys players type are independent of the private keys allocated to
// each emulator port. Match EZ Config's Virtual Keyboard on a fresh station.
const virtualKeyboard = {
    ...shadowKeys, L2: 49, R2: 50, L3: 192, R3: 51,
    Up: 73, Down: 75, Left: 74, Right: 76,
    "Axis X-": 37, "Axis X+": 39, "Axis Y-": 38, "Axis Y+": 40
};

function shadowKeyboard(system, fallbackProfile, profile) {
    // A physical pad profile often has just one key (Screenshot). Keep the
    // player's keyboard usable alongside it. A keyboard profile can clear keys.
    const keyboard = {...fallbackProfile};
    const selected = Object.entries(profile || {}).filter(([, value]) => typeof value === "string");
    const hasKeyboard = selected.some(([control, value]) => control !== "Screenshot" && value.includes("key("));
    for (const [control, value] of selected) {
        if (value.includes("key(") || (value === "" && hasKeyboard)) {
            // Apply the selected profile last if a default already uses this key.
            delete keyboard[control];
            keyboard[control] = value;
        }
    }
    const bindings = new Map();
    const action = control => digital.has(system) && directions[control] || control;
    for (const [control, fallback] of Object.entries(virtualKeyboard)) {
        if (typeof keyboard[control] !== "string") bindings.set(fallback, action(control));
    }
    // Explicit bindings win over defaults in a partial EZ Config profile.
    for (const [control, binding] of Object.entries(keyboard)) {
        if (!Object.prototype.hasOwnProperty.call(virtualKeyboard, control) || typeof binding !== "string") continue;
        for (const part of binding.split(",")) {
            const match = /^key\((\d+)\)$/.exec(part.trim());
            if (match && inputNames[Number(match[1])]) bindings.set(Number(match[1]), action(control));
        }
    }
    return bindings;
}

const shadowPlayerCounts = Object.freeze({nes: 4, snes: 4, n64: 4, ngc: 4, wii: 4, sg: 2, ps1: 2, ps2: 2});
// Only use keys that can be held together without synthesizing modifiers.
// The Wii Classic Controller uses all 88 (22 per player). Leave the function
// keys until last so only Dolphin, with its own Hotkeys.ini, ever uses them.
const playerKeys = [
    ...Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ", c => c.charCodeAt(0)),
    35, 36, 45, 46, 8, 33, 34, 37, 38, 39, 40, 13, 32,
    ...Array.from("0123456789", c => c.charCodeAt(0)),
    186, 188, 189, 190, 191, 219, 220, 221, 9,
    96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 109, 110, 111, 1000,
    192, 222, // Mupen's SDL converter drops grave and apostrophe
    112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123
];

function shadowPadKeys(system, metadata) {
    if (!Object.prototype.hasOwnProperty.call(shadowPlayerCounts, system)) return [shadowKeys];
    const {controls} = (metadata || require("../../systems/" + system + "/metadata.json")).config;
    const names = new Set(Object.keys(controls).map(name => digital.has(system) && directions[name] || name));
    names.delete("Screenshot");
    if (system === "sg") names.add("Select"); // six-button Mode
    // Only bind buttons present on this console. Otherwise an unused button
    // on the first pad could press a key allocated to another player.
    const first = {};
    for (const name of names) first[name] = shadowKeys[name];
    const reserved = new Set(Object.values(first));
    if (system === "nes") [73, 80, 81].forEach(key => reserved.add(key)); // Qt save/load/movie shortcuts
    if (system === "sg") reserved.add(70); // BlastEm's EZ map aliases F to G
    const available = playerKeys.filter(key => !reserved.has(key));
    const pads = [first];
    for (let i = 1; i < shadowPlayerCounts[system]; i++) {
        const pad = {};
        for (const name of names) {
            if (!available.length) throw new Error("Too many Shadow Launch controller bindings.");
            pad[name] = available.shift();
        }
        pads.push(pad);
    }
    return pads;
}

const configFiles = {
    gba: ".config/visualboyadvance-m/vbam.ini", snes: ".config/snes9x/snes9x.conf",
    nes: ".fceux/fceux.cfg", n64: ".config/mupen64plus/mupen64plus.cfg", sg: ".config/blastem/blastem.cfg",
    nds: ".config/desmume/config", psp: ".config/ppsspp/PSP/SYSTEM/controls.ini",
    ps1: ".pcsxr/plugins/dfinput.cfg", "3ds": ".config/citra-emu/qt-config.ini",
    ps2: "pcsx2/bin/inis/OnePAD2.ini"
};

// Stage speed shortcuts after the private pad and screenshot bindings. The
// worker never reads or writes a TV profile to handle an incoming button.
async function prepareShadowSpeed(system, home) {
    if (system === "dos") return configureSpeed(system, "", true).plan;
    if (system === "pc") return;
    const overrides = {
        ngc: ".config/dolphin-emu/Hotkeys.ini", wii: ".config/dolphin-emu/Hotkeys.ini",
        nes: ".config/fceux-guystation/fceux.cfg", ps2: "pcsx2/bin/inis/PCSX2_keys.ini"
    };
    const file = path.join(home, overrides[system] || configFiles[system]);
    const aux = {
        ngc: ".config/dolphin-emu/GCPadNew.ini", wii: ".config/dolphin-emu/WiimoteNew.ini",
        nes: configFiles.nes, ps2: configFiles.ps2, nds: configFiles.nds + ".cfg"
    }[system];
    const text = await fs.readFile(file, "utf8");
    const speed = configureSpeed(system, text, true, aux && await fs.readFile(path.join(home, aux), "utf8"));
    if (!speed) return;
    if (speed.text !== text) await fs.writeFile(file, speed.text);
    return speed.plan;
}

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

async function preparePcsxr({home, sourceHome, save}) {
    // Honor the selected BIOS without touching the installed profile, memory
    // cards or plugin settings. The worker mounts sourceHome read-only.
    const source = path.join(sourceHome, ".pcsxr");
    const profile = path.join(home, ".pcsxr");
    const previous = await readBiosSettings(path.join(source, "pcsxr.cfg"), true);
    const config = readEzNativeIni("", true, " = ");
    // PCSX-R uses strstr on the entire file. Put the plugin names first so
    // "Spu" resolves to the sound plugin, not the prefix of "SpuIrq" or a path.
    Object.assign(config.values, {
        Gpu: "libpeopsxgl.so", Spu: "libDFSound.so", Cdr: "libDFCdrom.so",
        Sio1: "libBladeSio1.so", Net: "Disabled", Pad1: "libDFInput.so", Pad2: "libDFInput.so"
    });
    inheritSettings(config.values, previous, {"": "SioIrq Mdec SlowBoot SpuIrq RCntFix VSyncWA Widescreen"});
    Object.assign(config.values, {
        Bios: previous.Bios || "HLE", BiosDir: previous.BiosDir || path.join(source, "bios/"),
        PluginsDir: path.join(profile, "plugins/"), Mcd1: path.join(save, "card1.mcd"),
        Mcd2: path.join(save, "card2.mcd"), PsxAuto: 1
    });
    await fs.writeFile(path.join(profile, "pcsxr.cfg"), config.stringify(), {flag: "wx"});
}

async function preparePcsx2({home, sourceHome, metadata, hardwareGraphics}) {
    const source = path.join(sourceHome, "pcsx2/bin");
    const folder = path.join(home, "pcsx2/bin");
    const write = (name, text) => fs.writeFile(path.join(folder, name), text, {flag: "wx"});
    const previous = await readBiosSettings(path.join(source, "inis/PCSX2_ui.ini"), false);
    const {Filenames, Folders} = previous;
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
    inheritSettings(config.values, previous, {GSWindow: "AspectRatio FMVAspectRatioSwitch Zoom"});
    await write("inis/PCSX2_ui.ini", "AskOnBoot=disabled\nCdvdSource=ISO\n" + config.stringify());
    const graphics = readEzNativeIni("", true, " = ");
    // GSdx 12 is OpenGL hardware. Keep 13 (software) unless the 32-bit
    // renderer probe succeeded on this private display.
    Object.assign(graphics.values, await readShadowPreferences("ps2Graphics", source, "inis/GSdx.ini"),
        {Renderer: hardwareGraphics ? 12 : 13, extrathreads: 2});
    await write("inis/GSdx.ini", graphics.stringify());
    const vm = readEzNativeIni("", false, "=");
    Object.assign(vm.values, await readShadowPreferences("ps2Vm", source, "inis/PCSX2_vm.ini"));
    if (Object.keys(vm.values).length) await write("inis/PCSX2_vm.ini", vm.stringify());
    const audio = readEzNativeIni("[OUTPUT]\nOutput_Module=SDLAudio\n[SDL]\nHostApi=pulseaudio\n", false, "=");
    Object.assign(audio.values, await readShadowPreferences("ps2Audio", source, "inis/spu2-x.ini"));
    await write("inis/spu2-x.ini", audio.stringify());
    // OnePAD reads fields in order with fscanf, including the seven headers.
    const pad = readEzNativeIni("", true, " = ");
    Object.assign(pad.values, {first_time_wizard: 0, log: 0, options: 0, mouse_sensibility: 100,
        ff_intensity: 32767, "uid[0]": 0, "uid[1]": 0});
    for (const [index, keys] of shadowPadKeys("ps2", metadata).entries()) {
        for (const [control, binding] of Object.entries(metadata.config.controls)) {
            if (binding.values) pad.values["PAD " + index + ":KEYSYM " + translateEzKey("ps2", keys[control])] = binding.values[0];
        }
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
    // Seed private profiles with compatible preferences only. Never use a
    // desktop configuration file as a template for paths or input bindings.
    const config = system === "sg" ?
        readBlastemConfig(await fs.readFile(path.join(path.dirname(metadata.command), "default.cfg"), "utf8")) :
        readEzNativeIni("", system === "nes", system === "nes" || system === "n64" ? " = " : "=");
    const settings = config.values;
    if (["gba", "snes", "nes", "n64", "3ds"].includes(system)) {
        Object.assign(settings, await readShadowPreferences(system, sourceHome, configFiles[system]));
    }
    const pads = shadowPadKeys(system, metadata);
    if (["nds", "ps1", "3ds"].includes(system)) {
        const inputs = pad => {
            const keys = {};
            for (const control of Object.keys(metadata.config.controls)) {
                const name = system === "nds" && directions[control] || control;
                keys[control] = [{type: "key", button: name === "Screenshot" ? shadowKeys.Screenshot : pad[name]}];
            }
            return keys;
        };
        const keys = inputs(pads[0]);
        if (system === "3ds") await prepareCitra(spec, settings, keys);
        else if (system === "ps1") {
            setPcsxrControls(settings, metadata.config.controls, keys, 0);
            setPcsxrControls(settings, metadata.config.controls, inputs(pads[1]), 1);
            await preparePcsxr(spec);
        }
        else {
            settings.JOYKEYS = {Debug: 0xffff, Lid: 0xffff};
            setDesmumeControls(settings, metadata.config.controls, keys);
            const windowConfig = readEzNativeIni("", false, "=");
            const preferences = await readShadowPreferences("nds", sourceHome, configFiles.nds + ".cfg");
            Object.assign(windowConfig.values, preferences);
            windowConfig.values.Config = {...preferences.Config, ScreenshotKey: translateEzKey("nds", shadowKeys.Screenshot, true)};
            windowConfig.values.Window = {Scale2x: 0, Fullscreen: "true"};
            windowConfig.values.View = {...preferences.View, ScreenLayout: 1};
            await fs.writeFile(file + ".cfg", windowConfig.stringify(), {flag: "wx"});
        }
        return fs.writeFile(file, config.stringify(), {flag: "wx"});
    }
    if (system === "gba") {
        await ensureVbamSaveOverrides(directory);
        settings.General = {IniVersion: 2};
        settings.Joypad = {Default: 1, SDLGameControllerMode: 0};
        settings.ui = {allowJoystickBackgroundInput: 0};
        // SDL drains its 2048-sample queue in bursts, stalling several
        // frames at a time. OpenAL queues a buffer per emulated frame.
        settings.Sound = {...settings.Sound, AudioAPI: "openal", Buffers: 4};
    } else if (system === "snes") {
        settings.Input = {ControllerPort0: "joypad", ControllerPort1: "multitap"};
        settings.Emulation = {...settings.Emulation, SaveSRAMEveryNSeconds: 2};
        // Xvfb has no usable monitor refresh rate for automatic audio timing.
        settings.Sound = {...settings.Sound, AutomaticInputRate: "false", InputRate: 31950};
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
        const qtFile = ".config/fceux-guystation/fceux.cfg";
        const qt = readEzNativeIni("", true, " = ");
        Object.assign(qt.values, settings, await readShadowPreferences("nes", sourceHome, qtFile),
            {"SDL.FourScore": 1, "SDL.Hotkeys.IncreaseSpeed": ""});
        settings["SDL.Fullscreen"] = 1;
        settings["SDL.FourScore"] = 1;
        settings["SDL.Input.0"] = "GamePad.0";
        settings["SDL.Input.1"] = "GamePad.1";
        settings["SDL.Hotkeys.IncreaseSpeed"] = 0; // "=" takes a screenshot.
        // The Qt fork reads keyboard bindings from the legacy file, but
        // hardware options from its separate configuration directory.
        await fsExtra.outputFile(path.join(home, qtFile), qt.stringify(), {flag: "wx"});
        for (let i = 0; i < pads.length; i++) {
            const prefix = "SDL.Input.GamePad." + i;
            settings[prefix + "DeviceType"] = "Keyboard";
            settings[prefix + "DeviceNum"] = 0;
            settings[prefix + "TurboA"] = settings[prefix + "TurboB"] = 0;
        }
    } else if (system === "n64") {
        settings["Video-General"] = {Fullscreen: "True", ScreenWidth: 1280, ScreenHeight: 720};
        // Mupen's letter, punctuation and number shortcuts overlap pad keys.
        settings.CoreEvents = {Version: "1.000000"};
        for (const name of ["Fast Forward", "Gameshark", "Pause", "Mute", "Increase Volume", "Decrease Volume",
            "Speed Limiter Toggle", "Frame Advance"]) settings.CoreEvents["Kbd Mapping " + name] = 0;
        for (let i = 0; i < 10; i++) settings.CoreEvents["Kbd Mapping Slot " + i] = 0;
        for (let i = 1; i <= pads.length; i++) {
            settings["Input-SDL-Control" + i] = {
                version: "2.000000", mode: 0, device: -1, name: '"Keyboard"', plugin: 2,
                plugged: "True", mouse: "False"
            };
        }
    } else if (system === "sg") {
        const preferences = await readShadowPreferences(system, sourceHome, configFiles[system]);
        for (const [section, fields] of Object.entries(preferences)) {
            settings[section] = {...settings[section], ...fields};
        }
        settings.bindings = {keys: {}};
        for (const [index, pad] of pads.entries()) {
            settings.bindings.keys[translateEzKey(system, pad.Select)] = "gamepads." + (index + 1) + ".mode";
        }
    } else if (system === "psp") {
        await fs.symlink(save, path.join(directory, "../SAVEDATA"), "dir");
        // Apply GuyStation's audio buffer default to the new private profile.
        const profile = readEzNativeIni("", false, " = ");
        const name = path.join(path.dirname(configFiles.psp), "ppsspp.ini");
        Object.assign(profile.values, await readShadowPreferences("psp", sourceHome, name));
        profile.values.General = {FirstRun: "False"};
        profile.values.Graphics = {...profile.values.Graphics, GraphicsBackend: "0 (OPENGL)"};
        profile.values.Sound = {...profile.values.Sound, AudioBufferSize: 4096};
        await fs.writeFile(path.join(home, name), profile.stringify(), {flag: "wx"});
    }
    // Follow each system's existing EZ Config mapping, including which
    // shoulder is turbo, which triggers are L/R, and how N64 axes are paired.
    for (const [index, pad] of pads.entries()) {
        const {controllers, controls} = metadata.config;
        for (const [control, binding] of Object.entries(controls)) {
            const name = digital.has(system) && directions[control] || control;
            const screenshot = name === "Screenshot";
            if (screenshot && index) continue;
            const key = translateEzKey(system, screenshot ? shadowKeys.Screenshot : pad[name], screenshot);
            if (key === "") continue;
            if (system === "sg") {
                settings.bindings.keys[key] = binding.values[0].replace("gamepads.n.", "gamepads." + (index + 1) + ".");
            } else if (system === "nes") {
                settings[binding.keys[0].replace(controllers[0], controllers[index])] = key;
            } else {
                const [base, field] = binding.keys;
                const section = index ? controllers[index] : base;
                if (!settings[section]) settings[section] = {};
                const values = settings[section];
                if (system === "gba") {
                    releaseVbamShortcut(settings, key);
                    values[field] = screenshot ? "61:0" : key;
                } else if (system === "snes") values[field] = "Keyboard " + key;
                else if (system === "psp") values[field] = "1-" + key;
                else if (screenshot) values[field] = key;
                else if (binding.type === "axis") values[field] = setMupenDirection(values[field], binding.selfPosition, "key", key);
                else values[field] = "key(" + key + ")";
            }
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
// EZ Config stores the virtual device's contiguous Linux indices. The
// screencast wire format uses evdev codes (e.g. axis 2 is ABS_RX, code 3).
const virtualButtons = Object.values(padButtons);
const virtualAxes = Object.values(axes);
function shadowVirtualPad(system, profile, keys) {
    const lookup = new Map();
    for (const [control, value] of Object.entries(profile || {})) {
        if (typeof value !== "string" || !Object.prototype.hasOwnProperty.call(virtualKeyboard, control) ||
            control === "Screenshot") continue;
        const key = keys[digital.has(system) && directions[control] || control];
        for (const part of value.split(",")) {
            const match = /^(button|axis)\((\d+)([+-]?)\)-0003-0003(?:-|$)/.exec(part.trim());
            if (!match) continue;
            const index = Number(match[2]);
            const source = match[1] === "button" ? virtualButtons[index] :
                virtualAxes[index] && match[3] && virtualAxes[index] + match[3];
            if (!source || source === "Home") continue;
            if (!lookup.has(source)) lookup.set(source, new Set());
            if (key) lookup.get(source).add(key);
        }
    }
    if (!lookup.size) return null;
    // Partial profiles inherit omitted controls, but explicit blanks stay unbound.
    for (const control of Object.keys(virtualKeyboard)) {
        if (control === "Screenshot" || control in profile || lookup.has(control)) continue;
        const key = keys[digital.has(system) && directions[control] || control];
        if (key) lookup.set(control, new Set([key]));
    }
    return lookup;
}
const mediaKeys = {A: 32, B: 32, Start: 32, X: 70, Y: 77, L: 37, R: 39, Left: 37, Right: 39, Up: 38, Down: 40};
const browserKeys = {A: "mouse1", B: "mouse3", Start: 32, Select: 9, X: 13, Y: 70,
    L: 33, R: 34, Left: 37, Right: 39, Up: 38, Down: 40};

function createShadowControls({system, metadata, keyboardProfile, controllerProfiles, env, onHome, onError, onScroll, spawn = childProcess.spawn}) {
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
    const controls = createShadowBindings({system, metadata, keyboardProfile, controllerProfiles, onHome, onScroll,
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
    return {input: controls.input, release: controls.release, holdKey: controls.holdKey, close() {
        if (closed) return;
        controls.close();
        closed = true;
        child.stdin.end();
    }};
}

// Decode the same viewer packets for the private X display and a captured
// Chrome tab. Each destination supplies its own input transport.
function createShadowBindings({system, metadata, keyboardProfile, controllerProfiles = [], onHome, onScroll, send, move, wheel}) {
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
    const computer = system === "pc" || system === "dos";
    const gameEscape = computer || system === "scummvm" || system === "undertale";
    let lastEscape = 0;
    const singlePad = computer ? {...browserKeys, Start: 13, Select: 27, X: 32, Y: 17} :
        system === "browser" ? browserKeys : system === "media" ? mediaKeys :
        system === "scummvm" ? {...browserKeys, Start: 116, Select: 27, Y: 32, L: 76, R: 83} :
        system === "undertale" ? {...shadowKeys, A: 90, B: 88, X: 67, Start: 67} : null;
    const pads = singlePad ? [singlePad] : shadowPadKeys(system, metadata);
    const keyboards = singlePad ? [] : pads.map((_, i) => shadowKeyboard(system, keyboardProfile, controllerProfiles[i]));
    const virtualPads = singlePad ? [] : pads.map((keys, i) => shadowVirtualPad(system, controllerProfiles[i], keys));
    const privateKeys = new Set(pads.flatMap(pad => Object.values(pad)));
    privateKeys.add(shadowKeys.Screenshot);
    function keyboardInput({controllerNum = 0, buttons, down}) {
        if (!Number.isInteger(controllerNum) || !pads[controllerNum] || !Array.isArray(buttons) || typeof down !== "boolean") return;
        const keyboard = keyboards[controllerNum];
        for (const key of buttons) {
            if (!Number.isInteger(key) || !inputNames[key]) continue;
            const action = keyboard && keyboard.get(key);
            let target;
            if (key === 27) {
                if (controllerNum) continue;
                target = "Home";
                if (gameEscape) {
                    if (down && held.has("0:key27")) continue;
                    const now = Date.now();
                    if (down && now - lastEscape <= 500) lastEscape = 0;
                    else {
                        if (down) lastEscape = now;
                        target = 27;
                    }
                }
            } else if (action === "Screenshot") {
                if (controllerNum) continue;
                target = shadowKeys.Screenshot;
            } else if (action) {
                target = pads[controllerNum][action];
            } else {
                // Guests can only operate their own pad. Never let a raw key
                // trigger an internal binding on another player's port.
                if (controllerNum || (keyboard && privateKeys.has(key))) continue;
                target = key;
            }
            if (target) bind(controllerNum + ":key" + key, down ? target : undefined);
        }
    }
    function gamepad({controllerNum = 0, event, profileMapped}) {
        if (!Number.isInteger(controllerNum) || !pads[controllerNum] || !event || !Number.isInteger(event.code)) return;
        const keys = pads[controllerNum];
        const source = controllerNum + (profileMapped ? ":physical:" : ":");
        const mapping = !profileMapped && virtualPads[controllerNum];
        const {type, code, value} = event;
        if (type === 1 && padButtons[code] && [0, 1, true, false].includes(value)) {
            const control = padButtons[code];
            if (controllerNum && control === "Home") return;
            if (mapping && control !== "Home") {
                for (const key of mapping.get(control) || []) bind(source + control + ":" + key, value ? key : undefined);
                return;
            }
            bind(source + "pad" + code, value ? (control === "Home" ? "Home" : keys[control]) : undefined);
        } else if (type === 3 && axes[code] && Number.isFinite(value)) {
            if (system === "browser" || ((computer || system === "scummvm") && code < 2)) return browserStick(code, value);
            const control = axes[code] + (value < 0 ? "-" : "+");
            if (mapping) {
                const opposite = axes[code] + (value < 0 ? "+" : "-");
                for (const key of mapping.get(opposite) || []) bind(source + opposite + ":" + key, undefined);
                for (const key of mapping.get(control) || []) bind(source + control + ":" + key, Math.abs(value) >= 51 ? key : undefined);
                return;
            }
            const name = digital.has(system) || system === "media" ? directions[control] : control;
            // Both mobile and gamepad axes have a full deflection of 128.
            bind(source + "axis" + code, Math.abs(value) >= 51 ? keys[name] : undefined);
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
        else if (path === "/screencast/buttons") keyboardInput(body);
    }
    function release(player) {
        if (!player) lastEscape = 0;
        if (player !== undefined) {
            if (!Number.isInteger(player) || !pads[player]) return;
            for (const source of held.keys()) {
                if (source.startsWith(player + ":")) bind(source, undefined);
            }
            return;
        }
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
    // DeSmuME's boost already has a pad mapping. Releasing that shoulder
    // must not cancel the latched button, or vice versa.
    function holdKey(name, down) {
        const code = Number(Object.keys(inputNames).find(code => inputNames[code] === name));
        if (!code) throw new Error("Unsupported speed shortcut");
        if (!closed) bind("0:speed", down ? code : undefined);
    }
    return {input, release, holdKey, close};
}

module.exports = {prepareShadowControls, prepareShadowSpeed, createShadowControls, createShadowBindings, shadowKeys, shadowPadKeys, shadowPlayerCounts};
