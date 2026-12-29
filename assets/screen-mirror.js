// A mirror is a one-way WebRTC call. It never joins the TV screencast,
// allocates a controller or handles keyboard/mouse messages from a peer.
window.screenMirror = (() => {
    "use strict";
    let connection, call, picker;
    const reasons = {
        busy: "That device is busy. Leave its GuyStation menu open and try again.",
        declined: "Cast declined.",
        timeout: "The other device didn’t answer.",
        failed: "Couldn’t connect the screens. Try using the same network.",
        disconnected: "The other device disconnected.",
        ended: "Casting stopped."
    };
    function updateButtons(added) {
        const active = !!(call && call.sender && call.peer);
        for (const node of added ? [added] : document.querySelectorAll("#cast-screen")) {
            node.classList.toggle("casting", active);
            node.title = active ? "Stop Casting" : "Cast";
            node.setAttribute("aria-label", node.title);
        }
    }

    function deviceName() {
        const agent = navigator.userAgent;
        const platform = isServer ? "GuyStation TV" : /iPhone/.test(agent) ? "iPhone" :
            /iPad/.test(agent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ? "iPad" :
            /Android/.test(agent) ? "Android" : /Macintosh/.test(agent) ? "Mac" :
            /Windows/.test(agent) ? "Windows" : /Linux/.test(agent) ? "Linux" : "Browser";
        try {
            const saved = localStorage.getItem(isServer ? "guystationCastTVName" : "guystationCastName");
            if (saved) return saved;
        } catch (_) { /* Private browsing can disable storage. */ }
        return isServer ? platform : platform + " · " + connection.id.slice(-4);
    }

    function attach(socket) {
        connection = socket;
        function register() {
            socket.emit("mirror-register", {name: deviceName()});
            if (isServer && window.guystationYoutubeCast) {
                try {
                    if (localStorage.getItem("guystationYoutubeCast") === "true") {
                        window.guystationYoutubeCast("enable").catch(() => createToast("YouTube discovery could not start."));
                    }
                } catch (_) { /* Storage disabled. The TV can still opt in for this session. */ }
            }
        }
        socket.on("connect", register);
        if (socket.connected) register();
        socket.on("mirror-changed", () => { if (picker) picker.refresh(); });
        socket.on("mirror-invite", invite);
        socket.on("mirror-accepted", ({session}) => {
            if (!call || call.session !== session || call.peer) return;
            const current = call;
            connect(current).catch(() => stop(current, "failed"));
        });
        socket.on("mirror-signal", message => {
            const current = call;
            if (!current || message.session !== current.session || !current.peer) return;
            current.queue = current.queue.then(() => signal(current, message)).catch(() => stop(current, "failed"));
        });
        socket.on("mirror-ended", ({session, reason}) => {
            if (call && call.session === session) stop(call, reason, false);
        });
        socket.on("disconnect", () => {
            if (picker) picker.close();
            if (call) stop(call, "disconnected", false);
        });
        window.addEventListener("pagehide", () => {
            if (picker) picker.close();
            if (call) stop(call);
        });
    }

    function element(parent, tag, text, className) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text) node.textContent = text;
        parent.appendChild(node);
        return node;
    }

    function button(parent, label, action) {
        const node = element(parent, "button", label);
        node.type = "button";
        node.onclick = event => { event.stopPropagation(); action(); };
        return node;
    }

    function youtubeControls(form) {
        if (!isServer || !window.guystationYoutubeCast) {
            element(form, "small", "For YouTube, enable Receive YouTube on the TV in Messages → Cast. Then use the Cast button in the YouTube app on the same Wi-Fi.");
            return;
        }
        const group = element(form, "div", null, "youtube-cast");
        const toggle = element(element(group, "label", "Receive YouTube"), "input");
        toggle.type = "checkbox";
        toggle.id = "receive-youtube";
        const help = element(group, "small");
        const launch = button(group, "Open YouTube on TV", async () => {
            launch.disabled = true;
            try {
                if (!await window.guystationYoutubeCast("open")) createToast("Quit the current game or video before opening YouTube.");
            } catch (_) { createToast("Couldn’t open YouTube on TV."); }
            finally { launch.disabled = false; }
        });
        async function update(action) {
            toggle.disabled = true;
            launch.hidden = true;
            try {
                toggle.checked = await window.guystationYoutubeCast(action);
                if (action !== "status") {
                    try { localStorage.setItem("guystationYoutubeCast", String(toggle.checked)); }
                    catch (_) { createToast("This change only applies until you reload."); }
                }
                launch.hidden = !toggle.checked;
                help.textContent = toggle.checked ?
                    "In the YouTube app, tap Cast and choose GuyStation. If it’s missing, open YouTube here and link with a TV code in Settings." :
                    "Let anyone on your local network start YouTube from their phone while the TV is idle.";
            } catch (_) {
                toggle.checked = false;
                help.textContent = "Couldn’t start YouTube discovery. Check the TV’s network connection and try again.";
            } finally { toggle.disabled = false; }
        }
        toggle.onchange = () => update(toggle.checked ? "enable" : "disable");
        update("status");
    }

    // Keep the draft and scroll position in Messages while choosing a screen
    // or watching a cast. The caller can also be on the main menu.
    function showPanel(form, dismissed) {
        const chat = document.querySelector(".modal > #messaging-form");
        if (!chat) {
            launchModal(form, dismissed);
            return () => { if (form.closest(".modal")) closeModal(true); };
        }
        const modal = chat.parentElement;
        const scroll = modal.scrollTop;
        chat.hidden = true;
        modal.appendChild(form);
        closeModalCallback = dismissed;
        if (window.padNavigation) window.padNavigation.changed();
        return () => {
            if (!form.closest(".modal")) return;
            form.remove();
            modal.classList.remove("mirror-expanded");
            chat.hidden = false;
            modal.scrollTop = scroll;
            closeModalCallback = null;
            if (window.padNavigation) window.padNavigation.changed();
            dismissed();
        };
    }

    function open() {
        if (call) {
            if (call.sender) stop(call);
            return;
        }
        if (!connection || !connection.connected) return alertError("Waiting for a connection to GuyStation.");
        if (picker || makingRequest || document.querySelector(".modal > :not(#messaging-form)")) return;
        const form = document.createElement("div");
        form.id = "mirror-picker";
        form.appendChild(createFormTitle("Cast"));
        const name = element(form, "label", "This Device");
        const input = element(name, "input");
        input.type = "text";
        input.maxLength = 48;
        input.value = deviceName();
        input.onchange = () => {
            const value = input.value.trim().replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, "");
            if (!value) { input.value = deviceName(); return; }
            input.value = value;
            try { localStorage.setItem(isServer ? "guystationCastTVName" : "guystationCastName", value); }
            catch (_) { /* The name still works for this connection. */ }
            connection.emit("mirror-register", {name: value});
        };
        const canMirror = typeof RTCPeerConnection !== "undefined" &&
            navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia;
        const target = element(form, "label", "Cast To");
        const select = element(target, "select");
        select.id = "mirror-destination";
        const sound = element(form, "label", "Include Sound");
        const audio = element(sound, "input");
        audio.type = "checkbox";
        audio.checked = true;
        const note = element(form, "p");
        note.setAttribute("role", "status");
        const actions = element(form, "div", null, "mirror-actions");
        const cancel = button(actions, canMirror ? "Cancel" : "Done", () => close());
        cancel.className = "pad-cancel";
        const share = button(actions, "Share Screen", async () => {
            const id = select.value;
            if (!canMirror || share.disabled || !id || call) return;
            const current = call = {sender: true, name: select.selectedOptions[0].textContent, note};
            share.disabled = select.disabled = input.disabled = audio.disabled = true;
            note.textContent = "Waiting for your screen selection…";
            try {
                // Call the browser picker directly from the click. No device
                // can cause another browser to start sharing its screen.
                const stream = await navigator.mediaDevices.getDisplayMedia({
                    video: {frameRate: {ideal: 30, max: 60}}, audio: audio.checked, selfBrowserSurface: "include"
                });
                if (call !== current) return stream.getTracks().forEach(track => track.stop());
                current.stream = stream;
                const track = stream.getVideoTracks()[0];
                if (!track || track.readyState !== "live") throw new Error("No video");
                track.onended = () => stop(current);
                requestCast(current, {id});
            } catch (err) {
                if (call !== current) return;
                stop(current, null);
                if (err.name !== "NotAllowedError" && err.name !== "AbortError") {
                    alertError("Use a click or tap to share a screen in this browser.");
                }
            }
        });
        function update() {
            share.disabled = !select.value;
            note.textContent = typeof RTCPeerConnection === "undefined" ? "This browser doesn’t support live screen sharing." :
                !canMirror ? "This browser can receive a cast. To share a screen, use a supported desktop browser on HTTPS or localhost." :
                !select.options.length || (select.disabled && select.options.length === 1) ?
                "Open GuyStation on another device. It will appear here automatically." :
                select.disabled ? "All other screens are busy." :
                isServer ? "Share the TV display, including anything you open next. The other device must accept." :
                "The other device must accept. Audio is shared when the browser supports it.";
        }
        target.hidden = sound.hidden = share.hidden = !canMirror;
        youtubeControls(form);
        select.onchange = update;
        const clear = () => {
            if (!picker || picker.form !== form) return;
            picker = null;
            if (call && call.sender && !call.peer) stop(call);
        };
        function refresh() {
            if (!canMirror || call) return;
            connection.emit("mirror-list", devices => {
                if (!picker || picker.form !== form || call) return;
                const before = select.value;
                select.textContent = "";
                // A disappearing device must never retarget a pending choice.
                const available = devices.filter(device => !device.busy);
                const matched = available.some(device => device.id === before);
                const single = !before && available.length === 1;
                if (!matched && !single) {
                    const text = !devices.length ? "No other devices" : !available.length ? "All screens busy" : "Choose a screen";
                    element(select, "option", text).value = "";
                }
                for (const device of devices) {
                    const option = element(select, "option", device.name + (device.busy ? " (busy)" : ""));
                    option.value = device.id;
                    option.disabled = device.busy;
                }
                select.value = matched ? before : single ? available[0].id : "";
                select.disabled = !available.length;
                update();
            });
        }
        update();
        const close = showPanel(form, clear);
        picker = {form, close, refresh};
        refresh();
    }

    function requestCast(current, data) {
        current.note.textContent = "Waiting for " + current.name + " to accept…";
        current.timer = setTimeout(() => stop(current, "timeout"), 50000);
        connection.emit("mirror-invite", data, reply => {
            if (call !== current) {
                if (reply.session) connection.emit("mirror-stop", {session: reply.session});
            } else if (reply.error) {
                stop(current, null);
                alertError(reply.error);
            } else current.session = reply.session;
        });
    }

    function invite({session, name}) {
        // Both people may have opened Cast to check their device names.
        // Never replace an unrelated dialog or a video being watched.
        const modal = document.querySelector(".modal");
        if (call || makingRequest || gameInputActive || shadowViewer || pendingScreencastOpen ||
            screencastViewerId || (isServer && fullscreenPip) || document.querySelector(".black-background") ||
            (modal && !modal.querySelector("#messaging-form") && (!picker || picker.form.parentElement !== modal)) ||
            typeof RTCPeerConnection === "undefined") {
            connection.emit("mirror-stop", {session, reason: "busy"});
            return;
        }
        if (picker) picker.close();
        const current = call = {session};
        const form = current.form = document.createElement("div");
        form.id = "mirror-invite";
        form.appendChild(createFormTitle("Incoming Cast"));
        element(form, "p", name + " wants to share a live video with you.");
        const actions = element(form, "div", null, "mirror-actions");
        button(actions, "Decline", () => stop(current, "declined")).className = "pad-cancel";
        const accept = button(actions, "Accept", () => {
            if (call !== current || accept.disabled) return;
            if (gameInputActive || makingRequest) return stop(current, "busy");
            accept.disabled = true;
            form.textContent = "";
            form.id = "mirror-viewer";
            const modal = form.closest(".modal");
            modal.classList.add("mirror-expanded");
            const video = current.video = element(form, "video");
            video.playsInline = video.autoplay = true;
            const status = current.status = element(form, "p", "Connecting…");
            const controls = element(form, "div", null, "mirror-actions");
            const audio = current.audio = button(controls, "Mute", () => {
                video.muted = !video.muted;
                audio.textContent = video.muted ? "Unmute" : "Mute";
                video.play().catch(() => {});
            });
            audio.hidden = true;
            const showControls = () => {
                form.classList.remove("idle");
                clearTimeout(current.fade);
                current.fade = setTimeout(() => form.classList.add("idle"), 3000);
            };
            form.onpointermove = form.onpointerdown = showControls;
            video.onplaying = () => { status.hidden = true; showControls(); };
            if (form.requestFullscreen && !document.fullscreenElement) {
                const expand = button(controls, "Fullscreen", () => {
                    if (document.fullscreenElement === form) document.exitFullscreen().catch(() => {});
                    else form.requestFullscreen().catch(() => {});
                });
                form.onfullscreenchange = () => {
                    expand.textContent = document.fullscreenElement === form ? "Exit Fullscreen" : "Fullscreen";
                    showControls();
                };
            }
            button(controls, "Stop", () => stop(current)).className = "pad-cancel";
            current.timer = setTimeout(() => stop(current, "failed"), 25000);
            connection.emit("mirror-accept", {session});
        });
        current.closePanel = showPanel(form, () => stop(current, current.video ? "ended" : "declined"));
    }

    async function connect(current) {
        clearTimeout(current.timer);
        current.timer = setTimeout(() => stop(current, "failed"), 25000);
        current.pending = [];
        current.queue = Promise.resolve();
        const peer = current.peer = new RTCPeerConnection({iceServers: [{urls: "stun:stun.l.google.com:19302"}]});
        peer.onicecandidate = ({candidate}) => {
            if (candidate && call === current) connection.emit("mirror-signal", {session: current.session, candidate});
        };
        peer.onconnectionstatechange = () => {
            if (call !== current) return;
            if (peer.connectionState === "connected") clearTimeout(current.timer);
            if (peer.connectionState === "failed" || peer.connectionState === "closed") stop(current, "failed");
            if (peer.connectionState === "disconnected") {
                clearTimeout(current.timer);
                current.timer = setTimeout(() => stop(current, "disconnected"), 8000);
            }
        };
        if (current.sender) {
            if (picker) picker.close();
            updateButtons();
            const indicator = current.indicator = button(document.body, "Stop Casting", () => stop(current));
            indicator.id = "mirror-stop";
            indicator.title = "Casting to " + current.name;
            for (const track of current.stream.getTracks()) {
                peer.addTransceiver(track, {direction: "sendonly", streams: [current.stream]});
            }
            await describe(current, await peer.createOffer());
        } else {
            const video = current.video;
            video.srcObject = new MediaStream();
            peer.ontrack = ({track, receiver}) => {
                if (call !== current) return;
                if ("jitterBufferTarget" in receiver) receiver.jitterBufferTarget = 0;
                else if ("playoutDelayHint" in receiver) receiver.playoutDelayHint = 0;
                video.srcObject.addTrack(track);
                if (track.kind === "audio") current.audio.hidden = false;
                track.onended = () => { if (track.kind === "video") stop(current); };
                video.play().catch(() => {
                    if (call !== current || !video.paused) return;
                    video.muted = true;
                    current.audio.textContent = "Unmute";
                    video.play().catch(() => { current.status.textContent = "Tap to play"; });
                });
            };
            current.status.onclick = () => video.play().catch(() => {});
        }
    }

    async function describe(current, description) {
        await current.peer.setLocalDescription(description);
        if (call === current) connection.emit("mirror-signal", {session: current.session, description});
    }

    async function signal(current, {description, candidate}) {
        if (current !== call) return;
        const peer = current.peer;
        if (candidate) {
            if (peer.remoteDescription) await peer.addIceCandidate(candidate);
            else current.pending.push(candidate);
            return;
        }
        await peer.setRemoteDescription(description);
        for (const ice of current.pending.splice(0)) await peer.addIceCandidate(ice);
        if (!current.sender) await describe(current, await peer.createAnswer());
    }

    function stop(current, reason = "ended", notify = true) {
        if (call !== current) return;
        call = null;
        clearTimeout(current.timer);
        clearTimeout(current.fade);
        if (notify && current.session && connection.connected) connection.emit("mirror-stop", {session: current.session, reason});
        if (current.indicator) current.indicator.remove();
        if (current.sender) updateButtons();
        if (current.peer) current.peer.close();
        if (current.stream) current.stream.getTracks().forEach(track => track.stop());
        if (current.video) {
            current.form.onfullscreenchange = current.form.onpointermove = current.form.onpointerdown = null;
            if (document.fullscreenElement === current.form) document.exitFullscreen().catch(() => {});
            current.video.srcObject = null;
        }
        if (picker) picker.close();
        if (current.closePanel) current.closePanel();
        if (reason && (!notify || reason === "failed" || reason === "timeout")) createToast(reasons[reason]);
    }

    return {attach, open, updateButtons, active: () => !!call};
})();
