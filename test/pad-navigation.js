const assert = require("assert");
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer");

const assets = path.join(__dirname, "../assets");
const game = name => ({game: name, currentSave: "one", saves: {one: {screenshots: []}, two: {screenshots: []}}});
const systems = {
    browser: {games: {}},
    media: {games: {}},
    nes: {games: {
        Atlas: game("Atlas"),
        Folder: {game: "Folder", isFolder: true, games: {Leaf: game("Leaf")}}
    }},
    snes: {games: {Lake: game("Lake")}}
};

// Run the normal page load in a disposable profile. Neither HTTP nor Socket.IO
// can reach a station, including if a menu action accidentally launches a game.
async function fixture(page, server, errors, remotes = [], sent) {
    page.setDefaultTimeout(4000);
    page.on("pageerror", error => errors.push(error.message));
    await page.setViewport({width: server ? 1280 : 1024, height: 800});
    await page.setRequestInterception(true);
    page.on("request", request => {
        const file = new URL(request.url()).pathname;
        if (file === "/") return request.respond({contentType: "text/html", body: fs.readFileSync(path.join(assets, "index.html"))});
        if (file === "/assets/socket.io.js") return request.respond({contentType: "text/javascript", body: ""});
        if (file === "/message" && sent) {
            if (request.method() === "POST") sent.push(JSON.parse(request.postData()).message);
            return request.respond({contentType: "application/json", body: '{"status":"success"}', headers: {
                "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type"
            }});
        }
        if (/^\/assets\/(screensaver-engine|animals\/[\w-]+)\.svg$/.test(file)) {
            return request.respond({contentType: "image/svg+xml", body: fs.readFileSync(path.join(assets, file.slice(8)))});
        }
        if (/^\/assets\/[\w.-]+\.(js|css)$/.test(file)) {
            return request.respond({contentType: file.endsWith(".js") ? "text/javascript" : "text/css",
                body: fs.readFileSync(path.join(assets, path.basename(file)))});
        }
        if (file === "/data" || file === "/samba" || file === "/tv-remote") {
            if (file === "/tv-remote" && !["list", "status"].includes(JSON.parse(request.postData()).action)) {
                errors.push(request.postData());
            }
            return request.respond({contentType: "application/json", headers: {"Access-Control-Allow-Origin": "*"},
                body: JSON.stringify({status: "success", systems, systemsDictHash: "test",
                    systemsDictHashNoPlaytimeInfo: "test", remotes, ip: "127.0.0.1"})});
        }
        if (["xhr", "fetch"].includes(request.resourceType())) errors.push(request.method() + " " + file);
        return request.abort();
    });
    await page.evaluateOnNewDocument(server => {
        localStorage.guystationStartSystem = JSON.stringify({system: "nes"});
        localStorage.guystationMenuView = server ? "bookshelf" : "classic";
        const up = server ? 13 : 12;
        const mapping = {
            A: [1], B: [0], X: [3], Y: [2], L: [4], R: [5], L2: [6], R2: [7], Start: [9],
            Up: [up], Down: [up + 1], Left: [up + 2], Right: [up + 3],
            "Axis X-": ["0-"], "Axis X+": ["0+"], "Axis Y-": ["1-"], "Axis Y+": ["1+"]
        };
        if (!server) Object.assign(mapping, {X: ["10"], Y: ["11"]});
        localStorage.guystationJoyMapping = JSON.stringify(mapping);
        window.unexpected = [];
        window.io = {connect: () => ({
            id: "viewer", connected: true,
            on() {},
            emit(name, data, reply) {
                if (["mirror-register", "pip-register", "launch-register", "device-remote-register", "walkie-listen"].includes(name)) return;
                if (name === "menu-fullscreen") return reply(false);
                if (name === "pip-list" || name === "power-list") return data([]);
                if (name === "mirror-list") return data([{id: "other", name: "Other device"}, {id: "tv", name: "TV"}]);
                const route = data.url && data.url.split("?")[0];
                // Leave Browser Controls' video preview waiting for its peer.
                if (name === "request" && route === "/screencast/connect" && data.url.includes("numControllers=0")) return;
                if (name === "request" && route === "/screencast/stop") return;
                if (name === "request" && route === "/players" && data.method === "GET") {
                    const players = {active: "default", profiles: [{id: "default", name: "Default", blocked: []}],
                        hasPin: false, systems: ["nes", "snes"]};
                    return setTimeout(() => reply(JSON.stringify({status: "success", players})), 0);
                }
                if (name === "request" && ["/browser/url", "/browser/tabs"].includes(route)) return;
                if (name !== "request" || !["/data", "/system/has-updates", "/settings", "/message", "/profiles"].includes(route)) {
                    unexpected.push([name, data]);
                    return;
                }
                setTimeout(() => reply(JSON.stringify({status: "success", messages: [], profiles: {}, systemsDictHash: "test"})), 0);
            }
        })};
        window.pads = [0, 1].map(index => ({
            id: "Test pad " + index, index, connected: true, mapping: server ? "" : "standard",
            buttons: Array(17).fill(0), axes: [0, 0]
        }));
        Object.defineProperty(navigator, "getGamepads", {value: () => pads});
    }, server);
    await page.goto("http://guystation.invalid/" + (server ? "?is_server=true" : ""));
    await page.waitForSelector(".player-wrapper");
    await page.evaluate(() => {
        // Advance the real poller only at the input transitions specified by the test.
        clearTimeout(gamepadPollTimeout);
        window.poll = (...players) => {
            pads.forEach((pad, i) => {
                pad.buttons.fill(0);
                pad.axes.fill(0);
                for (const key of players[i] || []) {
                    const binding = typeof key === "number" ? key : joyMapping[key][0];
                    if (/^\d+$/.test(binding)) pad.buttons[binding] = 1;
                    else pad.axes[binding[0]] = binding[1] === "+" ? 1 : -1;
                }
            });
            manageGamepadInput();
            clearTimeout(gamepadPollTimeout);
        };
        window.press = key => { poll([key]); poll(); };
        poll();
    });
}

async function check(page, server) {
    const press = (...keys) => page.evaluate(keys => keys.forEach(press), keys);
    const focus = () => page.$$eval(".pad-focus", elements =>
        elements.map(el => el.id || el.htmlFor || el.textContent.trim()));
    const focused = async id => assert.deepStrictEqual(await focus(), [id]);
    const value = selector => page.$eval(selector, el => el.value);
    const hints = () => page.evaluate(() => {
        const el = document.querySelector("#pad-hints");
        return !!(el && el.offsetWidth && el.offsetHeight && getComputedStyle(el).visibility !== "hidden");
    });
    const selected = () => page.evaluate(() => {
        const shelf = document.querySelector(".system.selected");
        return [shelf.dataset.system, shelf.querySelector(".game.selected").dataset.game];
    });
    const start = ["nes", "Atlas"];
    assert.deepStrictEqual(await selected(), start);
    // Tab deliberately targets Players. Once the library moves, Enter should
    // launch the highlighted game even if the direction came from a gamepad.
    await page.keyboard.press("Tab");
    assert(await page.$("#open-players:focus"));
    await page.keyboard.press("Enter");
    await page.waitForSelector(".modal #player-profiles");
    await page.evaluate(() => closeModal());
    await page.waitForFunction(() => !disableMenuControls);
    const back = server ? "Left" : "Up";
    for (const move of [() => page.keyboard.press("Arrow" + back), () => press(back)]) {
        await press(server ? "Right" : "Down");
        assert.deepStrictEqual(await selected(), ["nes", "Folder"]);
        await page.focus("#open-players");
        await move();
        assert.deepStrictEqual(await selected(), start);
        await page.evaluate(() => {
            const original = launchGame;
            window.launched = [];
            launchGame = async (system, game) => { launched.push([system, game]); launchGame = original; };
        });
        await page.keyboard.press("Enter");
        assert.deepStrictEqual(await page.evaluate(() => { menuLaunchTaps.clear(); return launched; }), [start]);
    }
    // Existing stations can have an empty local menu profile. Use physical
    // button numbers here to exercise both raw Wii U and standard layouts.
    const fallback = await page.evaluate(() => {
        const profile = joyMapping, storage = localStorage.guystationJoyMapping, id = pads[0].id;
        pads[0].id = isServer ? "Nintendo Wii Remote Pro Controller (Vendor: 057e Product: 0330)" : "Xbox 360 Controller";
        joyMapping = {};
        localStorage.guystationJoyMapping = "{}";
        press(2); // X opens Cocoa.
        press(4); // L wraps to More.
        press(isServer ? 16 : 15); // Right from EZ Config.
        const remote = !!document.querySelector("#tv-remotes.pad-focus");
        press(isServer ? 0 : 1); // B returns to the library.
        const map = padNavigation.bindings(pads[0]);
        const result = [remote, map.A[0], map.Start[0], map.R2[0], localStorage.guystationJoyMapping];
        pads[0].id = id;
        joyMapping = profile;
        localStorage.guystationJoyMapping = storage;
        return result;
    });
    assert.deepStrictEqual(fallback, [true, server ? 1 : 0, 9, 7, "{}"]);
    assert.strictEqual(await page.$("#functions.open"), null);
    if (server) {
        // The host keeps polling behind a game. Returning with a stick and face
        // buttons still held must neither launch nor move the menu.
        await page.evaluate(() => {
            setGameInputActive(true);
            poll(["X"]);
            poll(["Y", "A", "Axis X+"]);
            setGameInputActive(false);
            poll(["Y", "A", "Axis X+"]);
        });
        assert.strictEqual(await page.$(".modal, #pad-keyboard, #functions.open"), null);
        assert.deepStrictEqual(await selected(), start);
    }
    // A fresh press from another pad still works, and holding X doesn't toggle twice.
    await page.evaluate(() => {
        const held = isServer ? ["Y", "A", "Axis X+"] : [];
        poll(held, ["X"]);
        poll(held, ["X"]);
        poll();
    });
    assert(await page.$("#functions.open #launch-game.pad-focus"), "X should open Cocoa on Launch");
    assert(await page.$("#favorite-game + #add-game"));
    assert(await page.$("#quick-resume + #add-save"));
    assert(await page.$$eval("#favorite-game i, #quick-resume i", icons => icons.length === 2 &&
        icons.every(icon => getComputedStyle(icon, "::before").content !== "none" &&
            getComputedStyle(icon).color === "rgb(255, 255, 255)")));
    assert(await hints());
    await press("Right", "A", "B"); // Only the pad that opened Cocoa owns the tray.
    await focused("launch-game");
    await page.evaluate(() => { poll([], ["B"]); poll(); });
    assert.strictEqual(await page.$("#functions.open"), null);
    await press("X");
    await page.evaluate(() => {
        poll(["B"], ["Right"]);
        poll([], ["Right"]);
        poll();
    });
    assert.strictEqual(await page.$("#functions.open"), null);
    assert.deepStrictEqual(await selected(), start, "Another player's held direction must not cross Back");
    await press("X", "Left");
    await focused("power-options");
    await press("Right");
    await focused("launch-game");
    if (!server) {
        await press("Up");
        assert(await page.$("#more-functions .function-row:last-child .pad-focus"), "Up should wrap to the bottom row");
        await press("Down");
        assert(await page.$("#game-functions .function-title + .function-row .pad-focus"), "Down should wrap to the top row");
        await press("B", "X");
        await page.setViewport({width: 720, height: 420});
        await press("Left");
        await focused("power-options");
        await page.$eval("#screencast", el => el.classList.add("inactive"));
        await press("Left");
        await focused("picture-in-picture");
        await press("Right", "Right");
        await focused("launch-game");
        await page.$eval("#screencast", el => el.classList.remove("inactive"));
        await page.setViewport({width: 1024, height: 800});
    }
    await press("R");
    await focused("quick-resume");
    await press("Right");
    await focused("add-save");
    await page.evaluate(() => {
        document.hasFocus = () => false;
        poll(["A"]);
        delete document.hasFocus;
        poll(["A"]);
        poll(["A"]);
        poll();
    });
    assert.strictEqual(await page.$(".modal"), null, "An A held across a focus change must not activate Cocoa");
    assert(await page.$("#functions.open"));
    await press("A");
    assert(await page.$(".modal #add-save-form"), "A fresh A after release must still activate Cocoa");
    await press("B");
    await focused("add-save");
    await page.evaluate(() => {
        window.originalRequest = makeRequest;
        window.historyChanges = [];
        makeRequest = (type, url, values, callback, ...rest) => {
            if (url === "/save/history") {
                const versions = values.save === "two" ? [] : [
                    {id: "new", time: 1700000000000, current: true},
                    {id: "old", time: 1600000000000, current: false}
                ];
                return callback(JSON.stringify({versions}));
            }
            if (url === "/save/restore") {
                historyChanges.push({type, ...values});
                return callback(JSON.stringify({status: "success"}));
            }
            return originalRequest(type, url, values, callback, ...rest);
        };
    });
    assert.strictEqual(await page.$("#save-functions #save-history"), null);
    await press("Right");
    await focused("update-save");
    await press("A");
    assert(await page.$(".modal #update-save-form"));
    assert.strictEqual(await page.$(".modal #save-history"), null);
    await press("B");
    if (server) await press("Right");
    else await press("Down", "Left");
    await focused("change-save");
    await press("A", "Down", "Down", "Down");
    assert(await page.$(".modal #change-save-form #save-history"));
    await focused("save-select");
    await press("Right", "Down", "Left");
    await focused("save-history");
    await press("A");
    assert.strictEqual(await value(".modal #save-select"), "two");
    assert.strictEqual(await page.$eval(".modal #restore-save", button => button.offsetWidth), 0);
    await press("B");
    await focused("save-history");
    assert.strictEqual(await value(".modal #save-select"), "two");
    await press("A", "Down", "Down", "Down");
    await focused("save-select");
    await press("Left");
    assert.strictEqual(await value(".modal #save-version"), "old");
    await press("Down", "Down");
    await focused("restore-save");
    await press("A");
    await focused("No");
    await press("B");
    await focused("restore-save");
    assert.deepStrictEqual(await page.evaluate(() => historyChanges), []);
    await press("A", "Right");
    await focused("Yes");
    await press("A");
    assert.deepStrictEqual(await page.evaluate(() => historyChanges),
        [{type: "POST", playerId: "default", system: "nes", parents: [], game: "Atlas", save: "one", version: "old"}]);
    await page.evaluate(() => { makeRequest = originalRequest; });
    await focused("change-save");
    await press("L");
    await focused("launch-game");
    await press("Y");
    await focused("pad-sort");
    await press("Right");
    assert.strictEqual(await page.evaluate(() => localStorage.guystationMenuSort), "totalPlaytime");
    await press("Left", "B");
    await focused("launch-game");
    assert.strictEqual(await page.evaluate(() => localStorage.guystationMenuSort), "");
    assert.deepStrictEqual(await selected(), start);
    await press("B", "X", "Y");
    await focused("pad-sort");
    await press("Down");
    await focused("Players");
    await press("A");
    await page.waitForSelector(".modal #player-profiles #player-select.pad-focus");
    assert.strictEqual(await value(".modal #player-select"), "default");
    await press("Down", "Down", "A");
    await focused("player-name");
    await press("Down", "Left");
    await focused("Choose Icon");
    await press("A", "Down");
    assert(await page.$(".modal #player-icons .pad-focus"));
    await press("B");
    await focused("Choose Icon");
    assert(await page.$(".modal #player-icons[hidden]"));
    await press("A", "Down", "Right", "A");
    await focused("Choose Icon");
    assert(await page.$(".modal .player-avatar img.player-animal"));
    await press("B");
    await focused("Edit Player");
    await press("B");
    await focused("Players");
    await press("B");
    await focused("launch-game");
    assert.deepStrictEqual(await selected(), start);
    await press("R", "R", "R2");
    await focused("joypad-config");
    await press("A");
    await page.waitForSelector(".modal #ez-profile-select");
    await focused("ez-profile-select");
    await press("Down", "Down", "Down");
    await focused("ez-inputs-toggle");
    assert(await page.$eval(".modal #ez-inputs", fields => fields.hidden));
    await press("Down");
    assert((await focus())[0].startsWith("ez-checkbox-"));
    await press("Up", "A", "Down");
    await focused("ez-input-0");
    await press("Down", "Up");
    assert(await page.$$eval(".modal [data-ez-button] input", fields => fields.every(input => !input.value)),
        "Moving between fields should not record the D-pad as a binding");
    const [field] = await focus();
    assert(field.startsWith("ez-input-"), "Expected a controller binding field");
    await press("A", "Y");
    assert.strictEqual(await value(".modal #" + field), server ? "button(2)" : "button(11)");
    await press("Up", "X");
    await focused(field);
    assert.strictEqual(await value(".modal #" + field), "");
    await press("Y", "Right", "B");
    await focused(field);
    assert.strictEqual(await value(".modal #" + field), "");
    await press("Y", "Right", "A");
    await focused(field);
    assert.strictEqual(await value(".modal #" + field), "key(9)");
    await press("Up", "A");
    await focused("ez-inputs-toggle");
    assert(await page.$eval(".modal #ez-inputs", fields => fields.hidden));
    await press("A", "Down");
    await focused(field);
    assert.strictEqual(await value(".modal #" + field), "key(9)");
    await press("B");
    await focused("joypad-config");
    assert(await page.$("#more-functions #joypad-config + #tv-remotes"));
    await press("Right");
    await focused("tv-remotes");
    await press("A");
    await page.waitForSelector(".modal .tv-toolbar select.pad-focus");
    await press("Right", "A");
    await page.waitForSelector(".modal .tv-editor");
    await press("B");
    assert.strictEqual(await page.$(".modal .tv-editor"), null);
    assert(await page.$(".modal .tv-toolbar"), "Back should cancel the TV editor and keep Remotes open");
    await press("B");
    await focused("tv-remotes");
    await press("Axis X+");
    await focused("messaging"); // Skip the disabled browser controls.
    await press("A");
    await focused("cast-screen");
    assert(await page.$(".modal #messaging-form #cast-screen svg"));
    await page.$eval(".modal #content-input", field => { field.value = "Unsent draft"; });
    // Enable the chooser on this HTTP fixture without granting any capture.
    await page.evaluate(() => Object.defineProperty(navigator, "mediaDevices", {
        configurable: true, value: {getDisplayMedia() { unexpected.push("screen capture"); }}
    }));
    await press("A");
    await page.waitForSelector(".modal #mirror-picker .pad-focus");
    await press("Down");
    await focused("mirror-destination");
    assert.strictEqual(await value(".modal #mirror-destination"), "");
    await press("Right");
    assert.strictEqual(await value(".modal #mirror-destination"), "other");
    await press("Down");
    await page.waitForSelector(".modal #mirror-picker input[type=checkbox].pad-focus");
    await press("A");
    assert.strictEqual(await page.$eval(".modal #mirror-picker input[type=checkbox]", field => field.checked), false);
    await press("B");
    await page.evaluate(() => { delete navigator.mediaDevices; });
    await focused("cast-screen");
    assert.strictEqual(await value(".modal #content-input"), "Unsent draft");
    await press("B");
    await focused("messaging");
    if (server) await press("Right", "Right");
    else await press("Down");
    await focused("power-options");
    assert.deepStrictEqual(await selected(), start);

    await page.evaluate(() => { poll(["A"]); poll(["A"]); poll(); });
    await page.waitForSelector(".modal #power-options-form");
    assert.strictEqual(await page.$$eval(".modal #power-options-form button", buttons =>
        buttons.some(button => button.textContent.trim() === "Players")), false);
    await focused("open-settings");
    if (!server) {
        assert.strictEqual(await page.$(".modal #reboot-machine"), null);
        await press("Up", "Up", "Up");
        await focused("power-device");
        await press("Right", "Down", "Down", "Down", "Down");
        await focused("open-settings");
    }
    await press("Up", "A");
    await page.waitForSelector(".modal #are-you-sure");
    await focused("No");
    await press("B");
    await focused("reboot-machine");
    await press("Down");
    await focused("open-settings");
    await press("A");
    await page.waitForSelector(".modal #update-settings-button");
    await focused("classic-view");
    await press("Down", "A");
    await focused("require-manual-quit");
    assert(await page.$eval(".modal #require-manual-quit", el => el.checked));
    if (!server) await press("Down", "Down", "Down"); // Remote Mode, Shadow Mode and its speed overlay.
    await press("Down");
    await focused("receive-walkie-talkie");
    assert(await page.$eval(".modal #receive-walkie-talkie", el => el.checked));
    await press("Down");
    await focused("screensaver-minutes");
    assert.strictEqual(await value(".modal #screensaver-minutes"), "5");
    await press("Left", "Left");
    assert.strictEqual(await value(".modal #screensaver-minutes"), "0");
    await press("Right");
    await focused("screensaver-preview");
    // The fixture has no covers, so Preview should draw the animal passengers.
    await page.evaluate(() => {
        poll(["A"]);
        poll(["A"]);
        poll();
    });
    assert(await page.$("#screensaver"), "Holding the Preview press should not immediately wake the menu");
    assert(await page.$eval("#screensaver", canvas => canvas.clientWidth === innerWidth &&
        canvas.clientHeight === innerHeight && canvas.getContext("2d").getImageData(1, 1, 1, 1).data[2] > 0));
    await press("B");
    assert.strictEqual(await page.$("#screensaver"), null);
    await focused("screensaver-preview");
    assert.strictEqual(await value(".modal #screensaver-minutes"), "0", "Waking should preserve the unsaved selection");
    assert.strictEqual(await page.evaluate(() => screensaverIdleMinutes()), 5);
    await new Promise(resolve => setTimeout(resolve, 300)); // Wake guard also absorbs synthesized keys.
    await press("Left");
    await focused("screensaver-minutes");
    await press("Down"); // Both empty TV menus are disabled.
    await focused("windowed-checkbox");
    await press("Down", "Down", "A", "Down");
    await focused("system-select");
    assert.strictEqual(await value(".modal #system-select"), "nes");
    await press("Right");
    assert.strictEqual(await value(".modal #system-select"), "snes");
    assert.strictEqual(await value(".modal #game-select"), "Lake", "Changing system should refresh the game choices");
    await press("A", "Left", "B");
    await focused("system-select");
    assert.strictEqual(await value(".modal #system-select"), "snes", "Back in a picker should cancel its draft");
    await press("B");
    await page.waitForSelector(".modal #power-options-form");
    await focused("open-settings");
    await page.evaluate(() => { poll(["B"]); poll(["B"]); poll(); });
    await page.waitForFunction(() => !disableMenuControls);
    await focused("power-options");
    assert.deepStrictEqual(await selected(), start);
    assert.strictEqual(await page.evaluate(() => requireManualQuitBeforeSwitching()), false, "Back must discard the edit");
    assert.strictEqual(await page.evaluate(() => screensaverIdleMinutes()), 5, "Back must discard the screensaver edit");
    await press("L", "Right", "A", "Down", "Down", "Down");
    await focused("save-input");
    await press("A", "A", "B");
    await focused("save-input");
    assert.strictEqual(await value(".modal #save-input"), "");
    await press("A", "A", "Start");
    assert.strictEqual(await value(".modal #save-input"), "q");
    assert(await page.$(".modal #add-save-form button:not(.inactive)"), "Committing text should enable the Add Save button");
    await press("B");
    await focused("add-save");

    const next = server ? "Right" : "Down";
    await page.evaluate(next => {
        poll(["B", next]);
        poll([next]);
        poll();
    }, next);
    assert.strictEqual(await page.$("#functions.open, .modal"), null);
    assert.deepStrictEqual(await selected(), start, "A direction held through Back should not move the library");
    await press(next);
    assert.deepStrictEqual(await selected(), ["nes", "Folder"]);
    await press("A", next);
    assert.deepStrictEqual(await selected(), ["nes", "Leaf"]);
    await press("B");
    assert.deepStrictEqual(await selected(), ["nes", "Folder"]);

    await press("Y", "A", "Y");
    assert.strictEqual(await value("#pad-keyboard-draft"), "q ");
    assert.strictEqual(await value("#search"), "", "Draft edits must not start a search");
    await press("B");
    assert.strictEqual(await page.$("#pad-keyboard"), null);
    assert.strictEqual(await value("#search"), "");
    await press("Y", "A", "X", "Down", "A", "Start");
    assert.strictEqual(await value("#search"), "a");
    await page.waitForFunction(() => !document.querySelector("[data-is-recent]"));
    await press("B");
    assert.strictEqual(await value("#search"), "");
    await page.waitForSelector("[data-is-recent]");
    assert(await hints());
    await page.mouse.move(20, 20);
    assert.strictEqual(await hints(), false, "Moving the mouse should hide the controller hints");

    // Stored mappings predating the shortcuts often lack B/X/Y. In particular
    // the raw Wii U Pro top button and a standard browser pad have different IDs.
    await page.evaluate(() => {
        const {X, Y, B, ...legacy} = joyMapping;
        joyMapping = legacy;
        localStorage.guystationJoyMapping = JSON.stringify(legacy);
        pads[0].id = isServer ? "Nintendo Wii Remote Pro Controller" : "Nintendo Switch Pro Controller";
    });
    await press(server ? 2 : 3);
    assert(await page.$("#functions.open"));
    await press(0, server ? 3 : 2);
    assert(await page.$("#pad-keyboard"));
    await press(0);
    assert.strictEqual(await page.$("#functions.open, #pad-keyboard"), null);

    if (!server) {
        // Browser Controls previews a stream but reserves no controllers.
        await page.evaluate(() => {
            const emit = socket.emit;
            window.sentText = [];
            window.forwardedKeys = [];
            sendRTCMessage = event => forwardedKeys.push(event);
            socket.connected = true;
            socket.emit = function(path, text, ack) {
                if (path !== "/browser/text") return emit.apply(this, arguments);
                sentText.push(text);
                window.finishSend = ok => ack(ok ? false : "Choose a field first");
            };
            displayBrowserControls();
        });
        assert(await page.$(".modal #browser-controls-form .screencast-wrapper video"));
        await press("Down");
        await focused("address-bar");
        await press("Up", "A", "A", "Right", "A", "Start");
        await focused("forward-input");
        assert.strictEqual(await value("#forward-input"), "qw");
        assert.deepStrictEqual(await page.evaluate(() => sentText), [], "Done should only finish the draft");
        await press("Right");
        await focused("send-browser-text");
        await press("A", "A");
        assert.deepStrictEqual(await page.evaluate(() => sentText), ["qw"]);
        await page.evaluate(() => finishSend(false));
        assert.strictEqual(await value("#forward-input"), "qw", "Keep the draft if the page has no field selected");
        assert.strictEqual(await page.$eval(".toast:last-of-type", el => el.innerText), "Choose a field first");
        await page.focus("#forward-input");
        await page.keyboard.type(" two");
        await page.keyboard.press("Enter");
        await page.evaluate(() => finishSend(true));
        assert.strictEqual(await value("#forward-input"), "");
        await page.keyboard.press("Enter");
        assert.deepStrictEqual(await page.evaluate(() => sentText), ["qw", "qw two"]);
        assert.deepStrictEqual(await page.evaluate(() => forwardedKeys), [], "Never forward draft keystrokes to the preview");
        await page.evaluate(() => document.activeElement.blur());
        await page.keyboard.down("Shift");
        await page.focus("#forward-input");
        await page.keyboard.up("Shift");
        assert.deepStrictEqual(await page.evaluate(() => forwardedKeys.map(event => event.body.down)), [true, false],
            "Entering the draft must still release modifiers held over the preview");
        await page.evaluate(() => { navigating = true; forwardedKeys.length = 0; });
        await page.focus("#address-bar");
        await page.keyboard.type("local address");
        assert.deepStrictEqual(await page.evaluate(() => forwardedKeys), []);
        await page.evaluate(() => { navigating = false; document.activeElement.blur(); });
        await page.keyboard.press("Tab");
        assert.strictEqual(await page.evaluate(() => document.activeElement.tagName), "BODY");
        await page.keyboard.down("Shift");
        await page.evaluate(() => window.dispatchEvent(new Event("blur")));
        await page.keyboard.up("Shift");
        assert.deepStrictEqual(await page.evaluate(() => forwardedKeys.map(event => event.body.down)), [true, false, true, false]);
        await page.setViewport({width: 390, height: 700});
        assert(await page.$eval(".modal", modal => modal.scrollWidth <= modal.clientWidth), "The text controls must fit a phone");
        await page.setViewport({width: 1024, height: 800});
        await press(0);
        assert.strictEqual(await page.$(".modal"), null, "Back should close Browser Controls");

        await page.evaluate(() => {
            pads[0].id = "Standard pad";
            joyMapping = {...joyMapping, A: ["0"]};
        });
        await press(2);
        assert(await page.$("#functions.open"));
        await press(1, 3);
        assert(await page.$("#pad-keyboard"), "A on button 0 leaves button 1 for Back");
        await press(1);

        // While viewing the TV, these same buttons belong to the remote game.
        const events = await page.evaluate(() => {
            const sent = [];
            sendRTCMessage = ({body: {event}}) => {
                if (event && event.type === 1 && event.value) sent.push(event.code);
            };
            const dialog = document.createElement("div");
            dialog.appendChild(createButton("Start stream", () => {
                const viewer = document.createElement("div");
                viewer.id = "remote-screencast-form";
                viewer.appendChild(createInteractiveScreencast());
                launchModal(viewer);
                currentConnectedVirtualControllers = 1;
            }));
            launchModal(dialog);
            poll(["A"]); // Activate the action before releasing A.
            poll(["A"]);
            poll(["A"]);
            poll();
            const carried = sent.splice(0);
            for (const button of [0, 1, 2, 3, 12]) press(button);
            return {carried, sent};
        });
        assert.deepStrictEqual(events.carried, [], "The stream must not receive the A used to open it");
        assert.deepStrictEqual(events.sent, [0x130, 0x131, 0x133, 0x134, 0x13e]);
        assert(await page.$(".modal .screencast-wrapper"));
        assert.strictEqual(await page.$("#functions.open, #pad-keyboard, .pad-focus"), null);
        assert.strictEqual(await hints(), false);
    }
}

async function checkActionHolds(page) {
    const errors = [];
    await fixture(page, false, errors);
    const events = () => page.evaluate(() => actions.splice(0));
    await page.evaluate(() => {
        updateTVGame({tvGame: {system: "nes", game: "Test", parents: [], tvSessionId: "test", paused: false}});
        window.actions = [];
        for (const button of document.querySelectorAll("#go-home, #quit-game")) {
            button.onclick = event => {
                event.stopPropagation();
                actions.push("tap " + button.id);
            };
        }
        window.openHeldMenuAction = button => {
            actions.push("held " + button.id);
            const form = document.createElement("div");
            form.id = "held-action";
            const next = createButton("Next", () => actions.push("unexpected selection"));
            form.appendChild(next);
            launchModal(form);
            next.focus();
        };
        press("X");
        for (let i = 0; i < 3 && !document.querySelector("#quit-game.pad-focus"); i++) press("Right");
    });
    assert(await page.$("#quit-game.pad-focus"));
    await page.evaluate(() => poll(["A"]));
    assert.deepStrictEqual(await events(), [], "Stop must not quit anything on button-down");
    await page.evaluate(() => {
        poll();
        let now = performance.now();
        performance.now = () => now;
        poll(["Start"]);
        now += 499;
        poll(["Start"], ["A"]);
        now++;
        poll(["Start"]);
        poll(["Start"]);
        poll();
        delete performance.now;
    });
    assert.deepStrictEqual(await events(), ["tap quit-game", "held quit-game"]);
    assert(await page.$("#held-action button.pad-focus"));
    await page.evaluate(() => {
        press("B");
        press("Right");
        press("Start");
        poll(["A"]);
        poll(["A", "Left"]); // Moving off Home cancels the pending action.
        poll();
        poll(["A"]);
        pads[0].connected = false;
        poll();
        pads[0].connected = true;
        poll();
    });
    assert.deepStrictEqual(await events(), ["tap go-home"], "Navigation and disconnect must cancel the press");
    assert(await page.$("#functions.open"));
    await page.focus("#go-home");
    await page.keyboard.press("Space");
    await page.keyboard.down("Enter");
    await page.keyboard.down("Enter");
    assert.deepStrictEqual(await events(), ["tap go-home"]);
    await page.keyboard.up("Enter");
    assert.deepStrictEqual(await events(), ["tap go-home"]);
    await page.focus("#quit-game");
    await page.keyboard.down("Space");
    await page.focus("#go-home");
    await page.focus("#quit-game");
    await page.keyboard.up("Space");
    assert.deepStrictEqual(await events(), [], "Refocusing Stop must not revive an abandoned press");
    await page.keyboard.down("Enter");
    await page.waitForSelector(".modal #held-action");
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    assert.deepStrictEqual(await events(), ["held quit-game"], "A hold must not activate the next dialog");
    assert.deepStrictEqual(await page.evaluate(() => unexpected), []);
    assert.deepStrictEqual(errors, []);
    await page.close();
}

async function checkMessages(page) {
    const errors = [], sent = [];
    await fixture(page, false, errors, [], sent);
    await page.setViewport({width: 360, height: 740});
    const name = "<b>Untrusted name</b>";
    const text = 'See (https://example.org/a_(b)?a=1&b=2), www.example.com and example.net:8080/path! ' +
        '<img src=x onerror="injected=true"> javascript:alert(1) https://name:pass@example.org';
    await page.evaluate(({name, text}) => {
        localStorage.guystationMessagingUsername = "Old username";
        playerProfiles.sync({id: "guest", name: "Guest", icon: "cheetah", blocked: []});
        messages = [{id: 1, user: {id: "other", name}, content: text}];
        displayMessaging();
    }, {name, text});
    await page.waitForSelector(".modal-shown #messaging-box .message a");
    const alias = () => page.$eval(".modal #username-input", field => [field.placeholder, field.value]);
    assert.deepStrictEqual(await alias(), ["Guest", ""]);
    assert(await page.$('.modal label .message-avatar img[src="/assets/animals/cheetah.svg"]'));
    const verify = async selector => {
        const result = await page.$eval(selector, row => ({
            text: row.textContent,
            links: [...row.querySelectorAll("a")].map(a => [a.textContent, a.href, a.target, a.rel]),
            unsafe: !!row.querySelector("img, b, script, [onerror]") || !!window.injected
        }));
        assert.strictEqual(result.text, name + ": " + text);
        assert.strictEqual(result.unsafe, false);
        assert.deepStrictEqual(result.links, [
            ["https://example.org/a_(b)?a=1&b=2", "https://example.org/a_(b)?a=1&b=2"],
            ["www.example.com", "https://www.example.com/"],
            ["example.net:8080/path", "https://example.net:8080/path"]
        ].map(link => link.concat("_blank", "noopener noreferrer")));
    };
    await verify("#messaging-box .message");
    await page.$eval("#messaging-box a", link => link.addEventListener("click", event => {
        event.preventDefault();
        window.clickedLink = link.href;
    }));
    await page.click("#messaging-box a");
    assert.strictEqual(await page.evaluate(() => clickedLink), "https://example.org/a_(b)?a=1&b=2");
    await page.type("#username-input", "Alice");
    await page.type("#content-input", "First");
    const posted = () => page.waitForResponse(res => res.request().method() === "POST" && new URL(res.url()).pathname === "/message");
    await Promise.all([posted(), page.keyboard.down("Enter")]);
    await page.keyboard.down("Enter"); // auto-repeat
    await page.keyboard.up("Enter");
    await page.keyboard.press("Enter"); // empty draft
    assert(await page.$("#send-message.inactive"));
    await page.type("#content-input", "Second");
    await Promise.all([posted(), page.keyboard.press("Enter")]);
    assert.deepStrictEqual(sent.map(m => [m.user.name, m.content]), [["Alice", "First"], ["Alice", "Second"]]);
    assert.strictEqual(await page.$eval("#content-input", input => input.value), "");
    await page.evaluate(() => {
        closeModal(true);
        displayMessaging();
        playerProfiles.sync({id: "guest", name: "Guest 2", icon: "dog", blocked: []});
        messages = [{id: 2, user: {id: "other", name: "Guest", icon: "cheetah"}, content: "Hello"}];
        updateMessages(document.querySelector(".modal #messaging-box"));
    });
    assert.deepStrictEqual(await alias(), ["Guest 2", ""]);
    assert(await page.$('.modal label .message-avatar img[src="/assets/animals/dog.svg"]'));
    assert(await page.$('.modal .message .message-avatar img[src="/assets/animals/cheetah.svg"]'));
    await page.type(".modal #content-input", "Third");
    await Promise.all([posted(), page.click(".modal #send-message")]);
    assert.strictEqual(sent[2].user.name, "");
    assert.strictEqual(sent[2].user.id, sent[0].user.id);
    assert.strictEqual(await page.evaluate(() => playerProfiles.sender().name), "Guest 2");
    await page.evaluate(({name, text}) => {
        const fragment = document.createDocumentFragment();
        fragment.appendChild(createMessageRow({user: {name}, content: text}));
        createToast(fragment);
    }, {name, text});
    await verify(".toast .message");
    assert.deepStrictEqual(errors, []);
    await page.close();
}

async function checkRemote(page) {
    const errors = [];
    await fixture(page, false, errors, [{id: "tv", type: "roku", name: "TV", ip: "192.0.2.1"}]);
    const press = (...keys) => page.evaluate(keys => keys.forEach(press), keys);
    await page.evaluate(() => { localStorage.guystationLastRemote = "tv"; });
    await press("X", "L", "Right", "A");
    await page.waitForSelector(".tv-toolbar select.pad-focus");
    await press("Right", "Right", "A");
    await page.waitForSelector(".tv-editor");
    for (let n = 0; n < 9 && !await page.$(".tv-manage .pad-focus"); n++) await press("Down");
    assert(await page.$(".tv-manage .pad-focus"));
    await press("A");
    assert(await page.$(".pad-cancel.pad-focus"), "Removing a remote must default to Cancel");
    await press("B");
    assert(await page.$(".tv-manage .pad-focus"));
    await press("B", "B", "B");
    assert.strictEqual(await page.$(".modal, #functions.open"), null);
    assert.deepStrictEqual(errors, [], "Cancel must not send any TV commands");
}

async function run() {
    const browser = await puppeteer.launch({
        executablePath: process.env.CHROME_BIN ||
            (fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : puppeteer.executablePath()),
        args: ["--no-sandbox", "--no-proxy-server"]
    });
    try {
        for (const server of [true, false]) {
            const page = await browser.newPage();
            const errors = [];
            await fixture(page, server, errors);
            await check(page, server);
            assert.deepStrictEqual(await page.evaluate(() => unexpected), []);
            assert.deepStrictEqual(errors, []);
            await page.close();
        }
        await checkActionHolds(await browser.newPage());
        await checkMessages(await browser.newPage());
        await checkRemote(await browser.newPage());
    } finally {
        await browser.close();
    }
}

run().then(() => console.log("Controller navigation browser checks passed")).catch(error => {
    console.error(error);
    process.exitCode = 1;
});
