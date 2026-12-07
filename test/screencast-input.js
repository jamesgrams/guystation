const assert = require("assert");
const ScreencastInputQueue = require("../src/lib/screencast-input");

const nextTurn = () => new Promise(resolve => setImmediate(resolve));

async function run() {
    const queue = new ScreencastInputQueue();
    const held = new Set();
    const history = [];
    function button(name, down) {
        return () => {
            if( down ) held.add(name);
            else held.delete(name);
            history.push(Array.from(held));
        };
    }

    queue.add(button("Run", true), 0, 1000);
    await nextTurn();
    // Jump up arrives before Jump down. A retransmission of Run must leave it held.
    queue.add(button("Jump", false), 2, 1040);
    queue.add(button("Run", false), 0, 1000);
    queue.add(button("Jump", true), 1, 1000);
    await nextTurn();
    assert.deepStrictEqual(history, [["Run"], ["Run", "Jump"]]);

    // Replay the tap duration even when both transitions are already at the host.
    queue.add(button("Run", false), 3, 1040);
    await new Promise(resolve => queue.add(resolve, 4, 1040));
    assert.deepStrictEqual(history, [["Run"], ["Run", "Jump"], ["Run"], []]);

    // Finish an asynchronous device write before delivering the next transition.
    let finishWrite;
    queue.add(() => new Promise(resolve => { finishWrite = resolve; }), 5, 2000);
    queue.add(button("Jump", true), 6, 2000);
    await nextTurn();
    assert.strictEqual(held.size, 0);
    finishWrite();
    await nextTurn();
    assert(held.has("Jump"));

    // A genuinely lost packet must not block later releases or let a stale press through.
    queue.add(button("Jump", false), 8, 2000);
    await new Promise(resolve => queue.add(resolve, 9, 2000));
    queue.add(button("Run", true), 7, 2000);
    await nextTurn();
    assert.strictEqual(held.size, 0);
    queue.end();
}

const timeout = setTimeout(() => { throw new Error("Input queue did not drain"); }, 3000);
run().catch(err => {
    console.error(err);
    process.exitCode = 1;
}).finally(() => clearTimeout(timeout));
