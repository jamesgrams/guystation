const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ini = require("ini");
const ezConfigFiles = require("../src/lib/ez-config-files");

const systems = ["3ds", "gba", "n64", "nds", "nes", "ngc", "ps1", "ps2", "psp", "sg", "snes", "wii"];
const systemsDict = {};
const files = new Map();
for( const system of systems ) {
    const metadata = require("../systems/" + system + "/metadata.json");
    systemsDict[system] = metadata;
    for( const file of metadata.config.files ) files.set(file, "");
}

// Exercise the server's real writer and emulator metadata with an in-memory
// filesystem. Starting the desktop server would also start native input hooks.
const source = fs.readFileSync(path.join(__dirname, "../src/index.js"), "utf8");
const server = vm.createContext({
    fsExtra: {
        exists: name => files.has(name),
        readFile: name => files.get(name),
        writeFile: (name, data) => files.set(name, data)
    },
    systemsDict, path, ini, MENU: "menu", OBJECT_TYPE: "object", isBrowserOrClone: () => false,
    ...require("../src/lib/ez-bindings"), ...ezConfigFiles
});
const constants = source.slice(source.indexOf("const CONFIG_JOINER ="), source.indexOf("const WATCH_FOLDERS_INTERVAL ="));
vm.runInContext(constants, server);
for( const system of systems ) server["SYSTEM_" + system.toUpperCase()] = system;
for( const name of ["setControls", "translateButton", "correctJoystickDevice"] ) {
    const fn = source.match(new RegExp("^(?:async )?function " + name + "\\([^]*?^\\}", "m"));
    vm.runInContext(fn[0], server);
}

const key = button => ({ type: "key", button });
const button = number => ({ type: "button", button: number });
const config = system => systemsDict[system].config.files[0];
async function apply(system, values, player = 0) {
    assert.strictEqual(await server.setControls([system], values, player), false);
}

async function run() {
    const profile = { A: [key(65)], B: [key(66)], "Axis X-": [key(37)], "Axis X+": [key(39)], Screenshot: [key(74)] };
    for( const system of systems ) {
        const originals = system === "sg" ? "# Retain Genesis settings\r\nvideo {\r\n aspect 4:3\r\n}\r\n"
            : "# Keep this comment\r\nSaveDir = /tmp/Last, First #1\r\n";
        for( const file of systemsDict[system].config.files ) files.set(file, originals);
        const contents = () => systemsDict[system].config.files.map(file => files.get(file));
        await apply(system, profile);
        const first = contents();
        assert(first.some(text => text !== originals), system);
        assert(first.every(text => text.includes(originals)), system + " rewrote unrelated settings");
        await apply(system, profile);
        assert.deepStrictEqual(contents(), first, system + " changed files on reapply");
    }

    // Configure nonconsecutive ports first so one player's bindings cannot
    // accidentally satisfy an assertion about a different player.
    for( const player of [3, 1, 0, 2] ) {
        for( const system of systems ) await apply(system, { A: [key(65 + player)] }, player);
    }
    const read = system => ini.parse(files.get(config(system)));
    for( let player = 0; player < 4; player++ ) {
        const lower = String.fromCharCode(97 + player);
        const upper = lower.toUpperCase();
        assert.strictEqual(read("n64")["Input-SDL-Control" + (player + 1)]["A Button"], "key(" + (97 + player) + ")");
        assert.strictEqual(read("nes")["SDL.Input.GamePad." + player + "A"], String(97 + player));
        assert.strictEqual(read("ngc")["GCPad" + (player + 1)]["Buttons/A"], upper);
        if( player < 2 ) assert.strictEqual(read("ps1")["PAD" + (player + 1)].Circle, (97 + player) + ",0,0");
        else assert.strictEqual(read("ps1")["PAD" + (player + 1)], undefined);
        assert.strictEqual(read("ps2")["PAD " + player + ":KEYSYM 0x" + (97 + player).toString(16)], player < 2 ? "5" : undefined);
        assert(files.get(config("sg")).includes(lower + " gamepads." + (player + 1) + ".a"));
        assert.strictEqual(read("snes")["Joypad " + player].A, "Keyboard " + lower);
        assert.strictEqual(read("wii")["Wiimote" + (player + 1)]["Classic/Buttons/A"], upper);
    }
    for( const system of ["3ds", "gba", "nds", "psp"] ) {
        const before = files.get(config(system));
        await apply(system, { A: [key(90)] }, 3);
        assert.strictEqual(files.get(config(system)), before, system + " changed player one's profile");
    }

    const ps1Keyboard = {};
    for( const name of Object.keys(systemsDict.ps1.config.controls) ) ps1Keyboard[name] = [];
    ps1Keyboard.Screenshot = [key(74)];
    await apply("ps1", ps1Keyboard);
    await apply("ps1", { A: [button(0), key(65)], Screenshot: [] }, 1);
    assert.strictEqual(read("ps1").PAD1.DevNum, "-1");
    assert.strictEqual(read("ps1").PAD2.DevNum, "0");
    assert.strictEqual(read("ps1").PAD2.Circle, "97,3,0");
    assert.strictEqual(read("ps1").EMU.EMU_SCREENSHOT, "106,0,0");
    await apply("ps1", { "Axis Y-": [{type: "axis", button: "1-"}] });
    assert.strictEqual(read("ps1").PAD1.LeftAnalogYM, "0,1,-2");
    assert.strictEqual(read("ps1").PAD1.Type, "7");
    assert.strictEqual(read("ps1").PAD1.DevNum, "0");
    assert.strictEqual(read("ps1").PAD2.DevNum, "1");

    // BlastEm rewrites its configuration at launch. Its native writer cannot
    // serialize the empty controller blocks generated by older profiles.
    const genesis = "bindings {\n keys {\n  s ui.screenshot\n }\n pads {\n  0 {\n   buttons {\n    # Player one\n   }\n   axes {\n   }\n  }\n }\n}\n";
    files.set(config("sg"), genesis);
    await apply("sg", { Screenshot: [key(74)] });
    assert(files.get(config("sg")).includes("j ui.screenshot"));
    assert(files.get(config("sg")).includes("# Player one"));
    assert(!files.get(config("sg")).includes("pads {"));
    await apply("sg", { B: [button(0)] });
    assert(files.get(config("sg")).includes("0 gamepads.n.b"));
    await apply("sg", { B: [] });
    assert(!files.get(config("sg")).includes("pads {"));

    files.set(config("ps2"), "options = 0\nPAD 0:KEYSYM 0x61 = 5\nSDL2 = mapping-one\nSDL2 = mapping-two\nPAD 2:KEYSYM 0x63 = 7\n");
    await apply("ps2", { B: [key(66)] }, 1);
    const onepad = files.get(config("ps2"));
    assert.strictEqual(onepad, "options = 0\nPAD 0:KEYSYM 0x61 = 5\nPAD 1:KEYSYM 0x62 = 6\nSDL2 = mapping-one\nSDL2 = mapping-two\n");
    systemsDict.ps2.config.controllers.push("PAD 2", "PAD 3"); // legacy installation
    await apply("ps2", { A: [key(90)] }, 3);
    assert.strictEqual(files.get(config("ps2")), onepad);

    const nativeCitra = '[UI]\ngamedir="/tmp/Last, First"\n[Controls]\nprofile=1\nprofiles\\size=2\nprofiles\\1\\name="Last, First"\n';
    files.set(config("3ds"), nativeCitra);
    await apply("3ds", { A: [key(65)] });
    assert(files.get(config("3ds")).startsWith(nativeCitra));
    assert(files.get(config("3ds")).includes('profiles\\2\\button_a="code:65,engine:keyboard"'));

    await apply("3ds", { A: [], Screenshot: [], "Axis Y-": [], "Axis Y+": [], "Axis X-": [], "Axis X+": [] });
    const cleared = ezConfigFiles.readEzNativeIni(files.get(config("3ds")), false, "=").values;
    assert.strictEqual(cleared.Controls["profiles\\2\\button_a"], "[empty]");
    assert.strictEqual(cleared.Controls["profiles\\2\\circle_pad"], "[empty]");
    assert.strictEqual(cleared.UI["Shortcuts\\Main%20Window\\Capture%20Screenshot\\KeySeq"], "");

    const nativeGba = "[General]\nBatteryDir=/tmp/Saves #1\n[Joypad/1]\nB=;\nSelect='\n[Keyboard]\nPause=Ctrl+P,;\n";
    files.set(config("gba"), nativeGba);
    await apply("gba", { A: [key(65)] });
    assert.strictEqual(files.get(config("gba")), nativeGba.replace("[Keyboard]", "A=A\n[Keyboard]"));
    await apply("gba", { A: [186, 188, 220, 187, 219, 222].map(key) });
    await apply("gba", { Start: [key(13)] });
    assert(files.get(config("gba")).includes("A=59:0,44:0,92:0,61:0,91:0,39:0\n"));
    assert(files.get(config("gba")).includes("Pause=Ctrl+P\n"));

    files.set(config("nes"), "SDL.Input.GamePad.0DeviceType = Joystick\nSDL.Input.GamePad.0DeviceNum = 3\n");
    for( const keys of [[key(74)], []] ) {
        await apply("nes", { Screenshot: keys });
        const result = ini.parse(files.get(config("nes")));
        assert.strictEqual(result["SDL.Input.GamePad.0DeviceNum"], "3");
        assert.strictEqual(result["SDL.Hotkeys.Screenshot"], keys.length ? "106" : undefined);
    }

    for( const bom of ["", "\uFEFF"] ) {
        files.set(config("psp"), bom + "[ControlMapping]\nCircle = 1-29\n[Unrelated]\nVolume = 77\n");
        await apply("psp", { A: [key(66)] });
        const saved = files.get(config("psp"));
        assert.strictEqual(saved.startsWith("\uFEFF"), !!bom);
        const result = ini.parse(saved.slice(bom.length));
        assert.strictEqual(result.ControlMapping.Circle, "1-30");
        assert.strictEqual(result.Unrelated.Volume, "77");
    }

    files.set(config("nds"), "[KEYS]\nA=97\nB=98\n[JOYKEYS]\nA=9\nB=10\n");
    for( const [inputs, keyboard, joystick] of [
        [[key(67)], "99", "65535"], [[button(4)], "0", "516"],
        [[button(3), key(66)], "98", "515"], [[], "0", "65535"],
        [[{ type: "axis", button: "0-" }], "0", "0"]
    ] ) {
        await apply("nds", { A: inputs });
        const result = ini.parse(files.get(config("nds")));
        assert.strictEqual(result.KEYS.A, keyboard);
        assert.strictEqual(result.JOYKEYS.A, joystick);
        assert.strictEqual(result.KEYS.B, "98");
        assert.strictEqual(result.JOYKEYS.B, "10");
        assert.strictEqual(Object.keys(result.KEYS).length, 15);
        assert.strictEqual(Object.keys(result.JOYKEYS).length, 15);
        assert.strictEqual(result.KEYS.Lid, "65288");
    }

    const ports = systemsDict.n64.config.controllers;
    for( const [first, second] of [[2, 5], [0, 1]] ) {
        files.set(config("n64"), ini.stringify({
            [ports[0]]: { mode: 0, device: first, plugged: true, "A Button": "button(0)", "X Axis": "hat(0 Left Right)" },
            [ports[1]]: { mode: 0, device: second, plugged: true, "A Button": "button(1)" }
        }));
        const ids = () => ports.slice(0, 2).map(name => Number(ini.parse(files.get(config("n64")))[name].device));
        await apply("n64", { "Axis X-": [key(65)] });
        assert.deepStrictEqual(ids(), [first, second]);
        assert.strictEqual(ini.parse(files.get(config("n64")))[ports[0]]["X Axis"], "key(97,0) hat(0 None Right)");
        await apply("n64", { "Axis X+": [], A: [key(66)] });
        assert.deepStrictEqual(ids(), [-1, second === 1 ? 0 : second]);
        await apply("n64", { A: [button(0)] });
        assert.deepStrictEqual(ids(), [0, second]);
    }
}

// Exercise the real file overlay on copies of all twelve native configurations.
// Defaults must survive manual edits, spontaneous exits and a station restart.
async function gameOverrides() {
    const disk = require("fs-extra");
    const {createGameEz} = require("../src/lib/game-ez");
    const dir = await disk.mkdtemp(path.join(require("os").tmpdir(), "guystation-game-ez-"));
    const journal = path.join(dir, "restore.json");
    const make = () => createGameEz({journal, configFor: system => systemsDict[system].config, setControls: server.setControls});
    const ez = make();
    try {
        for( const system of systems ) {
            const metadata = systemsDict[system];
            const paths = metadata.config.files.map(file => path.join(dir, path.basename(file)));
            systemsDict[system] = {...metadata, config: {...metadata.config, files: paths}};
            const original = system === "sg" ? "video {\n size 2\n}\n" : "# keep comment\n";
            for( const file of paths ) await disk.writeFile(file, original);
            await ez.defaults(io => server.setControls([system], {A: [key(65)]}, 0, false, false, io));
            const read = () => paths.map(file => disk.readFileSync(file, "utf8"));
            const before = read();
            const restore = await ez.apply(system, [{values: {A: [key(66)]}}]);
            assert.notDeepStrictEqual(read(), before, system);
            await restore();
            assert.deepStrictEqual(read(), before, system + " leaked its game override");
            assert.strictEqual(await disk.pathExists(journal), false);
        }
        const read = () => ini.parse(disk.readFileSync(config("wii"), "utf8"));
        const restore = await ez.apply("wii", [{extension: "None"}, {extension: "Nunchuk"}]);
        assert.strictEqual(read().Wiimote1.Extension, "None");
        assert.strictEqual(read().Wiimote2.Extension, "Nunchuk");
        assert.strictEqual(read().Wiimote1["Classic/Buttons/A"], "A");
        // Existing autoload writes before the old session quits. Update the
        // saved baseline without changing the running game's settings.
        await ez.defaults(io => server.setControls(["wii"], {A: [key(67)]}, 0, false, false, io));
        assert.strictEqual(read().Wiimote1.Extension, "None");
        await disk.appendFile(config("wii"), "[Unrelated]\nVolume = 63\n");
        await restore();
        assert.strictEqual(read().Wiimote1["Classic/Buttons/A"], "C");
        assert.strictEqual(read().Wiimote1.Extension, "Classic");
        assert.strictEqual(read().Unrelated.Volume, "63");
        const next = await ez.apply("wii", [{extension: "Nunchuk", values: {A: [key(68)]}}]);
        await restore(); // A late exit from a previous emulator cannot undo its successor.
        assert.strictEqual(read().Wiimote1.Extension, "Nunchuk");
        assert.strictEqual(read().Wiimote1["Buttons/A"], "D");
        assert(next);
        await make().recover();
        assert.strictEqual(read().Wiimote1.Extension, "Classic");
        assert.strictEqual(read().Wiimote1["Classic/Buttons/A"], "C");
        assert.strictEqual(await disk.pathExists(journal), false);
    } finally {
        await disk.remove(dir);
    }
}

run().then(gameOverrides).catch(error => { console.error(error); process.exitCode = 1; });
