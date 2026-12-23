const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const pads = [0, 1].map(() => ({buttons: Array(17).fill(0), axes: [0, 0]}));
const selectedGame = {};
let now = 0;
const timers = [];
const client = vm.createContext({
    console,
    window: {addEventListener() {}, localStorage: {guystationMenuView: "classic"}},
    document: {
        addEventListener() {}, hasFocus: () => true,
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
