const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const uinput = require("../src/lib/uinput");

const descriptors = {};
const closed = [];
const publishedDuringSetup = [];
let nextFd = 0;
const failures = new Map();
function check(fd, stage) {
    if( failures.get(fd) === stage ) throw new Error("Simulated " + stage + " failure");
}
const server = vm.createContext({
    uinput, UINPUT_PATH: "/dev/uinput", UINPUT_MODE: "w+", VIRTUAL_GAMEPAD_NAME: "GuyStation Gamepad",
    gamepadFileDescriptors: descriptors, disconnectControllerTimeouts: {}, clearTimeout,
    menuPage: { isClosed: () => false }, serverSocketId: "host", resetScreencastTimeout() {},
    ERROR_MESSAGES: { couldNotCreateGamepad: "Could not create gamepad" },
    fsExtra: {
        async open() { return nextFd++; },
        async write(fd) { check(fd, "write"); },
        async close(fd) { closed.push(fd); }
    },
    ioctl(fd, request) {
        if( Object.values(descriptors).some(ports => Object.values(ports).includes(fd)) ) {
            publishedDuringSetup.push(fd);
        }
        check(fd, request === uinput.UI_DEV_CREATE ? "create" : "capability");
    },
    uinputStructs: {
        uinput_user_dev: class {
            constructor() {
                this.id = {};
                this.absmin = [];
                this.absmax = [];
                this.absfuzz = [];
                this.absflat = [];
            }
            ref() { return Buffer.alloc(32); }
        }
    }
});
const source = fs.readFileSync(path.join(__dirname, "../src/index.js"), "utf8");
for( const name of ["createVirtualGamepad", "connectScreencast"] ) {
    vm.runInContext(source.match(new RegExp("^async function " + name + "\\([^]*?^\\}", "m"))[0], server);
}

async function run() {
    for( const stage of ["capability", "write", "create"] ) {
        const fd = nextFd;
        failures.set(fd, stage);
        assert.strictEqual(await server.createVirtualGamepad("viewer", 0), server.ERROR_MESSAGES.couldNotCreateGamepad);
        assert.strictEqual(descriptors.viewer, undefined);
        assert.deepStrictEqual(closed, Array.from({length: fd + 1}, (_, i) => i));
    }

    // A failed second port leaves the first one usable. Retrying the same count
    // must allocate a fresh second port, leaving both viewers' first ports alone.
    await server.connectScreencast("spectator", 1);
    const first = nextFd;
    failures.set(first + 1, "capability");
    assert.strictEqual(await server.connectScreencast("viewer", 2), false);
    assert.deepStrictEqual(Object.values(descriptors.viewer), [first]);
    assert.deepStrictEqual(closed, [0, 1, 2, first + 1]);
    const retry = nextFd;
    assert.strictEqual(await server.connectScreencast("viewer", 2), false);
    assert.deepStrictEqual(Object.values(descriptors.viewer), [first, retry]);
    assert.deepStrictEqual(Object.values(descriptors.spectator), [first - 1]);
    await server.connectScreencast("viewer", 2);
    assert.strictEqual(nextFd, retry + 1);
    assert.deepStrictEqual(publishedDuringSetup, []);
}
run().catch(err => { console.error(err); process.exitCode = 1; });
