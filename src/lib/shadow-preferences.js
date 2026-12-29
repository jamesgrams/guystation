"use strict";

const fs = require("fs").promises;
const path = require("path");
const {readBlastemConfig, readEzNativeIni} = require("./ez-config-files");

// A Shadow profile is a snapshot. Only copy named preferences, never raw
// sections containing paths, plugins, hotkeys, window positions or devices.
const scalar = /^(?:true|false|enabled|disabled|on|off|0x[\da-f]{1,8}|[+-]?\d{1,10}(?:\.\d{1,12})?)$/i;
const namedValues = {
    "Display.Filter": /^(?!plugin$)[\w-]{1,32}$/i,
    "Display.IFB": /^(none|smart|motionblur)$/i,
    "Display.ColorCorrectionProfile": /^[\w-]{1,32}$/,
    "video.aspect": /^(?:\d+:\d+|stretch)$/i,
    "video.scaling": /^(?:linear|nearest)$/i,
    "system.default_region": /^[JEU]$/,
    "GSWindow.AspectRatio": /^(?:4:3|16:9|Stretch)$/i
};

function inheritSettings(target, source, groups) {
    for (const [group, keys] of Object.entries(groups)) {
        const original = group ? source[group] : source;
        if (!original) continue;
        for (const key of keys.split(" ")) {
            if (typeof original[key] !== "string") continue;
            // Snes9x writes inline comments after many values.
            const value = original[key].replace(/\s+[#;].*$/, "").trim();
            const named = namedValues[group + "." + key];
            if (!scalar.test(value) && !(named && named.test(value))) continue;
            if (group && !target[group]) target[group] = {};
            const fields = group ? target[group] : target;
            if (fields[key] === undefined) fields[key] = value;
        }
    }
    return target;
}

const preferences = {
    gba: {
        Sound: "Volume GBAFiltering GBAInterpolation GBDeclicking GBEcho GBEnableEffects GBStereo GBSurround",
        Display: "Bilinear Filter IFB Stretch SDLPixelArt ColorCorrectionProfile",
        GB: "ColorOption LCDFilter ColorizerHack",
        GBA: "LCDFilter",
        preferences: "autoFrameSkip frameSkip borderAutomatic borderOn gbPaletteOption showSpeed showSpeedTransparent"
    },
    snes: {
        Sound: "MuteSoundDuringTurbo",
        Display: "AspectRatio BilinearFilter HiresEffect MaintainAspectRatio ScaleToFit ScanlineFilterIntensity ShowOverscanArea SoftwareScaleFilter",
        NTSC: "Artifacts Bleed Brightness Contrast Fringing Gamma Hue MergeFields Resolution Saturation ScanlineIntensity Sharpness",
        Emulation: "BlockInvalidVRAMAccess DisplayFrameRate DisplayIndicators DisplayPressedKeys DisplayTime EmulateTransparency",
        Hacks: "EchoBufferHack OverclockCPU RemoveSpriteLimit SuperFXClockMultiplier"
    },
    nes: {
        "": "SDL.AspectSelect SDL.AutoDetectPAL SDL.ClipSides SDL.DisableSpriteLimit SDL.ForceAspect SDL.ForceGrayScale SDL.Hue SDL.KeepRatio SDL.NewPPU SDL.NTSCpalette SDL.PAL SDL.ShowFPS SDL.SpecialFilter SDL.Tint " +
            "SDL.Sound.Volume SDL.Sound.NoiseVolume SDL.Sound.PCMVolume SDL.Sound.Square1Volume SDL.Sound.Square2Volume SDL.Sound.TriangleVolume"
    },
    n64: {
        Core: "Version OnScreenDisplay DisableExtraMem CountPerOp CountPerOpDenomPot RandomizeInterrupt SiDmaDuration",
        "Video-Glide64mk2": "aspect filtering fog wrpAnisotropic wrpAntiAliasing show_fps",
        "Video-GLideN64": "configVersion AspectRatio UseNativeResolutionFactor MultiSampling FXAA bilinearMode anisotropy EnableLOD EnableHWLighting EnableDitheringPattern EnableHalosRemoval",
        "Video-Rice": "Version AccurateTextureMapping EnableHacks FullTMEMEmulation InN64Resolution"
    },
    sg: {
        audio: "lowpass_cutoff",
        video: "aspect scaling scanlines",
        system: "default_region"
    },
    nds: {
        Audio: "Volume Interpolation",
        // DeSmuME's GTK configuration spells this option "AudoFrameskip".
        Config: "AudoFrameskip Frameskip 3DTextureDeposterization 3DTextureSmoothing 3DTextureUpscaling HighResolutionColorInterpolation FirmwareLanguage",
        View: "SwapScreens Rotation ScreenGap Filter SecondaryFilter",
        HudDisplay: "Fps FrameCounter LagCounter RTC"
    },
    "3ds": {
        Audio: "volume enable_audio_stretching",
        Layout: "layout_option swap_screen upright_screen large_screen_proportion filter_mode",
        Renderer: "resolution_factor texture_filter texture_sampling shaders_accurate_mul bg_red bg_green bg_blue",
        System: "is_new_3ds region_value"
    },
    psp: {
        Sound: "GlobalVolume AltSpeedVolume",
        Graphics: "InternalResolution TextureFiltering BufferFiltering AnisotropyLevel TexScalingLevel TexScalingType TexDeposterize SplineBezierQuality ShowFPSCounter FrameSkip FrameSkipType AutoFrameSkip",
        SystemParam: "Language ButtonPreference TimeFormat DateFormat"
    },
    ps2Graphics: {
        "": "AspectRatio MaxAnisotropy ShadeBoost ShadeBoost_Brightness ShadeBoost_Contrast ShadeBoost_Saturation TVShader aa1 filter fxaa interlace linear_present mipmap mipmap_hw"
    },
    ps2Audio: {
        MIXING: "FinalVolume Interpolation"
    },
    ps2Vm: {
        EmuCore: "EnablePatches EnableWideScreenPatches",
        "EmuCore/Speedhacks": "EECycleRate EECycleSkip fastCDVD IntcStat WaitLoop vuFlagHack vuThread",
        "EmuCore/Gamefixes": "VuAddSubHack VuClipFlagHack FpuCompareHack FpuMulHack FpuNegDivHack XgKickHack IPUWaitHack EETimingHack SkipMPEGHack OPHFlagHack DMABusyHack VIFFIFOHack VIF1StallHack GIFFIFOHack FMVinSoftwareHack GoemonTlbHack"
    }
};

async function readShadowPreferences(kind, sourceHome, relativeFile) {
    const groups = preferences[kind];
    if (!sourceHome || !groups) return {};
    // An absent or unreadable desktop profile must not prevent a fresh launch.
    const text = await fs.readFile(path.join(sourceHome, relativeFile), "utf8").catch(() => "");
    if (!text) return {};
    let original;
    if (kind === "sg") {
        try { original = readBlastemConfig(text).values; }
        catch (_) { return {}; } // Keep the bundled defaults if the edited file is malformed.
    } else original = readEzNativeIni(text, !!groups[""], "=").values;
    const selected = inheritSettings({}, original, groups);
    if (kind === "3ds") {
        // Shadow captures one window. Citra's Separate Windows mode loses the touch screen.
        if (selected.Layout && !/^[0-35-7]$/.test(selected.Layout.layout_option)) delete selected.Layout.layout_option;
        for (const [group, fields] of Object.entries(selected)) {
            for (const key of Object.keys(fields)) {
                if (original[group][key + "\\default"] === "true") delete fields[key];
                else fields[key + "\\default"] = "false";
            }
        }
    }
    return selected;
}

module.exports = {inheritSettings, readShadowPreferences};
