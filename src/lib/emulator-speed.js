"use strict";

const {randomBytes} = require("crypto");
const fs = require("fs").promises;
const path = require("path");
const {promisify} = require("util");
const execFile = promisify(require("child_process").execFile);
const {readEzNativeIni, readBlastemConfig} = require("./ez-config-files");

// Keep the speed keys on the host. A browser can only request the next
// speed for the particular run it is watching, never provide a key name.
function createSpeedControl(plan, {env, shadow = false, focused, publish, holdKey, run = execFile}) {
    let generation, owner, resetTimer, index = 0;
    const viewers = new Map();
    let queue = Promise.resolve();
    const state = () => ({
        shadow, generation, available: !!generation, active: !!generation && index !== 0,
        label: !index ? "1×" : plan.speeds ? plan.speeds[index].label : plan.label
    });
    function enqueue(task) {
        queue = queue.then(task).catch(err => console.warn("Speed Up:", err.message));
        return queue;
    }
    function cancelReset() {
        clearTimeout(resetTimer);
        resetTimer = undefined;
    }
    function retryReset() {
        return enqueue(() => {
            if (resetTimer) return reset();
        });
    }
    async function reset() {
        cancelReset();
        await change(0);
        // Retry a missed focus check, never a failed toggle command which
        // may already have sent its key before reporting an error.
        if (generation && index) resetTimer = setTimeout(retryReset, 1000).unref();
    }
    async function change(next, id, valid) {
        if (next === index) return;
        // A held XTest key must always come up, even if its window has gone.
        // A fresh press, including a toggle back to normal, needs game focus.
        const release = plan.hold && !next;
        if (!release) {
            let active;
            try { active = await focused(); }
            catch (err) {
                // X11 may have no active window during a focus transition.
                if (valid) throw err;
            }
            if (!active) return;
        }
        if (valid && !valid()) return;
        if (plan.hold && holdKey) holdKey(plan.hold, !release);
        else {
            let args = plan.hold ? [release ? "keyup" : "keydown", "--delay", "0", plan.hold] :
                ["key", "--delay", "100", plan.toggle || plan.speeds[next].key];
            // DOSBox needs Alt only on the initial F12 press. Don't leave
            // the desktop modifier down while the user plays.
            if (plan.modifier && next) {
                args = ["keydown", plan.modifier, "keydown", plan.hold, "keyup", plan.modifier];
            }
            await run("xdotool", args, {env, timeout: 1500});
        }
        cancelReset();
        index = next;
        owner = next ? id : undefined;
        if (generation) publish(state());
    }
    return {
        state,
        start() {
            if (generation) return retryReset();
            generation = randomBytes(12).toString("hex");
            publish(state());
            // A lost window can prevent a toggle being restored at Home.
            if (index) return enqueue(reset);
        },
        tap(expected, id) {
            if (!generation || generation !== expected) return;
            // The same socket can start a fresh cast while its previous
            // presses are still queued or checking the active window.
            if (!viewers.has(id)) viewers.set(id, Symbol());
            const token = viewers.get(id);
            const valid = () => generation === expected && viewers.get(id) === token;
            return enqueue(() => {
                if (!valid()) return;
                return change((index + 1) % (plan.speeds ? plan.speeds.length : 2), id, valid);
            });
        },
        disconnect(id) {
            viewers.delete(id);
            return enqueue(() => {
                if (owner === id) return reset();
            });
        },
        stop() {
            if (!generation) return queue;
            generation = undefined;
            viewers.clear();
            cancelReset();
            publish(state());
            return enqueue(() => change(0));
        }
    };
}

// Citra's alternate speed belongs to the title. Don't swap a player's
// custom speed for the global limit and accidentally slow their game down.
async function citraSpeedAvailable(home, nandPath) {
    const title = /\/title\/([\da-f]{8})\/([\da-f]{8})\/data\//i.exec(nandPath);
    if (!title) return false;
    const file = path.join(home, ".config/citra-emu/custom", (title[1] + title[2]).toUpperCase() + ".ini");
    try {
        const text = await fs.readFile(file, "utf8");
        return !/^\s*frame_limit\\use_global\s*=\s*(false|0)\s*$/im.test(text);
    } catch (err) {
        return err.code === "ENOENT";
    }
}

function configureSpeed(system, text, shadow = false, secondary) {
    if (system === "dos" && !shadow) return {plan: {hold: "F12", modifier: "Alt_L", label: "Fast"}, text};
    const flat = system === "nes" || system === "ps2";
    const doc = system === "sg" ? readBlastemConfig(text) :
        readEzNativeIni(text, flat, ["nds", "gba", "3ds", "ps1"].includes(system) ? "=" : " = ");
    const aux = secondary ? readEzNativeIni(secondary, flat, "=").values : {};
    const plan = classicSpeed(system, doc.values, shadow, aux) || modernSpeed(system, doc.values, shadow, aux);
    if (plan) return {plan, text: doc.stringify()};
}

// Mutate the staged configuration only after finding a complete, conflict-free
// binding. Use fixed X11 key names rather than forwarding arbitrary config text.
function classicSpeed(system, values, shadow, aux = {}) {
    const fast = hold => ({hold, label: "Fast"});
    const single = key => /^(?:F(?:[1-9]|1[0-2])|Tab|[a-z])$/.test(key) && key;
    if (system === "gba") {
        // The Speed action accepts a list. Keep the pad (and Shadow's W) intact.
        // F1-F10 are save slots, F11 is fullscreen. WXK_F12 is also written as 351:0.
        // VBA-M reads the default single-player pad, which can be any of the four.
        const player = Number((values.Joypad || {}).Default || 1);
        if (!Number.isInteger(player) || player < 1 || player > 4) return;
        const pad = values["Joypad/" + player] || {};
        const usesF12 = text => /(?:^|,)\s*(?:F12|351:0)\s*(?:,|$)/i.test(text);
        for (const [section, bindings] of Object.entries(values)) {
            if (section !== "Keyboard" && !section.startsWith("Joypad/")) continue;
            for (const [action, binding] of Object.entries(bindings)) {
                if (bindings === pad && action === "Speed") continue;
                if (usesF12(binding)) return;
            }
        }
        const previous = pad.Speed === undefined ? (player === 1 ? "SPACE" : "") : pad.Speed;
        if (!usesF12(previous)) pad.Speed = previous ? previous + ",F12" : "F12";
        values["Joypad/" + player] = pad;
        // Frame-skip-only turbo can stall on SDL or run unbounded on OpenAL.
        // Use the emulator clock and render one frame per two at 2x speed.
        if (values.Sound && ["sdl_audio", "openal"].includes(values.Sound.AudioAPI)) {
            const prefs = values.preferences || (values.preferences = {});
            prefs.speedupFrameSkip = "0";
            if (!prefs.speedupThrottle || (Number(prefs.speedupThrottle) > 0 && Number(prefs.speedupThrottle) <= 100)) {
                prefs.speedupThrottle = "200";
            }
            if (Number(prefs.speedupThrottle) === 200) {
                prefs.speedupThrottleFrameSkip = "1";
                return {hold: "F12", label: "2×"};
            }
        }
        return fast("F12");
    }
    if (system === "nds") {
        // GTK has a single keyboard slot alongside the joystick binding. Reuse
        // the existing key where possible, including the private Shadow pad's W.
        if (/^(?:false|0)$/i.test((aux.Config || {}).FpsLimiter)) return;
        const keys = values.KEYS;
        const code = keys ? Number(keys.Boost) : 111; // GTK defaults to O.
        const key = code === 0 || code === 0xffc9 ? "F12" :
            code >= 97 && code <= 122 ? String.fromCharCode(code) : undefined;
        if (!key || String((aux.Config || {}).ScreenshotKey).toLowerCase() === key.toLowerCase()) return;
        if (keys && Object.entries(keys).some(([name, value]) => name !== "Boost" && Number(value) === (code || 0xffc9))) return;
        if (!code) keys.Boost = 0xffc9;
        return fast(key);
    }
    if (system === "snes") {
        const shortcuts = values.Shortcuts || {};
        const previous = shortcuts.EmuTurbo;
        const key = !previous || previous === "Unset" ? "F12" :
            previous.startsWith("Keyboard ") && single(previous.slice(9));
        if (!key) return;
        for (const [section, bindings] of Object.entries(values)) {
            if (section !== "Shortcuts" && !section.startsWith("Joypad ")) continue;
            for (const [action, binding] of Object.entries(bindings)) {
                if (action !== "EmuTurbo" && binding === "Keyboard " + key) return;
            }
        }
        shortcuts.EmuTurbo = "Keyboard " + key;
        values.Shortcuts = shortcuts;
        return fast(key);
    }
    if (system === "n64") {
        const events = values.CoreEvents || {};
        const action = "Kbd Mapping Fast Forward";
        // Mupen stores SDL 1.2 keysyms. F is a private pad key in Shadow, so
        // use F1 there. The core restores the previous speed on key release.
        const code = events[action] === undefined ? (shadow ? 0 : 102) : Number(events[action]);
        const key = code === 0 || code === 282 ? "F1" : code === 102 ? "f" : undefined;
        if (!key || (shadow && key === "f")) return;
        const target = code || 282;
        if (Object.entries(events).some(([name, value]) =>
            name !== action && name.startsWith("Kbd Mapping ") && Number(value) === target)) return;
        for (const [name, section] of Object.entries(values)) {
            if (!name.startsWith("Input-SDL-Control")) continue;
            for (const binding of Object.values(section)) {
                for (const match of String(binding).matchAll(/key\(([^)]*)\)/g)) {
                    if (match[1].split(",").map(Number).includes(target)) return;
                }
            }
        }
        if (!code) {
            if (Math.floor(Number(events.Version)) !== 1) return;
            events[action] = target;
        }
        return {hold: key, label: "2.5×"};
    }
    if (system === "nes") {
        // The Qt frontend owns speed shortcuts. The legacy file still supplies
        // keyboard gamepads and GuyStation's screenshot binding.
        const free = (action, key, sdl) => {
            const name = "SDL.Hotkeys." + action;
            if (values[name] && values[name] !== key) return false;
            if (Object.entries(values).some(([field, value]) =>
                field !== name && field.startsWith("SDL.Hotkeys.") && value === key)) return false;
            if (Number(aux["SDL.Hotkeys.Screenshot"]) === sdl) return false;
            return !Object.entries(aux).some(([field, value]) => {
                const pad = /^(SDL\.Input\.GamePad\.\d+)/.exec(field);
                return pad && aux[pad[1] + "DeviceType"] === "Keyboard" && Number(value) === sdl;
            });
        };
        const steps = [["SpeedNormal", "PgDown", 281, "Page_Down"], ["Speed2x", "PgUp", 280, "Page_Up"],
            ["Speed4x", "Backspace", 8, "BackSpace"]];
        if (!steps.every(step => free(...step))) {
            if (values["SDL.Hotkeys.Turbo"] !== "" && free("Turbo", "Tab", 9)) return fast("Tab");
            return;
        }
        for (const [action, key] of steps) values["SDL.Hotkeys." + action] = key;
        return {speeds: steps.map((step, i) => ({key: step[3], label: (1 << i) + "×"}))};
    }
    if (system === "sg") {
        // BlastEm applies absolute presets on key release. Never assume another
        // user's clock table uses the stock indices, or overwrite their bindings.
        const keys = values.bindings && values.bindings.keys;
        if (!keys) return;
        const clocks = values.clocks || {};
        const table = clocks.speeds || {0: 100, 1: 200, 2: 300, 3: 400};
        const candidates = [1, 2, 3, 4, 6, 9, 12, 7, 8].map(n => "f" + n);
        const free = candidates.filter(key => !(key in keys));
        const steps = [];
        for (const speed of [100, 200, 300, 400]) {
            const index = Object.keys(table).find(i => /^\d{1,3}$/.test(i) && Number(i) < 256 && Number(table[i]) === speed);
            if (index === undefined && speed === 100) return;
            if (index === undefined) continue;
            const key = candidates.find(name => keys[name] === "ui.set_speed." + index) || free.shift();
            if (key) steps.push({speed, index, key});
        }
        if (steps.length < 2 || steps[0].speed !== 100) return;
        clocks.speeds = table;
        values.clocks = clocks;
        for (const {key, index} of steps) keys[key] = "ui.set_speed." + index;
        return {speeds: steps.map(({key, speed}) => ({key: key.toUpperCase(), label: speed / 100 + "×"}))};
    }
}

function modernSpeed(system, values, shadow, aux) {
    const label = "Fast";
    if (system === "ngc" || system === "wii") {
        // A populated Hotkeys.ini replaces Dolphin's defaults. Tab is a
        // private P3 control on both systems, but Pause is free on all ports.
        const keys = values.Hotkeys;
        const padUses = key => Object.values(aux).some(pad => Object.values(pad).some(value => key.test(value)));
        if (!shadow && !Object.keys(values).length) {
            if (!padUses(/\bTab\b/)) return {hold: "Tab", label};
            return;
        }
        if (!keys || keys.Device !== "XInput2/0/Virtual core pointer") return;
        const action = "Emulation Speed/Disable Emulation Speed Limit";
        const hold = keys[action] || "Pause";
        if (hold !== "Pause" && (shadow || hold !== "Tab")) return;
        const used = hold === "Tab" ? /\bTab\b/ : /\bPause\b/;
        if (padUses(used) || Object.entries(keys).some(([name, value]) => name !== action && used.test(value))) return;
        keys[action] = hold;
        return {hold, label};
    }
    if (system === "psp") {
        // PPSSPP clears every omitted default when ControlMapping exists.
        // Give Fast-forward its stock keyboard key alongside any pad bindings.
        const keys = values.ControlMapping;
        if (keys) {
            const action = "Fast-forward";
            const mappings = (keys[action] || "").split(",").map(s => s.trim());
            const tab = /(?:^|[^\d])1-61(?!\d)/;
            if (Object.entries(keys).some(([name, value]) => name !== action && tab.test(value))) return;
            if (!mappings.includes("1-61")) {
                if (tab.test(keys[action])) return; // already part of a chord
                keys[action] = keys[action] ? keys[action] + ",1-61" : "1-61";
            }
        }
        return {hold: "Tab", label};
    }
    if (system === "ps1") {
        // The packaged PCSX-R 1.9.94 uses the DFInput fast-forward event
        // on both edges. Keep the existing joystick type and binding.
        const action = "EMU_FASTFORWARDS";
        const keys = values.EMU || {};
        const binding = /^(\d+)(,\d+,-?\d+)$/.exec(keys[action] || "0,0,0");
        if (!binding || (binding[1] !== "0" && binding[1] !== "65289")) return;
        for (const group of [values.PAD1, values.PAD2, keys]) {
            if (group && Object.entries(group).some(([name, value]) => name !== action && /^65289,/.test(value))) return;
        }
        keys[action] = "65289" + binding[2]; // XK_Tab
        values.EMU = keys;
        return {hold: "Tab", label};
    }
    if (system === "ps2") {
        // The wx frontend's stock Tab accelerator toggles Turbo.
        const action = "Framelimiter_TurboToggle";
        if (Object.keys(aux).some(name => /^PAD \d+:KEYSYM 0x0*ff09$/i.test(name))) return;
        if (values[action] !== undefined && !/^tab$/i.test(values[action])) return;
        if (Object.entries(values).some(([name, value]) => name !== action && /^tab$/i.test(value))) return;
        return {toggle: "Tab", label};
    }
    if (system === "3ds") {
        // With no per-game override Citra's alternate limit starts at zero
        // (unlimited). The caller checks the desktop's custom game profiles.
        const renderer = values.Renderer || {};
        if (renderer["frame_limit\\use_global"] === "false" ||
            (renderer["frame_limit\\default"] !== "true" && Number(renderer.frame_limit) === 0)) return;
        const ui = values.UI || {};
        const prefix = "Shortcuts\\Main%20Window\\";
        const action = prefix + "Toggle%20Per-Game%20Speed\\KeySeq";
        const legacy = prefix + "Toggle%20Speed%20Limit\\KeySeq";
        if (ui[action] !== undefined && !/^(?:ctrl\+z|pause)$/i.test(ui[action])) return;
        // A synthetic Ctrl+Z releases those keys even when a player is holding
        // one. Citra defaults X to Z, and its analog bindings escape ':' as '$0'.
        const controls = values.Controls || {};
        const profile = "profiles\\" + (Number(controls.profile || 0) + 1) + "\\";
        const padUses = code => Object.entries(controls).some(([name, value]) =>
            name.startsWith(profile) && code.test(value));
        const defaultZ = !controls[profile + "button_x"] || controls[profile + "button_x\\default"] === "true";
        if (shadow || /^pause$/i.test(ui[action]) || defaultZ || padUses(/code(?::|\$0)(?:90|16777249)(?!\d)/)) {
            if (padUses(/code(?::|\$0)16777224(?!\d)/) || Object.entries(ui).some(([name, value]) => name !== action &&
                name.endsWith("\\KeySeq") && /^pause$/i.test(value))) return;
            ui[action] = "Pause";
            ui[action + "\\default"] = "false";
            values.UI = ui;
            return {toggle: "Pause", label};
        }
        // Old profiles retain Toggle Speed Limit, unused by this Qt fork.
        if (Object.entries(ui).some(([name, value]) => name !== action && name !== legacy &&
            name.endsWith("\\KeySeq") && /^ctrl\+z$/i.test(value))) return;
        return {toggle: "ctrl+z", label};
    }
}

module.exports = {createSpeedControl, configureSpeed, citraSpeedAvailable};
