"use strict";

const assert = require("assert");
const fs = require("fs-extra");
const path = require("path");
const os = require("os");
const execFile = require("util").promisify(require("child_process").execFile);
const {scanWindows, readWindows, ensureWinePrefix, prepareWindowsGame, attachWindowsDisc, windowsDiscProfile, windowsDiscEnvironment, windowsDiscGame,
    startDiscDesktop, installerEnvironment} = require("../src/lib/disc-windows");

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

    const host = {...process.env, GUYSTATION_GAME_WINDOW: process.pid + "-" + Date.now()};
    delete host.PULSE_SERVER;
    const pulse = {PULSE_RUNTIME_PATH: path.join(root, "desktop-pulse")};
    const desktop = await startDiscDesktop(host, pulse);
    try {
        assert.notStrictEqual(desktop.env.DISPLAY, host.DISPLAY);
        assert.strictEqual(desktop.env.PULSE_SERVER, "unix:" + path.join(pulse.PULSE_RUNTIME_PATH, "native"));
        assert.strictEqual(host.PULSE_SERVER, undefined);
        assert.strictEqual((await fs.stat(desktop.env.XAUTHORITY)).mode & 0o777, 0o600);
        const {stdout} = await execFile("wmctrl", ["-m"], {env: desktop.env});
        assert(stdout.includes("Openbox"));
        const window = (await execFile("xdotool", ["search", "--onlyvisible", "--class", "^Xephyr$"], {env: host})).stdout.trim();
        const pid = (await execFile("xdotool", ["getwindowpid", window], {env: host})).stdout.trim();
        const vars = (await fs.readFile("/proc/" + pid + "/environ", "utf8")).split("\0");
        assert(vars.includes("GUYSTATION_GAME_WINDOW=" + host.GUYSTATION_GAME_WINDOW));
        const vol = await execFile("wine", ["cmd", "/c", "vol", drive], {env: desktop.env});
        assert(vol.stdout.toLowerCase().includes(entry.disc.label.toLowerCase()));
        await execFile("wineserver", ["-w"], {env: desktop.env});
    } finally {
        await desktop.stop();
        await desktop.stop();
    }
    assert(!await fs.pathExists(desktop.env.XAUTHORITY));
    const explicit = await startDiscDesktop({...host, PULSE_SERVER: "unix:/custom/pulse/native"}, pulse);
    try {
        assert.strictEqual(explicit.env.PULSE_SERVER, "unix:/custom/pulse/native");
    } finally {
        await explicit.stop();
    }

    for (const [depth, width, height, visual] of [[8, 640, 480, "PseudoColor"], [24, 1024, 768, "TrueColor"]]) {
        const display = await startDiscDesktop(host, pulse, depth);
        try {
            assert.notStrictEqual(display.env.DISPLAY, host.DISPLAY);
            assert.strictEqual((await fs.stat(display.env.XAUTHORITY)).mode & 0o777, 0o600);
            const guest = {env: {...display.env, LC_ALL: "C"}};
            const {stdout} = await execFile("xwininfo", ["-root"], guest);
            for (const [key, value] of Object.entries({Width: width, Height: height, Depth: depth, "Visual Class": visual})) {
                assert.match(stdout, new RegExp(key + ": " + value + "$", "m"));
            }
            assert((await execFile("wmctrl", ["-m"], guest)).stdout.includes("Openbox"));
            const window = (await execFile("xdotool", ["search", "--onlyvisible", "--name", "^GuyStation PC$"], {env: host})).stdout.trim();
            assert.match(window, /^\d+$/);
            const pid = (await execFile("xdotool", ["getwindowpid", window], {env: host})).stdout.trim();
            assert.match(pid, /^[1-9]\d*$/);
            const vars = (await fs.readFile("/proc/" + pid + "/environ", "utf8")).split("\0");
            assert(vars.includes("GUYSTATION_GAME_WINDOW=" + host.GUYSTATION_GAME_WINDOW));
            if (depth === 24) await checkScaledPointer(root, host, window, guest);
        } finally {
            await display.stop();
        }
        assert(!await fs.pathExists(display.env.XAUTHORITY));
    }
}

async function checkScaledPointer(root, host, window, guest) {
    // Draw fixed-size pictures without involving Wine or a window manager.
    const bitmap = path.join(root, "game.xbm");
    async function draw(width, height) {
        const border = ("0x00,".repeat(16) + "\n").repeat(8 * (768 - height) / 2);
        const side = "0x00,".repeat((1024 - width) / 16) + "\n";
        const row = side + ("0xff,".repeat(10) + "\n").repeat(width / 80) + side;
        await fs.writeFile(bitmap, "#define game_width 1024\n#define game_height 768\nstatic unsigned char game_bits[] = {\n" +
            border + row.repeat(height) + border + "};\n");
        await execFile("xsetroot", ["-fg", "red", "-bg", "black", "-bitmap", bitmap], guest);
    }
    const mouse = async (...args) => (await execFile("xdotool", args, {env: host})).stdout;
    await mouse("windowfocus", window);
    const size = await mouse("getwindowgeometry", "--shell", window);
    const w = Number(size.match(/WIDTH=(\d+)/)[1]), h = Number(size.match(/HEIGHT=(\d+)/)[1]);
    const left = Math.max(0, Math.floor((w - h * 4 / 3) / 2));
    const top = Math.max(0, Math.floor((h - w * 3 / 4) / 2));
    async function checkCorner(x, y) {
        let position;
        for (let i = 0; i < 40; ++i) {
            await new Promise(resolve => setTimeout(resolve, 75));
            position = (await execFile("xdotool", ["getmouselocation"], guest)).stdout;
            const match = position.match(/x:(\d+) y:(\d+)/);
            if (match && Math.abs(match[1] - x) < 10 && Math.abs(match[2] - y) < 10) return;
        }
        assert.fail("Expected the guest pointer near " + x + "," + y + ", got " + position);
    }
    await mouse("mousemove", "--window", window, String(left + 2), String(top + 2));
    await checkCorner(0, 0);
    await draw(640, 480);
    await checkCorner(192, 144);
    await execFile("xsetroot", ["-solid", "black"], guest);
    await new Promise(resolve => setTimeout(resolve, 550));
    await checkCorner(192, 144); // Don't zoom out during a fade.
    await draw(800, 600);
    await checkCorner(112, 84);
    await execFile("xsetroot", ["-mod", "2", "2"], guest);
    await checkCorner(0, 0);
}

function pe32(...strings) {
    const data = Buffer.alloc(312);
    data.write("MZ");
    data.writeUInt32LE(64, 0x3c);
    data.write("PE", 64);
    data.writeUInt16LE(0x14c, 68);
    data.writeUInt16LE(224, 84);
    data.writeUInt16LE(0x10b, 88);
    data.writeUInt16LE(4, 136); // Windows 4.0 GUI
    data.writeUInt16LE(2, 156);
    return Buffer.concat([data, Buffer.from(strings.join("\0") + "\0")]);
}

async function checkGameProfiles(root, moved, drive, winePrefix, entry) {
    const prefix = path.join(root, "Wine");
    const media = {label: "Generic disc", serial: "1234abcd"};
    const setup = {name: "disc/installer.exe", location: path.join(root, "installer.exe")};
    const legacy = Buffer.alloc(128);
    legacy.write("MZ");
    legacy.writeUInt32LE(64, 60);
    legacy.write("NE", 64);
    legacy[118] = 1; // OS/2, not Windows
    await fs.writeFile(setup.location, legacy);
    assert.deepStrictEqual(await windowsDiscProfile(prefix, media, setup), {prefix});
    legacy[118] = 2;
    await fs.writeFile(setup.location, legacy);
    const older = await windowsDiscProfile(prefix, media, setup);
    assert(older.win95 && !older.indexed && older.prefix !== prefix);
    assert.notStrictEqual((await windowsDiscProfile(prefix, {...media, serial: "00000001"}, setup)).prefix, older.prefix);
    const gamePath = path.join(older.prefix, "drive_c", "Publisher", "book.exe");
    const rom = {name: gamePath, location: gamePath};
    await fs.outputFile(gamePath, pe32("256 colors"));
    assert.deepStrictEqual(await windowsDiscProfile(prefix, media, rom), older, "A Win32 game can have a Win16 installer");
    await fs.writeFile(gamePath, Buffer.concat([legacy, Buffer.from("Requires 256 colors")]));
    const profile = await windowsDiscProfile(prefix, media, rom);
    assert.deepStrictEqual(profile, {...older, indexed: true});
    const miles = Buffer.from("\x05MSS16\x0fAIL_WAVEOUTOPEN");
    const streaming = Buffer.from("\x16AIL_LOAD_SAMPLE_BUFFER");
    await fs.appendFile(gamePath, miles);
    assert.deepStrictEqual(await windowsDiscProfile(prefix, media, rom), profile, "Do not change non-streaming audio");
    await fs.appendFile(gamePath, streaming);
    const streamingProfile = await windowsDiscProfile(prefix, media, rom);
    assert.deepStrictEqual(streamingProfile, {...profile, milesStreaming: true});
    await fs.writeFile(gamePath, Buffer.concat([pe32("MSS16"), miles, streaming]));
    assert.deepStrictEqual(await windowsDiscProfile(prefix, media, rom), older, "Leave Win32 audio alone");
    // Stand in for a previously initialized profile and test the whole
    // launch path without requiring the optional indexed display modules.
    const legacyDisc = await windowsDiscProfile(winePrefix, entry.disc, setup);
    const installedBook = path.join(legacyDisc.prefix, "drive_c", "Publisher", "Read.exe");
    await fs.outputFile(installedBook, Buffer.concat([legacy, miles, streaming]));
    await fs.ensureDir(path.join(legacyDisc.prefix, "dosdevices"));
    await fs.outputFile(path.join(legacyDisc.prefix, "system.reg"), "#arch=win32\n");
    await fs.outputFile(path.join(legacyDisc.prefix, ".guystation-win95"), "");
    const book = overrides => prepareWindowsGame({prefix: winePrefix, directory: moved, entry: {...entry, ...overrides},
        rom: {name: installedBook, location: installedBook}});
    assert.strictEqual((await book({})).settings.wineAudioLatencyMs, undefined);
    assert.strictEqual((await book({wineAudioLatencyMs: 75})).settings.wineAudioLatencyMs, 75);
    assert.strictEqual(entry.wineAudioLatencyMs, undefined, "Detection must not mutate the library entry");
    assert.deepStrictEqual(await windowsDiscProfile(prefix, media, {...setup, name: "/existing/Game.exe"}), {prefix});
    const host = {HOME: root, WINEPATH: "C:\\Extra", WINEDLLOVERRIDES: "extra=n"};
    const normal = await windowsDiscEnvironment(host, {prefix});
    assert.deepStrictEqual(normal, {...host, WINEPREFIX: prefix});
    const install = await windowsDiscEnvironment(host, older);
    assert.strictEqual(install.WINEARCH, "win32");
    assert.strictEqual(install.WINEPATH, host.WINEPATH);
    assert.strictEqual(install.CUPS_SERVER, "/dev/null");
    await assert.rejects(windowsDiscEnvironment(host, profile, root), /256-color support/);
    await fs.writeFile(path.join(root, "indexed-display"), "fixture", {mode: 0o700});
    for (const file of ["gdi.exe16", "user.exe16"]) await fs.outputFile(path.join(root, "win16", file), "fixture");
    const env = await windowsDiscEnvironment(host, profile, root);
    assert.strictEqual(env.WINEPREFIX, older.prefix);
    assert(env.WINEPATH.endsWith("\\win16;C:\\Extra"));
    assert.strictEqual(env.WINEDLLOVERRIDES, "gdi.exe16,user.exe16=n,b;extra=n");
    const audio = path.join(root, "win16", "audio");
    await fs.outputFile(path.join(audio, "mmsystem.dll16"), "fixture");
    assert.deepStrictEqual(await windowsDiscEnvironment(host, streamingProfile, root), env,
        "An incomplete audio build should fall back to Wine");
    await fs.outputFile(path.join(audio, "gswinmm.dll"), "fixture");
    const stream = await windowsDiscEnvironment(host, streamingProfile, root);
    assert.strictEqual(stream.WINEDLLOVERRIDES, "mmsystem.dll16=n,b;" + env.WINEDLLOVERRIDES);
    assert.strictEqual(stream.WINEPATH, "Z:" + audio.replace(/\//g, "\\") + ";" + env.WINEPATH);
    assert.strictEqual(stream.PULSE_LATENCY_MSEC, host.PULSE_LATENCY_MSEC);
    assert.deepStrictEqual(await windowsDiscEnvironment(host, profile, root), env, "Other Win16 games keep stock sound");
    assert.strictEqual(host.WINEARCH, undefined);

    const disc = path.join(moved, "disc");
    const launch = (file, overrides = {}) => prepareWindowsGame({
        prefix: winePrefix, directory: moved, entry: {...entry, ...overrides},
        rom: {name: "/home/other-player/" + path.basename(file), location: file}
    });
    const installed = path.join(root, "installed", "GAME.EXE");
    const graphics = ["Direct3DCreate8", "D3D8.dll"];
    const loader = path.join(disc, "AutoRun.exe");
    const marker = path.join(disc, "Arena", "cd", "ARENA.DAT");
    await fs.outputFile(installed, pe32(...graphics, "ARENA.DAT"));
    assert.strictEqual(await windowsDiscGame(moved, installed), undefined);
    await fs.outputFile(path.join(disc, "arena.dat"), "fixture");
    await fs.outputFile(marker, "fixture");
    assert.strictEqual(await windowsDiscGame(moved), undefined, "Matching files alone are not a launcher");
    await fs.outputFile(loader, pe32("Game.exe", "Other\\CD\\"));
    assert.strictEqual(await windowsDiscGame(moved), undefined);
    await fs.outputFile(loader, pe32("Game.exe", "Arena\\CD\\"));
    assert.deepStrictEqual(await windowsDiscGame(moved), {executable: "game.exe"});
    const game = await windowsDiscGame(moved, installed);
    assert.strictEqual(game.executable, "game.exe");
    assert.strictEqual(game.desktop, true);
    assert.strictEqual(drive + game.dataPath, "G:\\Arena\\cd\\");
    const cdLaunch = await launch(installed);
    assert.strictEqual(cdLaunch.env.WINEPREFIX, winePrefix);
    assert.strictEqual(cdLaunch.dataPath, "G:\\Arena\\cd\\");
    assert(cdLaunch.desktop && !cdLaunch.indexed);
    await fs.outputFile(marker, "another disc");
    assert.strictEqual(await windowsDiscGame(moved, installed), undefined);
    await fs.unlink(marker);
    await fs.symlink(path.join(disc, "arena.dat"), marker);
    assert.strictEqual(await windowsDiscGame(moved), undefined, "Do not follow a symlinked marker");

    const racer = path.join(root, "installed", "Different Name.exe");
    const options = [...graphics, "/height", "/width", "/windowed", "DSOUND.dll"];
    await fs.outputFile(racer, pe32(...graphics, "/height", "/widthHint", "/windowed"));
    assert.strictEqual(await windowsDiscGame(moved, racer), undefined, "Require complete switches");
    await fs.outputFile(racer, pe32(...options));
    assert.deepStrictEqual(await windowsDiscGame(moved, racer),
        {executable: "different name.exe", wineUseDesktopSize: true});
    const sound = ["/highqualitysound", "/lowqualitysound"];
    await fs.outputFile(racer, pe32(...options, ...sound));
    assert.deepStrictEqual(await windowsDiscGame(moved, racer),
        {executable: "different name.exe", wineUseDesktopSize: true, wineAudioLatencyMs: 60});
    const automatic = await launch(racer);
    assert.strictEqual(automatic.dataPath, undefined);
    assert(!automatic.desktop && !automatic.indexed);
    assert.strictEqual(automatic.settings.wineAudioLatencyMs, 60);
    assert.strictEqual(automatic.settings.wineUseDesktopSize, true);
    const explicit = await launch(racer, {wineAudioLatencyMs: 85, wineUseDesktopSize: false});
    assert.strictEqual(explicit.settings.wineAudioLatencyMs, 85);
    assert.strictEqual(explicit.settings.wineUseDesktopSize, false);
    const installer = await launch(racer, {installer: "/home/other-player/" + path.basename(racer)});
    assert.strictEqual(installer.settings.wineUseDesktopSize, undefined, "Never pass game arguments to setup");
    await fs.outputFile(racer, Buffer.from("\0" + options.concat(sound).join("\0") + "\0"));
    assert.strictEqual(await windowsDiscGame(moved, racer), undefined, "Reject text disguised as an executable");

    const bitmap = path.join(root, "installed", "Art.exe");
    const wing = ["WING32.DLL", "WinGCreateDC", "WinGCreateBitmap", "WinGBitBlt"];
    const gdi = ["GDI32.dll", "WINMM.dll", "\x01\x02CreateDIBSection", "SelectPalette"];
    const portable = (overrides = {}) => prepareWindowsGame({prefix: winePrefix, entry: overrides,
        rom: {name: "Art.exe", location: bitmap}});
    await fs.outputFile(bitmap, pe32(...wing));
    const scaled = await launch(bitmap);
    assert(scaled.desktop && !scaled.indexed);
    assert.strictEqual(scaled.scaledDepth, 24);
    assert.strictEqual((await portable()).scaledDepth, 24, "Direct EXEs use the same display as disc installs");
    assert(!(await portable({installer: "Art.exe"})).desktop);
    assert(!(await portable({wineUseDesktopSize: true})).desktop);
    await fs.outputFile(path.join(root, "installed", "SETUP.EXE"), pe32(...wing));
    assert.strictEqual(await windowsDiscGame(moved, path.join(root, "installed", "SETUP.EXE")), undefined);
    await fs.outputFile(bitmap, pe32(...gdi));
    assert.strictEqual((await portable()).scaledDepth, 24, "Recognize palette-based GDI without WinG");
    for (const driver of ["DDRAW.DLL", "D3D8.dll", "OPENGL32.dll", "d3d11.dll"]) {
        await fs.outputFile(bitmap, pe32(...wing, ...gdi, driver));
        assert(!(await portable()).desktop, "Don't force a software display for " + driver);
    }
    const recent = pe32(...gdi);
    recent.writeUInt16LE(6, 136);
    await fs.outputFile(bitmap, recent);
    assert(!(await portable()).desktop, "Modern GUI programs may use the same bitmap functions");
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
        // A direct EXE or winecfg may be the first action on this host.
        const ordinary = path.join(root, "new home", ".wine");
        await ensureWinePrefix(ordinary);
        assert.strictEqual((await fs.stat(ordinary)).mode & 0o777, 0o700);
        const existing = path.join(root, "existing");
        await fs.mkdir(existing, {mode: 0o750});
        const previous = await fs.stat(existing);
        await ensureWinePrefix(existing);
        assert.strictEqual((await fs.stat(existing)).mode, previous.mode);
        const occupied = path.join(root, "file");
        await fs.writeFile(occupied, "keep");
        await assert.rejects(ensureWinePrefix(occupied), /Wine folder/);
        assert.strictEqual(await fs.readFile(occupied, "utf8"), "keep");
        if (process.geteuid() !== 0) {
            const locked = path.join(root, "read only");
            await fs.mkdir(locked, {mode: 0o500});
            await assert.rejects(ensureWinePrefix(locked), /permissions/);
        }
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

        // Simulate the paired Mac resource and Windows data records of a
        // hybrid CD. Only the associated file flag permits a duplicate name.
        await execFile("genisoimage", ["-quiet", "-V", "HYBRID", "-o", device, source]);
        const hybrid = await fs.readFile(device);
        const sector = 2048;
        const rootOffset = hybrid.readUInt32LE(16 * sector + 156 + 2) * sector;
        const record = hybrid.indexOf("BROWSE.EXE;1", rootOffset) - 33;
        assert(record > rootOffset && record < rootOffset + sector);
        const length = hybrid[record];
        hybrid.copyWithin(record + length, record, rootOffset + sector - length);
        hybrid[record + 25] |= 0x04;
        hybrid.writeUInt32LE(1, record + 10);
        hybrid.writeUInt32BE(1, record + 14);
        await fs.writeFile(device, hybrid);
        const copied = path.join(root, "hybrid");
        await fs.mkdir(copied);
        await readWindows({device, directory: copied});
        assert.strictEqual((await fs.stat(path.join(copied, "disc", "BROWSE.EXE"))).size, 2000);
        hybrid[record + 25] &= ~0x04;
        await fs.writeFile(device, hybrid);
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
        // Wine refuses to create a missing prefix if its parent belongs to
        // another user, as on a station started through sudo.
        const fresh = path.join(root, "new Win95 prefix");
        await fs.writeFile(path.join(root, "wineboot"), `#!/bin/sh
set -e
test -d "$WINEPREFIX" && test "$WINEARCH" = win32 || exit 1
/bin/mkdir "$WINEPREFIX/dosdevices"
echo '#arch=win32' > "$WINEPREFIX/system.reg"
`, {mode: 0o700});
        await fs.writeFile(path.join(root, "winecfg"), '#!/bin/sh\ntest "$2" = win95\n', {mode: 0o700});
        const firstLaunch = () => attachWindowsDisc({prefix: fresh, directory, disc: entry.disc, win95: true});
        assert.strictEqual(await firstLaunch(), "D:");
        assert.strictEqual((await fs.stat(fresh)).mode & 0o777, 0o700);
        assert.strictEqual(await fs.realpath(path.join(fresh, "dosdevices/d:")), path.join(directory, "disc"));
        assert.strictEqual(await firstLaunch(), "D:", "An existing installation should not be initialized again");
        const attach = location => attachWindowsDisc({prefix, directory: location, disc: entry.disc});
        assert.strictEqual(await attach(directory), "G:");
        assert((await fs.readFile(path.join(prefix, "command"), "utf8")).includes("/v g: /t REG_SZ /d cdrom /f /reg:64"));
        const moved = path.join(root, "Game with spaces");
        await fs.rename(directory, moved);
        assert.strictEqual(await attach(moved), "G:");
        assert.strictEqual(await windowsDiscGame(moved), undefined);
        await checkGameProfiles(root, moved, await attach(moved), prefix, entry);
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
