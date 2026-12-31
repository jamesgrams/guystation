"use strict";

const assert = require("assert");
const fs = require("fs-extra");
const os = require("os");
const path = require("path");
const {EventEmitter} = require("events");
const {PassThrough} = require("stream");
const {usesMidi, startWineMidi} = require("../src/lib/pc-audio");

async function run() {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "gs-midi-"));
    try {
        const game = path.join(root, "Launcher.exe");
        const synth = new EventEmitter();
        const signals = [];
        synth.stdin = new PassThrough();
        synth.kill = signal => signals.push(signal);
        const options = {env: {PULSE_SINK: "fixture"}};
        let port, count = 0;
        const config = {
            soundfont: path.join(root, "instruments.sf2"),
            clients: async () => port ? 'Client 128 : "' + port + '" [User]' : 'Client 14 : "Midi Through" [Kernel]',
            launch(program, args, settings) {
                ++count;
                assert.strictEqual(program, "fluidsynth");
                assert.strictEqual(settings.env, options.env);
                assert.strictEqual(settings.stdio[0], "pipe");
                assert(!args.includes("-s"));
                port = args.find(value => value.startsWith("midi.portname=")).split("=")[1];
                return synth;
            }
        };
        await fs.writeFile(game, "MZ");
        await fs.writeFile(config.soundfont, "fixture");
        assert.strictEqual(await startWineMidi(game, options, config), undefined);
        await fs.writeFile(path.join(root, "Puzzle.EXE"), "MZ\0temp1.mid\0");
        assert(await usesMidi(game));
        const player = await startWineMidi(game, options, config);
        assert.strictEqual(await startWineMidi(game, options, config), undefined);
        assert.strictEqual(count, 1);
        player.signal("SIGSTOP");
        player.signal("SIGCONT");
        assert.deepStrictEqual(signals, ["SIGSTOP", "SIGCONT"]);
        player.stop();
        player.stop();
        assert.strictEqual(synth.stdin.read().toString(), "quit\n");
        synth.emit("exit", 0);
        assert.strictEqual(await startWineMidi(game, options, {...config, clients: async () => { throw Error(); }}), undefined);
        assert.strictEqual(count, 1);
        console.log("Wine MIDI detection, routing, pause and cleanup passed.");
    } finally { await fs.remove(root); }
}

run().catch(err => { console.error(err); process.exitCode = 1; });
