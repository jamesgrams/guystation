// Called only by the APK in GuyStation's top-level document.
(token => {
    "use strict";
    function receive(event) {
        if (event.data !== token || event.ports.length !== 1) return;
        removeEventListener("message", receive);
        const port = event.ports[0];
        const send = payload => port.postMessage(JSON.stringify(payload));
        const selected = () => document.querySelector("#systems .system.selected .game.selected");
        const keyFor = row => [gameSourceSystem(row), decodeURIComponent(row.dataset.game), parentsStringToArray(row.dataset.parents)];
        const keyMatches = (row, key) => !!row && JSON.stringify(keyFor(row)) === JSON.stringify(key);
        const gameFor = ([system, name, parents]) => {
            let shelf = Object.prototype.hasOwnProperty.call(systemsDict, system) && systemsDict[system];
            for (const part of parents) {
                if (!shelf || !shelf.games || !Object.prototype.hasOwnProperty.call(shelf.games, part)) return;
                shelf = shelf.games[part];
                if (!shelf.isFolder) return;
            }
            const entry = shelf && shelf.games && Object.prototype.hasOwnProperty.call(shelf.games, name) && shelf.games[name];
            if (entry && !entry.isFolder && !entry.status) return entry;
        };
        const toast = message => typeof createToast === "function" && createToast(message);
        const ready = () => window.systemsDict && typeof getRecentGames === "function" && document.querySelector("#systems .system.selected");

        // Resolve against the current player's live catalog and select the exact
        // source row. A widget override only affects this launch.
        let launchTimer;
        function launch(key, mode, retries = 200) {
            clearTimeout(launchTimer);
            const needsShadow = mode === "shadow" || (mode === "app" && window.localStorage.guystationShadowMode === "true");
            if (!ready() || window.makingRequest || (window.socket && !window.socket.connected) ||
                (needsShadow && window.shadowSystems === null)) {
                if (retries) launchTimer = setTimeout(() => launch(key, mode, retries - 1), 100);
                else toast("Couldn’t open this shortcut. Check your connection and try again.");
                return;
            }
            if (document.querySelector(".black-background, .modal") || window.disableMenuControls) {
                toast("Close the current viewer or menu and try the shortcut again.");
                return;
            }
            const entry = gameFor(key);
            if (!entry) return toast("This game is unavailable for the current player.");
            const [system, game, parents] = key;
            closeMenu();
            clearSearch();
            const start = generateStartSystem();
            start.system = system;
            start.games[system] = {game, parents: parentsArrayToString(parents)};
            draw(start);
            const row = selected();
            if (!keyMatches(row, key)) return toast("Couldn’t find this game in your library.");
            if (mode === "regular") return launchGame(system, game, parents);
            const localLink = row.hasAttribute("data-local-link");
            const canShadow = !localLink && window.shadowSystems && shadowSystems.has(system);
            if (mode === "shadow") {
                if (!canShadow) return toast("Shadow Launch isn’t available for this game.");
                return openShadowLaunch(row, true);
            }
            // A shortcut arrives via MessagePort without browser user activation.
            // External navigations go to Android's browser through MainActivity.
            const local = remoteModeOpensItemLocally(row);
            if (system === "browser" && local && /^https?:\/\//i.test(entry.siteUrl)) {
                recordSharedRecentItem(system, game, parents);
                location.assign(entry.siteUrl);
                return;
            }
            // A home screen widget has no second tap to request the TV viewer.
            if (mode === "app" && !local && !localLink && window.localStorage.guystationRemoteMode === "true" &&
                !(canShadow && shadowModeEnabled())) return launchGame(system, game, parents, null, true);
            if (typeof menuLaunchTaps !== "undefined") menuLaunchTaps.delete("android");
            activateMenuItem("android", row, true, 1);
        }
        port.onmessage = e => {
            const request = JSON.parse(e.data);
            if (Array.isArray(request)) launch(request, "shortcut");
            else launch(request.key, request.mode);
        };

        function image(src) {
            return new Promise(resolve => {
                const img = new Image();
                const timeout = setTimeout(() => resolve(null), 3000);
                img.onload = () => { clearTimeout(timeout); resolve(img); };
                img.onerror = () => { clearTimeout(timeout); resolve(null); };
                img.src = src;
            });
        }

        // Only small raster thumbnails cross the bridge. No URLs, scripts,
        // ROMs or credentials are saved with widget entries or launcher intents.
        const cache = new Map();
        async function thumbnail(key, game) {
            const cover = game.cover && game.cover.url;
            const signature = JSON.stringify([key, menuGameTitle(game), cover]);
            if (cache.has(signature)) return cache.get(signature);
            const canvas = document.createElement("canvas");
            canvas.width = 144;
            canvas.height = 184;
            const ctx = canvas.getContext("2d");
            const tile = document.createElement("span");
            let art = cover && !game.favicon && await image(cover);
            const placeholder = !art;
            if (placeholder && typeof addBookshelfPlaceholder === "function") {
                addBookshelfPlaceholder(tile, key[0], key[2], game);
                const icon = tile.querySelector("img");
                if (icon) art = await image(icon.src);
            }
            ctx.fillStyle = tile.style.backgroundColor || "#292d38";
            ctx.fillRect(0, 0, 144, 184);
            if (art && art.naturalWidth && art.naturalHeight) {
                const scale = Math.min(144 / art.naturalWidth, 184 / art.naturalHeight) * (placeholder ? .7 : 1);
                const w = art.naturalWidth * scale, h = art.naturalHeight * scale;
                ctx.drawImage(art, (144 - w) / 2, (184 - h) / 2, w, h);
            } else {
                ctx.fillStyle = "#fff";
                ctx.font = "bold 60px sans-serif";
                ctx.textAlign = "center";
                ctx.fillText(menuGameTitle(game).slice(0, 1), 72, 112);
            }
            const jpeg = canvas.toDataURL("image/jpeg", .84).split(",")[1];
            if (cache.size >= 32) cache.delete(cache.keys().next().value);
            if (art && (!cover || !placeholder || game.favicon)) cache.set(signature, jpeg);
            return jpeg;
        }
        async function describe(key, game) {
            let art;
            try { art = await thumbnail(key, game); } catch (_) { /* Native fallback icon */ }
            return {key, title: menuGameTitle(game), art};
        }
        // Update each shelf independently. Only the latest catalog may finish
        // sending thumbnails, even if the player switches during a download.
        function publisher(type, batchSize) {
            let previous, generation = 0;
            return async entries => {
                const next = JSON.stringify(entries.map(({system,game,parents}) =>
                    [system,game.game,parents,menuGameTitle(game),game.cover && game.cover.url]));
                if (next === previous) return;
                previous = next;
                const revision = ++generation;
                for (let offset = 0; !offset || offset < entries.length; offset += batchSize) {
                    const items = await Promise.all(entries.slice(offset, offset + batchSize).map(
                        ({system,game,parents}) => describe([system,game.game,parents], game)));
                    if (revision !== generation) return;
                    if (type === "recent") send({type, items});
                    else send({type, items, offset, last:offset + batchSize >= entries.length});
                }
            };
        }
        const publishRecent = publisher("recent", 20);
        const publishFavorites = publisher("favorites", 12);
        let previousLibrary;
        function sync() {
            if (!ready() || window.systemsDict === previousLibrary) return;
            previousLibrary = window.systemsDict;
            const favorites = [];
            publishRecent(getRecentGames(systemsDict, favorites));
            favorites.sort((a, b) => menuGameTitle(a.game).localeCompare(menuGameTitle(b.game)));
            publishFavorites(favorites);
        }
        // Changes to the player, Recent or Favorites replace the catalog.
        // Avoid polling the server or watching thousands of individual covers.
        const observer = new MutationObserver(sync);
        observer.observe(document.body, {childList:true});
        document.addEventListener("visibilitychange", sync);
        sync();

        async function pin(row) {
            if (!ready() || !row || window.makingRequest) return;
            const key = keyFor(row), game = gameFor(key);
            if (!game) return toast("Select a game to add to your home screen.");
            const item = await describe(key, game);
            if (gameFor(key)) send({type:"pin", item});
        }
        const heading = document.querySelector("#game-functions .function-title");
        if (heading) {
            const button = document.createElement("button");
            button.id = "pin-game";
            button.type = "button";
            button.title = "Add Game to Home Screen";
            button.setAttribute("aria-label", button.title);
            button.innerHTML = '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="m14 2 8 8-2 2-1.5-.5-4.3 4.3.6 3.1-1.7 1.7-4.4-4.4L2 22l5.8-6.7-4.4-4.4 1.7-1.7 3.1.6 4.3-4.3L12 4z"/></svg>';
            heading.style.position = "relative";
            button.style.cssText = "position:absolute;right:0;top:0;height:100%;width:42px";
            button.onclick = () => pin(selected());
            heading.appendChild(button);
        }
        // Current menus put pinning beside the device launch choices. Only
        // older stations need their own long-press listener in the app.
        if (window.deviceLaunch) {
            window.deviceLaunch.pin = pin;
            return;
        }
        // Long-press in either menu view. Scrolling cancels the hold and a
        // synthetic click on release must never start the game as well.
        let held, suppressClick = false;
        function release() {
            if (held) clearTimeout(held.timer);
            held = null;
        }
        document.addEventListener("pointerdown", e => {
            release();
            suppressClick = false;
            const row = e.target.closest("#systems .game[data-game]:not([data-is-folder]):not([data-status])");
            if (!row || !e.isPrimary || e.button !== 0 || e.target.closest(".game-folder")) return;
            held = {x:e.clientX, y:e.clientY, timer:setTimeout(() => {
                if (!row.isConnected) return;
                suppressClick = true;
                pin(row);
            }, 550)};
        }, true);
        document.addEventListener("pointermove", e => {
            if (held && Math.hypot(e.clientX - held.x, e.clientY - held.y) > 10) release();
        }, true);
        for (const type of ["pointerup", "pointercancel"]) document.addEventListener(type, release, true);
        document.addEventListener("contextmenu", e => {
            if (held || suppressClick && e.target.closest("#systems .game")) e.preventDefault();
        }, true);
        document.addEventListener("click", e => {
            if (!suppressClick || !e.target.closest("#systems .game")) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            suppressClick = false;
        }, true);
    }
    addEventListener("message", receive);
    return true;
})
