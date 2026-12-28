"use strict";

// Real background input in a throwaway Chrome profile. The foreground page
// represents the TV and must keep focus without receiving any key or pointer.
const assert = require("assert");
const fs = require("fs");
const puppeteer = require("puppeteer");
const wait = require("util").promisify(setTimeout);
const {createShadowTabInput} = require("../src/lib/shadow-tab-input");

async function delayedMotion() {
    // A compositor can stop acknowledging motion as the tab goes into Home.
    // This must not strand a drag or block the session from being paused.
    const packets = [];
    let finish;
    const motion = new Promise(resolve => { finish = resolve; });
    const client = {
        send(method, packet) {
            assert.strictEqual(method, "Input.dispatchMouseEvent");
            packets.push(packet);
            return packet.type === "mouseMoved" || packet.type === "mouseWheel" ? motion : Promise.resolve();
        },
        detach() {}
    };
    const page = {target: () => ({createCDPSession: async () => client}), isClosed: () => false};
    const controls = createShadowTabInput({page});
    const pointer = body => controls.input({path: "/screencast/pointer", body});
    pointer({xPercent: 0.25, yPercent: 0.25});
    pointer({xPercent: 2, yPercent: -1, button: "left", down: true});
    pointer({wheelY: 64});
    const released = controls.release();
    await new Promise(setImmediate);
    finish();
    assert.deepStrictEqual(packets.map(p => p.type), ["mouseMoved", "mousePressed", "mouseWheel", "mouseReleased"]);
    assert(packets.every(p => p.x === 1279 && p.y === 0));
    assert.strictEqual(packets[2].deltaY, 800);
    await released;
    await controls.close();
}

async function test() {
    await delayedMotion();
    const browser = await puppeteer.launch({
        executablePath: process.env.CHROME_BIN ||
            (fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : puppeteer.executablePath()),
        args: ["--no-sandbox", "--mute-audio", "--disable-gpu"],
        defaultViewport: {width: 1280, height: 720}
    });
    let controls;
    try {
        const [tv] = await browser.pages(), page = await browser.newPage();
        for (const tab of [tv, page]) {
            await tab.setContent('<body style="margin:0;width:4000px;height:4000px"><input>');
            await tab.evaluate(() => {
                window.events = [];
                for (const type of ["keydown", "keyup", "mousemove", "mousedown", "mouseup", "wheel"]) {
                    document.addEventListener(type, event => {
                        if (!event.isTrusted) return;
                        if (event.type === "wheel") events.push(["wheel", event.deltaX, event.deltaY]);
                        else if (event.code) events.push([event.type, event.code]);
                        else events.push([event.type, event.buttons, event.clientX, event.clientY]);
                    });
                }
            });
        }
        await tv.bringToFront();
        const session = await page.target().createCDPSession();
        await session.send("Emulation.setFocusEmulationEnabled", {enabled: true});
        // Poll from Node. A tab outside the foreground can throttle its own timers.
        async function untilScrolled(check) {
            for (let attempt = 0; attempt < 100; attempt++) {
                if (await page.evaluate(check)) return;
                await wait(30);
            }
            assert.fail("The shadow tab did not scroll");
        }
        const positions = [], errors = [];
        let homes = 0;
        controls = createShadowTabInput({page, onHome: () => homes++, onError: error => errors.push(error),
            onPointer: (p, relative) => positions.push({point: p, relative})});
        const input = (kind, body) => controls.input({path: "/screencast/" + kind, body});
        const pad = (code, value, type = 1) => input("gamepad", {event: {type, code, value}});
        const keys = (down, ...buttons) => input("buttons", {down, buttons});
        const events = () => page.evaluate(() => window.events.splice(0));
        await page.focus("input");
        keys(true, 1001, 83);
        await keys(false, 83, 1001);
        assert.strictEqual(await page.$eval("input", el => el.value), "S");
        assert.deepStrictEqual(await events(), [["keydown", "ShiftRight"], ["keydown", "KeyS"],
            ["keyup", "KeyS"], ["keyup", "ShiftRight"]]);

        // Releasing one of two sources must not release the other.
        pad(0x223, 1);
        keys(true, 39);
        await pad(0x223, 0);
        assert.deepStrictEqual(await events(), [["keydown", "ArrowRight"]]);
        await controls.release();
        assert.deepStrictEqual(await events(), [["keyup", "ArrowRight"]]);
        input("pointer", {xPercent: .25, yPercent: .5, button: "left", down: true});
        input("pointer", {xPercent: .5, yPercent: .5});
        await input("pointer", {button: "left", down: false});
        assert.deepStrictEqual(await events(), [["mousemove", 0, 320, 360], ["mousedown", 1, 320, 360],
            ["mousemove", 1, 640, 360], ["mouseup", 0, 640, 360]]);
        assert.deepStrictEqual(positions.pop(), {point: {x: .5, y: .5}, relative: false});
        pad(0x130, 1);
        await controls.release();
        assert.deepStrictEqual(await events(), [["mousedown", 1, 640, 360], ["mouseup", 0, 640, 360]]);
        await input("pointer", {wheelX: 1, wheelY: 2});
        await untilScrolled(() => scrollX === 100 && scrollY === 200);
        assert((await events()).some(([type, x, y]) => type === "wheel" && x === 100 && y === 200));

        pad(0, -128, 3);
        pad(4, 128, 3);
        await untilScrolled(() => scrollY > 200);
        await controls.release();
        const moved = positions.pop();
        assert(moved.relative === true && moved.point.x < .5);
        await wait(120);
        const settled = await page.evaluate(() => scrollY);
        await wait(80);
        assert.strictEqual(await page.evaluate(() => scrollY), settled);
        await events();
        pad(0x13c, 1);
        keys(true, 27);
        await controls.release();
        assert.strictEqual(homes, 1);
        input("gamepad", {controllerNum: 1, event: {type: 1, code: 0x130, value: 1}});
        input("pointer", {button: "invalid", down: true, xPercent: Infinity, yPercent: 0});
        await keys(true, 9999, "KeyX");
        assert.deepStrictEqual(await events(), []);

        keys(true, 17, 87);
        await keys(false, 87, 17);
        assert.strictEqual((await browser.pages()).length, 2);
        assert(await tv.evaluate(() => document.hasFocus() && !events.length && !scrollX && !scrollY));
        await controls.close();
        await events();
        await keys(true, 65);
        assert.deepStrictEqual(await events(), []);
        assert.deepStrictEqual(errors, []);
    } finally {
        if (controls) await controls.close();
        await browser.close();
    }
}

test().catch(error => { console.error(error); process.exitCode = 1; });
