const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

const document = {addEventListener() {}};
const navigator = {userAgent: "", platform: "", maxTouchPoints: 0};
const window = {addEventListener() {}, localStorage: {}, matchMedia: () => ({matches: false})};
const client = vm.createContext({
    document, navigator, window,
    Element: class {}, CharacterData: class {}, DocumentType: class {}
});
vm.runInContext(fs.readFileSync(require.resolve("../assets/index.js"), "utf8"), client);

function checkDevice(userAgent, platform, touchPoints, expected, mobile) {
    Object.assign(navigator, {userAgent, platform, maxTouchPoints: touchPoints});
    if( mobile === undefined ) delete navigator.userAgentData;
    else navigator.userAgentData = {mobile};
    if( touchPoints ) window.ontouchstart = null;
    else delete window.ontouchstart;
    assert.strictEqual(client.mediaStartsFullscreen(), expected, userAgent);
}

function checkPolicy() {
    checkDevice("Mozilla/5.0 (X11; Linux x86_64)", "Linux x86_64", 0, true);
    checkDevice("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "Win32", 10, true, false);
    checkDevice("Mozilla/5.0 (Linux; Android 13) Mobile", "Linux armv8l", 5, false, true);
    checkDevice("Mozilla/5.0 (Linux; Android 13; Tablet)", "Linux armv8l", 5, false, false);
    checkDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", "iPhone", 5, false);
    checkDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)", "MacIntel", 5, false);
    checkDevice("Mozilla/5.0 (Mobile; KAIOS)", "", 0, false);
    client.isServer = true;
    assert.strictEqual(client.mediaStartsFullscreen(), true);
    client.isServer = false;
}

async function checkPlayer() {
    checkDevice("Mozilla/5.0 (X11; Linux x86_64)", "Linux x86_64", 0, true);
    const modal = {}, video = {};
    let active = true, expanded = false, requests = 0;
    const form = {
        contains: element => element === container || element === video,
        closest: selector => active && (selector === ".modal" || (selector === ".modal.media-expanded" && expanded)) ? modal : null,
        querySelector: selector => selector === "video" ? video : container
    };
    const container = {
        closest: selector => selector === "#remote-media-form" ? form : form.closest(selector),
        querySelector: selector => selector === "video" ? video : null,
        setWindowFullscreen(value) { expanded = value; },
        requestFullscreen() { requests++; document.fullscreenElement = container; }
    };
    document.querySelector = selector => active && selector === ".modal #remote-media-form" ? form : null;
    document.exitFullscreen = () => { document.fullscreenElement = null; };

    await client.requestMediaFullscreen(container);
    assert.strictEqual(requests, 1);
    assert.strictEqual(client.mediaIsFullscreen(form), true);
    client.fullscreenRemoteMedia();
    assert.strictEqual(client.mediaIsFullscreen(form), false);
    document.fullscreenElement = {};
    assert.strictEqual(client.mediaIsFullscreen(form), false, "another element owns fullscreen");
    document.fullscreenElement = null;

    container.requestFullscreen = () => Promise.reject(new Error("User activation required"));
    await client.requestMediaFullscreen(container);
    assert(expanded);
    client.fullscreenRemoteMedia();
    assert.strictEqual(expanded, false);

    let reject;
    container.requestFullscreen = () => {
        requests++;
        return new Promise((resolve, fail) => { reject = fail; });
    };
    const closing = client.requestMediaFullscreen(container);
    active = false;
    reject(new Error("Player closed"));
    await closing;
    assert.strictEqual(expanded, false);
    active = true;

    const opening = client.requestMediaFullscreen(container);
    document.pictureInPictureElement = video;
    reject(new Error("PiP opened"));
    await opening;
    assert.strictEqual(expanded, false);
    await client.requestMediaFullscreen(container);
    assert.strictEqual(requests, 3, "PiP suppresses a new native fullscreen request");
    document.pictureInPictureElement = null;

    // iPhone can expose fullscreen controls on the video only.
    checkDevice("Mozilla/5.0 (iPhone)", "iPhone", 5, false);
    delete container.requestFullscreen;
    video.webkitEnterFullscreen = () => { video.webkitDisplayingFullscreen = true; };
    video.webkitExitFullscreen = () => { video.webkitDisplayingFullscreen = false; };
    await client.requestMediaFullscreen(container);
    assert.strictEqual(client.mediaIsFullscreen(form), true);
    client.fullscreenRemoteMedia();
    assert.strictEqual(client.mediaIsFullscreen(form), false);
    assert.strictEqual(expanded, false);
}

checkPolicy();
checkPlayer().catch(error => { console.error(error); process.exitCode = 1; });
