"use strict";

const path = require("path");
const fs = require("fs");
const {randomBytes} = require("crypto");
const {spawn, execFile} = require("child_process");
const {promisify} = require("util");
const puppeteer = require("puppeteer");
const run = promisify(execFile);

async function hardwareRenderer(system, file, args, env) {
    const result = await run(file, args, {env, timeout: 3000}).catch(() => null);
    const renderer = result && result.stdout.match(/OpenGL renderer string: (.+)/);
    if (!renderer || /llvmpipe|softpipe|software|swrast|swiftshader|lavapipe/i.test(renderer[1])) return false;
    // This GSdx build requests a 3.3 core context even on older drivers.
    if (system !== "ps2") return true;
    const version = result.stdout.match(/OpenGL core profile version string: (\d+)\.(\d+)/);
    return !!version && (Number(version[1]) > 3 || (Number(version[1]) === 3 && Number(version[2]) >= 3));
}

// Both Shadow Launch and a nested Wine desktop need a working GPU inside
// the game display. Check the driver's actual renderer before wrapping it.
async function graphicsCommand(system, command, args, env, runtime = env.GUYSTATION_VIRTUALGL) {
    if (!runtime) return command;
    const wine = system === "pc";
    const launcher = path.join(runtime, "opt/VirtualGL/bin/vglrun");
    // The PCSX2 fork and Windows disc games use 32-bit OpenGL even
    // though their launchers and the VirtualGL dispatcher are 64-bit.
    const client = wine || system === "ps2" ? runtime + "-i386" : runtime;
    const libs = [path.join(runtime, "usr/lib")];
    if (client !== runtime) libs.push(path.join(client, "usr/lib"));
    const options = ["-d", "egl0", "-c", "proxy", "-ld", libs.join(":")];
    const probe = system === "ngc" || system === "wii" ? "eglxinfo" : "glxinfo";
    const hardware = {...env};
    delete hardware.LIBGL_ALWAYS_SOFTWARE;
    if (!wine && env.GUYSTATION_VIRTUALGL) hardware.XDG_CACHE_HOME = path.join(env.HOME, "graphics-cache");
    const probeArgs = [...options, path.join(client, "opt/VirtualGL/bin", probe), "-B"];
    if (!await hardwareRenderer(system, launcher, probeArgs, hardware)) return command;
    delete env.LIBGL_ALWAYS_SOFTWARE;
    if (!wine && env.GUYSTATION_VIRTUALGL) env.XDG_CACHE_HOME = hardware.XDG_CACHE_HOME;
    args.unshift(...options, command);
    return launcher;
}

// A normal X desktop already provides OpenGL. A Shadow display can only
// use the runtime and render devices explicitly exposed to its worker.
async function emulatorGraphics(system, command, args, env, display) {
    const runtime = path.resolve(__dirname, "../../node_modules/.guystation/virtualgl");
    const wrapper = [];
    const executable = display === "desktop" ? command : await graphicsCommand(system, command, wrapper, env,
        display === "shadow" ? env.GUYSTATION_VIRTUALGL : runtime);
    let hardwareGraphics = executable !== command;
    if (system === "nds" && path.basename(command) === "desmume" && !args.some(arg => /^--3d-render(?:=|$)/.test(arg))) {
        if (display === "desktop") {
            const bundled = path.join(runtime, "opt/VirtualGL/bin/glxinfo");
            const probe = fs.existsSync(bundled) ? bundled : "glxinfo";
            hardwareGraphics = await hardwareRenderer(system, probe, ["-B"], env);
        }
        // Override just this launch. AUTOGL can still fall back if the
        // driver cannot create DeSmuME's particular OpenGL context.
        args.unshift("--3d-render", hardwareGraphics ? "AUTOGL" : "SW");
    }
    args.unshift(...wrapper);
    return {command: executable, hardwareGraphics};
}

function timeout(task, ms, message) {
    let timer;
    return Promise.race([task, new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
    })]).finally(() => clearTimeout(timer));
}

// Run on the capture page only. A Browser shadow shares the station's Chrome
// process, so it must verify its exact tab before it can offer any tracks.
async function captureShadow(tabId) {
    const video = {frameRate: {ideal: 60}, cursor: "always"};
    let stream;
    if (tabId !== undefined) {
        if (!Number.isInteger(tabId) || tabId < 0) throw new Error("Missing Shadow Browser tab.");
        // tabCapture routes the tab's sound to the stream instead of the TV.
        // Never fall back to capturing the TV when this request fails.
        const streamId = await chrome.tabCapture.getMediaStreamId({targetTabId: tabId});
        const source = {chromeMediaSource: "tab", chromeMediaSourceId: streamId};
        stream = await navigator.mediaDevices.getUserMedia({
            video: {mandatory: {...source, minWidth: 1280, maxWidth: 1280,
                minHeight: 720, maxHeight: 720, maxFrameRate: 60}},
            audio: {mandatory: source}
        });
        if (!stream.getVideoTracks().length || !stream.getAudioTracks().length) {
            stream.getTracks().forEach(t => t.stop());
            throw new Error("Could not isolate the Shadow Launch tab and its sound.");
        }
    } else {
        stream = await navigator.mediaDevices.getDisplayMedia({video, audio: false});
        const audio = await navigator.mediaDevices.getUserMedia({audio: {
            echoCancellation: false, noiseSuppression: false, autoGainControl: false, latency: {ideal: 0.01}
        }});
        stream.addTrack(audio.getAudioTracks()[0]);
        // Sample the private stream itself before pausing a newly booted
        // renderer. Ignore the edges where Dolphin shows startup messages.
        window.hasGamePicture = async () => {
            const frame = await new ImageCapture(stream.getVideoTracks()[0]).grabFrame();
            try {
                const canvas = document.createElement("canvas");
                canvas.width = 64;
                canvas.height = 36;
                const ctx = canvas.getContext("2d");
                ctx.drawImage(frame, 0, 0, 64, 36);
                const pixels = ctx.getImageData(0, 0, 64, 36).data;
                // A stale outline of the smaller window can survive the
                // resize. Look for detail within the picture, not its border.
                let detailed = 0;
                for (let y = 6; y < 32; y++) {
                    let changes = 0;
                    for (let x = 4; x < 60; x++) {
                        const i = (y * 64 + x) * 4;
                        if (Math.abs(pixels[i] - pixels[i - 4]) + Math.abs(pixels[i + 1] - pixels[i - 3]) +
                            Math.abs(pixels[i + 2] - pixels[i - 2]) > 48) changes++;
                    }
                    if (changes >= 5 && ++detailed >= 2) return true;
                }
                return false;
            } finally {
                frame.close();
            }
        };
    }
    // Keep menu text and pixel art legible on initial connect and resume.
    // Chromium otherwise starts 720p captures at just 320x180.
    stream.getVideoTracks()[0].contentHint = "detail";
    for (const track of stream.getTracks()) track.onended = () => window.captureEnded();

    // One capture, one independent WebRTC connection and ICE queue per
    // player. Closing a connection must never stop the shared tracks.
    const peers = new Map();
    window.unwatch = (player = null) => {
        for (const [slot, state] of peers) {
            if (player !== null && player !== slot) continue;
            peers.delete(slot);
            state.peer.onicecandidate = null;
            state.peer.close();
        }
    };
    window.watch = async (player = 0, generation) => {
        if (!Number.isInteger(player) || player < 0 || player > 3) return;
        window.unwatch(player);
        const peer = new RTCPeerConnection({iceServers: [{urls: "stun:stun.l.google.com:19302"}]});
        const state = {peer, generation, pendingIce: []};
        peers.set(player, state);
        const signal = message => {
            if (peers.get(player) !== state) return;
            if (player) message.player = player;
            if (generation !== undefined) message.generation = generation;
            return window.sendSignal(message);
        };
        peer.onicecandidate = ({candidate}) => {
            if (candidate) signal({candidate: candidate.toJSON()});
        };
        for (const track of stream.getTracks()) peer.addTrack(track, stream);
        await peer.setLocalDescription(await peer.createOffer());
        await signal({description: peer.localDescription.toJSON()});
    };
    window.receiveSignal = async ({player = 0, generation, description, candidate}) => {
        const state = peers.get(player);
        if (!state || state.generation !== generation) return;
        const {peer, pendingIce} = state;
        if (description && description.type === "answer") {
            if (peer.signalingState !== "have-local-offer") return;
            await peer.setRemoteDescription(description);
            if (peers.get(player) !== state) return;
            for (const ice of pendingIce.splice(0)) await peer.addIceCandidate(ice);
            // Prioritize smooth motion like a regular screencast. Allow
            // busy 720p scenes more bandwidth than Chrome's default cap,
            // while leaving congestion control independent for every player.
            const sender = peer.getSenders().find(s => s.track && s.track.kind === "video");
            if (sender) {
                const params = sender.getParameters();
                if (params.encodings && params.encodings.length) {
                    params.degradationPreference = "maintain-framerate";
                    params.encodings[0].maxBitrate = 8000000;
                    await sender.setParameters(params).catch(() => {}); // Optional browser support.
                }
            }
        } else if (candidate) {
            if (peer.remoteDescription) await peer.addIceCandidate(candidate);
            else if (pendingIce.length < 128) pendingIce.push(candidate);
        }
    };
}

async function createShadowDesktop({onSignal, onExit, fullscreenBrowser = true}) {
    const launchEnv = {...process.env, DBUS_SESSION_BUS_ADDRESS: "unix:path=" + path.join(process.env.HOME, "no-bus")};
    // Never fall back to the TV's X or audio sockets, even during startup.
    for (const key of ["DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "SESSION_MANAGER",
        "PULSE_SERVER", "PULSE_SINK", "PULSE_SOURCE", "PULSE_RUNTIME_PATH", "PULSE_COOKIE", "PULSE_CLIENTCONFIG"]) {
        delete launchEnv[key];
    }
    // Sandboxes have separate /tmp lock files but share Linux's abstract X11
    // socket namespace. Don't make every worker contend for display 191.
    // xvfb-run also retries occupied numbers with -a.
    const display = 191 + randomBytes(2).readUInt16BE(0) % 10000;
    const desktop = spawn("xvfb-run", ["-n", String(display), "-a", "-s", "-screen 0 1280x720x24 -noreset -nolisten tcp",
        "sh", path.resolve(__dirname, "../../scripts/headless-session.sh"), "--shadow-desktop"], {
        env: launchEnv, stdio: ["pipe", "ignore", "inherit", "pipe"], detached: true
    });
    let browser, closing, ready = false, failed = false;
    const lost = () => {
        failed = true;
        if (!ready || closing) return;
        ready = false;
        onExit(new Error("The Shadow Launch display closed."));
    };
    const stopped = new Promise(resolve => desktop.once("close", resolve));
    desktop.once("exit", lost);
    function close() {
        if (!closing) closing = (async () => {
            ready = false;
            if (browser) await timeout(browser.close(), 2500, "Chrome is still closing").catch(() => {});
            desktop.stdin.end();
            await timeout(stopped, 3000, "Desktop is still closing").catch(() => {
                // Only the process group of the private xvfb-run.
                if (desktop.pid && desktop.exitCode === null) {
                    try { process.kill(-desktop.pid, "SIGKILL"); } catch (_) {}
                }
            });
        })();
        return closing;
    }
    try {
        // fd 3 carries one private environment record. stdin is the lifetime
        // pipe, separate from Xvfb and desktop diagnostics.
        const env = await timeout(new Promise((resolve, reject) => {
            let line = "";
            desktop.once("error", reject);
            desktop.once("exit", () => reject(new Error("Could not start the Shadow Launch display or audio server.")));
            desktop.stdio[3].setEncoding("utf8").on("data", data => {
                line += data;
                if (!line.endsWith("\n")) return;
                try { resolve(JSON.parse(line)); } catch (err) { reject(err); }
            });
        }), 15000, "Timed out starting the Shadow Launch desktop.");
        // Chrome needs the remapped microphone to enumerate an input, but
        // recording through it queues seconds of audio. Read the private
        // playback monitor directly, leaving the game's environment alone.
        browser = await puppeteer.launch({
            executablePath: "/usr/bin/google-chrome", env: {...env, PULSE_SOURCE: env.PULSE_SINK + ".monitor"},
            headless: false, defaultViewport: null, pipe: true,
            userDataDir: path.join(env.HOME, "chrome"), handleSIGTERM: false, handleSIGINT: false,
            args: ["--no-sandbox", "--disable-gpu", ...(fullscreenBrowser ? ["--start-fullscreen"] : []),
                "--autoplay-policy=no-user-gesture-required",
                "--force-fieldtrials=WebRTC-ForceSendPlayoutDelay/min_ms:0,max_ms:0/",
                "--auto-select-desktop-capture-source=Entire screen"]
        });
        browser.once("disconnected", lost);
        // Incognito keeps the capture tab and microphone permission separate
        // from games opened in the regular browser window.
        const context = await browser.createIncognitoBrowserContext();
        const capture = await context.newPage();
        capture.once("close", lost);
        await capture.setRequestInterception(true);
        capture.on("request", request => {
            const task = request.url() === "http://localhost/shadow-capture" ?
                request.respond({contentType: "text/html", body: "<title>GuyStation Shadow</title><body style='background:black'>"}) :
                request.abort();
            task.catch(() => {});
        });
        await context.overridePermissions("http://localhost", ["microphone"]);
        await capture.goto("http://localhost/shadow-capture");
        await capture.exposeFunction("sendSignal", onSignal);
        await capture.exposeFunction("captureEnded", lost);
        await capture.bringToFront();
        await timeout(capture.evaluate(captureShadow), 15000, "Could not capture the Shadow Launch display.");
        // The idle null sink can already have up to two seconds of silence
        // queued. Restart its clock once Chrome has requested short buffers,
        // before any game is running or any viewer can join.
        for (const suspended of ["1", "0"]) {
            await run("pactl", ["suspend-sink", env.PULSE_SINK, suspended], {env, timeout: 2000});
        }
        // Openbox has no compositor. Minimize the separate capture window
        // and the sharing indicator before the game is opened.
        const hide = pattern => run("xdotool", ["search", "--onlyvisible", "--name", pattern, "windowminimize", "%@"],
            {env, timeout: 2000}).catch(() => {});
        await hide("^((http://)?localhost|GuyStation Shadow) is sharing your screen[.]$");
        await hide("^GuyStation Shadow - ");
        if (failed) throw new Error("The Shadow Launch display closed during startup.");
        ready = true;
        return {
            env, browser, close,
            hasGamePicture: () => timeout(capture.evaluate(() => window.hasGamePicture()), 500,
                "Waiting for the first game frame").catch(() => false),
            watch: (player, generation) => capture.evaluate((id, gen) => window.watch(id, gen), player, generation),
            signal: message => capture.evaluate(data => window.receiveSignal(data), message),
            unwatch: player => capture.evaluate(id => window.unwatch(id), player)
        };
    } catch (err) {
        await close();
        throw err;
    }
}

module.exports = {createShadowDesktop, captureShadow, timeout, graphicsCommand, emulatorGraphics};
