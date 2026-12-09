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
