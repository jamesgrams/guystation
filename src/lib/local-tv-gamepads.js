const fs = require("fs");

const joystick = /^js\d+$/;

function readGamepads(files) {
    const pads = new Map();
    for( const slot of files.readdirSync("/sys/class/input") ) {
        if( !joystick.test(slot) ) continue;
        // Linux can reuse js0 immediately. The underlying input device path
        // stays the same for one connection, even when the slot changes.
        const device = files.realpathSync("/sys/class/input/" + slot + "/device");
        const read = key => files.readFileSync(device + "/" + key, "utf8").trim();
        if( /GuyStation Gamepad/i.test(read("name")) ) continue;
        if( read("id/vendor") === "0003" && read("id/product") === "0003" ) continue;
        pads.set(device, read("id/bustype") === "0005");
    }
    return pads;
}

function watchLocalTvGamepads(onChange, files = fs) {
    let watcher, timer, previous, closed = false, retries = 0;

    function close() {
        if( closed ) return;
        closed = true;
        clearTimeout(timer);
        if( watcher ) watcher.close();
    }

    function unavailable() {
        if( closed ) return;
        close();
        onChange(null);
    }

    function schedule() {
        if( closed ) return;
        clearTimeout(timer);
        timer = setTimeout(scan, 100);
    }

    function scan() {
        let current;
        try {
            current = readGamepads(files);
        } catch(err) {
            // A device can vanish between the directory listing and sysfs reads.
            // Never interpret a partial scan as a disconnect.
            if( ++retries <= 3 ) schedule();
            else unavailable();
            return;
        }
        retries = 0;
        const initial = !previous;
        const added = initial ? [] : Array.from(current.keys()).filter(id => !previous.has(id));
        if( !initial && !added.length && current.size === previous.size ) return;
        previous = current;
        onChange({count: current.size, bluetoothConnected: added.some(id => current.get(id)), initial});
    }

    try {
        watcher = files.watch("/dev/input", {persistent: false}, (event, name) => {
            if( !name || joystick.test(name) ) schedule();
        });
        watcher.on("error", unavailable);
        watcher.on("close", unavailable);
    } catch(err) {
        unavailable();
    }
    if( !closed ) scan();
    return {close};
}

module.exports = {watchLocalTvGamepads};
