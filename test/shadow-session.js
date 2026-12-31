"use strict";

const assert = require("assert");
const fs = require("fs-extra");
const path = require("path");
const vm = require("vm");
const os = require("os");
const {EventEmitter} = require("events");
const {promisify} = require("util");
const wait = promisify(setTimeout);
const {createShadowSession, conflict, shadowComputer} = require("../src/lib/shadow-session");
const {emulatorArguments, findLaunchRom} = require("../src/lib/game-files");

const token = "private-session-token-one";
const target = {system: "wii", game: "Game", parents: ["Folder"], token, extension: "Nunchuk"};
function connect(manager) {
    const requests = new EventEmitter();
    const events = [];
    manager.attach({on: requests.on.bind(requests), emit: (...args) => events.push(args)});
    let watched;
    function send(name, data, ack) {
        if (name === "shadow-watch") watched = data.token;
        if (name === "shadow-input" || name === "shadow-signal") data = {token: watched, ...data};
        return requests.emit(name, data, ack);
    }
    return {
        events, send,
        request: (name, data) => new Promise(resolve => send(name, data, resolve))
    };
}

function availableGame(manager, item, paused = true, playing = false) {
    const game = manager.games()[0];
    const {system, game: name, parents} = item;
    assert(game.sessionId && game.sessionId !== item.token);
    assert(game.quitId && game.quitId !== item.token && game.quitId !== game.sessionId);
    assert.deepStrictEqual(game, {system, game: name, parents, sessionId: game.sessionId, quitId: game.quitId,
        ready: true, playing, paused}, "advertise the game without publishing its owner token or profiles");
    return game;
}

async function sessions() {
    const workers = [], times = [], launches = [], locks = [], markers = [];
    const marker = {system: "wii", game: "Game", parents: ["Folder"]};
    let tv = "gba", busy = false, boot = true;
    const manager = createShadowSession({
        tvSystem: () => tv, busy: () => busy,
        resolve: async item => {
            if (item.game === "missing") throw new Error("No ROM");
            if (item.game === "pending") return new Promise(() => {});
            return item;
        },
        recordTime: async (...args) => times.push(args),
        onLocksChanged: update => locks.push(update),
        onGamesChanged: games => markers.push(games),
        recordLaunch: async item => launches.push(item),
        grace: 50, startup: 3000,
        worker: home => {
            const child = Object.assign(new EventEmitter(), {connected: true, home, messages: []});
            child.send = message => {
                child.messages.push(message);
                if (message.type === "launch" && boot) setImmediate(() => child.emit("message", {type: "ready"}));
                if (message.type === "quit") setImmediate(() => child.emit("exit", 0));
            };
            workers.push(child);
            return child;
        }
    });
    const first = connect(manager), other = connect(manager);
    const start = item => first.request("shadow-start", {...target, ...item});
    try {
        assert(conflict("wii", "ngc") && conflict("ngc", "wii"));
        assert(conflict("gba", "gba"));
        assert(!conflict("browser", "browser") && !conflict("media", "media"));
        assert(!conflict("gba", "snes"));
        assert((await start({parents: [".."]})).error);
        assert((await start({game: "a/b"})).error);
        assert((await start({system: "unknown"})).error);
        for (const system of ["dos", "pc"]) {
            assert(manager.supportedSystems.includes(system));
            assert(conflict(system, system) && !conflict(system, "snes"));
            tv = system;
            assert.match((await start({system})).error, /already running/);
        }
        assert(!conflict("dos", "pc"));
        tv = "gba";
        assert(manager.supportedSystems.includes("steam"));
        assert(conflict("steam", "steam") && !conflict("steam", "snes"));
        assert((await start({system: "gba"})).error);
        tv = "ngc";
        assert.match((await start()).error, /Dolphin/);
        tv = "gba";
        busy = true;
        assert.match((await start()).error, /busy/);
        busy = false;
        assert.match((await start({game: "missing"})).error, /No ROM/);
        assert(!manager.conflict("wii"));
        const ready = start();
        const [{quitId, sessionId}] = manager.games();
        assert(quitId && quitId !== token);
        assert.deepStrictEqual(markers[markers.length - 1],
            [{...marker, quitId, sessionId, ready: false, playing: false, paused: false}], "reserve before startup");
        assert.deepStrictEqual(markers[markers.length - 2], [], "failed launches release the slot");
        assert.deepStrictEqual(Object.keys(locks[locks.length - 1]).sort(), ["ngc", "wii"]);
        assert.deepStrictEqual(locks[locks.length - 1], manager.locks());
        assert(manager.conflict("ngc") && manager.conflict("wii") && !manager.conflict("gba"));
        assert(manager.protects("wii", "Folder"));
        assert(manager.protects("wii", "Game", ["Folder"]));
        assert(!manager.protects("wii", "Other", ["Folder"]));
        assert.match((await other.request("shadow-start", {...target, token: token + "2"})).error, /already running/);
        assert.match(manager.locks().wii, /Shadow Launch/);
        assert.deepStrictEqual(await ready, {ok: true, quitId});
        assert((await other.request("shadow-start", {token: quitId, resumeOnly: true})).error);
        assert((await other.request("shadow-rejoin", {token: quitId})).missing);
        assert((await other.request("shadow-quit", {quitId, next: target})).error, "only paused games can switch");
        assert.deepStrictEqual(markers[markers.length - 1], [availableGame(manager, target, false)]);
        const child = workers[0];
        assert.deepStrictEqual(child.messages[0].data, targetWithoutToken());
        const message = type => child.messages.filter(m => m.type === type);
        other.send("shadow-watch", {token});
        first.send("shadow-watch", {token: "wrong"});
        assert.strictEqual(launches.length, 0);
        first.send("shadow-watch", {token, waitForVideo: true});
        first.send("shadow-watch", {token, waitForVideo: true});
        first.send("shadow-input", {body: "too early"});
        first.send("shadow-playing", {token: "wrong"});
        other.send("shadow-playing", {token});
        assert.strictEqual(message("watch").length, 1);
        assert.strictEqual(message("input").length, 0);
        assert.strictEqual(message("play").length, 0);
        assert.strictEqual(launches.length, 0);
        first.send("shadow-playing", {token});
        first.send("shadow-playing", {token});
        assert.strictEqual(message("play").length, 1);
        first.send("shadow-input", {body: "pad"});
        other.send("shadow-input", {body: "stray input"});
        other.send("shadow-signal", {candidate: "stray signal"});
        first.send("shadow-signal", {candidate: "ice"});
        child.emit("message", {type: "signal", data: {description: "offer"}});
        assert.strictEqual(message("input").length, 1);
        assert.strictEqual(message("signal").length, 1);
        assert.strictEqual(other.events.length, 0);
        assert.strictEqual(first.events[0][0], "shadow-signal");
        first.send("shadow-home", {token});
        const available = availableGame(manager, target);
        assert.deepStrictEqual(markers[markers.length - 1], [available]);
        assert(markers[markers.length - 2][0].playing);
        assert(manager.locks().ngc && manager.locks().wii);
        first.send("shadow-input", {body: "paused"});
        assert.strictEqual(message("input").length, 1);
        assert.strictEqual(message("home").length, 1);
        assert.strictEqual(times.length, 1);
        assert.deepStrictEqual(times[0][0], targetWithoutToken());
        assert(times[0][2] >= times[0][1]);
        assert(manager.conflict("ngc"));
        first.send("disconnect");
        assert((await other.request("shadow-rejoin", {token: "wrong"})).missing);
        assert((await first.request("shadow-rejoin", {token})).ok);
        await wait(80);
        assert(manager.conflict("wii"));
        assert.strictEqual(message("play").length, 1);
        assert.strictEqual(launches.length, 1);
        assert((await start({resumeOnly: true})).ok);
        availableGame(manager, target, false);
        first.send("shadow-watch", {token});
        first.send("disconnect");
        availableGame(manager, target, false);
        assert.strictEqual(message("home").length, 2);
        assert((await other.request("shadow-start", {token, resumeOnly: true})).ok);
        other.send("shadow-watch", {token});
        assert.strictEqual(workers.length, 1);
        first.send("shadow-input", {body: "stale"});
        assert.strictEqual(message("input").length, 1);
        child.emit("message", {type: "home"});
        assert.strictEqual(other.events[0][0], "shadow-home");
        const paused = availableGame(manager, target);
        assert.notStrictEqual(paused.sessionId, available.sessionId, "each release gets a fresh identifier");
        assert.strictEqual(times.length, 3);
        assert.strictEqual(launches.length, 3);
        assert((await first.request("shadow-quit", {token: "wrong"})).missing);
        assert((await other.request("shadow-quit", {token})).ok);
        assert.deepStrictEqual(markers[markers.length - 1], []);
        assert.deepStrictEqual(manager.games(), []);
        assert.deepStrictEqual(locks[locks.length - 1], {});
        assert(!(await fs.pathExists(child.home)));
        assert(!manager.conflict("ngc"));
        assert((await start({resumeOnly: true})).missing);
        assert((await start({system: "snes"})).ok);
        first.send("shadow-watch", {token, waitForVideo: true});
        first.send("shadow-home", {token});
        first.send("shadow-playing", {token});
        assert.strictEqual(times.length, 3);
        assert.strictEqual(launches.length, 3);
        first.send("shadow-watch", {token, waitForVideo: true});
        first.send("disconnect");
        for (let i = 0; manager.conflict("snes") && i < 100; i++) await wait(10);
        assert(!manager.conflict("snes"));
        assert.deepStrictEqual(markers[markers.length - 1], [], "disconnect timeout removes the marker");
        assert((await first.request("shadow-rejoin", {token})).missing);
        assert.strictEqual(workers[1].messages.slice(-1)[0].type, "quit");
        const pending = start({game: "pending"});
        assert((await other.request("shadow-quit", {quitId: manager.games()[0].quitId})).ok, "quit even before the worker starts");
        assert((await pending).error);
        boot = false;
        const cancelled = start();
        while (workers.length < 3) await wait(1);
        assert((await other.request("shadow-quit", {quitId})).missing, "a stale quit cannot end another launch of the same game");
        await first.request("shadow-quit", {token});
        assert((await cancelled).error);
        assert(!manager.conflict("wii"));

        // A page reload while the emulator boots can rejoin the pending
        // session. The replacement menu owns it, without advancing gameplay.
        const loading = start();
        while (workers.length < 4) await wait(1);
        first.send("disconnect");
        const restored = other.request("shadow-rejoin", {token});
        workers[3].emit("message", {type: "ready"});
        assert((await loading).ok && (await restored).ok);
        assert(manager.games()[0].paused, "the refreshed menu can keep or replace a game that was still starting");
        await wait(80);
        assert(manager.running());
        assert.deepStrictEqual(workers[3].messages.map(message => message.type), ["launch"]);
        assert((await other.request("shadow-start", {token, resumeOnly: true})).ok);
        other.send("shadow-watch", {token});
        assert(workers[3].messages.some(message => message.type === "play"));
        workers[3].emit("exit", null, "SIGKILL");
        await manager.shutdown();
        assert.deepStrictEqual(manager.locks(), {});
        assert.deepStrictEqual(markers[markers.length - 1], [], "worker exit removes the marker");
        assert(other.events.some(([name, result]) => name === "shadow-ended" && result && /unexpectedly/.test(result.error)));
    } finally {
        await manager.shutdown();
    }
}

function targetWithoutToken() {
    const {token, ...item} = target;
    return item;
}

async function multiplayer() {
    const workers = [], launches = [], times = [];
    const portProfiles = [{A: "key(70)"}, {A: "button(1)-057e-0330"}];
    const manager = createShadowSession({
        tvSystem: () => "gba", busy: () => false, resolve: async item => {
            if (!item.profileNames) return item;
            assert.deepStrictEqual(item.profileNames, ["First", "Second", null, null].slice(0, manager.playerCounts[item.system] || 1));
            return {...item, controllerProfiles: portProfiles};
        },
        recordLaunch: async item => launches.push(item), recordTime: async item => times.push(item),
        guestTimeout: 100,
        worker() {
            const child = Object.assign(new EventEmitter(), {connected: true, messages: []});
            child.send = message => {
                child.messages.push(message);
                if (message.type === "launch") setImmediate(() => child.emit("message", {type: "ready"}));
                if (message.type === "quit") setImmediate(() => child.emit("exit", 0));
            };
            workers.push(child);
            return child;
        }
    });
    const owner = connect(manager), two = connect(manager), three = connect(manager), four = connect(manager), five = connect(manager);
    const join = (client, n, options) => client.request("shadow-start", {...target, join: true, token: token + n, ...options});
    function watch(client, n) {
        client.send("shadow-watch", {token: token + n, waitForVideo: true});
        client.send("shadow-playing", {token: token + n});
    }
    const packet = (controllerNum, code = 0x130) => ({
        path: "/screencast/gamepad", body: {controllerNum, event: {code, type: 1, value: 1}}
    });
    try {
        assert.strictEqual(manager.playerCounts.wii, 4);
        assert((await join(two, 2)).missing);
        assert(!manager.running());
        const start = await owner.request("shadow-start", {...target,
            profileNames: ["First", "Second", {A: "key(67)"}, null, "Fifth"], padProfile: {A: "key(67)"}});
        const {quitId} = manager.games()[0];
        assert.deepStrictEqual(start, {ok: true, quitId, padProfile: portProfiles[0]});
        owner.send("shadow-watch", {token, waitForVideo: true});
        assert((await join(two, 2)).missing, "no guests before the first frame");
        owner.send("shadow-playing", {token});
        for (const change of [{game: "Other"}, {parents: []}, {system: "snes"}, {token}, {token: "short"}]) {
            assert((await join(two, 2, change)).error);
        }
        assert((await join(owner, 2)).error);
        const child = workers[0];
        const sent = type => child.messages.filter(m => m.type === type).map(m => m.data);
        const second = await join(two, 2, {previousPlayer: 3, player: 3});
        const {sessionId} = second;
        assert(sessionId && sessionId !== token);
        assert.deepStrictEqual(second, {ok: true, player: 1, sessionId, quitId, padProfile: portProfiles[1]});
        assert.deepStrictEqual(await join(two, 2), second);
        assert((await join(two, 3)).error, "one joined stream per device");
        assert((await join(three, 2)).error, "an active guest token cannot occupy multiple slots");
        assert.strictEqual((await join(three, 3)).player, 2);
        assert.strictEqual((await join(four, 4)).player, 3);
        assert((await join(five, 5)).error);
        assert.strictEqual(workers.length, 1);
        assert.strictEqual(launches.length, 1);
        availableGame(manager, target, false, true);

        two.send("shadow-watch", {token});
        two.send("shadow-playing", {token: token + 2});
        two.send("shadow-signal", {candidate: "early"});
        two.send("shadow-input", packet(0));
        assert.strictEqual(sent("watch").length, 1);
        assert.strictEqual(sent("signal").length, 0);
        two.send("shadow-watch", {token: token + 2});
        two.send("shadow-input", packet(0));
        watch(two, 2);
        watch(three, 3);
        watch(four, 4);
        assert.deepStrictEqual(sent("watch").map(data => data.player), [undefined, 1, 2, 3]);
        assert.strictEqual(sent("play").length, 1);
        assert.strictEqual(sent("input").length, 0);
        const {player, generation} = sent("watch")[1];
        assert(generation);
        const peer = {player, generation};
        owner.send("shadow-signal", {...peer, candidate: "owner"});
        two.send("shadow-signal", {player: 0, generation: 22, description: "answer"});
        assert.deepStrictEqual(sent("signal"), [{candidate: "owner"}, {...peer, description: "answer"}]);
        child.emit("message", {type: "signal", data: {...peer, description: "offer"}});
        assert.deepStrictEqual(two.events, [["shadow-signal", {description: "offer"}, quitId]]);
        assert(!owner.events.length && !three.events.length);

        const status = {shadow: true, available: true, generation: "this-game", active: false, label: "1×"};
        child.emit("message", {type: "speed", data: status});
        assert.deepStrictEqual(owner.events.pop(), ["screencast-speed", status, quitId]);
        assert.strictEqual(two.events.length, 1);
        const speed = {path: "/screencast/speed", body: {generation: "this-game", key: "Escape"}};
        two.send("shadow-input", speed);
        owner.send("shadow-input", {...speed, body: {generation: "previous"}});
        assert.deepStrictEqual(sent("speed"), []);
        owner.send("shadow-input", speed);
        assert.deepStrictEqual(sent("speed"), ["this-game"]);

        // The same device must never become owner, even if it sends the
        // owner's token in a second request while joined as a guest.
        assert((await two.request("shadow-start", target)).error);
        assert((await two.request("shadow-rejoin", {token})).missing);
        assert((await two.request("shadow-quit", {token})).missing);
        assert((await two.request("shadow-quit", {token: token + 2})).missing);
        two.send("shadow-home", {token});
        two.send("shadow-input", packet(0, 0x13c));
        two.send("shadow-input", packet(0, "316"));
        two.send("shadow-input", packet(0, 187));
        two.send("shadow-input", {path: "/screencast/buttons", body: {buttons: [27, 187], down: true}});
        await two.request("shadow-input", {path: "/screencast/pointer", body: {button: "left", down: true}});
        assert.strictEqual(sent("input").length, 0);
        // Preserve the viewer's physical mapping flag while assigning the
        // correct port. Ignore non-boolean values and client-supplied profiles.
        const mapped = packet(0);
        Object.assign(mapped.body, {profileMapped: true, padProfile: {A: "key(42)"}});
        owner.send("shadow-input", mapped);
        const unmapped = packet(0);
        unmapped.body.profileMapped = "false";
        two.send("shadow-input", unmapped);
        for (const guest of [three, four]) guest.send("shadow-input", packet(0));
        const expected = packet(0);
        expected.body.profileMapped = true;
        assert.deepStrictEqual(sent("input"), [expected, packet(1), packet(2), packet(3)]);

        const keyboard = (controllerNum, buttons) => ({path: "/screencast/buttons", body: {controllerNum, buttons, down: true}});
        owner.send("shadow-input", keyboard(3, [37]));
        two.send("shadow-input", keyboard(0, [37, "88", 27, 187]));
        assert.deepStrictEqual(sent("input").slice(4), [keyboard(0, [37]), keyboard(1, [37])]);
        two.send("shadow-home", {token: token + 2});
        two.send("shadow-input", packet(0));
        two.send("shadow-input", keyboard(0, [37]));
        assert.strictEqual(sent("input").length, 6);
        assert.deepStrictEqual(sent("unwatch"), [peer]);
        three.send("disconnect");
        const resume = {resumeOnly: true, sessionId, previousPlayer: 2};
        assert((await join(three, 3, {...resume, sessionId: "old"})).missing);
        assert.strictEqual((await join(three, 3, resume)).player, 2, "reconnect keeps the original pad when available");
        watch(three, 3);
        assert.strictEqual((await join(five, 5, resume)).player, 1, "otherwise use the next free pad");
        watch(five, 5);
        const replacement = sent("watch").slice(-1)[0];
        assert.notStrictEqual(replacement.generation, generation);
        child.emit("message", {type: "signal", data: {...peer, description: "stale"}});
        child.emit("message", {type: "peer-error", data: {...peer, error: "stale"}});
        assert(!five.events.length);
        child.emit("message", {type: "peer-error", data: {...replacement, error: "failed"}});
        assert.deepStrictEqual(five.events, [["shadow-ended", {error: "failed"}, quitId]]);
        assert(!owner.events.length && !times.length && !sent("home").length && !sent("quit").length);

        // An abandoned join and a missing first frame both free their pad.
        assert.strictEqual((await join(two, 2)).player, 1);
        four.send("disconnect");
        assert.strictEqual((await join(four, 4)).player, 3);
        four.send("shadow-watch", {token: token + 4});
        await wait(130);
        assert.match(two.events.slice(-1)[0][1].error, /timed out/);
        assert.match(four.events.slice(-1)[0][1].error, /timed out/);
        assert(!three.events.length);
        assert.strictEqual((await join(two, 2)).player, 1);
        watch(two, 2);
        owner.send("shadow-home", {token});
        const available = availableGame(manager, target);
        assert.deepStrictEqual(three.events, [["shadow-ended", {}, quitId]]);
        assert.deepStrictEqual(two.events.slice(-1)[0], ["shadow-ended", {}, quitId]);
        assert.strictEqual(times.length, 1);
        assert((await join(four, 4)).missing);
        owner.send("shadow-watch", {token});
        availableGame(manager, target, false, true);
        assert((await join(four, 4)).ok);
        watch(four, 4);
        owner.send("disconnect");
        assert.deepStrictEqual(four.events.slice(-1)[0], ["shadow-ended", {}, quitId]);
        assert.deepStrictEqual(await owner.request("shadow-start", {token, resumeOnly: true, profileNames: ["Changed"]}), start);
        owner.send("shadow-watch", {token});
        assert((await join(five, 5)).ok);
        watch(five, 5);
        owner.send("shadow-home", {token});
        assert.deepStrictEqual(five.events.slice(-1)[0], ["shadow-ended", {}, quitId]);
        const released = availableGame(manager, target);
        const request = {...target, claim: true, resumeOnly: true, sessionId: released.sessionId,
            token: token + "-takeover", profileNames: ["Changed"]};
        assert((await five.request("shadow-start", {...request, sessionId: available.sessionId})).error,
            "a delayed claim cannot take a later pause of the same game");
        assert.deepStrictEqual(await five.request("shadow-start", request), start,
            "the next viewer gets the original Player 1 profile, even if they were previously a guest");
        assert.strictEqual(workers.length, 1);
        assert.strictEqual(sent("launch").length, 1);
        assert(owner.events.some(([name]) => name === "shadow-ended"), "clear the former owner's saved session");
        assert((await owner.request("shadow-rejoin", {token})).missing);
        assert((await owner.request("shadow-quit", {token})).missing);
        assert((await owner.request("shadow-start", {token, resumeOnly: true})).missing);
        watch(five, "-takeover");
        owner.send("shadow-home", {token});
        assert((await join(three, 3, resume)).missing, "pre-handoff guest reconnects cannot reclaim an old slot");
        assert.strictEqual((await join(two, 2)).player, 1, "Player 2 is free again");
        watch(two, 2);
        const count = sent("input").length;
        owner.send("shadow-input", packet(0));
        five.send("shadow-input", packet(0));
        two.send("shadow-input", packet(0));
        assert.deepStrictEqual(sent("input").slice(count), [packet(0), packet(1)]);
        assert((await two.request("shadow-quit", {quitId: manager.games()[0].quitId})).ok, "a guest can quit for everyone");
        assert.strictEqual(five.events.slice(-1)[0][0], "shadow-ended");
        assert.strictEqual(two.events.slice(-1)[0][0], "shadow-ended");
        assert((await owner.request("shadow-start", target)).ok);
        owner.send("shadow-watch", {token});
        assert((await join(three, 3, resume)).missing, "an old reconnect must not join a new playthrough");
        const rejoined = await join(three, 3);
        assert(rejoined.ok);
        watch(three, 3);
        // A reconnect can beat the old connection's disconnect event.
        const fresh = connect(manager);
        assert.deepStrictEqual(await join(fresh, 3, {...resume, sessionId: rejoined.sessionId, previousPlayer: 1}), rejoined);
        watch(fresh, 3);
        three.send("shadow-input", packet(0));
        three.send("disconnect");
        fresh.send("shadow-input", packet(0));
        assert.deepStrictEqual(workers[1].messages.filter(m => m.type === "input").map(m => m.data), [packet(1)]);
        workers[1].emit("exit", 1);
        await manager.shutdown();
        assert.match(fresh.events.slice(-1)[0][1].error, /unexpectedly/);

        for (const system of ["ps1", "nds"]) {
            assert((await owner.request("shadow-start", {...target, system})).ok);
            owner.send("shadow-watch", {token});
            assert.strictEqual(!!(await join(two, 2, {system})).ok, system === "ps1");
            assert((await join(three, 3, {system})).error);
            assert((await owner.request("shadow-quit", {token})).ok);
        }
        await singlePlayerHandoff(manager, workers);
        await sharedControllers(manager, workers, portProfiles);
    } finally {
        await manager.shutdown();
    }
}

async function sharedControllers(manager, workers, profiles) {
    const host = connect(manager), guest = connect(manager), third = connect(manager);
    const guestToken = token + "-guest", thirdToken = token + "-third";
    const start = (numControllers, system = "wii") => host.request("shadow-start", {
        ...target, system, numControllers, profileNames: ["First", "Second", null, null]
    });
    const join = (client, key, numControllers, extra) => client.request("shadow-start", {
        ...target, token: key, join: true, numControllers, ...extra
    });
    function watch(client, key) {
        client.send("shadow-watch", {token: key});
        client.send("shadow-playing", {token: key});
    }
    const expand = (client, key, numControllers) => client.request("shadow-controllers", {token: key, numControllers});
    const pad = (client, controllerNum, code = 0x130) => client.send("shadow-input", {
        path: "/screencast/gamepad", body: {controllerNum, event: {type: 1, code, value: 1}}
    });
    for (const invalid of [null, -1, 5, 1.5, "2"]) {
        assert((await start(invalid)).error);
        assert(!manager.running());
    }
    const launched = await start(2);
    assert.deepStrictEqual(launched.players, [0, 1]);
    assert.deepStrictEqual(launched.padProfiles, profiles);
    const messages = workers[workers.length - 1].messages;
    const sent = type => messages.filter(m => m.type === type).map(m => m.data);
    const ports = () => sent("input").map(data => data.body.controllerNum);
    watch(host, token);
    const remote = await join(guest, guestToken, 1);
    assert.deepStrictEqual(remote.players, [2]);
    assert.strictEqual(remote.player, 2);
    assert.deepStrictEqual(remote.padProfiles, [null]);
    watch(guest, guestToken);
    assert.deepStrictEqual(sent("watch")[0].players, [0, 1]);
    pad(host, 0);
    pad(host, 1);
    pad(guest, 0);
    for (const invalid of [null, -1, 1.5, "0", 2, 4]) {
        pad(host, invalid);
        pad(guest, invalid);
    }
    pad(guest, 1);
    assert.deepStrictEqual(ports(), [0, 1, 2], "local slots cannot target unallocated players");
    assert((await expand(guest, token, 4)).missing, "a guest cannot expand the host's controllers");
    assert((await expand(guest, guestToken, 5)).error);
    const grew = await expand(guest, guestToken, 4);
    assert.deepStrictEqual(grew.players, [2, 3]);
    assert.deepStrictEqual(await expand(guest, guestToken, 4), grew, "retries are idempotent");
    assert.deepStrictEqual((await expand(host, token, 4)).players, [0, 1], "no other viewer can be displaced");
    assert((await join(third, thirdToken, 1)).error);
    pad(guest, 1);
    pad(guest, 1, 0x13c);
    assert.deepStrictEqual(ports(), [0, 1, 2, 3]);
    assert.deepStrictEqual(sent("controllers"), [{player: 2, generation: sent("watch")[1].generation, players: [2, 3]}]);
    guest.send("shadow-home", {token: guestToken});
    assert((await expand(guest, guestToken, 2)).missing);
    assert.deepStrictEqual((await join(third, thirdToken, 4)).players, [2, 3], "leave releases all local slots together");
    watch(third, thirdToken);
    assert.deepStrictEqual(sent("watch")[2].players, [2, 3]);
    assert.strictEqual(sent("watch").length, 3, "two gamepads share a single video stream");
    host.send("shadow-home", {token});

    // Auto at zero reserves a keyboard/touch player. Start with P1, P2 and
    // P3 on three screens. An extra gamepad on the second screen gets P4.
    const release = manager.games()[0];
    const newToken = token + "-new";
    const resumed = await host.request("shadow-start", {...target, token: newToken, sessionId: release.sessionId,
        claim: true, resumeOnly: true, numControllers: 0});
    assert.deepStrictEqual(resumed.players, [0]);
    watch(host, newToken);
    const second = await join(guest, guestToken, 0);
    assert.deepStrictEqual(second.players, [1]);
    watch(guest, guestToken);
    assert.deepStrictEqual((await join(third, thirdToken, 1)).players, [2]);
    watch(third, thirdToken);
    const extras = await expand(guest, guestToken, 2);
    assert.deepStrictEqual(extras.players, [1, 3]);
    assert.deepStrictEqual(extras.padProfiles, [profiles[1], null]);
    third.send("disconnect");
    guest.send("disconnect");
    const rejoined = connect(manager);
    const restored = await join(rejoined, guestToken, 2, {resumeOnly: true, sessionId: second.sessionId, previousPlayers: extras.players});
    assert.deepStrictEqual(restored.players, [1, 3], "reconnect restores the same two ports across a gap");
    watch(rejoined, guestToken);
    assert.deepStrictEqual((await expand(host, newToken, 4)).players, [0, 2], "the owner can fill the remaining gap");
    assert.deepStrictEqual(sent("controllers").slice(-1), [{players: [0, 2]}]);
    pad(host, 1);
    pad(rejoined, 1);
    pad(guest, 0);
    pad(guest, 1);
    pad(rejoined, 0);
    assert.deepStrictEqual(ports().slice(4), [2, 3, 1]);
    rejoined.send("disconnect");
    const displaced = await join(guest, guestToken, 2, {resumeOnly: true, sessionId: second.sessionId, previousPlayers: [2, 1]});
    assert.deepStrictEqual(displaced.players, [3, 1], "a displaced first pad cannot take the second pad's prior port");
    guest.send("disconnect");
    const clean = await join(third, thirdToken, 4, {resumeOnly: true, sessionId: second.sessionId, previousPlayers: [0, 0, -1, 2]});
    assert.deepStrictEqual(clean.players, [1, 3], "reconnect hints cannot steal, invent or duplicate ports");
    assert((await host.request("shadow-quit", {token: newToken})).ok);

    for (const [system, expected] of [["wii", [0, 1, 2, 3]], ["ps1", [0, 1]], ["nds", [0]]]) {
        const result = await start(4, system);
        assert.deepStrictEqual(result.players, expected);
        assert.deepStrictEqual(result.padProfiles, expected.map(index => profiles[index] || null));
        assert((await host.request("shadow-quit", {token})).ok);
    }
}

async function singlePlayerHandoff(manager, workers) {
    const owner = connect(manager), phone = connect(manager), pi = connect(manager);
    const game = {system: "nds", game: "Solo", parents: ["Favorites"]};
    const count = workers.length;
    const claim = {token: token + "-phone", ...game, claim: true, resumeOnly: true};
    assert((await phone.request("shadow-start", {...claim, resumeOnly: false})).error);
    assert(!manager.running(), "a stale claim must never launch the game from scratch");
    assert((await owner.request("shadow-start", {...game, token})).ok);
    owner.send("shadow-watch", {token, waitForVideo: true});
    owner.send("shadow-home", {token, interrupted: true});
    availableGame(manager, game, false);
    assert((await owner.request("shadow-start", {token, resumeOnly: true})).ok);
    owner.send("shadow-watch", {token});
    owner.send("shadow-home", {token});
    const available = availableGame(manager, game);
    claim.sessionId = available.sessionId;
    for (const change of [{system: "wii"}, {parents: []}, {game: "Other"}, {sessionId: undefined}, {sessionId: "stale"},
        {token: available.sessionId}, {resumeOnly: false}, {join: true}]) {
        assert((await phone.request("shadow-start", {...claim, ...change})).error);
    }
    assert.deepStrictEqual(manager.games()[0], available, "invalid claims leave the game available");
    // Both requests arrive before the first viewer has received its reply.
    const [winner, second] = await Promise.all([
        phone.request("shadow-start", claim),
        pi.request("shadow-start", {...claim, token: token + "-pi"})
    ]);
    assert(winner.ok && second.error);
    availableGame(manager, game, false);
    phone.send("shadow-home", {token: claim.token});
    const next = availableGame(manager, game);
    assert.notStrictEqual(next.sessionId, available.sessionId, "closing a claimed viewer before watch can release it again");
    const finalClaim = {...claim, token: token + "-pi", sessionId: next.sessionId};
    assert((await pi.request("shadow-start", finalClaim)).ok);
    pi.send("shadow-watch", {token: finalClaim.token});
    pi.send("disconnect");
    availableGame(manager, game, false);
    assert((await phone.request("shadow-start", {...claim, sessionId: next.sessionId})).error,
        "a stale claim cannot take over after a disconnect");
    const reconnect = connect(manager);
    assert((await reconnect.request("shadow-start", {token: finalClaim.token, resumeOnly: true})).ok);
    reconnect.send("shadow-watch", {token: finalClaim.token});
    assert.strictEqual(workers.length, count + 1);
    assert.deepStrictEqual(workers[count].messages.map(message => message.type),
        ["launch", "watch", "home", "watch", "play", "home", "watch", "play", "home", "watch", "play"]);
    reconnect.send("disconnect");
    const refreshed = connect(manager);
    assert((await refreshed.request("shadow-quit", {quitId: manager.games()[0].quitId})).ok,
        "a refreshed page without the owner token can quit during the reconnect window");
    assert.deepStrictEqual(manager.games(), []);
    assert((await phone.request("shadow-start", claim)).error);
    assert(!manager.running());
}

async function playerOwnership() {
    const alice = {playerDevice: "tablet", playerId: "alice"};
    const bob = {playerDevice: "phone", playerId: "bob"};
    const stale = {...bob, playerId: "alice"};
    const resolutions = [], specs = [], launches = [], times = [];
    const selected = {tablet: "alice", phone: "bob", restricted: "child"};
    let finishAuthorization;
    async function authorize(request, system) {
        if (request.delay) await new Promise(done => { finishAuthorization = done; });
        const id = selected[request.playerDevice];
        if (!id || (request.playerId && request.playerId !== id)) throw new Error("Stale device");
        if (id === "child" && system === "wii") throw new Error("Blocked system");
        return id;
    }
    const manager = createShadowSession({
        tvSystem: () => "gba", busy: () => false, authorize,
        async resolve(item) {
            resolutions.push({...item});
            item.playerId = await authorize(item, item.system);
            if (item.game === "Changed") selected.phone = "alice";
            return {...item};
        },
        recordLaunch: async item => launches.push({...item}),
        recordTime: async item => times.push({...item}),
        worker() {
            const child = Object.assign(new EventEmitter(), {connected: true});
            child.send = ({type, data}) => {
                if (type === "launch") {
                    specs.push(data);
                    setImmediate(() => child.emit("message", {type: "ready"}));
                }
                if (type === "quit") setImmediate(() => child.emit("exit", 0));
            };
            return child;
        }
    });
    const owner = connect(manager), guest = connect(manager), other = connect(manager);
    const second = {...target, ...bob, token: token + "-bob"};
    const restricted = {playerDevice: "restricted", playerId: "child"};
    try {
        assert.match((await owner.request("shadow-start", {...target, ...stale})).error, /Stale device/);
        assert((await owner.request("shadow-start", {...target, playerDevice: alice.playerDevice})).ok);
        assert.deepStrictEqual(specs, [targetWithoutToken()], "the worker receives no player or device identifiers");
        owner.send("shadow-watch", {token});
        assert.match((await guest.request("shadow-start", {...second, ...stale, join: true})).error, /Stale device/);
        assert.match((await guest.request("shadow-start", {...second, ...restricted, join: true})).error, /Blocked/);
        assert.strictEqual((await guest.request("shadow-start", {...second, join: true})).player, 1);
        owner.send("shadow-home", {token});
        owner.send("disconnect");
        const offer = availableGame(manager, target);
        assert.match((await other.request("shadow-rejoin", {token, ...stale})).error, /Stale device/);
        assert((await owner.request("shadow-rejoin", {token, ...alice})).ok);
        assert.match((await other.request("shadow-start", {token, ...restricted, system: "gba", resumeOnly: true})).error, /Blocked/);
        const claim = {...second, sessionId: offer.sessionId, claim: true, resumeOnly: true};
        assert.match((await guest.request("shadow-start", {...claim, ...restricted})).error, /Blocked/);
        assert.deepStrictEqual(manager.games()[0], offer);
        const cancelled = other.request("shadow-start", {...claim, delay: true});
        other.send("shadow-home", {token: claim.token});
        finishAuthorization();
        assert((await cancelled).missing, "a cancelled takeover must not acquire the game after authorization");
        assert.deepStrictEqual(manager.games()[0], offer);
        const racing = other.request("shadow-start", {...claim, ...alice, delay: true, token: token + "-late"});
        assert((await guest.request("shadow-start", claim)).ok);
        finishAuthorization();
        assert((await racing).missing, "a delayed authorization cannot displace the new viewer");
        guest.send("shadow-watch", {token: second.token});
        guest.send("shadow-home", {token: second.token});
        assert((await guest.request("shadow-start", {...second, resumeOnly: true})).ok);
        guest.send("shadow-watch", {token: second.token});
        guest.send("shadow-home", {token: second.token});
        assert.strictEqual(resolutions.length, 2, "resuming and joining never resolve a different save");
        const next = {...second, game: "Other", token: token + "-other"};
        const replace = next => guest.request("shadow-quit", {token: second.token, next});
        assert.match((await replace({...next, ...stale})).error, /Stale device/);
        assert.match((await replace({...next, game: "Changed", playerId: undefined})).error, /Stale device/,
            "a player switch during preflight must leave the old game running");
        selected.phone = "bob";
        assert(manager.running());
        assert((await replace(next)).ok);
        assert((await guest.request("shadow-start", next)).ok);
        const replacement = {...targetWithoutToken(), game: next.game};
        assert.deepStrictEqual(resolutions.slice(-2), [
            {system: next.system, game: next.game, parents: next.parents, ...bob}, {...replacement, ...bob}
        ], "both replacement preflight and startup use the requesting device");
        guest.send("shadow-watch", {token: next.token});
        assert((await guest.request("shadow-quit", {token: next.token})).ok);
        const original = {...targetWithoutToken(), playerId: alice.playerId};
        assert.deepStrictEqual(launches, [original, original, original, {...replacement, playerId: bob.playerId}]);
        assert.deepStrictEqual(times, launches, "Home and Quit record time against the original save owner");
    } finally {
        await manager.shutdown();
    }
}

async function switchGames() {
    const next = {token: token + "-next", system: "ngc", game: "Other", parents: []};
    const workers = [], markers = [], launches = [];
    let tv = "gba", busy = false, holdCheck = false, finishCheck, holdExit = false;
    const manager = createShadowSession({
        tvSystem: () => tv, busy: () => busy,
        async resolve(item) {
            if (item.game === "Missing") throw new Error("No ROM");
            if (holdCheck) await new Promise(resolve => { finishCheck = resolve; });
            return item;
        },
        recordLaunch: async item => launches.push(item), recordTime: async () => {},
        onGamesChanged: games => markers.push(games),
        worker() {
            const child = Object.assign(new EventEmitter(), {connected: true, messages: []});
            child.send = ({type}) => {
                child.messages.push(type);
                if (type === "launch") setImmediate(() => child.emit("message", {type: "ready"}));
                if (type === "quit" && !holdExit) setImmediate(() => child.emit("exit", 0));
            };
            workers.push(child);
            return child;
        }
    });
    const first = connect(manager), other = connect(manager);
    const replace = (client, item = next) => client.request("shadow-quit", {token, next: item});
    async function duringCheck(change, item = next) {
        holdCheck = true;
        finishCheck = null;
        const result = replace(first, item);
        await new Promise(resolve => setImmediate(resolve));
        assert(finishCheck, "check the requested game before closing the previous one");
        await change();
        holdCheck = false;
        finishCheck();
        assert((await result).error, "a stale preflight must not stop the game");
    }
    try {
        assert((await first.request("shadow-start", target)).ok);
        first.send("shadow-watch", {token});
        assert((await replace(first)).error, "only a paused game can be replaced");
        const playing = manager.games()[0];
        first.send("shadow-home", {token});
        const original = availableGame(manager, target);
        assert((await first.request("shadow-quit", {token: next.token, next})).error);
        assert((await replace(other)).error, "a different socket cannot replace the owner's game");
        for (const invalid of [{parents: [".."]}, {game: "Missing"}, {system: "unknown"}, {system: tv}]) {
            assert((await replace(first, {...next, ...invalid})).error);
        }
        busy = true;
        assert((await replace(first)).error);
        busy = false;
        await duringCheck(() => { tv = "nes"; }, {...next, system: "nes"});
        tv = "gba";
        await duringCheck(() => { busy = true; });
        busy = false;
        await duringCheck(async () => {
            first.send("disconnect");
            assert((await other.request("shadow-rejoin", {token})).ok);
        });
        assert.deepStrictEqual(manager.games()[0], original);
        assert.deepStrictEqual(workers[0].messages, ["launch", "watch", "play", "home"]);
        assert.deepStrictEqual(markers.slice(-2), [[playing], [original]]);
        assert.deepStrictEqual(launches, [targetWithoutToken()]);

        // Switching from Wii to GameCube is safe once the old Dolphin exits.
        holdExit = true;
        let acknowledged = false;
        const stopped = replace(other).then(reply => { acknowledged = true; return reply; });
        await new Promise(resolve => setImmediate(resolve));
        assert.strictEqual(acknowledged, false);
        assert.strictEqual(workers.length, 1);
        assert.strictEqual(workers[0].messages.slice(-1)[0], "quit");
        assert(manager.conflict("ngc"));
        assert.deepStrictEqual(manager.games()[0], {...original, ready: false});
        workers[0].emit("exit", 0);
        holdExit = false;
        assert((await stopped).ok);
        assert(!manager.running());
        assert((await other.request("shadow-start", next)).ok);
        const replacement = availableGame(manager, next, false);
        assert.deepStrictEqual(markers.slice(-3), [[], [{...replacement, ready: false}], [replacement]]);
        assert.deepStrictEqual(workers[1].messages, ["launch"]);
        assert((await first.request("shadow-quit", {token})).missing);
        assert.deepStrictEqual(manager.games()[0], replacement);
        assert((await other.request("shadow-quit", {token: next.token})).ok);
    } finally {
        if (holdExit && workers[0].messages.includes("quit")) workers[0].emit("exit", 0);
        holdExit = false;
        await manager.shutdown();
    }
}

async function concurrentGames() {
    const workers = [], updates = [], locks = [], records = [];
    const wine = await fs.mkdtemp(path.join(os.tmpdir(), "shadow-wine-"));
    const prefix = path.join(wine, ".wine");
    let finishCheck;
    function worker(home) {
        const child = Object.assign(new EventEmitter(), {connected: true, home, messages: []});
        child.send = message => {
            child.messages.push(message);
            if (message.type === "launch") setImmediate(() => child.emit("message", {type: "ready"}));
            if (message.type === "quit") setImmediate(() => child.emit("exit", 0));
        };
        child.sent = type => child.messages.filter(m => m.type === type).map(m => m.data);
        workers.push(child);
        return child;
    }
    const manager = createShadowSession({
        tvSystem: () => "snes", busy: () => false, worker, browserWorker: worker, grace: 30,
        async resolve(item) {
            if (item.game === "Replacement") await new Promise(resolve => { finishCheck = resolve; });
            if (item.system === "pc") return {...item, wine: {prefix}};
            return item;
        },
        recordLaunch: async () => {}, recordTime: async item => records.push(item.game),
        onGamesChanged: games => updates.push(games), onLocksChanged: names => locks.push(names)
    });
    const a = connect(manager), b = connect(manager), c = connect(manager), guest = connect(manager);
    let serial = 0;
    const game = (system, game, folder = "Folder") => ({system, game, parents: [folder], token: token + ++serial});
    const wii = game("wii", "Party"), gba = game("gba", "Solo");
    const web = game("browser", "Show"), movie = game("media", "Movie");
    const start = (client, item) => client.request("shadow-start", item);
    const watch = (client, item) => client.send("shadow-watch", {token: item.token});
    const home = (client, item) => client.send("shadow-home", {token: item.token});
    const marker = id => manager.games().find(item => item.quitId === id);
    const takeover = (item, status) => ({...item, token: token + ++serial, claim: true, resumeOnly: true, sessionId: status.sessionId});
    const quitAll = quitIds => guest.request("shadow-quit-all", {quitIds});
    const pointer = {path: "/screencast/pointer", body: {xPercent: .6, yPercent: .5}};
    try {
        const starts = [start(a, wii), start(b, gba)];
        assert.deepStrictEqual(manager.games().map(game => game.ready), [false, false]);
        assert.deepStrictEqual(Object.keys(manager.locks()).sort(), ["gba", "ngc", "wii"]);
        assert.match((await start(c, game("ngc", "Other"))).error, /Dolphin/);
        assert((await start(c, game("snes", "TV"))).error);
        const [{quitId: party}, {quitId: solo}] = await Promise.all(starts);
        assert(party && solo && party !== solo);
        const first = workers.find(child => child.sent("launch")[0].system === "wii");
        const second = workers.find(child => child.sent("launch")[0].system === "gba");
        assert.notStrictEqual(first.home, second.home);
        watch(a, wii);
        watch(b, gba);
        assert(manager.games().every(item => item.ready && item.playing && !item.paused));
        assert((await start(a, web)).error, "only one simultaneous stream per device");
        assert((await start(a, takeover(gba, marker(solo)))).error);
        a.send("shadow-input", pointer);
        b.send("shadow-signal", {candidate: "b"});
        assert.deepStrictEqual(first.sent("input"), [pointer]);
        assert.deepStrictEqual(second.sent("input"), []);
        assert.deepStrictEqual(first.sent("signal"), []);
        assert.deepStrictEqual(second.sent("signal"), [{candidate: "b"}]);

        const join = {...wii, join: true, token: token + "-guest", sessionId: marker(party).sessionId};
        assert((await start(guest, {...join, sessionId: "stale"})).missing);
        assert.strictEqual((await start(guest, join)).quitId, party);
        watch(guest, join);
        const take = takeover(wii, marker(party));
        assert.strictEqual((await start(c, take)).quitId, party);
        assert.notStrictEqual(marker(party).sessionId, take.sessionId);
        assert(!marker(party).playing && marker(solo).playing);
        assert.deepStrictEqual(a.events.pop(), ["shadow-ended", {}, party]);
        assert.deepStrictEqual(guest.events.pop(), ["shadow-ended", {}, party]);
        assert.strictEqual(first.sent("home").length, 1);
        assert.strictEqual(second.sent("home").length, 0);
        assert((await a.request("shadow-quit", {token: wii.token})).missing);
        watch(c, take);
        assert((await start(guest, join)).missing, "a late initial join cannot attach after handoff");
        assert((await start(a, web)).ok);
        watch(a, web);
        const browser = workers[2];
        // Late packets from the old stream must never reach another worker.
        for (const stale of [wii.token, undefined]) {
            a.send("shadow-input", {...pointer, token: stale});
            a.send("shadow-signal", {candidate: "old", token: stale});
        }
        a.send("shadow-input", pointer);
        a.send("shadow-signal", {candidate: "new"});
        assert.deepStrictEqual(browser.sent("input"), [pointer]);
        assert.deepStrictEqual(browser.sent("signal"), [{candidate: "new"}]);
        assert.strictEqual(first.sent("input").length, 1);
        assert((await start(guest, game("browser", web.game))).error, "reject an identical full path");
        const web2 = game("browser", web.game, "Other");
        assert((await start(guest, web2)).ok);
        watch(guest, web2);
        home(a, web);
        assert((await start(a, movie)).ok);
        watch(a, movie);
        home(a, movie);
        assert((await start(a, game("media", movie.game))).error);
        const movie2 = game("media", "Another Movie");
        assert((await start(a, movie2)).ok);
        watch(a, movie2);
        assert.strictEqual(manager.games().length, 6);
        assert.strictEqual(manager.games().filter(game => game.playing).length, 4);
        assert(manager.protects("browser", "Other") && manager.protects("media", movie.game, movie.parents));
        assert(manager.protects("gba", "Folder") && !manager.protects("media", "Other"));
        assert.deepStrictEqual(locks[locks.length - 1], manager.locks());
        const before = manager.games().map(game => game.quitId);
        home(a, movie2);
        a.send("disconnect");
        await wait(65);
        assert.deepStrictEqual(manager.games().map(game => game.quitId), before, "explicit Home survives disconnect");
        assert.deepStrictEqual(records, ["Party", "Show", "Movie", "Another Movie"]);

        // A fresh browser can preflight a replacement. Even if a takeover
        // returns to Home during that await, the earlier offer is now stale.
        home(c, take);
        const paused = marker(party);
        const other = connect(manager);
        const replace = next => other.request("shadow-quit", {quitId: party, sessionId: paused.sessionId, next});
        assert((await replace(game("gba", "Conflicting"))).error);
        assert((await replace(web)).error);
        const switching = replace(game("ngc", "Replacement"));
        assert(finishCheck);
        const fresh = takeover(wii, paused);
        assert((await start(other, fresh)).ok);
        watch(other, fresh);
        home(other, fresh);
        finishCheck();
        assert((await switching).error);
        assert((await replace(game("ngc", "Stale"))).error);
        assert(marker(party).paused && !first.sent("quit").length);
        assert((await c.request("shadow-quit", {quitId: party, next: game("ngc", "New")})).ok);
        assert(!manager.conflict("ngc") && manager.conflict("gba"));
        assert(!manager.protects("wii", "Folder") && manager.protects("gba", "Folder"));
        assert((await quitAll(before)).missing);
        const ids = manager.games().map(game => game.quitId);
        assert((await quitAll(ids.slice(1))).missing);
        assert((await quitAll([ids[0], ...ids.slice(0, -1)])).missing);
        assert((await quitAll(["stale", ...ids.slice(1)])).missing);
        assert.strictEqual(workers.filter(child => child.sent("quit").length).length, 1);
        assert((await quitAll(ids.reverse())).ok);
        assert(!manager.running());
        assert.deepStrictEqual(updates[updates.length - 1], []);
        assert.deepStrictEqual(locks[locks.length - 1], {});
        assert(workers.every(child => child.sent("quit").length === 1));
        const pc = await start(a, game("pc", "Installer"));
        assert(pc.ok);
        assert.strictEqual((await fs.stat(prefix)).mode & 0o777, 0o700);
        assert.strictEqual(workers[workers.length - 1].sent("launch")[0].wine.bootTimeout, 120000);
        assert((await quitAll([pc.quitId])).ok);
        await fs.writeFile(path.join(prefix, "system.reg"), "#arch=win64");
        const next = await start(a, game("pc", "Game"));
        assert(next.ok);
        assert.strictEqual(workers[workers.length - 1].sent("launch")[0].wine.bootTimeout, undefined);
        assert((await quitAll([next.quitId])).ok);
        await fs.unlink(path.join(prefix, "system.reg"));
        await fs.rmdir(prefix);
        await fs.writeFile(prefix, "keep");
        assert.match((await start(a, game("pc", "Installer"))).error, /Wine folder/);
        assert(!manager.running(), "A folder error should release the PC lock");
    } finally {
        await manager.shutdown();
        await fs.remove(wine);
    }
}

async function shadowGraphics() {
    const session = await fs.readFile(require.resolve("../src/lib/shadow-session"), "utf8");
    const desktop = await fs.readFile(require.resolve("../src/lib/shadow-desktop"), "utf8");
    const devices = new Set();
    const context = vm.createContext({__dirname, path, fs: {
        existsSync: () => true, mkdirSync() {},
        lstatSync: name => ({isCharacterDevice: () => devices.has(name)})
    }});
    vm.runInContext(session.match(/^const accelerated = .*$/m)[0] + "\n" +
        session.match(/^function shadowGraphics\([^]*?^\}/m)[0], context);
    const options = system => {
        const env = {HOME: "/private", LIBGL_ALWAYS_SOFTWARE: "1"}, args = [];
        context.shadowGraphics(system, env, args);
        return {env, args};
    };
    assert.deepStrictEqual(options("ngc").args, []);
    devices.add("/dev/dri/renderD128");
    assert.strictEqual(options("wii").args[1], "/dev/dri/renderD128");
    devices.add("/dev/nvidiactl");
    devices.add("/dev/nvidia0");
    assert.deepStrictEqual(options("steam").args, []);
    assert.deepStrictEqual(options("media").args, []);
    for (const system of ["nds", "ps2", "dos"]) {
        assert(options(system).env.GUYSTATION_VIRTUALGL, system + " needs access to the GPU probe");
    }
    const {env, args} = options("ngc");
    assert.deepStrictEqual(args.slice(0, 6), ["--dev-bind", "/dev/nvidiactl", "/dev/nvidiactl",
        "--dev-bind", "/dev/nvidia0", "/dev/nvidia0"]);
    assert(!args.includes("/dev/dri/card0") && !args.includes("/dev/nvidia-modeset"));
    vm.runInContext(desktop.slice(desktop.indexOf("async function hardwareRenderer("), desktop.indexOf("function timeout(")), context);
    const {graphicsCommand: command, emulatorGraphics} = context;
    const flags = ["-b", "game.iso"];
    for (const output of [null, "llvmpipe (LLVM)", "hardware"]) {
        context.run = async (file, probe, options) => {
            assert.strictEqual(options.env.LIBGL_ALWAYS_SOFTWARE, undefined);
            assert(probe.includes("egl0") && !probe.includes(":0"));
            if (!output) throw new Error("Driver unavailable");
            return {stdout: "OpenGL renderer string: " + output};
        };
        const executable = await command("ngc", "dolphin-emu", flags, env);
        if (output === "hardware") {
            assert.strictEqual(path.basename(executable), "vglrun");
            assert.strictEqual(env.LIBGL_ALWAYS_SOFTWARE, undefined);
            assert.deepStrictEqual(flags.slice(-3), ["dolphin-emu", "-b", "game.iso"]);
        } else {
            assert.strictEqual(executable, "dolphin-emu");
            assert.strictEqual(env.LIBGL_ALWAYS_SOFTWARE, "1");
            assert.deepStrictEqual(flags, ["-b", "game.iso"]);
        }
    }
    const pc = {HOME: "/player", DISPLAY: ":5", PULSE_SERVER: "unix:/run/player/pulse/native"};
    const wineArgs = ["start", "/wait", "/unix", "/game/Game.exe", "G:\\Mania\\CD\\"];
    const original = wineArgs.slice();
    context.run = async () => { throw new Error("No i386 driver"); };
    assert.strictEqual(await command("pc", "wine", wineArgs, pc, "/vgl"), "wine");
    assert.deepStrictEqual(wineArgs, original);
    context.run = async (file, probe, options) => {
        assert(probe.includes("/vgl-i386/opt/VirtualGL/bin/glxinfo"));
        assert.strictEqual(options.env.DISPLAY, ":5");
        return {stdout: "OpenGL renderer string: hardware"};
    };
    assert.strictEqual(await command("pc", "wine", wineArgs, pc, "/vgl"), "/vgl/opt/VirtualGL/bin/vglrun");
    assert(wineArgs.includes("/vgl/usr/lib:/vgl-i386/usr/lib"));
    assert.deepStrictEqual(wineArgs.slice(-6), ["wine", ...original]);
    assert.strictEqual(pc.PULSE_SERVER, "unix:/run/player/pulse/native");
    assert.strictEqual(pc.XDG_CACHE_HOME, undefined);

    for (const gpu of [true, false]) {
        const requests = [];
        context.run = async (file, flags, opts) => {
            requests.push({file, flags});
            assert.strictEqual(opts.env.LIBGL_ALWAYS_SOFTWARE, undefined);
            return {stdout: "OpenGL renderer string: " + (gpu ? "hardware" : "llvmpipe (LLVM)") +
                "\nOpenGL core profile version string: 3.3 Mesa"};
        };
        for (const system of ["nds", "ps2", "dos"]) {
            const {env} = options(system);
            const program = {nds: "/bin/desmume", ps2: "/bin/PCSX2", dos: "/bin/dosbox"}[system];
            const args = ["game"];
            const result = await emulatorGraphics(system, program, args, env, "shadow");
            const check = requests.pop();
            assert(check.flags.some(arg => arg.endsWith((system === "ps2" ? "virtualgl-i386" : "virtualgl") +
                "/opt/VirtualGL/bin/glxinfo")));
            assert.strictEqual(result.hardwareGraphics, gpu);
            assert.strictEqual(result.command, gpu ? check.file : program);
            assert.strictEqual(env.LIBGL_ALWAYS_SOFTWARE, gpu ? undefined : "1");
            const expected = system === "nds" ? ["--3d-render", gpu ? "AUTOGL" : "SW", "game"] : ["game"];
            if (gpu) expected.unshift(program);
            assert.deepStrictEqual(args.slice(-expected.length), expected);
            if (!gpu) assert.strictEqual(args.length, expected.length);
        }
        const ds = ["game"];
        const direct = await emulatorGraphics("nds", "desmume", ds, {HOME: "/player"}, "desktop");
        assert.strictEqual(direct.command, "desmume");
        assert.deepStrictEqual(ds, ["--3d-render", gpu ? "AUTOGL" : "SW", "game"]);
        assert.strictEqual(path.basename(requests.pop().file), "glxinfo");
        const headless = {HOME: "/player", LIBGL_ALWAYS_SOFTWARE: "1"};
        const dos = await emulatorGraphics("dos", "dosbox", ["-c", "game.exe"], headless, "headless");
        assert.strictEqual(dos.hardwareGraphics, gpu);
        assert.strictEqual(headless.XDG_CACHE_HOME, undefined);
    }
    context.run = async () => ({stdout: "OpenGL renderer string: hardware\nOpenGL core profile version string: 3.2"});
    const oldGPU = await emulatorGraphics("ps2", "PCSX2", [], options("ps2").env, "shadow");
    assert.strictEqual(oldGPU.hardwareGraphics, false, "GSdx requires OpenGL 3.3");
    // A private display with no GPU devices must not try the host's display.
    context.run = () => assert.fail("No GPU was granted to this worker");
    const fallback = ["game"];
    await emulatorGraphics("nds", "desmume", fallback, {LIBGL_ALWAYS_SOFTWARE: "1"}, "shadow");
    assert.deepStrictEqual(fallback, ["--3d-render", "SW", "game"]);
}

async function dolphinStartup() {
    const worker = await fs.readFile(require.resolve("../src/lib/shadow-worker"), "utf8");
    const source = worker.slice(worker.indexOf("async function waitForGame("), worker.indexOf("async function launchMedia("));
    for (const scenario of ["native", "repair", "dark"]) {
        let now = 0, repaired = 0, samples = 0;
        const fullscreen = () => scenario === "repair" ? !!repaired : now >= 750;
        const state = {
            emulator: Object.assign(new EventEmitter(), {pid: 42}), closing: false, close() {}, gameWindow: null,
            Date: {now: () => now}, wait: async ms => { now += ms; },
            desktop: {env: {}, hasGamePicture: async () => ++samples >= 2 && scenario !== "dark"},
            wmctrl: async args => {
                if (args[0] === "-lpGx") {
                    const title = now < 600 ? "Dolphin" : "Dolphin | JIT64 | OpenGL";
                    const size = fullscreen() ? "1280 720" : "640 480";
                    return {stdout: "0x1 0 42 0 0 640 480 dolphin host Dialog\n" +
                        `0x2 0 42 0 0 ${size} dolphin host ${title}`};
                }
                assert.strictEqual(args[1], "0x2");
                assert(now >= 600, "Do not touch the initial blank renderer");
                if (args[0] === "-ir") {
                    assert.strictEqual(args[3], "add,fullscreen");
                    assert(now >= 1350 && !repaired, "Give Dolphin time to fullscreen itself");
                    repaired = now;
                }
                return {};
            },
            run: async () => ({stdout: 'WM_WINDOW_ROLE(STRING) = "renderer"\n' +
                (fullscreen() ? "_NET_WM_STATE(ATOM) = _NET_WM_STATE_FULLSCREEN" : "")})
        };
        await vm.runInNewContext("(" + source + ")", state)({system: scenario === "repair" ? "wii" : "ngc"});
        assert.strictEqual(!!repaired, scenario === "repair");
        assert(samples >= 2, "Do not pause on a stale frame");
        if (scenario === "dark") assert(now >= 4250 && now < 5000, "Bound the wait for a dark intro");
        else assert(now < 2500, "Reveal the picture promptly");
    }
}

async function resolveCatalog() {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "shadow-catalog-"));
    const source = await fs.readFile(path.join(__dirname, "../src/index.js"), "utf8");
    const entries = {
        snes: {games: {Game: {rom: "game.sfc"}}},
        browser: {games: {Site: {siteUrl: "https://example.org/"}, Stream: {siteUrl: "http://localhost/assets/stream.html"}}}
    };
    const players = new (require("../src/lib/players"))();
    const device = "a".repeat(32);
    const independent = {
        player: {id: "b".repeat(24), name: "Tablet", blocked: []},
        systems: {snes: {games: {Away: {rom: "away.sfc"}}}}
    };
    const state = vm.createContext({
        URL, path, fsExtra: fs, fs, systemsDict: entries, desktopHome: root, EZ_CONTROL_PATH: path.join(root, "profiles.json"),
        players, SEPARATOR: path.sep, SAVES_DIR: "saves",
        playerView: async playerDevice => playerDevice === device ? independent : undefined,
        sambaOn: false, MEDIA: "media", BROWSER: "browser", CURRENT_SAVE_DIR: "current",
        SYSTEM_PC: "pc", SYSTEM_DOS: "dos", WINE_PREFIX: path.join(root, ".wine"), shadowComputer,
        SCREENSHOTS_DIR: "screenshots", STATUS_DOWNLOADING: "downloading", STATUS_ROM_FAILED: "failed",
        ERROR_MESSAGES: {noGame: "Missing game", noRomFile: "Missing ROM"},
        readSystemMetadata: async () => ({command: process.execPath, saveDirFlag: "-sramdir", saveDirArgType: " ",
            screenshotsDirFlag: "-sshotdir", screenshotsDirArgType: " ", argsFirst: true, extraFlags: ["-fullscreen"]}),
        generateGameDir: () => root,
        launchRomLocation: (system, game, file) => path.join(root, file),
        emulatorArguments, findLaunchRom
    });
    for (const name of ["getGameDictEntry", "isInvalidGame", "generateSavesDir", "authorizeShadowPlayer", "resolveShadowGame"]) {
        vm.runInContext(source.match(new RegExp("^ *(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], state);
    }
    try {
        const save = path.join(root, "saves", "Slot 2");
        await fs.ensureDir(save);
        await fs.ensureFile(path.join(root, "game.sfc"));
        const selected = path.join(root, "saves", "current");
        await fs.symlink("Slot 2", selected);
        const request = {system: "snes", game: "Game", parents: [], command: "untrusted", save: "/tmp"};
        const spec = await state.resolveShadowGame(request);
        assert.strictEqual(request.playerId, "default");
        const away = {system: "snes", game: "Away", parents: [], playerDevice: device};
        const privateSave = path.join(root, "guystation-players", independent.player.id, "saves", "Slot 3");
        await fs.ensureFile(path.join(root, "away.sfc"));
        await fs.ensureDir(privateSave);
        await fs.symlink("Slot 3", path.join(path.dirname(privateSave), "current"));
        assert.strictEqual((await state.resolveShadowGame(away)).save, privateSave);
        assert.strictEqual(away.playerId, independent.player.id);
        assert.strictEqual(players.current.id, "default", "a device launch leaves the TV player alone");
        await assert.rejects(state.resolveShadowGame({...away, playerId: "default"}), /player changed/i);
        await assert.rejects(state.resolveShadowGame({...request, game: "Away"}), /Missing game/);
        independent.player.blocked = ["snes"];
        await assert.rejects(state.resolveShadowGame({...away}), /blocked/);
        assert.strictEqual((await state.resolveShadowGame({...request})).save, save);
        independent.player.blocked = [];
        players.follow({...players.current, blocked: ["snes"]});
        await assert.rejects(state.resolveShadowGame({...request}), /blocked/);
        assert.strictEqual((await state.resolveShadowGame({...away})).save, privateSave);
        players.follow();
        const readMetadata = state.readSystemMetadata;
        state.readSystemMetadata = async () => {
            players.follow(independent.player);
            return readMetadata();
        };
        assert.strictEqual((await state.resolveShadowGame({...request})).save, save,
            "switching the TV player during startup cannot redirect a pending game's save");
        players.follow();
        state.readSystemMetadata = readMetadata;
        assert(!spec.keyboardProfile);
        const profile = {A: "key(66)", Up: "key(73)"};
        const mapped = [{A: "key(65)", nunchuk: true}, {noExtension: true, nunchuk: true}, {A: "button(0)-0003-0003"}];
        await fs.writeJson(state.EZ_CONTROL_PATH, {"Virtual Keyboard": profile, Other: mapped[0],
            Remote: mapped[1], Classic: mapped[2]});
        assert.deepStrictEqual((await state.resolveShadowGame({...request, keyboardProfile: {A: "key(90)"}})).keyboardProfile, profile);
        entries.wii = entries.snes;
        const wii = await state.resolveShadowGame({...request, system: "wii",
            profileNames: ["Other", "Remote", "Classic", "missing"], controllerProfiles: [{A: "key(70)"}]});
        assert.deepStrictEqual(wii.controllerProfiles, mapped.concat(null));
        assert.deepStrictEqual(wii.extensions, ["Nunchuk", "None", "Classic", null]);
        assert.strictEqual(wii.extension, "Nunchuk");
        assert.deepStrictEqual(wii.keyboardProfile, profile);
        const perGame = await state.resolveShadowGame({...request, system: "wii", profileNames: ["Other", "Remote"],
            gameProfiles: [{name: "Classic", extension: "None"}, {name: "Deleted"}, {extension: "Nunchuk"}]});
        assert.deepStrictEqual(perGame.controllerProfiles, [mapped[2], mapped[1], null]);
        assert.deepStrictEqual(perGame.extensions, ["None", "None", "Nunchuk"]);
        assert.strictEqual(perGame.extension, "None");
        assert.deepStrictEqual((await state.resolveShadowGame({...request, profileNames: ["constructor", "__proto__"]})).controllerProfiles, [null, null]);
        assert.strictEqual(spec.metadata.command, process.execPath);
        assert.strictEqual(spec.save, save);
        assert.deepStrictEqual(spec.args, ["-sramdir", save, "-sshotdir", save + "/screenshots/", "-fullscreen", spec.rom]);
        await fs.unlink(selected);
        await fs.symlink(root, selected);
        await assert.rejects(state.resolveShadowGame(request), /valid save/);
        await assert.rejects(state.resolveShadowGame({...request, game: "Absent"}), /Missing game/);
        const site = await state.resolveShadowGame({system: "browser", game: "Site", parents: []});
        assert.strictEqual(site.siteUrl, "https://example.org/");
        await assert.rejects(state.resolveShadowGame({system: "browser", game: "Stream", parents: []}), /regular launcher/);
        const directory = path.join(root, "Game");
        state.generateGamesDir = () => root;
        state.generateGameDir = () => directory;
        state.launchRomLocation = (system, game, name) => path.resolve(directory, name);
        state.readSystemMetadata = async system => require("../systems/" + system + "/metadata.json");
        entries.dos = {games: {Game: {rom: "sub/start.bat"}}};
        entries.pc = {games: {Game: {rom: "play.exe", wineAudioLatencyMs: 60}}};
        await fs.ensureFile(path.join(directory, "sub/start.bat"));
        await fs.ensureFile(path.join(directory, "play.exe"));
        const dos = await state.resolveShadowGame({...request, system: "dos"});
        assert.strictEqual(dos.portable, path.join(directory, "sub"));
        assert.deepStrictEqual(dos.args, ["-c", 'MOUNT c "' + dos.portable + '"', "-c", "C:", "-c", "start.bat"]);
        assert(!dos.save && !dos.wine);
        const pc = await state.resolveShadowGame({...request, system: "pc", winePrefix: "/untrusted"});
        assert.deepStrictEqual(pc.args, ["start", "/wait", "/unix", path.join(directory, "play.exe")]);
        assert.strictEqual(pc.wine.prefix, state.WINE_PREFIX);
        assert.strictEqual(pc.wine.entry.wineAudioLatencyMs, 60);
        assert.strictEqual(pc.portable, directory);
        entries.pc.games.Game.rom = path.join(root, "external", "game.exe");
        await fs.ensureFile(entries.pc.games.Game.rom);
        assert(!(await state.resolveShadowGame({...request, system: "pc"})).portable,
            "do not grant write access to a directory derived from an absolute executable");
        entries.pc.games.Game.discImport = true;
        await assert.rejects(state.resolveShadowGame({...request, system: "pc"}), /disc import/);
        await fs.rename(directory, path.join(root, "elsewhere"));
        await fs.symlink(path.join(root, "elsewhere"), directory);
        await assert.rejects(state.resolveShadowGame({...request, system: "dos"}), /inside this system/);
        const dolphin = {optionPrefix: "-C", saveDirFlag: "GC", saveDirArgType: "=", extraFlags: ["-C", "Fullscreen=True"], argsFirst: true};
        assert.deepStrictEqual(emulatorArguments(dolphin, {location: "file"}, root, save), ["-C", "GC=" + save, "-C", "Fullscreen=True", "file"]);
    } finally {
        await fs.remove(root);
    }
}

sessions().then(multiplayer).then(playerOwnership).then(switchGames).then(concurrentGames).then(shadowGraphics).then(dolphinStartup).then(resolveCatalog)
    .then(() => console.log("Shadow session checks passed")).catch(error => {
    console.error(error);
    process.exitCode = 1;
});
