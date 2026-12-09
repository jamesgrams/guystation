const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

const source = fs.readFileSync(require.resolve("../src/index.js"), "utf8");
const original = { pid: 21 };
const next = { pid: 42 };
const commands = [];
const context = vm.createContext({
    currentSystem: "ps1", currentEmulator: original, MEDIA: "media",
    isBrowserOrClone: () => false, ensureProperResolution: async () => {},
    SLEEP_HALF_COMMAND: "delay", PAUSE_COMMAND: "pause ", RESUME_COMMAND: "resume "
});
for( const name of ["pauseGame", "resumeGame"] ) {
    vm.runInContext(source.match(new RegExp("^async function " + name + "\\([^]*?^\\}", "m"))[0], context);
}

async function run() {
    // The user can quit and launch a new emulator while Home is waiting for focus.
    context.execPromise = async command => {
        if( command === "delay" ) context.currentEmulator = next;
        else commands.push(command);
    };
    await context.pauseGame(original);
    context.currentEmulator = original;
    await context.resumeGame();
    assert.deepStrictEqual(commands, []);

    context.execPromise = async command => { if( command !== "delay" ) commands.push(command); };
    await context.pauseGame(next);
    await context.resumeGame();
    assert.deepStrictEqual(commands, ["pause 42", "resume 42"]);
}

run().catch(error => { console.error(error); process.exitCode = 1; });
