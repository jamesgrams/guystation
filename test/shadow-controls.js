"use strict";

const assert = require("assert");
const {EventEmitter} = require("events");
const fs = require("fs-extra");
const os = require("os");
const path = require("path");
const vm = require("vm");
const {readEzNativeIni, readBlastemConfig} = require("../src/lib/ez-config-files");
const {translateEzKey} = require("../src/lib/ez-bindings");
const {inputNames} = require("../src/lib/x11map");
const {prepareShadowControls, createShadowControls, createShadowBindings, shadowPadKeys, shadowPlayerCounts} = require("../src/lib/shadow-controls");

async function dolphinProfiles(root) {
    const {inheritSettings} = require("../src/lib/shadow-preferences");
    const worker = await fs.readFile(require.resolve("../src/lib/shadow-worker"), "utf8");
    const prepare = vm.runInNewContext("(" + worker.slice(worker.indexOf("async function prepareDolphin("),
        worker.indexOf("async function launchSteam(")) + ")", {
        fs, path, shadowPadKeys, translateEzKey, readEzNativeIni, inheritSettings,
        run: async () => ({stdout: "/title/00010000/01234567/data"})
    });
    const mixed = ["Classic", "None", "Nunchuk", "None\nDevice = physical"];
    for (const [extension, extensions] of [[undefined], ["Classic"], ["Nunchuk"], ["None"], ["Nunchuk", mixed]]) {
        const system = extension ? "wii" : "ngc";
        const home = path.join(root, extensions ? "mixed" : extension || "gc");
        const metadata = require("../systems/" + system + "/metadata.json");
        const sourceHome = home + "-original";
        const source = path.join(sourceHome, ".config/dolphin-emu");
        const preference = extension === "Classic" ? "False" : "True";
        const main = "[Core]\nCPUThread = " + preference + "\nGCIFolderAPathOverride = /tv/save\n" +
            "SIDevice0 = 0\nGFXBackend = Vulkan\nOverclock = 1.25\nAudioStretch = True\n" +
            "[DSP]\nVolume = 73\nBackend = ALSA\n[Interface]\nConfirmStop = True\nOnScreenDisplayMessages = False\n" +
            "[Display]\nFullscreen = True\n[Analytics]\nEnabled = True\n";
        const graphics = "[Hardware]\nAdapter = 2\n[Settings]\nAspectRatio = 3\nInternalResolution = 2\n" +
            "MSAA = 0x00000004\nDumpPath = /tv/dumps\nDumpTextures = True\nDriverLibName = /tv/driver.so\n" +
            "[Enhancements]\nDisableCopyFilter = True\nMaxAnisotropy = /bad/value\n[Hacks]\nEFBScaledCopy = False\n";
        if (extension !== "None") {
            await fs.outputFile(path.join(source, "Dolphin.ini"), main);
            await fs.outputFile(path.join(source, "GFX.ini"), graphics);
        }
        const spec = {system, metadata, extension, extensions, sourceHome, rom: "/test/game"};
        const env = {HOME: home, XDG_CONFIG_HOME: path.join(home, "config"), XDG_DATA_HOME: path.join(home, "data")};
        await assert.rejects(prepare(spec, {...env, XDG_CONFIG_HOME: path.dirname(source)}), /private/);
        await prepare(spec, env);
        const read = file => readEzNativeIni(fs.readFileSync(path.join(home, "config/dolphin-emu", file + ".ini"), "utf8"),
            false, " = ").values;
        const pads = read(extension ? "WiimoteNew" : "GCPadNew");
        const dolphin = read("Dolphin");
        assert.strictEqual(dolphin.Core.CPUThread, extension === "None" ? undefined : preference);
        assert.strictEqual(dolphin.Core.GCIFolderAPathOverride, undefined);
        assert.strictEqual(dolphin.Core.GFXBackend, undefined);
        assert.strictEqual(dolphin.Display, undefined);
        assert.strictEqual(dolphin.Interface.ConfirmStop, "False");
        assert.strictEqual(dolphin.Analytics.Enabled, "False");
        if (extension) assert.strictEqual(dolphin.Core.SIDevice0, undefined);
        if (extension !== "None") {
            assert.strictEqual(dolphin.Core.Overclock, "1.25");
            assert.strictEqual(dolphin.Core.AudioStretch, "True");
            assert.strictEqual(dolphin.Interface.OnScreenDisplayMessages, "False");
            assert.deepStrictEqual({...dolphin.DSP}, {Volume: "73"});
            const gfx = read("GFX");
            assert.strictEqual(gfx.Hardware, undefined);
            assert.deepStrictEqual({...gfx.Settings}, {AspectRatio: "3", InternalResolution: "2", MSAA: "0x00000004"});
            assert.deepStrictEqual({...gfx.Enhancements}, {DisableCopyFilter: "True"});
            assert.strictEqual(gfx.Hacks.EFBScaledCopy, "False");
            assert.strictEqual(await fs.readFile(path.join(source, "Dolphin.ini"), "utf8"), main);
            assert.strictEqual(await fs.readFile(path.join(source, "GFX.ini"), "utf8"), graphics);
        } else assert(!await fs.pathExists(path.join(home, "config/dolphin-emu/GFX.ini")));
        assert.strictEqual(read("Hotkeys").Hotkeys["General/Take Screenshot"], "equal");
        const used = new Set();
        for (let i = 0; i < 4; i++) {
            const pad = pads[metadata.config.controllers[i]];
            assert.strictEqual(pad.Device, "XInput2/0/Virtual core pointer");
            if (extension) {
                const attachment = extensions && i < 3 ? extensions[i] : extension;
                assert.strictEqual(pad.Source, "1");
                assert.strictEqual(pad.Extension, attachment);
                assert.strictEqual(!!pad["Nunchuk/Buttons/C"], attachment === "Nunchuk");
                assert.strictEqual(!!pad["Classic/Buttons/A"], attachment === "Classic");
                assert.strictEqual(!!pad["IR/Left"], attachment !== "Classic");
            } else assert.strictEqual(dolphin.Core["SIDevice" + i], "6");
            for (const [name, key] of Object.entries(pad)) {
                if (!name.includes("/")) continue;
                assert(key && key !== "equal" && !used.has(key), "duplicate or missing " + name + " on " + system);
                used.add(key);
            }
        }
        if (extension === "Classic") assert.strictEqual(used.size, 88);
        if (!extension) assert.strictEqual(used.size, 80);
    }
}

async function profiles() {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "gs-test-shadow-controls-"));
    const home = path.join(root, "private");
    const save = path.join(root, "save");
    const sourceHome = path.join(root, "original");
    const original = path.join(sourceHome, ".config/snes9x/snes9x.conf");
    try {
        await fs.outputFile(original, "[Joypad 0]\nA=Joystick 1 Button 1\n");
        await fs.outputFile(path.join(sourceHome, ".pcsxr/pcsxr.cfg"), "Bios = selected.bin\nMcd1 = /old/save.mcd\n");
        await fs.ensureDir(save);
        await fs.writeFile(path.join(root, "default.cfg"), "bindings {\n pads {\n  0 old\n }\n}\nvideo {\n width 640\n}\n");
        const sdmc = path.join(home, ".local/share/citra-emu/sdmc/Nintendo 3DS", "0".repeat(32), "0".repeat(32));
        const title = path.join(sdmc, "title/00040000/1234abcd/data/00000001");
        const env = {HOME: home, TEST_TITLE: title};
        await fs.writeFile(path.join(root, "citra"), '#!/bin/sh\necho "$TEST_TITLE"\n', {mode: 0o700});
        for (const system of ["gba", "snes", "nes", "n64", "sg", "nds", "psp", "ps1", "3ds", "ps2"]) {
            const metadata = {...require("../systems/" + system + "/metadata.json"), command: path.join(root, system)};
            const options = {system, metadata, home, sourceHome, save, env, rom: "/test/game"};
            if (system === "3ds") {
                const wrong = {...env, TEST_TITLE: path.join(sourceHome, "unrelated")};
                await assert.rejects(prepareShadowControls({...options, env: wrong}), /private SD/);
                assert(!await fs.pathExists(wrong.TEST_TITLE));
            } else if (system === "ps2") {
                await assert.rejects(prepareShadowControls(options), /Select a BIOS/);
                await fs.outputFile(path.join(sourceHome, "pcsx2/bin/inis/PCSX2_ui.ini"),
                    "[Folders]\nMemoryCards=/old/save\n[Filenames]\nBIOS=selected.bin\n");
                await fs.outputFile(path.join(sourceHome, "pcsx2/bin/bios/selected.bin"), "test");
                const gs = "pcsx2/bin/inis/GSdx.ini";
                await fs.outputFile(path.join(sourceHome, gs), "Renderer = 12\ninterlace = 2\n");
                const accelerated = path.join(root, "hardware");
                await prepareShadowControls({...options, home: accelerated, hardwareGraphics: true});
                const graphics = await fs.readFile(path.join(accelerated, gs), "utf8");
                assert.match(graphics, /^Renderer = 12$/m);
                assert.match(graphics, /^interlace = 2$/m);
            }
            await prepareShadowControls(options);
        }
        const read = file => fs.readFileSync(path.join(home, file), "utf8");
        const ini = file => readEzNativeIni(read(".config/" + file), false, "=").values;
        assert.strictEqual(await fs.readFile(original, "utf8"), "[Joypad 0]\nA=Joystick 1 Button 1\n");
        await assert.rejects(prepareShadowControls({system: "snes", home: sourceHome, sourceHome}), /own home/);
        const vbam = ini("visualboyadvance-m/vbam.ini");
        assert.strictEqual(vbam.Sound.AudioAPI, "openal");
        assert.strictEqual(vbam.Sound.Buffers, "4");
        const gba = vbam["Joypad/1"];
        assert.deepStrictEqual([gba.A, gba.B, gba.L, gba.R, gba.Speed, gba.Start, gba.Capture],
            ["X", "Z", "C", "V", "W", "ENTER", "61:0"]);
        const snes = ini("snes9x/snes9x.conf");
        assert.strictEqual(snes.Input.ControllerPort1, "multitap");
        for (const [index, pad] of shadowPadKeys("snes").entries()) {
            const joypad = snes["Joypad " + index];
            assert.strictEqual(joypad.A, "Keyboard " + translateEzKey("snes", pad.A));
            assert.strictEqual(joypad.Up, "Keyboard " + translateEzKey("snes", pad.Up));
            assert.strictEqual(Object.keys(joypad).length, 12);
        }
        assert.strictEqual(snes["Joypad 0"].Up, "Keyboard Up");
        assert.strictEqual(snes["Joypad 0"].B, "Keyboard z");
        assert.strictEqual(snes.Shortcuts.Screenshot, "Keyboard equal");
        assert.strictEqual(snes.Sound.AutomaticInputRate, "false");
        assert.strictEqual(snes.Sound.InputRate, "31950");
        const nes = readEzNativeIni(read(".fceux/fceux.cfg"), true, " = ").values;
        assert.strictEqual(nes["SDL.FourScore"], "1");
        assert(read(".config/fceux-guystation/fceux.cfg").includes("SDL.FourScore = 1"));
        for (const [index, pad] of shadowPadKeys("nes").entries()) {
            const prefix = "SDL.Input.GamePad." + index;
            assert.strictEqual(nes[prefix + "DeviceType"], "Keyboard");
            assert.strictEqual(nes[prefix + "A"], String(translateEzKey("nes", pad.A)));
            assert.strictEqual(nes[prefix + "Up"], String(translateEzKey("nes", pad.Up)));
        }
        assert.strictEqual(nes["SDL.Input.GamePad.0DeviceType"], "Keyboard");
        assert.strictEqual(nes["SDL.Input.GamePad.0A"], "120");
        assert.strictEqual(nes["SDL.Input.GamePad.0B"], "122");
        assert.strictEqual(nes["SDL.Input.GamePad.0TurboB"], "0");
        assert(!await fs.pathExists(path.join(home, ".fceux/disksys.rom")));
        const legacy = path.join(sourceHome, ".fceux/disksys.rom");
        const modern = path.join(sourceHome, ".config/fceux-guystation/disksys.rom");
        for (const bios of [legacy, modern]) {
            await fs.ensureFile(bios);
            const profile = await fs.mkdtemp(path.join(root, "nes-"));
            await prepareShadowControls({system: "nes", home: profile, sourceHome,
                metadata: require("../systems/nes/metadata.json")});
            assert.strictEqual(await fs.readlink(path.join(profile, ".fceux/disksys.rom")), bios);
        }
        const n64 = ini("mupen64plus/mupen64plus.cfg");
        assert.strictEqual(n64["Input-SDL-Control1"]["X Axis"], "key(106,108)");
        assert.strictEqual(n64["Input-SDL-Control1"]["C Button L"], "key(102)");
        assert.strictEqual(n64.CoreEvents["Kbd Mapping Fast Forward"], "0");
        assert.strictEqual(n64.CoreEvents["Kbd Mapping Pause"], "0");
        for (const [index, pad] of shadowPadKeys("n64").entries()) {
            const controller = n64["Input-SDL-Control" + (index + 1)];
            const key = name => translateEzKey("n64", pad[name]);
            assert.strictEqual(controller.plugged, "True");
            assert.strictEqual(controller["A Button"], "key(" + key("A") + ")");
            assert.strictEqual(controller["X Axis"], "key(" + key("Axis X-") + "," + key("Axis X+") + ")");
        }
        const sg = readBlastemConfig(read(".config/blastem/blastem.cfg")).values;
        assert.strictEqual(sg.bindings.keys.w, "gamepads.1.c");
        assert.strictEqual(sg.bindings.keys.space, "gamepads.1.mode");
        assert.strictEqual(sg.bindings.keys[translateEzKey("sg", shadowPadKeys("sg")[1].Select)], "gamepads.2.mode");
        assert.strictEqual(Object.values(sg.bindings.keys).filter(value => value.startsWith("gamepads.2.")).length, 12);
        assert.strictEqual(sg.bindings.keys["="], "ui.screenshot");
        assert(!sg.bindings.pads);
        assert.strictEqual(sg.video.width, "640");
        const ds = ini("desmume/config");
        assert.strictEqual(ds.KEYS.Right, "65363");
        assert(Object.values(ds.JOYKEYS).every(value => value === "65535"));
        assert.strictEqual(ini("desmume/config.cfg").Window.Fullscreen, "true");
        const psp = ini("ppsspp/PSP/SYSTEM/controls.ini").ControlMapping;
        assert.strictEqual(psp.Circle, "1-52");
        assert.strictEqual(psp["An.Up"], "1-37");
        assert.strictEqual(ini("ppsspp/PSP/SYSTEM/ppsspp.ini").Sound.AudioBufferSize, "4096");
        assert.strictEqual(await fs.readlink(path.join(home, ".config/ppsspp/PSP/SAVEDATA")), save);
        const ps1 = readEzNativeIni(read(".pcsxr/pcsxr.cfg"), true, " = ").values;
        assert.strictEqual(ps1.Bios, "selected.bin");
        assert.strictEqual(ps1.Mcd1, path.join(save, "card1.mcd"));
        const pad = readEzNativeIni(read(".pcsxr/plugins/dfinput.cfg"), false, "=").values;
        assert.strictEqual(pad.PAD1.Cross, "122,0,0");
        assert.strictEqual(pad.PAD1.R3, "101,0,0");
        assert.strictEqual(pad.PAD1.DevNum, "-1");
        assert.strictEqual(pad.PAD2.DevNum, "-1");
        assert.strictEqual(pad.PAD2.Cross, translateEzKey("ps1", shadowPadKeys("ps1")[1].B) + ",0,0");
        assert.strictEqual(pad.EMU.EMU_SCREENSHOT, "61,0,0");
        const citra = ini("citra-emu/qt-config.ini");
        assert.strictEqual(citra.Controls["profiles\\1\\button_a"], '"code:88,engine:keyboard"');
        assert(citra.Controls["profiles\\1\\circle_pad"].includes("left:engine$0keyboard$1code$074"));
        assert.strictEqual(citra.UI.firstStart, "false");
        assert.strictEqual(await fs.readlink(title), path.join(home, "nand-data"));
        assert.strictEqual(await fs.readlink(path.join(home, "pcsx2/bin/bios/selected.bin")),
            path.join(sourceHome, "pcsx2/bin/bios/selected.bin"));
        assert(!read("pcsx2/bin/inis/PCSX2_ui.ini").includes("/old/save"));
        assert.match(read("pcsx2/bin/inis/GSdx.ini"), /^Renderer = 13$/m, "Use software without a verified GPU");
        const keys = read("pcsx2/bin/inis/OnePAD2.ini").split("\n");
        assert.strictEqual(keys[0], "first_time_wizard = 0");
        assert.strictEqual(keys[6], "uid[1] = 0");
        assert(keys.includes("PAD 0:KEYSYM 0x7a = 6"));
        assert(keys.includes("PAD 0:KEYSYM 0x65 = 10"));
        assert(keys.includes("PAD 1:KEYSYM " + translateEzKey("ps2", shadowPadKeys("ps2")[1].B) + " = 6"));
        assert.strictEqual(keys.filter(line => line.startsWith("PAD 1:KEYSYM")).length, 24);
        assert.strictEqual(read("pcsx2/bin/inis/PCSX2_keys.ini"), "Sys_TakeSnapshot = =\n");
        await dolphinProfiles(root);
    } finally {
        await fs.remove(root);
    }
}

async function inputs() {
    const commands = [];
    const env = {DISPLAY: ":207", XAUTHORITY: "/private/Xauthority"};
    let homes = 0;
    function spawn(command, args, options) {
        assert.strictEqual(command, "xdotool");
        assert.deepStrictEqual(args, ["-"]);
        assert.strictEqual(options.env, env);
        const child = new EventEmitter();
        child.stdin = new EventEmitter();
        child.stdin.write = value => commands.push(value.trim());
        child.stdin.end = () => child.emit("exit", 0);
        return child;
    }
    const open = (system, keyboardProfile, controllerProfiles) =>
        createShadowControls({system, keyboardProfile, controllerProfiles, env, spawn, onHome: () => homes++});
    assert.throws(() => createShadowControls({env: {...env, DISPLAY: ":0"}, spawn}), /private display/);
    assert.throws(() => createShadowControls({env: {DISPLAY: ":207"}, spawn}), /private display/);
    let controls = open("snes");
    const input = (kind, body) => controls.input({path: "/screencast/" + kind, body});
    const pad = (code, value, type = 1) => input("gamepad", {controllerNum: 0, event: {type, code, value}});
    const key = (button, down) => input("buttons", {buttons: [button], down});
    for (const [code, keyName] of [[0x130, "x"], [0x131, "z"], [0x133, "s"], [0x134, "a"]]) {
        pad(code, true);
        pad(code, false);
        assert.deepStrictEqual(commands.splice(0), ["keydown --delay 0 " + keyName, "keyup --delay 0 " + keyName]);
    }
    pad(0x131, true);
    pad(0x131, true);
    key(90, true);
    pad(0x131, false);
    key(90, false);
    pad(0, 11, 3);
    pad(0, 128, 3);
    pad(0x223, 1);
    pad(0, 0, 3);
    pad(0x223, 0);
    assert.deepStrictEqual(commands.splice(0), ["keydown --delay 0 z", "keyup --delay 0 z",
        "keydown --delay 0 Right", "keyup --delay 0 Right"]);
    pad(0x13c, 1);
    key(27, true);
    assert.strictEqual(homes, 1);
    pad(0x13c, 0);
    key(27, false);
    key("88\nkey Return", true);
    key(9999, true);
    input("pointer", {button: "left\nkey Return", down: true, wheelY: "5\nkey z"});
    for (const controllerNum of [4, -1, 1.5, "1", null]) {
        input("gamepad", {controllerNum, event: {type: 1, code: 0x131, value: 1}});
    }
    assert.deepStrictEqual(commands, []);
    input("pointer", {button: "left", down: true, xPercent: 1, yPercent: 0.5});
    input("mouse", {wheelY: -20, wheelX: 2});
    controls.release();
    assert.deepStrictEqual(commands.splice(0), ["mousemove 1279 360", "mousedown 1",
        "click --delay 1 --repeat 2 7", "click --delay 1 --repeat 8 4", "mouseup 1"]);
    controls.close();
    key(90, true);
    // Four identical simultaneous presses must reach distinct emulator
    // controls. Releasing one viewer leaves all the other inputs held.
    assert.deepStrictEqual(shadowPlayerCounts, {nes: 4, snes: 4, n64: 4, ngc: 4, wii: 4, sg: 2, ps1: 2, ps2: 2});
    for (const [system, count] of Object.entries(shadowPlayerCounts)) {
        controls = open(system);
        const pads = shadowPadKeys(system);
        const ownerHome = homes;
        const guestKeys = pads.slice(1).flatMap(pad => Object.values(pad));
        for (const down of [true, false]) {
            input("buttons", {buttons: guestKeys, down});
        }
        // Incoming keys such as 1/2 may be assigned to other ports inside
        // the emulator. They must only ever activate the owner's buttons.
        const reserved = new Set(guestKeys.map(key => inputNames[key]));
        for (const command of commands.splice(0)) assert(!reserved.has(command.split(" ").pop()));
        for (const down of [true, false]) {
            input("buttons", {buttons: [88, 187, 27], down});
        }
        assert.strictEqual(homes, ownerHome + 1);
        assert.deepStrictEqual(commands.splice(0), ["keydown --delay 0 x", "keydown --delay 0 equal",
            "keyup --delay 0 x", "keyup --delay 0 equal"]);
        for (let i = 0; i < count; i++) {
            input("buttons", {controllerNum: i, buttons: i ? [88, 27, 187, 115] : [88], down: true});
        }
        assert.deepStrictEqual(commands.splice(0), pads.map(pad => "keydown --delay 0 " + inputNames[pad.A]));
        for (let i = 0; i < count; i++) controls.release(i);
        assert.deepStrictEqual(commands.splice(0), pads.map(pad => "keyup --delay 0 " + inputNames[pad.A]));
        assert.strictEqual(homes, ownerHome + 1);
        const used = new Set(), native = new Set();
        const press = (controllerNum, code, value = 1, type = 1) =>
            input("gamepad", {controllerNum, event: {type, code, value}});
        for (let i = 0; i < count; i++) {
            for (const key of Object.values(pads[i])) {
                const translated = translateEzKey(system, key);
                assert(inputNames[key] && key !== 187 && !used.has(inputNames[key]));
                if (system === "n64") assert(![192, 222].includes(key), "Mupen cannot translate these keysyms");
                assert(translated && !native.has(translated), system + " duplicate emulator key " + translated);
                used.add(inputNames[key]);
                native.add(translated);
            }
            press(i, 0x130);
            press(i, 0x130);
            if (i) press(i, 0x13c);
        }
        press(count, 0x130);
        assert.strictEqual(homes, ownerHome + 1);
        const held = pads.map(pad => inputNames[pad.A]);
        assert.deepStrictEqual(commands.splice(0), held.map(key => "keydown --delay 0 " + key));
        controls.release(1);
        controls.release(1);
        assert.deepStrictEqual(commands.splice(0), ["keyup --delay 0 " + held[1]]);
        press(1, 0x130);
        assert.deepStrictEqual(commands.splice(0), ["keydown --delay 0 " + held[1]]);
        controls.close();
        assert.deepStrictEqual(commands.splice(0).sort(), held.map(key => "keyup --delay 0 " + key).sort());
    }
    function checkKeys(keys, names) {
        for (const down of [true, false]) input("buttons", {buttons: keys, down});
        assert.deepStrictEqual(commands.splice(0), ["keydown", "keyup"].flatMap(event =>
            names.map(name => event + " --delay 0 " + name)));
    }
    for (const system of ["gba", "nds", "nes", "snes", "sg"]) {
        controls = open(system);
        // The D-pad, arrow keys and real controller can hold one direction together.
        key(74, true);
        key(37, true);
        pad(0x222, 1);
        key(74, false);
        key(37, false);
        assert.deepStrictEqual(commands.splice(0), ["keydown --delay 0 Left"]);
        pad(0x222, 0);
        assert.deepStrictEqual(commands.splice(0), ["keyup --delay 0 Left"]);
        if (system !== "nes" && system !== "sg") checkKeys([49, 50], ["c", "v"]);
        controls.close();
    }
    for (const system of ["3ds", "n64", "ngc", "wii", "psp", "ps1", "ps2"]) {
        controls = open(system);
        checkKeys([37, 38, 39, 40, 74, 73, 76, 75, 49, 50], ["j", "i", "l", "k", "Left", "Up", "Right", "Down", "c", "v"]);
        if (system === "ps1" || system === "ps2") checkKeys([192, 51], ["d", "e"]);
        controls.close();
    }
    controls = open("snes", {A: "key(66),key(49)", Screenshot: "key(44)"});
    checkKeys([66, 49, 44], ["x", "equal"]);
    checkKeys([88, 187], []);
    controls.close();

    // The same incoming key can have a different purpose on each private port.
    const players = shadowPadKeys("ngc");
    controls = open("ngc", {A: "key(88)", B: "key(90)"}, [
        {A: "key(90)", B: "key(88)", Screenshot: "key(44)"},
        {A: "key(65)", B: "key(90)", Screenshot: "key(54)"},
        {A: "button(1)-057e-0330", B: "", Screenshot: "key(187)"}
    ]);
    checkKeys([90, 88, 44], ["x", "z", "equal"]);
    for (const down of [true, false]) {
        input("buttons", {controllerNum: 1, buttons: [90, 54], down});
        input("buttons", {controllerNum: 2, buttons: [90], down});
    }
    assert.deepStrictEqual(commands.splice(0), ["keydown", "keyup"].flatMap(event =>
        [1, 2].map(index => event + " --delay 0 " + inputNames[players[index].B])));
    controls.close();

    // The virtual device uses button/axis indices. An already mapped physical
    // event should bypass this translation, even on a mixed-device profile.
    controls = open("ngc", null, [{
        A: "button(1)-0003-0003,button(2)-057e-0330", B: "button(0)-0003-0003",
        X: "", Y: "button(1)-0003-0003", "Axis X-": "axis(2+)-0003-0003", "Axis X+": "axis(2-)-0003-0003"
    }]);
    pad(0x130, true);
    pad(0x133, true);
    input("gamepad", {profileMapped: true, event: {type: 1, code: 0x130, value: 1}});
    pad(0x131, true);
    pad(0x131, false);
    controls.release();
    assert.deepStrictEqual(commands.splice(0), ["keydown --delay 0 z", "keydown --delay 0 x", "keydown --delay 0 a",
        "keyup --delay 0 a", "keyup --delay 0 z", "keyup --delay 0 x"]);
    pad(3, 128, 3);
    pad(3, -128, 3);
    pad(3, 0, 3);
    assert.deepStrictEqual(commands.splice(0), ["keydown --delay 0 j", "keyup --delay 0 j",
        "keydown --delay 0 l", "keyup --delay 0 l"]);
    controls.close();
    for (const system of ["browser", "media", "scummvm", "undertale", "pc", "dos"]) {
        controls = open(system);
        checkKeys([37, 74, 49], ["Left", "j", "1"]);
        controls.close();
    }
    controls = open("snes");
    const fourth = shadowPadKeys("snes")[3];
    const guest = (code, type, value) => input("gamepad", {controllerNum: 3, event: {code, type, value}});
    pad(0, 128, 3);
    guest(0, 3, 128);
    guest(0x223, 1, 1);
    guest(0, 3, -128);
    controls.release(3);
    pad(0, 0, 3);
    assert.deepStrictEqual(commands.splice(0), ["keydown --delay 0 Right", "keydown --delay 0 " + inputNames[fourth.Right],
        "keydown --delay 0 " + inputNames[fourth.Left], "keyup --delay 0 " + inputNames[fourth.Right],
        "keyup --delay 0 " + inputNames[fourth.Left], "keyup --delay 0 Right"]);
    controls.close();
    for (const system of ["gba", "nds", "3ds", "psp", "browser", "media", "scummvm", "undertale"]) {
        controls = open(system);
        input("gamepad", {controllerNum: 1, event: {type: 1, code: 0x130, value: 1}});
        key(66, true);
        key(66, false);
        controls.close();
        assert.deepStrictEqual(commands.splice(0), ["keydown --delay 0 b", "keyup --delay 0 b"]);
    }
    assert.deepStrictEqual(commands, []);
    controls = open("ps2");
    pad(0x13e, 1);
    pad(0x13e, 0);
    key(187, true);
    key(187, false);
    controls.close();
    assert.deepStrictEqual(commands.splice(0), ["keydown --delay 0 e", "keyup --delay 0 e",
        "keydown --delay 0 equal", "keyup --delay 0 equal"]);
    controls = open("ngc");
    pad(0, -128, 3);
    pad(0, 128, 3);
    pad(4, -110, 3);
    controls.close();
    assert.deepStrictEqual(commands.splice(0), ["keydown --delay 0 j", "keyup --delay 0 j",
        "keydown --delay 0 l", "keydown --delay 0 t", "keyup --delay 0 l", "keyup --delay 0 t"]);
    controls = open("browser");
    pad(0x130, 1);
    controls.close();
    controls = open("media");
    pad(0x13b, 1);
    controls.close();
    assert.deepStrictEqual(commands, ["mousedown 1", "mouseup 1", "keydown --delay 0 space", "keyup --delay 0 space"]);

    // Both sticks can move independently. A slow page must never accumulate
    // more scroll calls, and Home or Quit must stop both sticks.
    const wait = () => new Promise(resolve => setTimeout(resolve, 60));
    commands.length = 0;
    for (const system of ["pc", "dos", "scummvm", "undertale"]) {
        controls = open(system);
        const before = homes;
        key(27, true);
        key(27, true);
        key(27, false);
        assert.strictEqual(homes, before, "a held Escape belongs to the game");
        key(27, true);
        key(27, false);
        assert.strictEqual(homes, before + 1);
        assert.deepStrictEqual(commands.splice(0), ["keydown --delay 0 Escape", "keyup --delay 0 Escape"]);
        if (system === "pc" || system === "dos") {
            pad(0, 128, 3);
            await wait();
            pad(0, 0, 3);
            assert(commands.length && commands.splice(0).every(line => line === "mousemove_relative -- 18 0"));
            for (const code of [0x130, 0x131, 0x13b, 0x220]) {
                pad(code, 1);
                pad(code, 0);
            }
            assert.deepStrictEqual(commands.splice(0), ["mousedown 1", "mouseup 1", "mousedown 3", "mouseup 3",
                "keydown --delay 0 Return", "keyup --delay 0 Return", "keydown --delay 0 Up", "keyup --delay 0 Up"]);
        }
        controls.close();
    }
    controls = open("scummvm");
    pad(0, 128, 3);
    await wait();
    pad(0, 0, 3);
    assert(commands.length && commands.splice(0).every(line => line === "mousemove_relative -- 18 0"));
    pad(0x130, 1);
    pad(0x130, 0);
    pad(0x13a, 1);
    pad(0x13a, 0);
    pad(0x136, 1);
    pad(0x136, 0);
    pad(0x137, 1);
    pad(0x137, 0);
    pad(0x13b, 1);
    controls.close();
    assert.deepStrictEqual(commands.splice(0), ["mousedown 1", "mouseup 1", "keydown --delay 0 Escape",
        "keyup --delay 0 Escape", "keydown --delay 0 l", "keyup --delay 0 l", "keydown --delay 0 s",
        "keyup --delay 0 s", "keydown --delay 0 F5", "keyup --delay 0 F5"]);
    controls = open("undertale");
    pad(0, -128, 3);
    pad(0x130, 1);
    pad(0x131, 1);
    pad(0x133, 1);
    controls.close();
    assert.deepStrictEqual(commands.splice(0), ["keydown --delay 0 Left", "keydown --delay 0 z", "keydown --delay 0 x",
        "keydown --delay 0 c", "keyup --delay 0 Left", "keyup --delay 0 z", "keyup --delay 0 x", "keyup --delay 0 c"]);
    const scrolls = [];
    let finish;
    const busy = new Promise(resolve => { finish = resolve; });
    controls = createShadowControls({system: "browser", env, spawn,
        onScroll(x, y) { scrolls.push([x, y]); return busy; }});
    try {
        pad(0, 128, 3);
        pad(3, -128, 3);
        pad(4, 64, 3);
        await wait();
        assert.deepStrictEqual(scrolls.splice(0), [[-25, 5]]);
        assert(commands.length && commands.splice(0).every(line => line === "mousemove_relative -- 18 0"));
        finish();
        pad(0, 0, 3);
        pad(3, 0, 3);
        pad(4, -128, 3);
        await wait();
        assert(scrolls.length && scrolls.splice(0).every(([x, y]) => !x && y === -25));
        assert.deepStrictEqual(commands, []);
        pad(4, 10, 3);
        await wait();
        assert.deepStrictEqual(scrolls, []);
        pad(0, -128, 3);
        pad(3, 128, 3);
        controls.release();
        await wait();
        assert.deepStrictEqual([commands, scrolls], [[], []]);
        pad(1, -128, 3);
        pad(4, 128, 3);
    } finally {
        controls.close();
    }
    await wait();
    assert.deepStrictEqual([commands, scrolls], [[], []]);
}

async function workerPorts() {
    // Exercise the worker's IPC handler and real key tracking without a TV,
    // emulator, or external display. One WebRTC viewer can own several pads.
    const worker = require.resolve("../src/lib/shadow-worker");
    const streams = [], errors = [], events = [];
    const pads = shadowPadKeys("snes");
    const bindings = createShadowBindings({system: "snes", send: (key, down) =>
        events.push([pads.findIndex(pad => pad.A === key), down])});
    const handle = vm.runInNewContext((await fs.readFile(worker, "utf8")) +
        "\ncontrols = bindings; desktop = display; handle;", {
        require: require("module").createRequire(worker), setTimeout,
        process: Object.assign(new EventEmitter(), {connected: true, send: message => errors.push(message)}),
        bindings, display: {
            async watch(player = 0) { streams.push(["open", player]); },
            async unwatch(player) { streams.push(["close", player]); },
            async signal() { throw new Error("Invalid answer"); }
        }
    });
    const action = (type, data) => handle({type, data});
    const press = controllerNum => action("input", {path: "/screencast/gamepad",
        body: {controllerNum, event: {type: 1, code: 0x130, value: 1}}});
    const guest = {player: 2, generation: 1};
    await action("watch", {players: [0, 1]});
    await action("watch", guest);
    for (const port of [0, 1, 2, 3]) await press(port);
    assert.deepStrictEqual(events.splice(0), [[0, true], [1, true], [2, true]]);
    await action("controllers", {...guest, players: [2, 3]});
    await press(3);
    assert.deepStrictEqual(events.splice(0), [[3, true]]);
    assert.deepStrictEqual(streams.splice(0), [["open", 0], ["open", 2]]);
    await action("unwatch", guest);
    await press(3);
    assert.deepStrictEqual(events.splice(0), [[2, false], [3, false]]);
    assert.deepStrictEqual(streams.splice(0), [["close", 2]]);

    const replacement = {player: 2, generation: 2, players: [2, 3]};
    await action("watch", replacement);
    await press(2);
    await press(3);
    await action("controllers", {...guest, players: [2]});
    await action("unwatch", guest);
    assert.deepStrictEqual(events.splice(0), [[2, true], [3, true]]);
    await action("signal", replacement);
    assert.strictEqual(errors[0].type, "peer-error");
    await press(3);
    assert.deepStrictEqual(events.splice(0), [[2, false], [3, false]]);
    assert.deepStrictEqual(streams.splice(0), [["open", 2], ["close", 2]]);

    // Assign the two free slots locally, then hand the game off. No pad
    // leaks into the resumed game until that viewer claims its ports.
    await action("controllers", {players: [0, 1, 2, 3]});
    await press(2);
    await press(3);
    await action("home");
    assert.deepStrictEqual(events.splice(0), [[2, true], [3, true], [0, false], [1, false], [2, false], [3, false]]);
    await action("watch");
    await press(1);
    await press(0);
    assert.deepStrictEqual(events.splice(0), [[0, true]]);
    bindings.close();
}

profiles().then(inputs).then(workerPorts).catch(err => {
    console.error(err);
    process.exitCode = 1;
});
