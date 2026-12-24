const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

let recognition;
const events = [];
const client = vm.createContext({
    document: {addEventListener() {}}, window: {addEventListener() {}},
    Element: class {}, CharacterData: class {}, DocumentType: class {},
    webkitSpeechRecognition: class { start() { recognition = this; } },
    guystationSpeakTranscript: async text => { events.push(text); }
});
vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets/index.js"), "utf8"), client);
client.toggleButtons = () => {};
client.goHome = () => events.push("home action");

client.speechInput();
recognition.onresult({results: [[{transcript: "go home"}]]});
assert.deepStrictEqual(events, ["home action"]);
recognition.onend();
assert.deepStrictEqual(events, ["home action", "go home"]);

// Ending the next session without a result must not replay the previous command.
client.speechInput();
recognition.onend();
assert.deepStrictEqual(events, ["home action", "go home"]);

// A local Steam install can appear (or disappear) after the menu's last refresh.
client.systemsDict = {snes: {games: {}}};
client.document.querySelector = () => ({getAttribute: () => "snes"});
let catalog = {snes: {system: "snes", games: {}},
    steam: {system: "steam", games: {"101": {game: "101", title: "Installed Here"}}}};
client.makeRequest = (method, route, args, done) => done(JSON.stringify({systems: catalog}));
const launched = [];
client.launchGame = (system, game) => launched.push([system, game]);
client.speechInput();
recognition.onresult({results: [[{transcript: "play installed here"}]]});
assert.deepStrictEqual(launched, [["steam", "101"]]);
client.systemsDict = catalog;
catalog = {snes: {system: "snes", games: {}}};
client.speechInput();
recognition.onresult({results: [[{transcript: "play installed here"}]]});
assert.deepStrictEqual(launched, [["steam", "101"]]);
