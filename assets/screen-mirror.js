// A mirror is a one-way WebRTC call. It never joins the TV screencast,
// allocates a controller or handles keyboard/mouse messages from a peer.
window.screenMirror = (() => {
    "use strict";
    let connection, call, picker, registeredName;
    // This is a display label, never a routing address or a credential.
    let code;
    const newCode = () => crypto.getRandomValues(new Uint16Array(1))[0].toString(16).toUpperCase().padStart(4, "0");
    const codeKey = () => isServer ? "guystationCastTVCode" : "guystationCastCode";
    const validCode = value => typeof value === "string" && /^[0-9A-F]{4}$/.test(value);

    function savedCode() {
        let primary, tab;
        try {
            primary = localStorage.getItem(codeKey());
            if (!validCode(primary)) {
                primary = newCode();
                localStorage.setItem(codeKey(), primary);
            }
        } catch (_) { /* Private browsing may disable persistent storage. */ }
        try { tab = sessionStorage.getItem(codeKey()); } catch (_) {}
        return validCode(tab) ? tab : primary || newCode();
    }

    function distinguishWindows(socket, id) {
        if (!socket.connected || socket.id !== id) return;
        // The directory lists connected pages in registration order. Keep
        // the first window's code, even if another tab cloned its storage.
        socket.emit("pip-list", screens => {
            if (!socket.connected || socket.id !== id) return;
            const index = screens.findIndex(screen => screen.self);
            if (index < 1 || !screens.slice(0, index).some(screen => screen.name.endsWith(" · " + code))) return;
            const taken = new Set(screens.map(screen => screen.name.slice(-4)));
            do { code = newCode(); } while (taken.has(code));
            // Reload this window with its own code without changing the
            // default that other windows will use when the browser restarts.
            try { sessionStorage.setItem(codeKey(), code); } catch (_) {}
            registerName(registeredName);
            const label = document.querySelector("#mirror-picker .device-code");
            if (label) label.textContent = "This Device · " + code;
        });
    }
    const reasons = {
        busy: "That device already has a cast. Stop it before starting another.",
        form: "Finish or close the open form on the receiving screen first.",
        hidden: "Switch back to GuyStation on the receiving screen before casting.",
        starting: "The receiving screen is changing players. Try casting again in a moment.",
        unsupported: "That browser can’t receive a live cast.",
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

    // The Android wrapper supplies a main-frame message port on GuyStation
    // only. The page handles invitations and signaling. The foreground
    // service owns Android's projection token and the one-way media tracks.
    function sendAndroid(current, type, data = {}) {
        current.android.postMessage(JSON.stringify({...data, type, id: current.id}));
    }

    function androidEvent(event) {
        const current = call;
        if (!current || !current.android || !event || current.id !== event.id) return;
        if (event.type === "ready" && current.destination) {
            clearTimeout(current.timer);
            requestCast(current, {id: current.destination});
            delete current.destination;
        } else if (event.type === "signal" && current.peer) {
            const {description, candidate} = event;
            if (description || candidate) connection.emit("mirror-signal", {session: current.session, description, candidate});
        } else if (event.type === "connected" && current.peer) {
            clearTimeout(current.timer);
        } else if (event.type === "audio-denied") {
            createToast("Sharing without sound. Allow audio recording in Android settings to include playback.");
        } else if (event.type === "audio-unavailable") {
            createToast("Android couldn’t capture playback audio. Sharing video only.");
        } else if (event.type === "failed" || event.type === "ended" || event.type === "denied") {
            stop(current, event.type === "failed" ? "failed" : "ended");
        }
    }

    function deviceName() {
        const agent = navigator.userAgent;
        const platform = isServer ? "GuyStation" : /iPhone/.test(agent) ? "iPhone" :
            /iPad/.test(agent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ? "iPad" :
            /Android/.test(agent) ? "Android" : /Macintosh/.test(agent) ? "Mac" :
            /Windows/.test(agent) ? "Windows" : /Linux/.test(agent) ? "Linux" : "Browser";
        try {
            const saved = localStorage.getItem(isServer ? "guystationCastTVName" : "guystationCastName");
            if (saved && !(isServer && /^(?:GuyStation )?TV$/i.test(saved))) return saved;
        } catch (_) { /* Private browsing can disable storage. */ }
        return platform;
    }

    function identify(node) {
        node.classList.add("device-identity");
        node.textContent = "This Device · " + (registeredName || deviceName()) + " · " + code;
        return node;
    }

    function registerName(name) {
        registeredName = name.slice(0, 41).trim();
        connection.emit("mirror-register", {name: registeredName + " · " + code});
        document.querySelectorAll(".device-identity").forEach(identify);
    }

    function attach(socket) {
        connection = socket;
        if (!code) code = savedCode();
        function register() {
            registerName(deviceName());
            // Wait for the other connect listeners to register PiP before
            // asking for the directory, which includes this page's position.
            const id = socket.id;
            Promise.resolve().then(() => distinguishWindows(socket, id));
            if (picker) picker.refresh();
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
            if (picker && picker.gallery) picker.gallery();
            else if (picker) picker.close();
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
            element(form, "small", "For YouTube, enable Receive YouTube on GuyStation in Messages → Cast. Then use the Cast button in the YouTube app on the same Wi-Fi.");
            return;
        }
        const group = element(form, "div", null, "youtube-cast");
        const toggle = element(element(group, "label", "Receive YouTube"), "input");
        toggle.type = "checkbox";
        toggle.id = "receive-youtube";
        const help = element(group, "small");
        const launch = button(group, "Open YouTube on GuyStation", async () => {
            launch.disabled = true;
            try {
                if (!await window.guystationYoutubeCast("open")) createToast("Quit the current game or video before opening YouTube.");
            } catch (_) { createToast("Couldn’t open YouTube on GuyStation."); }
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
                    "Let anyone on your local network start YouTube from their phone while GuyStation is idle.";
            } catch (_) {
                toggle.checked = false;
                help.textContent = "Couldn’t start YouTube discovery. Check GuyStation’s network connection and try again.";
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

    // Android's share grant is consumed only by a user tap on the matching
    // Cast button. Opening a share must never hang up an existing viewer.
    function openGallery(token, video) {
        if (call || !connection || !connection.connected || makingRequest) return false;
        if (picker) picker.close();
        open({token, video});
        return !!picker;
    }

    // Send decoded frames over the existing one-way WebRTC call.
    // The media file stays on this device. No URL, upload or file channel.
    async function prepareGallery(current, file, sound) {
        const video = file.type.startsWith("video/");
        if (!video && !file.type.startsWith("image/")) throw new Error("Unsupported file");
        const url = URL.createObjectURL(file);
        const source = document.createElement(video ? "video" : "img");
        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d", {alpha: false});
        let audio, timer, controls;
        current.disposeGallery = () => {
            clearInterval(timer);
            if (controls) controls.remove();
            if (audio) audio.close().catch(() => {});
            if (video) source.pause();
            source.removeAttribute("src");
            if (video) source.load();
            URL.revokeObjectURL(url);
            if (window.GuyStationMirror) window.GuyStationMirror.postMessage("gallery-stop");
        };
        if (video) {
            source.playsInline = true;
            source.preload = "auto";
            source.muted = !sound;
            if (sound) {
                audio = new AudioContext();
                const output = audio.createMediaStreamDestination();
                audio.createMediaElementSource(source).connect(output);
                current.galleryAudio = output.stream.getAudioTracks()[0];
                audio.resume().catch(() => {});
            }
        }
        await new Promise((resolve, reject) => {
            if (video) source.onloadeddata = resolve;
            else source.onload = resolve;
            source.onerror = reject;
            source.src = url;
        });
        if (call !== current) return;
        const w = video ? source.videoWidth : source.naturalWidth;
        const h = video ? source.videoHeight : source.naturalHeight;
        if (!w || !h) throw new Error("No picture");
        const scale = Math.min(1, 1920 / Math.max(w, h));
        canvas.width = Math.max(2, Math.round(w * scale / 2) * 2);
        canvas.height = Math.max(2, Math.round(h * scale / 2) * 2);
        const draw = () => context.drawImage(source, 0, 0, canvas.width, canvas.height);
        const stream = current.stream = canvas.captureStream(video ? 30 : 2);
        if (current.galleryAudio) stream.addTrack(current.galleryAudio);
        draw();
        current.startGallery = () => {
            if (current.galleryStarted) return;
            current.galleryStarted = true;
            if (window.GuyStationMirror) window.GuyStationMirror.postMessage("gallery-start");
            timer = setInterval(draw, video ? 33 : 500);
            draw();
            if (!video) return;
            source.onended = () => stop(current);
            source.onerror = () => stop(current, "failed");
            controls = element(document.body, "div", null, "mirror-actions");
            controls.style.cssText = "position:fixed;bottom:72px;left:50%;transform:translateX(-50%);width:min(360px,90%);z-index:1000;padding:8px;border-radius:12px;background:#191919ed;align-items:center";
            const play = button(controls, "Pause", () => {
                if (source.paused) source.play().catch(() => stop(current, "failed"));
                else source.pause();
            });
            source.onplay = () => { play.textContent = "Pause"; };
            source.onpause = () => { play.textContent = "Play"; };
            const seek = element(controls, "input");
            seek.setAttribute("aria-label", "Video position");
            seek.type = "range";
            seek.style.width = "65%";
            seek.min = 0;
            seek.max = source.duration;
            seek.step = 0.1;
            seek.value = 0;
            seek.disabled = !Number.isFinite(source.duration);
            seek.oninput = () => { source.currentTime = Number(seek.value); };
            source.ontimeupdate = () => { seek.value = source.currentTime; };
            source.play().catch(() => { play.textContent = "Play"; });
        };
    }

    function open(gallery) {
        if (call) {
            if (call.sender) stop(call);
            return;
        }
        if (!connection || !connection.connected) return alertError("Waiting for a connection to GuyStation.");
        if (picker || makingRequest || document.querySelector(".modal > :not(#messaging-form)")) return;
        const form = document.createElement("div");
        form.id = "mirror-picker";
        form.appendChild(createFormTitle("Cast"));
        const name = element(form, "label");
        element(name, "span", "This Device · " + code, "device-code");
        const input = element(name, "input");
        input.type = "text";
        input.maxLength = 41;
        input.value = registeredName || deviceName();
        input.onchange = () => {
            const value = input.value.trim().replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, "");
            if (!value) { input.value = registeredName || deviceName(); return; }
            input.value = value;
            try { localStorage.setItem(isServer ? "guystationCastTVName" : "guystationCastName", value); }
            catch (_) { /* The name still works for this connection. */ }
            registerName(value);
        };
        const android = window.GuyStationMirror && typeof window.GuyStationMirror.postMessage === "function"
            ? window.GuyStationMirror : null;
        const canMirror = android || (typeof RTCPeerConnection !== "undefined" &&
            navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
        const target = element(form, "label", "Cast To");
        const select = element(target, "select");
        select.id = "mirror-destination";
        const sound = element(form, "label", "Include Sound");
        const audio = element(sound, "input");
        audio.type = "checkbox";
        audio.checked = !android || android.playbackAudio === true;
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
                if (android) {
                    current.android = android;
                    current.destination = id;
                    current.id = Array.from(crypto.getRandomValues(new Uint8Array(16)),
                        n => n.toString(16).padStart(2, "0")).join("");
                    current.timer = setTimeout(() => stop(current, "timeout"), 120000);
                    sendAndroid(current, "prepare", {name: current.name, audio: audio.checked && android.playbackAudio === true});
                    return;
                }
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
        let library, selectedFile, chosenTarget, onDisconnect;
        if (android) {
            const files = element(form, "input");
            files.type = "file";
            files.hidden = true;
            files.style.display = "none";
            files.accept = gallery && gallery.token ? "application/x-guystation-" + gallery.token : "image/*,video/*";
            library = button(element(form, "div", null, "mirror-actions"), !gallery || !gallery.token ?
                "Cast Photo or Video" : gallery.video ? "Cast Shared Video" : "Cast Shared Photo", () => {
                if (call || !select.value) return;
                if (selectedFile) return sendFile(selectedFile);
                chosenTarget = select.value;
                files.click();
            });
            library.id = "mirror-gallery";
            // Android may put the app to sleep while its system picker is open.
            // Keep the selection, but require confirmation if the receiver changed.
            onDisconnect = () => {
                chosenTarget = null;
                select.textContent = "";
                select.disabled = share.disabled = library.disabled = true;
                note.textContent = "Reconnecting to GuyStation…";
            };
            files.onchange = () => {
                const file = files.files[0];
                if (!file || call || !picker || picker.form !== form) return;
                if (!connection.connected || !chosenTarget || chosenTarget !== select.value) {
                    selectedFile = file;
                    share.hidden = true;
                    if (file.type.startsWith("image/")) sound.hidden = true;
                    library.textContent = file.type.startsWith("video/") ? "Cast Selected Video" : "Cast Selected Photo";
                    if (connection.connected) picker.refresh();
                    return;
                }
                sendFile(file);
            };
            async function sendFile(file) {
                const id = select.value;
                const current = call = {sender: true, name: select.selectedOptions[0].textContent, note};
                library.disabled = share.disabled = select.disabled = input.disabled = audio.disabled = true;
                note.textContent = "Opening your selection…";
                current.timer = setTimeout(() => stop(current, "failed"), 30000);
                try {
                    await prepareGallery(current, file, sound.hidden || audio.checked);
                    if (call !== current) return;
                    clearTimeout(current.timer);
                    requestCast(current, {id});
                } catch (_) {
                    if (call !== current) return;
                    stop(current, null);
                    alertError("Couldn’t read this photo or video. Choose a file your phone can play.");
                }
            }
        }
        function update() {
            share.disabled = !select.value;
            if (library) library.disabled = share.disabled;
            note.textContent = !android && typeof RTCPeerConnection === "undefined" ? "This browser doesn’t support live screen sharing." :
                !canMirror ? "This browser can receive a cast. To share a screen, use a supported desktop browser on HTTPS or localhost." :
                !select.options.length || (select.disabled && select.options.length === 1) ?
                "Open GuyStation on another device. It will appear here automatically." :
                select.disabled ? "All other screens are already casting." :
                selectedFile || (gallery && gallery.token) ? "Only this file will be shared. Keep GuyStation open while casting." :
                android && audio.checked ? "Screen sharing can include media and games from other apps. Android asks for microphone permission, but the microphone stays off. Some apps block sound." :
                android ? "Choose what to share in Android. Screen only, without sound." :
                isServer ? "Share the GuyStation display, including anything you open next." :
                "Audio is shared when the browser supports it.";
        }
        share.id = "mirror-share-screen";
        target.hidden = share.hidden = !canMirror;
        if (gallery && gallery.token) share.hidden = true;
        sound.hidden = !canMirror || (!!android && !android.playbackAudio) || !!(gallery && gallery.token && !gallery.video);
        audio.onchange = update;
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
                    const text = !devices.length ? "No other devices" : !available.length ? "All screens casting" : "Choose a screen";
                    element(select, "option", text).value = "";
                }
                for (const device of devices) {
                    const option = element(select, "option", device.name + (device.busy ? " (casting)" : ""));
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
        picker = {form, close, refresh, gallery: onDisconnect,
            hasDraft: () => input.value !== registeredName || selectedFile || (gallery && gallery.token)};
        refresh();
    }

    function requestCast(current, data) {
        current.note.textContent = "Connecting to " + current.name + "…";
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

    function invite({session}) {
        const decline = reason => connection.emit("mirror-stop", {session, reason});
        if (call) return decline("busy");
        if (typeof RTCPeerConnection === "undefined") return decline("unsupported");
        if (makingRequest || pendingScreencastOpen) return decline("starting");
        if (!isServer && localBrowserPlayer && document.hidden) return decline("hidden");
        if ((picker && picker.hasDraft()) || document.getElementById("pad-keyboard")) return decline("form");
        if (picker) picker.close();
        const modal = document.querySelector(".modal");
        const player = modal && modal.querySelector("#remote-media-form, #remote-screencast-form, #browser-controls-form");
        const chat = modal && modal.querySelector("#messaging-form");
        const menu = modal && !player && !chat;
        const editing = () => (menu && !isReadOnlyMenu(modal)) ||
            document.querySelector(".black-background #edit-button .fa-check, #pad-keyboard");
        if (editing()) return decline("form");
        if ((shadowViewer && !shadowViewer.ready) ||
            (!modal && (screencastViewerId || shadowViewer || document.querySelector(".black-background")))) return decline("starting");
        const tv = isServer && (gameInputActive || fullscreenPip || (tvGame && !tvGame.paused));
        const viewer = shadowViewer, tvId = tvGame && tvGame.tvSessionId;
        const current = call = {session};
        const form = current.form = document.createElement("div");
        form.id = "mirror-viewer";
        const video = current.video = element(form, "video");
        video.playsInline = video.autoplay = true;
        function display() {
            current.closePanel = showPanel(form, () => stop(current));
            form.closest(".modal").classList.add("mirror-expanded");
            if (window.devicePip && window.devicePip.refreshAudio) window.devicePip.refreshAudio();
        }
        if (player || tv || menu) {
            // A rejected share or a failed connection must leave the original
            // game untouched. Wait for actual video before using normal Home.
            const unchanged = () => call === current && modal === document.querySelector(".modal") &&
                shadowViewer === viewer && (!tv || (tvGame && tvGame.tvSessionId) === tvId);
            video.muted = true;
            current.present = async () => {
                if (!video.videoWidth || video.readyState < 2 || current.switching) return;
                current.switching = true;
                if (!unchanged() || makingRequest || pendingScreencastOpen) return stop(current, "starting");
                if (editing()) return stop(current, "form");
                // Dismissing a menu shouldn't also close a linked Browser tab.
                // Leave Messages mounted so showPanel can restore its draft.
                let home = true;
                if (menu && !tv) closeModal(true);
                else if (chat) home = await goHome();
                else home = await goHomeOnThisDevice(unchanged);
                if (call !== current) return;
                const remaining = document.querySelector(".modal");
                if (home !== true || (remaining && !(chat && remaining === modal)) || makingRequest) {
                    return stop(current, home === "form" ? "form" : "starting");
                }
                current.present = null;
                clearTimeout(current.timer);
                video.muted = false;
                display();
                playVideo(current);
            };
            video.onloadeddata = video.onresize = () => {
                if (current.present) current.present().catch(() => stop(current, "failed"));
            };
        } else display();
        const status = current.status = element(form, "p", "Connecting…");
        const controls = element(form, "div", null, "mirror-actions");
        const audio = current.audio = button(controls, "Mute", () => {
            const pip = window.devicePip;
            video.muted = !video.muted || !!(pip && pip.ownsMute && pip.ownsMute(video));
            audio.textContent = video.muted ? "Unmute" : "Mute";
            if (pip && pip.refreshAudio) pip.refreshAudio(video);
            video.play().catch(() => {});
        });
        audio.hidden = true;
        const showControls = () => {
            form.classList.remove("idle");
            clearTimeout(current.fade);
            current.fade = setTimeout(() => form.classList.add("idle"), 3000);
        };
        form.onpointermove = form.onpointerdown = event => {
            if (!event.target.closest("#device-pip")) showControls();
        };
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
    }

    function playVideo(current) {
        const video = current.video;
        video.play().catch(() => {
            if (call !== current || !video.paused) return;
            video.muted = true;
            current.audio.textContent = "Unmute";
            video.play().catch(() => { current.status.textContent = "Tap to play"; });
        });
    }

    async function connect(current) {
        clearTimeout(current.timer);
        current.timer = setTimeout(() => stop(current, "failed"), 25000);
        current.pending = [];
        current.queue = Promise.resolve();
        if (current.android) {
            current.peer = current.android;
            showSender(current);
            sendAndroid(current, "start");
            return;
        }
        const peer = current.peer = new RTCPeerConnection({iceServers: [{urls: "stun:stun.l.google.com:19302"}]});
        peer.onicecandidate = ({candidate}) => {
            if (candidate && call === current) connection.emit("mirror-signal", {session: current.session, candidate});
        };
        peer.onconnectionstatechange = () => {
            if (call !== current) return;
            if (peer.connectionState === "connected") {
                if (!current.present) clearTimeout(current.timer);
                if (current.startGallery) current.startGallery();
            }
            if (peer.connectionState === "failed" || peer.connectionState === "closed") stop(current, "failed");
            if (peer.connectionState === "disconnected") {
                clearTimeout(current.timer);
                current.timer = setTimeout(() => stop(current, "disconnected"), 8000);
            }
        };
        if (current.sender) {
            showSender(current);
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
                playVideo(current);
            };
            current.status.onclick = () => video.play().catch(() => {});
        }
    }

    function showSender(current) {
        if (picker) picker.close();
        updateButtons();
        const indicator = current.indicator = button(document.body, "Stop Casting", () => stop(current));
        indicator.id = "mirror-stop";
        indicator.title = "Casting to " + current.name;
    }

    async function describe(current, description) {
        await current.peer.setLocalDescription(description);
        if (call === current) connection.emit("mirror-signal", {session: current.session, description});
    }

    async function signal(current, {description, candidate}) {
        if (current !== call) return;
        if (current.android) return sendAndroid(current, "signal", {description, candidate});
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
        if (current.disposeGallery) current.disposeGallery();
        if (current.sender) updateButtons();
        if (current.android) {
            try { sendAndroid(current, "stop"); } catch (_) { /* Navigation also stops the Android service. */ }
        } else if (current.peer) current.peer.close();
        if (current.stream) current.stream.getTracks().forEach(track => track.stop());
        if (current.video) {
            current.form.onfullscreenchange = current.form.onpointermove = current.form.onpointerdown = null;
            current.video.onloadeddata = current.video.onresize = current.video.onplaying = null;
            if (document.fullscreenElement === current.form) document.exitFullscreen().catch(() => {});
            current.video.srcObject = null;
        }
        if (picker) picker.close();
        if (current.closePanel) current.closePanel();
        if (reason && (!notify || reason === "failed" || reason === "timeout")) createToast(reasons[reason]);
    }

    function closeViewer() {
        if (!call || call.sender || !call.closePanel) return false;
        stop(call);
        return true;
    }

    return {attach, open, openGallery, updateButtons, androidEvent, identify, closeViewer, active: () => !!call};
})();
