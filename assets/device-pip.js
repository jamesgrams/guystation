// The TV keeps its native PiP tab. Other destinations use the Cast device
// directory and a separate, consent-bound player with no controller channel.
window.devicePip = (() => {
    "use strict";
    let connection, current, picker;
    const messages = {
        busy: "That screen is busy. Leave its GuyStation menu open and try again.",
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
        socket.on("pip-ended", ({session, reason}) => {
            if (current && current.session === session) end(current, reason, false);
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
                select.selectedOptions[0].dataset.self ? "" : "The other device will be asked to accept.";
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
            select.replaceChildren(new Option(tv ? tv.name : "GuyStation TV", "tv"));
            for (const device of devices) {
                if (device.tv) continue;
                const busy = device.busy && !(current && current.sender && current.target === device.id);
                const option = new Option((device.self ? "This Device" : device.name) + (busy ? " (busy)" : ""), device.id);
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

    function invite({session, name, kind, title, self, muteMode}) {
        const modal = document.querySelector(".modal");
        const chat = modal && modal.querySelector("#messaging-form");
        const unavailable = !systemsDict || !systemsDict[kind === "video" ? "media" : "browser"] ||
            (kind === "browser" && typeof RTCPeerConnection === "undefined");
        if (isServer || unavailable || (self ? !current || current.session !== session : current ||
            makingRequest || gameInputActive || shadowViewer || pendingScreencastOpen || screencastViewerId ||
            document.querySelector(".black-background") || (modal && (!chat || chat.hidden)))) {
            connection.emit("pip-stop", {session, reason: "busy"});
            return;
        }
        if (self) {
            current.receiver = true;
            return connection.emit("pip-accept", {session});
        }
        const call = current = {receiver: true, session, muteMode};
        const form = document.createElement("div");
        form.id = "pip-invite";
        const text = document.createElement("p");
        text.textContent = name + " wants to play “" + title + "” in Picture in Picture.";
        const actions = document.createElement("div");
        actions.className = "mirror-actions";
        const decline = createButton("Decline", () => end(call, "declined"));
        decline.className = "pad-cancel";
        const accept = createButton("Accept", () => {
            if (current !== call || makingRequest) return;
            call.dismiss();
            connection.emit("pip-accept", {session});
        });
        actions.append(decline, accept);
        form.append(createFormTitle("Incoming Picture in Picture"), text, actions);
        const dismissed = () => { if (call.dismiss) end(call, "declined"); };
        // Keep the conversation and unsent draft intact while inviting.
        if (chat) {
            chat.hidden = true;
            modal.appendChild(form);
            closeModalCallback = dismissed;
            if (window.padNavigation) window.padNavigation.changed();
        } else launchModal(form, dismissed);
        call.dismiss = () => {
            call.dismiss = null;
            if (!form.closest(".modal")) return;
            if (!chat) return closeModal(true);
            form.remove();
            chat.hidden = false;
            closeModalCallback = null;
            if (window.padNavigation) window.padNavigation.changed();
        };
    }

    function end(call, reason = "ended", notify = true) {
        if (call !== current) return;
        current = null;
        if (notify && call.session && connection.connected) connection.emit("pip-stop", {session: call.session, reason});
        if (call.dismiss) call.dismiss();
        if (call.player) call.player.close();
        if (!notify || reason === "failed" || reason === "timeout") createToast(messages[reason] || messages.ended);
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
                for (const el of document.querySelectorAll(".screencast-wrapper audio, #remote-media-form video")) {
                    if (!el.muted) { muted.add(el); el.muted = true; }
                }
            }
        }
        function restore() {
            for (const el of muted) if (el.isConnected) el.muted = false;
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
        document.body.appendChild(panel);
        enableDrag(panel);
        function showAboveGame() {
            if (!panel.showPopover) return;
            panel.popover = "manual";
            if (panel.matches(":popover-open")) panel.hidePopover();
            panel.showPopover();
        }
        showAboveGame();
        document.addEventListener("fullscreenchange", showAboveGame);
        document.addEventListener("play", audio, true);
        audio();
        call.player = {control: apply, close() {
            clearTimeout(waiting);
            clearTimeout(timer);
            document.removeEventListener("fullscreenchange", showAboveGame);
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

    return {attach, bind, send, receiving: () => !!(current && current.receiver)};
})();
