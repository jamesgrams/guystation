const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const pads = [0, 1].map(() => ({buttons: Array(17).fill(0), axes: [0, 0]}));
const selectedGame = {};
let now = 0;
const timers = [];
const listeners = {};
function addEventListener(name, callback) { listeners[name] = callback; }
const client = vm.createContext({
    console,
    window: {addEventListener, localStorage: {guystationMenuView: "classic"}},
    document: {
        addEventListener, hasFocus: () => true,
        querySelector: selector => selector === ".system.selected .game.selected" ? selectedGame : null
    },
    navigator: {getGamepads: () => pads, platform: "Linux"},
    performance: {now: () => now},
    Element: class {}, CharacterData: class {}, DocumentType: class {},
    setTimeout(fn, delay) {
        if( fn !== client.manageGamepadInput ) timers.push({fn, due: now + delay});
    }
});
vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets/index.js"), "utf8"), client);
const actions = [];
client.moveMenu = spaces => actions.push(["move", spaces]);
client.moveSubMenu = spaces => actions.push(["scroll", spaces]);
client.cycleSave = spaces => actions.push(["save", spaces]);
client.activateMenuItem = (slot, game) => {
    assert.strictEqual(game, selectedGame);
    actions.push(["launch", slot]);
};
const cycleProfile = client.toggleAutoloadProfile;
client.toggleAutoloadProfile = reverse => actions.push(["profile", reverse]);
client.isKaiOs = () => false;
client.enableControls();

function poll(time) {
    now = time;
    for( const timer of timers.filter(item => item.due <= now) ) {
        timers.splice(timers.indexOf(timer), 1);
        timer.fn();
    }
    client.manageGamepadInput();
}

// Two viewers have separate virtual pads on the host. A held stick on the
// first must not swallow a short launch press or a direction on the second.
pads[0].axes[0] = 1;
poll(0);
pads[1].buttons[9] = 1;
poll(10);
pads[1].buttons[9] = 0;
pads[1].buttons[13] = 1;
poll(20);
assert.deepStrictEqual(actions.splice(0), [["move", -1], ["launch", 1], ["scroll", -1]]);

// Each pad repeats on its own schedule, even if the other one releases.
pads[1].buttons[13] = 0;
poll(30);
poll(249);
assert.deepStrictEqual(actions.splice(0), []);
poll(250);
pads[1].buttons[7] = 1;
poll(260);
pads[1].buttons[5] = 1;
poll(270);
pads[1].buttons[5] = 0;
poll(280);
pads[1].buttons[5] = 1;
poll(290);
assert.deepStrictEqual(actions.splice(0), [["move", -1], ["save", 1], ["profile", false]]);

// A repeat timer from keyboard or gamepad navigation must never unlock a modal.
client.document.onkeydown({keyCode: 38});
client.document.onkeydown({keyCode: 38});
assert.deepStrictEqual(actions.splice(0), [["scroll", -1]]);
client.disableMenuControls = true;
poll(1000);
assert.strictEqual(client.disableMenuControls, true);
assert.deepStrictEqual(actions, []);

client.localStorage = client.window.localStorage;
client.profilesDict = { One: { A: "key(65)" }, Two: { A: "key(66)" } };
client.createToast = () => {};
client.loadEzProfiles = done => done();
client.setCurrentAutoloadProfiles({ 1: { name: "One", profile: client.profilesDict.One },
    3: { name: "One", profile: client.profilesDict.One } });
for( const [reverse, expected] of [[false, "Two"], [false, null], [true, "Two"], [true, "One"], [true, null]] ) {
    cycleProfile(reverse);
    const profiles = client.getCurrentAutoloadProfiles();
    assert.deepStrictEqual(Object.keys(profiles), expected ? ["1", "3"] : []);
    if( expected ) assert(Object.values(profiles).every(entry => entry.name === expected));
}

delete client.window.localStorage.guystationMenuView;
client.disableMenuControls = false;
client.moveBookshelf = (direction, count) => actions.push(["shelf", direction, count]);
for( const pad of pads ) { pad.axes.fill(0); pad.buttons.fill(0); }
poll(1100);
for( const [keyCode, direction] of [[37, "Left"], [39, "Right"], [38, "Up"], [40, "Down"]] ) {
    let prevented = false;
    client.document.onkeydown({keyCode, preventDefault() { prevented = true; }});
    assert(prevented);
    assert.deepStrictEqual(actions.splice(0), [["shelf", direction, 1]]);
}
pads[0].axes[0] = -1;
pads[1].buttons[14] = 1;
poll(1110);
assert.deepStrictEqual(actions.splice(0), [["shelf", "Left", 1], ["shelf", "Down", 1]]);

// Let the search input handle text and caret keys, and buttons handle native activation.
const search = {closest: selector => selector.includes("input")};
const button = {closest: selector => selector.includes("button")};
const nativeOnly = () => assert.fail("keyboard navigation consumed native input");
for( const keyCode of [37, 39, 32] ) client.document.onkeydown({keyCode, target: search, preventDefault: nativeOnly});
client.document.onkeydown({keyCode: 13, target: button, preventDefault: nativeOnly});

// The Classic view's global gesture handlers must leave Bookshelf input to the shelf.
client.scrollWheel({deltaY: 80, preventDefault: nativeOnly});
client.handleTouchStart({touches: [{clientX: 20, clientY: 10}]});
client.handleTouchMove({touches: [{clientX: 90, clientY: 10}]});
assert.deepStrictEqual(actions, []);

// The local pad can wake a TV while the focus is on an emulator. A remote
// viewer's virtual pad and stick movement alone must never wake this browser's TV.
async function checkTvWake() {
    const wakeRequests = [];
    const remotes = [{id: "den", ready: true}, {id: "loft", ready: false}];
    const settle = () => new Promise(resolve => setImmediate(resolve));
    let finish, fail;
    client.window.tvRemotes = {
        list: () => remotes, canWake: remote => remote.ready,
        wake: id => {
            wakeRequests.push(id);
            return new Promise((resolve, reject) => { finish = resolve; fail = reject; });
        }
    };
    client.document.hasFocus = () => false;
    client.window.localStorage.guystationWakeRemote = "den";
    client.syncTvWakeSettings();
    pads[0] = {id: "GuyStation Gamepad", buttons: [1], axes: []};
    pads[1] = {id: "Local", buttons: [0, {pressed: false}], axes: [1]};
    poll(1200);
    assert.deepStrictEqual(wakeRequests, []);
    pads[1].buttons[1].pressed = true;
    poll(1210);
    pads[1].buttons[0] = 1;
    poll(12200);
    assert.deepStrictEqual(wakeRequests, ["den"], "no overlapping requests");
    finish();
    await settle();
    poll(13000);
    assert.deepStrictEqual(wakeRequests, ["den"], "a held button only wakes once");
    function tap(now) {
        pads[1].buttons[0] = 0;
        poll(now - 10);
        pads[1].buttons[0] = 1;
        poll(now);
    }
    tap(14000);
    finish();
    await settle();
    tap(23900);
    assert.strictEqual(wakeRequests.length, 2, "coalesce during a short cooldown");
    tap(24000);
    assert.strictEqual(wakeRequests.length, 3, "pressing during cooldown does not extend it");
    const warnings = [];
    client.console = {warn: (...args) => warnings.push(args)};
    fail(new Error("offline"));
    await settle();
    client.console = console;
    assert.strictEqual(warnings.length, 1);
    tap(24200);
    assert.strictEqual(wakeRequests.length, 4, "after a failed wake the next press can retry immediately");
    finish();
    await settle();
    client.window.localStorage.guystationWakeRemote = "loft";
    client.syncTvWakeSettings();
    poll(25000);
    assert.strictEqual(wakeRequests.length, 4, "an ineligible remote cannot wake");
    remotes[1].ready = true;
    client.syncTvWakeSettings();
    pads[1] = null;
    poll(25100);
    pads[3] = {id: "Second local", buttons: [1], axes: []};
    poll(25200);
    assert.deepStrictEqual(wakeRequests, ["den", "den", "den", "den", "loft"], "a new local pad wakes the selected TV immediately");
    finish();
    await settle();
    delete client.window.localStorage.guystationWakeRemote;
    client.syncTvWakeSettings();
    pads[3].buttons[0] = 0;
    poll(45000);
    pads[3].buttons[0] = 1;
    poll(45100);
    assert.strictEqual(wakeRequests.length, 5, "Off disables wake");
}

async function checkTvPowerOff() {
    const requests = [];
    const remotes = [{id: "den", ready: true}, {id: "loft", ready: false}];
    const settle = () => new Promise(resolve => setImmediate(resolve));
    const step = (ms = 10) => poll(now + ms);
    const local = index => ({id: "Local", index, buttons: [0], axes: []});
    const disconnect = index => {
        const gamepad = pads[index];
        pads[index] = null;
        listeners.gamepaddisconnected({gamepad: {...gamepad, connected: false}});
    };
    client.window.tvRemotes = {
        list: () => remotes, canWake: remote => remote.ready,
        powerOff: async id => { requests.push(["off", id]); },
        wake: async id => { requests.push(["wake", id]); }
    };
    client.disableMenuControls = true;
    client.document.hasFocus = () => true;
    pads.length = 0;
    pads[0] = {id: "GuyStation Gamepad", index: 0, buttons: [1], axes: []};
    client.localStorage.guystationPowerOffRemote = "loft";
    client.syncTvWakeSettings();
    step();
    disconnect(0);
    step(3000);
    assert.deepStrictEqual(requests, [], "an empty browser or a virtual pad disconnect cannot turn off a TV");

    pads[1] = local(1);
    pads[3] = local(3);
    step();
    disconnect(1);
    step(3000);
    disconnect(3);
    step(1000);
    pads[1] = local(1);
    listeners.gamepadconnected({gamepad: pads[1]});
    step(3000);
    assert.deepStrictEqual(requests, [], "a remaining or quickly reconnected controller keeps the TV on");
    pads[1] = null;
    step();
    step(2000);
    await settle();
    step(5000);
    assert.deepStrictEqual(requests.splice(0), [["off", "loft"]], "a focused poll can detect the last disconnect, even for TVs without wake");

    pads[1] = local(1);
    step();
    client.document.hasFocus = () => false;
    listeners.blur();
    pads[1] = null;
    step(2000);
    client.document.hasFocus = () => true;
    step(2000);
    step(2000);
    pads[1] = local(1);
    step();
    client.document.hidden = true;
    listeners.visibilitychange();
    pads[1] = null;
    step(2000);
    client.document.hidden = false;
    listeners.visibilitychange();
    step(2000);
    step(2000);
    pads[1] = local(1);
    step();
    client.navigator.getGamepads = () => { throw Object.assign(new Error(), {name: "SecurityError"}); };
    step();
    step(2000);
    client.navigator.getGamepads = () => pads;
    pads[1] = null;
    step();
    step(2000);
    assert.deepStrictEqual(requests, [], "losing focus, visibility or Gamepad API access cannot turn off a TV");

    pads[1] = local(1);
    step();
    disconnect(1);
    client.localStorage.guystationPowerOffRemote = "den";
    client.localStorage.guystationWakeRemote = "den";
    client.syncTvWakeSettings();
    step(2000);
    assert.deepStrictEqual(requests, [], "changing the preference cancels a pending disconnect");
    pads[1] = local(1);
    pads[1].buttons[0] = 1;
    step();
    await settle();
    client.document.hasFocus = () => false;
    listeners.blur();
    disconnect(1);
    step(2000);
    await settle();
    pads[1] = local(1);
    pads[1].buttons[0] = 1;
    step();
    await settle();
    assert.deepStrictEqual(requests.splice(0), [["wake", "den"], ["off", "den"], ["wake", "den"]],
        "an explicit disconnect works during a game and the next press wakes immediately");
    disconnect(1);
    remotes.shift();
    client.syncTvWakeSettings();
    step(2000);
    assert.deepStrictEqual(requests, [], "removing the selected TV cancels a pending disconnect");

    // A Wii U Pro can connect on A without Chrome seeing that A. In this case
    // Linux reports the connection well before the first browser button event.
    pads.length = 0;
    remotes[0].ready = true;
    client.localStorage.guystationPowerOffRemote = "loft";
    client.localStorage.guystationWakeRemote = "loft";
    client.syncTvWakeSettings();
    client.localTvGamepadsChanged({count: 0, initial: true, bluetoothConnected: false});
    step(3000);
    assert.deepStrictEqual(requests, [], "a fresh server menu never changes TV power");
    client.localTvGamepadsChanged({count: 1, initial: false, bluetoothConnected: true});
    await settle();
    assert.deepStrictEqual(requests, [["wake", "loft"]], "the Bluetooth activation press wakes immediately");
    client.localTvGamepadsChanged({count: 2, initial: false, bluetoothConnected: true});
    pads[0] = local(0);
    pads[0].buttons[0] = 1;
    step();
    disconnect(0);
    client.localTvGamepadsChanged({count: 1, initial: false, bluetoothConnected: false});
    step(3000);
    assert.deepStrictEqual(requests, [["wake", "loft"]], "a second pad invisible to Chrome keeps the TV on");
    client.localTvGamepadsChanged({count: 0, initial: false, bluetoothConnected: false});
    step(2000);
    await settle();
    step(3000);
    assert.deepStrictEqual(requests, [["wake", "loft"], ["off", "loft"]], "one power off after the last Linux disconnect");
    client.localTvGamepadsChanged(null);

    // Remote Mode can turn the TV off even when the client has no disconnect helper.
    requests.length = 0;
    client.document.hasFocus = () => true;
    pads[0] = {...local(0), mapping: "standard"};
    pads[1] = {...local(1), mapping: "", id: "Nintendo Wii Remote Pro Controller (Vendor: 057e Product: 0330)"};
    pads[2] = {...local(2), id: "GuyStation Gamepad"};
    function press(index, ...buttons) {
        pads[index].buttons = Array.from({length: 17}, (_, i) => ({pressed: buttons.includes(i)}));
        step();
    }
    delete client.localStorage.guystationWakeRemote;
    client.syncTvWakeSettings();
    press(0, 8, 5);
    press(0);
    client.localStorage.guystationRemoteMode = "true";
    client.isServer = true;
    press(0, 8, 5);
    press(0);
    client.isServer = false;
    delete client.localStorage.guystationPowerOffRemote;
    client.syncTvWakeSettings();
    press(0, 8, 5);
    press(0);
    client.localStorage.guystationPowerOffRemote = "loft";
    client.syncTvWakeSettings();
    press(0, 8);
    press(1, 5);
    press(2, 8, 5);
    press(0);
    press(1);
    press(2);
    await settle();
    assert.deepStrictEqual(requests, [], "Minus + R requires Remote Mode, a selected TV and a single local pad on a client");

    client.localStorage.guystationWakeRemote = "loft";
    client.syncTvWakeSettings();
    press(0, 8, 5);
    await settle();
    step(12000);
    press(0, 8);
    press(0);
    await settle();
    assert.deepStrictEqual(requests.splice(0), [["off", "loft"]], "holding and releasing Minus + R turns off once without waking");
    press(0, 1);
    await settle();
    assert.deepStrictEqual(requests.splice(0), [["wake", "loft"]], "a fresh button can wake the TV after the shortcut");

    step(12000);
    disconnect(0);
    disconnect(2);
    press(1, 5);
    step(75);
    press(1, 5, 8);
    step(500);
    await settle();
    assert.deepStrictEqual(requests, [["off", "loft"]], "R then Minus on a raw Wii U Pro works while still connected");
    disconnect(1);
    step(3000);
    await settle();
    assert.deepStrictEqual(requests, [["off", "loft"]], "the helper disconnecting immediately afterwards does not send a second off");
    pads[0] = {...local(0), mapping: "standard"};
    press(0, 8);
    step(500);
    await settle();
    assert.deepStrictEqual(requests.slice(1), [["wake", "loft"]], "Minus alone still wakes the TV");
    requests.length = 0;
    delete client.localStorage.guystationPowerOffRemote;
    client.syncTvWakeSettings();
    pads[0] = {...local(0), mapping: "standard", id: "Logitech Gamepad F710 (STANDARD GAMEPAD Vendor: 046d Product: c21f)"};
    press(0);
    press(0, 6, 5);
    press(0);
    await settle();
    assert.deepStrictEqual(requests, [], "Standard left trigger is not Select");
    press(0, 8, 5);
    step(1000);
    press(0);
    await settle();
    assert.deepStrictEqual(requests.splice(0), [["off", "loft"]], "The Pi shortcut can use the wake TV without automatic disconnect power off");
    disconnect(0);
    step(3500);
    assert.deepStrictEqual(requests, [], "Wake-only must never turn the TV off automatically");
    pads[0] = {...local(0), mapping: "", id: "Logitech Gamepad F710 (Vendor: 046d Product: c21f)",
        buttons: Array.from({length: 11}, (_, i) => ({pressed: i === 6 || i === 5}))};
    step();
    await settle();
    assert.deepStrictEqual(requests, [["off", "loft"]], "Raw Linux F710 uses button 6 for Back");
    delete client.localStorage.guystationRemoteMode;
}

function checkGameInput() {
    const step = (ms = 10) => poll(now + ms);
    const pad = id => ({id, buttons: Array(17).fill(0), axes: [0, 0]});
    const local = pad("Local"), virtual = pad("GuyStation Gamepad");
    delete client.localStorage.guystationWakeRemote;
    delete client.localStorage.guystationPowerOffRemote;
    client.syncTvWakeSettings();
    pads.splice(0, pads.length, local, virtual);
    client.document.hasFocus = () => true;
    client.disableMenuControls = false;
    client.isServer = true;
    step();

    // A controller can already be moving while startup is loading the EZ profile.
    client.makingRequest = true;
    local.axes[0] = 1;
    virtual.buttons[9] = 1;
    step();
    assert.deepStrictEqual(actions.splice(0), [], "launch preparation must not change the menu selection");

    // Chrome can report focus throughout play, or briefly lose it and regain it.
    client.setGameInputActive(true);
    client.makingRequest = false;
    function keyBlocked(keyCode) {
        let prevented = false, stopped = false;
        listeners.keydown({keyCode, preventDefault() { prevented = true; }, stopImmediatePropagation() { stopped = true; }});
        return prevented && stopped;
    }
    assert([13, 27, 32, 39].every(keyBlocked), "mapped controller keys must not activate focused menu controls");
    local.axes[0] = 0;
    virtual.buttons[9] = 0;
    virtual.buttons[7] = virtual.buttons[5] = 1;
    step();
    local.axes[0] = 1;
    virtual.buttons[5] = 0;
    step();
    virtual.buttons[5] = 1;
    step();
    local.buttons[1] = virtual.buttons[9] = 1;
    step();
    client.document.hasFocus = () => false;
    listeners.blur();
    step();
    client.document.hasFocus = () => true;
    step(500);
    assert.deepStrictEqual(actions.splice(0), [], "gameplay must not move, launch, cycle saves or change profiles");

    // Home can arrive before Chrome regains focus. Sample held inputs on the
    // first focused poll, including a button pressed during the transition.
    client.document.hasFocus = () => false;
    listeners.blur();
    client.setGameInputActive(false);
    assert(!keyBlocked(13), "Home restores keyboard activation");
    virtual.buttons.fill(0);
    local.buttons[7] = 1;
    step();
    client.document.hasFocus = () => true;
    step();
    step(1000);
    assert.deepStrictEqual(actions.splice(0), [], "held A, stick and save trigger must not carry over to Home");
    virtual.buttons[14] = 1;
    step();
    virtual.buttons[14] = 0;
    virtual.buttons[9] = 1;
    step();
    assert.deepStrictEqual(actions.splice(0), [["shelf", "Down", 1], ["launch", 1]], "another pad remains usable");
    local.buttons[1] = 0;
    step();
    local.buttons[1] = 1;
    step();
    assert.deepStrictEqual(actions.splice(0), [["launch", 0]], "A rearms independently of a held stick");
    local.axes[0] = local.buttons[7] = 0;
    step();
    local.axes[0] = local.buttons[7] = 1;
    step();
    assert.deepStrictEqual(actions.splice(0), [["save", 1], ["shelf", "Right", 1]], "fresh controls work after Home");

    client.isServer = false;
    client.setGameInputActive(true);
    local.buttons[9] = 1;
    step();
    assert.deepStrictEqual(actions.splice(0), [["launch", 0]], "a separate remote menu remains usable during play");
}

checkTvWake().then(checkTvPowerOff).then(checkGameInput).catch(err => { console.error(err); process.exitCode = 1; });
