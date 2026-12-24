const assert = require("assert");
const {EventEmitter} = require("events");
const {watchLocalTvGamepads} = require("../src/lib/local-tv-gamepads");

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

function fixture() {
    const watcher = new EventEmitter();
    const slots = {}, attrs = {}, updates = [];
    const files = {
        watch(dir, options, onEvent) {
            assert.strictEqual(dir, "/dev/input");
            watcher.on("change", onEvent);
            return watcher;
        },
        readdirSync(dir) {
            assert.strictEqual(dir, "/sys/class/input");
            return ["mice", "event0", "input2", ...Object.keys(slots)];
        },
        realpathSync(path) {
            return slots[path.match(/^\/sys\/class\/input\/(js\d+)\/device$/)[1]];
        },
        readFileSync(path) {
            if( !attrs[path] ) throw new Error("sysfs unavailable");
            return attrs[path] + "\n";
        }
    };
    function attach(slot, id, bus = "0005", name = "Nintendo Wii U Pro Controller", vendor = "057e", product = "0330") {
        const device = slots[slot] = "/sys/devices/input/input" + id;
        attrs[device + "/name"] = name;
        attrs[device + "/id/bustype"] = bus;
        attrs[device + "/id/vendor"] = vendor;
        attrs[device + "/id/product"] = product;
    }
    watcher.close = () => { watcher.closed = true; watcher.emit("close"); };
    const change = slot => watcher.emit("change", "rename", slot);
    const start = () => watchLocalTvGamepads(update => updates.push(update), files);
    return {watcher, files, slots, updates, attach, change, start};
}

async function run() {
    const {watcher, files, slots, updates, attach, change, start} = fixture();
    attach("js0", 10);
    attach("js1", 11, "0003", "GuyStation Gamepad");
    attach("js2", 12, "0003", "Other name", "0003", "0003");
    const handle = start();
    assert.deepStrictEqual(updates.splice(0), [{count: 1, bluetoothConnected: false, initial: true}]);

    // A re-announcement and a different slot for the same connection are quiet.
    slots.js4 = slots.js0;
    delete slots.js0;
    change("js0");
    change("js4");
    await pause(150);
    assert.deepStrictEqual(updates, []);

    attach("js0", 13, "0003", "USB controller");
    change("js0");
    await pause(150);
    assert.deepStrictEqual(updates.splice(0), [{count: 2, bluetoothConnected: false, initial: false}]);
    delete slots.js4;
    change("js4");
    attach("js4", 14);
    change("js4");
    change("js4");
    await pause(150);
    assert.deepStrictEqual(updates.splice(0), [{count: 2, bluetoothConnected: true, initial: false}],
        "a new Bluetooth connection reusing js4 wakes exactly once");

    const read = files.readFileSync;
    files.readFileSync = () => { files.readFileSync = read; throw new Error("transient read failure"); };
    change("js4");
    await pause(250);
    assert.deepStrictEqual(updates, [], "a failed scan must preserve the last good snapshot");
    delete slots.js4;
    change("js4");
    await pause(150);
    delete slots.js0;
    change(null);
    await pause(150);
    assert.deepStrictEqual(updates.splice(0), [
        {count: 1, bluetoothConnected: false, initial: false},
        {count: 0, bluetoothConnected: false, initial: false}
    ]);
    attach("js0", 15);
    change("js0");
    handle.close();
    handle.close();
    await pause(150);
    assert(watcher.closed);
    assert.deepStrictEqual(updates, [], "closing cancels pending work without reporting a disconnect");

    const failed = fixture();
    failed.files.watch = () => { throw new Error("watch unavailable"); };
    failed.start().close();
    assert.deepStrictEqual(failed.updates, [null]);
    const lost = fixture();
    lost.start();
    lost.watcher.emit("error", new Error("watch failed"));
    assert.deepStrictEqual(lost.updates, [{count: 0, bluetoothConnected: false, initial: true}, null]);
    assert(lost.watcher.closed);
    const broken = fixture();
    broken.attach("js0", 16);
    broken.start();
    broken.files.readdirSync = () => { throw new Error("permission denied"); };
    broken.change("js0");
    await pause(550);
    assert.deepStrictEqual(broken.updates, [{count: 1, bluetoothConnected: false, initial: true}, null]);
    assert(broken.watcher.closed);
}

run().catch(err => { console.error(err); process.exitCode = 1; });
