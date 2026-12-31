// The TV keeps its native PiP tab. Other destinations use the Cast device
// directory and a separate player with no controller channel.
window.devicePip = (() => {
    "use strict";
    let connection, current, picker;
    const messages = {
        busy: "Refresh GuyStation on the receiving screen to enable PiP over a game.",
        occupied: "Stop the existing Picture in Picture session first.",
        unavailable: "That video source is unavailable to the player on the receiving screen.",
        unsupported: "That browser does not support streaming a Browser video.",
        declined: "Picture in Picture declined.",
        timeout: "Picture in Picture timed out.",
        disconnected: "The other device disconnected.",
        failed: "Couldn’t play this video. Check the link, sign-in and video format.",
        ended: "Picture in Picture stopped."
    };

    function attach(socket) {
        connection = socket;
        const register = () => {
            socket.emit("pip-register", {tv: isServer});
            refresh();
        };
        socket.on("connect", register);
        if (socket.connected) register();
        socket.on("mirror-changed", refresh);
        socket.on("pip-invite", invite);
        socket.on("pip-accepted", ({session, kind, url}) => {
            if (!current || current.session !== session || current.accepted) return;
            current.accepted = true;
            current.kind = kind;
            if (current.receiver) {
                if (current.sender && picker && picker.select.value === current.target) closeModal(true);
                showPlayer(current, url);
            }
            refresh();
        });
        socket.on("pip-control", ({session, action}) => {
            if (current && current.session === session && current.player) current.player.control(action);
        });
        socket.on("pip-ended", ({session, reason, error}) => {
            if (current && current.session === session) end(current, reason, false, error);
        });
        socket.on("disconnect", () => {
            if (current) end(current, "disconnected", false);
            if (picker) picker.populate([]);
        });
        window.addEventListener("pagehide", () => { if (current) end(current); });
    }

    function refresh() {
        if (!picker || !connection || !connection.connected) return;
        const view = picker;
        connection.emit("pip-list", devices => {
            if (picker === view && connection.connected) view.populate(devices);
        });
    }

    function bind(form, select) {
        const status = document.createElement("p");
        status.id = "pip-status";
        status.setAttribute("role", "status");
        select.parentElement.after(status);
        const options = form.querySelectorAll(".pip-controls button, .pip-actions button:first-child");
        const radio = form.querySelector("#pip-mute-video-input");
        const view = picker = {select, populate};
        if (current && current.sender) {
            select.add(new Option(current.name, current.target));
            select.value = current.target;
            if (current.muteMode === "browser") radio.checked = true;
        }
        function update() {
            const target = select.value;
            const active = current && current.sender && current.target === target;
            status.textContent = target === "tv" ? "" : !target ? "That device disconnected. Choose a destination." :
                active ? (current.accepted ? "Connected to " : "Waiting for ") + current.name + (current.accepted ? "" : "…") :
                "";
            for (const button of options) {
                button.disabled = target !== "tv" && !(active && (current.accepted || !button.closest(".pip-controls")));
            }
            for (const button of form.querySelectorAll(".pip-source, .pip-actions button:last-child")) {
                button.disabled = !target || !!(active && !current.accepted);
            }
        }
        function populate(devices) {
            const before = select.value;
            const tv = devices.find(d => d.tv);
            select.replaceChildren(new Option(tv ? tv.name : "GuyStation", "tv"));
            for (const device of devices) {
                if (device.tv) continue;
                const busy = device.busy && !(current && current.sender && current.target === device.id);
                const option = new Option((device.self ? "This Device" : device.name) + (busy ? " (PiP in use)" : ""), device.id);
                if (device.self) option.dataset.self = "true";
                option.disabled = busy;
                select.add(option);
            }
            // A departed receiver must never turn a queued Stop into a TV Stop.
            if (![...select.options].some(o => o.value === before && !o.disabled)) {
                const unavailable = new Option("Choose a Device", "");
                unavailable.disabled = true;
                select.add(unavailable);
                select.value = "";
            } else select.value = before;
            update();
        }
        select.onchange = update;
        update();
        refresh();
        return () => { if (picker === view) picker = null; };
    }

    function control(call, action) {
        if (call !== current || !call.accepted || !connection.connected) return;
        if (action === "game" || action === "browser") call.muteMode = action;
        connection.emit("pip-control", {session: call.session, action});
    }

    function send(target, action, source, muteMode) {
        if (!target || !connection || !connection.connected) return alertError("Choose an available device.");
        const same = current && current.sender && current.target === target;
        if (action !== "start") {
            if (!same) return alertError("Start Picture in Picture on this device first.");
            if (action === "stop") return end(current);
            return control(current, action === "mute" ? muteMode : action);
        }
        const key = JSON.stringify(source);
        if (same && current.key === key && current.muteMode !== muteMode) return control(current, muteMode);
        if (current && !current.sender) return alertError("Close the current picture first.");
        if (current) end(current);
        const name = picker.select.selectedOptions[0].textContent;
        const call = current = {sender: true, target, key, name, muteMode};
        refresh();
        const data = {id: target, source: {...source, ...shadowPlayerContext()}, muteMode};
        connection.emit("pip-invite", data, reply => {
            if (call !== current) {
                if (reply.session && connection.connected) connection.emit("pip-stop", {session: reply.session});
                return;
            }
            if (reply.error) {
                end(call);
                return alertError(reply.error);
            }
            call.session = reply.session;
        });
    }

    function invite({session, kind, self, muteMode}) {
        // The picture is a separate overlay. Receiving one never needs to
        // close the current viewer, change controllers or dismiss a dialog.
        const reject = reason => connection.emit("pip-stop", {session, reason});
        if (isServer || !systemsDict || !systemsDict[kind === "video" ? "media" : "browser"]) return reject("unavailable");
        if (kind === "browser" && typeof RTCPeerConnection === "undefined") return reject("unsupported");
        if (self ? !current || current.session !== session : current) return reject("occupied");
        if (self) current.receiver = true;
        else current = {receiver: true, session, muteMode};
        connection.emit("pip-accept", {session});
    }

    function end(call, reason = "ended", notify = true, error) {
        if (call !== current) return;
        current = null;
        if (notify && call.session && connection.connected) connection.emit("pip-stop", {session: call.session, reason});
        if (call.player) call.player.close();
        if (!notify || reason === "failed" || reason === "timeout") createToast(error || messages[reason] || messages.ended);
        refresh();
    }

    // Browser videos come from the station's isolated tab. Never request a
    // microphone, camera, desktop capture or a virtual controller on this device.
    function watch(call, video) {
        const peer = new RTCPeerConnection({iceServers: [{urls: "stun:stun.l.google.com:19302"}]});
        const pending = [];
        const {session} = call;
        const fail = () => end(call, "failed");
        const signal = async message => {
            if (current !== call || message.session !== session) return;
            try {
                if (message.candidate) {
                    if (peer.remoteDescription) await peer.addIceCandidate(message.candidate);
                    else pending.push(message.candidate);
                } else {
                    await peer.setRemoteDescription(message.description);
                    for (const ice of pending.splice(0)) await peer.addIceCandidate(ice);
                    await peer.setLocalDescription(await peer.createAnswer());
                    if (current === call) connection.emit("pip-signal", {session, description: peer.localDescription});
                }
            } catch (_) { fail(); }
        };
        peer.ontrack = event => {
            if (current === call && event.streams[0] && video.srcObject !== event.streams[0]) video.srcObject = event.streams[0];
        };
        peer.onicecandidate = ({candidate}) => {
            if (current === call && candidate) connection.emit("pip-signal", {session, candidate});
        };
        peer.onconnectionstatechange = () => { if (peer.connectionState === "failed") fail(); };
        connection.on("pip-signal", signal);
        return () => {
            connection.off("pip-signal", signal);
            peer.close();
        };
    }

    function showPlayer(call, url) {
        const panel = document.createElement("aside");
        panel.id = "device-pip";
        panel.setAttribute("aria-label", "Picture in Picture");
        const video = document.createElement("video");
        video.autoplay = video.playsInline = true;
        const status = document.createElement("span");
        status.textContent = "Starting video…";
        const tools = document.createElement("div");
        const fail = () => end(call, "failed");
        const action = (icon, title, click) => {
            const button = createButton('<i class="fas fa-' + icon + '"></i>', click);
            button.classList.add("no-top");
            button.title = title;
            button.setAttribute("aria-label", title);
            tools.appendChild(button);
            return button;
        };
        let paused = false, timer, unwatch;
        const waiting = setTimeout(() => end(call, "timeout"), 90000);
        const play = action("pause", "Pause", () => {
            if (video.paused) video.play().catch(() => {});
            control(call, paused ? "play" : "pause");
        });
        const mute = action("volume-up", "Mute Video", () => control(call, video.muted ? "game" : "browser"));
        const expand = action("expand", "Fullscreen", () => control(call, "fullscreen"));
        if (document.pictureInPictureEnabled && video.requestPictureInPicture) {
            action("clone", "Pop Out", () => {
                if (!video.videoWidth) return;
                const request = document.pictureInPictureElement === video ? document.exitPictureInPicture() : video.requestPictureInPicture();
                request.catch(() => createToast("Pop out is unavailable in this browser."));
            });
        }
        action("times", "Stop", () => end(call));
        function update(button, icon, title) {
            button.title = title;
            button.setAttribute("aria-label", title);
            button.firstChild.className = "fas fa-" + icon;
        }
        function showTools() {
            clearTimeout(timer);
            panel.classList.remove("idle");
            timer = setTimeout(() => panel.classList.add("idle"), 3000);
        }
        // Mute only playback on this receiver. Preserve the user's own
        // choices when the PiP ends, even if a viewer was opened afterwards.
        const muted = new Set();
        function audio() {
            video.muted = call.muteMode === "browser";
            update(mute, video.muted ? "volume-mute" : "volume-up", video.muted ? "Unmute Video" : "Mute Video");
            if (video.muted) restore();
            else {
                for (const el of document.querySelectorAll(".screencast-wrapper audio, #remote-media-form video, #mirror-viewer video")) {
                    if (el !== video && !el.muted) { muted.add(el); el.muted = true; }
                }
            }
        }
        function restore() {
            for (const el of muted) if (el.isConnected && !el.closest(".controller-only")) el.muted = false;
            muted.clear();
        }
        function apply(action) {
            if (action === "fullscreen") {
                const full = panel.classList.toggle("expanded");
                update(expand, full ? "compress" : "expand", full ? "Exit Fullscreen" : "Fullscreen");
            } else if (action === "game" || action === "browser") {
                call.muteMode = action;
                audio();
            } else if (action === "play" || action === "pause") {
                paused = action === "pause";
                update(play, paused ? "play" : "pause", paused ? "Play" : "Pause");
                if (paused && call.kind === "video") video.pause();
                else if (!paused) video.play().catch(() => {});
            }
            showTools();
        }
        panel.append(video, status, tools);
        panel.onclick = e => e.stopPropagation();
        panel.onpointermove = panel.onpointerdown = showTools;
        enableDrag(panel);
        function showAboveGame() {
            // Fullscreen makes elements outside the viewer inert, even a
            // visible popover. Keep the controls inside its input surface.
            const full = document.fullscreenElement || document.webkitFullscreenElement;
            const host = full && !full.matches("html,video,audio,iframe,canvas,img") ? full : document.body;
            if (panel.showPopover && panel.matches(":popover-open")) panel.hidePopover();
            if (panel.parentNode !== host) {
                if (host.moveBefore && panel.isConnected) host.moveBefore(panel, null);
                else {
                    host.appendChild(panel);
                    // Reparenting can pause a playing video in older browsers.
                    if (!paused && video.readyState >= 2) video.play().catch(() => {});
                }
            }
            if (panel.showPopover) {
                panel.popover = "manual";
                panel.showPopover();
            }
        }
        showAboveGame();
        document.addEventListener("fullscreenchange", showAboveGame);
        document.addEventListener("webkitfullscreenchange", showAboveGame);
        document.addEventListener("play", audio, true);
        audio();
        call.player = {control: apply, muted, audio, close() {
            clearTimeout(waiting);
            clearTimeout(timer);
            document.removeEventListener("fullscreenchange", showAboveGame);
            document.removeEventListener("webkitfullscreenchange", showAboveGame);
            document.removeEventListener("play", audio, true);
            if (unwatch) unwatch();
            video.onended = video.onerror = video.onloadeddata = null;
            video.pause();
            video.srcObject = null;
            video.removeAttribute("src");
            video.load();
            panel.remove();
            restore();
        }};
        video.onended = () => end(call);
        video.onerror = fail;
        video.onplaying = () => { clearTimeout(waiting); status.hidden = true; showTools(); };
        // Some browsers require another tap if the website took a while to start.
        video.onloadeddata = () => video.play().catch(() => {
            if (call !== current || !video.paused || paused) return;
            clearTimeout(waiting);
            status.textContent = "Tap to play";
            status.hidden = false;
            status.onclick = () => video.play().catch(fail);
        });
        try {
            if (call.kind === "video") video.src = url;
            else unwatch = watch(call, video);
        } catch (_) { fail(); }
    }

    function enableDrag(panel) {
        let drag;
        panel.addEventListener("pointerdown", e => {
            if (e.target.tagName !== "VIDEO" || panel.classList.contains("expanded")) return;
            drag = {x: e.clientX - panel.offsetLeft, y: e.clientY - panel.offsetTop};
            panel.setPointerCapture(e.pointerId);
        });
        panel.addEventListener("pointermove", e => {
            if (drag && panel.hasPointerCapture(e.pointerId)) {
                panel.style.setProperty("--pip-x", e.clientX - drag.x + "px");
                panel.style.setProperty("--pip-y", e.clientY - drag.y + "px");
                panel.classList.add("moved");
            }
        });
        panel.onlostpointercapture = () => { drag = null; };
    }

    // Controller-only mode and the Shadow mute checkbox have their own
    // preferences. Never save a temporary PiP mute as the user's choice.
    function ownsMute(el) {
        return !!(current && current.player && current.player.muted.has(el));
    }
    function refreshAudio(changed) {
        if (!current || !current.player) return;
        if (changed) current.player.muted.delete(changed);
        current.player.audio();
    }

    return {attach, bind, send, ownsMute, refreshAudio, receiving: () => !!(current && current.receiver)};
})();
