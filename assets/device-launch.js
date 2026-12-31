// Device addresses live only for the current socket. No URLs, saved scripts,
// controller mappings or profile identifiers travel between the two menus.
window.deviceLaunch = (() => {
    "use strict";
    let connection, panel, press, heldModal, releaseTimer, swallowClick = false;
    let local, games = [], viewing = false, powerView;
    const messages = {
        busy: "That screen is finishing another action. Try again in a moment.",
        form: "Finish or close the open form on that screen first.",
        requireQuit: "Require Quit is on. Quit the current game before switching.",
        unavailable: "That game or screen is unavailable. Check the destination’s player profile.",
        locked: "That emulator is in use. Check the running games.",
        blocked: "Allow pop-ups for GuyStation on that screen, then try again.",
        unconfirmed: "Couldn’t confirm the launch. Check the other screen."
    };

    function attach(socket) {
        connection = socket;
        const mode = window.matchMedia("(display-mode: fullscreen)");
        const fullscreen = () => !!(document.fullscreenElement || document.webkitFullscreenElement || mode.matches);
        let reported;
        const register = () => {
            reported = fullscreen();
            socket.emit("launch-register", {home: true, fullscreen: reported});
            if (currentLocal()) socket.emit("local-game", local.item);
        };
        const report = () => {
            const state = fullscreen();
            if (!socket.connected || reported === state) return;
            reported = state;
            socket.emit("power-state", state);
        };
        document.addEventListener("fullscreenchange", report);
        document.addEventListener("webkitfullscreenchange", report);
        if (mode.addEventListener) mode.addEventListener("change", report);
        else if (mode.addListener) mode.addListener(report);
        socket.on("connect", register);
        if (socket.connected) register();
        socket.on("mirror-changed", hasViewer => {
            updateViewer(hasViewer === true);
            refresh();
            refreshPower();
        });
        socket.on("disconnect", () => {
            if (panel) panel.update([]);
            if (powerView) powerView([]);
            updateViewer(false);
            updateGames([]);
        });
        socket.on("local-games", updateGames);
        socket.on("launch-on", receive);
        socket.on("home-on", async (localId, reply) => {
            if (typeof reply === "function") reply(await receiveHome(localId));
        });
        socket.on("power-on", async (action, reply) => {
            if (typeof reply !== "function") return;
            if (isServer) return reply("unavailable");
            if (action === "refresh") {
                // Let the acknowledgement leave before the socket disappears.
                reply("done");
                return setTimeout(() => location.reload(), 100);
            }
            if (action !== "enter" && action !== "exit") return reply("unavailable");
            if (fullscreen() === (action === "enter")) return reply("done");
            const result = await remoteFullscreen(action);
            report();
            reply(result);
        });
    }

    async function remoteFullscreen(action) {
        if (window.guystationScreensaver) window.guystationScreensaver.reset();
        if (action === "exit") {
            // A page cannot take a browser out of its own F11 or kiosk mode.
            if (!document.fullscreenElement && !document.webkitFullscreenElement) return "unsupported";
            try {
                await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
                return "done";
            } catch (_) { return "failed"; }
        }
        const page = document.documentElement;
        const enter = page.requestFullscreen || page.webkitRequestFullscreen;
        if (!enter || document.fullscreenEnabled === false) return "unsupported";
        try {
            await enter.call(page);
            return "done";
        } catch (_) {
            // A network request can't supply a trusted click. Offer one on
            // the destination without closing its current game or form.
            if (!document.getElementById("power-enter-fullscreen")) {
                const button = createButton("Enter Fullscreen", async event => {
                    event.stopPropagation();
                    try { await enter.call(page); }
                    catch (_) { createToast("This browser couldn’t enter fullscreen."); }
                    button.closest(".toast").remove();
                });
                button.id = "power-enter-fullscreen";
                button.classList.add("no-top");
                createToast(button);
            }
            return "gesture";
        }
    }

    function watchPower(update) {
        powerView = update;
        refreshPower();
        return () => { if (powerView === update) powerView = null; };
    }

    function refreshPower() {
        const view = powerView;
        if (!view) return;
        if (!connection || !connection.connected) return view([]);
        connection.emit("power-list", devices => {
            if (view === powerView && connection.connected) view(devices);
        });
    }

    function power(id, action) {
        if (!connection || !connection.connected) return Promise.resolve("unavailable");
        return new Promise(resolve => connection.timeout(7000).emit("power-on", {id, action},
            (error, status) => resolve(error ? "unconfirmed" : status)));
    }

    function refresh() {
        const view = panel;
        if (!view || !connection.connected) return;
        connection.emit("launch-list", devices => {
            if (panel === view && connection.connected) view.update(devices);
        });
    }

    function libraryEntry({system, game, parents}) {
        let item = systemsDict && Object.prototype.hasOwnProperty.call(systemsDict, system) && systemsDict[system];
        for (const name of [...parents, game]) {
            if (!item || !item.games || !Object.prototype.hasOwnProperty.call(item.games, name)) return null;
            item = item.games[name];
        }
        return item && item.game === game && !item.status && !item.isFolder ? item : null;
    }

    function canShadow(system, entry) {
        if (!shadowSystems || !shadowSystems.has(system)) return false;
        if (system !== "browser") return true;
        try {
            const url = new URL(entry.siteUrl);
            return /^https?:$/.test(url.protocol) && !/\/stream\.html$/i.test(url.pathname);
        } catch (_) { return false; }
    }

    function gameRow({system, parents}, entry) {
        const row = createGameElement(system, entry, parents);
        row.dataset.sourceSystem = system;
        return row;
    }

    function updateViewer(active) {
        if (viewing === active) return;
        viewing = active;
        updateHomeStopButtons();
    }

    function updateGames(rows) {
        if (JSON.stringify(rows) === JSON.stringify(games)) return;
        games = rows;
        refreshRunningGames();
    }

    function running() {
        return games.filter(game => libraryEntry(game));
    }

    // A new tracker gives even the same title a fresh identity on relaunch.
    // Play/pause updates keep that identity.
    function setLocalGame(item, tracker) {
        if (!item) {
            if (!local) return;
            local = null;
        } else {
            const {system, game, parents, paused = false} = item;
            if (!["browser", "media"].includes(system) || !Array.isArray(parents) || !libraryEntry(item)) return;
            if (tracker) {
                const localId = Array.from(crypto.getRandomValues(new Uint32Array(3)), n => n.toString(16).padStart(8, "0")).join("");
                local = {tracker, item: {system, game, parents: parents.slice(), paused, localId}};
            } else {
                if (!local || local.item.system !== system || local.item.game !== game || local.item.paused === paused ||
                    JSON.stringify(local.item.parents) !== JSON.stringify(parents)) return;
                local.item.paused = paused;
            }
        }
        if (connection && connection.connected) connection.emit("local-game", local && local.item);
    }

    function currentLocal() {
        if (local && (!local.tracker() || !libraryEntry(local.item))) setLocalGame(null);
        return local;
    }

    async function quitLocal({deviceId, localId}) {
        const valid = connection && connection.connected && running().some(game =>
            game.deviceId === deviceId && game.localId === localId);
        const result = valid && await new Promise(resolve => connection.timeout(17000)
            .emit("local-quit", {deviceId, localId}, (error, status) => resolve(error ? "unconfirmed" : status)));
        if (result === "home") return true;
        alertError(!valid || result === "unavailable" ? "That game is no longer running on that screen." :
            messages[result] || "Couldn’t confirm quit. Check that screen.");
        return false;
    }

    async function receiveHome(localId) {
        try {
            // Recheck at delivery, in case the viewer changed in transit.
            const player = currentLocal();
            if (localId && (!player || player.item.localId !== localId)) return "unavailable";
            const result = localId && player.item.system === "browser" ? await returnFromLocalBrowser() :
                await goHomeOnThisDevice(localId ? () => currentLocal() === player : undefined);
            if (localId && result === true && player === local) setLocalGame(null);
            return result === true ? "home" : result === "busy" || result === "form" ? result : "failed";
        } catch (_) { return "failed"; }
    }

    function sendHome(id, name) {
        function done(status) {
            if (status === "home") return createToast("Returned " + name + " to the menu.");
            if (status === "busy" || status === "form") return alertError(messages[status]);
            if (status === "unavailable") return alertError("That screen is no longer connected.");
            alertError("Couldn’t confirm Home on " + name + ". Check that screen.");
        }
        if (id === "self") return receiveHome().then(done);
        connection.timeout(17000).emit("home-on", id, (error, status) => done(error ? "unconfirmed" : status));
    }

    // Closing a Shadow viewer pauses the owner and rotates the session ID.
    // Wait for the new snapshot before deciding whether to offer Quit & Launch.
    function waitForPause(id) {
        const paused = () => !shadowGames.some(game => game.quitId === id && !game.paused);
        if (paused()) return true;
        return new Promise(resolve => {
            const timer = setTimeout(() => finish(false), 4000);
            const update = () => { if (paused()) finish(true); };
            function finish(ok) {
                clearTimeout(timer);
                connection.off("shadow-games", update);
                resolve(ok);
            }
            connection.on("shadow-games", update);
        });
    }

    function prepareSwitch(row) {
        const modal = document.querySelector(".modal");
        const player = currentLocal(), viewer = shadowViewer;
        // The TV launch preflight may have taken a round trip. Never dismiss
        // a viewer or a form the user opened while that check was in flight.
        const unchanged = () => modal === document.querySelector(".modal") &&
            player === currentLocal() && viewer === shadowViewer;
        return async mode => {
            if (!unchanged() || makingRequest || pendingScreencastOpen) return "busy";
            if (document.getElementById("pad-keyboard")) return "form";
            const readOnly = isReadOnlyMenu(modal);
            if (readOnly && !player) {
                closeModal(true);
                return;
            }
            if (viewer && !viewer.ready && !readOnly) return "busy";
            if (mode === "shadow" && viewer && !readOnly) {
                const game = shadowGameFor(row);
                if (game && game.quitId === viewer.quitId) return "started";
                if (!game && !viewer.guest && requireManualQuitBeforeSwitching()) return "requireQuit";
            }
            const chat = modal && modal.querySelector("#messaging-form[hidden]");
            if (modal && !readOnly) {
                // The server owns its player and can switch tracks in place.
                if (isServer && modal.querySelector("#remote-media-form[data-is-server-launched]")) return;
                // Keep the existing feed, fullscreen state and controller slots.
                if (mode === "tv" && !viewer && modal.querySelector("#remote-screencast-form")) return;
                if (!modal.querySelector("#remote-media-form, #remote-screencast-form, #mirror-viewer, #browser-controls-form") ||
                    (chat && !canDismissMenuPanel(chat)) || document.querySelector(".black-background #edit-button .fa-check")) return "form";
            } else if (!player) {
                if (viewer || screencastViewerId || document.querySelector(".black-background")) return "busy";
                return;
            }
            // Only the linked Browser tab or this screen's viewer is released.
            // A normal TV launch handles the running TV game itself.
            const result = await goHomeOnThisDevice(unchanged);
            if (result !== true) return result === "busy" || result === "form" ? result : "failed";
            // Closing a mirror restores the Messages panel it was opened over.
            if (chat && chat.closest(".modal") === modal && isReadOnlyMenu(modal)) closeModal(true);
            if (player && player === local) setLocalGame(null);
            if (mode === "shadow" && viewer && !viewer.guest && !await waitForPause(viewer.quitId)) return "busy";
            if (makingRequest || document.querySelector(".modal") || currentLocal() || shadowViewer || pendingScreencastOpen || screencastViewerId) return "busy";
        };
    }

    async function receive(target, reply) {
        if (typeof reply !== "function") return;
        if (makingRequest || pendingScreencastOpen) return reply("busy");
        const entry = libraryEntry(target);
        if (!entry || (target.mode !== "screencast" && isServer) ||
            (target.mode === "shadow" && !canShadow(target.system, entry))) return reply("unavailable");
        if (window.guystationScreensaver) window.guystationScreensaver.reset();
        try {
            const row = gameRow(target, entry);
            await launchOnThisDevice(target, row, reply, prepareSwitch(row));
        } catch (_) { reply("failed"); }
    }

    function openHome() { open(null); }

    function open(target, preferShadow) {
        if (!connection || !connection.connected) return alertError("Waiting for a connection to GuyStation");
        const home = !target;
        const entry = target && libraryEntry(target);
        if (!home && !entry) return alertError("This game is no longer available.");
        const form = document.createElement("div");
        form.id = "launch-on-form";
        form.appendChild(createFormTitle(home ? "Home On" : "Launch On"));
        if (window.screenMirror && screenMirror.identify) form.appendChild(screenMirror.identify(document.createElement("small")));
        const select = document.createElement("select");
        select.id = "launch-destination";
        select.setAttribute("aria-label", "Device");
        const note = document.createElement("small");
        note.setAttribute("role", "status");
        const actions = document.createElement("div");
        actions.className = "mirror-actions";
        const regular = createButton(home ? "Go Home" : "Screencast", () => send(home ? "home" : "screencast"));
        regular.id = home ? "home-on-screen" : "launch-on-screen";
        let shadow, normal;
        if (home) actions.appendChild(regular);
        else {
            const title = document.createElement("p");
            title.textContent = menuGameTitle(entry);
            form.appendChild(title);
            normal = createButton("Use Device Launch", () => send("default"));
            normal.id = "launch-on-default";
            shadow = createButton("Shadow Launch", () => send("shadow"));
            shadow.id = "launch-on-shadow";
            if (preferShadow) actions.append(shadow, normal, regular);
            else actions.append(normal, regular, shadow);
        }
        form.append(select, note, actions);
        if (!home && window.deviceLaunch.pin) {
            const pin = createButton("Pin Shortcut", () => {
                closeModal(true);
                window.deviceLaunch.pin(gameRow(target, entry));
            });
            pin.id = "launch-pin";
            form.appendChild(pin);
        }
        function options() {
            regular.disabled = !select.value;
            if (home) {
                note.textContent = "Return the selected screen to the GuyStation menu.";
                return;
            }
            const item = select.selectedOptions[0];
            const tv = !!(item && item.dataset.tv);
            regular.textContent = tv ? "Launch on GuyStation" : "Screencast";
            normal.hidden = tv;
            normal.disabled = !select.value;
            shadow.hidden = tv || !canShadow(target.system, entry);
            shadow.disabled = !select.value;
            note.textContent = !select.value ? "Open GuyStation on another screen and choose it here." :
                tv ? "Uses the player and controls set on GuyStation." :
                "Uses that screen’s player and controls. “Use Device Launch” honors Remote Mode and Shadow Mode on that screen.";
        }
        function update(devices) {
            const previous = select.value;
            const first = !select.options.length;
            if (home) {
                // A screen already casting can still return to its menu.
                devices = [{id: "self", name: "This Device"}, ...devices.filter(d => d.home)];
            }
            const available = devices.filter(d => !d.busy);
            select.replaceChildren(new Option(devices.length ? "Choose a screen" : "No other screens", ""));
            for (const device of devices) {
                const option = new Option(device.name + (device.busy ? " (switching)" : ""), device.id);
                if (device.tv) option.dataset.tv = "true";
                option.disabled = device.busy;
                select.add(option);
            }
            // Don't silently redirect a launch if the selected device goes away.
            select.value = available.some(d => d.id === previous) ? previous :
                first && available.length === 1 ? available[0].id : "";
            options();
        }
        function send(mode) {
            const id = select.value;
            if (!id || (id !== "self" && !connection.connected) || !form.closest(".modal")) return;
            const name = select.selectedOptions[0].textContent;
            closeModal(true);
            if (mode === "home") return sendHome(id, name);
            createToast("Opening " + menuGameTitle(entry) + " on " + name + "…");
            connection.timeout(65000).emit("launch-on", {...target, id, mode}, (error, status) => {
                if (error) status = "unconfirmed";
                if (status === "started") return;
                if (status === "choice") return createToast("Choose how to continue on " + name + ".");
                alertError(messages[status] || "Couldn’t launch the game on " + name + ".");
            });
        }
        select.onchange = options;
        panel = {update};
        options();
        launchModal(form, () => { panel = null; });
        refresh();
    }

    function cancel() {
        if (press) clearTimeout(press.timer);
        press = null;
    }
    function abandon() {
        // A swipe that stays inside a button can still produce a click on
        // release, even when the browser has nothing left to scroll.
        if (press) swallowClick = true;
        cancel();
    }
    function heldText(node) {
        if (!heldModal || !node || !heldModal.contains(node)) return false;
        const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
        return !element.closest("input, textarea, select, [contenteditable]");
    }
    function clearHeldSelection() {
        // Some WebViews begin native selection without a cancelable selectstart.
        const selection = window.getSelection();
        if (selection && !selection.isCollapsed && (heldText(selection.anchorNode) || heldText(selection.focusNode))) {
            selection.removeAllRanges();
        }
    }
    function endHold() {
        clearTimeout(releaseTimer);
        swallowClick = false;
        if (!heldModal) return;
        clearHeldSelection();
        document.removeEventListener("selectionchange", clearHeldSelection);
        heldModal.classList.remove("opened-by-hold");
        heldModal = null;
    }
    function release(e) {
        if (e.type === "pointerup") cancel();
        else abandon();
        // Native long-press handling can cancel the pointer while the finger
        // is still down. Wait for the end of the underlying touch in that case.
        if (heldModal && e.type === "pointercancel" && e.pointerType === "touch" && "ontouchend" in window) return;
        // Some browsers never synthesize a click. Don't consume a later
        // click sent independently by the GuyStation media remote.
        clearTimeout(releaseTimer);
        if (swallowClick || heldModal) releaseTimer = setTimeout(endHold, 500);
    }
    function item(node) {
        if (node.closest("#launch-game, #shadow-launch")) return document.querySelector(".system.selected .game.selected");
        if (node.closest(".bookshelf-title-button")) return node.closest(".system").querySelector(".game.selected");
        // Classic shows its artwork outside the carousel. Ignore a departing
        // preview while the selection is changing.
        const preview = node.closest(".game-preview:not(.game-preview-dying)");
        if (preview) {
            const row = document.querySelector(".system.selected .game.selected");
            if (row && preview.dataset.system === gameSourceSystem(row) &&
                preview.dataset.game === row.dataset.game && preview.dataset.parents === row.dataset.parents) return row;
            return;
        }
        if (!node.closest(".game-folder")) return node.closest("#systems .game");
    }
    document.addEventListener("pointerdown", e => {
        if (!e.isPrimary) return abandon();
        cancel();
        endHold();
        if (e.button !== 0 || disableMenuControls || makingRequest || !connection) return;
        const control = e.target.closest("#go-home, #quit-game");
        if (control && control.disabled) return;
        const row = !control && item(e.target);
        if (!control && (!row || !row.matches("[data-game]:not([data-status]):not([data-is-folder])"))) return;
        // Older Android builds inject their own cover hold after this handler.
        // Keep their Pin button, but don't let that listener claim the same press.
        if (!window.deviceLaunch.pin && document.getElementById("pin-game") && e.target.closest(".game")) {
            e.stopImmediatePropagation();
        }
        // A catalog refresh can replace the whole carousel during a press.
        // Preserve the game identity and check the current library when it fires.
        const target = row && {system: gameSourceSystem(row), game: decodeURIComponent(row.dataset.game),
            parents: parentsStringToArray(row.dataset.parents || "")};
        const shadow = !!e.target.closest("#shadow-launch") || (!e.target.closest("#launch-game") && shadowModeEnabled());
        press = {id: e.pointerId, x: e.clientX, y: e.clientY, timer: setTimeout(() => {
            cancel();
            if (makingRequest || disableMenuControls || gameInputActive) return;
            swallowClick = true;
            menuLaunchTaps.delete("pointer");
            if (control) openHeldMenuAction(control);
            else open(target, shadow);
            // A finger can now be over the new dialog. Guard it until release
            // and any delayed compatibility events, or the next real press.
            heldModal = document.querySelector(".modal");
            if (heldModal) {
                heldModal.classList.add("opened-by-hold");
                document.addEventListener("selectionchange", clearHeldSelection);
                clearHeldSelection();
            }
        }, 500)};
    }, true);
    document.addEventListener("pointermove", e => {
        const tolerance = e.pointerType === "touch" ? 16 : 10;
        if (press && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > tolerance) abandon();
    }, true);
    for (const name of ["pointerup", "pointercancel", "touchcancel"]) document.addEventListener(name, release, true);
    document.addEventListener("wheel", abandon, true);
    window.addEventListener("blur", release);
    for (const name of ["contextmenu", "selectstart", "dragstart"]) {
        document.addEventListener(name, e => {
            if (heldText(e.target)) return e.preventDefault();
            if (!(press || swallowClick) || !e.target.closest) return;
            if (e.target.closest("#go-home, #quit-game") || item(e.target)) e.preventDefault();
        }, true);
    }
    // Mobile browsers may retarget a delayed tap to the modal that just
    // appeared. Cancel only the release, leaving scrolling and zoom intact.
    document.addEventListener("touchend", e => {
        if (e.touches.length || !(swallowClick || heldModal)) return;
        if (e.cancelable) e.preventDefault();
        release(e);
    }, {capture: true, passive: false});
    document.addEventListener("click", e => {
        if (!swallowClick || !e.detail) return;
        swallowClick = false;
        e.preventDefault();
        e.stopImmediatePropagation();
    }, true);
    return {attach, openHome, setLocalGame, running, quitLocal, watchPower, power, hasViewer: () => viewing};
})();
