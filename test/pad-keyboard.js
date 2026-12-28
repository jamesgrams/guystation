"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer");

async function run() {
    const browser = await puppeteer.launch({
        executablePath: process.env.CHROME_BIN ||
            (fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : puppeteer.executablePath()),
        args: ["--no-sandbox", "--disable-background-networking"]
    });
    try {
        const page = await browser.newPage();
        const asset = file => path.join(__dirname, "../assets", file);
        await page.setContent(`<!doctype html><body>
            <input id="search" type="search" value="old" placeholder="Search">
            <label>Name<input id="name" maxlength="4"></label>
            <input id="password" type="password">
            <input id="email" type="email">
            <input id="number" type="number">
            <textarea id="message"></textarea>
        </body>`);
        await page.addStyleTag({path: asset("index.css")});
        await page.addStyleTag({path: asset("pad-keyboard.css")});
        await page.addScriptTag({path: asset("pad-keyboard.js")});
        await page.evaluate(() => {
            window.events = [];
            window.openField = id => {
                const input = document.getElementById(id);
                input.focus();
                input.oninput = () => events.push("input");
                input.onchange = () => events.push("change");
                events.length = 0;
                padKeyboard.open(input, ok => events.push(document.getElementById("pad-keyboard") ? "early" : ok));
            };
            document.body.onclick = () => events.push("body");
            document.addEventListener("keydown", () => events.push("keydown"), true);
            document.onkeyup = () => events.push("keyup");
        });
        const open = id => page.evaluate(id => openField(id), id);
        const press = (...actions) => page.evaluate(actions => actions.forEach(padKeyboard.press), actions);
        const click = key => page.click('#pad-keyboard button[data-key="' + key + '"]');
        const value = id => page.$eval("#" + id, element => element.value);
        const draft = () => value("pad-keyboard-draft");
        const events = () => page.evaluate(() => window.events);

        await open("search");
        await click("Clear");
        await page.keyboard.type("https://example.test/a b");
        assert.strictEqual(await draft(), "https://example.test/a b");
        assert.strictEqual(await value("search"), "old");
        assert.deepStrictEqual(await events(), []);
        await page.keyboard.press("Escape");
        assert.deepStrictEqual(await events(), [false]);
        assert.strictEqual(await value("search"), "old");
        assert.strictEqual(await page.evaluate(() => document.activeElement.id), "search");

        await open("search");
        await page.evaluate(() => {
            for( let i = 0; i < 120; i++ ) padKeyboard.press("A");
        });
        assert(await page.$eval("#pad-keyboard-draft", el => el.scrollLeft > 0));
        await page.mouse.click(1, 1);
        assert.deepStrictEqual(await events(), [false], "A backdrop click must cancel just the keyboard");

        await open("search");
        await press("X", "Y", "A", "Right", "A", "L", "X", "R", "Start");
        assert.strictEqual(await value("search"), "ol w");
        assert.deepStrictEqual(await events(), ["input", "change", true]);
        await open("email");
        await click("Shift");
        await click("Q");
        await click("Shift");
        await click("@");
        await click("a");
        await click("#+=");
        await click(".com");
        await page.keyboard.press("Enter");
        assert.strictEqual(await value("email"), "Q@a.com");
        assert.deepStrictEqual(await events(), ["input", "change", true]);

        await open("name");
        await page.keyboard.press("Tab");
        await page.keyboard.press("ArrowUp");
        await page.keyboard.press("Enter");
        await press("A", "A", "A", "A", "Start");
        assert.strictEqual(await value("name"), "1111");
        await open("password");
        assert.strictEqual(await page.$eval("#pad-keyboard-draft", el => el.type), "password");
        await press("A", "B");
        assert.strictEqual(await value("password"), "");
        assert.deepStrictEqual(await events(), [false]);
        await open("number");
        await click("-");
        await press("Start");
        assert(await page.evaluate(() => padKeyboard.active()));
        await click("2");
        await click(".");
        await click("5");
        await click("Done");
        assert.strictEqual(await value("number"), "-2.5");

        await open("message");
        await page.keyboard.type("hello");
        await click("New line");
        await click("q");
        assert.strictEqual(await draft(), "hello\nq");
        async function checkSize(width, height) {
            await page.setViewport({width, height});
            const overflow = await page.evaluate(() => Array.from(document.querySelectorAll("#pad-keyboard, #pad-keyboard button"))
                .filter(el => {
                    const rect = el.getBoundingClientRect();
                    return el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1 ||
                        rect.top < 0 || rect.bottom > innerHeight || rect.left < 0 || rect.right > innerWidth;
                })
                .map(el => el.dataset.key || el.id));
            assert.deepStrictEqual(overflow, [], width + "x" + height + " overflow " + overflow);
        }
        const sizes = [[1920, 1080], [800, 480], [360, 640], [568, 320], [320, 240], [240, 320]];
        for( const size of sizes ) await checkSize(...size);
        await page.evaluate(() => document.getElementById("pad-keyboard").remove());
        assert.deepStrictEqual(await events(), [false]);
        assert.strictEqual(await page.evaluate(() => padKeyboard.active()), false);

        await page.evaluate(() => {
            events.length = 0;
            padKeyboard.open(document.getElementById("email"), null, {
                title: "Keyboard", done: "Send", onKey: key => events.push(key), apply: text => events.push({text})
            });
        });
        for( const size of sizes ) await checkSize(...size);
        await press("A", "Right", "A", "L", "R", "X", "Y");
        await click("Shift");
        await click("Q");
        await click("#+=");
        await click("!");
        await page.keyboard.type("a ");
        await page.keyboard.press("Tab");
        await page.keyboard.press("Enter");
        const live = ["q", "w", "ArrowLeft", "ArrowRight", "Backspace", "Space", "Q", "!", "a", "Space", "Tab", "Enter"];
        assert.deepStrictEqual(await events(), live);
        await click("Text");
        await click("Clear");
        await press("Up", "A");
        await click("t");
        assert.deepStrictEqual(await events(), live);
        const text = await draft();
        await press("Start");
        assert.deepStrictEqual(await events(), [...live, {text}]);

        await page.evaluate(() => {
            const modal = document.createElement("div");
            modal.className = "modal";
            document.body.appendChild(modal);
            modal.appendChild(document.getElementById("name"));
            openField("name");
            modal.className = "dying-modal";
        });
        assert.deepStrictEqual(await events(), [false]);
        console.log("Pad keyboard tests passed");
    } finally {
        await browser.close();
    }
}

run().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
