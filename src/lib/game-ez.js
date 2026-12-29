"use strict";

const fs = require("fs-extra");
const path = require("path");
const {configureSpeed} = require("./emulator-speed");
const {readEzNativeIni, readBlastemConfig, orderOnepadConfig} = require("./ez-config-files");

// EZ Config normally writes the emulator's real settings. Stage game-only edits
// in memory so the base mappings survive a failed write, quit or station restart.
// Keep filenames out of the recovery file. Only local system metadata supplies them.
function createGameEz({journal, configFor, setControls, home}) {
    let active;
    let queue = Promise.resolve();
    function enqueue(fn) {
        const next = queue.then(fn);
        queue = next.catch(() => {});
        return next;
    }

    async function save(state) {
        await fs.outputJson(journal + ".tmp", state, {mode: 0o600});
        await fs.rename(journal + ".tmp", journal);
    }

    // Default autoload can run while a game is paused, including immediately
    // before another launch. Redirect changes to its base, even for shared
    // files like Dolphin's Hotkeys.ini. All other emulators work as usual.
    function files(paths, contents) {
        const index = file => paths.indexOf(file);
        return {
            ensureDir: fs.ensureDir,
            exists: file => index(file) < 0 ? fs.pathExists(file) : contents[index(file)] !== null,
            readFile: (file, encoding) => index(file) < 0 ? fs.readFile(file, encoding) : contents[index(file)],
            writeFile(file, text) {
                if( index(file) < 0 ) return fs.writeFile(file, text);
                contents[index(file)] = text;
            }
        };
    }

    function defaults(write) {
        return enqueue(async () => {
            if( !active ) return write(fs);
            const base = active.base.slice();
            const result = await write(files((await configFor(active.system)).files, base));
            if( !result && base.some((text, i) => text !== active.base[i]) ) {
                await save({...active, base});
                active.base = base;
            }
            return result;
        });
    }

    const read = file => fs.readFile(file, "utf8").catch(err => {
        if( err.code !== "ENOENT" ) throw err;
        return null;
    });

    // The NES fork keeps Qt shortcuts separate from the legacy pad file.
    // Older journals contain only the pad file, even on a newer installation.
    function pathsFor(config, qt) {
        return qt ? config.files.concat(path.join(home, ".config/fceux-guystation/fceux.cfg")) : config.files;
    }

    async function restore(state) {
        if( !state || state !== active ) return;
        const config = await configFor(state.system);
        const paths = config && pathsFor(config, state.system === "nes" && state.qt);
        if( !paths || ![state.base, state.applied].every(list => Array.isArray(list) && list.length === paths.length &&
            list.every(text => text === null || typeof text === "string")) ) {
            throw new Error("Unable to restore EZ Config for " + state.system);
        }
        for( const [i, file] of paths.entries() ) {
            const current = await read(file);
            let text = state.base[i];
            if( current === text ) continue;
            if( current !== null && current !== state.applied[i] ) {
                text = restoreBindings(state.system, text, state.applied[i], current);
            }
            if( text === null ) await fs.unlink(file);
            else if( text !== current ) await fs.outputFile(file, text);
        }
        await fs.remove(journal);
        active = null;
    }

    function recover() {
        return enqueue(async () => {
            if( !active && await fs.pathExists(journal) ) active = await fs.readJson(journal);
            if( active ) await restore(active);
        });
    }

    function apply(system, assignments, catalog, onSpeed) {
        return enqueue(async () => {
            if( active ) await restore(active);
            if( !Array.isArray(assignments) ) {
                if( !onSpeed ) return;
                assignments = [];
            }
            const config = await configFor(system);
            if( !config || !config.files || !config.files.length ) return;
            const qt = !!onSpeed && system === "nes";
            const paths = pathsFor(config, qt);
            const base = await Promise.all(paths.map(read));
            const applied = base.slice();
            const io = files(paths, applied);
            for( let i = Math.min(assignments.length, (config.controllers || [0]).length, 4) - 1; i >= 0; i-- ) {
                const pad = assignments[i];
                if( !pad ) continue;
                const attachment = system === "wii" && ["Classic", "Nunchuk", "None"].includes(pad.extension) && pad.extension;
                if( pad.values ) {
                    const error = await setControls([system], pad.values, i, !!attachment && attachment !== "Classic", attachment === "None", io, catalog);
                    if( error ) throw new Error(error);
                }
                // Attachment-only choices must also work without an autoload
                // profile and with profiles containing no mapped buttons.
                if( attachment ) {
                    const doc = readEzNativeIni(applied[0] || "", false, " = ");
                    const name = config.controllers[i];
                    const port = doc.values[name] || (doc.values[name] = {});
                    port.Source = 1;
                    port.Extension = attachment;
                    applied[0] = doc.stringify();
                }
            }
            if( onSpeed ) {
                const i = qt || ["ngc", "wii", "ps2"].includes(system) ? paths.length - 1 : 0;
                try {
                    // Check the pad bindings after any per-game EZ Config overrides.
                    const secondary = i > 0 ? applied[0] : system === "nds" && applied[1];
                    const speed = configureSpeed(system, applied[i] || "", false, secondary);
                    if( speed ) {
                        if( speed.text !== (applied[i] || "") ) applied[i] = speed.text;
                        onSpeed(speed.plan);
                    }
                } catch(err) {
                    console.warn("Speed Up unavailable:", err.message);
                }
            }
            if( base.every((text, i) => text === applied[i]) ) return;
            const state = {system, base, applied, qt};
            await save(state);
            active = state;
            try {
                for( const [i, file] of paths.entries() ) {
                    if( applied[i] !== base[i] ) await fs.outputFile(file, applied[i]);
                }
            } catch(err) {
                await restore(state);
                throw err;
            }
            return () => enqueue(() => restore(state));
        });
    }

    return {apply, defaults, recover};
}

// Some emulators rewrite their config on exit. Revert only keys the override
// changed, preserving settings such as volume and video changed while playing.
function restoreBindings(system, base, applied, current) {
    const rootOnly = system === "nes" || system === "ps2";
    const separator = rootOnly || system === "psp" || system === "ngc" ? " = " : "=";
    const parse = text => system === "sg" ? readBlastemConfig(text || "") : readEzNativeIni(text || "", rootOnly, separator);
    function merge(before, overlay, now) {
        for( const key of new Set([...Object.keys(before), ...Object.keys(overlay)]) ) {
            const old = before[key], value = overlay[key];
            if( old === value ) continue;
            if( typeof old === "object" || typeof value === "object" ) {
                const section = now[key] || (now[key] = Object.create(null));
                merge(old || {}, value || {}, section);
            } else if( old === undefined ) delete now[key];
            else now[key] = old;
        }
    }
    const doc = parse(current);
    merge(parse(base).values, parse(applied).values, doc.values);
    return system === "ps2" ? orderOnepadConfig(doc.stringify()) : doc.stringify();
}

module.exports = {createGameEz};
