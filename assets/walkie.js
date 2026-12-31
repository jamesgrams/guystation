"use strict";

// Average the native input samples into 32 ms packets of mono 16 kHz PCM.
// Keep the fractional phase across blocks (e.g. 44.1 kHz microphones).
class WalkieEncoder {
    constructor(rate, send) {
        this.rate = rate;
        this.send = send;
        this.samples = new Int16Array(512);
        this.phase = this.index = this.sum = this.count = 0;
    }
    write(block) {
        for (const sample of block) {
            this.sum += sample;
            this.count++;
            this.phase += 16000;
            if (this.phase < this.rate) continue;
            this.phase -= this.rate;
            this.samples[this.index++] = Math.round(Math.max(-1, Math.min(1, this.sum / this.count)) * 32767);
            this.sum = this.count = 0;
            if (this.index === this.samples.length) {
                this.send(this.samples.buffer);
                this.samples = new Int16Array(512);
                this.index = 0;
            }
        }
    }
}

// This same asset runs in the browser and in the microphone's audio thread.
if (typeof AudioWorkletProcessor !== "undefined") {
    registerProcessor("walkie-mic", class extends AudioWorkletProcessor {
        constructor() {
            super();
            this.port.onmessage = () => { this.closed = true; };
            this.encoder = new WalkieEncoder(sampleRate, data => this.port.postMessage(data, [data]));
        }
        process(inputs) {
            if (this.closed) return false;
            if (inputs[0][0]) this.encoder.write(inputs[0][0]);
            return true;
        }
    });
} else window.walkie = (() => {
    let connection, sending, speaker, audio, worklet, idle, nextFrame = 0, listening = true;
    const Audio = window.AudioContext || window.webkitAudioContext;
    const moduleUrl = document.currentScript && document.currentScript.src || "/assets/walkie.js";

    function notify(message) {
        const label = document.createElement("span");
        label.setAttribute("role", "status");
        label.textContent = message;
        createToast(label);
        // On phones the usual toast position covers the button and can
        // intercept the tap at the end of a press, closing Messages.
        if (document.querySelector(".modal #messaging-form")) {
            Object.assign(label.parentElement.style, {pointerEvents: "none", top: "auto", bottom: "10%"});
        }
    }

    function context() {
        clearTimeout(idle);
        if (!audio) audio = new Audio({latencyHint: "interactive"});
        if (audio.state !== "running") audio.resume().catch(() => {});
        return audio;
    }
    function closeAudio() {
        clearTimeout(idle);
        if (audio) audio.close().catch(() => {});
        audio = worklet = null;
        nextFrame = 0;
    }
    function release() {
        if (!audio || sending || speaker) return;
        clearTimeout(idle);
        idle = setTimeout(closeAudio, 15000);
    }

    function play(data) {
        if (!speaker || !audio || audio.state !== "running" || !(data instanceof ArrayBuffer) || data.byteLength !== 1024) return;
        const now = audio.currentTime;
        // A background tab or a congested network can deliver a burst.
        // Bound playback latency and never play old speech after an unlock.
        if (nextFrame > now + 0.2) return;
        if (nextFrame <= now) nextFrame = now + 0.05;
        const pcm = new Int16Array(data);
        const buffer = audio.createBuffer(1, pcm.length, 16000);
        const samples = buffer.getChannelData(0);
        for (let i = 0; i < pcm.length; i++) samples[i] = pcm[i] / 32768;
        const source = audio.createBufferSource();
        source.buffer = buffer;
        source.connect(audio.destination);
        source.start(nextFrame);
        nextFrame += buffer.duration;
    }

    function show(button = document.querySelector(".modal #walkie-talkie")) {
        if (!button) return;
        const current = sending && sending.button === button ? sending : null;
        const live = !!(current && current.live);
        const action = current && current.toggle ? "Press again to stop talking" : "Release to stop talking";
        button.dataset.state = live ? "live" : current ? "waiting" : speaker ? "busy" : "idle";
        button.title = current ? action : speaker ? speaker + " is talking" : "Hold to talk to everyone";
        button.setAttribute("aria-label", "Walkie Talkie. " + button.title);
        button.setAttribute("aria-pressed", String(live));
        button.querySelector("span").textContent = live ? current.toggle ? "Stop Talking" : "Talking…" :
            current ? "Starting…" : speaker ? "Listening…" : "Walkie Talkie";
    }

    function stop(current, message) {
        if (!current || current !== sending) return;
        sending = null;
        clearTimeout(current.timer);
        current.observer.disconnect();
        if (current.stream) current.stream.getTracks().forEach(track => track.stop());
        if (current.source) current.source.disconnect();
        if (current.node) {
            current.node.disconnect();
            if (current.node.port) {
                current.node.port.postMessage("stop");
                current.node.port.close();
            }
            else current.node.onaudioprocess = null;
        }
        if (current.requested && connection.connected) connection.emit("walkie-stop", current.id);
        release();
        show(current.button);
        if (message) notify(message);
    }

    async function begin(button, input) {
        const chat = button.closest(".modal #messaging-form");
        if (sending || !chat || chat.hidden || document.hidden) return;
        if (!connection || !connection.connected) return notify("Waiting for GuyStation to reconnect.");
        if (speaker) return notify(speaker + " is talking. Try again when they finish.");
        if (!window.isSecureContext) return notify("Use HTTPS or localhost to talk. You can still listen here.");
        if (!Audio || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            return notify("This browser can’t access a microphone.");
        }
        const current = sending = {button, ...input, id: Array.from(crypto.getRandomValues(new Uint8Array(8)),
            n => n.toString(16).padStart(2, "0")).join("")};
        // Cast hides Messages without closing the modal. A closed modal
        // also stays in the DOM briefly for its exit animation.
        current.observer = new MutationObserver(() => {
            if (!button.isConnected || chat.hidden || !chat.closest(".modal")) stop(current);
        });
        current.observer.observe(chat, {attributes: true, attributeFilter: ["hidden"], childList: true, subtree: true});
        current.observer.observe(chat.parentNode, {attributes: true, attributeFilter: ["class"], childList: true});
        current.timer = setTimeout(() => stop(current, "Couldn’t start the microphone. Hold again to talk."), 30000);
        show(button);
        try {
            const permission = navigator.mediaDevices.getUserMedia({audio: {
                channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true
            }, video: false});
            // Ask Android for the mic immediately and resume Web Audio in
            // the same user gesture, even when the prompt takes a while.
            let ctx;
            try { ctx = context(); } catch (_) { /* Release any granted stream below. */ }
            const stream = await permission;
            // Permission can be granted after release or after leaving Messages.
            if (current !== sending) return stream.getTracks().forEach(track => track.stop());
            current.stream = stream;
            const [track] = stream.getAudioTracks();
            if (!ctx || !track || track.readyState === "ended") return stop(current, "Microphone unavailable.");
            track.onended = () => stop(current, "Microphone disconnected.");
            if (ctx.state !== "running") await ctx.resume();
            if (current !== sending) return;
            const send = data => {
                if (sending === current && current.live && connection.connected) {
                    connection.volatile.emit("walkie-voice", current.id, data);
                }
            };
            if (ctx.audioWorklet && window.AudioWorkletNode) {
                if (!worklet) worklet = ctx.audioWorklet.addModule(moduleUrl).catch(() => false);
                await worklet;
                if (current !== sending) return;
                try {
                    current.node = new AudioWorkletNode(ctx, "walkie-mic", {channelCount: 1, channelCountMode: "explicit"});
                    current.node.port.onmessage = event => send(event.data);
                    current.node.onprocessorerror = () => stop(current, "Microphone interrupted.");
                } catch (_) { /* Some WebViews block worklet module loads. */ }
            }
            if (!current.node) {
                const encoder = new WalkieEncoder(ctx.sampleRate, send);
                current.node = ctx.createScriptProcessor(1024, 1, 1);
                current.node.onaudioprocess = event => encoder.write(event.inputBuffer.getChannelData(0));
            }
            current.source = ctx.createMediaStreamSource(stream);
            current.source.connect(current.node);
            // Both processors write silence to their output, never local sidetone.
            current.node.connect(ctx.destination);
            const name = chat.querySelector("#username-input").value.trim() || window.playerProfiles.sender().name;
            current.requested = true;
            connection.emit("walkie-start", {id: current.id, name}, error => {
                if (sending !== current) return;
                if (error) return stop(current, error);
                clearTimeout(current.timer);
                current.live = true;
                current.timer = setTimeout(() => stop(current, "One minute reached. Hold again to keep talking."), 60000);
                show(button);
            });
        } catch (err) {
            stop(current, err.name === "NotAllowedError" ? "Allow microphone access, then hold Walkie Talkie again." :
                "Couldn’t start the microphone. Check that it’s connected and available.");
        }
    }

    function button() {
        const el = document.createElement("button");
        el.id = "walkie-talkie";
        el.type = "button";
        el.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="currentColor">' +
            '<rect x="8" y="2" width="8" height="13" rx="4"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4m-4 0h8" ' +
            'stroke="currentColor" stroke-linecap="round" stroke-width="2" fill="none"/></svg><span></span>';
        show(el);
        el.oncontextmenu = event => event.preventDefault();
        el.onpointerdown = event => {
            if (!event.isTrusted || !event.isPrimary || event.button !== 0) return;
            el.setPointerCapture(event.pointerId);
            begin(el, {pointer: event.pointerId});
        };
        el.onpointerup = el.onpointercancel = el.onlostpointercapture = event => {
            if (sending && sending.pointer === event.pointerId) {
                const hint = event.type === "pointerup" && !sending.live;
                stop(sending, hint && "Hold Walkie Talkie until it turns red to talk.");
            }
        };
        el.onkeydown = event => {
            if (!event.isTrusted || ![" ", "Enter"].includes(event.key)) return;
            event.preventDefault();
            if (!event.repeat) begin(el, {key: event.key});
        };
        el.onkeyup = event => { if (sending && sending.key === event.key) stop(sending); };
        el.onblur = () => { if (sending && sending.key) stop(sending); };
        // Assistive technology can provide a trusted click without a pointer.
        // Never open a microphone for synthesized keyboard or Air Mouse input.
        el.onclick = event => {
            if (!event.isTrusted || event.detail !== 0 || event.pointerType) return;
            if (sending) stop(sending);
            else begin(el, {toggle: true});
        };
        return el;
    }

    function syncListening() {
        listening = window.localStorage.guystationReceiveWalkieTalkie !== "false";
        if (!listening) {
            speaker = null;
            show();
            // Stop queued speech immediately, even on an older relay that
            // doesn't support unsubscribing. Leave a live mic alone.
            if (!sending) closeAudio();
        }
        if (connection && connection.connected) connection.emit("walkie-listen", listening);
    }

    function attach(socket) {
        connection = socket;
        socket.on("connect", syncListening);
        if (socket.connected) syncListening();
        socket.on("walkie-speaking", name => {
            if (!listening) return;
            speaker = name;
            stop(sending);
            show();
            if (!Audio) return;
            try { context(); } catch (_) { return; }
            setTimeout(() => {
                if (speaker === name && audio && audio.state === "running") notify(name + " is talking");
            }, 100);
        });
        socket.on("walkie-voice", play);
        socket.on("walkie-ended", (id, reason) => { if (sending && id === sending.id) stop(sending, reason); });
        const quiet = () => { speaker = null; show(); release(); };
        socket.on("walkie-quiet", quiet);
        socket.on("disconnect", () => { stop(sending); quiet(); });
        // Ordinary browsers can block incoming audio until the first user
        // gesture. Resume silently on normal navigation, never replay old speech.
        const unlock = () => { if (speaker && audio && audio.state !== "running") audio.resume().catch(() => {}); };
        for (const event of ["pointerdown", "pointerup", "touchend", "keydown", "click"]) document.addEventListener(event, unlock, true);
        window.addEventListener("blur", () => stop(sending));
        window.addEventListener("pagehide", () => stop(sending));
        document.addEventListener("visibilitychange", () => { if (document.hidden) stop(sending); });
    }
    return {attach, button, syncListening};
})();
