const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const source = name => fs.readFileSync(path.join(__dirname, "..", name), "utf8");

function checkViewer() {
    const packets = [], callbacks = [];
    const listeners = new Map();
    let editing = false;
    const video = {
        videoWidth: 800, videoHeight: 400, clientWidth: 400, clientHeight: 400, style: {},
        getBoundingClientRect: () => ({left: 0, top: 0, width: 400, height: 400}),
        addEventListener(type, fn) { listeners.set(type, fn); },
        removeEventListener(type, fn) { if( listeners.get(type) === fn ) listeners.delete(type); }
    };
    const client = vm.createContext({
        window: {localStorage: {}, addEventListener() {}, removeEventListener() {}},
        navigator: {userAgent: "Desktop"},
        document: {addEventListener() {}, querySelector: () => editing},
        Element: class {}, CharacterData: class {}, DocumentType: class {},
        requestAnimationFrame(fn) { callbacks.push(fn); return callbacks.length; },
        cancelAnimationFrame() {}
    });
    vm.runInContext(source("assets/index.js"), client);
    client.socket = {
        connected: true,
        emit(name, packet, ack) {
            assert.strictEqual(name, "/screencast/pointer");
            packets.push(packet);
            if( ack ) callbacks.push(ack);
        }
    };
    const stop = client.bindScreencastPointer(video);
    function wheel(deltaX, deltaY, deltaMode = 0, clientY = 150, extra = {}) {
        const event = Object.assign({
            type: "wheel", clientX: 100, clientY, deltaX, deltaY, deltaMode, cancelable: true,
            preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }
        }, extra);
        const handler = listeners.get("wheel") || video.onwheel;
        if( handler ) handler.call(video, event);
        while( callbacks.length ) callbacks.shift()();
        return event;
    }

    const handled = wheel(100, -100);
    assert(handled.prevented && handled.stopped, "the viewer consumed the wheel over the shared image");
    assert.deepStrictEqual(JSON.parse(JSON.stringify(packets.pop())), {
        xPercent: 0.25, yPercent: 0.25, wheelX: 1, wheelY: -1
    });
    wheel(-53, 53, 0, 150, {wheelDeltaX: 120, wheelDeltaY: -120});
    const notch = packets.pop();
    assert.deepStrictEqual([notch.wheelX, notch.wheelY], [-1, 1]);
    for( let i = 0; i < 10; i++ ) wheel(0, 10, 0, 150, {wheelDeltaY: -120});
    assert.deepStrictEqual(packets.splice(0).map(packet => packet.wheelY), [1]);
    wheel(-3, 0, 1);
    assert.strictEqual(packets.pop().wheelX, -1);
    wheel(0, -1, 2);
    const page = packets.pop();
    assert(Number.isInteger(page.wheelY) && page.wheelY < 0);

    wheel(0, 100, 0, 50); // Letterbox above the actual image.
    editing = true;
    wheel(0, 100);
    editing = false;
    client.socket.connected = false;
    wheel(0, 100);
    assert.strictEqual(packets.length, 0);
    client.socket.connected = true;

    // One-finger input still performs a normal left click.
    const touch = {changedTouches: [{identifier: 1, clientX: 100, clientY: 150}], preventDefault() {}};
    video.ontouchstart(touch);
    video.ontouchend(Object.assign({type: "touchend"}, touch));
    assert.deepStrictEqual(packets.splice(0).map(packet => [packet.button, packet.down]), [["left", true], ["left", false]]);

    video.onmousedown({clientX: 100, clientY: 150, button: 0, preventDefault() {}});
    wheel(0, 100);
    stop();
    const released = packets.pop();
    assert.strictEqual(released.button, "left");
    assert.strictEqual(released.down, false);
    assert.strictEqual(released.wheelY, undefined);
    assert.strictEqual(packets.splice(0).length, 2);
    wheel(0, 100);
    assert.strictEqual(packets.length, 0);
}

async function checkHost() {
    const calls = [];
    const pointer = {heldButtons: new Set(["left"])};
    const host = vm.createContext({
        screencastPointers: new Map([["viewer", pointer]]),
        getScreencastPoint: async () => ({x: 120, y: 75}), moveSharingPromptFrom: async () => {},
        currentGameStart: null, currentEmulator: null, alignedMouseWindow: null,
        moveRelativePointer: (...args) => { calls.push(["relative", ...args]); return true; },
        DOWN: "down", UP: "up",
        robot: {
            moveMouse: (x, y) => calls.push(["move", x, y]),
            mouseToggle: (state, button) => calls.push([state, button]),
            scrollMouse: (x, y) => calls.push(["wheel", x, y])
        }
    });
    const code = source("src/index.js");
    vm.runInContext(code.match(/^function moveScreencastMouse\([^]*?^\}/m)[0], host);
    vm.runInContext(code.match(/^async function applyScreencastPointer\([^]*?^\}/m)[0], host);
    vm.runInContext(code.match(/^function releaseScreencastButton\([^]*?^\}/m)[0], host);
    vm.runInContext(code.match(/^async function performMouse\([^]*?^\}/m)[0], host);
    const apply = extra => host.applyScreencastPointer("viewer", pointer, Object.assign({xPercent: 0.5, yPercent: 0.5}, extra));
    await apply({wheelX: -2, wheelY: 3});
    assert.deepStrictEqual(calls.splice(0), [["move", 120, 75], ["wheel", 2, -3]]);
    assert.deepStrictEqual(Array.from(pointer.heldButtons), ["left"]);

    await apply({button: "left", down: false});
    await apply({button: "left", down: true});
    await apply({});
    await apply({button: "left", down: false});
    assert.deepStrictEqual(calls.splice(0), [
        ["move", 120, 75], ["up", "left"], ["move", 120, 75], ["down", "left"],
        ["move", 120, 75], ["move", 120, 75], ["up", "left"]
    ]);
    // Older clients also need real motion before both ends of a drag.
    await host.performMouse(30, 42, "left", true);
    await host.performMouse(88, 90, "left", false);
    assert.deepStrictEqual(calls.splice(0), [
        ["move", 30, 42], ["down", "left"], ["move", 88, 90], ["up", "left"]
    ]);

    // Align only once, even when switching between viewer input paths.
    host.currentEmulator = {relativeMouseWindow: {id: "0xab", left: 20, top: 5}};
    host.currentGameStart = 42;
    await apply({button: "left", down: true});
    await apply({button: "left", down: false});
    await host.performMouse(98, 60, "right", true);
    await host.performMouse(78, 25, "right", false);
    assert.deepStrictEqual(calls.splice(0), [
        ["relative", 171, 120, 75, 20, 5, true], ["down", "left"],
        ["relative", 171, 120, 75, 20, 5, false], ["up", "left"],
        ["relative", 171, 98, 60, 20, 5, false], ["down", "right"],
        ["relative", 171, 78, 25, 20, 5, false], ["up", "right"]
    ]);
    host.currentGameStart = null;
    await apply({});
    assert.deepStrictEqual(calls.splice(0), [["move", 120, 75]], "Home uses normal pointer movement");
    host.currentGameStart = 43;
    await apply({});
    assert.deepStrictEqual(calls.splice(0), [["relative", 171, 120, 75, 20, 5, true]]);
    host.moveRelativePointer = () => false;
    await apply({});
    host.moveRelativePointer = null;
    await apply({});
    assert.deepStrictEqual(calls.splice(0), [["move", 120, 75], ["move", 120, 75]],
        "A different foreground window or a missing helper must keep ordinary mouse input");

    for( const bad of [{wheelX: "1", wheelY: 0}, {wheelX: 0, wheelY: 0}, {wheelX: 0, wheelY: 0.5}, {wheelX: 9, wheelY: 0},
        {wheelX: 1, wheelY: 0, button: "left", down: true}, {wheelX: 1, wheelY: 0, yPercent: 2}] ) {
        await apply(bad);
    }
    host.getScreencastPoint = async () => {
        host.screencastPointers.delete("viewer");
        return {x: 120, y: 75};
    };
    await apply({wheelX: 1, wheelY: 0});
    assert.deepStrictEqual(calls, []);
}

checkViewer();
checkHost().catch(error => { console.error(error); process.exitCode = 1; });
