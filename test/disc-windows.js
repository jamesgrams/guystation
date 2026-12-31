"use strict";

const assert = require("assert");
const fs = require("fs-extra");
const path = require("path");
const os = require("os");
const execFile = require("util").promisify(require("child_process").execFile);
const {scanWindows, readWindows, attachWindowsDisc, installerEnvironment} = require("../src/lib/disc-windows");

// Run the optional Wine check as a normal user under Xvfb:
// GS_TEST_WINE_DISC=1 xvfb-run -a node test/disc-windows.js
async function wineCheck(root, directory, entry) {
    assert.notStrictEqual(process.getuid(), 0, "Use an unprivileged account for the Wine check.");
    const prefix = path.join(root, "Test Wine");
    Object.assign(process.env, {HOME: root, WINEPREFIX: prefix, WINEDEBUG: "-all", WINEDLLOVERRIDES: "mscoree,mshtml="});
    const drive = await attachWindowsDisc({prefix, directory, disc: entry.disc});
    const volume = async () => (await execFile("wine", ["cmd", "/c", "vol", drive])).stdout.toLowerCase();
    const label = await volume();
    assert(label.includes(entry.disc.label.toLowerCase()));
    assert(label.includes(entry.disc.serial.slice(0, 4) + "-" + entry.disc.serial.slice(4)));
    const setup = path.join(directory, entry.rom);
    const mapped = await execFile("winepath", ["-w", setup]);
    assert.strictEqual(mapped.stdout.trim(), drive + "\\install\\Setup.exe");
    await execFile("wineserver", ["-w"]);
    assert.strictEqual(await attachWindowsDisc({prefix, directory, disc: entry.disc}), drive);
    assert.strictEqual(await volume(), label, "the same disc returns on a later Wine launch");
    await execFile("wineserver", ["-w"]);
}

async function run() {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "guystation-windows-disc-"));
    const source = path.join(root, "original");
    const device = path.join(root, "test.iso");
    const directory = path.join(root, "staging");
    const prefix = path.join(root, "simulated-prefix");
    const devices = path.join(prefix, "dosdevices");
    const open = fs.promises.open;
    const originalPath = process.env.PATH;
    const data = Buffer.alloc(2 * 1024 * 1024 + 17, 0x7b);
    data.write("starts here");
    data.write("ends here", data.length - 9);
    try {
        await fs.outputFile(path.join(source, "install", "Setup.exe"), "MZ");
        await fs.outputFile(path.join(source, "install", "game data", "François.BIN"), data);
        await fs.outputFile(path.join(source, "support", "Setup.exe"), Buffer.alloc(1000));
        await fs.outputFile(path.join(source, "browse.exe"), Buffer.alloc(2000));
        await fs.ensureDir(directory);
        await execFile("genisoimage", ["-quiet", "-J", "-V", "GAME_DISC", "-o", device, source]);
        const scan = await scanWindows(device);
        assert.strictEqual(scan.label, "GAME_DISC");
        assert.strictEqual(scan.tracks[0].number, 1);
        await assert.rejects(readWindows({device, directory, fingerprint: "another disc"}), /changed/);
        await assert.rejects(readWindows({device, directory, signal: {aborted: true}}), /cancelled/);
        assert.deepStrictEqual(await fs.readdir(directory), []);

        // Reproduce a drive that fails once on a large read and recovers
        // when the affected part is retried one sector at a time.
        let failed = false, recovered = false, permanent = false;
        fs.promises.open = async (target, ...args) => {
            const handle = await open(target, ...args);
            if (target === device) {
                const read = handle.read.bind(handle);
                handle.read = async (buffer, offset, length, position) => {
                    if (buffer.length > 65536 && (permanent || !failed)) {
                        failed = true;
                        throw Object.assign(new Error(), {code: "EIO"});
                    }
                    if (failed && length === 2048 && buffer.length > 65536) recovered = true;
                    return read(buffer, offset, length, position);
                };
            }
            return handle;
        };
        const amounts = [];
        const entry = await readWindows({device, directory, fingerprint: scan.fingerprint, progress: n => amounts.push(n)});
        assert(recovered);
        assert.strictEqual(amounts.pop(), 100);
        assert(amounts.length && amounts.every((n, i) => !i || amounts[i - 1] < n));
        assert.strictEqual(entry.rom, "disc/install/Setup.exe");
        const setup = {name: entry.rom, location: path.join(directory, entry.rom)};
        const env = {LD_PRELOAD: "existing.so"};
        for (const arch of ["i386", "x86_64"]) {
            await fs.outputFile(path.join(root, "lib", arch + "-linux-gnu", "installer-memory.so"), "");
        }
        assert.strictEqual(await installerEnvironment(setup, env, root), env, "Other installers keep normal RAM");
        for (const name of ["iKernel.ex_", "Setup.inx"]) {
            await fs.writeFile(path.join(path.dirname(setup.location), name), "");
        }
        const compat = await installerEnvironment(setup, env, root);
        assert.strictEqual(compat.LD_PRELOAD, root + "/$LIB/installer-memory.so:existing.so");
        assert.strictEqual(await installerEnvironment({...setup, name: "/installed/Game.exe"}, env, root), env);
        assert.strictEqual(await installerEnvironment({...setup, name: "/installed/Setup.exe"}, env, root), env);
        assert.strictEqual(env.LD_PRELOAD, "existing.so");
        assert(entry.romCandidates.includes("disc/browse.exe"));
        assert.deepStrictEqual(await fs.readFile(path.join(directory, "disc/install/game data/François.BIN")), data);
        permanent = true;
        const damaged = path.join(root, "damaged");
        await fs.mkdir(damaged);
        await assert.rejects(readWindows({device, directory: damaged}), /François.BIN/);
        fs.promises.open = open;

        // Reject a hostile Joliet name before creating a single file.
        const bytes = await fs.readFile(device);
        const pos = bytes.indexOf(Buffer.from("browse.exe", "utf16le").swap16());
        assert(pos > 0);
        Buffer.from("../bad.exe", "utf16le").swap16().copy(bytes, pos);
        const unsafe = path.join(root, "unsafe");
        await fs.mkdir(unsafe);
        await fs.writeFile(device, bytes);
        await assert.rejects(readWindows({device, directory: unsafe}), /filesystem/);
        assert.deepStrictEqual(await fs.readdir(unsafe), []);
        await fs.remove(device);
        await fs.remove(source);

        // A real drive's raw link, a user directory and a custom drive
        // mapping must all survive mounting, moving and remounting a game.
        await fs.ensureDir(path.join(devices, "e:"));
        await fs.symlink("/dev/sr0", path.join(devices, "d::"));
        await fs.writeFile(path.join(prefix, "system.reg"), '#arch=win64\n[Software\\\\Wine\\\\Drives] 123\n"f:"="hd"\n');
        await fs.writeFile(path.join(root, "wineserver"), '#!/bin/sh\ntest "$1" = "-w"\n', {mode: 0o700});
        await fs.writeFile(path.join(root, "wine"), '#!/bin/sh\necho "$*" > "$WINEPREFIX/command"\n', {mode: 0o700});
        process.env.PATH = root;
        const attach = location => attachWindowsDisc({prefix, directory: location, disc: entry.disc});
        assert.strictEqual(await attach(directory), "G:");
        assert((await fs.readFile(path.join(prefix, "command"), "utf8")).includes("/v g: /t REG_SZ /d cdrom /f /reg:64"));
        const moved = path.join(root, "Game with spaces");
        await fs.rename(directory, moved);
        assert.strictEqual(await attach(moved), "G:");
        assert.strictEqual(await fs.realpath(path.join(devices, "g:")), path.join(moved, "disc"));
        assert.strictEqual(await fs.readlink(path.join(devices, "d::")), "/dev/sr0");
        assert((await fs.stat(path.join(devices, "e:"))).isDirectory());
        await fs.symlink("/dev/sr1", path.join(devices, "g::"));
        await assert.rejects(attach(moved), /in use/);
        await assert.rejects(attachWindowsDisc({prefix, directory: moved, disc: {...entry.disc, label: "../elsewhere"}}),
            /missing or incomplete/);
        process.env.PATH = originalPath;
        if (process.env.GS_TEST_WINE_DISC === "1") await wineCheck(root, moved, entry);
    } finally {
        process.env.PATH = originalPath;
        fs.promises.open = open;
        await fs.remove(root);
    }
}

run().catch(err => { console.error(err); process.exitCode = 1; });
