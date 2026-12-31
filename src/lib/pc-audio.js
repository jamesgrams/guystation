"use strict";

const {spawn} = require("child_process");
const fs = require("fs").promises;
const {O_RDONLY, O_NOFOLLOW, O_NONBLOCK} = require("fs").constants;
const path = require("path");

// A launcher can start separate games with their own embedded MIDI resources.
// Limit the probe to regular files next to the executable, including the EXE itself.
async function usesMidi(executable) {
    const dir = path.dirname(executable);
    const files = (await fs.readdir(dir, {withFileTypes: true})).filter(file => file.isFile());
    if (files.some(file => /\.(mid|midi|rmi)$/i.test(file.name))) return true;
    const main = path.basename(executable);
    const programs = files.filter(file => /\.exe$/i.test(file.name) && file.name !== main);
    const buffer = Buffer.alloc(512 * 1024);
    for (const name of [main, ...programs.slice(0, 7).map(file => file.name)]) {
        let handle;
        try {
            handle = await fs.open(path.join(dir, name), O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
            if (!(await handle.stat()).isFile()) continue;
            const {bytesRead} = await handle.read(buffer, 0, buffer.length, 0);
            if (/\.midi?\b|midiOutOpen|midiStreamOpen|MThd\0\0\0\x06/i.test(buffer.toString("latin1", 0, bytesRead))) return true;
        } catch (_) {
            // An inaccessible sibling should not prevent a game from launching.
        } finally {
            if (handle) await handle.close();
        }
    }
    return false;
}

// Wine chooses an ALSA sequencer port when it starts. MIDI Through alone
// produces no sound. Keep the synth tied to this game's lifetime and Pulse sink.
async function startWineMidi(executable, options, {
    clients = () => fs.readFile("/proc/asound/seq/clients", "utf8"),
    soundfont = "/usr/share/sounds/sf2/TimGM6mb.sf2", launch = spawn
} = {}) {
    if (!/\.exe$/i.test(executable)) return;
    const list = await clients().catch(() => null);
    if (!list || /"(?:FLUID Synth|FluidSynth|TiMidity|GuyStation MIDI)/i.test(list)) return;
    if (!await usesMidi(executable)) return;
    await fs.access(soundfont);
    const port = "GuyStation MIDI " + process.pid;
    // The default 64-frame Pulse periods break up on older HDMI devices.
    // Eight 512-frame periods allow about 85 ms of scheduling headroom.
    const synth = launch("fluidsynth", ["-a", "pulseaudio", "-m", "alsa_seq", "-r", "48000", "-z", "512", "-c", "8",
        "-o", "midi.alsa_seq.id=" + port, "-o", "midi.portname=" + port, soundfont],
        {...options, stdio: ["pipe", "ignore", "ignore"]});
    let closed = false;
    synth.once("error", () => { closed = true; });
    synth.once("exit", () => { closed = true; });
    synth.stdin.on("error", () => {}); // The synth may exit before its input closes.
    function stop() {
        if (closed || synth.stdin.writableEnded) return;
        synth.kill("SIGCONT");
        synth.stdin.end("quit\n");
        setTimeout(() => { if (!closed) synth.kill("SIGKILL"); }, 1000).unref();
    }
    try {
        // A cold Pulse server and the instrument bank can take over a second.
        for (let i = 0; i < 100 && !closed; ++i) {
            if ((await clients()).includes('"' + port + '"')) {
                return {stop, signal: signal => { if (!closed) synth.kill(signal); }};
            }
            await new Promise(resolve => setTimeout(resolve, 50));
        }
        throw new Error("No MIDI synthesizer port appeared");
    } catch (err) {
        stop();
        throw err;
    }
}

module.exports = {startWineMidi, usesMidi};
