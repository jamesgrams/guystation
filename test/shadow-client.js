"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer");

async function checkDialog(page, status, controls) {
    const actual = await page.$eval(".modal [data-shadow]", form => {
        const buttons = Array.from(form.querySelectorAll("#shadow-controls button"));
        const modal = form.parentElement;
        const padding = getComputedStyle(form.querySelector("#shadow-status"));
        return {
            title: form.querySelector("h2").innerText,
            status: form.querySelector("#shadow-status[role=status]").innerText,
            controls: buttons.map(button => button.innerText.trim()),
            padded: form.id === "shadow-launch-form"
                ? parseFloat(padding.paddingTop) >= 10 && parseFloat(padding.paddingBottom) >= 16
                : parseFloat(padding.paddingBottom) >= 12,
            fits: modal.scrollWidth <= modal.clientWidth && buttons.every(button =>
                button.offsetWidth && button.scrollWidth <= button.clientWidth)
        };
    });
    assert.deepStrictEqual(actual, {title: "Shadow Launch", status, controls, padded: true, fits: true});
}

async function checkPipDuringShadow(page, mode) {
    // Keep the live Shadow viewer and its document-level outside-click handler.
    // Reuse the test video for PiP. Its signaling is covered in pip-devices.js.
    const prior = await page.evaluate(() => {
        const saved = systemsDict;
        systemsDict = {browser: {games: {}}};
        notify("pip-invite", {session: "second-video", kind: "browser", muteMode: "game"});
        systemsDict = saved;
        const pip = document.querySelector("#device-pip video");
        if (!pip) throw Error("PiP should accept a video while a Shadow game is open");
        pip.srcObject = document.querySelector(".screencast-wrapper video").srcObject;
        return {token: shadowViewer.token, index: events.length};
    });
    const press = label => {
        const selector = '#device-pip [aria-label="' + label + '"]';
        return mode === "touch" ? page.tap(selector) : page.click(selector);
    };
    await page.waitForFunction(() => {
        const video = document.querySelector("#device-pip video");
        return video.videoWidth && !video.paused;
    });
    assert(await page.$eval(".screencast-wrapper audio", el => el.muted));
    await press("Mute Video");
    assert(await page.$eval("#device-pip video", el => el.muted));
    if (mode === "fullscreen") {
        assert(await page.$eval(".screencast-wrapper", el => document.fullscreenElement === el && !el.querySelector("audio").muted));
        await page.evaluate(() => document.exitFullscreen());
    }
    await press("Fullscreen");
    assert(await page.$eval("#device-pip.expanded video", video => !video.paused));
    await press("Stop");
    assert.strictEqual(await page.$("#device-pip"), null);
    assert.strictEqual(await page.evaluate(() => shadowViewer && shadowViewer.ready && shadowViewer.token), prior.token,
        "PiP controls must not send a click outside the game or release the Shadow player");
    assert(await page.$eval(".screencast-wrapper video", video => !video.paused && video.srcObject.active));
    assert(!await page.evaluate(index => events.slice(index).some(([name, data]) =>
        name === "shadow-input" && data.path === "/screencast/pointer" && data.body.button), prior.index),
        "PiP controls must not click through to the game");
}

async function checkDesktopSpeed(page, events) {
    const setOverlay = enabled => page.evaluate(show => {
        localStorage.guystationShadowSpeedButton = show;
        refreshSpeedOverlay();
    }, enabled);
    const button = ".modal .screencast-wrapper .speed-overlay";
    const action = "#shadow-tools .speed-action";
    const visible = selector => page.$eval(selector, el => !!el.offsetWidth);
    const status = data => page.evaluate(state => notify("screencast-speed", state), {
        shadow: true, generation: "desktop", available: true, active: false, label: "1×", ...data
    });
    async function clickOverlay() {
        assert(!await visible(action), "Expanded views must not duplicate the speed control");
        assert(await page.$eval(button, el => {
            const rect = el.getBoundingClientRect();
            const wrapper = el.parentElement.getBoundingClientRect();
            return rect.top === wrapper.top + 5 && rect.left === wrapper.left + 5 &&
                rect.width === 52 && rect.height === 52;
        }), "The desktop speed control belongs at the top left of the video surface");
        const before = (await events()).length;
        await page.click(button);
        assert.deepStrictEqual((await events()).slice(before).filter(([name]) => name === "shadow-input"),
            [["shadow-input", {path: "/screencast/speed", body: {generation: "desktop"}}]],
            "Clicking the speed control must not click through to the game");
        assert(await page.$eval(button, el => el !== document.activeElement));
    }
    assert(!await visible(button) && !await visible(action));
    await status({});
    assert.strictEqual(await page.$("#shadow-show-speed"), null, "The preview has no extra speed checkbox");
    assert(!await visible(button), "Desktop speed overlay is opt-in");
    assert(await visible(action));
    const before = (await events()).length;
    await page.click(action);
    assert.deepStrictEqual((await events()).slice(before).filter(([name]) => name === "shadow-input"),
        [["shadow-input", {path: "/screencast/speed", body: {generation: "desktop"}}]]);
    assert(await page.$eval(action, el => el !== document.activeElement));
    await setOverlay(true);
    assert(!await visible(button), "The preview has one direct action, even if the overlay is enabled");
    await status({active: true, label: "2×"});
    assert.deepStrictEqual(await page.$eval(action, el => [el.getAttribute("aria-pressed"), el.dataset.speed]), ["true", "2×"]);
    assert(await page.$eval(action, el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight));
    assert.deepStrictEqual(await page.$eval(button, el => [el.getAttribute("aria-pressed"), el.dataset.speed]), ["true", "2×"]);
    await page.click("#screencast-size-change");
    await clickOverlay();
    await page.click("#screencast-stretch");
    assert(await page.$(".modal.fit-screen.screencast-stretched"));
    await checkPipDuringShadow(page, "fit");
    await clickOverlay();
    await page.click("#screencast-size-change");
    await page.click('#shadow-tools [aria-label="Fullscreen"]');
    await page.waitForFunction(() => document.fullscreenElement === document.querySelector(".screencast-wrapper"));
    await clickOverlay();
    await checkPipDuringShadow(page, "fullscreen");
    assert(await visible(action));
    await setOverlay(false);
    await page.click("#screencast-size-change");
    assert(!await visible(button) && !await visible(action));
    await page.click("#screencast-size-change");
    assert.strictEqual(await page.evaluate(() => localStorage.guystationShadowSpeedButton), "false");
    await setOverlay(true);
    await status({available: false});
    assert(!await visible(button) && !await visible(action));
}

async function checkGameEscape(page, events) {
    const before = (await events()).length;
    await page.focus(".modal #screencast-size-change");
    await page.keyboard.press("Escape");
    assert(await page.$(".modal #remote-screencast-form"), "One Escape should reach the game without closing the viewer");
    assert.deepStrictEqual((await events()).slice(before)
        .filter(([name, data]) => name === "shadow-input" && data.path === "/screencast/buttons")
        .map(([, data]) => [data.body.buttons, data.body.down]), [[[27], true], [[27], false]]);
}

async function checkComputers(page, ready, events) {
    for (const system of ["pc", "dos"]) {
        const before = (await events()).length;
        await page.evaluate(system => {
            row.dataset.sourceSystem = system;
            row.dataset.game = "Example";
            updateShadowLaunchButton(row);
            launch();
        }, system);
        const [name, request] = (await events())[before];
        assert.strictEqual(name, "shadow-start");
        assert.strictEqual(request.system, system);
        assert.strictEqual(request.profileNames, undefined);
        assert.strictEqual(request.gameProfiles, undefined);
        await page.evaluate(() => started({ok: true}));
        await ready();
        await checkGameEscape(page, events);
        await page.evaluate(() => notify("shadow-ended", {}));
        await page.waitForFunction(() => !disableMenuControls);
    }
}

async function checkShadowMode(page, ready, events) {
    const starts = async () => (await events()).filter(([name]) => name === "shadow-start").map(([, data]) => data);
    const before = (await starts()).length;
    const phone = {width: 375, height: 667}, desktop = {width: 1440, height: 640};
    await page.setViewport(phone);
    await page.evaluate(() => {
        // Exercise Fit at both aspect ratios. Touch controls are checked separately.
        isTouch = () => false;
        localStorage.guystationShadowMode = "true";
        systemsDict = {steam: {games: {"98765": {game: "98765", title: "Train & Friends"}}}};
        row.dataset.sourceSystem = "steam";
        row.dataset.game = "98765";
        row.dataset.parents = "";
        row.onclick = event => {
            event.stopPropagation();
            activateMenuItem("mouse", row, true, event.detail);
        };
        row.click();
    });
    await checkDialog(page, "Starting Train & Friends…", ["Cancel"]);
    const steam = (await starts())[before];
    assert.strictEqual(steam.game, "98765");
    assert.strictEqual(steam.resumeOnly, false);
    assert.strictEqual(await page.evaluate(() => {
        started({ok: true});
        return document.querySelector(".modal #shadow-status").innerText;
    }), "Waiting for video from Train & Friends…");
    await ready();
    await checkGameEscape(page, events);
    assert(await page.$eval(".modal .speed-overlay", el => localStorage.guystationShadowSpeedButton === "true" && el.classList.contains("hidden")),
        "New desktop viewers remember the opt-in but wait for a supported game");
    assert.strictEqual(await page.$(".modal .shadow-cursor"), null);
    assert.strictEqual(await page.$eval(".modal video", el => getComputedStyle(el).cursor), "none",
        "The viewer must not draw a second cursor over the virtual desktop");
    assert.strictEqual(await page.$eval(".modal .screencast-wrapper", el => getComputedStyle(el).cursor), "none",
        "The fullscreen surface must not bring back the local pointer between frames");
    await page.click(".modal #screencast-size-change");
    await page.evaluate(() => { localStorage.guystationScreencastView = "fullscreen"; });
    await page.click(".modal #screencast-stretch");
    assert(await page.$(".modal.fit-screen.screencast-stretched"));
    assert.strictEqual(await page.evaluate(() => localStorage.guystationScreencastView), "fullscreen");
    // Touch fullscreen moves the video outside the modal. The game already
    // draws a pointer, even if the local mouse never moved or the window blurred.
    await page.evaluate(() => {
        isTouch = () => true;
        fullscreenVideo(document.querySelector(".modal .screencast-wrapper"));
        window.dispatchEvent(new Event("blur"));
    });
    assert.deepStrictEqual(await page.$eval(".black-background", bg =>
        [bg, bg.querySelector(".screencast-wrapper"), bg.querySelector("video"), bg.querySelector("#exit-button")]
            .map(el => getComputedStyle(el).cursor)), ["none", "none", "none", "pointer"]);
    await page.evaluate(() => {
        click(".black-background #exit-button");
        isTouch = () => false;
    });
    await page.evaluate(() => notify("shadow-home"));
    await page.waitForFunction(() => !disableMenuControls);
    assert.strictEqual(await page.$eval("#shadow-launch", el => el.title), "Shadow Launch · Train & Friends");

    // The second click on the underlying shelf must not dismiss the conflict,
    // resume the wrong game, or fall through to the TV.
    const prevented = await page.evaluate(() => {
        localStorage.guystationRequireManualQuit = "true";
        row.dataset.sourceSystem = "browser";
        row.dataset.game = "Example";
        row.click();
        return !row.dispatchEvent(new MouseEvent("click", {detail: 2, bubbles: true, cancelable: true}));
    });
    assert(prevented);
    await checkDialog(page, "Train & Friends", ["Resume", "Quit Shadow", "Running Management"]);
    assert.match(await page.$eval(".modal .shadow-notice", el => el.innerText), /quit the current shadow game/i);
    assert.strictEqual((await starts()).length, before + 1);
    await page.evaluate(() => {
        closeModal(true);
        localStorage.removeItem("guystationRequireManualQuit");
        row.dataset.sourceSystem = "steam";
        row.dataset.game = "98765";
        row.click();
        click(".modal #shadow-resume");
    });
    await checkDialog(page, "Resuming Train & Friends…", ["Cancel"]);
    assert.deepStrictEqual((await starts()).slice(before), [steam, {...steam, resumeOnly: true}]);
    assert(!(await events()).some(([name, data]) => name === "shadow-quit" && data.token === steam.token));
    await page.evaluate(() => started({ok: true}));
    await ready();
    assert(await page.$(".modal.fit-screen.screencast-stretched"), "Resume should remember Shadow's stretch preference");
    await page.click(".modal #screencast-size-change");
    assert.strictEqual(await page.$(".modal.screencast-stretched"), null);
    await page.click(".modal #screencast-size-change");
    assert.strictEqual(await page.$eval(".modal video", video => getComputedStyle(video).objectFit), "contain");
    assert.deepStrictEqual(await page.evaluate(() => [localStorage.guystationShadowView,
        localStorage.guystationScreencastView]), ["fit", "fullscreen"]);
    await page.click(".modal #screencast-size-change");
    await checkDialog(page, "Train & Friends", ["Quit Shadow"]);
    for (const size of [desktop, phone]) {
        await page.setViewport(size);
        assert(await page.$eval(".modal [data-shadow]", form => {
            const right = selector => form.querySelector(selector).getBoundingClientRect().right;
            const edge = right("video");
            return Math.abs(right("#shadow-tools .screen-button") - edge) < 1 &&
                Math.abs(right("#shadow-quit") - edge) < 1 && form.scrollWidth <= form.clientWidth;
        }), "Shadow controls should line up with the video's right edge");
    }
    assert(await page.$eval(".modal label[for=shadow-mute]", label => {
        const text = label.querySelector("span").getBoundingClientRect();
        const box = label.querySelector("input").getBoundingClientRect();
        return box.left - text.right >= 6 && box.left - text.right <= 10 &&
            Math.abs(box.top + box.height / 2 - text.top - text.height / 2) < 1;
    }));
    await page.evaluate(() => { window.delayQuit = true; });
    await page.click(".modal #shadow-quit");
    await checkDialog(page, "Quitting Train & Friends…", ["Quit Shadow"]);
    assert(await page.$eval(".modal #shadow-quit", el => el.disabled));
    assert.deepStrictEqual((await events()).pop(), ["shadow-quit", {token: steam.token}]);
    await page.evaluate(() => { window.delayQuit = false; window.quitReply({ok: true}); });
    await page.waitForFunction(() => !disableMenuControls);

    await page.evaluate(() => {
        row.dataset.sourceSystem = "browser";
        row.dataset.game = "Example";
        localStorage.guystationScreencastView = "fit";
        row.click();
        started({ok: true});
    });
    await ready();
    for (const size of [phone, desktop]) {
        await page.setViewport(size);
        // The fixture canvas is 300x150. The pointer belongs on the picture,
        // excluding both horizontal and vertical letterboxing.
        const cursor = await page.$eval(".modal.fit-screen .shadow-cursor", el => {
            const hidden = el.hidden;
            const schedule = window.setTimeout;
            let expire;
            window.setTimeout = (fn, delay, ...args) => {
                if (delay === 5000) expire = fn;
                return schedule(fn, delay, ...args);
            };
            try { notify("shadow-pointer", {x: .25, y: .75}); }
            finally { window.setTimeout = schedule; }
            const rect = el.getBoundingClientRect();
            const visible = !el.hidden && rect.width > 0;
            if (expire) expire();
            const timedOut = el.hidden;
            notify("shadow-pointer", {x: .5, y: .5});
            const returned = !el.hidden;
            notify("shadow-pointer", null);
            return {hidden, visible, timedOut, returned, cleared: el.hidden,
                x: rect.left + rect.width / 2, y: rect.top + rect.height / 2};
        });
        assert(cursor.hidden && cursor.visible && cursor.timedOut && cursor.returned && cursor.cleared);
        const width = Math.min(size.width, size.height * 2);
        assert(Math.abs(cursor.x - (size.width / 2 - width / 4)) < 1, JSON.stringify(cursor));
        assert(Math.abs(cursor.y - (size.height / 2 + width / 8)) < 1, JSON.stringify(cursor));
        await page.click(".modal #screencast-stretch");
        const stretched = await page.$eval(".modal.fit-screen video", video => {
            const rect = video.getBoundingClientRect();
            notify("shadow-pointer", {x: .25, y: .75});
            const pointer = document.querySelector(".shadow-cursor").getBoundingClientRect();
            notify("shadow-pointer", null);
            return {fit: getComputedStyle(video).objectFit, width: rect.width, height: rect.height,
                x: pointer.left + pointer.width / 2, y: pointer.top + pointer.height / 2};
        });
        assert.strictEqual(stretched.fit, "fill");
        assert.strictEqual(stretched.width, size.width);
        assert.strictEqual(stretched.height, size.height);
        assert(Math.abs(stretched.x - size.width / 4) < 1 && Math.abs(stretched.y - size.height * .75) < 1);
        // This corner would be in the letterbox with the original proportions.
        await page.mouse.click(8, 8);
        const click = (await events()).filter(([name, message]) =>
            name === "shadow-input" && message.body.button === "left" && message.body.down).pop();
        assert(click && Math.abs(click[1].body.xPercent * size.width - 8) < 1 &&
            Math.abs(click[1].body.yPercent * size.height - 8) < 1);
        await page.click(".modal #screencast-stretch");
        assert.strictEqual(await page.$eval(".modal.fit-screen video", video => getComputedStyle(video).objectFit), "contain");
    }
    assert.deepStrictEqual(await page.$eval(".modal video", async video => {
        const schedule = window.setTimeout;
        const box = video.getBoundingClientRect();
        let expire;
        window.setTimeout = (fn, delay, ...args) => {
            if (delay === 5000) expire = fn;
            return schedule(fn, delay, ...args);
        };
        try {
            video.dispatchEvent(new MouseEvent("mousemove", {
                clientX: box.left + box.width / 2, clientY: box.top + box.height / 2
            }));
            await new Promise(requestAnimationFrame);
            const moving = getComputedStyle(video).cursor;
            if (expire) expire();
            return [moving, getComputedStyle(video).cursor];
        } finally { window.setTimeout = schedule; }
    }), ["default", "none"], "A shared Chrome tab needs a local mouse that also hides after five seconds");
    await checkShadowSwitches(page, ready, events);
    await page.evaluate(() => { row.onclick = null; });
}

async function checkShadowSwitches(page, ready, events) {
    const saved = () => page.evaluate(() => JSON.parse(sessionStorage.guystationShadow));
    const pause = async () => {
        await page.evaluate(() => notify("shadow-home"));
        await page.waitForFunction(() => !disableMenuControls);
    };
    let checked = (await events()).length;
    async function changes() {
        const all = await events();
        const added = all.slice(checked);
        checked = all.length;
        return added.filter(([name]) => name === "shadow-quit" || name === "shadow-start");
    }
    async function pendingSwitch(previous, game) {
        await page.evaluate(() => click(".modal #shadow-replace"));
        const pending = await changes();
        assert.strictEqual(pending.length, 1);
        const [[name, request]] = pending;
        assert.strictEqual(name, "shadow-quit");
        assert(request.next && request.next.token && request.next.token !== previous.token);
        assert.deepStrictEqual(request, {token: previous.token, next: {...game, token: request.next.token}});
        return request.next;
    }
    async function confirmSwitch(next) {
        await page.evaluate(() => quitReply({ok: true}));
        assert.deepStrictEqual(await changes(), [["shadow-start", {...next, resumeOnly: false, numControllers: 1}]]);
        await page.evaluate(() => started({ok: true}));
        await ready();
        assert.deepStrictEqual(await saved(), next);
    }
    const original = await saved();
    await pause();
    // A failed check for the next game must leave the existing shadow game resumable.
    await page.evaluate(() => {
        window.delayQuit = true;
        row.dataset.sourceSystem = "steam";
        row.dataset.game = "98765";
        row.click();
    });
    await pendingSwitch(original, {system: "steam", game: "98765", parents: []});
    await page.evaluate(() => quitReply({error: "Steam is already running on the TV."}));
    assert.deepStrictEqual(await saved(), original);
    assert.deepStrictEqual(await page.evaluate(() => shadowSession), original);
    assert.deepStrictEqual(await changes(), []);
    assert.strictEqual(await page.$(".modal"), null);

    // The same title in another folder is a different game. A second tap and
    // the old game's end notification must not dismiss or duplicate the switch.
    assert(await page.evaluate(() => {
        row.dataset.sourceSystem = "browser";
        row.dataset.game = "Example";
        row.dataset.parents = parentsArrayToString(["TV"]);
        row.click();
        return !row.dispatchEvent(new MouseEvent("click", {detail: 2, bubbles: true, cancelable: true}));
    }));
    const next = await pendingSwitch(original, {system: "browser", game: "Example", parents: ["TV"]});
    await page.evaluate(() => notify("shadow-ended", {}));
    await checkDialog(page, "Switching to Example…", ["Cancel Launch"]);
    await confirmSwitch(next);

    // The moon button also replaces the paused game with Shadow Mode off.
    await pause();
    await page.evaluate(() => {
        localStorage.removeItem("guystationShadowMode");
        row.dataset.sourceSystem = "wii";
        row.dataset.game = "Example";
        row.dataset.parents = "";
        updateShadowLaunchButton(row);
        launch();
    });
    const wii = await pendingSwitch(next, {system: "wii", game: "Example", parents: [], extension: "Nunchuk"});
    await confirmSwitch(wii);

    // Closing the dialog while the old game exits must cancel the queued launch.
    await pause();
    await page.evaluate(() => {
        row.dataset.sourceSystem = "browser";
        updateShadowLaunchButton(row);
        launch();
    });
    await pendingSwitch(wii, {system: "browser", game: "Example", parents: []});
    await page.evaluate(() => {
        notify("shadow-ended", {});
        click(".modal #shadow-cancel");
        window.delayQuit = false;
        quitReply({ok: true});
    });
    assert.deepStrictEqual(await changes(), []);
    assert.strictEqual(await page.$(".modal"), null);
    assert.strictEqual(await page.evaluate(() => sessionStorage.guystationShadow), undefined);
}

async function checkGuest(page, ready, events) {
    const first = (await events()).length;
    await page.evaluate(() => {
        shadowPlayerCounts = {n64: 4};
        shadowGames = [{system: "n64", game: "Party", parents: ["Group"], ready: false,
            playing: false, quitId: "shared-quit", sessionId: "match"}];
        row.dataset.sourceSystem = "n64";
        row.dataset.game = "Party";
        row.dataset.parents = parentsArrayToString(["Other"]);
        updateShadowLaunchButton(row);
    });
    assert.strictEqual(await page.$eval("#shadow-launch", button => button.title), "Shadow Launch");
    await page.evaluate(() => {
        row.dataset.parents = parentsArrayToString(["Group"]);
        updateShadowLaunchButton(row);
        launch();
    });
    assert.strictEqual(await page.$eval("#shadow-launch", button => button.title), "Shadow Launch · Party");
    await checkDialog(page, "Party", ["Quit Shadow", "Running Management"]);
    await page.evaluate(() => updateShadowGames([{...shadowGames[0], ready: true}]));
    await checkDialog(page, "Party", ["Resume", "Quit Shadow", "Running Management"]);
    await page.evaluate(() => updateShadowGames([{...shadowGames[0], playing: true}]));
    await checkDialog(page, "Party", ["Join", "Resume", "Quit Shadow", "Running Management"]);
    assert.match(await page.$eval(".modal .shadow-notice", el => el.innerText), /takes over Player 1/);
    await page.evaluate(() => click(".modal #shadow-join"));
    await checkDialog(page, "Joining Party…", ["Cancel"]);
    const [name, request] = (await events()).pop();
    assert.strictEqual(name, "shadow-start");
    assert.deepStrictEqual(request, {system: "n64", game: "Party", parents: ["Group"], token: request.token,
        join: true, sessionId: "match", resumeOnly: false, numControllers: 1});
    assert.strictEqual(await page.evaluate(() => sessionStorage.guystationShadow), undefined);
    await page.evaluate(() => started({ok: true, player: 3, sessionId: "match", padProfile: {A: "key(88)"}}));
    await ready();
    assert.deepStrictEqual(await page.evaluate(() => shadowViewer.padProfiles[0]), {A: "key(88)"});
    assert.strictEqual(await page.evaluate(() => {
        notify("screencast-speed", {shadow: true, available: true, active: true, generation: "other-player"});
        return screencastSpeed;
    }), null, "A guest cannot change the host's speed");
    assert.strictEqual(await page.$("#shadow-show-speed, .modal .speed-overlay, .modal .speed-action"), null);
    assert.strictEqual(await page.$eval(".modal #shadow-status", el => el.textContent), "Party · Player 4");
    assert(await page.$(".modal #shadow-quit"));
    assert(await page.$(".modal #shadow-leave"));
    await page.keyboard.press("x");
    await page.evaluate(() => {
        emitScreencastInput("/screencast/pointer", {x: .2, y: .3});
        pads.push({id: "guest", mapping: "standard", buttons: [{pressed: true}], axes: []});
        manageGamepadInput();
        pads.length = 0;
        socket.connected = false;
        notify("disconnect");
        socket.connected = true;
        notify("connect");
    });
    const inputs = (await events()).slice(first).filter(([event]) => event === "shadow-input").map(([, data]) => data);
    assert(inputs.some(({body}) => body.event && body.event.code === 0x131 && body.controllerNum === 0));
    assert.deepStrictEqual(inputs.filter(data => data.path !== "/screencast/gamepad")
        .map(({path, body}) => [path, body.buttons, body.down]),
        [["/screencast/buttons", [88], true], ["/screencast/buttons", [88], false]]);
    assert.deepStrictEqual((await events()).pop(), ["shadow-start",
        {...request, resumeOnly: true, previousPlayer: 3, sessionId: "match"}]);
    await page.evaluate(() => started({ok: true, player: 2, sessionId: "match"}));
    await ready();
    assert.strictEqual(await page.evaluate(() => shadowViewer.padProfiles[0]), undefined, "Never keep the previous port's profile");
    assert.strictEqual(await page.$eval(".modal #shadow-status", el => el.textContent), "Party · Player 3");
    await page.evaluate(() => click(".modal #shadow-leave"));
    assert.deepStrictEqual((await events()).pop(), ["shadow-home", {token: request.token}]);
    await page.evaluate(() => {
        openShadowLaunch(row, true);
        click(".modal #shadow-join");
        started({error: "All shadow players are connected."});
    });
    assert.strictEqual(await page.$(".modal"), null);
    assert.strictEqual((await events()).pop()[1].join, true);
    await page.evaluate(() => {
        launch();
        click(".modal #shadow-join");
        click(".modal #shadow-cancel");
        started({ok: true, player: 1, sessionId: "match"});
    });
    assert.strictEqual((await events()).pop()[0], "shadow-home");
    await page.evaluate(() => {
        launch();
        click(".modal #shadow-join");
        started({ok: true, player: 1, sessionId: "match"});
    });
    await ready();
    await page.evaluate(() => notify("shadow-ended", {}));
    assert.strictEqual(await page.$(".modal"), null);
    assert.strictEqual(await page.evaluate(() => shadowSession), null);
    assert.strictEqual(await page.evaluate(() => sessionStorage.guystationShadow), undefined);
    assert(!(await events()).slice(first).some(([event]) => event === "shadow-quit"));
    await page.evaluate(() => {
        launch();
        click(".modal #shadow-join");
        started({ok: true, player: 1, sessionId: "match"});
    });
    await ready();
    await page.evaluate(() => click(".modal #shadow-quit"));
    assert.deepStrictEqual((await events()).pop(), ["shadow-quit", {quitId: "shared-quit"}]);
    assert.strictEqual(await page.$(".modal"), null);
    await page.evaluate(() => {
        shadowGames = [];
        row.dataset.game = "Example";
        row.dataset.parents = "";
        updateShadowLaunchButton(row);
    });
}

async function checkSharedQuit(page, events) {
    const first = (await events()).length;
    // Neither the TV nor a refreshed browser needs the owner's private token.
    const snapshot = ids => page.evaluate(ids => updateShadowGames(ids.map(quitId => ({
        system: "browser", game: "Title " + quitId, parents: [], quitId, sessionId: quitId + "-session",
        ready: true, paused: true, playing: false
    }))), ids);
    await page.evaluate(() => {
        window.originalRequest = makeRequest;
        makeRequest = () => {};
        isServer = true;
        displayPowerOptions();
    });
    assert(!await page.$(".modal #manage-shadows"));
    await snapshot(["first"]);
    await page.evaluate(() => {
        click(".modal #manage-shadows");
        click(".modal #quit-shadow-game");
    });
    assert.match(await page.$eval(".modal #are-you-sure", form => form.innerText), /Quit Title first for everyone/);
    await snapshot(["second", "third"]);
    await page.evaluate(() => click(".modal #are-you-sure button:last-child"));
    assert.strictEqual((await events()).length, first, "do not quit a replacement game after confirmation");
    await page.evaluate(() => {
        displayPowerOptions();
        click(".modal #manage-shadows");
        click(".modal #quit-shadow-game");
    });
    assert.deepStrictEqual(await page.$$eval(".modal .shadow-quit-list li", items =>
        items.map(item => item.firstChild.textContent)), ["Title second", "Title third"]);
    await page.evaluate(() => {
        click(".modal #are-you-sure button:last-child");
        isServer = false;
        displayPowerOptions();
    });
    await snapshot([]);
    assert(!await page.$(".modal #manage-shadows"));
    const quit = ["shadow-quit-all", {quitIds: ["second", "third"]}];
    assert.deepStrictEqual((await events()).slice(first), [quit]);
    await page.evaluate(() => {
        closeModal(true);
        localStorage.guystationShadowMode = "true";
    });
    await page.waitForFunction(() => !disableMenuControls);
    await snapshot(["second", "third"]);
    await page.evaluate(() => {
        quitMenuShortcut(true);
    });
    assert.deepStrictEqual(await page.$$eval(".modal #shadow-games-form [data-quit-id]", buttons =>
        buttons.map(button => button.dataset.quitId)), ["second", "third"]);
    assert.strictEqual(await page.$(".modal #are-you-sure"), null);
    assert.deepStrictEqual((await events()).slice(first), [quit], "Opening the manager should not send a quit request");
    await page.evaluate(() => {
        closeModal(true);
        makeRequest = originalRequest;
        localStorage.removeItem("guystationShadowMode");
    });
    await page.waitForFunction(() => !disableMenuControls);
    // The player token should be dropped only when its own game ends.
    await page.evaluate(() => rememberShadowSession({
        system: "browser", game: "Title third", parents: [], token: "saved", quitId: "third"
    }));
    await snapshot(["third"]);
    assert(await page.evaluate(() => !!sessionStorage.guystationShadow));
    await snapshot([]);
    assert.strictEqual(await page.evaluate(() => sessionStorage.guystationShadow), undefined);
    await snapshot(["one", "two"]);
    await page.evaluate(() => {
        makeRequest = () => {};
        displayPowerOptions();
        click(".modal #manage-shadows");
    });
    await snapshot(["one", "two", "three"]);
    assert.strictEqual(await page.$$eval(".modal #shadow-games-form li", li => li.length), 3);
    // The TV can be paused on a different game from every Shadow viewer.
    // A stale confirmation must never stop the replacement game.
    const setTV = (id, title) => page.evaluate(({id, title}) => updateTVGame({tvGame: id ? {
        system: "steam", game: "98765", title, parents: [], tvSessionId: id, paused: true
    } : null}), {id, title});
    await setTV("tv-one", "Train & Friends");
    assert.strictEqual(await page.$$eval(".modal #shadow-games-form li", rows => rows.length), 4);
    assert.match(await page.$eval(".modal #shadow-games-form li", row => row.innerText), /Train & Friends.*GuyStation.*Steam.*Paused/s);
    assert.deepStrictEqual(await page.$$eval(".modal #shadow-games-form li:first-child button",
        buttons => buttons.map(button => button.getAttribute("aria-label"))),
        ["Open Train & Friends on GuyStation", "Quit Train & Friends on GuyStation"]);
    await page.evaluate(() => click('.modal button[data-quit-id="tv-one"]'));
    assert.match(await page.$eval(".modal #are-you-sure", form => form.innerText), /on GuyStation for everyone/);
    await setTV("tv-two", "Changed title");
    await page.evaluate(() => {
        window.tvRequests = [];
        makeRequest = (method, path, payload) => { if (method === "POST") tvRequests.push([path, payload]); };
        click(".modal #are-you-sure button:last-child");
    });
    assert.deepStrictEqual(await page.evaluate(() => tvRequests), []);
    await page.evaluate(() => {
        click(".modal #quit-shadow-game");
        if (document.querySelector(".modal #are-you-sure").innerText.includes("Changed title"))
            throw Error("Quit All Shadow Games also listed the TV game");
        click(".modal #are-you-sure button:first-of-type");
        displayRunningGames();
        click('.modal button[data-quit-id="tv-two"]');
        click(".modal #are-you-sure button:last-child");
        endRequest();
    });
    assert.deepStrictEqual(await page.evaluate(() => tvRequests), [["/quit", {tvSessionId: "tv-two"}]]);
    await page.evaluate(() => {
        const originalLaunch = launchGame;
        launchGame = (...args) => tvRequests.push(args);
        click('.modal button[data-open-id="tv-two"]');
        launchGame = originalLaunch;
        displayRunningGames();
    });
    assert.deepStrictEqual(await page.evaluate(() => tvRequests.pop()),
        ["steam", "98765", [], null, true, null, null, {tvSessionId: "tv-two"}]);
    await setTV(null);
    await page.evaluate(() => {
        click('.modal [data-quit-id="two"]');
        click(".modal #are-you-sure button:last-child");
    });
    assert.deepStrictEqual((await events()).pop(), ["shadow-quit", {quitId: "two"}]);
    await snapshot(["one", "three"]);
    assert.deepStrictEqual(await page.$$eval(".modal #shadow-games-form li button[data-quit-id]", items =>
        items.map(item => item.dataset.quitId)), ["one", "three"]);
    // The TV can also resume a specific paused Shadow directly. A held
    // button from an earlier ownership cycle must not take over a new one.
    const beforeResume = (await events()).length;
    await page.evaluate(() => {
        isServer = true;
        const stale = document.querySelector('.modal button[data-open-id="three"]');
        updateShadowGames([shadowGames[0], {...shadowGames[1], sessionId: "third-owner"}]);
        stale.click();
    });
    assert.strictEqual((await events()).length, beforeResume);
    const resume = '.modal button[data-open-id="three"]';
    assert.strictEqual(await page.$eval(resume, button => button.getAttribute("aria-label")), "Resume Title three in Shadow");
    await page.$eval(resume, button => button.click());
    const [name, claim] = (await events()).pop();
    assert.strictEqual(name, "shadow-start");
    assert.deepStrictEqual([claim.game, claim.claim, claim.sessionId, claim.resumeOnly], ["Title three", true, "third-owner", true]);
    await page.evaluate(() => {
        click(".modal #shadow-cancel");
        isServer = false;
    });
    await snapshot([]);
    await page.evaluate(() => closeModal(true));
    // New assets can be served before an older station has restarted.
    await page.evaluate(() => {
        makeRequest = () => {};
        updateShadowLocks({}, "before-update");
        displayPowerOptions();
        click(".modal #manage-shadows");
        click(".modal #quit-shadow-game");
        click(".modal #are-you-sure button:last-child");
        updateShadowLocks({}, null);
        makeRequest = originalRequest;
    });
    assert.deepStrictEqual((await events()).pop(), ["shadow-quit", {quitId: "before-update"}]);
    await page.waitForFunction(() => !disableMenuControls);
}

async function expireStart(page) {
    await page.evaluate(() => {
        const schedule = window.setTimeout;
        let expire;
        window.setTimeout = (fn, delay, ...args) => {
            if (delay === 45000) expire = fn;
            return schedule(fn, delay, ...args);
        };
        try {
            launch();
            const resume = document.querySelector(".modal #shadow-resume");
            if (resume) resume.click();
        } finally { window.setTimeout = schedule; }
        expire();
        started({ok: true});
    });
}

async function checkHandoff(page, ready, events) {
    const solo = {system: "nds", game: "Solo", parents: ["Group"]};
    const party = {system: "wii", game: "Party", parents: ["Group"]};
    const first = (await events()).length;
    const select = item => page.evaluate(item => {
        shadowPlayerCounts = {wii: 4};
        shadowGames = [{...item, ready: true, paused: true, playing: false,
            quitId: "launch-" + item.game, sessionId: "released"}];
        row.dataset.sourceSystem = item.system;
        row.dataset.game = encodeURIComponent(item.game);
        row.dataset.parents = parentsArrayToString(item.parents);
        updateShadowLaunchButton(row);
    }, item);
    const title = () => page.$eval("#shadow-launch", button => button.title);
    async function claim(item) {
        await checkDialog(page, item.game, ["Resume", "Quit Shadow", "Running Management"]);
        await page.evaluate(() => click(".modal #shadow-resume"));
        await checkDialog(page, "Resuming " + item.game + "…", ["Cancel"]);
        const [name, request] = (await events()).pop();
        assert.strictEqual(name, "shadow-start");
        assert(/^[0-9a-f]{32}$/.test(request.token));
        const owner = {...item, token: request.token};
        // The new browser's autoload choices must not reconfigure the running emulator.
        assert.deepStrictEqual(request, {...owner, claim: true, sessionId: "released", resumeOnly: true, numControllers: 1});
        return owner;
    }
    const priorProfiles = await page.evaluate(() => {
        const saved = localStorage.guystationAutoloadEzProfiles;
        localStorage.guystationAutoloadEzProfiles = JSON.stringify({0: {name: "Other", profile: {nunchuk: true}}});
        return saved;
    });
    // A matching folder matters, and Resume has priority over joining as a guest.
    await select(party);
    assert.strictEqual(await title(), "Shadow Launch · Party");
    await page.evaluate(() => {
        launch();
        updateShadowGames([{...shadowGames[0], sessionId: "new-player"}]);
    });
    assert.strictEqual(await page.$(".modal"), null, "a stale dialog can't take over from the new player");
    await page.waitForFunction(() => !disableMenuControls);
    await page.evaluate(() => {
        row.dataset.parents = parentsArrayToString(["Another"]);
        updateShadowLaunchButton(row);
    });
    assert.strictEqual(await title(), "Shadow Launch");
    await select(party);
    await page.evaluate(() => launch());
    const pending = await claim(party);
    assert.deepStrictEqual(await page.evaluate(() => JSON.parse(sessionStorage.guystationShadow)), pending);
    await page.evaluate(() => {
        click(".modal #shadow-cancel");
        started({ok: true});
    });
    assert.deepStrictEqual((await events()).pop(), ["shadow-home", {token: pending.token}]);
    assert.strictEqual(await page.evaluate(() => sessionStorage.guystationShadow), undefined);
    // A claim can time out after the server accepted it. Don't reserve P1
    // for a tab that has already dropped its pending token.
    await expireStart(page);
    const [timedOut, released] = (await events()).slice(-2);
    assert.strictEqual(timedOut[1].claim, true);
    assert.deepStrictEqual(released, ["shadow-home", {token: timedOut[1].token}]);
    assert.strictEqual(await page.evaluate(() => sessionStorage.guystationShadow), undefined);
    await page.evaluate(() => launch());
    const lost = await claim(party);
    assert.notStrictEqual(lost.token, pending.token);
    await page.evaluate(() => {
        started({error: "Another player has already resumed."});
        shadowGames[0].playing = true;
        shadowGames[0].paused = false;
        updateShadowLaunchButton(row);
    });
    assert.strictEqual(await title(), "Shadow Launch · Party");
    assert.strictEqual(await page.evaluate(() => sessionStorage.guystationShadow), undefined);
    assert(!(await events()).slice(first).some(([name]) => name === "shadow-quit" || name === "shadow-watch"));

    await select(party);
    await page.evaluate(() => launch());
    const multiplayer = await claim(party);
    multiplayer.quitId = "launch-Party";
    await page.evaluate(() => started({ok: true, quitId: shadowGames[0].quitId}));
    await ready();
    assert.deepStrictEqual(await page.evaluate(() => shadowSession), multiplayer);
    assert(await page.$(".modal #shadow-quit"));
    await page.evaluate(() => closeModal(true));
    await page.waitForFunction(() => !disableMenuControls);
    // A different tab took over before the old owner's queued switch reached the station.
    const switchStart = (await events()).length;
    await page.evaluate(() => {
        row.dataset.game = "Replacement";
        updateShadowLaunchButton(row);
        window.delayQuit = true;
        launch();
        click(".modal #shadow-replace");
        window.delayQuit = false;
        quitReply({missing: true});
    });
    assert.deepStrictEqual((await events()).slice(switchStart).map(([name]) => name), ["shadow-quit"]);
    assert.strictEqual(await page.evaluate(() => sessionStorage.guystationShadow), undefined);
    assert.strictEqual(await page.$(".modal"), null);

    // Single-player systems can also hand off, including via normal Shadow Mode activation.
    await select(solo);
    assert.strictEqual(await title(), "Shadow Launch · Solo");
    await page.evaluate(() => {
        localStorage.guystationShadowMode = "true";
        activateMenuItem("mouse", row, true, 1);
    });
    const owner = await claim(solo);
    owner.quitId = "launch-Solo";
    await page.evaluate(() => started({ok: true, quitId: shadowGames[0].quitId, padProfile: {A: "key(90)"}}));
    await ready();
    assert.deepStrictEqual(await page.evaluate(() => JSON.parse(sessionStorage.guystationShadow)), owner);
    assert.deepStrictEqual(await page.evaluate(() => shadowViewer.padProfiles[0]), {A: "key(90)"});
    assert(await page.$(".modal #shadow-quit"));
    assert.strictEqual(await page.$(".modal #shadow-leave"), null);
    await page.evaluate(() => emitScreencastInput("/screencast/pointer", {xPercent: .2, yPercent: .3}));
    assert((await events()).slice(first).some(([name, data]) =>
        name === "shadow-input" && data.path === "/screencast/pointer"), "The new owner must have Player 1 controls");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !disableMenuControls);
    assert.deepStrictEqual((await events()).filter(([name]) => name === "shadow-home").pop(),
        ["shadow-home", {token: owner.token}]);
    // While another device may take over, the current owner can still resume or quit.
    await select(solo);
    await page.evaluate(() => launch());
    const resumed = await claim(solo);
    assert.notStrictEqual(resumed.token, owner.token);
    await page.evaluate(() => started({ok: true, quitId: shadowGames[0].quitId}));
    await ready();
    await page.evaluate(() => click(".modal #shadow-quit"));
    assert.deepStrictEqual((await events()).pop(), ["shadow-quit", {quitId: "launch-Solo"}]);
    assert.strictEqual(await page.evaluate(() => sessionStorage.guystationShadow), undefined);
    await page.evaluate(saved => {
        shadowGames = [];
        localStorage.removeItem("guystationShadowMode");
        localStorage.guystationAutoloadEzProfiles = saved;
        row.dataset.game = "Example";
        row.dataset.parents = "";
        updateShadowLaunchButton(row);
    }, priorProfiles);
}

// Exercise the menu, touch controls and real WebRTC playback in an isolated browser.
// No TV, emulator, gamepad or running GuyStation instance is used.
async function checkClient() {
    const assets = path.join(__dirname, "../assets");
    const html = fs.readFileSync(path.join(assets, "index.html"), "utf8")
        .replace(/<script[^>]+><\/script>|<link[^>]+>/g, "");
    const browser = await puppeteer.launch({
        executablePath: process.env.CHROME_BIN ||
            (fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : puppeteer.executablePath()),
        args: ["--no-sandbox", "--no-proxy-server"]
    });
    try {
        const page = await browser.newPage();
        page.setDefaultTimeout(8000);
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.setRequestInterception(true);
        page.on("request", request => request.resourceType() === "document" ?
            request.respond({contentType: "text/html", body: html}) : request.abort());
        await page.goto("http://shadow.invalid/");
        await page.addStyleTag({path: path.join(assets, "index.css")});
        await page.addScriptTag({path: path.join(assets, "index.js")});
        await page.addScriptTag({path: path.join(assets, "device-pip.js")});
        await page.evaluate(() => {
            window.events = [];
            window.pads = [];
            Object.defineProperty(navigator, "getGamepads", {value: () => pads});
            localStorage.guystationAutoloadEzProfiles = JSON.stringify({0: {profile: {nunchuk: true}}});
            localStorage.guystationScreencastView = "fit";
            localStorage.guystationConnectController = "1";
            window.row = document.createElement("div");
            row.className = "game selected";
            row.dataset.game = encodeURIComponent("Example & Test");
            row.dataset.sourceSystem = "wii";
            row.innerHTML = '<span class="game-title"></span>';
            row.dataset.parents = parentsArrayToString(["Older Games", "Wii"]);
            const shelf = document.createElement("div");
            shelf.className = "system selected";
            shelf.dataset.system = "recent";
            shelf.appendChild(row);
            document.querySelector("#systems").appendChild(shelf);
            const tv = document.createElement("div");
            tv.className = "system playing";
            tv.dataset.system = "gba";
            document.querySelector("#systems").appendChild(tv);
            document.getElementById("quit-game").onclick = () => events.push(["unexpected-tv-quit"]);
            const listeners = new Map();
            window.notify = (name, data) => {
                for (const listener of listeners.get(name) || []) listener(data);
            };
            makeRequest = (method, route) => events.push(["unexpected", method, route]);
            socket = {
                connected: true, id: "viewer",
                timeout() {
                    return {emit: (name, data, ack) => this.emit(name, data, value => ack(null, value))};
                },
                on(name, fn) {
                    if (!listeners.has(name)) listeners.set(name, new Set());
                    listeners.get(name).add(fn);
                },
                off(name, fn) { listeners.get(name).delete(fn); },
                emit(name, data, ack) {
                    if (name === "menu-fullscreen" && data === null) return ack(false);
                    if (name === "pip-register" || name === "pip-stop") return;
                    if (name === "pip-accept") return notify("pip-accepted", {...data, kind: "browser"});
                    if (name === "pip-control") return notify(name, data);
                    if (name === "shadow-input" || name === "shadow-signal") {
                        const {token, ...message} = data;
                        if (!token || token !== shadowViewer.token) throw new Error("Incorrect Shadow viewer token");
                        data = message;
                    }
                    events.push([name, data]);
                    if (name === "shadow-start") window.started = ack;
                    if (name === "shadow-quit" && window.delayQuit) { window.quitReply = ack; return; }
                    if (name === "shadow-watch") startVideo();
                    if (name === "shadow-signal") {
                        if (data.description) host.setRemoteDescription(data.description).then(() => {
                            for (const ice of pending.splice(0)) host.addIceCandidate(ice);
                        });
                        if (data.candidate && host.remoteDescription) host.addIceCandidate(data.candidate);
                        else if (data.candidate) pending.push(data.candidate);
                    }
                    if (ack && name !== "shadow-start") ack({ok: true});
                }
            };
            devicePip.attach(socket);
            watchScreencastSpeed();
            // Keep the WebRTC exchange on the test machine.
            const NativePeer = window.RTCPeerConnection;
            window.RTCPeerConnection = class extends NativePeer { constructor() { super(); } };
            const canvas = document.createElement("canvas");
            const context = canvas.getContext("2d");
            setInterval(() => context.fillRect(0, 0, 30, 30), 60);
            const stream = canvas.captureStream(15);
            let host, pending;
            async function startVideo() {
                if (host) host.close();
                pending = [];
                const sender = host = new RTCPeerConnection();
                sender.onicecandidate = event => {
                    if (sender === host && event.candidate) notify("shadow-signal", {candidate: event.candidate});
                };
                sender.addTrack(stream.getVideoTracks()[0], stream);
                await sender.setLocalDescription(await sender.createOffer());
                if (sender === host) notify("shadow-signal", {description: sender.localDescription});
            }
            window.click = selector => document.querySelector(selector).click();
            window.launch = () => click("#shadow-launch");
            enableControls();
            updateShadowLaunchButton(row);
        });
        const ready = () => page.waitForFunction(() => shadowViewer && shadowViewer.ready);
        const events = () => page.evaluate(() => window.events);
        const named = await page.evaluate(() => {
            const previous = localStorage.guystationAutoloadEzProfiles;
            shadowPlayerCounts.wii = 4;
            localStorage.guystationAutoloadEzProfiles = JSON.stringify({
                0: {name: "Remote", profile: {nunchuk: true, A: "stale"}},
                2: {name: "Classic", profile: {A: "cached"}}
            });
            const request = shadowLaunchTarget(row);
            localStorage.guystationAutoloadEzProfiles = previous;
            return JSON.parse(JSON.stringify(request));
        });
        assert.deepStrictEqual(named.profileNames, ["Remote", null, "Classic"]);
        assert.strictEqual(named.extension, undefined, "Resolve the named Wii profile on the server");
        assert(!JSON.stringify(named).includes("stale"));
        assert.strictEqual(await page.$("#quick-shadow-launch, #quick-screencast"), null);
        // Cocoa's moon should ignore plain folders when no shadow game is paused.
        await page.evaluate(() => {
            row.dataset.isFolder = "true";
            updateShadowLaunchButton(row);
            launch();
        });
        assert(await page.$eval("#game-functions #shadow-launch", button =>
            !button.hidden && button.classList.contains("inactive") && !!button.querySelector(".fa-moon")));
        assert.deepStrictEqual(await events(), []);
        assert.strictEqual(await page.$(".modal"), null);
        await page.evaluate(() => {
            delete row.dataset.isFolder;
            updateShadowLaunchButton(row);
            launch();
        });
        assert.strictEqual(await page.$(".modal video"), null);
        const result = await events();
        assert.strictEqual(result.length, 1);
        const [name, data] = result[0];
        assert.strictEqual(name, "shadow-start");
        assert.strictEqual(await page.evaluate(() => JSON.parse(sessionStorage.guystationShadow).token), data.token);
        assert(/^[0-9a-f]{32}$/.test(data.token));
        const token = data.token;
        assert.deepStrictEqual(data, {token, system: "wii", parents: ["Older Games", "Wii"],
            game: "Example & Test", extension: "Nunchuk", resumeOnly: false, numControllers: 1});
        // A conflict should never open a viewer or run any TV requests.
        await page.evaluate(() => started({error: "GameCube and Wii share Dolphin."}));
        assert.strictEqual(await page.$(".modal"), null);
        assert.strictEqual(await page.evaluate(() => sessionStorage.guystationShadow), undefined);
        assert.strictEqual((await events()).length, 1);
        await page.evaluate(() => { launch(); started({ok: true}); });
        await ready();
        const stored = await page.evaluate(() => JSON.parse(sessionStorage.guystationShadow));
        assert.notStrictEqual(stored.token, token);
        assert.deepStrictEqual({...stored, token, resumeOnly: false, numControllers: 1}, data,
            "Retrying should keep the same game and controller profile");
        assert.deepStrictEqual((await events()).filter(([name]) => ["shadow-watch", "shadow-playing"].includes(name)), [
            ["shadow-watch", {token: stored.token, waitForVideo: true}],
            ["shadow-playing", {token: stored.token}]
        ]);
        assert(await page.$(".modal.fit-screen #remote-screencast-form[data-shadow]"));
        assert.strictEqual(await page.$("#screencast-haptics-checkbox"), null);
        assert(await page.$eval(".modal #screencast-size-change", el => el.offsetWidth > 0));
        // A pointer click on the video tools must not capture subsequent keyboard input.
        await page.click(".modal #screencast-size-change");
        await checkDesktopSpeed(page, events);
        await page.click(".modal label[for=shadow-mute] span");
        assert(await page.$eval(".modal audio", audio => audio.muted));
        assert.deepStrictEqual(await page.evaluate(() => [localStorage.guystationShadowMute,
            localStorage.guystationScreencastMute === "true"]), ["true", false]);
        await page.keyboard.press("z");
        await page.click(".modal #screencast-size-change");
        await page.keyboard.press("x");
        await page.keyboard.press("Enter");
        assert(await page.$(".modal.fit-screen"));
        const keys = (await events()).filter(([name, message]) =>
            name === "shadow-input" && message.body.down && message.body.buttons);
        assert.deepStrictEqual(keys.map(([, message]) => message.body.buttons[0]), [90, 88, 13]);
        await page.evaluate(() => {
            const video = document.querySelector(".modal video");
            const rect = video.getBoundingClientRect();
            video.dispatchEvent(new WheelEvent("wheel", {clientX: rect.left + rect.width / 2,
                clientY: rect.top + rect.height / 2, deltaY: 100}));
            pads.push({id: "test", mapping: "standard", buttons: Array.from({length: 17},
                (_, i) => ({pressed: i === 0 || i === 12})), axes: [1]});
            setSwitch2ScreencastActive(true);
            manageGamepadInput();
        });
        const inputs = (await events()).filter(([name]) => name === "shadow-input").map(event => event[1]);
        assert(inputs.some(({body}) => body.down && body.buttons[0] === 88));
        assert(inputs.some(({body}) => body.wheelY === 1));
        for (const code of [0x131, 0x220]) assert(inputs.some(({body}) => body.event && body.event.code === code));
        // Observe the physical-to-virtual translation before Home can dismiss the viewer.
        const physical = await page.evaluate(() => {
            const send = sendRTCMessage;
            const pressed = [];
            sendRTCMessage = ({body: {event}}) => {
                if (event && event.type === 1 && event.value) pressed.push(event.code);
            };
            const pad = (id, mapping, down) => ({id, mapping, axes: [],
                buttons: Array.from({length: 17}, (_, i) => ({pressed: down.includes(i)}))});
            const poll = (...controllers) => {
                pads.splice(0, pads.length, ...controllers);
                manageGamepadInput();
                return pressed.splice(0);
            };
            const standard = pad("test", "standard", [0, 1, 2, 3, 10, 11, 12, 13, 14, 15, 16]);
            const raw = pad("Nintendo Wii Remote Pro Controller", "", [0, 1, 2, 3, 10, 13]);
            try {
                poll();
                const defaults = poll(standard);
                poll();
                const wii = poll(raw);
                poll();
                screencastControllerMaps[0] = {0: "3", 2: "1"};
                const custom = poll(standard);
                poll();
                delete screencastControllerMaps[0];
                const one = poll(pad("first", "standard", [1]), pad("second", "standard", [0]));
                const takeover = poll(null, pad("second", "standard", [0]));
                poll();
                return {defaults, wii, custom, one, takeover};
            } finally {
                sendRTCMessage = send;
                delete screencastControllerMaps[0];
            }
        });
        const extras = [0x13d, 0x13e, 0x220, 0x221, 0x222, 0x223, 0x13c];
        assert.deepStrictEqual(physical.defaults, [0x131, 0x130, 0x134, 0x133, ...extras]);
        assert.deepStrictEqual(physical.wii, [0x131, 0x130, 0x133, 0x134, 0x13c, 0x220]);
        assert.deepStrictEqual(physical.custom, [0x131, 0x133, 0x134, 0x130, ...extras]);
        assert.deepStrictEqual(physical.one, [0x130]);
        assert.deepStrictEqual(physical.takeover, [0x131]);
        assert.strictEqual(await page.evaluate(() => {
            notify("screencast-speed", {shadow: true, available: true, active: true, label: "2×", generation: "previous"});
            return screencastSpeed.active;
        }), true);
        await page.evaluate(() => {
            pads.length = 0;
            socket.connected = false;
            notify("disconnect");
            window.disconnectedStatus = document.querySelector(".modal #shadow-status").textContent;
            sendRTCMessage({path: "/screencast/buttons", body: {buttons: [65], down: true}});
            socket.connected = true;
            notify("connect");
            notify("screencast-speed", {shadow: true, available: true, active: true, generation: "stale"});
            started({ok: true});
        });
        assert.strictEqual(await page.evaluate(() => disconnectedStatus), "Reconnecting to Example & Test…");
        await ready();
        assert.strictEqual(await page.evaluate(() => screencastSpeed), null, "Resuming waits for fresh speed status");
        assert(await page.$eval(".modal .speed-overlay", el => !el.offsetWidth));
        assert.strictEqual(await page.evaluate(() => {
            notify("screencast-speed", {shadow: true, available: true, active: false, generation: "resumed"});
            return screencastSpeed.generation;
        }), "resumed");
        assert(await page.$eval(".modal .speed-overlay", el => el.offsetWidth > 0));
        const starts = (await events()).filter(([name]) => name === "shadow-start");
        assert.deepStrictEqual(starts[2][1], Object.assign({resumeOnly: true, numControllers: 1}, stored));
        await page.evaluate(() => {
            window.activations = [];
            window.originalActivate = activateMenuItem;
            activateMenuItem = source => { activations.push(source); };
        });
        await page.keyboard.down("Enter");
        await page.keyboard.press("Escape");
        assert.strictEqual(await page.$(".modal"), null);
        assert.strictEqual((await events()).filter(([name]) => name === "shadow-home").length, 1);
        await page.waitForFunction(() => !disableMenuControls);
        await page.keyboard.down("Enter"); // Auto-repeat from the game must not start the TV game.
        await page.keyboard.up("Enter");
        assert.deepStrictEqual(await page.evaluate(() => activations), []);
        await page.keyboard.press("Enter");
        assert.deepStrictEqual(await page.evaluate(() => activations), ["keyboard"]);
        await page.evaluate(() => {
            activateMenuItem = originalActivate;
            isTouch = () => true;
            row.dataset.isFolder = "true";
            updateShadowLaunchButton(row);
            launch();
        });
        await checkDialog(page, "Example & Test", ["Resume", "Quit Shadow", "Running Management"]);
        await page.evaluate(() => {
            click(".modal #shadow-resume");
            started({ok: true});
        });
        await ready();
        assert(await page.$eval(".black-background audio", audio => audio.muted));
        await checkPipDuringShadow(page, "touch");
        assert(await page.$eval(".black-background audio", audio => audio.muted), "Keep the saved Shadow mute choice");
        assert.strictEqual(await page.$("#shadow-show-speed, .modal .speed-overlay, .black-background .speed-overlay"), null,
            "Touch uses only its saved layout");
        assert.deepStrictEqual((await events()).filter(([name]) => name === "shadow-start").pop()[1],
            {...stored, resumeOnly: true, numControllers: 1});
        const speed = await page.evaluate(() => {
            const before = events.length;
            const button = createKeyButton("Speed Up", 100, 100);
            document.querySelector(".black-background").appendChild(button);
            notify("screencast-speed", {shadow: true, available: true, active: false, generation: "shadow-run"});
            notify("screencast-speed", {shadow: false, available: true, active: true, generation: "tv-run"});
            const finger = {changedTouches: [{identifier: 7}], preventDefault() {}};
            button.ontouchstart(finger);
            button.ontouchend(finger);
            return events.slice(before);
        });
        assert.deepStrictEqual(speed, [["shadow-input", {path: "/screencast/speed", body: {generation: "shadow-run"}}]]);
        assert(await page.$eval(".modal .speed-action", el => !el.offsetWidth));
        await page.click(".black-background #exit-button");
        assert(await page.$eval("#shadow-tools #screencast-haptics-checkbox", input =>
            input.offsetWidth > 0 && input.closest("label").textContent === "Touch Haptics"));
        await page.click('#shadow-tools label[for="screencast-haptics-checkbox"]');
        assert.strictEqual(await page.evaluate(() => localStorage.guystationTouchHaptics), "true");
        const beforeSpeedAction = (await events()).length;
        await page.click(".modal .speed-action");
        assert.deepStrictEqual((await events()).slice(beforeSpeedAction).filter(([name]) => name === "shadow-input"),
            [["shadow-input", {path: "/screencast/speed", body: {generation: "shadow-run"}}]]);
        await page.click('#shadow-tools [aria-label="Fullscreen"]');
        // A finger can cross the private keyboard/mouse dead zones without
        // moving far enough to pass the ordinary stick noise filter.
        const analog = await page.evaluate(() => {
            const before = events.length;
            const holder = document.querySelector(".black-background .key-display.analog");
            const button = holder.closest("button");
            const style = getComputedStyle(holder);
            const centerX = parseInt(button.style.left) + parseInt(style.left) + holder.clientWidth / 2;
            const centerY = parseInt(button.style.top) + parseInt(style.top) + holder.clientHeight / 2;
            const finger = {identifier: 8, clientX: centerX + 17, clientY: centerY};
            const touch = {changedTouches: [finger], touches: [finger], preventDefault() {}};
            button.ontouchstart(touch);
            for (const dx of [15, 16, 7, 6, 7]) {
                finger.clientX = centerX + dx;
                const move = new Event("touchmove");
                Object.defineProperty(move, "touches", {value: [finger]});
                window.dispatchEvent(move);
            }
            button.ontouchend(touch);
            return events.slice(before).filter(([name, data]) => name === "shadow-input" && data.body.event.code === 0)
                .map(([, data]) => Math.round(data.body.event.value));
        });
        assert.deepStrictEqual(analog, [54, 48, 51, 22, 19, 22, 0]);
        const touch = await page.evaluate(() => {
            const before = events.length;
            const buttons = Array.from(document.querySelectorAll(".black-background .key-button"));
            for (const label of ["Ⓐ", "Ⓑ", "Ⓧ", "Ⓨ"]) {
                const button = buttons.find(el => el.querySelector(".key-display").innerText === label);
                const finger = {changedTouches: [{identifier: 3}], preventDefault() {}};
                button.ontouchstart(finger);
                button.ontouchend(finger);
            }
            const sent = events.slice(before).filter(([name]) => name === "shadow-input")
                .map(([, {body: {event}}]) => [event.code, event.value]);
            notify("shadow-home");
            return sent;
        });
        assert.deepStrictEqual(touch, [0x130, 0x131, 0x133, 0x134].flatMap(code => [[code, 1], [code, 0]]));
        assert.strictEqual(await page.evaluate(() => screencastSpeed), null);
        assert.strictEqual(await page.$(".black-background"), null);
        assert.strictEqual((await events()).filter(([name]) => name === "shadow-home").length, 1);
        await page.evaluate(() => {
            launch();
            click(".modal #shadow-quit");
        });
        assert.strictEqual(await page.evaluate(() => sessionStorage.guystationShadow), undefined);
        assert.deepStrictEqual((await events()).pop(), ["shadow-quit", {token: stored.token}]);
        assert(await page.$eval("#shadow-launch", button =>
            button.classList.contains("inactive") && button.title === "Shadow Launch"));
        await page.evaluate(() => {
            delete row.dataset.isFolder;
            updateShadowLaunchButton(row);
        });
        await checkShadowMode(page, ready, events);
        await checkComputers(page, ready, events);
        await checkGuest(page, ready, events);
        await checkSharedQuit(page, events);
        await checkHandoff(page, ready, events);
        // Cancelling during startup drops a late success and consumes the click behind the modal.
        const watched = async () => (await events()).filter(([name]) => name === "shadow-watch").length;
        const before = await watched();
        await page.evaluate(() => {
            row.dataset.sourceSystem = "nds";
            launch();
            click("#quit-game");
            started({ok: true});
        });
        assert.strictEqual(await watched(), before);
        assert.strictEqual(await page.$(".modal"), null);
        const cancelled = (await events()).slice(-2);
        assert.strictEqual(await page.evaluate(() => sessionStorage.guystationShadow), undefined);
        assert.strictEqual(cancelled[0][1].system, "nds");
        assert.deepStrictEqual(cancelled[1], ["shadow-quit", {token: cancelled[0][1].token}]);
        // An interrupted launch can only resume the existing session, never start a second one.
        await page.evaluate(() => {
            row.dataset.sourceSystem = "psp";
            launch();
            const oldReply = started;
            socket.connected = false;
            notify("disconnect");
            socket.connected = true;
            notify("connect");
            oldReply({ok: true});
            started({error: "This shadow game has ended.", missing: true});
        });
        assert.strictEqual(await watched(), before);
        assert.strictEqual(await page.evaluate(() => shadowSession), null);
        const retried = (await events()).slice(-2);
        assert.strictEqual(retried[0][1].system, "psp");
        assert.deepStrictEqual(retried[1][1], Object.assign({}, retried[0][1], {resumeOnly: true}));
        // A timeout cancels the private launch. Its delayed reply must not attach any video.
        await expireStart(page);
        assert.strictEqual(await watched(), before);
        assert.strictEqual((await events()).pop()[0], "shadow-quit");
        // A browser denying WebRTC should pause the shadow session and leave the TV alone.
        await page.evaluate(() => {
            window.RTCPeerConnection = class { constructor() { throw new Error("Permission denied"); } };
            launch();
            started({ok: true});
        });
        assert.strictEqual(await watched(), before);
        assert.strictEqual(await page.$(".modal"), null);
        assert.strictEqual((await events()).pop()[0], "shadow-home");
        assert.strictEqual((await events()).pop()[1].interrupted, true, "A WebRTC failure must not release Player 1");
        const all = await events();
        assert(all.every(([name]) => name.startsWith("shadow-")), JSON.stringify(all.map(e => e[0])));
        assert.deepStrictEqual(errors, []);
    } finally {
        await browser.close();
    }
}

checkClient().then(() => console.log("Shadow Launch browser checks passed")).catch(error => {
    console.error(error);
    process.exitCode = 1;
});
