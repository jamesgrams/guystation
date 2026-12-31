"use strict";

const assert = require("assert");
const http = require("http");
const path = require("path");
const express = require("express");
const puppeteer = require("puppeteer");
const createSocketServer = require("../src/lib/socket-server");

// Two independent browser profiles, the real device directory, both launch
// paths and the normal EZ Config code. No actual emulator or TV is needed.
async function run() {
    const assets = path.resolve(__dirname, "../assets");
    const app = express(), server = http.createServer(app);
    const item = {system: "nes", game: "Train & Friends", parents: ["Arcade"]};
    const site = {system: "browser", game: "TV", parents: ["Shows"]};
    const web = {game: site.game, siteUrl: "https://tv.example.org/watch", script: "/* From this device’s library */"};
    const entry = {game: item.game, name: item.game, rom: "sample.nes", currentSave: "default", lastPlayed: 123,
        cover: {url: "/assets/logo.png", width: 100, height: 140}};
    const systems = {
        nes: {games: {Arcade: {game: "Arcade", isFolder: true, games: {[item.game]: entry}}}},
        browser: {games: {Shows: {game: "Shows", isFolder: true, games: {[site.game]: web}}}},
        media: {games: {Film: {game: "Film", rom: "film.webm"}, Other: {game: "Other", rom: "other.webm"}}}
    };
    const io = createSocketServer(server, {isLocalGame: ({system, game, parents}) => {
        let entry = systems[system];
        for (const name of [...parents, game]) entry = entry && entry.games && entry.games[name];
        return !!entry && !entry.isFolder;
    }});
    const data = url => url.startsWith("/data") ?
        {status: "success", systems, systemsDictHash: "test", systemsDictHashNoPlaytimeInfo: "test", ip: "10.0.0.1"} :
        {status: "success", messages: [], remotes: []};
    const errors = [], shadows = [];
    io.on("connection", socket => {
        socket.emit("shadow-systems", ["nes"]);
        socket.emit("shadow-players", {nes: 2});
        socket.on("request", ({url}, ack) => ack(JSON.stringify(data(url))));
        socket.on("shadow-start", (request, ack) => {
            shadows.push(request);
            ack({ok: false, error: "Test complete"});
        });
        socket.on("test-pause", game => {
            socket.emit("shadow-games", [{...game, sessionId: "paused", playing: false, paused: true}]);
        });
    });
    app.use((req, res, next) => {
        res.set("Access-Control-Allow-Origin", "*");
        res.set("Access-Control-Allow-Headers", "Content-Type");
        if (req.method === "OPTIONS") return res.sendStatus(204);
        next();
    });
    app.get("/", (req, res) => res.sendFile(path.join(assets, "index.html")));
    app.use("/assets", express.static(assets));
    app.use((req, res) => res.json(data(req.url)));
    let browser;
    async function pageFor(name) {
        const page = await (await browser.createIncognitoBrowserContext()).newPage();
        page.setDefaultTimeout(7000);
        if (name === "Phone") await page.setViewport({width: 375, height: 812, hasTouch: true, isMobile: true});
        page.on("pageerror", e => errors.push(e.message));
        await page.evaluateOnNewDocument(name => {
            localStorage.guystationCastName = name;
            localStorage.guystationMenuView = "bookshelf";
            localStorage.guystationConnectController = "2";
            localStorage.guystationAutoloadEzProfiles = JSON.stringify({0: {name, profile: {}}});
        }, name);
        await page.goto("http://" + name + ".invalid/" + (name === "TV" ? "?is_server=true" : ""));
        await page.waitForFunction(() => socket && socket.connected && shadowSystems && document.querySelector(".system.selected"));
        await page.evaluate(({name, item}) => {
            window.events = [];
            window.playerProfiles.id = () => name + "-player";
            localStorage[gameEzKey(item)] = JSON.stringify([{name: name + "-game"}]);
            // Stub capture and emulator HTTP boundaries. The browser must still
            // run the receiver's normal launch and per-game profile translation.
            displayPreferredScreencast = callback => { events.push(["viewer"]); callback(); };
            const request = makeRequest;
            makeRequest = (method, url, payload, callback, ...rest) => {
                if (!["/profiles", "/launch", "/controls-multiple"].includes(url)) {
                    return request(method, url, payload, callback, ...rest);
                }
                events.push([url, payload]);
                callback(JSON.stringify({status: "success", profiles: {
                    [name]: {A: [2]}, [name + "-game"]: {A: [3]}
                }}));
            };
        }, {name, item});
        return page;
    }
    try {
        await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
        browser = await puppeteer.launch({executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
            args: ["--no-sandbox", "--no-proxy-server",
                "--host-resolver-rules=MAP *.invalid 127.0.0.1:" + server.address().port + ", MAP * ~NOTFOUND"]});
        const sender = await pageFor("Phone"), receiver = await pageFor("Den");
        await sender.bringToFront();
        const buttons = (home, stop) => sender.waitForFunction((home, stop) => {
            const matches = (id, enabled) => {
                const button = document.getElementById(id);
                return button.classList.contains("inactive") === !enabled && !!button.onclick === enabled &&
                    button.disabled === !enabled;
            };
            return matches("go-home", home) && matches("quit-game", stop);
        }, {}, home, stop);
        const tvState = paused => sender.evaluate(({item, paused}) => {
            updateTVGame({tvGame: paused === null ? null : {...item, tvSessionId: "tv-session", paused}});
        }, {item, paused});
        await buttons(false, false);
        await tvState(false);
        await buttons(true, true);
        await tvState(true);
        await buttons(false, true);
        await tvState(null);
        await buttons(false, false);
        const shadowState = paused => sender.evaluate(({item, paused}) => {
            updateShadowGames(paused === null ? [] : [{...item, sessionId: "game", quitId: "q", ready: true, playing: !paused, paused}]);
        }, {item, paused});
        await shadowState(true);
        await buttons(false, true);
        await shadowState(false);
        await buttons(true, true);
        await shadowState(null);
        await buttons(false, false);
        await sender.evaluate(() => refreshMenuCatalog(JSON.stringify({
            systems: systemsDict, systemsDictHash, systemsDictHashNoPlaytimeInfo, fullscreenPip: true
        }), systemsDictHash));
        await buttons(true, false);
        await sender.evaluate(() => refreshMenuCatalog(JSON.stringify({fullscreenPip: false}), systemsDictHash));
        await buttons(false, false);
        const drawGame = (view, game = item) => sender.evaluate(({item, view}) => {
            localStorage.guystationMenuView = view;
            const start = generateStartSystem();
            start.system = item.system;
            start.games[item.system] = {game: item.game, parents: parentsArrayToString(item.parents)};
            draw(start);
        }, {item: game, view});
        await drawGame("bookshelf");
        const cover = ".system.selected .game.selected img.bookshelf-cover";
        const client = await sender.target().createCDPSession();
        const touch = (type, x, y) => client.send("Input.dispatchTouchEvent", {
            type, touchPoints: type === "touchEnd" ? [] : [{x, y, id: 1}]
        });
        const modalGuarded = () => sender.$eval(".modal h2", heading => {
            const blocked = ["contextmenu", "selectstart", "dragstart"].every(type =>
                !heading.dispatchEvent(new Event(type, {bubbles: true, cancelable: true})));
            // Some Android WebViews create a selection even with no selectstart.
            window.getSelection().selectAllChildren(heading);
            document.dispatchEvent(new Event("selectionchange"));
            const input = heading.parentElement.appendChild(document.createElement("input"));
            const editable = input.dispatchEvent(new Event("selectstart", {bubbles: true, cancelable: true}));
            input.remove();
            return blocked && editable && getComputedStyle(heading).userSelect === "none" && window.getSelection().isCollapsed;
        });
        async function touchHold(selector, drift, shouldOpen, refresh = false, modal = "#launch-on-form") {
            const box = await (await sender.waitForSelector(selector, {visible: true})).boundingBox();
            const x = box.x + box.width / 2, y = box.y + box.height / 2;
            await touch("touchStart", x, y);
            if (shouldOpen) {
                assert(await sender.$eval(selector, el => getComputedStyle(el).userSelect === "none" &&
                    ["contextmenu", "selectstart", "dragstart"].every(type =>
                        !el.dispatchEvent(new Event(type, {bubbles: true, cancelable: true})))),
                    selector + " should keep the hold instead of selecting or dragging");
            }
            await touch("touchMove", x + drift, y);
            if (refresh) await sender.evaluate(() => redraw(null, null, null, null, null, null, true));
            if (shouldOpen) {
                await sender.waitForSelector(".modal " + modal);
                assert(await modalGuarded(), selector + " must not select the modal under the finger");
                if (selector === "#go-home i") {
                    await sender.$eval(selector, el => el.dispatchEvent(new PointerEvent("pointercancel",
                        {bubbles: true, isPrimary: true, pointerType: "touch"})));
                    await new Promise(resolve => setTimeout(resolve, 600));
                    assert(await modalGuarded(), "Native pointer cancellation can precede the actual touch release");
                }
            } else await new Promise(resolve => setTimeout(resolve, 680));
            await touch("touchEnd");
            assert.strictEqual(!!await sender.$(".modal " + modal), shouldOpen, selector + " drift " + drift);
            if (shouldOpen) {
                assert(await modalGuarded(), selector + " must also block delayed native selection on release");
                if (selector.includes("bookshelf-title-button")) {
                    await sender.$eval("#launch-on-default", button => button.addEventListener("click", event => {
                        event.stopImmediatePropagation();
                        button.dataset.tapped = "yes";
                    }, {capture: true, once: true}));
                    await sender.tap("#launch-on-default");
                    assert(await sender.$eval("#launch-on-default", button => button.dataset.tapped === "yes"),
                        "The first deliberate tap on the new dialog should work immediately");
                    assert(await sender.$eval(".modal h2", el => getComputedStyle(el).userSelect !== "none" &&
                        el.dispatchEvent(new Event("selectstart", {bubbles: true, cancelable: true}))));
                }
                await sender.evaluate(() => closeModal(true));
                await sender.waitForFunction(() => !disableMenuControls);
            }
            assert.deepStrictEqual(await sender.evaluate(() => events), [], "Release must never also launch the game");
        }
        await touchHold(cover, 35, false);
        await touchHold(cover, 11, true, true);
        await touchHold(".system.selected .bookshelf-title-button", 2, true);
        await sender.click(".player-wrapper");
        await sender.waitForFunction(() => {
            const menu = document.querySelector("#functions.open");
            return menu && menu.getBoundingClientRect().right <= innerWidth + 1;
        });
        await touchHold("#go-home i", 2, false, false, "#home-on-screen");
        await touchHold("#quit-game i", 2, false, false, "#shadow-games-form");
        await tvState(false);
        await touchHold("#go-home i", 2, true, false, "#home-on-screen");
        await touchHold("#quit-game i", 2, true, false, "#shadow-games-form");
        await touchHold("#launch-game i", 2, true);
        await touchHold("#shadow-launch i", 2, true);
        assert.deepStrictEqual(await sender.$eval("#quit-game", button => {
            let taps = 0;
            const record = event => { taps++; event.stopImmediatePropagation(); };
            button.addEventListener("click", record, true);
            const click = () => button.dispatchEvent(new MouseEvent("click", {bubbles: true, detail: 1}));
            click(); // A later media remote click arrives without a pointerdown.
            const before = taps;
            for (const [type, clientX] of [["pointerdown", 0], ["pointermove", 20], ["pointerup", 20]]) {
                button.dispatchEvent(new PointerEvent(type, {bubbles: true, isPrimary: true, pointerId: 4, pointerType: "touch", clientX}));
            }
            click(); // A drag within Stop must not double as a short press.
            button.removeEventListener("click", record, true);
            return [before, taps];
        }), [1, 1]);
        assert(await sender.$eval("#search", input => input.dispatchEvent(
            new Event("selectstart", {bubbles: true, cancelable: true}))), "Search text must stay selectable");
        await tvState(null);
        await sender.evaluate(() => closeMenu());
        await sender.waitForFunction(() => document.querySelector("#functions").getBoundingClientRect().left >= innerWidth - 1);
        // Older Android wrappers add their own hold-to-pin handler to the menu.
        await sender.evaluate(() => {
            document.body.appendChild(document.createElement("button")).id = "pin-game";
            document.addEventListener("pointerdown", function legacyPin(e) {
                if (e.target.closest(".game") && document.getElementById("pin-game")) events.push(["legacy-pin"]);
            }, true);
        });
        await touchHold(cover, 0, true);
        await sender.evaluate(() => document.getElementById("pin-game").remove());
        const press = selector => sender.$eval(selector, element => {
            element.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, isPrimary: true, pointerId: 7}));
        });
        const release = selector => sender.$eval(selector, element => {
            element.dispatchEvent(new PointerEvent("pointerup", {bubbles: true, isPrimary: true, pointerId: 7}));
            element.dispatchEvent(new MouseEvent("click", {bubbles: true, detail: 1}));
        });
        const hold = async selector => {
            if (selector === cover) {
                const box = await (await sender.$(selector)).boundingBox();
                await sender.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
                await sender.mouse.down();
                // A small movement over artwork must not start a native image drag.
                await sender.mouse.move(box.x + box.width / 2 + 6, box.y + box.height / 2);
            } else await press(selector);
            await sender.waitForFunction(() => {
                const select = document.querySelector(".modal #launch-destination");
                return select && select.value;
            });
            if (selector === cover) await sender.mouse.up();
            else await release(selector);
            const label = await sender.$eval("#launch-destination", el => el.selectedOptions[0].textContent);
            assert(await sender.$eval(".modal #launch-on-form", el => el.scrollWidth <= el.clientWidth));
            assert.match(label, /^Den · [0-9A-F]{4}$/);
            assert.strictEqual(await receiver.evaluate(() => screenMirror.identify(document.createElement("small")).textContent),
                "This Device · " + label);
        };
        await hold(cover);
        const id = await sender.$eval("#launch-destination", select => select.value);
        await sender.click("#launch-on-screen");
        await receiver.waitForFunction(() => events.some(([name]) => name === "/launch"));
        const events = await receiver.evaluate(() => events);
        assert.deepStrictEqual(events.map(e => e[0]), ["viewer", "/profiles", "/controls-multiple", "/launch"]);
        assert.deepStrictEqual(events[2][1].controllers[0].values.A, [2]);
        assert.strictEqual(events[3][1].playerId, "Den-player");
        assert.deepStrictEqual(events[3][1].parents, item.parents);
        assert.deepStrictEqual(events[3][1].gameControls[0].values.A, [3]);
        assert.deepStrictEqual(await sender.evaluate(() => events), []);
        await sender.waitForFunction(() => !disableMenuControls);
        await hold("#shadow-launch");
        await sender.click("#launch-on-shadow");
        await receiver.waitForFunction(() => [...document.querySelectorAll(".toast")].some(t => t.innerText === "Test complete"));
        assert.strictEqual(shadows.length, 1);
        assert.deepStrictEqual(shadows[0].profileNames, ["Den"]);
        assert.strictEqual(shadows[0].gameProfiles[0].name, "Den-game");
        assert.strictEqual(shadows[0].numControllers, 2);
        assert.strictEqual(shadows[0].playerId, "Den-player");
        const request = extra => sender.evaluate(data => new Promise(resolve =>
            socket.emit("launch-on", data, resolve)), {id, ...item, mode: "screencast", ...extra});
        // The target's current selection is unrelated. Its own Remote Mode
        // should open the requested nested Browser entry locally, even if its
        // Shadow Mode is enabled, and ignore any URL or script from the sender.
        await sender.waitForFunction(() => !disableMenuControls);
        await receiver.evaluate(() => {
            localStorage.guystationRemoteMode = localStorage.guystationShadowMode = "true";
            window.opened = [];
            window.gsExtensionRunScript = (url, script, options) => {
                opened.push([url, script, {returnToGuyStation: options.returnToGuyStation}]);
                window.finished = options.onClosed;
            };
            window.browserHomes = 0;
            window.gsExtensionHome = () => { browserHomes++; finished(); return true; };
        });
        await drawGame("bookshelf", site);
        await hold("#launch-game");
        assert.strictEqual(await sender.$eval("#launch-on-default", el => el.innerText), "Use Device Launch");
        assert.match(await sender.$eval("#launch-on-form [role=status]", el => el.textContent), /Remote Mode and Shadow Mode/);
        await sender.click("#launch-on-default");
        await receiver.waitForFunction(() => opened.length === 1);
        await sender.waitForFunction(() => deviceLaunch.running().length === 1 && !disableMenuControls);
        await buttons(true, true);
        const first = await sender.evaluate(() => deviceLaunch.running()[0]);
        assert.deepStrictEqual(first, {...site, paused: false, deviceId: id, deviceName: first.deviceName, localId: first.localId});
        assert.match(first.deviceName, /^Den · [0-9A-F]{4}$/);
        // A linked Browser tab is a valid destination. A blocked TV switch
        // must preserve that tab, but a second local launch can replace it.
        await receiver.evaluate(() => {
            localStorage.guystationRequireManualQuit = "true";
            const previous = makeRequest;
            makeRequest = (method, path, payload, done, fail, ...args) => {
                if (path !== "/launch/check") return previous(method, path, payload, done, fail, ...args);
                window.checked = Object.keys(payload);
                fail(JSON.stringify({message: "Please quit the current game first"}));
            };
        });
        assert.strictEqual(await request({}), "requireQuit");
        assert.strictEqual(await receiver.evaluate(() => browserHomes), 0);
        assert(await receiver.evaluate(() => checked.includes("requireManualQuit") &&
            !checked.includes("beforeLaunch") && !checked.includes("onQuitRequired")));
        await hold("#launch-game");
        assert.strictEqual(await sender.$eval("#launch-on-default", el => el.disabled), false);
        await sender.evaluate(() => closeModal(true));
        await sender.waitForFunction(() => !disableMenuControls);
        await receiver.evaluate(() => displayRunningGames());
        assert.strictEqual(await request({...site, mode: "default", siteUrl: "https://elsewhere.invalid", script: "ignored"}), "started");
        assert.strictEqual(await receiver.$(".modal #shadow-games-form"), null);
        assert.deepStrictEqual(await receiver.evaluate(() => opened), Array(2).fill([web.siteUrl, web.script, {returnToGuyStation: true}]));
        assert.strictEqual(await receiver.evaluate(() => events.length), 4);
        await sender.waitForFunction(() => deviceLaunch.running().length === 1);
        const replacement = await sender.evaluate(() => deviceLaunch.running()[0]);
        assert.notStrictEqual(first.localId, replacement.localId);
        const quit = row => sender.evaluate(row => deviceLaunch.quitLocal(row), row);
        const forwardQuit = row => sender.evaluate(row => new Promise(resolve => socket.emit("local-quit", row, resolve)), row);
        assert.strictEqual(await quit(first), false);
        assert.strictEqual(await forwardQuit(first), "unavailable");
        assert.strictEqual(await forwardQuit({deviceId: id}), "unavailable");
        assert.strictEqual(await receiver.evaluate(() => browserHomes), 1, "Close only the original tab when replacing it");
        await receiver.evaluate(() => {
            const form = document.createElement("div");
            form.id = "settings-form";
            form.innerHTML = '<input id="draft" value="keep">';
            launchModal(form);
        });
        assert.strictEqual(await quit(replacement), true);
        assert.strictEqual(await receiver.evaluate(() => browserHomes), 2);
        assert.strictEqual(await receiver.$eval(".modal #draft", el => el.value), "keep", "Quit only the linked tab");
        await receiver.evaluate(() => closeModal(true));
        await sender.waitForFunction(() => !deviceLaunch.running().length);
        // The page may have just lost the player before the server learns it.
        await receiver.evaluate(site => {
            window.viewerGone = false;
            deviceLaunch.setLocalGame(site, () => !viewerGone);
        }, site);
        await sender.waitForFunction(() => deviceLaunch.running().length === 1);
        await receiver.evaluate(() => { viewerGone = true; });
        assert.strictEqual(await quit(await sender.evaluate(() => deviceLaunch.running()[0])), false);
        await sender.waitForFunction(() => !deviceLaunch.running().length);
        assert.strictEqual(await receiver.evaluate(() => browserHomes), 2);
        await receiver.evaluate(row => new Promise(resolve => {
            socket.emit("local-game", {...row, game: "Unknown browser tab"});
            socket.emit("launch-list", resolve);
        }), first);
        const choices = await sender.evaluate(() => new Promise(resolve => socket.emit("launch-list", resolve)));
        assert.strictEqual(choices.find(option => option.id === id).busy, false, "Unknown items must not claim a device");
        const homeOn = target => sender.evaluate(target => new Promise(resolve => socket.emit("home-on", target, resolve)), target);
        // A real cross-origin popup can go Home without an extension when
        // the browser allows it and preserves the opener's window reference.
        await receiver.evaluate(() => {
            delete window.gsExtensionRunScript;
            delete window.gsExtensionHome;
            systemsDict.browser.games.Shows.games.TV.siteUrl = "http://player.invalid/watch";
        });
        assert.strictEqual(await request({...site, mode: "default"}), "started");
        const popup = await browser.waitForTarget(target => target.url() === "http://player.invalid/watch", {timeout: 6000});
        await buttons(true, true);
        assert.strictEqual(await homeOn(id), "home");
        await buttons(false, false);
        assert(!browser.targets().includes(popup), "Home should close the player tab without an extension");
        await receiver.evaluate(() => { window.open = () => null; });
        assert.strictEqual(await request({...site, mode: "default"}), "blocked");
        await receiver.evaluate(() => {
            localStorage.guystationRemoteMode = localStorage.guystationShadowMode = "false";
        });
        await sender.waitForFunction(() => !disableMenuControls);
        await drawGame("bookshelf");
        // A held Cocoa button must never also run its short-press handler.
        await buttons(false, false);
        await tvState(false);
        await sender.evaluate(() => {
            window.taps = [];
            // A catalog update can rebind onclick while the manager is open.
            for (const button of document.querySelectorAll("#go-home, #quit-game")) {
                button.addEventListener("click", event => {
                    event.stopImmediatePropagation();
                    taps.push(button.id);
                }, true);
            }
            window.homes = 0;
            window.gsExtensionHome = () => { homes++; return true; };
        });
        await receiver.evaluate(() => {
            window.homes = 0;
            window.gsExtensionHome = () => { homes++; return true; };
        });
        for (const destination of [id, "self"]) {
            await press("#go-home i");
            await sender.waitForSelector(".modal #home-on-screen");
            await release("#go-home i");
            await sender.waitForFunction(() => document.querySelector("#launch-destination").options.length === 3);
            assert(await sender.$eval("#home-on-screen", button => button.disabled));
            assert.strictEqual(await sender.$("#launch-on-default"), null);
            await sender.select("#launch-destination", destination);
            await sender.click("#home-on-screen");
            await (destination === id ? receiver : sender).waitForFunction(() => homes === 1);
            await sender.waitForFunction(() => !disableMenuControls);
        }
        assert.strictEqual(await receiver.evaluate(() => homes), 1);
        assert.strictEqual(await sender.evaluate(() => homes), 1);
        await press("#quit-game i");
        await sender.waitForSelector(".modal #shadow-games-form");
        await release("#quit-game i");
        assert.strictEqual(await sender.$eval("#shadow-games-form h2", el => el.innerText), "Running Management");
        await sender.evaluate(() => closeModal(true));
        await sender.waitForFunction(() => !disableMenuControls);
        assert.deepStrictEqual(await sender.evaluate(() => taps), []);
        for (const button of ["#go-home", "#quit-game"]) {
            await press(button);
            await release(button);
        }
        assert.deepStrictEqual(await sender.evaluate(() => taps), ["go-home", "quit-game"]);
        await tvState(null);
        assert.strictEqual(await request({mode: "local"}), "unavailable");
        assert.strictEqual(await request({game: "No such game"}), "unavailable");
        assert.strictEqual(await request({parents: [".."]}), "unavailable");
        await receiver.evaluate(() => displayRemoteMedia("media", "Film", [], false, true));
        await sender.waitForFunction(() => deviceLaunch.running().some(row => row.game === "Film"));
        const film = await sender.evaluate(() => deviceLaunch.running()[0]);
        assert(film.paused);
        await buttons(true, true); // Paused video is still open on the other screen.
        await sender.evaluate(() => displayRunningGames());
        assert.match(await sender.$eval("#shadow-games-form li", el => el.innerText), /Den · .*Paused/);
        await receiver.evaluate(() => deviceLaunch.setLocalGame({system: "media", game: "Film", parents: [], paused: false}));
        await sender.waitForFunction(() => document.querySelector("#shadow-games-form li").innerText.includes("Playing"));
        assert.strictEqual(await sender.evaluate(() => deviceLaunch.running()[0].localId), film.localId);
        await receiver.evaluate(() => document.querySelector("#remote-media-form").playTrack("Other"));
        await sender.waitForFunction(() => deviceLaunch.running().some(row => row.game === "Other"));
        await receiver.evaluate(() => { localStorage.guystationRemoteMode = "true"; });
        assert.strictEqual(await request({system: "media", game: "Film", parents: [], mode: "default"}), "started");
        await sender.waitForFunction(() => deviceLaunch.running().some(row => row.game === "Film"));
        assert.notStrictEqual(await sender.evaluate(() => deviceLaunch.running()[0].localId), film.localId);
        assert.strictEqual(await forwardQuit(film), "unavailable");
        assert.strictEqual(await quit(await sender.evaluate(() => deviceLaunch.running()[0])), true);
        await sender.waitForFunction(() => !document.querySelector("#shadow-games-form li"));
        await buttons(false, false);
        await sender.evaluate(() => closeModal(true));
        assert.strictEqual(await receiver.$(".modal #remote-media-form"), null);
        await receiver.evaluate(() => {
            const form = document.createElement("div");
            form.id = "remote-media-form";
            form.appendChild(document.createElement("video"));
            launchModal(form);
        });
        assert.strictEqual(await homeOn({id}), "unavailable");
        assert.strictEqual(await homeOn(id), "home");
        assert.strictEqual(await receiver.$(".modal #remote-media-form"), null);
        assert.strictEqual(await receiver.evaluate(() => homes), 1, "Leave the viewer without closing any Browser tab");
        await receiver.evaluate(() => displayPowerOptions());
        assert.strictEqual(await homeOn(id), "home");
        assert.strictEqual(await receiver.$(".modal #power-options-form"), null);
        assert.strictEqual(await receiver.evaluate(() => homes), 1, "Closing a menu must not affect other tabs");
        await receiver.evaluate(() => { pendingScreencastOpen = Promise.resolve(true); });
        assert.strictEqual(await homeOn(id), "busy", "Protect an in-flight screencast");
        assert.strictEqual(await request({}), "busy");
        await receiver.evaluate(() => {
            pendingScreencastOpen = null;
            const form = document.createElement("div");
            form.id = "messaging-form";
            form.innerHTML = '<textarea>unsent</textarea>';
            launchModal(form);
        });
        assert.strictEqual(await homeOn(id), "form", "Do not discard unsent messages");
        await receiver.evaluate(() => { localStorage.guystationRequireManualQuit = "false"; });
        assert.strictEqual(await request({}), "form");
        assert.strictEqual(await receiver.evaluate(() => events.length), 4);
        assert.strictEqual(await receiver.$eval(".modal textarea", el => el.value), "unsent");
        await receiver.$eval(".modal textarea", el => { el.value = ""; });
        assert.strictEqual(await homeOn(id), "home", "Empty Messages is safe to close");
        assert.strictEqual(await receiver.$(".modal"), null);
        await receiver.evaluate(() => {
            const form = document.createElement("div");
            form.id = "remote-screencast-form";
            form.innerHTML = '<input id="twitch-stream-name-input" value="Saved">';
            form.firstChild.value = "Draft";
            screencastViewerId = socket.id;
            window.stops = 0;
            launchModal(form, () => { stops++; screencastViewerId = null; });
        });
        const viewer = io.sockets.sockets.get(await receiver.evaluate(() => socket.id));
        viewer.screencastViewerId = viewer.id;
        viewer.notifyViewerChange();
        await buttons(true, false); // A viewer can go Home without a running TV game.
        assert.strictEqual(await request({}), "started", "Launch on an existing TV viewer");
        assert.strictEqual(await receiver.evaluate(() => stops), 0, "Retain the live screencast");
        assert.strictEqual(await request({system: "media", game: "Other", parents: [], mode: "default"}), "form");
        assert.strictEqual(await receiver.evaluate(() => stops), 0, "Keep the viewer while stream options are being edited");
        await receiver.$eval(".modal #twitch-stream-name-input", el => { el.value = el.defaultValue; });
        assert.strictEqual(await request({system: "media", game: "Other", parents: [], mode: "default"}), "started");
        assert.strictEqual(await receiver.evaluate(() => stops), 1, "Release the viewer when switching to local media");
        delete viewer.screencastViewerId;
        viewer.notifyViewerChange();
        assert.strictEqual(await homeOn(id), "home");
        await buttons(false, false);
        // Re-selecting the current Shadow must not disconnect other players.
        // A conflicting launch uses the freshly paused session for its prompt.
        await receiver.evaluate(item => {
            const form = document.createElement("div");
            form.id = "remote-screencast-form";
            const game = {...item, quitId: "old", sessionId: "live", ready: true, playing: true, paused: false};
            updateShadowGames([game]);
            shadowViewer = {ready: true, quitId: game.quitId};
            launchModal(form, () => {
                shadowViewer = null;
                socket.emit("test-pause", game);
            });
        }, item);
        assert.strictEqual(await request({mode: "shadow"}), "started");
        assert(await receiver.evaluate(() => shadowViewer && shadowViewer.ready));
        await receiver.evaluate(() => {
            shadowGames[0].game = "Another game";
            localStorage.guystationRequireManualQuit = "true";
        });
        assert.strictEqual(await request({mode: "shadow"}), "requireQuit");
        assert(await receiver.evaluate(() => shadowViewer && shadowViewer.ready));
        await receiver.evaluate(() => { localStorage.guystationRequireManualQuit = "false"; });
        assert.strictEqual(await request({mode: "shadow"}), "choice");
        assert(await receiver.$(".modal #shadow-replace"));
        assert.strictEqual(await receiver.evaluate(() => shadowGames[0].sessionId), "paused");
        assert.strictEqual(shadows.length, 1, "Never force a takeover or quit a conflicting game");
        assert.strictEqual(await homeOn(id), "home", "Leave a Shadow choice without starting or quitting a game");
        assert.strictEqual(await receiver.$(".modal #shadow-launch-form"), null);
        await receiver.evaluate(() => { updateShadowGames([]); displayRunningGames(); });
        assert.strictEqual(await request({}), "started", "A read-only menu should not block launches");
        assert.strictEqual(await receiver.$(".modal #shadow-games-form"), null);
        await receiver.evaluate(() => {
            const chat = document.createElement("div");
            chat.id = "messaging-form";
            chat.hidden = true;
            chat.innerHTML = '<input value="unsent">';
            launchModal(chat);
            const mirror = document.createElement("div");
            mirror.id = "mirror-viewer";
            chat.parentElement.appendChild(mirror);
            window.screenMirror.closeViewer = () => {
                mirror.remove();
                chat.hidden = false;
                return true;
            };
        });
        assert.strictEqual(await request({}), "form", "Keep a message draft behind a mirror");
        assert(await receiver.$(".modal #mirror-viewer"));
        await receiver.$eval(".modal #messaging-form input", el => { el.value = ""; });
        assert.strictEqual(await request({}), "started", "Switch away from a mirror above empty Messages");
        assert.strictEqual(await receiver.$(".modal"), null);
        await sender.waitForFunction(() => !disableMenuControls);
        await hold("#launch-game");
        await receiver.close();
        await sender.waitForFunction(() => !document.querySelector("#launch-destination").value);
        assert(await sender.$eval("#launch-on-screen", button => button.disabled));
        assert.strictEqual(await request({}), "unavailable");
        assert.strictEqual(await homeOn(id), "unavailable");
        const tv = await pageFor("TV");
        await sender.waitForFunction(() => document.querySelector("#launch-destination").options.length === 2);
        assert.strictEqual(await sender.$eval("#launch-destination", el => el.value), "", "Do not switch targets on disconnect");
        const tvId = await sender.$eval("#launch-destination", el => el.options[1].value);
        await sender.select("#launch-destination", tvId);
        assert.match(await sender.$eval("#launch-destination", el => el.selectedOptions[0].text), /^GuyStation · [0-9A-F]{4}$/);
        assert.strictEqual(await sender.$eval("#launch-on-screen", button => button.textContent), "Launch on GuyStation");
        assert(await sender.$eval("#launch-on-shadow", button => button.hidden));
        assert(await sender.$eval("#launch-on-default", button => button.hidden));
        assert.strictEqual(await request({id: tvId, mode: "default"}), "unavailable");
        assert.strictEqual(await request({id: tvId, mode: "shadow"}), "unavailable");
        await tv.evaluate(() => setGameInputActive(true));
        await sender.click("#launch-on-screen");
        await tv.waitForFunction(() => events.some(([name]) => name === "/launch"));
        assert.deepStrictEqual(await tv.evaluate(() => events.map(e => e[0])), ["/profiles", "/controls-multiple", "/launch"]);
        await tv.evaluate(() => {
            const previous = makeRequest;
            makeRequest = (method, path, payload, done, ...args) => {
                if (path !== "/home") return previous(method, path, payload, done, ...args);
                events.push([path, method]);
                done(JSON.stringify({systems: systemsDict, didPause: true}));
            };
        });
        await tv.evaluate(() => displayRunningGames());
        assert.strictEqual(await homeOn(tvId), "home");
        assert.strictEqual(await tv.$(".modal #shadow-games-form"), null);
        assert.deepStrictEqual(await tv.evaluate(() => events[3]), ["/home", "POST"]);
        await tv.evaluate(() => displayPowerOptions());
        assert.match(await tv.$eval("#power-options-form .device-identity", el => el.textContent),
            /^This Device · GuyStation · [0-9A-F]{4}$/);
        await sender.waitForFunction(() => !disableMenuControls);
        await sender.bringToFront();
        await sender.setViewport({width: 1366, height: 800, isMobile: true, hasTouch: true});
        await drawGame("classic");
        await sender.waitForFunction(() => {
            const img = document.querySelector(".game-preview-shown img");
            return img && img.getBoundingClientRect().left + img.width < innerWidth;
        });
        await touchHold(".game-preview-shown img", 5, true);
        await touchHold(".system.selected .game.selected .game-title", 5, true);
        assert.deepStrictEqual(errors, []);
        console.log("Device launch, destination settings, Home On, Stop hold, local game tracking, guarded Quit and EZ autoload passed.");
    } finally {
        if (browser) await browser.close();
        io.close();
        server.close();
    }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
