const fs = require("fs");
const path = require("path");
const {EventEmitter} = require("events");
const {spawn, execFile} = require("child_process");
const exec = require("util").promisify(execFile);

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const commandOptions = {timeout: 4000, maxBuffer: 4 * 1024 * 1024};

async function readAccount(username) {
    const {stdout} = await exec("getent", ["--", "passwd", username], commandOptions);
    const [name, , uid, gid, , home] = stdout.trim().split(":");
    if( name !== username || !Number(uid) || (process.getuid() && process.getuid() !== Number(uid)) ) {
        throw new Error("Steam must run in the player's desktop account");
    }
    return {name, uid: Number(uid), gid: Number(gid), home};
}

async function dispatch(account, launcher, appId) {
    // This URI is the Library action in Steam's own desktop entry.
    let command, args = appId === null ? ["steam://open/games"] : ["-silent", "-applaunch", appId];
    const runtime = "/run/user/" + account.uid;
    const bus = "unix:path=" + path.join(runtime, "bus");
    const managerEnv = ["XDG_RUNTIME_DIR=" + runtime, "DBUS_SESSION_BUS_ADDRESS=" + bus];
    const desktop = [];
    for( const key of ["DISPLAY", "XAUTHORITY", "PULSE_SERVER", "PULSE_RUNTIME_PATH", "PULSE_COOKIE",
        "PULSE_SINK", "PULSE_SOURCE", "XDG_SESSION_TYPE", "WAYLAND_DISPLAY", "LIBGL_ALWAYS_SOFTWARE"] ) {
        if( process.env[key] ) desktop.push(key + "=" + process.env[key]);
    }
    let env = process.env;
    if( launcher === "snap" ) {
        // Snap must be able to place the client in a tracked user cgroup. A
        // sudo-launched server can have the correct UID and still be outside it.
        // --wait supplies the dispatch status for diagnostics if no game appears.
        command = "/usr/bin/systemd-run";
        args = ["--user", "--wait", "--collect", "--quiet", ...managerEnv.concat(desktop).map(value => "--setenv=" + value),
            "/usr/bin/snap", "run", "steam", ...args];
        env = {...env, XDG_RUNTIME_DIR: runtime, DBUS_SESSION_BUS_ADDRESS: bus};
    } else {
        for( const executable of ["/usr/bin/steam", "/usr/games/steam"] ) {
            try { await fs.promises.access(executable, fs.constants.X_OK); command = executable; break; }
            catch(err) { if( err.code !== "ENOENT" ) throw err; }
        }
        if( !command ) throw new Error("The native Steam launcher is missing");
    }

    // sudo supplies the player's supplementary GPU/input groups. Pass only desktop
    // connection settings across the privilege boundary and use the player's home.
    if( process.getuid() === 0 ) {
        const context = launcher === "snap" ? managerEnv : ["XDG_RUNTIME_DIR=" + runtime, ...desktop];
        if( launcher !== "snap" ) {
            const sessionBus = fs.existsSync(path.join(runtime, "bus")) ? bus : process.env.DBUS_SESSION_BUS_ADDRESS;
            if( sessionBus ) context.push("DBUS_SESSION_BUS_ADDRESS=" + sessionBus);
        }
        args = ["-n", "-H", "-u", account.name, "--", "/usr/bin/env", ...context, command, ...args];
        command = "/usr/bin/sudo";
    }
    const child = spawn(command, args, {detached: true, stdio: "ignore", cwd: account.home, env});
    // Supported Node versions expose the PID immediately on spawn success.
    // A failed spawn has no PID and reports the actual error on the next tick.
    if( !child.pid ) await new Promise((resolve, reject) => child.once("error", reject));
    child.unref();
    return child;
}

async function isGameReaper(pid, appId) {
    try {
        const argv = (await fs.promises.readFile("/proc/" + pid + "/cmdline", "utf8")).split("\0");
        return path.basename(argv[0]) === "reaper" && argv[1] === "SteamLaunch" && argv[2] === "AppId=" + appId;
    } catch(err) {
        if( ["ENOENT", "ESRCH", "EACCES"].includes(err.code) ) return false;
        throw err;
    }
}

// Steam launches each game's runtime under its own reaper. Its lifetime spans
// shell launchers, Proton children, and replacement windows.
async function inspectGame(appId, uid) {
    const {stdout} = await exec("ps", ["-u", String(uid), "-o", "pid=,ppid=,stat=,comm="], commandOptions).catch(err => {
        if( err.code === 1 && !err.stdout && !err.stderr ) return {stdout: ""};
        throw err;
    });
    const children = new Map(), reapers = [];
    for( const line of stdout.trim().split("\n") ) {
        const [pid, parent, state, name] = line.trim().split(/\s+/);
        if( !state || state.startsWith("Z") ) continue;
        if( !children.has(parent) ) children.set(parent, []);
        children.get(parent).push(pid);
        if( name === "reaper" && await isGameReaper(pid, appId) ) reapers.push(pid);
    }
    const members = new Set(reapers);
    for( const pid of members ) {
        for( const child of children.get(pid) || [] ) members.add(child);
    }
    const listing = await exec("wmctrl", ["-lpGx"], commandOptions);
    const windows = [], candidates = [];
    for( const line of listing.stdout.trim().split("\n") ) {
        const [id, , pid, left, top, width, height, windowClass = ""] = line.trim().split(/\s+/, 8);
        if( !/^0x[0-9a-f]+$/i.test(id) ) continue;
        const window = {id, area: Number(width) * Number(height), left: Number(left), top: Number(top), windowClass};
        // Proton can report a PID from the game's namespace; it also tags its WM_CLASS.
        const classes = windowClass.toLowerCase().split(".");
        if( members.has(pid) || classes.includes("steam_app_" + appId) ) windows.push(window);
        else candidates.push(window);
    }
    // Some runtime/container windows expose a namespace-local PID and set
    // STEAM_GAME on X11 instead of adding the AppID to the window class.
    if( !windows.length && reapers.length ) {
        for( const window of candidates ) {
            const property = await exec("xprop", ["-id", window.id, "STEAM_GAME"], commandOptions).catch(() => null);
            const value = property && property.stdout.match(/^STEAM_GAME\(CARDINAL\) = ([0-9]+)\s*$/);
            if( value && value[1] === appId ) windows.push(window);
        }
    }
    windows.sort((a, b) => b.area - a.area);
    return {alive: reapers.length > 0 || windows.length > 0, windows, reapers, members};
}

// Read immediately before signaling. Window PIDs may be from a Snap or
// Proton namespace, so only use host PIDs under the AppID's verified reaper.
function processInfo(pid, uid) {
    if( !/^[1-9]\d*$/.test(pid) || Number(pid) <= 1 || Number(pid) === process.pid ) return;
    const dir = "/proc/" + pid;
    try {
        if( fs.statSync(dir).uid !== uid ) return;
        const stat = fs.readFileSync(dir + "/stat", "utf8");
        // comm can contain spaces and parentheses. starttime is field 22.
        const end = stat.lastIndexOf(")");
        const fields = stat.slice(end + 2).split(" ");
        if( !fields[19] || /[ZX]/.test(fields[0]) ) return;
        return {name: stat.slice(stat.indexOf("(") + 1, end), state: fields[0], parent: fields[1], started: fields[19]};
    } catch(err) {
        if( err.code !== "ENOENT" && err.code !== "ESRCH" ) throw err;
    }
}

async function inspectLibrary(uid) {
    const listing = await exec("wmctrl", ["-lpGx"], commandOptions);
    const windows = [];
    for( const line of listing.stdout.trim().split("\n") ) {
        const [id, , pid, , , width, height, windowClass, , ...title] = line.trim().split(/\s+/);
        if( !/^0x[0-9a-f]+$/i.test(id) || !/^(steam|steamwebhelper)\.(steam|steamwebhelper)$/i.test(windowClass) ) continue;
        if( !/^Steam(?:\s*[-–—]\s*Library| Library)?$/i.test(title.join(" ")) ) continue;
        if( Number(pid) > 0 ) {
            const owner = await fs.promises.stat("/proc/" + pid).catch(() => null);
            if( owner && owner.uid !== uid ) continue;
        }
        // Friends, login, Steam dialogs, and game windows can share a class
        // with the client. Only the non-transient main window hosts the Library.
        const props = await exec("xprop", ["-id", id, "WM_TRANSIENT_FOR", "_NET_WM_WINDOW_TYPE", "STEAM_GAME"], commandOptions).catch(() => null);
        if( !props ) continue; // the window may have closed during inspection
        const transient = props.stdout.match(/WM_TRANSIENT_FOR\(WINDOW\).*# (0x[0-9a-f]+)/i);
        const type = props.stdout.match(/_NET_WM_WINDOW_TYPE\(ATOM\) = ([^\n]+)/);
        const game = props.stdout.match(/STEAM_GAME\(CARDINAL\) = (\d+)/);
        if( transient && Number(transient[1]) ) continue;
        if( type && !type[1].includes("_NET_WM_WINDOW_TYPE_NORMAL") ) continue;
        // The current Steam client tags its own main UI with AppID 769.
        if( game && !["0", "769"].includes(game[1]) ) continue;
        windows.push({id, area: Number(width) * Number(height)});
    }
    windows.sort((a, b) => b.area - a.area);
    return {alive: windows.length > 0, windows};
}

// Only use a game's own shortcut when both its Steam AppID and window match.
// Forcing fullscreen through the WM leaves Undertale's surface at 640x480.
const fullscreenShortcuts = {
    "391540": {title: "UNDERTALE", key: "F4"}
};

async function checkGameFullscreen(id, shortcut) {
    const {stdout} = await exec("xprop", ["-id", id, "WM_NAME", "_NET_WM_STATE"], commandOptions);
    const title = stdout.match(/^WM_NAME\([^)]+\) = "(.*)"$/m);
    if( !title || title[1] !== shortcut.title ) return false;
    if( /\b_NET_WM_STATE_FULLSCREEN\b/.test(stdout) ) return true;
    await exec("xdotool", ["key", "--window", id, "--delay", "100", shortcut.key], commandOptions);
    return false;
}

const linux = {
    readAccount, dispatch, inspectGame, inspectLibrary, isGameReaper, processInfo, checkGameFullscreen,
    signal(pid, signal) {
        try { process.kill(Number(pid), signal); }
        catch(err) { if( err.code !== "ESRCH" ) throw err; }
    },
    async prepareControllerSettings(account) {
        const args = ["/usr/bin/python3", path.resolve(__dirname, "../../scripts/steam-controller-settings.py")];
        const result = process.getuid() === 0
            ? await exec("/usr/bin/sudo", ["-n", "-H", "-u", account.name, "--", ...args], commandOptions)
            : await exec(args[0], args.slice(1), commandOptions);
        if( result.stderr ) console.warn(result.stderr.trim());
    },
    activate: id => exec("wmctrl", ["-ia", id], commandOptions),
    close: id => exec("wmctrl", ["-ic", id], commandOptions),
    minimize: id => exec("xdotool", ["windowminimize", id], commandOptions),
    sleep,
    startupTimeout: 90000, quitTimeout: 10000, pollInterval: 1000
};

async function launchSteamSession({appId, username, launcher}, platform = linux) {
    appId = String(appId);
    if( !/^[1-9][0-9]{0,9}$/.test(appId) || Number(appId) > 0xffffffff ) throw new Error("Invalid Steam AppID");
    return openSteamSession(appId, username, launcher, platform);
}

function launchSteamLibrary({username, launcher}, platform = linux) {
    return openSteamSession(null, username, launcher, platform);
}

async function openSteamSession(appId, username, launcher, platform) {
    if( !["native", "snap"].includes(launcher) ) throw new Error("Unknown Steam launcher");
    const account = await platform.readAccount(username);
    if( platform.prepareControllerSettings ) {
        await platform.prepareControllerSettings(account).catch(err => console.warn("Steam controller preferences:", err.message));
    }
    const library = appId === null;
    const inspectOnce = library ? () => platform.inspectLibrary(account.uid) : () => platform.inspectGame(appId, account.uid);
    async function inspect() {
        // A window can disappear between wmctrl reading the client list and
        // reading its properties. Only a complete listing can confirm an exit.
        for( const delay of [25, 50, 100, 200, 400] ) {
            try { return await inspectOnce(); }
            catch(err) {
                if( !/\bBad(?:Window|Drawable)\b/.test(err.stderr || err.message) ) throw err;
                await platform.sleep(delay);
            }
        }
        return inspectOnce();
    }
    async function openWindow() {
        // Ensure X11 discovery works before dispatch. Request the Library page
        // even when the main Steam window exists: it could be showing the Store.
        let state = await inspect();
        if( !library && state.windows.length ) return state;
        const child = library || !state.alive ? await platform.dispatch(account, launcher, appId) : null;
        let spawnError, dispatchError;
        const onError = err => { spawnError = err; };
        const onExit = (code, signal) => {
            if( code !== 0 ) dispatchError = new Error("Steam launcher exited with " + (signal || "status " + code));
        };
        if( child ) {
            child.on("error", onError);
            child.on("exit", onExit);
        }
        try {
            const deadline = Date.now() + platform.startupTimeout;
            let starting = state.alive;
            do {
                if( spawnError ) throw spawnError;
                // The Snap wrapper can exit 1 during cleanup after handing the
                // request to a running Steam client (including during first-run setup).
                if( dispatchError && launcher !== "snap" ) throw dispatchError;
                state = await inspect();
                if( state.windows.length ) break;
                if( !library && starting && !state.alive ) throw new Error("The Steam game exited before opening its window");
                starting = state.alive;
                await platform.sleep(platform.pollInterval);
            } while( Date.now() < deadline );
            if( !state.windows.length ) {
                const reason = dispatchError ? " " + dispatchError.message + "." : "";
                const target = library ? "the Library window" : "a game window";
                throw new Error("Steam did not open " + target + " on this display." + reason + " Check Steam for a sign-in, update, or launch prompt.");
            }
            if( spawnError ) throw spawnError;
            return state;
        } finally {
            if( child ) {
                child.removeListener("error", onError);
                child.removeListener("exit", onExit);
            }
        }
    }

    let state = await openWindow();
    const session = new EventEmitter();
    session.running = true;
    function setMouseWindow(window) {
        // Steam's ScummVM titles draw their own cursor from raw mouse deltas.
        session.relativeMouseWindow = !library && /(^|\.)scummvm(\.|$)/i.test(window.windowClass) ? window : null;
    }
    setMouseWindow(state.windows[0]);
    let closing = false, focusing = false, timer, missing = false;
    const stopped = new Map();
    // Some games show a window before accepting input. Check only during
    // startup so a later manual switch to windowed mode sticks.
    const shortcut = fullscreenShortcuts[appId];
    let fullscreenChecks = shortcut ? 3 : 0;
    function needsFullscreen() {
        return fullscreenChecks > 0 && session.running && !session.menuRequested && !stopped.size && !closing && !focusing;
    }
    let pauseGeneration = 0;
    session.ownsWindow = async function(id) {
        const xid = Number(id);
        if( !session.running || !Number.isSafeInteger(xid) || xid <= 0 ) return false;
        const {windows} = await inspect();
        return session.running && windows.some(window => Number(window.id) === xid);
    };
    function resumeStopped() {
        let failure;
        for( const [pid, started] of stopped ) {
            try {
                const info = platform.processInfo(pid, account.uid);
                if( info && info.started === started ) platform.signal(pid, "SIGCONT");
                stopped.delete(pid);
            } catch(err) {
                // Resume the others and keep a failed PID for the next attempt.
                failure = err;
            }
        }
        if( failure ) throw failure;
    }
    session.resume = async function() {
        ++pauseGeneration; // Cancel any Home request still discovering processes.
        resumeStopped();
    };
    // A failed switch leaves the user at Home. Restore only the processes we
    // resumed, even when X11 is unavailable, unless another request took over.
    function preservePause() {
        const generation = ++pauseGeneration;
        const previous = new Map(stopped);
        return () => {
            if( !session.running || generation !== pauseGeneration ) return;
            for( const [pid, started] of previous ) {
                if( stopped.has(pid) ) continue;
                try {
                    const info = platform.processInfo(pid, account.uid);
                    if( !info || info.started !== started ) continue;
                    platform.signal(pid, "SIGSTOP");
                    stopped.set(pid, started);
                } catch(err) { console.warn("Could not pause Steam game process", pid, err.message); }
            }
        };
    }
    session.pause = async function() {
        if( library || !session.running || closing || focusing ) return false;
        if( stopped.size ) return true;
        const generation = ++pauseGeneration;
        const {members, reapers} = await inspect();
        if( generation !== pauseGeneration || !session.running || !members || !reapers.length ) return false;
        // Members are in parent-first order. Recheck each link and leave the
        // reaper, Steam itself and any pre-existing stopped processes alone.
        const owned = new Set();
        try {
            for( const pid of members ) {
                const info = platform.processInfo(pid, account.uid);
                if( !info ) continue;
                if( reapers.includes(pid) ) {
                    if( info.name === "reaper" ) owned.add(pid);
                    continue;
                }
                if( !owned.has(info.parent) || /^(?:steam|steamwebhelper|reaper)$/i.test(info.name) ) continue;
                owned.add(pid);
                if( info.state === "T" || info.state === "t" ) continue;
                platform.signal(pid, "SIGSTOP");
                stopped.set(pid, info.started);
            }
        } catch(err) {
            resumeStopped();
            throw err;
        }
        return stopped.size > 0;
    };
    function finish(naturalExit) {
        resumeStopped();
        clearTimeout(timer);
        if( !session.running ) return;
        session.running = false;
        if( naturalExit ) session.emit("exit");
    }
    async function monitor() {
        if( !session.running ) return;
        try {
            const checkFullscreen = needsFullscreen();
            // Most games keep one reaper for their entire session. Check its
            // exact identity without enumerating every process/window each second.
            if( checkFullscreen || !state.reapers || !state.reapers.length || !await platform.isGameReaper(state.reapers[0], appId) ) {
                state = await inspect();
            }
            const absent = !state.alive;
            if( absent && missing && !closing ) { finish(true); return; }
            missing = absent;
            if( checkFullscreen && needsFullscreen() ) {
                fullscreenChecks--;
                if( state.windows.length && await platform.checkGameFullscreen(state.windows[0].id, shortcut) ) fullscreenChecks = 0;
            }
        } catch(err) { /* A failed observation does not establish that the game exited. */ }
        if( session.running ) timer = setTimeout(monitor, platform.pollInterval).unref();
    }
    session.focus = async function() {
        focusing = true;
        const restore = preservePause();
        try {
            const {windows} = library ? await openWindow() : await inspect();
            if( !windows.length ) throw new Error("Steam has not opened the game window yet");
            resumeStopped();
            await platform.activate(windows[0].id);
            setMouseWindow(windows[0]);
        } catch(err) {
            restore();
            throw err;
        } finally { focusing = false; }
    };
    session.quit = async function() {
        if( !session.running ) return;
        closing = true;
        const restore = preservePause();
        try {
            const {windows} = await inspect();
            resumeStopped();
            if( library ) {
                for( const window of windows ) {
                    try { await platform.minimize(window.id); }
                    catch(err) {
                        if( (await inspect()).windows.some(current => current.id === window.id) ) throw err;
                    }
                }
                finish(false);
                return;
            }
            // Request a normal game-window close, giving the title time to save
            // before Steam syncs it. Never signal Steam or its shared runtime.
            for( const window of windows ) await platform.close(window.id).catch(() => {});
            const deadline = Date.now() + platform.quitTimeout;
            let remaining;
            do {
                remaining = await inspect();
                if( !remaining.alive ) { finish(false); return; }
                await platform.sleep(platform.pollInterval);
            } while( Date.now() < deadline );
            if( !remaining.windows.length ) throw new Error("Steam is still finishing this game. Wait a moment and try again.");
            throw new Error("Steam is still running this game. Resume it and finish quitting in the game window.");
        } catch(err) {
            restore();
            throw err;
        } finally { closing = false; }
    };
    if( library ) await platform.activate(state.windows[0].id);
    else await platform.activate(state.windows[0].id).catch(() => {});
    timer = setTimeout(monitor, platform.pollInterval);
    timer.unref();
    return session;
}

module.exports = {launchSteamSession, launchSteamLibrary, readSteamAccount: readAccount};
