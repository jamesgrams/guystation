"use strict";

// Run the real menu and Shadow manager over loopback Socket.IO. Each browser
// has private storage. No emulator, user profile, TV or device is accessed.
const assert = require("assert");
const {EventEmitter} = require("events");
const fs = require("fs-extra");
const http = require("http");
const os = require("os");
const path = require("path");
const puppeteer = require("puppeteer");
const {Server} = require("socket.io");
const {createShadowSession} = require("../src/lib/shadow-session");

const assets = path.join(__dirname, "../assets");
const html = fs.readFileSync(path.join(assets, "index.html"), "utf8")
    .replace(/<script[^>]+><\/script>|<link[^>]+>/g, "");
const games = {
    puzzle: {system: "snes", game: "Puzzles", parents: []},
    tennis: {system: "wii", game: "Tennis", parents: []},
    website: {system: "browser", game: "News", parents: ["Local"]},
    other: {system: "browser", game: "News", parents: ["World"]},
    video: {system: "media", game: "Video", parents: []}
};

async function station() {
    const server = http.createServer((req, res) => {
        if (req.url !== "/") return res.writeHead(404).end();
        res.writeHead(200, {"content-type": "text/html"}).end(html);
    });
    const io = new Server(server);
    const workers = [];
    const rejoins = [];
    function worker() {
        const child = Object.assign(new EventEmitter(), {connected: true, messages: []});
        child.send = message => {
            child.messages.push(message);
            if (message.type === "launch") {
                child.game = message.data.game;
                setImmediate(() => child.emit("message", {type: "ready"}));
            } else if (message.type === "quit") {
                child.connected = false;
                setImmediate(() => child.emit("exit", 0));
            }
        };
        workers.push(child);
        return child;
    }
    const manager = createShadowSession({
        tvSystem: () => "gba", busy: () => false,
        resolve: async item => ({...item, controllerProfiles: (item.profileNames || []).map(name =>
            name === "Alternate" ? {R: "button(1)"} : null)}),
        recordLaunch: async () => {}, recordTime: async () => {},
        onGamesChanged: snapshot => io.emit("shadow-games", snapshot),
        onLocksChanged: locks => io.emit("shadow-locks", locks),
        worker, browserWorker: worker
    });
    io.on("connection", socket => {
        manager.attach(socket);
        socket.on("shadow-rejoin", request => rejoins.push(request.token));
        socket.emit("shadow-systems", manager.supportedSystems);
        socket.emit("shadow-players", manager.playerCounts);
        socket.emit("shadow-locks", manager.locks());
        socket.emit("shadow-games", manager.games());
        socket.on("menu-fullscreen", (_, reply) => reply(false));
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    return {manager, workers, rejoins, origin: "http://127.0.0.1:" + server.address().port, async close() {
        await manager.shutdown();
        await new Promise(resolve => io.close(resolve));
    }};
}

async function menu(page) {
    await page.addStyleTag({path: path.join(assets, "index.css")});
    await page.addScriptTag({path: path.join(assets, "socket.io.js")});
    await page.addScriptTag({path: path.join(assets, "index.js")});
    await page.evaluate(items => {
        const catalog = {};
        for (const {system, game, parents} of Object.values(items)) {
            let shelf = catalog[system] || (catalog[system] = {system, games: {}});
            for (const folder of parents) {
                shelf = shelf.games[folder] = {game: folder, isFolder: true, games: {}};
            }
            shelf.games[game] = {game};
        }
        // Keep the normal load, reload, server event listeners and modal
        // callbacks. Replace only the TV HTTP API, artwork and video transport.
        io.connect = () => io(location.origin, {transports: ["websocket"]});
        localStorage.guystationShadowView = "fit";
        localStorage.guystationShadowMode = "true";
        makeRequest = (method, route, params, done) => {
            if (method !== "GET") throw new Error("Unexpected TV action " + route);
            if (route === "/data" && !params.nonessential) done(JSON.stringify({systems: catalog}));
            if (route === "/system/has-updates") done('{"hasUpdates":false}');
        };
        window.addDog = startTime = () => {};
        draw = () => {
            for (const [id, {system, game, parents}] of Object.entries(items)) {
                const shelf = document.createElement("div");
                shelf.className = "system" + (id === "puzzle" ? " selected" : "");
                shelf.dataset.system = system;
                const row = document.createElement("div");
                row.className = "game bookshelf-game" + (id === "puzzle" ? " selected" : "");
                row.id = id;
                row.dataset.game = encodeURIComponent(game);
                row.dataset.parents = parentsArrayToString(parents);
                shelf.appendChild(row);
                document.querySelector("#systems").appendChild(shelf);
            }
        };
        watchShadowStream = (token, wrapper, playing) => {
            socket.emit("shadow-watch", {token, waitForVideo: true});
            const timer = setTimeout(playing, 0);
            return () => clearTimeout(timer);
        };
        load();
        clearTimeout(gamepadPollTimeout);
        socket.on("shadow-games", () => { window.receivedSnapshot = true; });
    }, games);
    await page.waitForFunction(() => window.receivedSnapshot && socket.connected && !makingRequest);
}

async function device(browser, origin, errors) {
    const context = await browser.createIncognitoBrowserContext();
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    page.on("pageerror", error => errors.push(error.message));
    await page.setRequestInterception(true);
    page.on("request", req => req.url() === origin + "/" ? req.continue() : req.abort());
    await page.goto(origin);
    await menu(page);
    return page;
}

const open = (page, id) => page.evaluate(key => openShadowLaunch(document.getElementById(key)), id);
const ready = page => page.waitForFunction(() => shadowViewer && shadowViewer.ready);
const closed = page => page.waitForFunction(() => !shadowViewer && !document.querySelector(".modal") && !disableMenuControls);
const press = (page, code) => page.evaluate(button => new Promise((done, reject) => {
    const timer = setTimeout(() => reject(new Error("Shadow game did not acknowledge input")), 3000);
    emitScreencastInput("/screencast/buttons", {buttons: [button], down: true}, () => {
        clearTimeout(timer);
        done();
    });
}), code);
const inputs = child => child.messages.filter(message => message.type === "input").map(({data}) =>
    [data.body.controllerNum, data.body.buttons[0]]);
async function click(page, selector) {
    const button = ".modal " + selector;
    await page.waitForSelector(button, {visible: true});
    await page.$eval(button, el => el.click());
}
async function goHome(page) {
    await page.evaluate(() => closeModal(true));
    await closed(page);
}
async function markers(page, expected) {
    await page.waitForFunction(ids => {
        const rows = Array.from(document.querySelectorAll("#systems .game.shadow-playing"), row => row.id);
        return rows.length === ids.length && ids.every(id => rows.includes(id));
    }, {}, expected);
}

// Exercise the browser's actual pad poll and Socket.IO routing, including
// partially filled reservations. Each page represents a separate living room.
async function sharedControllers(app, pages) {
    const [host, remote, extra] = pages;
    async function configure(page, setting, count) {
        await page.evaluate((setting, count) => {
            localStorage.guystationConnectController = setting;
            document.hasFocus = () => true;
            window.pads = [];
            navigator.getGamepads = () => pads;
            window.addPad = () => {
                const pad = {
                    index: pads.length, id: "Standard Pad " + pads.length, connected: true, mapping: "standard",
                    buttons: Array.from({length: 17}, () => ({pressed: false})), axes: []
                };
                pads.push(pad);
                window.dispatchEvent(Object.assign(new Event("gamepadconnected"), {gamepad: pad}));
                clearTimeout(gamepadPollTimeout);
            };
            for (let i = 0; i < count; i++) addPad();
        }, setting, count);
    }
    async function join(page) {
        await page.waitForFunction(() => shadowGames.some(game => game.game === "Puzzles" && game.playing));
        await open(page, "puzzle");
        await click(page, "#shadow-join");
        await ready(page);
    }
    await Promise.all([configure(host, 2, 3), configure(remote, "auto", 1), configure(extra, 4, 4)]);
    await host.evaluate(() => setCurrentAutoloadProfiles({1: {name: "Alternate", profile: {}}}));
    await open(host, "puzzle");
    await ready(host);
    const game = app.workers[app.workers.length - 1];
    assert.strictEqual(game.game, "Puzzles");
    async function checkPorts(page, ports, keyboardPort = ports[0]) {
        const before = game.messages.length;
        await page.evaluate(() => {
            for (const pressed of [true, false]) {
                pads.forEach((pad, index) => { pad.buttons[index].pressed = pressed; });
                manageGamepadInput();
                clearTimeout(gamepadPollTimeout);
            }
        });
        // The acknowledged keyboard press follows all button events on the same
        // socket and must reach the first player on this device.
        await press(page, 65);
        const events = game.messages.slice(before).filter(message => message.type === "input").map(({data}) => {
            const {controllerNum, event, buttons} = data.body;
            return event ? [controllerNum, event.code, Number(event.value)] : [controllerNum, buttons[0]];
        });
        const codes = [0x131, 0x130, 0x134, 0x133];
        // The launcher assigned EZ Config's Alternate profile to Player 2.
        // It follows that emulator port on handoff, not every device's pad 2.
        const code = (port, i) => port === 1 ? 0x137 : codes[i];
        assert.deepStrictEqual(events, [
            ...ports.map((p, i) => [p, code(p, i), 1]),
            ...ports.map((p, i) => [p, code(p, i), 0]),
            [keyboardPort, 65]
        ]);
    }

    // The third physical pad at the TV must not spill into the guest's slot.
    const status = page => page.$eval(".modal #shadow-status", el => el.textContent);
    await join(remote);
    assert.strictEqual(await status(host), "Puzzles · Players 1, 2");
    assert.strictEqual(await status(remote), "Puzzles · Player 3");
    await checkPorts(host, [0, 1]);
    await checkPorts(remote, [2]);
    await join(extra);
    assert.strictEqual(await status(extra), "Puzzles · Player 4");
    await checkPorts(extra, [3]); // Requested four, but only one port was free.
    await click(remote, "#screencast-size-change");
    await click(remote, "#shadow-leave");
    await closed(remote);
    await checkPorts(extra, [3]); // The fourth player keeps their number.
    await join(remote);
    await checkPorts(remote, [2]);
    await goHome(extra);
    await remote.evaluate(() => addPad());
    await remote.waitForFunction(() => currentConnectedVirtualControllers === 2);
    assert.strictEqual(await status(remote), "Puzzles · Players 3, 4");
    await checkPorts(remote, [2, 3]);
    await checkPorts(host, [0, 1]);
    await goHome(host);
    await closed(remote);
    assert.strictEqual(app.manager.games().length, 1);
    assert(app.manager.games()[0].paused);

    // Resume from the four-controller device after all player slots were freed.
    await open(extra, "puzzle");
    await click(extra, "#shadow-resume");
    await ready(extra);
    assert.strictEqual(await status(extra), "Puzzles · Players 1, 2, 3, 4");
    await checkPorts(extra, [0, 1, 2, 3]);
    // A takeover uses the new viewer's setting. Zero excludes physical
    // controllers while leaving the player's keyboard usable.
    await host.evaluate(() => { localStorage.guystationConnectController = "0"; });
    await open(host, "puzzle");
    await click(host, "#shadow-resume");
    await ready(host);
    await closed(extra);
    await checkPorts(host, [], 0);
    await click(host, "#screencast-size-change");
    await click(host, "#shadow-quit");
    await closed(host);
    assert.deepStrictEqual(app.manager.games(), []);
}

async function run() {
    const app = await station();
    const {manager, workers} = app;
    const home = await fs.mkdtemp(path.join(os.tmpdir(), "gs-shadow-devices-"));
    let browser;
    try {
        browser = await puppeteer.launch({
            env: {...process.env, HOME: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home},
            executablePath: process.env.CHROME_BIN || (fs.existsSync("/usr/bin/google-chrome") ?
                "/usr/bin/google-chrome" : puppeteer.executablePath()),
            args: ["--no-sandbox", "--no-proxy-server", "--disable-background-timer-throttling"]
        });
        const errors = [];
        const pages = await Promise.all([1, 2, 3].map(() => device(browser, app.origin, errors)));
        const [first, second, guest] = pages;
        await Promise.all([open(first, "puzzle"), open(second, "tennis")]);
        await Promise.all([ready(first), ready(second)]);
        await Promise.all(pages.map(page => markers(page, ["puzzle", "tennis"])));
        await guest.waitForFunction(() => shadowGames.length === 2 && shadowGames.every(game => game.playing));
        assert.deepStrictEqual(Object.keys(manager.locks()).sort(), ["ngc", "snes", "wii"]);
        assert.strictEqual(workers.length, 2);
        assert(manager.games().every(game => game.playing));

        async function openManaged(page, id) {
            const {system, game, parents} = games[id];
            const session = manager.games().find(item => item.system === system && item.game === game &&
                JSON.stringify(item.parents) === JSON.stringify(parents));
            const count = workers.length;
            await click(page, "#manage-shadows");
            const button = '#shadow-games-form button[data-open-id="' + session.quitId + '"]';
            assert.strictEqual(await page.$eval(".modal " + button, el => el.innerText), session.paused ? "Resume" : "Open");
            await click(page, button);
            if (session.paused) await ready(page);
            else {
                await page.waitForSelector(".modal #shadow-resume");
                assert.match(await page.$eval(".modal .shadow-notice", el => el.innerText), /takes over Player 1/);
            }
            assert.strictEqual(await page.evaluate(() => shadowViewer.quitId), session.quitId,
                "Open must select the exact session, even with duplicate titles");
            assert.strictEqual(workers.length, count, "Open must not launch a replacement game");
        }
        await guest.evaluate(() => displayPowerOptions());
        await openManaged(guest, "puzzle");
        await click(guest, "#shadow-join");
        await ready(guest);
        assert.strictEqual(workers.length, 2, "Join must attach to the existing game");
        await Promise.all([press(first, 65), press(second, 66), press(guest, 67)]);
        assert.deepStrictEqual(inputs(workers.find(child => child.game === "Puzzles")).sort(), [[0, 65], [1, 67]]);
        assert.deepStrictEqual(inputs(workers.find(child => child.game === "Tennis")), [[0, 66]]);
        await goHome(guest);
        assert(manager.games().every(game => game.playing), "A guest leaving paused someone else's game");

        // A reload retains this tab's identity. It must not create another
        // worker or mistake the other device's active game for its own.
        const token = await first.evaluate(() => shadowSession.token);
        await first.reload();
        await menu(first);
        await markers(first, ["puzzle", "tennis"]);
        await first.waitForFunction(() => lastShadowGame() && lastShadowGame().game === "Puzzles" && lastShadowGame().paused);
        await open(first, "website");
        await first.waitForSelector(".modal #shadow-keep");
        assert(await first.$(".modal #shadow-replace"));
        await openManaged(first, "puzzle");
        assert.deepStrictEqual(app.rejoins, [token]);
        assert.strictEqual(workers.length, 2);
        await goHome(first);
        await open(first, "website");
        await click(first, "#shadow-keep");
        await ready(first);
        await markers(guest, ["puzzle", "tennis", "website"]);
        assert.strictEqual(await first.evaluate(() => lastShadowGame().game), "News");
        assert.strictEqual(await second.evaluate(() => lastShadowGame().game), "Tennis");
        await press(first, 68);
        assert.deepStrictEqual(inputs(workers.find(child => child.game === "News")), [[0, 68]]);

        // A menu with no owner token can end one selected game. The other
        // controller and the older paused game must survive.
        await open(guest, "tennis");
        await click(guest, "#shadow-quit");
        await Promise.all([closed(guest), closed(second), markers(first, ["puzzle", "website"])]);
        assert(!manager.conflict("wii") && manager.conflict("snes"));
        assert(await first.evaluate(() => shadowViewer.ready));
        await open(second, "other");
        await ready(second);
        await markers(guest, ["puzzle", "website", "other"]);
        assert.strictEqual(workers.length, 4, "Equal titles in different folders need separate Browser sessions");
        assert(manager.protects("browser", "Local") && manager.protects("browser", "World"));
        await open(guest, "website");
        await openManaged(guest, "other");
        assert.strictEqual(await guest.$(".modal #shadow-join"), null, "Browser only supports one controller");
        await goHome(guest);
        assert.strictEqual(workers.length, 4, "Selecting the exact same Browser item should open its controls");

        // Resuming the first device's earlier game must leave both browsers
        // alone, including when the old owner receives a delayed ended event.
        await guest.evaluate(() => displayPowerOptions());
        await openManaged(guest, "puzzle");
        await press(guest, 69);
        assert.deepStrictEqual(inputs(workers.find(child => child.game === "Puzzles")).pop(), [0, 69]);
        assert.strictEqual(workers.length, 4);
        await goHome(guest);
        for (const page of [first, second]) assert(await page.evaluate(() => !!shadowViewer && shadowViewer.ready));

        // Replace exactly one of the two identically named Browser games.
        await goHome(first);
        await open(first, "video");
        await click(first, "#shadow-replace");
        await ready(first);
        await markers(guest, ["puzzle", "video", "other"]);
        assert.strictEqual(workers.length, 5);
        assert(!manager.protects("browser", "Local") && manager.protects("browser", "World"));
        assert(await second.evaluate(() => shadowViewer.ready));

        await guest.evaluate(() => displayPowerOptions());
        await click(guest, "#manage-shadows");
        await click(guest, "#quit-shadow-game");
        await click(guest, "#are-you-sure button:last-child");
        await Promise.all(pages.map(page => Promise.all([closed(page), markers(page, [])])));
        assert.deepStrictEqual(manager.games(), []);
        assert.deepStrictEqual(manager.locks(), {});
        assert(workers.every(child => !child.connected));
        await sharedControllers(app, pages);
        assert.deepStrictEqual(errors, []);
    } finally {
        if (browser) await browser.close();
        await app.close();
        await fs.remove(home);
    }
}

run().then(() => console.log("Shadow multi-device checks passed"), err => {
    console.error(err);
    process.exitCode = 1;
});
