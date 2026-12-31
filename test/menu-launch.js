const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const EventEmitter = require("events");

function rowElement() {
    const attrs = new Map();
    return {
        classList: {add() {}}, appendChild() {},
        setAttribute(name, value) { attrs.set(name, String(value)); },
        getAttribute(name) { return attrs.has(name) ? attrs.get(name) : null; },
        hasAttribute(name) { return attrs.has(name); }
    };
}

function makeClient(device, clock) {
    const windowEvents = new EventEmitter();
    const client = vm.createContext({
        window: { addEventListener: windowEvents.on.bind(windowEvents), removeEventListener: windowEvents.removeListener.bind(windowEvents),
            dispatchEvent: event => windowEvents.emit(event.type, event),
            localStorage: {}, location: new URL("https://station.example.test:8080/menu"),
            matchMedia: () => ({ matches: false }) },
        navigator: { userAgent: device === "kaios" ? "KAIOS" : "" },
        URL, document: { addEventListener() {}, querySelector() { return null; }, createElement: rowElement },
        Element: class {}, CharacterData: class {}, DocumentType: class {},
        performance: { now: clock }
    });
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets/index.js"), "utf8"), client);
    client.socket = new EventEmitter();
    client.socket.connected = true;
    if( device === "touch" ) client.window.ontouchstart = null;
    return client;
}

async function checkGesture(responseBeforeSecondTap, succeeds, savedView, device = "desktop", fromRecent = false) {
    let time = 0;
    const client = makeClient(device, () => time);
    if( savedView ) client.window.localStorage.guystationScreencastView = savedView;
    client.systemsDict = {snes: {games: {Folder: {game: "Folder", isFolder: true, games: {One: {game: "One"}}}}}};
    const system = {getAttribute: () => fromRecent ? "recent" : "snes"};
    function gameElement() {
        const attributes = {"data-game": "One", "data-parents": "Folder"};
        if( fromRecent ) attributes["data-source-system"] = "snes";
        return {
            closest: () => system, hasAttribute: name => name in attributes,
            getAttribute: name => attributes[name] || null
        };
    }
    const requests = [];
    let opened = 0;
    client.autoloadEzProfiles = ready => ready();
    client.startRequest = () => { client.makingRequest = true; };
    client.standardSuccess = client.standardFailure = () => { client.makingRequest = false; };
    client.makeRequest = (method, route, params, ok, fail) => {
        assert.strictEqual(route, "/launch");
        assert.strictEqual(params.system, "snes");
        assert.strictEqual(params.game, "One");
        assert.deepStrictEqual(Array.from(params.parents), ["Folder"]);
        requests.push(succeeds ? ok : fail);
    };
    client.displayScreencast = (view, ready) => {
        const expected = device === "desktop" && ["fit", "stretch"].includes(savedView) ? savedView : "fullscreen";
        assert.strictEqual(view, expected);
        assert.strictEqual(client.makingRequest, false);
        opened++;
        ready();
    };

    const first = client.activateMenuItem("pointer", gameElement(), true, 1);
    if( responseBeforeSecondTap ) requests[0]("{}");
    time += 100;
    const second = client.activateMenuItem("pointer", gameElement(), true, 2);
    assert.strictEqual(requests.length, 1);
    assert.strictEqual(opened, 0);
    if( !responseBeforeSecondTap ) requests[0]("{}");
    await second.launch;
    assert.strictEqual(opened, succeeds ? 1 : 0);

    // A hold following the double tap must not start a second screencast.
    client.requestMenuScreencast(first);
    await first.launch;
    assert.strictEqual(opened, succeeds ? 1 : 0);
}

function checkRecentGames() {
    const client = makeClient("desktop", () => 0);
    const played = (game, time) => ({game, playtimeInfo: {mostRecentPlaytime: time}});
    const games = {};
    for( let i = 1; i <= 22; i++ ) games[i] = played(String(i), i);
    const sharedTitle = "Same title";
    const folder = {game: "Folder", isFolder: true, games: {[sharedTitle]: played(sharedTitle, 30)}};
    const playlist = {game: "Mix", isPlaylist: true, lastLaunched: 28, games: {alias: played("alias", 100)}};
    const catalog = {
        snes: {games: Object.assign(games, {Folder: folder, Never: {game: "Never"}})},
        media: {games: {Mix: playlist, [sharedTitle]: played(sharedTitle, 29),
            Track: Object.assign(played("Track", 100), {lastLaunched: 0})}}
    };
    const read = () => Array.from(client.getRecentGames(catalog),
        entry => [entry.system, ...entry.parents, entry.game.game]);
    const list = read();
    assert.strictEqual(list.length, 20);
    assert.deepStrictEqual(list.slice(0, 4), [
        ["snes", "Folder", sharedTitle], ["media", sharedTitle], ["media", "Mix"], ["snes", "22"]
    ]);
    assert.deepStrictEqual(list[19], ["snes", "6"]);
    games["6"].lastLaunched = 35;
    assert.deepStrictEqual(read()[0], ["snes", "6"]);
    delete games["6"];
    assert.deepStrictEqual(read()[19], ["snes", "5"]);
    assert.strictEqual(client.getRecentGames({}).length, 0);
}

function checkSelectedPreviewRefresh() {
    const client = makeClient("desktop", () => 0);
    const selected = rowElement();
    selected.setAttribute("data-game", "Film");
    selected.setAttribute("data-parents", "");
    selected.setAttribute("data-source-system", "media");
    const cards = [];
    client.document.createElement = () => {
        const element = rowElement(), classes = new Set();
        element.classList = {add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name)};
        element.children = [];
        element.appendChild = child => element.children.push(child);
        return element;
    };
    client.document.body = {appendChild: card => cards.push(card)};
    const activeCard = () => cards.find(card => !card.classList.contains("game-preview-dying"));
    client.document.querySelector = selector => selector === ".system.selected .game.selected" ? selected : activeCard();
    client.setTimeout = client.clearTimeout = () => {};
    const item = {name: "Film", cover: {url: "/old.jpg"}};
    client.systemsDict = {media: {games: {Film: item}}};
    client.displayGamePreview();
    assert.strictEqual(activeCard().children[0].getAttribute("src"), "/old.jpg");
    item.lastLaunched = 100;
    client.displayGamePreview();
    assert.strictEqual(cards.length, 1);
    item.cover.url = "/new.jpg";
    client.displayGamePreview();
    assert.strictEqual(activeCard().children[0].getAttribute("src"), "/new.jpg");
    delete item.cover;
    client.displayGamePreview();
    assert.strictEqual(activeCard(), undefined);
}

function mockMenuSelection(client) {
    const buttons = {};
    client.document.getElementById = id => {
        if( !buttons[id] ) buttons[id] = {
            classList: {add() {}, remove() {}, toggle() {}},
            setAttribute(name, value) { this[name] = value; },
            click() { if( this.onclick ) this.onclick({stopPropagation() {}}); }
        };
        return buttons[id];
    };
    client.messaging = client.document.getElementById("messaging");
    return function select(system, game, parents, displayedSystem = system) {
        const entry = client.getGamesInFolder(parents, system, true)[game];
        const recent = displayedSystem !== system;
        const row = client.createGameElement(system, entry, parents, recent ? system : null);
        if( recent ) row.setAttribute("data-source-system", system);
        const systemElement = {getAttribute: () => displayedSystem, querySelector: () => row,
            hasAttribute: name => recent && name === "data-is-recent"};
        row.closest = () => systemElement;
        client.document.querySelector = selector => {
            if( selector === ".system.selected" ) return systemElement;
            if( selector.startsWith(".system.selected .game.selected") ) return row;
            if( selector.startsWith("#") ) return buttons[selector.slice(1)] || null;
            return null;
        };
        client.toggleButtons();
        return row;
    };
}

function checkLocalCdLaunches() {
    const client = makeClient("desktop", () => 0);
    client.window.localStorage.guystationRemoteMode = "true";
    client.window.localStorage.guystationRequireManualQuit = "true";
    const site = {game: "News", siteUrl: "https://example.test/"};
    const track = {game: "Song", rom: "song.mp3"};
    client.systemsDict = {
        browser: {games: {TV: {isFolder: true, game: "TV", games: {News: site}}}},
        media: {games: {Mix: {isPlaylist: true, game: "Mix", games: {Song: track}}, Song: track}},
        nes: {games: {Mario: {game: "Mario", playing: true}}}
    };
    const browserPath = ["browser", "TV", "News"];
    const requests = [];
    let video, modal, popup;
    client.makeRequest = (method, route, data) => {
        assert.strictEqual(method, "POST");
        assert.strictEqual(route, "/recent");
        requests.push([data.system, ...data.parents, data.game]); // Leave the response pending.
    };
    client.window.open = url => { assert.strictEqual(url, site.siteUrl); return popup; };

    const select = mockMenuSelection(client);
    function clickCd(system, game, parents) {
        select(system, game, parents);
        client.document.getElementById("remote-media").click();
    }

    clickCd("browser", "News", ["TV"]);
    assert.deepStrictEqual(requests, []);
    popup = {};
    clickCd("browser", "News", ["TV"]);
    assert.deepStrictEqual(requests, [browserPath]);

    let windowFill = 0, native = 0;
    const node = () => Object.assign(rowElement(), {
        addEventListener() {}, querySelector() { return {}; },
        setWindowFullscreen(value) { if( value ) windowFill++; },
        closest() { return this === modal ? modal : null; }
    });
    client.document.createElement = node;
    client.createButton = client.createFormTitle = client.createPositionIndicator = node;
    client.wrapVideoControls = element => { video = element; return node(); };
    client.clearInterval = () => {};
    client.launchModal = form => { modal = form; };
    client.mediaStartsFullscreen = () => false;
    clickCd("media", "Mix", []);
    assert.ok(modal);
    assert.strictEqual(modal.remoteModeHome, undefined);
    assert.deepStrictEqual(requests, [browserPath]);

    // Media joins shared Recent once playback begins, even if another site opened first.
    const startPlayback = video.onplaying;
    clickCd("browser", "News", ["TV"]);
    assert.deepStrictEqual(requests, [browserPath, browserPath]);
    startPlayback();
    assert.deepStrictEqual(requests, [browserPath, browserPath, ["media", "Mix", "Song"]]);

    client.displayRemoteMedia("media", "Song", [], true);
    assert.strictEqual(video.onplaying, null, "Server-launched tracks should not record a second launch on playback");
    assert.strictEqual(modal.remoteModeHome, undefined);
    client.requestMediaFullscreen = () => { native++; };
    client.mediaStartsFullscreen = () => true;
    client.displayRemoteMedia("media", "Song", [], false, true);
    assert.strictEqual(typeof modal.remoteModeHome, "function");
    assert.deepStrictEqual([native, windowFill], [1, 0], "regular desktop opens native fullscreen");
    client.window.matchMedia = () => ({matches: true});
    client.displayRemoteMedia("media", "Song", [], false, true);
    assert.deepStrictEqual([native, windowFill], [1, 1], "kiosk fills its existing fullscreen window");
    client.displayRemoteMedia("media", "Song", [], true);
    assert.deepStrictEqual([native, windowFill], [2, 1], "server launch keeps the original fullscreen policy");
    client.mediaStartsFullscreen = () => false;
    client.displayRemoteMedia("media", "Song", [], false, true);
    assert.deepStrictEqual([native, windowFill], [2, 1], "mobile starts in its regular player");

    // Require Quit protects the game running on the station when launching from Recent.
    client.window.localStorage.guystationShadowMode = "true";
    const checks = [];
    client.startRequest = () => { client.makingRequest = true; };
    client.standardFailure = () => { client.makingRequest = false; };
    client.makeRequest = (method, route, item, ok, fail) => {
        assert.strictEqual(method, "POST");
        if( route === "/recent" ) return requests.push([item.system, ...item.parents, item.game]);
        assert.strictEqual(route, "/launch/check");
        assert.strictEqual(item.requireManualQuit, true);
        checks.push([item.system, ...item.parents, item.game]);
        fail('{"message":"Please quit the current game first"}');
    };
    requests.length = 0;
    const bookmark = select("browser", "News", ["TV"], "recent");
    client.activateMenuItem("pointer", bookmark, true, 1);
    assert.deepStrictEqual(requests, [browserPath]);
    assert.deepStrictEqual(checks, []);
    client.document.getElementById("launch-game").click();
    assert.deepStrictEqual(checks, [browserPath]);

    const song = select("media", "Song", [], "recent");
    modal = null;
    client.activateMenuItem("keyboard", song, true);
    assert.strictEqual(typeof modal.remoteModeHome, "function");
    video.onplaying();
    assert.deepStrictEqual(requests, [browserPath, ["media", "Song"]]);
    assert.deepStrictEqual(checks, [browserPath]);
    client.document.getElementById("launch-game").click();
    assert.deepStrictEqual(checks, [browserPath, ["media", "Song"]]);

    // A LAN bookmark keeps the opposite bindings. Its primary launch still targets the station.
    const stream = {game: "Stream", siteUrl: "http://localhost/assets/stream.html"};
    client.systemsDict.browser.games.Stream = stream;
    client.window.open = url => { assert.strictEqual(url, stream.siteUrl); return popup; };
    client.activateMenuItem("pointer", select("browser", "Stream", []), true, 1);
    assert.deepStrictEqual(checks, [browserPath, ["media", "Song"], ["browser", "Stream"]]);
    client.document.getElementById("remote-media").click();
    assert.deepStrictEqual(requests, [browserPath, ["media", "Song"], ["browser", "Stream"]]);
}

function checkLocalBrowserAddresses() {
    const client = makeClient("desktop", () => 0);
    const local = [
        "/assets/stream.html", "https://station.example.test:8080/watch",
        "http://127.5.4.3/", "http://10.255.255.255/", "http://192.168.0.1/",
        "http://172.16.0.0/", "http://172.31.255.255/", "http://[::1]/",
        "http://[fd12::1]/", "http://[fe80::1]/"
    ];
    const external = [
        "https://localhost.example.test/", "https://localhost@public.example.test/",
        "http://127.0.0.1.example.test/", "http://172.15.255.255/", "http://172.32.0.0/",
        "http://192.169.0.1/", "https://[2606:4700::1111]/"
    ];
    for( const url of local ) assert.strictEqual(client.isLocalBrowserLink(url), true, url);
    for( const url of external ) assert.strictEqual(client.isLocalBrowserLink(url), false, url);
}

function checkShadowModeControls(device) {
    let time = 0;
    const client = makeClient(device, () => time);
    const select = mockMenuSelection(client);
    const actions = [];
    client.systemsDict = {
        nes: {games: {Folder: {game: "Folder", isFolder: true, games: {One: {game: "One"}}}, One: {game: "One"}}},
        media: {games: {Movie: {game: "Movie"}}},
        browser: {games: {Watch: {game: "Watch", siteUrl: "https://example.org/"},
            Stream: {game: "Stream", siteUrl: "http://localhost/assets/stream.html"}}},
        steam: {games: {"42": {game: "42"}}}
    };
    client.getAllScreenshots = () => [];
    client.shadowSystems = new Set(["nes", "browser", "media"]);
    client.window.localStorage.guystationShadowMode = "true";
    client.window.localStorage.guystationRequireManualQuit = "true";
    client.openShadowLaunch = (row, automatic) => actions.push(automatic ? "shadow" : "moon");
    client.launchGame = () => { actions.push("TV"); return Promise.resolve(true); };
    client.displayPreferredScreencast = () => assert.fail("shadow launch started a TV screencast");
    client.displayRemoteMedia = client.openRemoteMediaBrowser = () => actions.push("local");
    client.setTimeout = client.clearTimeout = () => {};
    client.document.activeElement = {};
    client.enableControls();
    function open(row, expected, input = "pointer") {
        time += 1000;
        client.activateMenuItem(input, row, true, 1);
        assert.deepStrictEqual(actions.splice(0), [expected]);
    }
    const nested = select("nes", "One", ["Folder"], "recent");
    client.activateMenuItem("pointer", nested, false, 1);
    assert.deepStrictEqual(actions, []);
    const tap = client.activateMenuItem("pointer", nested, true, 2);
    client.requestMenuScreencast(tap);
    assert.deepStrictEqual(actions.splice(0), ["shadow"]);
    time += 1000;
    client.activateMenuItem("pointer", nested, true, 1);
    time += 100;
    client.activateMenuItem("pointer", nested, true, 2);
    assert.deepStrictEqual(actions.splice(0), ["shadow"], "double tapping a selected game starts one shadow");
    assert.strictEqual(client.document.getElementById("launch-game").title, "Launch on TV");
    client.document.getElementById("launch-game").click();
    client.document.getElementById("shadow-launch").click();
    assert.deepStrictEqual(actions.splice(0), ["TV", "moon"]);
    const previousScreencast = client.displayPreferredScreencast;
    client.displayPreferredScreencast = () => actions.push("cast");
    client.document.getElementById("screencast").click();
    assert.deepStrictEqual(actions.splice(0), ["cast"], "More still opens a regular screencast");
    client.displayPreferredScreencast = previousScreencast;
    const paused = {system: "nes", game: "One", parents: ["Folder"], ready: true, playing: false, quitId: "nested"};
    client.shadowGames = [paused];
    client.rememberShadowVisit(paused.quitId);
    assert.strictEqual(client.shadowGameFor(nested), paused, "Recent points to the paused game");
    open(select("nes", "One", ["Folder"]), "shadow", 0); // Controller
    const other = select("nes", "One", []);
    assert(!client.shadowGameFor(other), "same name in a different folder");
    assert.strictEqual(client.lastShadowGame(), paused, "Selection alone must not change this browser's last visit");
    open(other, "shadow");
    client.shadowGames = [];
    open(select("browser", "Watch", []), "shadow");
    open(select("media", "Movie", []), "shadow");
    open(select("steam", "42", []), "TV");
    client.shadowSystems.add("steam");
    open(select("steam", "42", []), "shadow");
    open(select("browser", "Stream", []), "TV");
    client.window.localStorage.guystationRemoteMode = "true";
    open(select("nes", "One", []), "shadow");
    open(select("browser", "Watch", [], "recent"), "local");
    open(select("browser", "Stream", []), "TV");
    select("media", "Movie", []);
    for( const [key, keyCode, expected] of [["Enter", 13, "local"], [" ", 32, "TV"]] ) {
        const event = {key, keyCode, preventDefault() {}};
        client.document.onkeydown(event);
        client.document.onkeyup(event);
        assert.deepStrictEqual(actions.splice(0), [expected]);
    }
    // Classic view must leave the native button press alone. Otherwise Space
    // on the rocket can open Browser locally as well as on the TV.
    client.window.localStorage.guystationMenuView = "classic";
    client.document.activeElement = {tagName: "BUTTON"};
    select("browser", "Watch", []);
    for( const remoteMode of ["false", "true"] ) {
        client.window.localStorage.guystationRemoteMode = remoteMode;
        for( const keyCode of [13, 32] ) {
            const event = {keyCode, preventDefault() { assert.fail("suppressed native button"); }};
            client.document.onkeydown(event);
            client.document.onkeyup(event);
        }
    }
    assert.deepStrictEqual(actions, []);
    client.isServer = true;
    open(select("nes", "One", []), "TV");
    open(select("browser", "Watch", []), "TV");
}

async function checkRemoteModeControls(device, remoteMode, isServer) {
    let time = 0;
    const client = makeClient(device, () => time);
    client.isServer = isServer;
    client.window.localStorage.guystationRemoteMode = String(remoteMode);
    client.systemsDict = {
        browser: {games: {Stream: {game: "Stream", siteUrl: "http://localhost/assets/stream.html"},
            TV: {isFolder: true, game: "TV", games: {
            "Stream Remote": {game: "Stream Remote", siteUrl: "http://10.0.5.18"},
            "Local news": {game: "Local news", siteUrl: "https://example.test/watch?source=localhost"}
        }}}},
        media: {games: {Shows: {isFolder: true, game: "Shows", games: {Clip: {game: "Clip", rom: "clip.mp4"}}}}}
    };
    const select = mockMenuSelection(client);
    const actions = [];
    const holds = new Set();
    let connect, fail;
    client.openRemoteMediaBrowser = (system, fromRemoteMode) => actions.push(fromRemoteMode ? "remote mode browser" : "local browser");
    client.displayRemoteMedia = (system, game, parents, serverLaunched, fromRemoteMode) => {
        actions.push(fromRemoteMode ? "remote mode media" : "local media");
    };
    client.displayPreferredScreencast = (ready, failed) => {
        actions.push("cast");
        connect = ready;
        fail = failed;
    };
    client.autoloadEzProfiles = ready => ready();
    client.startRequest = client.standardSuccess = () => {};
    client.makeRequest = (method, route, item, ok) => {
        assert.strictEqual(method, "POST");
        assert.strictEqual(route, "/launch");
        actions.push([item.system, ...item.parents, item.game]);
        ok("{}");
    };
    client.setTimeout = fn => { holds.add(fn); return fn; };
    client.clearTimeout = fn => holds.delete(fn);
    client.document.activeElement = {};
    client.enableControls();
    const space = {key: " ", keyCode: 32, preventDefault() {}};
    const enter = {key: "Enter", keyCode: 13, preventDefault() {}};
    const browser = select("browser", "Local news", ["TV"]);
    const localPrimary = remoteMode && !isServer;
    client.activateMenuItem("pointer", browser, false, 1); // Highlight only.
    assert.deepStrictEqual(actions, []);
    client.activateMenuItem("pointer", browser, true, 2);
    await new Promise(setImmediate);
    const expected = localPrimary ? ["remote mode browser"] : [["browser", "TV", "Local news"]];
    if( !localPrimary && !isServer ) expected.push("cast");
    assert.deepStrictEqual(actions.splice(0), expected);
    if( localPrimary ) {
        time += 1000;
        client.activateMenuItem("pointer", browser, true, 1);
        client.window.dispatchEvent({type: "blur"}); // A new tab can take focus between clicks.
        client.activateMenuItem("pointer", browser, true, 2);
        await new Promise(setImmediate);
        assert.deepStrictEqual(actions.splice(0), ["remote mode browser"]);
        client.document.getElementById("remote-media").click();
        assert.deepStrictEqual(actions.splice(0), ["local browser"]);
        client.document.getElementById("launch-game").click();
        assert.deepStrictEqual(actions.splice(0), ["cast"]);
        connect();
        await new Promise(setImmediate);
        assert.deepStrictEqual(actions.splice(0), [["browser", "TV", "Local news"]]);

        for( const [game, parents, displayedSystem] of [
            ["Stream", [], "browser"], ["Stream Remote", ["TV"], "recent"], ["Stream", [], "recent"]
        ] ) {
            const row = select("browser", game, parents, displayedSystem);
            for( const input of ["click", "Enter"] ) {
                time += 1000;
                if( input === "click" ) client.activateMenuItem("pointer", row, true, 1);
                else {
                    client.document.onkeydown(enter);
                    client.document.onkeyup(enter);
                }
                if( device === "desktop" ) {
                    assert.deepStrictEqual(actions.splice(0), ["cast"]);
                    connect();
                }
                await new Promise(setImmediate);
                assert.deepStrictEqual(actions.splice(0), [["browser", ...parents, game]]);
            }
            client.document.onkeydown(space);
            client.document.onkeyup(space);
            assert.deepStrictEqual(actions.splice(0), ["local browser"]);
            client.document.getElementById("remote-media").click();
            assert.deepStrictEqual(actions.splice(0), ["local browser"]);
        }
    }

    select("media", "Clip", ["Shows"]);
    client.document.onkeydown(enter);
    if( localPrimary ) {
        for( const hold of holds ) hold();
        await new Promise(setImmediate);
    }
    client.document.onkeyup(enter);
    assert.deepStrictEqual(actions.splice(0), localPrimary ? ["remote mode media"] : [["media", "Shows", "Clip"]]);

    client.document.activeElement = client.document.getElementById("search");
    client.document.onkeydown(space);
    client.document.onkeyup(space);
    assert.deepStrictEqual(actions, []);
    client.document.activeElement = {};
    client.document.onkeydown(space);
    client.document.onkeydown(space); // Key repeat while the connection is pending.
    client.document.onkeyup(space);
    assert.deepStrictEqual(actions.splice(0), localPrimary ? ["cast"] : ["local media"]);
    if( localPrimary ) {
        fail();
        await new Promise(setImmediate);
        assert.deepStrictEqual(actions, []);
        client.document.onkeydown(space);
        assert.deepStrictEqual(actions.splice(0), ["cast"]);
        connect();
        await new Promise(setImmediate);
        assert.deepStrictEqual(actions.splice(0), [["media", "Shows", "Clip"]]);

        // The viewer took focus while the Space that opened it was still down.
        client.disableMenuControls = client.enableModalControls = true;
        client.document.querySelector = selector => selector.includes("#remote-screencast-form video") ? {} : null;
        client.sendRTCMessage = message => actions.push([message.body.down, ...message.body.buttons]);
        client.document.onkeydown(space); // OS repeat after focus changed.
        client.document.onkeyup(space);
        assert.deepStrictEqual(actions, []);
        client.document.onkeydown(space);
        client.document.onkeyup(space);
        assert.deepStrictEqual(actions, [[true, 32], [false, 32]]);
    }
}

function checkShadowMenuHome() {
    let now = 0;
    const client = makeClient("desktop", () => now);
    const timers = new Set(), actions = [];
    const pads = ["standard", ""].map((mapping, index) => ({mapping, index, connected: true,
        id: index ? "Nintendo Wii Remote Pro Controller" : "Xbox", buttons: Array(17).fill(0), axes: []}));
    client.document.hasFocus = () => true;
    client.navigator.getGamepads = () => pads;
    client.window.localStorage.guystationShadowMode = "true";
    client.shadowGames = [{quitId: "first", system: "nes", game: "One", parents: []},
        {quitId: "other", system: "snes", game: "Two", parents: []}];
    client.rememberShadowVisit("first");
    client.goToPlayingGame = shadow => actions.push(shadow ? "select " + client.lastShadowGame().quitId : "TV");
    let confirm;
    client.displayConfirm = (question, yes) => {
        assert.match(question, /Quit all 2 Shadow games for everyone/);
        actions.push("confirm");
        confirm = yes;
    };
    client.socket.connected = true;
    client.socket.on("shadow-quit-all", ({quitIds}, ack) => {
        actions.push("quit " + quitIds.join(","));
        ack({ok: true});
    });
    client.closeModal = client.createToast = () => {};
    client.setTimeout = (fn, delay) => {
        const timer = {fn, due: now + delay};
        if( fn !== client.manageGamepadInput ) timers.add(timer);
        return timer;
    };
    client.clearTimeout = timer => timers.delete(timer);
    client.enableControls();
    function poll(ms, index, pressed, button = index === 0 ? 16 : 10) {
        now += ms;
        if( index !== undefined ) pads[index].buttons[button] = Number(pressed);
        client.manageGamepadInput();
        for( const timer of timers ) if( timer.due <= now ) {
            timers.delete(timer);
            timer.fn();
        }
    }
    poll(0, 0, true);
    poll(30, 0, false);
    poll(30, 1, true);
    poll(30, 1, false);
    const esc = {key: "Escape", keyCode: 27};
    client.document.onkeydown(esc);
    client.document.onkeyup(esc);
    assert.deepStrictEqual(actions.splice(0), ["select first", "select first", "select first"],
        "Mapped Escape and separate pads never combine");
    poll(20, 1, true);
    poll(20, 1, false);
    assert.deepStrictEqual(actions.splice(0), ["select first", "confirm"]);
    confirm();
    assert.deepStrictEqual(actions.splice(0), ["quit first,other"]);
    poll(600, 0, true);
    poll(2499);
    assert.deepStrictEqual(actions.splice(0), ["select first"]);
    poll(1);
    poll(50, 0, false);
    assert.deepStrictEqual(actions.splice(0), ["confirm"], "A long Home press also needs confirmation");
    poll(600, 0, true);
    client.shadowGames[1] = {quitId: "replacement"};
    client.alertError = message => assert.match(message, /games changed/);
    confirm();
    poll(2500);
    poll(20, 0, false);
    poll(20, 1, true);
    client.window.dispatchEvent({type: "gamepaddisconnected", gamepad: pads[1]});
    poll(2500, 1, false);
    client.document.onkeydown(esc);
    client.window.localStorage.guystationShadowMode = "false";
    poll(2500);
    client.document.onkeyup(esc);
    assert.deepStrictEqual(actions, ["select first", "select first", "select first"],
        "A stale confirmation or hold must not quit a replacement game or the TV");
}

function checkRemoteMediaHome() {
    let now = 0, opened, stop, paused = 0, exited = 0, closed = 0;
    const timers = new Set();
    const client = makeClient("desktop", () => now);
    const pads = ["standard", "standard", ""].map((mapping, index) =>
        ({mapping, index, connected: true, buttons: Array(17).fill(0), axes: []}));
    const video = {pause() { paused++; }};
    const formEvents = new EventEmitter();
    const form = {closest: selector => opened && selector === ".modal" ? form : null,
        addEventListener: formEvents.on.bind(formEvents), removeEventListener: formEvents.removeListener.bind(formEvents),
        contains: el => el === video, querySelector: () => video};
    client.document.hasFocus = () => true;
    client.document.querySelector = selector => opened && selector === ".modal #remote-media-form" ? form : null;
    client.document.exitFullscreen = () => { client.document.fullscreenElement = null; exited++; };
    client.navigator.getGamepads = () => pads;
    client.setTimeout = (fn, delay) => {
        const timer = {fn, due: now + delay};
        if( fn !== client.manageGamepadInput ) timers.add(timer);
        return timer;
    };
    client.clearTimeout = timer => timers.delete(timer);
    client.closeModal = force => {
        assert.strictEqual(force, true);
        opened = false;
        closed++;
        stop();
    };
    client.enableControls();
    function open() {
        opened = true;
        client.enableModalControls = client.disableMenuControls = true;
        client.document.fullscreenElement = video;
        stop = client.enableRemoteMediaHome(form, video);
    }
    function advance(ms) {
        now += ms;
        for( const timer of timers ) if( now >= timer.due ) {
            timers.delete(timer);
            timer.fn();
        }
    }
    function home(slot, down) {
        pads[slot].buttons[16] = Number(down);
        client.manageGamepadInput();
    }
    function escape(down, repeat) {
        const event = {key: "Escape", keyCode: 27, repeat, isTrusted: true, preventDefault() {}};
        if( down ) client.document.onkeydown(event);
        else client.document.onkeyup(event);
    }

    open();
    home(2, true); home(2, false); home(2, true); // Raw button 16 may be D-pad Right.
    advance(2600);
    home(0, true); home(0, false);
    home(1, true); home(1, false);
    escape(true); escape(false); // A gamepad can also emit an Escape for the same press.
    assert.strictEqual(closed, 0);
    advance(500);
    home(0, true);
    assert.deepStrictEqual([closed, paused, exited], [1, 1, 1]);
    home(0, false);

    open();
    escape(true); escape(true, true);
    advance(2499);
    assert.strictEqual(closed, 1);
    advance(1);
    assert.deepStrictEqual([closed, paused, exited], [2, 2, 2]);
    client.disableMenuControls = client.enableModalControls = false;
    escape(true, true); // Held Escape cannot start the server's quit timer on returning.
    escape(false);
    assert.strictEqual(timers.size, 0);

    open();
    home(0, true);
    client.window.dispatchEvent({type: "gamepaddisconnected", gamepad: pads[0]});
    advance(2600);
    home(0, false);
    escape(true);
    client.window.dispatchEvent({type: "blur"});
    advance(2600);
    escape(false);
    assert.strictEqual(closed, 2);
    home(1, true);
    advance(2500);
    assert.deepStrictEqual([closed, paused, exited], [3, 3, 3]);

    open();
    escape(true); escape(false);
    advance(501);
    escape(true); escape(false);
    assert.strictEqual(closed, 3);
    advance(100);
    escape(true); escape(false);
    assert.deepStrictEqual([closed, paused, exited], [4, 4, 4]);

    open();
    client.document.fullscreenElement = null;
    formEvents.emit("fullscreenchange");
    advance(100);
    escape(true); escape(false); // An exit through the fullscreen UI alone cannot arm a double tap.
    assert.strictEqual(closed, 4);
    formEvents.emit("fullscreenchange");
    advance(650);
    escape(true, true); // Chromium consumed the initial keydown, and now delivers trusted repeats.
    advance(1849);
    assert.strictEqual(closed, 4);
    advance(1);
    assert.deepStrictEqual([closed, paused, exited], [5, 5, 4]);
}

async function checkRemoteModeViewerClose(alreadyOpen) {
    const client = makeClient("desktop", () => 0);
    client.window.localStorage.guystationRemoteMode = "true";
    let viewer = alreadyOpen ? {} : null, playing = false, acknowledge;
    client.document.querySelector = selector => {
        if( selector === ".modal #remote-screencast-form" ) return viewer;
        if( selector === ".system.playing, .game.playing" && playing ) return {};
        return null;
    };
    client.displayPreferredScreencast = ready => { viewer = viewer || {}; ready(); };
    client.autoloadEzProfiles = ready => ready();
    client.startRequest = () => {};
    client.makeRequest = (method, route, data, ok) => { acknowledge = ok; };
    client.standardSuccess = () => client.handleRemoteMode();
    client.closeModal = () => { viewer = null; };
    const launch = client.launchGame("media", "Clip", []);
    client.handleRemoteMode(); // Idle catalog update before /launch has returned.
    assert.ok(viewer);
    playing = true;
    acknowledge("{}");
    await launch;
    assert.ok(viewer);
    playing = false;
    client.handleRemoteMode();
    assert.strictEqual(Boolean(viewer), alreadyOpen);
}

async function checkDestinationSettings() {
    const client = makeClient("desktop", () => 0);
    const select = mockMenuSelection(client);
    client.window.localStorage.guystationRemoteMode = client.window.localStorage.guystationShadowMode = "true";
    client.systemsDict = {
        browser: {games: {Stream: {game: "Stream", siteUrl: "http://10.0.5.2/assets/stream.html"}}},
        media: {games: {Folder: {game: "Folder", isFolder: true, games: {Clip: {game: "Clip", rom: "clip.mp4"}}}}},
        nes: {games: {Title: {game: "Title"}}}
    };
    client.shadowSystems = new Set(["browser", "media", "nes"]);
    const launches = [];
    client.launchGame = async (system, game) => { launches.push(["tv", system, game]); return true; };
    client.openShadowLaunch = (row, automatic, {deviceReply}) => {
        assert(automatic);
        launches.push(["shadow", row.getAttribute("data-game")]);
        deviceReply("choice");
    };
    client.displayRemoteMedia = (system, game, parents, server, local) => {
        launches.push(["media", game, ...parents, server, local]);
        client.document.querySelector = selector => selector === ".modal #remote-media-form" ? {} : null;
    };
    const launch = async (system, game, parents = []) => {
        const row = select(system, game, parents);
        const replies = [];
        await client.launchOnThisDevice({system, game, parents}, row, result => replies.push(result));
        return replies;
    };
    assert.deepStrictEqual(await launch("media", "Clip", ["Folder"]), ["started"]);
    assert.deepStrictEqual(await launch("browser", "Stream"), ["started"]);
    assert.deepStrictEqual(await launch("nes", "Title"), ["choice"]);
    client.window.localStorage.guystationShadowMode = "false";
    assert.deepStrictEqual(await launch("nes", "Title"), ["started"]);
    client.shadowLaunchLocks.nes = "In use";
    assert.deepStrictEqual(await launch("nes", "Title"), ["locked"]);
    assert.deepStrictEqual(launches, [
        ["media", "Clip", "Folder", false, true], ["tv", "browser", "Stream"],
        ["shadow", "Title"], ["tv", "nes", "Title"]
    ]);
}

async function checkManualQuitLaunches() {
    const protectedMenu = makeClient("desktop", () => 0);
    protectedMenu.window.localStorage.guystationRequireManualQuit = "true";
    const ordinaryMenu = makeClient("desktop", () => 0);
    for( const [client, allowCheck, succeed, viewerAlreadyOpen, expected] of [
        [protectedMenu, false, false, false, ["/launch/check"]],
        [protectedMenu, true, false, false, ["/launch/check", "viewer", "controllers", "/launch", "close viewer"]],
        [protectedMenu, true, false, true, ["/launch/check", "viewer", "controllers", "/launch"]],
        [protectedMenu, true, true, false, ["/launch/check", "viewer", "controllers", "/launch"]],
        [ordinaryMenu, true, true, false, ["viewer", "controllers", "/launch"]],
        [ordinaryMenu, true, false, false, ["viewer", "controllers", "/launch", "close viewer"]],
        [ordinaryMenu, true, false, true, ["viewer", "controllers", "/launch"]]
    ] ) {
        const events = [];
        const error = JSON.stringify({message: "Quit the current game first"});
        let viewer = viewerAlreadyOpen ? {} : null;
        client.window.localStorage.guystationRemoteMode = "true";
        client.startRequest = () => { client.makingRequest = true; };
        client.endRequest = () => { client.makingRequest = false; };
        client.standardSuccess = client.standardFailure = () => client.endRequest();
        client.document.querySelector = selector => selector === ".modal #remote-screencast-form" ? viewer : null;
        client.closeModal = () => { events.push("close viewer"); viewer = null; };
        client.displayPreferredScreencast = ready => { events.push("viewer"); viewer = viewer || {}; ready(); };
        client.autoloadEzProfiles = ready => { events.push("controllers"); ready(); };
        client.makeRequest = (method, route, params, success, failure) => {
            assert.strictEqual(method, "POST");
            assert.deepStrictEqual([params.system, ...params.parents, params.game], ["nes", "Favorites", "First"]);
            events.push(route);
            if( route === "/launch/check" && !allowCheck ) return failure(error);
            if( route === "/launch" ) {
                assert.strictEqual(params.requireManualQuit === true, client === protectedMenu);
                if( !succeed ) return failure(error);
            }
            success("{}");
        };
        assert.strictEqual(await client.launchGame("nes", "First", ["Favorites"]), succeed);
        assert.deepStrictEqual(events, expected);
        assert.strictEqual(client.makingRequest, false);
    }
    // With Require Quit off, a paused shadow game must still block the
    // conflicting launch before a new viewer opens or EZ Config is applied.
    const warnings = [];
    ordinaryMenu.alertError = message => warnings.push(message);
    ordinaryMenu.shadowLaunchLocks = {ngc: "Dolphin is busy", wii: "Dolphin is busy"};
    ordinaryMenu.displayPreferredScreencast = () => assert.fail("Conflict opened a TV screencast");
    ordinaryMenu.autoloadEzProfiles = () => assert.fail("Conflict changed the TV profiles");
    assert.strictEqual(await ordinaryMenu.launchGame("wii", "Game", []), false);
    ordinaryMenu.isServer = true;
    assert.strictEqual(await ordinaryMenu.launchGame("ngc", null, []), false);
    assert.deepStrictEqual(warnings, ["Dolphin is busy", "Dolphin is busy"]);
}

async function checkRepeatedOpen() {
    const client = makeClient("desktop", () => 0);
    const attempts = [], outcomes = [];
    client.displayScreencast = (view, ready, failed) => attempts.push({ ready, failed });
    const open = () => client.displayPreferredScreencast(() => outcomes.push(true), () => outcomes.push(false));
    const first = open(), second = open();
    assert.strictEqual(attempts.length, 1);
    client.socket.emit("disconnect");
    await Promise.all([first, second]);
    const retry = open();
    // The viewer is visible while a newly detected controller's reservation is pending.
    client.document.querySelector = selector => selector === ".modal #remote-screencast-form" ? {} : null;
    const repeated = open();
    assert.deepStrictEqual(outcomes, [false, false]);
    assert.strictEqual(attempts.length, 2);
    attempts[0].ready();
    attempts[1].ready();
    await Promise.all([retry, repeated]);
    assert.deepStrictEqual(outcomes, [false, false, true, true]);
    assert.strictEqual(client.socket.listenerCount("disconnect"), 0);
}

function loadMotionMenu(search, readSelection) {
    const client = makeClient("desktop", () => 0);
    const cameras = [], videos = [];
    let catalogReady;
    client.window.location = {search};
    client.URLSearchParams = URLSearchParams;
    if( readSelection ) client.window.guystationGetMotionDetectGame = readSelection;
    client.document.body = {classList: {add() {}}, appendChild(video) { videos.push(video); }};
    client.document.querySelector = selector => selector === ".md-video" ? videos.find(v => v.isConnected) : {};
    client.document.createElement = tag => tag === "canvas" ? {getContext: () => ({})} : {
        classList: {add() {}}, isConnected: true, remove() { this.isConnected = false; }
    };
    client.navigator.mediaDevices = {getUserMedia: () => new Promise((resolve, reject) => cameras.push({resolve, reject}))};
    for( const name of ["startRequest", "endRequest", "draw", "enableControls", "resetBubbleScreenshots",
        "startTime", "setTimeout", "setInterval", "clearInterval", "addDog", "enableSearch", "enableSort"] ) {
        client[name] = () => {};
    }
    client.io = {connect: () => client.socket};
    client.makeRequest = (method, route, data, ok) => {
        if( route === "/data" ) catalogReady = () => ok('{"systems":{}}');
    };
    client.load();
    return {client, cameras, videos, catalogReady};
}

async function checkMotionRestore() {
    const game = {system: "wii", game: "Sports", parents: []};
    let reads = 0;
    const read = async () => { reads++; return game; };
    for( const search of ["?is_server", "?is_server&app_window=1"] ) {
        // Each new menu document restores once, after its catalog succeeds.
        const before = reads;
        const menu = loadMotionMenu(search, read);
        assert.strictEqual(reads, before);
        menu.catalogReady();
        await new Promise(setImmediate);
        menu.catalogReady();
        await new Promise(setImmediate);
        assert.strictEqual(reads, before + 1);
        assert.strictEqual(menu.cameras.length, 1);
    }
    for( const [search, binding] of [["", read], ["?is_server", undefined]] ) {
        const remote = loadMotionMenu(search, binding);
        remote.catalogReady();
        await new Promise(setImmediate);
        assert.strictEqual(remote.cameras.length, 0);
    }

    let restore;
    const menu = loadMotionMenu("?is_server", () => new Promise(resolve => { restore = resolve; }));
    menu.catalogReady();
    menu.client.setMenuMotionDetectGame(null);
    restore(game);
    await new Promise(setImmediate);
    assert.strictEqual(menu.cameras.length, 0);

    menu.client.setMenuMotionDetectGame(game);
    menu.client.setMenuMotionDetectGame(null);
    let stopped = 0;
    menu.cameras[0].resolve({getTracks: () => [{stop() { stopped++; }}]});
    await new Promise(setImmediate);
    assert.strictEqual(stopped, 1);
    menu.client.setMenuMotionDetectGame(game);
    menu.cameras[1].reject(new Error("Camera denied"));
    await new Promise(setImmediate);
    assert.ok(menu.videos.every(video => !video.isConnected));
}

async function checkInterruptedOpen(interruptBeforeConnect) {
    const client = makeClient("desktop", () => 0);
    const node = { appendChild() {}, setAttribute() {}, cloneNode() { return this; },
        querySelector() { return this; }, addEventListener() {}, classList: { add() {} } };
    let modal = null, loadProfiles, finishConnect;
    client.localStorage = client.window.localStorage;
    client.localStorage.guystationConnectController = "0";
    client.document.createElement = () => node;
    client.document.querySelector = selector => selector === ".modal" ? modal : null;
    for( const fn of ["createFormTitle", "createInteractiveScreencast", "createMenu", "createButton"] ) {
        client[fn] = () => node;
    }
    const inputs = {};
    client.createInput = (checked, id) => {
        const input = inputs[id] = {checked};
        return Object.assign({}, node, {querySelector: () => input});
    };
    // Web Storage stringifies assigned booleans.
    let savedShadow = String(interruptBeforeConnect);
    Object.defineProperty(client.localStorage, "guystationShadowMode", {
        get: () => savedShadow, set: value => { savedShadow = String(value); }
    });
    client.autoloadEzProfiles = ready => { loadProfiles = ready; };
    const requests = [];
    client.makeRequest = (method, route, data, ok) => {
        if( route === "/twitch/info" ) return;
        requests.push(route);
        if( route === "/screencast/connect" ) finishConnect = ok;
        if( route === "/screencast/stop" ) ok();
    };
    let connected;
    const opening = client.displayPreferredScreencast(() => { connected = true; }, () => { connected = false; });
    const shadow = inputs["shadow-mode"];
    assert.strictEqual(shadow.checked, interruptBeforeConnect);
    shadow.checked = !shadow.checked;
    shadow.onchange();
    assert.strictEqual(client.shadowModeEnabled(), !interruptBeforeConnect);
    assert.strictEqual(client.localStorage.guystationRemoteMode, undefined);
    if( interruptBeforeConnect ) {
        client.makingRequest = true;
        loadProfiles();
    } else {
        loadProfiles();
        modal = {};
        finishConnect('{"numControllers":0}');
    }
    await opening;
    assert.strictEqual(connected, false);
    assert.deepStrictEqual(requests, interruptBeforeConnect ? [] : ["/screencast/connect", "/screencast/stop"]);
}

async function checkBrowserLaunchCover() {
    const source = fs.readFileSync(require.resolve("../src/index.js"), "utf8");
    const page = new EventEmitter();
    const state = vm.createContext({
        path, setTimeout, clearTimeout, process: {env: {DISPLAY: ":test"}}, launchCover: null,
        browser: {process: () => ({pid: 42}), newPage: async () => page},
        dedicatedMenuWindow: false, addGamepadControls: async () => {},
        proc: {spawn(file, args) {
            assert.strictEqual(path.basename(file), "launch-transition");
            assert.deepStrictEqual(Array.from(args), ["42", "browser"]);
            const child = new EventEmitter();
            child.stdout = new EventEmitter();
            child.stdin = Object.assign(new EventEmitter(), {end() { child.stopped = true; }});
            setImmediate(() => child.stdout.emit("data", "ready"));
            return child;
        }}
    });
    for( const name of ["startLaunchCover", "stopLaunchCover", "launchBrowseTab"] ) {
        vm.runInContext(source.match(new RegExp("^(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], state);
    }

    let paint, load;
    page.waitForFunction = () => new Promise(resolve => { paint = () => resolve({dispose() {}}); });
    page.goto = () => new Promise(resolve => { load = resolve; page.emit("domcontentloaded"); });
    const cover = await state.startLaunchCover("browser");
    const launch = state.launchBrowseTab("http://example.test", null, cover);
    await new Promise(setImmediate);
    assert(!cover.stopped, "keep the menu visible until the first paint");
    paint();
    await new Promise(setImmediate);
    assert(cover.stopped, "do not wait for every asset to finish loading");
    load();
    await launch;

    const next = await state.startLaunchCover("browser");
    cover.emit("exit");
    state.stopLaunchCover(cover);
    assert.strictEqual(state.launchCover, next, "a late callback cannot remove a new transition");
    page.goto = async () => { throw new Error("navigation failed"); };
    await state.launchBrowseTab("http://example.test", null, next);
    assert(next.stopped);
    state.proc.spawn = require("child_process").spawn;
    state.path = {resolve: () => "/no-such-guystation-build/launch-transition"};
    assert.strictEqual(await state.startLaunchCover(), null, "missing native helper still allows launch");
}

(async () => {
    await checkBrowserLaunchCover();
    checkRecentGames();
    checkSelectedPreviewRefresh();
    checkLocalCdLaunches();
    checkRemoteMediaHome();
    checkShadowMenuHome();
    checkLocalBrowserAddresses();
    checkShadowModeControls("desktop");
    checkShadowModeControls("touch");
    await checkRemoteModeControls("desktop", true, false);
    await checkRemoteModeControls("touch", true, false);
    await checkRemoteModeControls("desktop", false, false);
    await checkRemoteModeControls("desktop", true, true);
    await checkRemoteModeViewerClose(false);
    await checkRemoteModeViewerClose(true);
    await checkDestinationSettings();
    await checkManualQuitLaunches();
    await checkMotionRestore();
    await checkRepeatedOpen();
    await checkInterruptedOpen(true);
    await checkInterruptedOpen(false);
    for( const fast of [true, false] ) {
        await checkGesture(fast, true);
        await checkGesture(fast, true, "fit");
        await checkGesture(fast, true, "fit", "desktop", true);
        await checkGesture(fast, true, "fit", "touch");
        await checkGesture(fast, true, "fit", "kaios");
        await checkGesture(fast, true, "stretch");
        await checkGesture(fast, true, "stretch", "touch");
        await checkGesture(fast, true, "stretch", "kaios");
        await checkGesture(fast, true, "fullscreen");
        await checkGesture(fast, false);
    }
})().catch(err => { console.error(err); process.exitCode = 1; });
