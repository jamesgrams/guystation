const assert = require("assert");
const http = require("http");
const express = require("express");
const {spawn} = require("child_process");
const {once} = require("events");
const {createSwitch2Stream} = require("../src/lib/switch2-stream");

async function run() {
    const changes = [];
    const packets = [];
    const helpers = [];
    let capacity = 0;
    let menuReturns = 0;
    let child;
    const stream = createSwitch2Stream(active => changes.push(active), () => {
        child = spawn(process.execPath, ["-e", `
            let holdExit = false;
            process.on("message", update => {
                if( update.releaseExit ) return process.disconnect();
                if( update.holdExit ) holdExit = true;
                console.log(JSON.stringify(update));
            });
            console.log(JSON.stringify({status: "connected"}));
            require("readline").createInterface({input: process.stdin})
                .on("line", line => process.send(JSON.parse(line)))
                .on("close", () => { if( !holdExit ) process.disconnect(); });
        `], {stdio: ["pipe", "pipe", "inherit", "ipc"]});
        const received = [];
        helpers.push({child, received});
        child.on("message", packet => { packets.push(packet); received.push(packet); });
        return child;
    }, () => { menuReturns++; }, () => capacity);
    const app = express();
    app.use("/stream/switch2", stream.router);
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = "http://127.0.0.1:" + server.address().port;
    function post(action, body = {}, from = origin) {
        return new Promise((resolve, reject) => {
            const req = http.request(origin + "/stream/switch2/" + action, {
                method: "POST", headers: {"content-type": "application/json", origin: from}
            }, res => {
                let json = "";
                res.setEncoding("utf8");
                res.on("data", chunk => { json += chunk; });
                res.on("end", () => resolve({code: res.statusCode, data: JSON.parse(json)}));
            });
            req.on("error", reject);
            req.end(JSON.stringify(body));
        });
    }

    try {
        assert.strictEqual((await post("start", {}, "http://example.com")).code, 403);
        assert.strictEqual((await post("capacity", {}, "http://example.com")).code, 403);
        assert.strictEqual((await post("capacity")).data.capacity, 0);
        const owner = "a".repeat(32);
        assert.strictEqual((await post("start", {owner, pad: 0})).code, 409);
        assert.strictEqual((await post("start", {owner})).code, 400);
        assert.strictEqual((await post("start", {owner: "invalid", pad: 0})).code, 400);
        assert.strictEqual(stream.isActive(), false);
        const {token} = (await post("start")).data;
        assert.ok(token);
        assert.strictEqual((await post("start")).code, 409);
        assert.strictEqual((await post("stop", {token: "wrong"})).code, 403);
        assert.strictEqual((await post("state", {token})).code, 400);
        const buttons = Array(17).fill(false);
        buttons[12] = true;
        const axes = [1, -0.5, 0.25, 0];
        for( let n = 0; n < 100; n++ ) {
            const result = await post("state", {token, buttons, axes});
            assert.strictEqual(result.code, 200);
            if( result.data.status === "connected" ) break;
            assert.ok(n < 99, "helper did not connect");
            await new Promise(resolve => setTimeout(resolve, 10));
        }
        assert.strictEqual((await post("status", {token})).data.status, "connected");
        for( const status of ["retrying", "reconnecting", "registering"] ) {
            child.send({status});
            for( let n = 0; (await post("status", {token})).data.status !== status; n++ ) {
                assert.ok(n < 50, "controller pairing progress was not forwarded");
                await new Promise(resolve => setTimeout(resolve, 10));
            }
        }
        const closed = once(child, "close");
        assert.strictEqual((await post("stop", {token})).code, 200);
        await closed;
        assert.deepStrictEqual(packets[0], {buttons, axes});
        assert.deepStrictEqual(packets.pop(), {buttons: Array(17).fill(false), axes: [0, 0, 0, 0]});
        assert.deepStrictEqual(changes, [true, false]);

        const second = (await post("start")).data.token;
        assert.notStrictEqual(token, second);
        assert.strictEqual((await post("state", {token, buttons, axes})).code, 403);
        await once(child, "close"); // Loss of the Stream page expires the lease.
        const expired = await post("state", {token: second, buttons, axes});
        assert.strictEqual(expired.code, 409);
        assert.match(expired.data.error, /stopped sending/);
        assert.strictEqual(stream.isActive(), false);

        await post("start");
        const crashed = once(child, "close");
        child.kill();
        await crashed;
        assert.deepStrictEqual(changes, [true, false, true, false, true, false]);
        assert.strictEqual(stream.isActive(), false);
        const started = (await post("start")).data;
        const exited = once(child, "close");
        const message = "Configure the dedicated Bluetooth adapter with scripts/setup-switch2.sh.";
        child.send({status: "error", message});
        await exited;
        const response = await post("state", {token: started.token, buttons, axes});
        assert.strictEqual(response.code, 409);
        assert.strictEqual(response.data.error, message);

        const homeToken = (await post("start")).data.token;
        const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
        async function home(down) {
            const state = Array(17).fill(false);
            // Another button and the sticks stay live throughout the tap window.
            state[0] = true;
            state[16] = down;
            return post("state", {token: homeToken, buttons: state, axes, homeDown: down});
        }
        for( let i = 0; (await home(false)).data.status !== "connected"; i++ ) {
            assert.ok(i < 100);
            await delay(10);
        }
        assert.strictEqual(await stream.consumesMappedEscape(), false, "ordinary keyboard Escape still works");
        const singleFrom = packets.length;
        const mappedEscape = stream.consumesMappedEscape(); // AntiMicro may reach X11 first
        await delay(180); // the Stream renderer can miss several gamepad polls while busy
        await home(true);
        await home(false);
        assert(await mappedEscape);
        await delay(650);
        let single = packets.slice(singleFrom);
        assert(single.some(p => p.buttons[16]), "a single tap reaches the Switch");
        assert(!single[single.length - 1].buttons[16], "the single tap releases");
        assert(single.every(p => p.buttons[0] && p.axes[0] === 1));
        assert.strictEqual(menuReturns, 0);

        await home(true);
        await delay(600);
        assert(packets[packets.length - 1].buttons[16]);
        assert(await stream.consumesMappedEscape(), "held Home consumes mapped key repeats");
        await home(false);
        const doubleFrom = packets.length;
        const homeClosed = once(child, "close");
        await home(true);
        await home(false);
        await home(true);
        assert.strictEqual((await home(false)).code, 409);
        await homeClosed;
        assert.strictEqual(menuReturns, 1);
        assert(packets.slice(doubleFrom).every(p => !p.buttons[16]), "double tap is reserved for GuyStation");
        assert.strictEqual(stream.isActive(), false);

        capacity = 2;
        assert.strictEqual((await post("capacity")).data.capacity, 2);
        const changesBeforePlayers = changes.length;
        const occupiedBy = pad => ({owner, pad});
        const firstPlayer = (await post("start", occupiedBy(7))).data.token;
        const firstWorker = helpers[helpers.length - 1];
        assert.strictEqual((await post("start", occupiedBy(7))).code, 409, "one helper per advertisement");
        assert.strictEqual((await post("start", {owner: "b".repeat(32), pad: 0})).code, 409);
        assert.strictEqual((await post("start")).code, 409, "older Stream pages cannot claim the other radio");
        const secondPlayer = (await post("start", occupiedBy(2))).data.token;
        const secondWorker = helpers[helpers.length - 1];
        assert.ok(firstPlayer && secondPlayer && firstPlayer !== secondPlayer);
        assert.strictEqual((await post("start", occupiedBy(3))).code, 409, "configured capacity bounds child processes");
        assert.strictEqual(stream.isActive(), false, "idle advertisements do not activate Switch button layout");
        assert.deepStrictEqual(changes.slice(changesBeforePlayers), []);

        const firstButtons = Array(17).fill(false);
        firstButtons[3] = true;
        const secondButtons = Array(17).fill(false);
        secondButtons[7] = true;
        async function play(token, buttons, joined = true) {
            const response = await post("state", {token, buttons, axes, joined});
            assert.strictEqual(response.code, 200);
            return response.data.status;
        }
        await play(firstPlayer, Array(17).fill(true), false);
        assert.strictEqual(await stream.consumesMappedEscape(), false, "idle advertisements do not take Home");
        await play(firstPlayer, firstButtons);
        assert.strictEqual(stream.isActive(), true);
        await play(firstPlayer, firstButtons, false);
        assert.strictEqual(stream.isActive(), false, "releasing the last bound pad returns to the browser controls");
        assert.deepStrictEqual(changes.slice(changesBeforePlayers), [true, false]);
        for( let i = 0; i < 100; i++ ) {
            const states = await Promise.all([play(firstPlayer, firstButtons), play(secondPlayer, secondButtons)]);
            if( states.every(s => s === "connected") ) break;
            assert.ok(i < 99, "both helpers should register independently");
            await delay(10);
        }
        firstWorker.child.send({status: "retrying", holdExit: true});
        for( let i = 0; (await post("status", {token: firstPlayer})).data.status !== "retrying"; i++ ) {
            assert.ok(i < 100);
            await delay(10);
        }
        const firstClosed = once(firstWorker.child, "close");
        await post("stop", {token: firstPlayer});
        for( const idx of [7, 8] ) {
            const waiting = await post("start", occupiedBy(idx));
            assert.strictEqual(waiting.code, 409);
            assert.strictEqual(waiting.data.retryAfterMs, 750, "hardware releasing a slot permits a short retry");
        }
        assert.strictEqual((await post("start", {owner: "c".repeat(32), pad: 0})).data.retryAfterMs, undefined,
            "another page may not claim a remaining live player");
        firstWorker.child.send({releaseExit: true});
        await firstClosed;
        assert(stream.isActive(), "disconnecting one player leaves the other working");
        assert.deepStrictEqual(changes.slice(changesBeforePlayers), [true, false, true]);
        assert.strictEqual(await play(secondPlayer, secondButtons), "connected");
        assert(firstWorker.received.some(p => p.buttons[3]) && firstWorker.received.every(p => !p.buttons[7]));
        assert(secondWorker.received.some(p => p.buttons[7]) && secondWorker.received.every(p => !p.buttons[3]));
        const replacement = (await post("start", occupiedBy(8))).data.token;
        const replacementWorker = helpers[helpers.length - 1];
        assert.ok(replacement && replacement !== firstPlayer && replacement !== secondPlayer);
        assert.strictEqual((await post("state", {token: firstPlayer, buttons, axes})).code, 403);
        const allClosed = Promise.all([once(secondWorker.child, "close"), once(replacementWorker.child, "close")]);
        await play(secondPlayer, secondButtons);
        for( const down of [true, false, true] ) await play(secondPlayer, secondButtons.map((b, i) => i === 16 ? down : b));
        assert.strictEqual((await post("state", {token: secondPlayer, buttons: secondButtons, axes})).code, 409);
        await allClosed;
        assert.strictEqual(menuReturns, 2, "a double Home on Player 2 returns the entire Stream to the menu once");
        assert.deepStrictEqual(changes.slice(changesBeforePlayers), [true, false, true, false]);

        await stream.stop();
        assert.strictEqual((await post("start")).code, 503);
    } finally {
        await stream.stop();
        server.close();
    }
}

run().then(() => console.log("Switch 2 Stream controller tests passed")).catch(err => {
    console.error(err);
    process.exitCode = 1;
});
