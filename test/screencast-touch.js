const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const storage = { guystationScreencastView: "fullscreen" };
const controls = [];
const overlay = { appendChild: button => controls.push(button) };
const modalClasses = new Set();
const fitButton = {
    closest: () => ({
        querySelector: () => fitButton,
        classList: {
            contains: name => modalClasses.has(name),
            toggle(name, enabled = !modalClasses.has(name)) {
                if( enabled ) modalClasses.add(name);
                else modalClasses.delete(name);
                return enabled;
            }
        }
    }),
    setAttribute() {}
};
const client = vm.createContext({
    window: { ontouchstart: null, localStorage: storage, addEventListener() {} },
    navigator: { userAgent: "Mobile", getGamepads: () => [] },
    document: {
        addEventListener() {},
        querySelector: selector => selector === ".black-background" ? overlay : fitButton
    },
    Element: class {}, CharacterData: class {}, DocumentType: class {}
});
vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets/index.js"), "utf8"), client);
client.createKeyButton = (key, x, y) => ({ key, x, y });

function loadControls(width, height) {
    controls.length = 0;
    Object.assign(client.window, { innerWidth: width, innerHeight: height });
    client.loadKeyConfiguration();
    return controls.slice();
}

const custom = [{ key: "A", x: 80, y: 90 }];
storage.guystationMobileKeyMappings = JSON.stringify({ "390x844": custom });
loadControls(844, 440);
assert.deepStrictEqual(loadControls(390, 844), custom);
const landscape = loadControls(750, 400);
assert.deepStrictEqual(landscape[0], { key: "▲", x: 161, y: 162 });
assert.deepStrictEqual(loadControls(667, 375)[0], { key: "▲", x: 143, y: 152 });
assert.deepStrictEqual(loadControls(750, 400), landscape);
assert.strictEqual(loadControls(1024, 768)[0].key, "▲");

// Manual Fit and Stretch on a phone leave the desktop choice and native preference alone.
storage.guystationFsNative = "true";
client.fitscreenVideo();
assert(modalClasses.has("fit-screen"));
assert(!modalClasses.has("dim-menu"));
client.fitscreenVideo("stretch");
assert(modalClasses.has("screencast-stretched"));
assert.strictEqual(storage.guystationShadowView, undefined);
assert.strictEqual(storage.guystationScreencastView, "fullscreen");
assert.strictEqual(storage.guystationFsNative, "true");

const video = { closest: () => null };
let nativeRequests = 0;
client.tryNativeFullscreen = () => { nativeRequests++; };
client.fullscreenVideo(video);
storage.guystationFsNative = "false";
client.navigator.getGamepads = () => [null, { connected: true }];
client.fullscreenVideo(video);
assert.strictEqual(nativeRequests, 2);
