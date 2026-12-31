"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer");

const cd = {id: "cd", drive: "sr0", kind: "audio", label: "Audio CD", tracks: [
    {number: 1, title: "Track 1", seconds: 62.8}, {number: 3, title: "Track 3", seconds: 241}
]};
const dvd = {id: "dvd", drive: "sr1", kind: "dvd", label: "HOME_MOVIES", tracks: [
    {number: 1, title: "Title 1", seconds: 60}, {number: 2, title: "Title 2", seconds: 5405}
]};
const pc = {id: "pc", drive: "sr0", kind: "windows", label: "RACING_GAME", tracks: [{number: 1, title: "Disc"}]};

async function run() {
    const browser = await puppeteer.launch({
        executablePath: process.env.CHROME_BIN || (fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : puppeteer.executablePath()),
        args: ["--no-sandbox", "--no-proxy-server"]
    });
    try {
        const page = await browser.newPage();
        const errors = [];
        page.on("pageerror", err => errors.push(err.message));
        await page.setViewport({width: 1280, height: 800, isMobile: true, hasTouch: true});
        await page.setRequestInterception(true);
        page.on("request", req => {
            if (req.url().endsWith("/Blinker-Regular.ttf")) return req.respond({contentType: "font/ttf",
                body: fs.readFileSync(path.join(__dirname, "../assets/Blinker-Regular.ttf"))});
            if (req.url().endsWith("/")) return req.respond({contentType: "text/html",
                body: '<meta name="viewport" content="width=device-width"><div class="system selected" data-system="media"></div>'});
            req.abort();
        });
        await page.goto("http://station.invalid/");
        await page.addStyleTag({path: path.join(__dirname, "../assets/index.css")});
        await page.addScriptTag({path: path.join(__dirname, "../assets/index.js")});
        await page.evaluate(() => {
            systemsDict = {media: {games: {Music: {game: "Music", isFolder: true, games: {}}}},
                pc: {games: {}}, nes: {games: {}}};
            window.requests = [];
            window.XMLHttpRequest = class {
                open(method, url) { this.method = method; this.url = url; }
                send(data) { this.fields = data && Object.fromEntries(data); requests.push(this); }
                reply(status, body) {
                    this.readyState = 4;
                    this.status = status;
                    this.responseText = JSON.stringify(body);
                    this.onreadystatechange();
                }
            };
            displayAddGame();
        });

        const name = () => page.$eval("#game-input", el => el.value);
        const disabled = () => page.$eval("#add-game-submit", el => el.disabled || !el.onclick);
        const reply = (discs, index = -1) => page.evaluate((discs, index) =>
            requests[index < 0 ? requests.length - 1 : index].reply(200, {status: "success", discs}), discs, index);
        const fit = async () => assert(await page.$eval(".modal", modal => modal.scrollWidth <= modal.clientWidth),
            "The disc picker must not scroll horizontally");
        await page.select("#folder-select-container select", "Music");
        await page.type("#rom-download-input", "https://example.invalid/old");
        await page.select("#type-select", "Take From Disc");
        assert(await disabled());
        assert(await page.$eval("#rom-file-input", el => !el.offsetWidth));
        assert.strictEqual(await page.evaluate(() => new URL(requests[0].url).searchParams.get("system")), "media");
        await reply([]);
        assert(await disabled());
        await page.click("#disc-inputs button");
        await page.evaluate(() => requests[1].reply(400, {message: "Drive is busy."}));
        assert.strictEqual(await page.$eval("#disc-inputs [role=status]", el => el.textContent), "Drive is busy.");
        await page.click("#disc-inputs button");
        await reply([cd, dvd]);
        assert.strictEqual(await name(), "Audio CD - Track 1");
        assert.strictEqual(await page.$eval("#disc-track", el => el.options[0].text), "Track 1 · 1:03");
        await page.select("#disc-select", "dvd");
        assert.strictEqual(await name(), "HOME MOVIES - Title 2");
        assert.strictEqual(await page.$eval("#disc-track", el => el.selectedOptions[0].text), "Title 2 · 1:30:05");
        await fit();
        await page.setViewport({width: 360, height: 740, isMobile: true, hasTouch: true});
        await fit();
        await page.select("#disc-track", "1");
        assert.strictEqual(await name(), "HOME MOVIES - Title 1");
        await page.$eval("#game-input", el => el.select());
        await page.type("#game-input", "My Recording");
        await page.select("#disc-select", "cd");
        await page.select("#disc-track", "3");
        assert.strictEqual(await name(), "My Recording");
        assert(!await disabled());
        await page.click("#add-game-submit");
        const post = await page.evaluate(() => {
            const {method, url, fields} = requests[3];
            requests[3].reply(400, {message: "Disc changed."});
            return {method, url, fields};
        });
        assert.strictEqual(post.method, "POST");
        assert.strictEqual(new URL(post.url).pathname, "/game");
        assert.deepStrictEqual(JSON.parse(post.fields.disc), {id: cd.id, track: 3});
        assert.deepStrictEqual(JSON.parse(post.fields.parents), ["Music"]);
        assert.strictEqual(post.fields.game, "My Recording");
        assert(!("file" in post.fields), "The old URL must never accompany a disc selection");

        await page.click("#disc-inputs button");
        assert(await disabled());
        await page.select("#system-select", "pc");
        await reply([pc]);
        await reply([dvd], 4); // Previous system's scan finishes late.
        assert.strictEqual(await page.$eval("#disc-select", el => el.value), pc.id);
        assert(await page.$eval("#disc-track", el => !el.offsetWidth));
        assert.strictEqual(await name(), "My Recording");
        await page.select("#system-select", "nes");
        assert(!await page.$("#disc-inputs"));
        assert.strictEqual(await page.$eval("#type-select", el => el.value), "Game");
        assert(!await page.$eval("#type-select", el => el.textContent.includes("Disc")));
        assert(!await disabled());
        await page.select("#system-select", "pc");
        await page.$eval("#game-input", el => { el.value = ""; el.oninput(); });
        await page.select("#type-select", "Take From Disc");
        await reply([pc]);
        assert.strictEqual(await name(), "RACING GAME");
        await page.click("#add-game-submit");
        const game = await page.evaluate(() => requests[requests.length - 1].fields);
        assert.strictEqual(game.system, "pc");
        assert.deepStrictEqual(JSON.parse(game.disc), {id: pc.id, track: 1});
        assert(!("file" in game));
        assert.deepStrictEqual(await page.evaluate(() => {
            endRequest();
            const entry = {game: "Movie", discImport: true, status: "downloading", percent: 21};
            const progress = createGameElement("media", entry, []);
            const failure = createGameElement("media", {...entry, status: "failed", discError: "Read error"}, []);
            let message;
            alertError = text => { message = text; };
            activateMenuItem("pointer", failure, true);
            return [progress.textContent, failure.textContent, message];
        }), ["Importing disc 21% · Movie", "Disc import failed · Movie", "Read error"]);
        assert.deepStrictEqual(errors, []);
    } finally { await browser.close(); }
}

run().catch(err => { console.error(err); process.exitCode = 1; });
