"use strict";

const assert = require("assert");
const path = require("path");
const fs = require("fs");
const puppeteer = require("puppeteer");

async function collapsibleInputs(page) {
    const value = id => page.$eval("#" + id, input => input.value);
    const click = async label => {
        const [button] = await page.$x(`//div[@id="joypad-config-form"]//button[normalize-space()="${label}"]`);
        assert(button && await button.boundingBox(), label + " must be visible");
        await button.click();
    };
    async function expanded(id, open) {
        const state = await page.$eval("#" + id + "-toggle", toggle => {
            const fields = document.getElementById(toggle.getAttribute("aria-controls"));
            return [fields.id, toggle.getAttribute("aria-expanded"), !fields.hidden,
                !!fields.querySelector("input").getClientRects().length];
        });
        assert.deepStrictEqual(state, [id, String(open), open, open]);
    }
    await expanded("ez-inputs", false);
    await expanded("virtual-inputs", false);
    assert(await page.$eval("#apply-ez-config", button => button.disabled));
    await page.select("#ez-profile-select", "Alternate");
    assert.strictEqual(await value("ez-input-0"), "key(66)");
    assert.strictEqual(await value("nunchuk-select-menu"), "Nunchuk");
    await page.select("#controller-select-menu", "3");
    await page.select("#nunchuk-select-menu", "None");
    assert(await page.$eval(".ez-player button", button =>
        button.getBoundingClientRect().bottom < document.querySelector(".systems-checkboxes").getBoundingClientRect().top));
    await click("Autoload Profile");
    assert.strictEqual(await page.evaluate(() => getCurrentAutoloadProfiles()[2].name), "Alternate");
    assert(await page.$eval("#apply-ez-config", button => button.disabled));
    assert.strictEqual(await page.evaluate(() => sent.some(item => item.route === "/controls")), false);
    const [wii] = await page.$x('//div[@class="systems-checkboxes"]/label[span="wii"]/input');
    await wii.click();
    assert(await page.$eval("#apply-ez-config", button => !button.disabled));
    await click("Apply EZ Config");
    await expanded("ez-inputs", false);
    const applied = await page.evaluate(() => sent.find(item => item.route === "/controls"));
    assert.strictEqual(applied.method, "POST");
    const {values, ...options} = applied.body;
    assert.deepStrictEqual(options, {systems: ["wii"], controller: 2, nunchuk: true, noExtension: true});
    assert.deepStrictEqual(values.A, [{type: "key", button: "66"}]);
    assert.deepStrictEqual(values.B, []);

    await wii.click();
    assert(await page.$eval("#apply-ez-config", button => button.disabled));
    await page.select("#ez-profile-select", "");
    await click("Clear Autoload");
    assert.deepStrictEqual(await page.evaluate(() => Object.keys(getCurrentAutoloadProfiles())), ["0"]);
    assert.strictEqual(await value("ez-profile-input"), "");
    assert.strictEqual(await value("ez-input-0"), "");
    assert.strictEqual(await value("nunchuk-select-menu"), "Classic Controller");
    await click("Controller Inputs");
    await expanded("ez-inputs", true);
    await expanded("virtual-inputs", false);
    await page.focus("#ez-input-0");
    await page.keyboard.press("k");
    assert.strictEqual(await value("ez-input-0"), "key(75)");
    await click("Controller Inputs");
    await expanded("ez-inputs", false);
    await page.type("#ez-profile-input", "Living Room");
    await click("Save Profile");
    const saved = await page.evaluate(() => sent.find(item => item.route === "/profile"));
    assert.strictEqual(saved.method, "POST");
    assert.strictEqual(saved.body.name, "Living Room");
    assert.strictEqual(saved.body.profile.A, "key(75)");
    assert.strictEqual(saved.body.profile.nunchuk, false);
    assert.strictEqual(saved.body.profile.noExtension, false);
    assert.strictEqual(await value("ez-profile-select"), "Living Room");
    await page.select("#ez-profile-select", "Regular");
    await page.select("#ez-profile-select", "Living Room");
    assert.strictEqual(await value("ez-input-0"), "key(75)");
    await page.$eval("#ez-profile-input", input => input.select());
    await page.keyboard.type("Upstairs");
    await page.select("#nunchuk-select-menu", "Nunchuk");
    await click("Save Profile");
    assert.strictEqual(await value("ez-profile-select"), "Upstairs");
    assert.deepStrictEqual(await page.evaluate(() => sent.filter(item => item.route === "/profile")
        .map(({body}) => [body.name, body.profile.A, body.profile.nunchuk])), [
        ["Living Room", "key(75)", false], ["Upstairs", "key(75)", true]
    ]);

    // Changing the count or port must preserve hidden remaps, including other players'.
    const maps = {0: {0: "4"}, 2: {1: "6", a2: "a1"}};
    await page.evaluate(maps => { screencastControllerMaps = maps; }, maps);
    await page.select("#connect-controller-select", "4");
    await page.select("#virtual-controller-select-menu", "3");
    await click("Save Virtual");
    assert.deepStrictEqual(await page.evaluate(() => [
        localStorage.guystationConnectController, JSON.parse(localStorage.guystationScreencastControllerMaps)
    ]), ["4", maps]);
    await expanded("virtual-inputs", false);
    await click("Virtual Controller Inputs");
    await expanded("virtual-inputs", true);
    await expanded("ez-inputs", false);
    assert.strictEqual(await value("virtual-input-1"), "6");
    assert.strictEqual(await value("virtual-input-a2"), "a1");
    await page.$eval("#virtual-input-1", input => input.select());
    await page.keyboard.press("7");
    await click("Virtual Controller Inputs");
    await expanded("virtual-inputs", false);
    await page.select("#connect-controller-select", "auto");
    await click("Save Virtual");
    assert.deepStrictEqual(await page.evaluate(() => [
        localStorage.guystationConnectController, JSON.parse(localStorage.guystationScreencastControllerMaps)
    ]), ["auto", {0: maps[0], 2: {1: "7", a2: "a1"}}]);
}

async function run() {
    const browser = await puppeteer.launch({executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
        args: ["--no-sandbox", "--no-proxy-server", "--disable-background-networking"]});
    try {
        const page = await browser.newPage();
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        const assets = path.join(__dirname, "../assets");
        const html = fs.readFileSync(path.join(assets, "index.html"), "utf8").replace(/<script[^>]+><\/script>|<link[^>]+>/g, "");
        await page.setRequestInterception(true);
        page.on("request", req => req.resourceType() === "document" ? req.respond({contentType: "text/html", body: html}) : req.abort());
        await page.goto("http://ez.invalid/");
        await page.addStyleTag({path: path.join(assets, "index.css")});
        await page.addScriptTag({path: path.join(assets, "index.js")});
        await page.evaluate(metadata => {
            systemsDict = {wii: metadata};
            window.row = document.createElement("div");
            row.innerHTML = '<div class="system selected" data-system="recent"><div class="game selected" data-source-system="wii" data-game="Party"></div></div>';
            document.body.appendChild(row);
            window.game = row.querySelector(".game");
            game.dataset.parents = parentsArrayToString(["Kids & Family"]);
            window.target = {system: "wii", game: "Party", parents: ["Kids & Family"]};
            window.player = "first";
            window.playerProfiles = {id: () => player};
            window.profiles = {Regular: {A: "key(65)"}, Alternate: {A: "key(66)", nunchuk: true}};
            window.sent = [];
            shadowPlayerCounts = {wii: 4};
            localStorage.guystationAutoloadEzProfiles = JSON.stringify({0: {name: "Regular", profile: {A: []}}});
            makeRequest = (method, route, body, ready) => {
                sent.push({method, route, body});
                ready(JSON.stringify({profiles}));
            };
            createToast = () => {};
            standardSuccess = () => { makingRequest = false; };
            displayJoypadConfig();
        }, require("../systems/wii/metadata.json"));
        await collapsibleInputs(page);
        const select = (id, value) => page.select("#game-ez-" + id, value);
        const save = () => page.$eval("#game-ez-save", button => button.click());
        await select("profile", "Alternate");
        await select("extension", "None");
        await save();
        await select("player", "2");
        assert.strictEqual(await page.$eval("#game-ez-profile", input => input.value), "");
        await select("extension", "Nunchuk");
        await save();
        await select("player", "1");
        assert.strictEqual(await page.$eval("#game-ez-profile", input => input.value), "Alternate");
        assert.strictEqual(await page.$eval("#game-ez-extension", input => input.value), "None");
        const state = await page.evaluate(async () => {
            closeModal(true);
            const shadow = shadowLaunchTarget(game);
            const resume = shadowLaunchTarget(game, {...shadow, sessionId: "running"});
            profiles.Alternate.A = "key(67)";
            await launchGame(target.system, target.game, target.parents);
            const normal = sent.find(request => request.route === "/launch").body;
            const autoload = sent.find(request => request.route === "/controls-multiple").body;
            const sibling = gameEzControls({...target, parents: []});
            player = "other";
            const other = gameEzControls(target);
            player = "first";
            delete profilesDict.Alternate;
            const deleted = gameEzControls(target);
            return {normal, autoload, shadow, resume, sibling, other, deleted};
        });
        assert.strictEqual(state.normal.gameControls[0].values.A[0].button, "67");
        assert.strictEqual(state.normal.gameControls[0].extension, "None");
        assert.deepStrictEqual(state.normal.gameControls[1], {extension: "Nunchuk"});
        assert.strictEqual(state.autoload.controllers[0].values.A[0].button, "65");
        assert.deepStrictEqual(state.autoload.controllers[0].systems, ["menu", "wii"]);
        assert.deepStrictEqual(state.shadow.profileNames, ["Regular"]);
        assert.deepStrictEqual(state.shadow.gameProfiles, [{name: "Alternate", extension: "None"}, {name: "", extension: "Nunchuk"}]);
        assert.strictEqual(state.resume.gameProfiles, undefined);
        assert.strictEqual(state.resume.profileNames, undefined);
        assert.notStrictEqual(state.resume.token, state.shadow.token);
        assert.strictEqual(state.sibling, undefined);
        assert.strictEqual(state.other, undefined);
        assert.strictEqual(state.deleted[0].values.A[0].button, "65");
        await page.evaluate(() => displayJoypadConfig());
        for( const port of ["1", "2"] ) {
            await select("player", port);
            await select("profile", "");
            await select("extension", "");
            await save();
        }
        assert.strictEqual(await page.evaluate(() => localStorage.getItem(gameEzKey(target))), null);
        assert.deepStrictEqual(errors, []);
    } finally { await browser.close(); }
}

run().then(() => console.log("Per-game EZ Config browser checks passed")).catch(err => { console.error(err); process.exitCode = 1; });
