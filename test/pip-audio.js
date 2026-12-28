const assert = require("assert");
const {EventEmitter} = require("events");
const {PassThrough} = require("stream");
const fs = require("fs");
const vm = require("vm");
const puppeteer = require("puppeteer");

const source = fs.readFileSync(require.resolve("../src/index.js"), "utf8");
function deferred() {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return {promise, resolve};
}

async function run() {
    const streams = new Map();
    function add(id, name, muted = false) {
        streams.set(String(id), {name, muted});
    }
    const subscriptions = [], timers = new Set();
    let scans = 0, pendingWrite, writeStarted, failList = false;
    const pages = [0, 1].map(id => ({target: () => id}));
    const shadow = {target: () => 2};
    const context = vm.createContext({
        require, console, currentSystem: "ngc", MEDIA: "media", isBrowserOrClone: system => system === "browser",
        browser: {pages: async () => pages.concat(shadow)}, isShadowTarget: target => target === 2,
        pipPage: pages[1], pipVideo: null, dedicatedMenuWindow: true, fullscreenPip: false,
        closePage: async () => {}, setPageMute: async (page, muted) => { page.muted = muted; },
        MUTE_MODES: {game: "game", browser: "browser", all: "all", none: "none"},
        ERROR_MESSAGES: {invalidMuteMode: "invalid mode", couldNotMuteProperly: "mute failed"},
        stoppingGuystation: false, previousMuteMode: "none", muteMode: "none",
        ensureMuteTimeout: null, ENSURE_MUTE_TIMEOUT_TIME: 6000, muteSubscription: null,
        muteWrites: Promise.resolve(), queuedMuteWrite: null, browserAudioSeparated: false, pulseMuteOptions: () => ({}),
        setTimeout(callback) {
            const timer = {callback};
            timers.add(timer);
            return timer;
        },
        clearTimeout: timer => timers.delete(timer),
        proc: {spawn(command, args) {
            assert.strictEqual(command, "pactl");
            assert.strictEqual(args.join(" "), "subscribe");
            const child = new EventEmitter();
            child.stdout = new PassThrough();
            child.kill = () => {
                child.killed = true;
                child.stdout.end();
                process.nextTick(() => child.emit("close"));
            };
            subscriptions.push(child);
            return child;
        }},
        execFile: async (command, args) => {
            assert.strictEqual(command, "pactl");
            if( args[0] === "list" ) {
                if( failList ) throw new Error("connection failed");
                scans++;
                const entries = Array.from(streams, ([id, stream]) =>
                    `Sink Input #${id}\n\tMute: ${stream.muted ? "yes" : "no"}\n\tProperties:\n\t\tapplication.name = "${stream.name}"\n`);
                return {stdout: entries.join("\n")};
            }
            assert.strictEqual(args[0], "set-sink-input-mute");
            if( pendingWrite ) {
                const wait = pendingWrite;
                pendingWrite = null;
                writeStarted.resolve();
                await wait.promise;
            }
            if( !streams.has(args[1]) ) throw Object.assign(new Error(), {stderr: "Failure: No such entity"});
            streams.get(args[1]).muted = args[2] === "1";
        }
    });
    vm.runInContext(source.match(/^const CHROME_NAME = .*;$/m)[0], context);
    for( const name of ["setMuteMode", "updateMute", "watchMuteStreams", "refreshMute", "applyMute", "handleWithinBrowserMute", "releasePipVideo", "stopPip"] ) {
        vm.runInContext(source.match(new RegExp("^(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], context);
    }
    pages[1].isClosed = () => false;
    pages[1].evaluate = async () => {};
    add(5, "Google Chrome");
    add(9, "Dolphin");
    await context.setMuteMode("game");
    assert.strictEqual(streams.get("5").muted, false);
    assert.strictEqual(streams.get("9").muted, true);
    assert.strictEqual(subscriptions.length, 1);

    const subscriber = subscriptions[0].stdout;
    const before = scans;
    subscriber.write("Event 'change' on sink-input #9\nEvent 'new' on source-output #18\n");
    await context.muteWrites;
    assert.strictEqual(scans, before);
    streams.delete("9");
    add(10, "Dolphin");
    add(11, "Chromium");
    subscriber.write("Event 'new' on sink-in");
    subscriber.write("put #10\nEvent 'new' on sink-input #11\n");
    await context.muteWrites;
    assert.strictEqual(scans, before + 1);
    assert.strictEqual(streams.get("10").muted, true);
    assert.strictEqual(streams.get("11").muted, false);

    // Browser games and PiP can share a single Chrome stream.
    context.currentSystem = "browser";
    await context.updateMute();
    assert.deepStrictEqual(pages.map(page => page.muted), [true, false]);
    assert.strictEqual(shadow.muted, undefined);
    assert.strictEqual(streams.get("5").muted, false);
    await context.setMuteMode("browser");
    assert.deepStrictEqual(pages.map(page => page.muted), [false, true]);
    context.currentSystem = "ngc";
    await context.setMuteMode("game");
    assert.deepStrictEqual(pages.map(page => page.muted), [false, false]);
    assert.strictEqual(streams.get("5").muted, false);
    assert.strictEqual(streams.get("10").muted, true);
    await context.stopPip();
    assert.strictEqual(context.muteMode, "none");
    assert.deepStrictEqual(pages.map(page => page.muted), [false, false]);
    assert(subscriptions[0].killed);

    // A disappearing input must not stop a later stream in the same scan from being muted.
    context.currentSystem = "ngc";
    const removed = pendingWrite = deferred();
    writeStarted = deferred();
    add(12, "Dolphin");
    const first = context.setMuteMode("game");
    await writeStarted.promise;
    streams.delete("10");
    removed.resolve();
    await first;
    assert.strictEqual(streams.get("12").muted, true);

    // Change modes while Pulse is still applying a previous mode.
    const release = pendingWrite = deferred();
    writeStarted = deferred();
    const all = context.setMuteMode("all");
    await writeStarted.promise;
    const game = context.setMuteMode("game");
    const video = context.setMuteMode("browser");
    release.resolve();
    await Promise.all([all, game, video]);
    assert.strictEqual(streams.get("12").muted, false);
    assert.strictEqual(streams.get("5").muted, true);
    assert.strictEqual(streams.get("11").muted, true);
    assert.strictEqual(subscriptions.length, 2);

    // Pulse can restart while PiP is playing. Reconnect and route streams created in the gap.
    subscriptions[1].stdout.end();
    subscriptions[1].emit("close");
    add(32, "Google Chrome");
    assert.strictEqual(context.muteSubscription, null);
    assert(timers.delete(context.ensureMuteTimeout));
    context.ensureMuteTimeout.callback();
    await context.muteWrites;
    assert.strictEqual(subscriptions.length, 3);
    assert.strictEqual(streams.get("32").muted, true);
    failList = true;
    assert.strictEqual(await context.setMuteMode("none"), "mute failed");
    assert(subscriptions[2].killed);
}

async function checkEmbeddedAudio() {
    const executablePath = process.env.CHROME_BIN ||
        (fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : puppeteer.executablePath());
    const browser = await puppeteer.launch({executablePath, args: ["--no-sandbox", "--disable-background-networking"]});
    try {
        const page = await browser.newPage();
        await page.setContent('<video muted></video><video></video><iframe></iframe>');
        const frame = await (await page.$("iframe")).contentFrame();
        await frame.evaluate(() => {
            const shadow = document.body.attachShadow({mode: "open"});
            shadow.innerHTML = "<div></div>";
            shadow.firstElementChild.attachShadow({mode: "open"}).innerHTML = "<video></video><audio></audio>";
        });
        const context = vm.createContext({pipPage: page, setTimeout, clearTimeout});
        vm.runInContext(source.match(/^async function setPageMute\([^]*?^\}/m)[0], context);
        const mainMuted = () => page.evaluate(() => Array.from(document.querySelectorAll("video"), media => media.muted));
        const embeddedMuted = () => frame.evaluate(() => Array.from(
            document.body.shadowRoot.firstElementChild.shadowRoot.children, media => media.muted));

        await context.setPageMute(page, false);
        assert.deepStrictEqual(await mainMuted(), [true, false]);
        await context.setPageMute(page, true);
        assert.deepStrictEqual(await mainMuted(), [true, true]);
        assert.deepStrictEqual(await embeddedMuted(), [true, true]);
        await context.setPageMute(page, true); // A periodic rescan must retain the original states.
        await context.setPageMute(page, false);
        assert.deepStrictEqual(await mainMuted(), [true, false]);
        assert.deepStrictEqual(await embeddedMuted(), [false, false]);

        // An ordinary browser game's mute behavior remains scoped to its document.
        context.pipPage = null;
        await context.setPageMute(page, true);
        assert.deepStrictEqual(await embeddedMuted(), [false, false]);
        await context.setPageMute(page, false);
        assert.deepStrictEqual(await mainMuted(), [false, false]);

        // Frames captured before navigation may detach or gain a context after a mode change.
        const pending = deferred();
        const staleFrames = [
            {executionContext: () => Promise.reject(new Error("Frame detached")), isDetached: () => true},
            {executionContext: () => pending.promise, isDetached: () => false}
        ];
        const pip = {frames: () => page.frames().concat(staleFrames), isClosed: () => false};
        context.pipPage = pip;
        await context.setPageMute(pip, true);
        assert.deepStrictEqual(await embeddedMuted(), [true, true]);
        staleFrames.length = 0;
        await context.setPageMute(pip, false);
        let staleWrite = false;
        pending.resolve({evaluate() { staleWrite = true; }});
        await Promise.resolve();
        assert.strictEqual(staleWrite, false);
    }
    finally { await browser.close(); }
}

const timeout = setTimeout(() => { throw new Error("PiP audio update did not settle"); }, 3000);
run().finally(() => clearTimeout(timeout)).then(checkEmbeddedAudio).catch(err => {
    console.error(err);
    process.exitCode = 1;
});
