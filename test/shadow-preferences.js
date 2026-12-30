"use strict";

const assert = require("assert");
const fs = require("fs-extra");
const os = require("os");
const path = require("path");
const {prepareShadowControls} = require("../src/lib/shadow-controls");
const {inheritSettings, readShadowPreferences} = require("../src/lib/shadow-preferences");
const {readEzNativeIni, readBlastemConfig} = require("../src/lib/ez-config-files");

async function test() {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "gs-shadow-preferences-"));
    const sourceHome = path.join(root, "station"), home = path.join(root, "shadow"), save = path.join(root, "save");
    const files = {
        ".config/visualboyadvance-m/vbam.ini": "[Display]\nFilter=hq4x\nFilterPlugin=/old/plugin\nRenderMethod=vulkan\n[GB]\nLCDFilter=1\n[General]\nBatteryDir=/old/save\n[Joypad/1]\nA=999\n",
        ".config/snes9x/snes9x.conf": "[Display]\nAspectRatio = 2  # 4:3\nHardwareAcceleration=vulkan\n[Emulation]\nDisplayFrameRate=true\nSaveSRAMEveryNSeconds=60\n[Sound]\nInputRate=90000\n",
        ".fceux/fceux.cfg": "SDL.ClipSides = 1\nSDL.DisableSpriteLimit = 0\nSDL.Input.GamePad.0DeviceType = Joystick\n",
        ".config/fceux-guystation/fceux.cfg": "SDL.DisableSpriteLimit = 1\nSDL.FourScore = 0\nSDL.Hotkeys.IncreaseSpeed = 61\n",
        ".config/mupen64plus/mupen64plus.cfg": "[Core]\nVersion=1.010000\nSaveSRAMPath=/old/save\n[Video-General]\nScreenWidth=640\n[Video-GLideN64]\nconfigVersion=29\nAspectRatio=2\n[Input-SDL-Control1]\ndevice=5\n",
        ".config/desmume/config.cfg": "[Window]\nFullscreen=false\n[View]\nFilter=4\nSwapScreens=true\n[Config]\nScreenshotKey=Escape\nFirmwareLanguage=2\n",
        ".config/blastem/blastem.cfg": "video {\n scaling nearest\n aspect 16:9\n fragment_shader /old/plugin\n width 1280\n}\nbindings {\n keys {\n  x ui.exit\n }\n}\n",
        ".config/citra-emu/qt-config.ini": "[Layout]\nlayout_option=2\nlayout_option\\default=false\n[Renderer]\nresolution_factor=3\ngraphics_api=2\ntexture_filter=2\ntexture_filter\\default=true\n[Data%20Storage]\nsdmc_directory=/old/save\n[Controls]\nprofile=6\n",
        ".config/ppsspp/PSP/SYSTEM/ppsspp.ini": "[General]\nCurrentDirectory=/old/save\n[Graphics]\nTextureFiltering=3\nInternalResolution=2\nGraphicsBackend=3 (VULKAN)\n[Sound]\nAudioBufferSize=300\nGlobalVolume=7\nAudioDevice=TV\n[SystemParam]\nLanguage=2\nMacAddress=01:02:03:04:05:06\n",
        ".pcsxr/pcsxr.cfg": "Bios = HLE\nSpuIrq = 0\nWidescreen = 1\nMcd1 = /old/save\nGpu = /old/plugin\n",
        "pcsx2/bin/inis/PCSX2_ui.ini": "[Filenames]\nBIOS=test.bin\n[GSWindow]\nAspectRatio=16:9\nDefaultToFullscreen=disabled\n[Folders]\nMemoryCards=/old/save\n",
        "pcsx2/bin/inis/GSdx.ini": "Renderer = 1\ninterlace = 2\ncapture_out_dir = /old/capture\n",
        "pcsx2/bin/inis/spu2-x.ini": "[OUTPUT]\nOutput_Module=TV\n[MIXING]\nFinalVolume=74\n",
        "pcsx2/bin/inis/PCSX2_vm.ini": "[EmuCore]\nEnableWideScreenPatches=enabled\nHostFs=enabled\n[EmuCore/Speedhacks]\nvuThread=enabled\n"
    };
    try {
        for (const [file, text] of Object.entries(files)) await fs.outputFile(path.join(sourceHome, file), text);
        await fs.outputFile(path.join(sourceHome, "pcsx2/bin/bios/test.bin"), "test");
        await fs.ensureDir(save);
        await fs.writeFile(path.join(root, "default.cfg"), "video {\n scaling linear\n width 640\n}\n");
        const title = path.join(home, ".local/share/citra-emu/sdmc/Nintendo 3DS", "0".repeat(32), "0".repeat(32),
            "title/00040000/1234abcd/data/00000001");
        await fs.writeFile(path.join(root, "citra"), '#!/bin/sh\necho "$TEST_TITLE"\n', {mode: 0o700});
        for (const system of ["gba", "snes", "nes", "sg", "n64", "nds", "3ds", "psp", "ps1", "ps2"]) {
            const metadata = {...require("../systems/" + system + "/metadata.json"), command: path.join(root, system)};
            await prepareShadowControls({system, home, sourceHome, save, metadata, rom: "fake", env: {HOME: home, TEST_TITLE: title}});
        }
        function read(file, flat = false) {
            const text = fs.readFileSync(path.join(home, file), "utf8");
            assert(!text.includes("/old/"), file + " imported a desktop path");
            return readEzNativeIni(text, flat, "=").values;
        }
        for (const [file, text] of Object.entries(files)) assert.strictEqual(await fs.readFile(path.join(sourceHome, file), "utf8"), text);
        const gba = read(".config/visualboyadvance-m/vbam.ini");
        assert.strictEqual(gba.Display.Filter, "hq4x");
        assert.strictEqual(gba.Display.RenderMethod, undefined);
        assert.strictEqual(gba.GB.LCDFilter, "1");
        const snes = read(".config/snes9x/snes9x.conf");
        assert.strictEqual(snes.Display.AspectRatio, "2");
        assert.strictEqual(snes.Emulation.DisplayFrameRate, "true");
        assert.strictEqual(snes.Emulation.SaveSRAMEveryNSeconds, "2");
        assert.strictEqual(snes.Sound.InputRate, "31950");
        const nes = read(".config/fceux-guystation/fceux.cfg", true);
        assert.strictEqual(nes["SDL.ClipSides"], "1");
        assert.strictEqual(nes["SDL.DisableSpriteLimit"], "1");
        assert.strictEqual(nes["SDL.FourScore"], "1");
        assert.strictEqual(nes["SDL.Hotkeys.IncreaseSpeed"], "");
        assert.strictEqual(read(".fceux/fceux.cfg", true)["SDL.Input.GamePad.0DeviceType"], "Keyboard");
        const n64 = read(".config/mupen64plus/mupen64plus.cfg");
        assert.strictEqual(n64["Video-GLideN64"].AspectRatio, "2");
        assert.strictEqual(n64["Video-General"].ScreenWidth, "1280");
        assert.strictEqual(n64["Input-SDL-Control1"].device, "-1");
        const ds = read(".config/desmume/config.cfg");
        assert.strictEqual(ds.View.Filter, "4");
        assert.strictEqual(ds.Window.Fullscreen, "true");
        assert.strictEqual(ds.Config.ScreenshotKey, "equal");
        const sg = readBlastemConfig(await fs.readFile(path.join(home, ".config/blastem/blastem.cfg"), "utf8")).values;
        assert.strictEqual(sg.video.scaling, "nearest");
        assert.strictEqual(sg.video.aspect, "16:9");
        assert.strictEqual(sg.video.width, "640");
        assert.strictEqual(sg.video.fragment_shader, undefined);
        const citra = read(".config/citra-emu/qt-config.ini");
        assert.strictEqual(citra.Renderer.resolution_factor, "3");
        assert.strictEqual(citra.Renderer["resolution_factor\\default"], "false");
        assert.strictEqual(citra.Renderer.texture_filter, undefined);
        assert.strictEqual(citra.Renderer.graphics_api, undefined);
        assert.strictEqual(citra.Layout.layout_option, "2");
        assert.strictEqual(citra.Controls.profile, "0");
        const psp = read(".config/ppsspp/PSP/SYSTEM/ppsspp.ini");
        assert.strictEqual(psp.Graphics.TextureFiltering, "3");
        assert.strictEqual(psp.Graphics.GraphicsBackend, "0 (OPENGL)");
        assert.strictEqual(psp.Sound.AudioBufferSize, "4096");
        assert.strictEqual(psp.Sound.GlobalVolume, "7");
        assert.strictEqual(psp.Sound.AudioDevice, undefined);
        assert.strictEqual(psp.SystemParam.MacAddress, undefined);
        const ps1 = read(".pcsxr/pcsxr.cfg", true);
        // PCSX-R's GetValue reads the first substring match, including partial keys.
        const cfg = await fs.readFile(path.join(home, ".pcsxr/pcsxr.cfg"), "utf8");
        const pcsxrValue = key => cfg.slice(cfg.indexOf(key) + key.length).replace(/^[ =]+/, "").split("\n")[0];
        assert.strictEqual(pcsxrValue("Spu"), "libDFSound.so");
        assert.strictEqual(pcsxrValue("SpuIrq"), "0");
        assert.strictEqual(pcsxrValue("Bios"), "HLE");
        assert.strictEqual(ps1.Widescreen, "1");
        assert.strictEqual(ps1.Mcd1, path.join(save, "card1.mcd"));
        const ps2 = read("pcsx2/bin/inis/PCSX2_ui.ini");
        assert.strictEqual(ps2.GSWindow.AspectRatio, "16:9");
        assert.strictEqual(ps2.GSWindow.DefaultToFullscreen, "enabled");
        const graphics = read("pcsx2/bin/inis/GSdx.ini", true);
        assert.strictEqual(graphics.interlace, "2");
        assert.strictEqual(graphics.Renderer, "13");
        const audio = read("pcsx2/bin/inis/spu2-x.ini");
        assert.strictEqual(audio.MIXING.FinalVolume, "74");
        assert.strictEqual(audio.OUTPUT.Output_Module, "SDLAudio");
        const vm = read("pcsx2/bin/inis/PCSX2_vm.ini");
        assert.strictEqual(vm.EmuCore.EnableWideScreenPatches, "enabled");
        assert.strictEqual(vm.EmuCore.HostFs, undefined);
        assert.strictEqual(vm["EmuCore/Speedhacks"].vuThread, "enabled");

        const guarded = inheritSettings({Video: {A: "False"}}, {Video: {A: "True", B: "0x20", C: "../bad", D: "1\nX=evil"}}, {Video: "A B C D"});
        assert.deepStrictEqual(guarded.Video, {A: "False", B: "0x20"});
        await fs.writeFile(path.join(root, "bad.cfg"), "video {\n aspect 16:9\n");
        assert.deepStrictEqual(await readShadowPreferences("sg", root, "bad.cfg"), {});
        await fs.writeFile(path.join(root, "double-window.ini"), "[Layout]\nlayout_option=4\n");
        assert.strictEqual((await readShadowPreferences("3ds", root, "double-window.ini")).Layout.layout_option, undefined);
    } finally {
        await fs.remove(root);
    }
}

test().then(() => console.log("Shadow emulator preference checks passed")).catch(error => {console.error(error); process.exitCode = 1;});
