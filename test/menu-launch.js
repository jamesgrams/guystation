const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const EventEmitter = require("events");

function makeClient(device, clock) {
    const client = vm.createContext({
        window: { addEventListener() {}, localStorage: {}, matchMedia: () => ({ matches: false }) },
        navigator: { userAgent: device === "kaios" ? "KAIOS" : "" },
        document: { addEventListener() {}, querySelector() { return null; } },
        Element: class {}, CharacterData: class {}, DocumentType: class {},
        performance: { now: clock }
    });
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets/index.js"), "utf8"), client);
    client.socket = new EventEmitter();
    client.socket.connected = true;
    if( device === "touch" ) client.window.ontouchstart = null;
    return client;
}

async function checkGesture(responseBeforeSecondTap, succeeds, savedView, device = "desktop") {
    let time = 0;
    const client = makeClient(device, () => time);
    if( savedView ) client.window.localStorage.guystationScreencastView = savedView;
    const system = {getAttribute: () => "snes"};
    function gameElement() {
        return {
            closest: () => system, hasAttribute: () => false,
            getAttribute: name => name === "data-game" ? "One" : "Folder"
        };
    }
    const requests = [];
    let opened = 0;
    client.autoloadEzProfiles = ready => ready();
    client.startRequest = () => { client.makingRequest = true; };
    client.standardSuccess = client.standardFailure = () => { client.makingRequest = false; };
    client.makeRequest = (method, route, params, ok, fail) => {
        assert.strictEqual(route, "/launch");
        requests.push(succeeds ? ok : fail);
    };
    client.displayScreencast = (fullscreen, fit, ready) => {
        const expectFit = device === "desktop" && savedView === "fit";
        assert.strictEqual(fullscreen, !expectFit);
        assert.strictEqual(fit, expectFit);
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

async function checkRepeatedOpen() {
    const client = makeClient("desktop", () => 0);
    const attempts = [], outcomes = [];
    client.displayScreencast = (full, fit, ready, failed) => attempts.push({ ready, failed });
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
    client.document.body = {appendChild(video) { videos.push(video); }};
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
        querySelector() { return this; }, classList: { add() {} } };
    let modal = null, loadProfiles, finishConnect;
    client.localStorage = client.window.localStorage;
    client.localStorage.guystationConnectController = "0";
    client.document.createElement = () => node;
    client.document.querySelector = selector => selector === ".modal" ? modal : null;
    for( const fn of ["createFormTitle", "createInteractiveScreencast", "createMenu", "createInput", "createButton"] ) {
        client[fn] = () => node;
    }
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

(async () => {
    await checkMotionRestore();
    await checkRepeatedOpen();
    await checkInterruptedOpen(true);
    await checkInterruptedOpen(false);
    for( const fast of [true, false] ) {
        await checkGesture(fast, true);
        await checkGesture(fast, true, "fit");
        await checkGesture(fast, true, "fit", "touch");
        await checkGesture(fast, true, "fit", "kaios");
        await checkGesture(fast, true, "fullscreen");
        await checkGesture(fast, false);
    }
})().catch(err => { console.error(err); process.exitCode = 1; });
