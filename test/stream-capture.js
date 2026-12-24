"use strict";

const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const script = fs.readFileSync(require.resolve("../assets/stream.html"), "utf8").match(/<script>([\s\S]*?)<\/script>/)[1];
const settle = () => new Promise(resolve => setImmediate(resolve));

class Target {
    constructor() { this.events = {}; }
    addEventListener(name, callback) { this.events[name] = callback; }
    emit(name) { if( this.events[name] ) this.events[name]({}); }
}
function device(kind, id, label) {
    return {kind: kind + "input", deviceId: id, label};
}
function track(device) {
    return Object.assign(new Target(), {kind: device.kind.replace("input", ""), label: device.label,
        getSettings: () => ({deviceId: device.deviceId}), stop() { this.stopped = true; }});
}
function stream(camera, mic) {
    const video = track(camera), audio = track(mic);
    return {getTracks: () => [video, audio], getVideoTracks: () => [video], getAudioTracks: () => [audio]};
}
function load(camera, mic, initialError) {
    const devices = new Target(), video = new Target(), status = new Target(), retry = new Target(), feedback = new Target();
    const requests = [];
    let inventory = [camera, mic], result = stream(camera, mic);
    devices.enumerateDevices = async () => inventory;
    devices.getUserMedia = async options => {
        requests.push(JSON.parse(JSON.stringify(options)));
        if( initialError ) { const err = initialError; initialError = null; throw err; }
        return result;
    };
    const window = Object.assign(new Target(), {location: {hostname: "localhost"}});
    const context = vm.createContext({window, navigator: {mediaDevices: devices},
        document: {body: {classList: {add() {}, remove() {}}}, querySelector: () => video,
            getElementById: id => ({"capture-feedback": feedback, "capture-status": status, "capture-retry": retry})[id]},
        location: window.location, fetch: async () => ({}), setTimeout() {}, clearTimeout() {}});
    vm.runInContext(script, context);
    return {devices, video, status, retry, feedback, requests, window,
        inventory(items) { inventory = items; }, next(value) { result = value; }};
}

async function main() {
    const camera = device("video", "first", "Cam Link");
    const mic = device("audio", "mic", "Capture audio");
    const other = device("video", "other", "Webcam");
    const ui = load(camera, mic);
    await settle();
    assert.deepStrictEqual(ui.requests[0], {audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: false},
        video: {width: {ideal: 1920}, height: {ideal: 1080}}});
    const first = ui.video.srcObject;
    ui.video.emit("loadeddata");
    ui.inventory([other, mic]);
    first.getVideoTracks()[0].emit("ended");
    ui.devices.emit("devicechange");
    await settle();
    assert(first.getTracks().every(t => t.stopped));
    assert.strictEqual(ui.video.srcObject, null);
    assert.strictEqual(ui.status.textContent, "Capture device disconnected.");
    assert.strictEqual(ui.requests.length, 1);

    // Same label on a different USB port can have a new browser deviceId.
    const moved = device("video", "moved", "Cam Link");
    let accept;
    ui.inventory([other, moved, mic]);
    ui.next(new Promise(resolve => { accept = resolve; }));
    ui.devices.emit("devicechange");
    ui.devices.emit("devicechange");
    await settle();
    ui.retry.emit("click");
    assert.strictEqual(ui.requests.length, 2);
    assert.deepStrictEqual(ui.requests[1].video.deviceId, {exact: "moved"});
    assert.deepStrictEqual(ui.requests[1].audio.deviceId, {exact: "mic"});
    const second = stream(moved, mic);
    accept(second);
    await settle();
    ui.video.emit("loadeddata");
    assert(ui.feedback.hidden);
    ui.devices.emit("devicechange"); // healthy capture should remain open
    await settle();
    assert.strictEqual(ui.requests.length, 2);

    // Devicechange alone is sufficient, and two identical labels are ambiguous.
    ui.inventory([device("video", "third", "Cam Link"), device("video", "fourth", "Cam Link"), mic]);
    ui.devices.emit("devicechange");
    await settle();
    assert.strictEqual(ui.video.srcObject, null);
    assert.strictEqual(ui.requests.length, 2);
    ui.next(stream(other, mic));
    ui.retry.emit("click");
    await settle();
    assert.strictEqual(ui.requests[2].video.deviceId, undefined); // user can choose the new default
    ui.window.emit("pagehide");
    assert.strictEqual(ui.video.srcObject, null);

    const denied = load(camera, mic, Object.assign(new Error(), {name: "NotAllowedError"}));
    await settle();
    assert(denied.status.textContent.includes("denied"));
    denied.devices.emit("devicechange");
    await settle();
    assert.strictEqual(denied.requests.length, 1);
    denied.retry.emit("click");
    await settle();
    assert.strictEqual(denied.requests.length, 2);
    console.log("Stream capture recovery tests passed.");
}
main().catch(err => { console.error(err); process.exitCode = 1; });
