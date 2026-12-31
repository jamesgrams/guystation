"use strict";

const assert = require("assert");
const {EventEmitter} = require("events");
const fs = require("fs-extra");
const os = require("os");
const path = require("path");
const {preparePcInstaller, signalWineGames, wineDisplayArgs} = require("../src/lib/pc-installer");
const {readMetadataFile, updateMetadataFile} = require("../src/lib/game-files");

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check) {
    const deadline = Date.now() + 3000;
    while (!await check()) {
        if (Date.now() > deadline) throw new Error("Timed out waiting for Wine installer detection");
        await wait(10);
    }
}

async function checkWineProcesses(root) {
    const calls = [];
    const tag = "123-456";
    const host = {root: path.join(root, "proc"), kill: (pid, signal) => calls.push([pid, signal])};
    async function add(pid, exe, session = tag, loader = "wine-preloader") {
        const dir = path.join(host.root, String(pid));
        await fs.ensureDir(dir);
        await fs.symlink("/fixture/drive_c/Games", path.join(dir, "cwd"));
        await fs.symlink("/opt/wine/bin/" + loader, path.join(dir, "exe"));
        await fs.writeFile(path.join(dir, "cmdline"), exe + "\0C:\\Games\\Another.exe\0");
        await fs.writeFile(path.join(dir, "environ"), "WINEPREFIX=/fixture\0GUYSTATION_GAME_WINDOW=" + session + "\0");
    }
    // The wrapper and the Wine services carry exactly the same marker.
    await add(301, "start.exe");
    await add(302, "C:\\windows\\system32\\start.exe");
    await add(303, "C:\\Windows\\arbitrary.exe", tag, "wine64-preloader");
    await add(304, "Z:\\helpers\\services.exe");
    await add(305, "C:\\Games\\Another.exe", tag + "0");
    await add(306, "C:\\Games\\Native.exe", tag, "other-process");
    await add(307, "C:\\Program Files (x86)\\My Game\\Game.exe");
    await add(308, "E:\\Bonus\\Other.EXE", tag, "wine64-preloader");
    await fs.mkdir(path.join(host.root, "309")); // Exit during enumeration.
    await add(310, "Puzzle.exe");
    await add(311, "services.exe");
    for (const signal of ["SIGSTOP", "SIGCONT", "SIGKILL"]) {
        assert.strictEqual(signalWineGames(tag, signal, host), 3);
        assert.deepStrictEqual(calls.splice(0).sort(), [[307, signal], [308, signal], [310, signal]]);
    }
    assert.strictEqual(signalWineGames("", "SIGKILL", host), 0);
    assert.strictEqual(signalWineGames(tag, "SIGINT", host), 0);
    assert.deepStrictEqual(calls, []);
}

async function run() {
    const display = {wineUseDesktopSize: true, installer: "disc/Install Game.exe"};
    const program = {name: "Game.exe"};
    assert.deepStrictEqual(wineDisplayArgs(display, program, "1920x1080"), ["/width", "1920", "/height", "1080"]);
    assert.deepStrictEqual(wineDisplayArgs({}, program, "1920x1080"), []);
    assert.deepStrictEqual(wineDisplayArgs(display, program, "unknown"), []);
    for (const name of [display.installer, "disc/setup.exe", "disc/setup.msi"]) {
        assert.deepStrictEqual(wineDisplayArgs(display, {name}, "1920x1080"), []);
    }
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "guystation-pc-install-"));
    const filename = path.join(root, "metadata.json");
    const prefix = path.join(root, "Test Prefix");
    const drive = path.join(prefix, "drive_c");
    const folder = path.join(drive, "Program Files (x86)", "Publisher", "My Game");
    const installer = "Setup Files/first.msi";
    const game = path.join(folder, "Bin", "MyGame.EXE");
    const tool = path.join(folder, "Editor.exe");
    const writeExe = (target, bytes) => fs.outputFile(target, Buffer.concat([Buffer.from("MZ"), Buffer.alloc(bytes)]));
    let refreshes = 0, watcher;
    async function launch(entry) {
        if (watcher) watcher.stop();
        await fs.writeJson(filename, entry);
        watcher = await preparePcInstaller({prefix, filename, game: "My Game", entry, interval: 35,
            refresh: () => { refreshes++; }});
        const child = new EventEmitter();
        watcher.start(child);
        return child;
    }
    try {
        await checkWineProcesses(root);
        // A fresh prefix may not exist until the installer starts. Wine
        // creates its own executables, and an installer may leave temp files.
        const child = await launch({rom: installer, sessions: [[10, 20]]});
        await writeExe(path.join(drive, "Program Files", "Internet Explorer", "iexplore.exe"), 9000);
        await writeExe(path.join(folder, "Unins000.exe"), 12000);
        await fs.outputFile(path.join(folder, "Readme.exe"), "This is only a text file.".repeat(10));
        await fs.outputFile(path.join(folder, "change.log"), "log");
        await writeExe(path.join(root, "outside", "Wrong.exe"), 9500);
        await fs.symlink(path.join(root, "outside"), path.join(folder, "Link"));
        await wait(90);
        assert.strictEqual(refreshes, 0);
        await writeExe(tool, 1500);
        await until(() => refreshes === 1);
        // The launcher exits before the nested game binary has appeared.
        child.emit("close");
        await writeExe(game, 750);
        await until(() => refreshes === 2);
        assert.deepStrictEqual(await readMetadataFile(filename),
            {rom: game, installer, romCandidates: [game, tool], sessions: [[10, 20]]});
        await wait(250);
        await writeExe(path.join(folder, "after.exe"), 3000);
        await wait(80);
        assert.strictEqual(refreshes, 2, "The closed installer must stop monitoring");

        // An existing publisher folder, a replaced EXE and another install
        // root should all be considered in the same pass.
        watcher.stop();
        watcher = await preparePcInstaller({prefix, filename, game: "My Game",
            entry: await readMetadataFile(filename), interval: 50, refresh: () => { refreshes++; }});
        const extra = path.join(drive, "Games", "Other.exe");
        await writeExe(extra, 4000);
        await writeExe(game, 1200);
        const fast = new EventEmitter();
        watcher.start(fast);
        fast.emit("close");
        await until(() => refreshes === 3);
        assert.deepStrictEqual((await readMetadataFile(filename)).romCandidates, [game, extra]);
        await updateMetadataFile(filename, {rom: extra});
        await writeExe(path.join(folder, "another.exe"), 5000);
        await wait(160);
        assert.strictEqual((await readMetadataFile(filename)).rom, extra, "A manual selection must win");
        assert.strictEqual(refreshes, 3);

        const deleted = await launch({rom: installer});
        await fs.unlink(filename);
        await writeExe(path.join(folder, "late.exe"), 800);
        deleted.emit("close");
        await wait(90);
        assert(!await fs.pathExists(filename), "Late installer writes must never recreate a deleted game");
    } finally {
        if (watcher) watcher.stop();
        await fs.remove(root);
    }
}

run().then(() => console.log("PC installer detection checks passed")).catch(err => {
    console.error(err);
    process.exitCode = 1;
});
