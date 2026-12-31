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
    const vdm = "C:\\windows\\system32\\winevdm.exe";
    const game = "C:\\Publisher\\Game\\Play.exe";
    await add(312, [vdm, "--app-name", game, game].join("\0"));
    await add(313, ["C:\\WINDOWS\\syswow64\\WineVDM.EXE", "--app-name", "E:\\SETUP.EXE"].join("\0"));
    await add(314, [vdm, "--app-name", "C:\\windows\\system32\\System.exe", game].join("\0"));
    await add(315, [vdm, "--app-name", "C:\\Games\\services.exe"].join("\0"));
    await add(316, [vdm, "--app-name", game].join("\0"), tag + "0");
    await add(317, vdm);
    await add(318, [vdm, "--other", "--app-name", game].join("\0"));
    await add(319, [vdm, "--app-name", "C:\\Games\\..\\windows\\Utility.exe"].join("\0"));
    await add(320, [vdm, "--app-name", "helper.exe"].join("\0"));
    for (const signal of ["SIGSTOP", "SIGCONT", "SIGKILL"]) {
        assert.strictEqual(signalWineGames(tag, signal, host), 5);
        assert.deepStrictEqual(calls.splice(0).sort(), [307, 308, 310, 312, 313].map(pid => [pid, signal]));
    }
    assert.strictEqual(signalWineGames("", "SIGKILL", host), 0);
    assert.strictEqual(signalWineGames(tag, "SIGINT", host), 0);
    assert.deepStrictEqual(calls, []);
}

function shortcut(target, unicode = false) {
    // Wine stores an ID list before LinkInfo. Target paths must come from
    // the bounded local-path fields, never the icon, description or arguments.
    const name = Buffer.from(target + "\0", unicode ? "utf16le" : "latin1");
    const header = unicode ? 36 : 28;
    const start = 0x4c + 2 + 2;
    const data = Buffer.alloc(start + header + 17 + name.length + 2);
    Buffer.from("4c0000000114020000000000c000000000000046", "hex").copy(data);
    data.writeUInt32LE(3, 20);
    data.writeUInt16LE(2, 0x4c);
    const info = data.slice(start);
    info.writeUInt32LE(info.length, 0);
    info.writeUInt32LE(header, 4);
    info.writeUInt32LE(1, 8);
    info.writeUInt32LE(header, 12);
    info.writeUInt32LE(17, header);
    info.writeUInt32LE(header + 17, unicode ? 28 : 16);
    info.writeUInt32LE(info.length - 2, unicode ? 32 : 24);
    name.copy(info, header + 17);
    return data;
}

async function checkShortcutSelection(root) {
    const prefix = path.join(root, "Shortcuts");
    const drive = path.join(prefix, "drive_c");
    const install = path.join(drive, "Program Files (x86)", "Publisher", "Soccer Mania");
    const large = path.join(install, "Game.exe");
    const small = path.join(install, "FindDisc.exe");
    const windows = "C:\\Program Files (x86)\\Publisher\\Soccer Mania\\";
    const menu = path.join(drive, "users", "player", "Start Menu", "Programs", "Publisher", "Soccer Mania");
    const shared = path.join(drive, "ProgramData", "Microsoft", "Windows", "Start Menu", "Programs");
    const filename = path.join(prefix, "metadata.json");
    const entry = {rom: "disc/Setup.exe"};
    const target = shortcut(windows + "FINDDISC.EXE");
    await fs.outputFile(path.join(menu, "Play Soccer Mania.lnk"), target);
    await fs.outputJson(filename, entry);
    const watch = () => preparePcInstaller({prefix, game: "Lego Soccer Mania", entry, filename, interval: 25, refresh: async () => {}});
    let watcher = await watch();
    try {
        await fs.outputFile(large, "MZ" + "a".repeat(500));
        await fs.outputFile(small, "MZ" + "a".repeat(100));
        await fs.outputFile(path.join(menu, "Register Soccer Mania.lnk"), target);
        await fs.outputFile(path.join(shared, "Lego Soccer Mania.lnk"), shortcut("Z:\\Other\\FindDisc.exe"));
        await fs.outputFile(path.join(menu, "Launch Soccer Mania.lnk"), target.slice(0, -10));
        watcher.start(new EventEmitter());
        await until(async () => (await readMetadataFile(filename)).rom === large);
        assert.deepStrictEqual((await readMetadataFile(filename)).romCandidates, [large, small],
            "Old, unrelated, malformed and foreign links must not affect the fallback");
        // The installer can add the real shortcut after the executables.
        await fs.outputFile(path.join(menu, "Soccer Mania.lnk"), target);
        await until(async () => (await readMetadataFile(filename)).rom === small);
        assert.deepStrictEqual((await readMetadataFile(filename)).romCandidates, [small, large]);
        watcher.stop();

        await fs.outputJson(filename, entry);
        watcher = await watch();
        await fs.appendFile(small, "x");
        await fs.appendFile(large, "x");
        await fs.outputFile(path.join(shared, "Play Lego Soccer Mania.lnk"), shortcut(windows + "FindDisc.exe", true));
        watcher.start(new EventEmitter());
        await until(async () => (await readMetadataFile(filename)).rom === small);
        await updateMetadataFile(filename, {rom: large});
        await fs.outputFile(path.join(install, "Another.exe"), "MZ" + "x".repeat(900));
        await wait(120);
        assert.strictEqual((await readMetadataFile(filename)).rom, large, "Explicit Update Game selection wins");
        watcher.stop();

        // On this disc the official shortcut hands off to another program.
        // Use its Play command and ignore a larger bundled support utility.
        entry.disc = {kind: "windows"};
        await fs.outputFile(path.join(prefix, "disc/mania.dat"), "fixture");
        await fs.outputFile(path.join(prefix, "disc/Mania/CD/mania.dat"), "fixture");
        const launcher = Buffer.alloc(256);
        launcher.write("MZ");
        launcher.writeUInt32LE(64, 0x3c);
        launcher.write("PE", 64);
        launcher.writeUInt16LE(0x14c, 68);
        launcher.writeUInt16LE(0x10b, 88);
        launcher.write("Game.EXE\0Mania\\CD\\\0", 128);
        await fs.outputFile(path.join(prefix, "disc/AutoRun.exe"), launcher);
        await fs.outputJson(filename, entry);
        watcher = await watch();
        await fs.appendFile(small, "x");
        await fs.appendFile(large, "x");
        await fs.outputFile(path.join(install, "Support", "Utility.exe"), "MZ" + "x".repeat(4096));
        await fs.outputFile(path.join(menu, "Soccer Mania.lnk"), target);
        watcher.start(new EventEmitter());
        await until(async () => (await readMetadataFile(filename)).rom === large);
        assert.strictEqual((await readMetadataFile(filename)).romCandidates[1], small);
        watcher.stop();

        delete entry.disc;
        await fs.outputJson(filename, entry);
        watcher = await watch();
        await fs.appendFile(small, "x");
        await fs.appendFile(large, "x");
        await fs.appendFile(path.join(install, "Support", "Utility.exe"), "x");
        watcher.start(new EventEmitter());
        await until(async () => (await readMetadataFile(filename)).rom === large);
        await fs.outputFile(path.join(drive, "users", "Public", "Desktop", "Lego Soccer Mania.lnk"), target);
        await until(async () => (await readMetadataFile(filename)).rom === small);
    } finally { watcher.stop(); }
}

async function checkLegacyInstall(root) {
    const prefix = path.join(root, "Legacy");
    const drive = path.join(prefix, "drive_c");
    const folder = path.join(drive, "PUBLISHER", "READING");
    const menu = path.join(drive, "Users", "player", "Start Menu", "Programs", "Publisher");
    const filename = path.join(prefix, "metadata.json");
    const entry = {rom: "disc/Setup.exe", disc: {kind: "windows"}};
    const legacy = async (file, size = 4096) => {
        const data = Buffer.alloc(size);
        data.write("MZ");
        data.writeUInt32LE(0x40, 0x3c);
        data.write("NE", 0x40);
        await fs.outputFile(file, data);
    };
    const link = (name, target) => fs.outputFile(path.join(menu, name + ".lnk"),
        shortcut("C:\\PUBLISHER\\READING\\" + target));
    const main = path.join(folder, "ZREAD.EXE");
    const demo = path.join(folder, "YREAD.EXE");
    await fs.outputJson(filename, entry);
    await legacy(path.join(folder, "Existing.exe"));
    const watcher = await preparePcInstaller({prefix, game: "My library title", entry, filename,
        interval: 25, refresh: async () => {}});
    try {
        for (const dir of ["Windows", "WINNT", "Temp", "Users/player", "Documents and Settings/User",
            "ProgramData", "Program Files/Common Files", "System Volume Information", "Tools", "$Recycle.Bin"]) {
            await legacy(path.join(drive, dir, "Utility.exe"));
        }
        for (const name of ["REGISTER.EXE", "UNWISE.EXE", "UNINST.EXE"]) await legacy(path.join(folder, name));
        await legacy(path.join(root, "external", "Other.exe"));
        await fs.symlink(path.join(root, "external"), path.join(drive, "Link"));
        await fs.symlink(path.join(root, "external", "Other.exe"), path.join(folder, "Linked.exe"));
        await legacy(main, 512);
        await legacy(demo, 1024);
        await link("Reading Adventure", "ZREAD.EXE");
        await link("Math Adventure Demo", "YREAD.EXE");
        await link("Reading Adventure Uninstaller", "UNINST.EXE");
        const foreign = path.join(root, "external", "My library title.lnk");
        await fs.writeFile(foreign, shortcut("C:\\PUBLISHER\\READING\\YREAD.EXE"));
        await fs.symlink(foreign, path.join(menu, "My library title.lnk"));
        await fs.symlink(path.dirname(foreign), path.join(drive, "Users", "player", "Desktop"));
        // A renamed library entry may not match any shortcut exactly.
        // A larger demo should still lose to the main 16-bit game.
        watcher.start(new EventEmitter());
        await until(async () => (await readMetadataFile(filename)).rom === main);
        assert.deepStrictEqual((await readMetadataFile(filename)).romCandidates, [main, demo]);
    } finally { watcher.stop(); }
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
        await checkShortcutSelection(root);
        await checkLegacyInstall(root);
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
