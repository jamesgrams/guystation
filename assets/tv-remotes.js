"use strict";

window.tvRemotes = (() => {
    // A built-in choice in Remotes only. TV power settings use the saved TV list.
    const mediaRemote = {id: "guystation", name: "GuyStation Media"};
    const types = {
        roku: "Roku TV",
        webos: "LG webOS",
        samsung: "Samsung TV (Tizen)",
        frame: "Samsung The Frame",
        bravia: "Sony BRAVIA",
        media: "GuyStation Media"
    };
    const help = {
        roku: "Enable Control by mobile apps in Roku’s advanced system settings. For wake, turn on Fast TV Start under System → Power.",
        webos: "Accept the pairing prompt on your TV. For wake, enable Turn On via Wi-Fi under Mobile TV On or TV On With Mobile, or enable Wake on LAN.",
        samsung: "Turn on the TV and choose Allow when GuyStation connects. Under Network → Expert Settings, enable IP Remote if available and Power On with Mobile for wake.",
        frame: "Leave Art Mode, enable IP Remote in Network → Expert Settings and choose Allow on the TV. For full power control, use Edit Remote → Pair Power on supported models. For Wake-on-LAN, enable Power On with Mobile.",
        bravia: "Enable IP control with a pre-shared key on the TV. Turn on Remote Start for wake.",
        media: "Enter the IP address of the device running GuyStation. Every open GuyStation page at that address will respond."
    };

    let remotes = [], loading, stale, onListChanged;

    function list() {
        return remotes;
    }

    function canWake(remote) {
        if( remote.type === "media" ) return false;
        return !["webos", "samsung", "frame"].includes(remote.type) || !!remote.mac || !!remote.powerPaired;
    }

    async function request(body, signal) {
        let response, data;
        try {
            response = await fetch("/tv-remote", {
                method: "POST", mode: "same-origin", headers: {"Content-Type": "application/json"},
                body: JSON.stringify(body), signal
            });
            data = await response.json();
        } catch(err) {
            throw new Error("Could not reach the GuyStation remote service.");
        }
        if( !response.ok ) throw new Error(data.error || "The TV did not respond.");
        return data;
    }

    // Import the old per-browser list once. A second browser may already have
    // added the same TV, so use the ID returned by the station for each choice.
    async function migrate() {
        const legacy = localStorage.guystationTvRemotes;
        if( !legacy ) return;
        const remaining = [];
        for( const remote of JSON.parse(legacy) ) {
            try {
                const {id, name, type, ip, mac, key} = remote;
                const result = await request({action: "import", id, name, type, ip, mac, key});
                if( !result.id ) throw new Error("Missing remote ID.");
                for( const preference of ["guystationLastRemote", "guystationWakeRemote", "guystationPowerOffRemote"] ) {
                    if( localStorage[preference] === id ) localStorage[preference] = result.id;
                }
            } catch(err) {
                remaining.push(remote);
                console.warn("Could not import a TV remote", err.message);
            }
        }
        if( localStorage.guystationTvRemotes !== legacy ) return;
        if( remaining.length ) localStorage.guystationTvRemotes = JSON.stringify(remaining);
        else localStorage.removeItem("guystationTvRemotes");
    }

    function updateList(next) {
        const changed = JSON.stringify(remotes) !== JSON.stringify(next);
        remotes = next;
        if( !localStorage.guystationTvRemotes ) {
            if( localStorage.guystationLastRemote !== mediaRemote.id && !remotes.some(r => r.id === localStorage.guystationLastRemote) ) {
                localStorage.removeItem("guystationLastRemote");
            }
            if( !remotes.some(r => r.id === localStorage.guystationWakeRemote && canWake(r)) ) {
                localStorage.removeItem("guystationWakeRemote");
            }
            if( !remotes.some(r => r.type !== "media" && r.id === localStorage.guystationPowerOffRemote) ) {
                localStorage.removeItem("guystationPowerOffRemote");
            }
        }
        syncTvWakeSettings();
        if( changed && onListChanged ) onListChanged();
    }

    async function loadList() {
        try {
            await migrate();
        } catch(err) {
            // Keep the originals for a retry without blocking other shared TVs.
            console.warn("Could not import saved TV remotes", err.message);
        }
        do {
            stale = false;
            const result = await request({action: "list"});
            if( !stale ) updateList(result.remotes);
        } while( stale );
    }

    function refresh() {
        if( !loading ) {
            loading = loadList().then(() => true, err => {
                console.warn("Could not load TV remotes", err.message);
                return false;
            }).finally(() => { loading = null; });
        }
        return loading;
    }

    // Do not let an older list response overwrite a change made on another device.
    function changed() {
        if( loading ) stale = true;
        else refresh();
    }

    async function wake(id) {
        const remote = remotes.find(r => r.id === id);
        if( remote && canWake(remote) ) await request({id, action: "wake"});
    }

    async function powerOff(id) {
        if( remotes.some(remote => remote.type !== "media" && remote.id === id) ) await request({id, action: "powerOff"});
    }

    // Motion is relative. Combine samples while a request is in flight, but
    // preserve the pointer position at the time of each tap.
    function pointerSender(target, signal, fail, id) {
        let x = 0, y = 0, frame = 0, busy = false;
        const clicks = [];
        const limit = n => Math.max(-384, Math.min(384, n));
        function packet(click) {
            const dx = Math.trunc(x), dy = Math.trunc(y);
            x -= dx;
            y -= dy;
            return {id, action: "pointer", target, dx, dy, click};
        }
        function schedule() {
            if( !signal.aborted && !busy && !frame && (clicks.length || Math.abs(x) >= 1 || Math.abs(y) >= 1) ) {
                frame = requestAnimationFrame(flush);
            }
        }
        async function flush() {
            frame = 0;
            if( signal.aborted ) return;
            const command = clicks.shift() || packet();
            if( !command.click && !command.dx && !command.dy ) return;
            busy = true;
            const timeout = setTimeout(() => fail("Air Mouse lost its connection."), 2000);
            try {
                const result = await request(command, signal);
                if( !signal.aborted && !result.sent ) fail("The player changed. Reopen Air Mouse.");
            } catch(err) {
                if( !signal.aborted ) fail(err.message);
            } finally {
                clearTimeout(timeout);
                busy = false;
                schedule();
            }
        }
        signal.addEventListener("abort", () => cancelAnimationFrame(frame));
        return (dx, dy, click) => {
            x = limit(x + dx);
            y = limit(y + dy);
            if( click && clicks.length < 4 ) clicks.push(packet(click));
            schedule();
        };
    }

    function airMouse(padRow, buttonRow, signal, notify, id) {
        let target, session, send, contact, contactMoved, pressTime, quietUntil;
        const toggle = createButton("Air Mouse", () => session ? stop() : start());
        toggle.id = "air-mouse";
        toggle.setAttribute("aria-pressed", "false");
        buttonRow.appendChild(toggle);
        const controls = document.createElement("div");
        controls.className = "tv-air-controls";
        controls.hidden = true;
        const pad = createButton("Tap to Click", event => {
            if( !event.detail || (!contactMoved && performance.now() - pressTime < 350) ) click("left");
        });
        pad.className = "tv-touchpad";
        const hint = document.createElement("span");
        hint.setAttribute("role", "status");
        pad.appendChild(hint);
        const buttons = document.createElement("div");
        buttons.className = "tv-row";
        buttons.append(createButton("Left Click", () => click("left")), createButton("Right Click", () => click("right")));
        controls.append(pad, buttons);
        padRow.after(controls);

        // Hold a finger still to reposition the phone without moving the cursor.
        function click(button) {
            quietUntil = performance.now() + 150;
            if( session ) send(0, 0, button);
        }
        pad.oncontextmenu = event => event.preventDefault();
        controls.onpointerdown = event => {
            if( !event.isPrimary || event.button !== 0 ) return;
            const button = event.target.closest("button");
            if( !button ) return;
            button.setPointerCapture(event.pointerId);
            pressTime = performance.now();
            contact = {id: event.pointerId, x: event.clientX, y: event.clientY};
            contactMoved = false;
        };
        pad.onpointermove = event => {
            if( !session || !contact || contact.id !== event.pointerId ) return;
            const dx = event.clientX - contact.x, dy = event.clientY - contact.y;
            if( !contactMoved && Math.hypot(dx, dy) < 5 ) return;
            contactMoved = true;
            contact.x = event.clientX;
            contact.y = event.clientY;
            send(dx * 3, dy * 3);
        };
        controls.onlostpointercapture = event => {
            if( contact && contact.id === event.pointerId ) {
                contact = null;
                quietUntil = performance.now() + 150;
            }
        };
        function stop() {
            if( !session ) return;
            session.abort();
            session = contact = send = null;
            toggle.textContent = "Air Mouse";
            toggle.setAttribute("aria-pressed", "false");
            controls.hidden = true;
            padRow.hidden = false;
        }
        signal.addEventListener("abort", stop);
        async function start() {
            if( !target || signal.aborted || document.hidden ) return;
            session = new AbortController();
            quietUntil = 0;
            const active = session.signal;
            send = pointerSender(target, active, message => {
                if( active.aborted ) return;
                stop();
                notify(message);
            }, id);
            toggle.textContent = "Exit Air Mouse";
            toggle.setAttribute("aria-pressed", "true");
            controls.hidden = false;
            padRow.hidden = true;
            pad.scrollIntoView({block: "nearest"});
            window.addEventListener("pagehide", stop);
            document.addEventListener("visibilitychange", stop);
            active.addEventListener("abort", () => {
                window.removeEventListener("pagehide", stop);
                document.removeEventListener("visibilitychange", stop);
            });

            // Request iOS motion access directly from the button gesture. A
            // phone on an HTTP LAN address can still use the touchpad.
            hint.textContent = "Swipe to move.";
            if( !window.isSecureContext ) {
                hint.textContent = "Swipe to move. Open GuyStation over HTTPS for motion controls.";
                return;
            }
            if( !window.DeviceMotionEvent ) return;
            try {
                if( DeviceMotionEvent.requestPermission && await DeviceMotionEvent.requestPermission() !== "granted" ) {
                    throw new Error();
                }
            } catch(err) {
                if( !active.aborted ) hint.textContent = "Motion access denied. Swipe to move.";
                return;
            }
            if( active.aborted ) return;
            let last, moving = false;
            function motion(event) {
                const rate = event.rotationRate;
                if( !rate || ![rate.alpha, rate.beta, rate.gamma].every(Number.isFinite) ) return;
                if( !moving ) {
                    hint.textContent = "Point your phone or swipe to move. Hold here to steady the cursor.";
                    moving = true;
                }
                const dt = last === undefined ? 1 / 60 : (event.timeStamp - last) / 1000;
                last = event.timeStamp;
                if( dt <= 0 || dt > .1 || contact || performance.now() < quietUntil ) return;
                // rotationRate supplies X, Y and Z in degrees per second.
                // Rotate into screen coordinates, then project yaw onto the
                // vertical axis so the phone works flat or tilted upright.
                const angle = (screen.orientation ? screen.orientation.angle : window.orientation || 0) * Math.PI / 180;
                const c = Math.cos(angle), s = Math.sin(angle);
                const gravity = event.accelerationIncludingGravity || {};
                const up = Math.abs(gravity.x * s + gravity.y * c) || 0;
                const out = Math.abs(gravity.z) || 0;
                const tilt = Math.atan2(up, out);
                const yaw = (rate.alpha * s + rate.beta * c) * Math.sin(tilt) + rate.gamma * Math.cos(tilt);
                const pitch = rate.alpha * c - rate.beta * s;
                function travel(speed) {
                    const magnitude = Math.max(0, Math.abs(speed) - 1.5);
                    return -Math.sign(speed) * magnitude * dt * Math.min(40, 14 + magnitude * .55);
                }
                send(travel(yaw), travel(pitch));
            }
            window.addEventListener("devicemotion", motion);
            active.addEventListener("abort", () => window.removeEventListener("devicemotion", motion));
        }
        return {stop, update(next) {
            if( target !== next ) stop();
            target = next;
            toggle.disabled = !target;
        }};
    }

    async function open() {
        const form = document.createElement("div");
        form.id = "tv-remotes-form";
        form.setAttribute("role", "dialog");
        form.setAttribute("aria-label", "Remotes");
        const title = createFormTitle("Remotes");
        const close = createButton('<i class="fas fa-times"></i>', () => closeModal());
        close.className = "tv-close";
        close.setAttribute("aria-label", "Close Remotes");
        const panel = document.createElement("div");
        const status = document.createElement("div");
        status.className = "tv-status";
        status.setAttribute("role", "status");
        form.append(title, close);
        if (window.screenMirror && screenMirror.identify) form.appendChild(screenMirror.identify(document.createElement("small")));
        form.append(panel, status);
        let pending = new AbortController();

        function notify(message) {
            status.textContent = message;
            status.scrollIntoView({block: "nearest"});
        }

        function reset() {
            if( pending ) pending.abort();
            pending = new AbortController();
            panel.textContent = "";
            status.textContent = "";
            if( form.parentElement ) form.parentElement.scrollTop = 0;
        }

        function editor(previous) {
            reset();
            const signal = pending.signal;
            const edit = document.createElement("form");
            edit.className = "tv-editor";
            onListChanged = null;
            panel.appendChild(edit);
            const type = document.createElement("select");
            type.id = "tv-type";
            for( const [value, label] of Object.entries(types) ) type.add(new Option(label, value));
            if( previous ) type.value = previous.type;
            edit.appendChild(addLabel(type, "Remote Type"));
            function field(id, label, placeholder, value, kind = "text") {
                const wrapper = createInput(value, "tv-" + id, label, kind);
                edit.appendChild(wrapper);
                const input = wrapper.querySelector("input");
                input.placeholder = placeholder;
                input.autocomplete = "off";
                input.spellcheck = false;
                return input;
            }
            const name = field("name", "Name", "Living room", previous && previous.name);
            name.maxLength = 48;
            const ip = field("ip", "TV IP Address", "192.168.1.25", previous && previous.ip);
            ip.required = true;
            ip.inputMode = "decimal";
            const key = field("key", "Pre-Shared Key", "Enter the key set on your TV", "", "password");
            const mac = field("mac", "MAC Address for Wake", "Auto-detect if available", previous && previous.mac);
            const hint = document.createElement("p");
            const actions = document.createElement("div");
            actions.className = "tv-row";
            const submit = createButton(previous ? "Save" : "Add Remote");
            submit.type = "submit";
            const cancel = createButton("Cancel", () => show(previous && previous.id));
            cancel.type = "button";
            actions.appendChild(cancel);
            actions.appendChild(submit);
            edit.append(hint, actions);
            const sameTV = () => previous && previous.type === type.value && previous.ip === ip.value.trim();
            let editedMac = false;
            mac.oninput = () => { editedMac = true; };
            function updateFields() {
                const sony = type.value === "bravia";
                const media = type.value === "media";
                ip.parentElement.querySelector("span").textContent = media ? "Device IP Address" : "TV IP Address";
                ip.inputMode = media ? "text" : "decimal";
                mac.parentElement.hidden = media;
                if( !editedMac ) mac.value = sameTV() && previous.mac || "";
                key.parentElement.hidden = !sony;
                key.required = sony && !sameTV();
                key.placeholder = sameTV() ? "Keep saved key" : "Enter the key set on your TV";
                hint.textContent = sameTV() && previous.powerPaired ?
                    "Power control is paired. Use Pair Power again if the TV has lost its authorization." : help[type.value];
                if( media && window.deviceRemote && window.deviceRemote.ip ) {
                    hint.textContent += " This page connects from " + window.deviceRemote.ip + ".";
                }
            }
            type.onchange = updateFields;
            ip.oninput = updateFields;
            updateFields();

            async function store(pairAgain) {
                if( submit.disabled || !edit.reportValidity() ) return;
                onListChanged = null;
                const remote = {
                    action: "save", id: previous && previous.id, pairAgain,
                    name: name.value.trim() || types[type.value],
                    type: type.value, ip: ip.value.trim(), mac: mac.value.trim()
                };
                if( remote.type === "bravia" && key.value ) remote.key = key.value;
                submit.disabled = true;
                try {
                    if( remote.type !== "media" && (pairAgain || !sameTV() || remote.key) ) {
                        notify(remote.type === "webos" ? "Accept the pairing request on the LG TV…" :
                            ["samsung", "frame"].includes(remote.type) ? "Choose Allow on the Samsung TV…" : "Connecting to the TV…");
                    }
                    const result = await request(remote, signal);
                    if( signal.aborted ) return;
                    updateList(result.remotes);
                    show(result.id);
                } catch(err) {
                    if( !signal.aborted ) notify(err.message);
                } finally { submit.disabled = false; }
            }
            edit.onsubmit = e => { e.preventDefault(); store(false); };
            if( previous ) {
                const manage = document.createElement("div");
                manage.className = "tv-row tv-manage";
                if( ["webos", "samsung", "frame"].includes(previous.type) ) manage.appendChild(createButton("Pair Again", () => store(true)));
                if( previous.type === "frame" ) {
                    const pair = createButton("Pair Power", async () => {
                        if( submit.disabled ) return;
                        if( !sameTV() ) return notify("Save the TV address and type before pairing power control.");
                        submit.disabled = true;
                        notify("Leave Art Mode and choose Allow on The Frame…");
                        try {
                            const result = await request({id: previous.id, action: "pairPower"}, signal);
                            if( signal.aborted ) return;
                            updateList(result.remotes);
                            const current = list().find(r => r.id === previous.id);
                            previous.powerPaired = current.powerPaired;
                            updateFields();
                            notify("Power control paired.");
                        } catch(err) {
                            if( !signal.aborted ) notify(err.message);
                        } finally { submit.disabled = false; }
                    });
                    pair.dataset.command = "pairPower";
                    manage.appendChild(pair);
                }
                async function removeRemote() {
                    submit.disabled = true;
                    try {
                        const result = await request({action: "remove", id: previous.id}, signal);
                        if( signal.aborted ) return;
                        updateList(result.remotes);
                        show();
                    } catch(err) {
                        if( !signal.aborted ) notify(err.message);
                    } finally { submit.disabled = false; }
                }
                const remove = createButton("Remove", () => {
                    if( submit.disabled ) return;
                    const question = "Remove " + previous.name + " from this GuyStation for everyone?";
                    if( remove.classList.contains("pad-focus") ) return window.padNavigation.confirmAction(question, removeRemote);
                    if( confirm(question) ) removeRemote();
                });
                manage.appendChild(remove);
                panel.appendChild(manage);
            }
        }

        function show(id = localStorage.guystationLastRemote) {
            const remotes = [mediaRemote, ...list()];
            reset();
            const remote = remotes.find(r => r.id === id) || mediaRemote;
            localStorage.guystationLastRemote = remote.id;
            onListChanged = () => show(remote.id);
            const signal = pending.signal;
            const row = (extra = "") => {
                const div = document.createElement("div");
                div.className = "tv-row " + extra;
                panel.appendChild(div);
                return div;
            };
            const toolbar = row("tv-toolbar");
            const selector = document.createElement("select");
            selector.setAttribute("aria-label", "Current Remote");
            for( const r of remotes ) {
                const duplicate = r !== mediaRemote && remotes.some(other => other.id !== r.id && other.name === r.name);
                selector.add(new Option(duplicate ? r.name + " (" + r.ip + ")" : r.name, r.id));
            }
            selector.value = remote.id;
            selector.onchange = () => show(selector.value);
            toolbar.appendChild(selector);
            function iconButton(icon, label, handler) {
                const button = createButton('<i class="fas fa-' + icon + '" aria-hidden="true"></i>', handler);
                button.title = label;
                button.setAttribute("aria-label", label);
                return button;
            }
            toolbar.appendChild(iconButton("plus", "Add Remote", () => editor()));
            if( remote !== mediaRemote ) toolbar.appendChild(iconButton("edit", "Edit Remote", () => editor(remote)));

            // Preserve rapid navigation taps in order, discarding stale presses on disconnect.
            let queue = [], busy = false, updateMedia, draft;
            async function press(action, data) {
                if( queue.length >= 32 ) return notify("Waiting for GuyStation. Try again in a moment.");
                queue.push({id: remote.id, action, ...data});
                if( action !== "status" ) status.textContent = "";
                if( busy ) return;
                busy = true;
                try {
                    while( queue.length && !signal.aborted ) {
                        const command = queue.shift();
                        const result = await request(command, signal);
                        if( signal.aborted ) return;
                        if( command.action === "text" && result.sent ) {
                            if( draft.value === command.text ) draft.value = "";
                        } else if( updateMedia ) updateMedia(result);
                    }
                } catch(err) {
                    queue = [];
                    if( !signal.aborted ) notify(err.message);
                } finally { busy = false; }
            }
            function control(parent, action, label, icon) {
                const handler = () => press(action);
                const button = icon ? iconButton(icon, label, handler) : createButton(label, handler);
                button.dataset.command = action;
                parent.appendChild(button);
                return button;
            }
            function directionPad(parent) {
                const pad = document.createElement("div");
                pad.className = "tv-pad";
                parent.appendChild(pad);
                control(pad, "up", "Up", "chevron-up");
                control(pad, "left", "Left", "chevron-left");
                control(pad, "select", "OK");
                control(pad, "right", "Right", "chevron-right");
                control(pad, "down", "Down", "chevron-down");
                return pad;
            }
            if( remote === mediaRemote || remote.type === "media" ) {
                // Keep unsent text only for the life of this remote. The regular
                // keyboard editor can then retry a failed send without retyping.
                draft = document.createElement("input");
                draft.hidden = true;
                draft.maxLength = 512;
                panel.appendChild(draft);
                let target, keyboardOpen = false;
                const keyboard = iconButton("keyboard", "Keyboard", () => {
                    mouse.stop();
                    const destination = target;
                    keyboardOpen = padKeyboard.open(draft, () => { keyboardOpen = false; }, {
                        title: "Keyboard", done: "Send",
                        onKey: key => press("key", {key, target: destination}),
                        apply: destination === "menu" || destination.startsWith("browser:") ? text => {
                            if( !text ) return;
                            draft.value = text;
                            press("text", {text, target: destination});
                        } : null
                    });
                });
                toolbar.appendChild(keyboard);
                const info = document.createElement("div");
                info.className = "tv-media-info";
                const name = document.createElement("strong");
                const details = document.createElement("div");
                info.append(name, details);
                panel.appendChild(info);
                const playback = row("tv-media-playback");
                const previous = control(playback, "previous", "Previous Track", "step-backward");
                const rewind = control(playback, "rewind", "−10s");
                const play = control(playback, "playPause", "Play", "play");
                const forward = control(playback, "forward", "+10s");
                const next = control(playback, "next", "Next Track", "step-forward");
                const pad = directionPad(row("tv-media-pad"));
                const volume = row();
                const quieter = control(volume, "volumeDown", "Volume Down", "volume-low");
                const mute = control(volume, "mute", "Mute", "volume-xmark");
                const louder = control(volume, "volumeUp", "Volume Up", "volume-high");
                const mouse = airMouse(pad.parentElement, row(), signal, notify, remote.id);
                function setIcon(button, label, icon) {
                    button.title = label;
                    button.setAttribute("aria-label", label);
                    button.firstElementChild.className = "fas fa-" + icon;
                }
                updateMedia = state => {
                    mouse.update(state.target);
                    if( target !== state.target ) {
                        if( keyboardOpen ) padKeyboard.cancel();
                        draft.value = "";
                        target = state.target;
                    }
                    keyboard.disabled = !target;
                    name.textContent = target === "menu" ? "GuyStation Menu" : state.title || "Connecting…";
                    const canSeek = state.active && Number.isFinite(state.duration) && state.duration > 0;
                    const canAdjust = state.active && Number.isFinite(state.volume);
                    const muted = state.muted || state.volume === 0;
                    const time = canSeek ? formatMediaTime(state.currentTime) + " / " + formatMediaTime(state.duration) + " · " : "";
                    const track = target === "menu" && state.title ? state.title + " · " : "";
                    details.textContent = canAdjust ? track + time + (muted ? "Muted" : "Volume " + Math.round(state.volume * 100) + "%") : "";
                    for( const button of pad.children ) button.disabled = !target;
                    previous.disabled = next.disabled = !state.canSkip;
                    rewind.disabled = forward.disabled = !canSeek;
                    play.disabled = !state.active;
                    mute.disabled = !canAdjust;
                    quieter.disabled = !canAdjust || state.volume === 0;
                    louder.disabled = !canAdjust || state.volume === 1;
                    if( state.active && state.paused === false ) setIcon(play, "Pause", "pause");
                    else if( state.active && state.paused == null ) setIcon(play, "Play / Pause", "play");
                    else setIcon(play, "Play", "play");
                    if( canAdjust && muted ) setIcon(mute, "Unmute", "volume-high");
                    else setIcon(mute, "Mute", "volume-xmark");
                };
                updateMedia({});
                press("status");
                const refreshPlayer = setInterval(() => {
                    if( !document.hidden && !busy ) press("status");
                }, 2000);
                signal.addEventListener("abort", () => clearInterval(refreshPlayer));
                return;
            }
            const power = row("tv-power");
            const tvModeOnly = remote.type === "frame" && !canWake(remote);
            const on = tvModeOnly ? control(power, "tv", "TV Mode") : control(power, "wake", "Power On");
            on.disabled = !tvModeOnly && !canWake(remote);
            control(power, "powerOff", "Power Off");
            if( tvModeOnly ) status.textContent = "To wake from standby, edit this remote and choose Pair Power or enter its MAC address.";
            else if( on.disabled ) status.textContent = "Edit this remote and enter the TV’s MAC address to enable wake.";
            const nav = row();
            control(nav, "back", "Back", "reply");
            control(nav, "home", "Home", "home");
            control(nav, "menu", remote.type === "roku" ? "Options" : "Menu", remote.type === "roku" ? "asterisk" : "bars");

            const center = row("tv-center");
            function rocker(action, label, name) {
                const box = document.createElement("div");
                box.className = "tv-rocker";
                control(box, action + "Up", name + " Up", "plus");
                box.appendChild(document.createElement("span")).textContent = label;
                control(box, action + "Down", name + " Down", "minus");
                center.appendChild(box);
            }
            rocker("volume", "Vol", "Volume");
            directionPad(center);
            rocker("channel", "Ch", "Channel");

            const playback = row();
            control(playback, "mute", "Mute", "volume-xmark");
            if( remote.type !== "bravia" ) control(playback, "rewind", "Rewind", "backward");
            if( remote.type === "roku" ) {
                const play = control(playback, "playPause", "Play / Pause", "play");
                play.innerHTML += '<i class="fas fa-pause" aria-hidden="true"></i>';
            } else {
                control(playback, "play", "Play", "play");
                control(playback, "pause", "Pause", "pause");
            }
            if( remote.type !== "bravia" ) control(playback, "forward", "Fast Forward", "forward");
            const more = row();
            if( remote.type !== "roku" ) control(more, "input", "Input");
            if( remote.type === "frame" ) control(more, "toggleArt", "TV / Art");
            if( remote.type === "roku" || remote.type === "bravia" ) {
                const sources = document.createElement("select");
                sources.setAttribute("aria-label", "Select Input");
                sources.add(new Option(remote.type === "roku" ? "Input" : "HDMI", ""));
                for( let i = 1; i <= 4; i++ ) sources.add(new Option("HDMI " + i, "hdmi" + i));
                if( remote.type === "roku" ) sources.add(new Option("Live TV", "tuner"));
                sources.onchange = () => {
                    if( sources.value ) press(sources.value);
                    sources.selectedIndex = 0;
                };
                more.appendChild(sources);
            }
            if( remote.type !== "roku" ) {
                const numbers = row("tv-numbers");
                numbers.hidden = true;
                for( const digit of "1234567890" ) control(numbers, digit, digit);
                const toggle = createButton("123", () => {
                    numbers.hidden = !numbers.hidden;
                    toggle.setAttribute("aria-expanded", String(!numbers.hidden));
                    if( !numbers.hidden ) numbers.scrollIntoView({block: "nearest"});
                });
                toggle.setAttribute("aria-label", "Number Pad");
                toggle.setAttribute("aria-expanded", "false");
                more.appendChild(toggle);
            }
        }

        form.onkeydown = e => {
            if( e.key === "Escape" ) { e.stopPropagation(); closeModal(); }
        };
        launchModal(form, () => {
            onListChanged = null;
            pending.abort();
        });
        if( !form.parentElement ) return;
        form.parentElement.classList.add("tv-modal");
        form.tabIndex = -1;
        form.focus({preventScroll: true});
        status.textContent = "Loading remotes…";
        const loaded = await refresh();
        if( pending.signal.aborted ) return;
        show();
        if( !loaded ) notify("Could not load saved TVs. Reopen Remotes to try again.");
    }

    return {open, list, canWake, wake, powerOff, refresh, changed};
})();
