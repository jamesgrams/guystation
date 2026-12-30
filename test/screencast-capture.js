const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const client = vm.createContext({
    document: { addEventListener() {} }, window: { addEventListener() {} }, navigator: { mediaDevices: {} },
    Element: class {}, CharacterData: class {}, DocumentType: class {}, clearInterval() {}
});
vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets/index.js"), "utf8"), client);
const ready = [];
client.watchCaptureSize = () => {};
client.errorHandler = () => {};
client.socket = { emit: (event, details) => ready.push([event, details && details.audio]) };

function track(kind) {
    return { kind, enabled: true, stopped: false, stop() { this.stopped = true; }, clone() { return track(kind); } };
}
function stream(first) {
    const tracks = [first];
    return { getTracks: () => tracks, getVideoTracks: () => tracks.filter(t => t.kind === "video"),
        getAudioTracks: () => tracks.filter(t => t.kind === "audio"), addTrack: t => tracks.push(t) };
}
function deferred() {
    let resolve;
    const promise = new Promise(r => { resolve = r; });
    return { promise, resolve };
}

async function run() {
    // A cancelled request can finish after the next session has already started.
    const firstDisplay = deferred();
    const oldVideo = track("video");
    client.getDisplayMedia = () => firstDisplay.promise;
    const first = client.startHostCapture();
    client.stopHostCapture();

    const video = track("video");
    const audio = track("audio");
    const display = stream(video);
    const mic = deferred();
    client.getDisplayMedia = () => Promise.resolve(display);
    client.navigator.mediaDevices.getUserMedia = () => mic.promise;
    const second = client.startHostCapture();
    await Promise.resolve();
    firstDisplay.resolve(stream(oldVideo));
    await first;
    assert(oldVideo.stopped);
    assert(!video.stopped);
    assert.strictEqual(client.localStream, null);
    client.stopHostCapture();
    assert(video.stopped);
    mic.resolve(stream(audio));
    await second;
    assert(audio.stopped);
    assert.deepStrictEqual(ready, []);

    client.getDisplayMedia = async () => stream(track("video"));
    client.navigator.mediaDevices.getUserMedia = async () => { throw new Error("No audio input"); };
    await client.startHostCapture();
    assert.strictEqual(client.localStream.getAudioTracks().length, 0);
    assert.deepStrictEqual(ready, [["streamer-media-ready", false]]);
    client.stopHostCapture();

    const sourceAudio = track("audio");
    client.navigator.mediaDevices.getUserMedia = async () => stream(sourceAudio);
    await client.startHostCapture();
    assert.deepStrictEqual(ready[1], ["streamer-media-ready", true]);
    client.RTCPeerConnection = class {
        constructor() { this.senders = []; }
        getSenders() { return this.senders; }
        addTrack(track) { this.senders.push({track, async replaceTrack(next) { this.track = next; }}); }
        createOffer() { return new Promise(() => {}); }
        close() {}
    };
    client.clearTimeout = () => {};
    client.startConnectionToPeer(true, "one", true);
    client.startConnectionToPeer(true, "two", true);
    const [one, two] = client.peerConnections;
    client.setScreencastMute("one", true);
    assert(!one.audioTrack.enabled && two.audioTrack.enabled && sourceAudio.enabled);
    const tracks = peer => peer.peerConnection.getSenders().map(sender => sender.track);
    const original = tracks(one);
    const pause = enabled => client.handleReceiveMessage({data: JSON.stringify({
        path: "/screencast/controller-only", body: enabled, id: "two"
    })}, one);
    pause(true);
    await one.mediaUpdate;
    assert.deepStrictEqual(tracks(one), [null, null]);
    assert.deepStrictEqual(tracks(two), [original[0], two.audioTrack]);
    assert(!original[0].stopped && !sourceAudio.stopped);
    pause(false);
    pause(true);
    pause(false);
    await one.mediaUpdate;
    assert.deepStrictEqual(tracks(one), original);
    assert(!one.audioTrack.enabled && two.audioTrack.enabled);
    client.setScreencastMute("absent", true);
    client.setScreencastMute("one", false);
    assert(one.audioTrack.enabled);
    client.closeScreencastPeer("one");
    assert(one.audioTrack.stopped && !two.audioTrack.stopped && !sourceAudio.stopped);
    client.closeScreencastPeer("two");
    client.stopHostCapture();
    assert(two.audioTrack.stopped && sourceAudio.stopped);
    const eventsBeforeFailure = ready.length;
    client.getDisplayMedia = async () => { throw new Error("Host cancelled"); };
    await assert.rejects(() => client.startHostCapture(), /Host cancelled/);
    assert.strictEqual(client.hostCapture, null);
    const retryVideo = track("video");
    client.getDisplayMedia = async () => stream(retryVideo);
    await client.startHostCapture();
    // Late events on an older track must leave the new share alone.
    video.onended();
    assert.strictEqual(client.localStream.getVideoTracks()[0], retryVideo);
    retryVideo.onended();
    assert.strictEqual(client.hostCapture, null);
    assert.strictEqual(retryVideo.stopped, true);
    assert.deepStrictEqual(ready.slice(eventsBeforeFailure).map(([event]) => event),
        ["screencast-capture-ended", "streamer-media-ready", "screencast-capture-ended"]);
    assert.strictEqual(client.getSignalingPeer("server"), undefined);
    client.createdDescription(one, { type: "offer", sdp: "" });
    assert.strictEqual(client.peerConnections.length, 0);
}

run().catch(err => { console.error(err); process.exitCode = 1; });
