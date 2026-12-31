const assert = require("assert");
const fs = require("fs");
const http = require("http");
const path = require("path");
const os = require("os");
const {createTvRemoteRouter, controlBrowserMedia, navigationKeys, remoteGameKeyArgs} = require("../src/lib/tv-remotes");
const vm = require("vm");
const express = require("express");
const puppeteer = require("puppeteer");

const assets = path.join(__dirname, "../assets");
const cover = {url: "/assets/logo.png", width: 100, height: 150};
const longTitle = "The Complete Collection of Adventures from the Mountains to the Sea and Back Again";
function game(name, extra) {
    return Object.assign({game: name, currentSave: "default", saves: {default: {screenshots: []}}}, extra);
}
const systems = {
    browser: {games: {
        Bookmark: game("Bookmark", {siteUrl: "https://example.invalid/", favicon: true,
            cover: {url: "/assets/logo.png", width: 128, height: 128}}),
        [longTitle]: game(longTitle, {siteUrl: "https://example.invalid/collection",
            playtimeInfo: {totalSessions: 1, totalPlaytime: 600000}})
    }},
    gba: {games: {}},
    media: {games: {Film: game("Film", {rom: "Film.mp4"})}},
    nes: {games: {
        Atlas: game("Atlas", {cover}), Broken: game("Broken", {cover: {url: "/broken-cover.png"}}),
        Folder: {game: "Folder", isFolder: true, playtimeInfo: {totalSessions: 2, totalPlaytime: 4260000}, games: {
            Echo: game("Echo", {cover, lastLaunched: 999, currentSave: "slot-2", saves: {"slot-2": {screenshots: []}},
                playtimeInfo: {totalSessions: 2, totalPlaytime: 4260000}}),
            Archive: {game: "Archive", isFolder: true, games: {
                Leaf: game("Leaf"), Blur: game("Blur", {cover: {url: "/broken-cover.png"}})
            }},
            Extra: game("Extra", {cover: Object.assign({}, cover, {url: "/assets/logo.png?extra"})})
        }},
        "Folder Plus": {game: "Folder Plus", isFolder: true, games: {Pine: game("Pine")}},
        Paper: game("Paper")
    }},
    snes: {games: {Echo: game("Echo", {cover}), Lake: game("Lake"), Moon: game("Moon"), Ridge: game("Ridge"), Snow: game("Snow")}}
};

async function checkShadowShortcuts(browser, status) {
    const context = await browser.createIncognitoBrowserContext();
    try {
        // Running Management requests the current catalog when it opens.
        systems.snes.games.Lake.playing = true;
        status.tvGame = {system: "snes", game: "Lake", parents: [], tvSessionId: "tv", paused: false};
        const page = await context.newPage();
        page.setDefaultTimeout(6000);
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.evaluateOnNewDocument(() => Object.defineProperty(navigator, "getGamepads", {value: () => []}));
        await page.goto("http://guystation.invalid/");
        await page.waitForFunction(() => socket && socket.connected && document.querySelector("#systems.bookshelf"));
        const games = [
            {system: "media", game: "Film", parents: [], quitId: "film", ready: true, playing: false},
            {system: "nes", game: "Leaf", parents: ["Folder", "Archive"], quitId: "leaf", ready: true, playing: false},
            {system: "browser", game: "Bookmark", parents: [], quitId: "web", ready: true, playing: true}
        ];
        await page.evaluate(games => {
            window.shortcutEvents = [];
            const emit = socket.emit.bind(socket);
            socket.emit = (name, data, ack) => {
                if (name !== "shadow-quit" && name !== "shadow-quit-all") return emit(name, data, ack);
                shortcutEvents.push([name, data]);
                updateShadowGames([]);
                if (ack) ack({ok: true});
            };
            quitGame = () => shortcutEvents.push("TV Quit");
            goHome = () => shortcutEvents.push("TV Home");
            updateShadowGames(games);
            rememberShadowVisit("film");
            rememberShadowVisit("leaf");
            rememberShadowSession({...games[1], token: "private-tab-token"});
            localStorage.guystationShadowMode = "true";
            document.getElementById("search").value = currentSearch = "Film";
            draw({system: "media", games: {}, openFolders: {}});
        }, games);
        const selected = () => page.$eval(".system.selected .game.selected", el =>
            [el.closest(".system").dataset.system, el.dataset.game, el.classList.contains("hidden")]);
        assert.deepStrictEqual(await selected(), ["media", "Film", false]);
        await page.keyboard.press("Escape");
        assert.deepStrictEqual(await selected(), ["nes", "Leaf", false],
            "Home selects this browser's most recent visit, even when a different shadow game is selected");
        assert.deepStrictEqual(await page.evaluate(() => shortcutEvents), []);
        await page.keyboard.press("Escape");
        await page.waitForSelector(".modal #shadow-games-form");
        assert.strictEqual(await page.$(".modal #are-you-sure"), null);
        assert.deepStrictEqual(await page.$$eval(".modal [data-quit-id]", rows => rows.map(row => row.dataset.quitId)),
            ["tv", ...games.map(game => game.quitId)]);
        assert.deepStrictEqual(await page.evaluate(() => shortcutEvents), [], "Double Escape only opens Running Management");
        await page.click(".modal #quit-shadow-game");
        await page.waitForSelector(".modal #are-you-sure");
        assert.match(await page.$eval(".modal #are-you-sure", form => form.innerText), /Quit all 3 Shadow games for everyone/);
        assert.deepStrictEqual(await page.$$eval(".modal .shadow-quit-list li", items =>
            items.map(item => [item.firstChild.textContent, item.querySelector("small").textContent])),
            [["Film", "Media"], ["Leaf", "NES › Folder › Archive"], ["Bookmark", "Browser"]]);
        assert.deepStrictEqual(await page.evaluate(() => shortcutEvents), [], "Quit All must wait for confirmation");
        assert.strictEqual(await page.$eval("#search", input => input.value), "");
        assert.strictEqual(await page.$$eval(".system.selected .game.children-showing", items => items.length), 2);
        await page.click(".modal #are-you-sure button:last-child");
        await page.waitForFunction(() => shadowSession === null && !disableMenuControls);
        const quit = [["shadow-quit-all", {quitIds: games.map(game => game.quitId)}]];
        assert.deepStrictEqual(await page.evaluate(() => shortcutEvents), quit);

        // No remaining Shadow games must never redirect a shortcut to the TV.
        await page.keyboard.press("Escape");
        await page.keyboard.press("Escape");
        await page.waitForSelector(".modal #shadow-games-form");
        assert(await page.$eval(".modal #quit-shadow-game", button => button.hidden));
        assert(await page.$('.modal [data-quit-id="tv"]'));
        assert.deepStrictEqual(await page.evaluate(() => shortcutEvents), quit);
        await page.evaluate(() => { closeModal(true); localStorage.guystationShadowMode = "false"; });
        await page.waitForFunction(() => !disableMenuControls);
        await page.keyboard.press("Escape");
        assert.deepStrictEqual(await selected(), ["snes", "Lake", false]);
        assert.deepStrictEqual(await page.evaluate(() => shortcutEvents), quit);
        await page.keyboard.press("Escape");
        assert.deepStrictEqual(await page.evaluate(() => shortcutEvents), [...quit, "TV Quit"]);
        assert.deepStrictEqual(errors, []);
    } finally {
        delete systems.snes.games.Lake.playing;
        delete status.tvGame;
        await context.close();
    }
}

async function checkSteamEditing(page) {
    await page.evaluate(() => {
        for (const action of ["add-game", "update-game", "delete-game", "add-save", "change-save", "update-save", "delete-save"]) {
            const button = document.getElementById(action);
            if (!button.onclick || button.matches(".inactive, :disabled")) throw Error(action + " disabled on Steam");
            button.click();
            const form = document.querySelector(".modal #" + action + "-form");
            if (!form) throw Error(action + " did not open");
            const systems = form.querySelectorAll("#system-select, #old-system-select");
            if (systems.length !== (action === "update-game" ? 2 : 1)) throw Error("Missing system picker in " + action);
            for (const select of systems) {
                if (!select.value || select.querySelector('option[value="steam"]')) throw Error("Invalid Steam fallback in " + action);
                if (select.value !== "snes") throw Error(action + " should start on the closest populated shelf, got " + select.value);
            }
            if (action !== "add-game") {
                const game = form.querySelector("#game-select, #old-game-select").value;
                const highlighted = document.querySelector('.system[data-system="snes"] .game.selected');
                if (highlighted && game !== decodeURIComponent(highlighted.dataset.game)) throw Error("Lost the adjacent game in " + action);
                const entry = getGamesInFolder(extractParentsFromFolderMenu(action === "update-game", form), systems[0].value)[game];
                if (!entry || (action.endsWith("-save") && !entry.saves)) throw Error("Invalid game fallback in " + action);
            }
            closeModal(true);
        }
    });
    await page.waitForFunction(() => !disableMenuControls && !document.querySelector(".dying-modal"));
}

async function checkLoadingTrain(page) {
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const resting = await page.$eval("#wordmark", el => {
        const {left, top} = el.getBoundingClientRect();
        return {left, top};
    });
    await page.evaluate(() => startRequest());
    try {
        await page.waitForFunction(({left, top}) => {
            const el = document.getElementById("wordmark");
            const rect = el.getBoundingClientRect();
            const heading = getComputedStyle(el.parentElement);
            const controls = document.getElementById("search-sort");
            return rect.left < left - 3 && rect.right > 0 && rect.top === top && top >= 0 &&
                ["#search-sort", "#time", "#ip", "#open-players"].every(selector => {
                    const opacity = Number(getComputedStyle(document.querySelector(selector)).opacity);
                    return opacity > 0 && opacity < 1;
                }) &&
                heading.opacity === "1" && getComputedStyle(el).opacity === "1" &&
                Number(heading.zIndex) > Number(getComputedStyle(controls).zIndex) &&
                Number(heading.zIndex) > Number(getComputedStyle(document.getElementById("open-players")).zIndex) &&
                heading.pointerEvents === "none";
        }, {}, resting);
    } finally {
        await page.evaluate(() => endRequest());
    }
    assert.deepStrictEqual(await page.evaluate(() => ["#search-sort", "#time", "#ip", "#open-players"].map(selector =>
        getComputedStyle(document.querySelector(selector)).opacity)), ["1", "1", "1", "1"]);
    assert.deepStrictEqual(await page.$eval("#wordmark", el => {
        const {left, top} = el.getBoundingClientRect();
        return {left, top};
    }), resting);
}

async function checkBookshelfHeader(page) {
    const {boxes, width, libraryTop, inset, libraryBottomGap} = await page.evaluate(() => {
        const library = document.getElementById("systems");
        const libraryBounds = library.getBoundingClientRect();
        const ids = ["wordmark", "search-sort", "time", "ip", "open-players"];
        const boxes = ids.map(id => {
            const rect = document.getElementById(id).getBoundingClientRect();
            return {id, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom};
        }).filter(box => box.right > box.left);
        return {boxes, width: innerWidth, libraryTop: libraryBounds.top, inset: parseFloat(getComputedStyle(library).paddingLeft),
            libraryBottomGap: innerHeight - libraryBounds.bottom};
    });
    assert(boxes.some(box => box.id === "wordmark") && boxes.some(box => box.id === "search-sort"));
    const logo = boxes.find(box => box.id === "wordmark"), search = boxes.find(box => box.id === "search-sort");
    const near = (a, b) => Math.abs(a - b) <= 1;
    const players = boxes.find(box => box.id === "open-players");
    assert(players && near(width - players.right, inset) && near(players.top + players.bottom, libraryTop),
        "Players should be centered at the right shelf edge at " + width + "px");
    assert(await page.$eval("#open-players", button => {
        const icon = button.querySelector(".fa-user-circle");
        return icon && icon.offsetWidth > 0 && getComputedStyle(icon).color === "rgb(255, 255, 255)" &&
            button.offsetWidth >= 44 && button.offsetWidth === button.offsetHeight &&
            getComputedStyle(button).borderRadius === "50%" && button.getAttribute("aria-label").startsWith("Players");
    }), "Players should have a white circular icon and a touch-sized button");
    assert(inset >= 8 && inset <= 16 && near(search.left, inset), "Search and sort should align with the left shelf edge");
    assert(near(libraryBottomGap, 0), "The bookshelf should extend behind Cocoa to the bottom of the window");
    assert(search.right < logo.left, "Search and sort should stay to the left of GuyStation");
    assert(near((search.top + search.bottom) / 2, libraryTop / 2), "Search should be centered vertically");
    assert(near((logo.top + logo.bottom) / 2, libraryTop / 2), "The logo should share the search row");
    if (width > 480) {
        assert(near((logo.left + logo.right) / 2, width / 2), "GuyStation should be centered on the screen");
    } else {
        assert(near(players.left - logo.right, 8), "The phone logo should sit just left of Players");
        assert(near(libraryTop, search.bottom - search.top + 2 * inset), "The phone header should only take one row");
    }
    const time = boxes.find(box => box.id === "time"), ip = boxes.find(box => box.id === "ip");
    if (time && ip) {
        assert(near(players.left - time.right, 8) && near(players.left - ip.right, 8),
            "Time and IP should align just left of Players at " + width + "px");
        assert(near((time.top + ip.bottom) / 2, libraryTop / 2), "Time and IP should be centered as a group");
    }
    const rowHeight = Math.max(search.bottom - search.top, logo.bottom - logo.top, time && ip ? ip.bottom - time.top : 0);
    assert(Math.abs(libraryTop - rowHeight - 2 * inset) < 2, "Players should not add header height at " + width + "px");
    for (const [i, box] of boxes.entries()) {
        assert(box.left >= -1 && box.right <= width + 1 && box.top >= 0 && box.bottom <= libraryTop + 1,
            box.id + " extends outside the header at " + width + "px");
        for (const other of boxes.slice(i + 1)) {
            assert(box.right <= other.left || other.right <= box.left || box.bottom <= other.top || other.bottom <= box.top,
                box.id + " overlaps " + other.id + " at " + width + "px");
        }
    }
}

function checkTrainColors(background, paint) {
    // Normalizing the RGB channels removes differences in brightness and saturation.
    function hue(rgb) {
        const min = Math.min(...rgb), range = Math.max(...rgb) - min;
        assert(range > 0, "The train and its backdrop should be colored");
        return rgb.map(channel => (channel - min) / range);
    }
    const backdrop = background.match(/\d+/g).map(Number);
    const train = paint.match(/\d+/g).map(Number);
    assert(Math.max(...backdrop) + Math.min(...backdrop) < 0.6 * 255, "The backdrop should be dark");
    const a = hue(backdrop), b = hue(train);
    assert(a.every((value, i) => Math.abs(value - b[i]) < 0.1), "The train should match its backdrop");
}

async function checkTrainPassengers(page) {
    const result = await page.evaluate(async () => {
        function render(siteUrl, game = "Stream", system = "browser") {
            const row = document.createElement("div");
            addBookshelfCover(row, {game, siteUrl}, system, []);
            return row.querySelector(".bookshelf-fallback");
        }
        const url = "http://localhost/assets/stream.html";
        const tile = render(url);
        const icon = tile.querySelector(".bookshelf-train .bookshelf-stream");
        for (const cover of [tile, render(url, "Dog")]) {
            const row = cover.parentElement;
            const rider = cover.querySelector(".bookshelf-train img");
            rider.loading = "eager";
            await rider.decode();
            row.className = "bookshelf";
            row.style.cssText = "width:180px;height:250px;--shelf-cover-height:250px;position:fixed";
            document.body.appendChild(row);
            const train = rider.parentElement.getBoundingClientRect();
            const box = rider.getBoundingClientRect();
            row.remove();
            // The wagon fills the left half. Its rim is 60% down and its base is at 85%.
            const bottom = (box.bottom - train.top) / train.height;
            if (!(box.width > 0 && box.left > train.left && box.right < train.left + train.width / 2 &&
                box.top >= train.top && box.top < train.top + train.height / 2 && bottom > 0.73 && bottom < 0.85)) {
                throw new Error(rider.src + " should sit inside the wagon with its top visible above the rim");
            }
        }
        tile.style.color = tile.style.getPropertyValue("--train-paint");
        const others = [render(url, "Steam"), render(url, "Stream", "media"), render("http://localhost/"),
            render("https://example.org/assets/stream.html"), render("http://localhost:9000/assets/stream.html"),
            render("http://10.0.5.18/"), render("http://localhost/watch?url=/assets/stream.html")];
        return {icon: icon.getAttribute("src"), color: tile.style.backgroundColor, paint: tile.style.color, title: tile.textContent,
            relative: !!render("/assets/stream.html?input=1").querySelector(".bookshelf-stream"),
            others: others.every(el => el.querySelector(".bookshelf-animal") && !el.querySelector(".bookshelf-stream"))};
    });
    const {color, paint, ...cover} = result;
    checkTrainColors(color, paint);
    const [r, g, b] = color.match(/\d+/g).map(Number);
    assert(b > r && b > g, "The local Stream cover should stay blue");
    assert.deepStrictEqual(cover, {icon: "/assets/stream-controller.svg", title: "Stream", relative: true, others: true});
}

async function checkAnimalCovers(page) {
    const files = fs.readdirSync(path.join(assets, "animals")).filter(name => name.endsWith(".svg"));
    assert.strictEqual(files.length, 50);
    assert.deepStrictEqual(await page.evaluate(() => bookshelfAnimals.map(name => name + ".svg").sort()), files.sort());
    assert.deepStrictEqual(await page.evaluate(() => [
        "Peppa Pig", "Mickey Mouse Clubhouse", "DuckTales", "Red Pandas", "Peregrine-Falcon",
        "Mice and Wolves", "Wolves", "Bunnies", "Rabbit's Adventure", "Cats & Dogs",
        "Catherine", "Lionheart", "Hotdog", "Education"
    ].map(title => bookshelfAnimalInTitle(title) || null)), [
        "pig", "mouse", "duck", "red-panda", "peregrine-falcon",
        "mouse", "wolf", "bunny", "bunny", "cat", null, null, null, null
    ]);
    const icons = await page.evaluate(async () => {
        // Give the same title different artwork, including dark and transparent padding.
        async function render(color) {
            const canvas = document.createElement("canvas");
            canvas.width = canvas.height = 32;
            const context = canvas.getContext("2d");
            context.fillStyle = "#111";
            context.fillRect(4, 4, 24, 24);
            context.fillStyle = color;
            context.fillRect(9, 9, 14, 14);
            const row = document.createElement("div");
            const site = {game: "Site", favicon: true, cover: {url: canvas.toDataURL()}};
            addBookshelfCover(row, site, "browser", ["Links"]);
            const icon = row.querySelector(".bookshelf-train .bookshelf-site-icon");
            // decode() can resolve before the tint's load handler runs.
            await new Promise((resolve, reject) => {
                icon.addEventListener("load", resolve, {once: true});
                icon.addEventListener("error", reject, {once: true});
                icon.loading = "eager";
            });
            function colors(container) {
                const tile = container.querySelector(".bookshelf-train .bookshelf-site-icon").closest(".bookshelf-placeholder");
                container.style.color = tile.style.getPropertyValue("--train-paint");
                return [tile.style.backgroundColor, container.style.color];
            }
            // The folder creates another train for the same icon using its cached tint.
            const folder = document.createElement("div");
            addBookshelfFolder(folder, {game: "Links", games: {Site: site}}, "browser", []);
            return {cover: colors(row), preview: colors(folder)};
        }
        return Promise.all(["#18dd70", "#2244ef", "#aaa"].map(render));
    });
    for (const {cover, preview} of icons) assert.deepStrictEqual(preview, cover, "Folder should reuse the site's train colors");
    for (const {cover} of icons.slice(0, 2)) checkTrainColors(...cover);
    const [green, blue, gray] = icons.map(({cover}) => cover[0].match(/\d+/g).map(Number));
    assert(green[1] > green[2] && green[2] > green[0], "Green icon needs a green tint");
    assert(blue[2] > blue[1] && blue[1] > blue[0], "Blue icon needs a blue tint");
    assert(gray[0] < 0.3 * 255, "A neutral site background should stay dark");
    for (const color of icons[2].cover) {
        const rgb = color.match(/\d+/g).map(Number);
        assert(rgb[0] === rgb[1] && rgb[1] === rgb[2], "Neutral icon needs a neutral train and background");
    }
    const colors = await page.evaluate(async files => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 32;
        const context = canvas.getContext("2d", {willReadFrequently: true});
        function checkTransparency(image, file) {
            context.clearRect(0, 0, 32, 32);
            context.drawImage(image, 0, 0, 32, 32);
            const pixels = context.getImageData(0, 0, 32, 32).data;
            const alpha = pixels.filter((_, i) => i % 4 === 3);
            // Thumbnail resampling and antialiasing can leave near-opaque pixels.
            if (!alpha.some(value => value < 8) || !alpha.some(value => value > 245)) {
                throw new Error(file + " needs both art and transparency");
            }
        }
        const train = new Image();
        train.src = "/assets/cover-train.webp";
        await train.decode();
        checkTransparency(train, train.src);
        const colors = [];
        for (const file of files) {
            const row = document.createElement("div");
            const name = file.slice(0, -4).replace(/-/g, " ").toUpperCase();
            addBookshelfCover(row, {game: "The " + name + " Adventure"}, "nes", ["Favorites"]);
            const image = row.querySelector(".bookshelf-train .bookshelf-animal");
            if (image.getAttribute("src") !== "/assets/animals/" + file) throw new Error("Wrong animal for " + name);
            await new Promise((resolve, reject) => {
                image.addEventListener("load", resolve, {once: true});
                image.addEventListener("error", reject, {once: true});
                image.loading = "eager";
            });
            checkTransparency(image, file);
            const tile = image.closest(".bookshelf-placeholder");
            row.style.color = tile.style.getPropertyValue("--train-paint");
            colors.push([tile.style.backgroundColor, row.style.color]);
        }
        return colors;
    }, files);
    for (const [background, paint] of colors) checkTrainColors(background, paint);

    // A title match fixes the passenger, while the path still controls its train.
    const foxes = await page.evaluate(() => [[], ["Cats"]].map(folders => {
        const row = document.createElement("div");
        addBookshelfCover(row, {game: "123", title: "Star Fox 64"}, "n64", folders);
        const image = row.querySelector(".bookshelf-animal");
        return [image.getAttribute("src"), image.closest(".bookshelf-placeholder").style.getPropertyValue("--train-paint")];
    }));
    for (const [src] of foxes) assert.strictEqual(src, "/assets/animals/fox.svg");
    assert.notDeepStrictEqual(foxes[0][1], foxes[1][1]);

    // Vary one component at a time. A single pair of titles can legitimately
    // collide, so check for variety across a group instead.
    const art = await page.evaluate(() => {
        const systems = ["nes", "snes", "gba", "media", "browser"];
        const names = ["Bird", "Cloud", "Rain", "Sky", "Sun"];
        for (const id of systems) systemsDict[id].games.Bird = {game: "Bird"};
        for (const name of names) {
            systemsDict.nes.games[name] = {game: name};
            const parent = "Games " + name;
            systemsDict.nes.games[parent] = {game: parent, isFolder: true, games: {
                Inner: {game: "Inner", isFolder: true, games: {Bird: {game: "Bird"}}}
            }};
        }
        const path = ["Games Cloud", "Inner"];
        getGamesInFolder(path, "nes").Bird.lastLaunched = Date.now();
        const tile = (system, name, parents = [], layer = ".bookshelf-fallback") => {
            const row = document.querySelector(`.system[data-system="${system}"] ` +
                `.bookshelf-game[data-game="${encodeURIComponent(name)}"][data-parents="${parentsArrayToString(parents)}"]`);
            const style = getComputedStyle(row.querySelector(layer));
            return [row.querySelector(".bookshelf-train .bookshelf-animal").getAttribute("src"),
                style.backgroundColor, style.getPropertyValue("--train-paint")];
        };
        const start = generateStartSystem();
        start.openFolders.nes = names.flatMap(name => [
            {game: "Games " + name, parents: []}, {game: "Inner", parents: ["Games " + name]}
        ]);
        clearSearch();
        draw(start);
        const original = tile("nes", "Bird", path);
        const folder = tile("nes", "Games Cloud", [], ".bookshelf-layer");
        const recent = tile("recent", "Bird", path);
        currentSearch = "Bird";
        redraw(null, null, null, null, null, null, true);
        const search = tile("nes", "Bird", path);
        clearSearch();
        draw(start);
        return {original, folder, recent, search, systems: systems.map(id => tile(id, "Bird")),
            titles: names.map(name => tile("nes", name)),
            folders: names.map(name => tile("nes", "Bird", ["Games " + name, "Inner"]))};
    });
    assert.deepStrictEqual(art.folder, art.original);
    assert.deepStrictEqual(art.recent, art.original);
    assert.deepStrictEqual(art.search, art.original);
    for (const group of ["systems", "titles", "folders"]) {
        assert(new Set(art[group].map(([src]) => src)).size > 1, group + " should influence the animal");
        assert(new Set(art[group].map(([, color]) => color)).size > 1, group + " should influence the background");
        assert(new Set(art[group].map(([, , paint]) => paint)).size > 1, group + " should influence the train");
    }
}

async function checkSlowBookshelf(page) {
    // Give a square cover room to grow without hitting the narrow-screen width cap.
    await page.setViewport({...page.viewport(), width: 1280, height: 720});
    const jump = await page.evaluate(() => {
        clearSearch();
        localStorage.guystationMenuView = "bookshelf";
        systemsDict.snes.games.Square = {game: "Square", cover: {url: "/assets/logo.png", width: 240, height: 240}};
        // Simulate one expensive build, without timing assertions on the test machine.
        const drawRows = drawBookshelves;
        window.drawBookshelves = (rows, index) => drawRows(rows, index, 500);
        try { draw({system: "recent"}); } finally { window.drawBookshelves = drawRows; }
        const root = document.getElementById("systems");
        const shelf = root.querySelector('[data-system="snes"]');
        const card = shelf.querySelector('[data-game="Square"]');
        const deferred = !card.querySelector("img") && card.offsetWidth === card.offsetHeight;
        // Jump before the observer has fired. The destination should paint immediately.
        selectBookshelfItem(shelf, card, false, {centerShelf: true, smooth: false});
        const result = [deferred, !!card.querySelector(".bookshelf-cover"), card.offsetWidth === card.offsetHeight,
            getComputedStyle(card).animationIterationCount !== "infinite"];
        redraw();
        const next = document.getElementById("systems");
        return result.concat(next.classList.contains("bookshelf-light"),
            next.querySelector(".system.selected .game.selected").dataset.game);
    });
    assert.deepStrictEqual(jump, [true, true, true, true, true, "Square"]);
    await page.waitForFunction(() => !document.getElementById("systems").getAnimations({subtree: true}).length);
    // Scrolling the viewport without changing selection must also reveal unloaded art.
    await page.evaluate(() => {
        const root = document.getElementById("systems");
        root.scrollTop = 0;
    });
    await page.waitForSelector('#systems [data-is-recent] .bookshelf-game img');
}

async function checkTitleNavigation(page, launches) {
    const parent = "Archive & Shows > 1";
    const path = ["Folder", parent];
    const originalLaunches = launches.length;
    for (const view of ["bookshelf", "classic"]) {
        await page.evaluate(({view, path}) => {
            // The same folder name exists in two branches. Its punctuation is part of the name.
            for (const branch of ["Folder", "Folder Plus"]) {
                systemsDict.nes.games[branch].games[path[1]] = {game: path[1], isFolder: true, games: {}};
            }
            systemsDict.nes.games.Folder.games[path[1]].games.Feature = {game: "Feature", lastLaunched: Date.now()};
            clearSearch();
            localStorage.guystationMenuView = view;
            const start = generateStartSystem();
            start.system = "recent";
            start.games.recent = {sourceSystem: "nes", game: "Feature", parents: parentsArrayToString(path)};
            start.openFolders.nes = [{game: "Folder Plus", parents: []}];
            draw(start);
        }, {view, path});
        const area = ".system.selected " + (view === "bookshelf" ? ".bookshelf-title .bookshelf-context" : ".game.selected .game-folder");
        const buttons = area + " button";
        assert.deepStrictEqual(await page.$$eval(buttons, els => els.map(el => el.textContent)), path);
        const links = await page.$$(buttons);
        await links[1].focus();
        await page.keyboard.press(view === "bookshelf" ? "Enter" : "Space");
        async function expectFolder(name, parents) {
            await page.waitForFunction((name, parents) => {
                const row = document.querySelector(".system.selected[data-system='nes'] .game.selected");
                return row && row.classList.contains("children-showing") && decodeURIComponent(row.dataset.game) === name &&
                    row.dataset.parents === parentsArrayToString(parents);
            }, {}, name, parents);
            assert(await page.$(".system.selected [data-game='Folder%20Plus'].children-showing"));
        }
        await expectFolder(parent, ["Folder"]);
        assert(await page.evaluate(() => document.activeElement.matches(".system.selected .game.selected")));
        if (view === "bookshelf") {
            await page.hover(".system.selected .bookshelf-name > button");
            assert.strictEqual(await page.$eval(".system.selected .bookshelf-name > button", el => getComputedStyle(el).textDecorationLine), "none");
            await page.click(".system.selected .bookshelf-name > button");
            assert.strictEqual(await page.$(".system.selected .game.selected.children-showing"), null);
        }
        await page.click(buttons);
        await expectFolder("Folder", []);
        // Click each ancestor directly from the same game's path.
        for (const [index, folder] of path.entries()) {
            await page.type("#search", "Feature");
            await page.waitForSelector(".system.selected .game.selected[data-game='Feature']");
            const link = buttons + ":nth-of-type(" + (index + 1) + ")";
            await page.hover(link);
            assert.strictEqual(await page.$eval(link, el => getComputedStyle(el).textDecorationLine), "none");
            await page.click(link);
            await expectFolder(folder, path.slice(0, index));
            assert.strictEqual(await page.$eval("#search", input => input.value), "");
        }
        assert.strictEqual(launches.length, originalLaunches);
    }
    await page.evaluate(path => {
        localStorage.guystationMenuView = "bookshelf";
        const start = generateStartSystem();
        start.system = "nes";
        start.games.nes = {game: "Feature", parents: parentsArrayToString(path)};
        draw(start);
    }, path);
    await page.click(".system.selected .bookshelf-name > button");
    await page.waitForFunction(() => !makingRequest);
    assert.deepStrictEqual(launches.slice(originalLaunches), [{system: "nes", game: "Feature", parents: path}]);
}

async function checkPipSources(page, starts) {
    const channel = {game: "ESPN", siteUrl: "https://example.invalid/watch?channel=ESPN&live=1",
        script: ["document.querySelector('button.play').click()"], lastLaunched: Date.now()};
    await page.evaluate(channel => {
        systemsDict.browser.games.TV = {game: "TV", isFolder: true, games: {ESPN: channel}};
        systemsDict.browser.games.Pending = {game: "Pending", status: "downloading", siteUrl: channel.siteUrl};
    }, channel);
    async function open(system, game, parents = []) {
        await page.evaluate(({system, game, parents}) => {
            const start = generateStartSystem();
            start.system = system;
            start.games[system] = {game, parents: parentsArrayToString(parents)};
            if (system === "recent") start.games[system].sourceSystem = "browser";
            draw(start);
            document.getElementById("picture-in-picture").click();
        }, {system, game, parents});
        await page.waitForSelector(".modal-shown #pip-url-input");
        assert.strictEqual(await page.$eval(".system.selected .game.selected", el => decodeURIComponent(el.dataset.game)), game);
    }
    async function dismiss() {
        await page.evaluate(() => closeModal());
        await page.waitForFunction(() => !document.querySelector(".dying-modal, .modal"));
    }
    const press = label => page.$$eval("#pip-form button", (buttons, label) =>
        buttons.find(button => button.textContent === label).click(), label);
    async function start(label) {
        const count = starts.length;
        await press(label);
        await page.waitForSelector("#pip-form button.inactive", {hidden: true});
        assert.strictEqual(starts.length, count + 1, label + " should send one PiP request");
    }
    const value = () => page.$eval("#pip-url-input", input => input.value);
    await open("recent", "ESPN", ["TV"]);
    await page.$eval("#pip-mute-video-input", input => input.click());
    await start("Use Browser");
    assert.strictEqual(await value(), channel.siteUrl);
    assert.deepStrictEqual(starts, [{url: channel.siteUrl, script: channel.script, muteMode: "browser"}]);

    // A saved channel script must never run on a URL typed into the form.
    const other = "https://example.invalid/other";
    await page.$eval("#pip-url-input", input => input.select());
    await page.keyboard.type(other);
    await start("Apply");
    assert.deepStrictEqual(starts[1], {url: other, script: null, muteMode: "browser"});
    await dismiss();

    await open("browser", "Bookmark");
    await start("Use Browser");
    assert.deepStrictEqual(starts[2], {url: systems.browser.games.Bookmark.siteUrl, script: null, muteMode: "game"});
    await dismiss();
    for (const game of ["TV", "Pending"]) {
        await open("browser", game);
        assert(!await page.$$eval("#pip-form button", buttons => buttons.some(button => button.textContent === "Use Browser")));
        await dismiss();
    }
    await open("media", "Film");
    await press("Use Media");
    assert.strictEqual(await value(), "http://localhost/systems/media/games/Film/Film.mp4");
    assert.strictEqual(starts.length, 3, "Use Media should still wait for Apply");
    await dismiss();
}

async function checkNarrowTitle(page, swipe) {
    await page.setViewport({width: 375, height: 667, isMobile: true, hasTouch: true});
    await page.waitForSelector(".system.selected");
    const folders = ["Adventure Collection", "Original Episodes", "Season One"];
    await page.evaluate(({folders, title}) => {
        localStorage.guystationMenuView = "bookshelf";
        const start = generateStartSystem();
        start.system = "nes";
        start.games.nes = {game: title, parents: parentsArrayToString(folders)};
        start.openFolders.nes = [];
        let entries = systemsDict.nes.games;
        for (const [index, name] of folders.entries()) {
            entries[name] = {game: name, isFolder: true, games: {}};
            start.openFolders.nes.push({game: name, parents: folders.slice(0, index)});
            entries = entries[name].games;
        }
        entries[title] = {game: title};
        draw(start);
    }, {folders, title: longTitle});
    const trail = ".system.selected .bookshelf-context";
    const bounds = await page.$eval(trail, el => {
        el.scrollIntoView({block: "center"});
        const rect = el.getBoundingClientRect(), title = el.parentElement.querySelector(".bookshelf-title-button");
        return {x: rect.right - 6, y: rect.top + rect.height / 2, width: rect.width, overflow: el.scrollWidth - el.clientWidth,
            titleWidth: title.getBoundingClientRect().width};
    });
    assert(bounds.width > 30 && bounds.titleWidth > 30 && bounds.overflow > 0, "Both the long title and scrollable path should be visible");
    for (let i = 0; i < 8; i++) {
        if (await page.$eval(trail, el => el.scrollLeft + el.clientWidth >= el.scrollWidth - 1)) break;
        await swipe({x: bounds.x, y: bounds.y}, 12 - bounds.width, 0);
    }
    await page.waitForFunction(selector => {
        const el = document.querySelector(selector);
        return el.scrollLeft > 0 && el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
    }, {}, trail);
    await page.tap(trail + " button:last-of-type");
    await page.waitForSelector(".system.selected .game.selected.children-showing[data-game='Season%20One']");
}

async function checkSharedRemotes(page, roku, lg) {
    const context = await page.browser().createIncognitoBrowserContext();
    try {
        const other = await context.newPage();
        const errors = [];
        other.on("pageerror", error => errors.push(error.message));
        other.setDefaultTimeout(6000);
        await other.evaluateOnNewDocument(() => {
            Object.defineProperty(Navigator.prototype, "getGamepads", {configurable: true, value: () => []});
        });
        await other.goto(page.url());
        await other.waitForSelector(".player-wrapper");
        await other.waitForFunction(() => tvRemotes.list().length === 2);
        const shared = await other.evaluate(() => tvRemotes.list());
        assert.deepStrictEqual(shared.map(r => r.id).sort(), [roku.id, lg.id].sort());
        assert(shared.every(remote => !("key" in remote)));
        assert(await other.evaluate(() => !localStorage.guystationTvRemotes && !localStorage.guystationWakeRemote));

        await other.evaluate(() => displaySettings());
        await other.waitForSelector(".modal-shown #update-settings-button");
        assert.strictEqual(await other.$eval("#power-off-tv-remote", select => select.value), "");
        await other.select("#wake-tv-remote", roku.id);
        await other.select("#power-off-tv-remote", lg.id);
        await other.click("#update-settings-button");
        await other.waitForFunction((wake, off) => tvWake.id === wake && tvPowerOff.id === off, {}, roku.id, lg.id);
        await other.evaluate(() => tvRemotes.open());
        await other.waitForSelector(".modal-shown .tv-toolbar select");
        await other.select(".tv-toolbar select", lg.id);
        const choices = () => [localStorage.guystationWakeRemote, localStorage.guystationLastRemote];
        assert.deepStrictEqual(await other.evaluate(choices), [roku.id, lg.id]);
        assert.deepStrictEqual(await page.evaluate(choices), [lg.id, roku.id]);
        assert.strictEqual(await page.evaluate(() => localStorage.guystationPowerOffRemote), roku.id);
        assert.strictEqual(await other.evaluate(() => localStorage.guystationPowerOffRemote), lg.id);

        // Delete the first browser's wake target from the second browser. The
        // first must drop it via the station notification without a page reload.
        await page.waitForFunction(() => socket && socket.connected);
        await other.click('[aria-label="Edit Remote"]');
        other.once("dialog", dialog => dialog.accept());
        await other.click(".tv-manage button:last-child");
        await other.waitForFunction(() => tvRemotes.list().length === 1);
        await page.waitForFunction(() => tvRemotes.list().length === 1 && !tvWake.id && !localStorage.guystationWakeRemote);
        assert.strictEqual(await other.evaluate(() => tvWake.id), roku.id);
        assert(await other.evaluate(() => !tvPowerOff.id && !localStorage.guystationPowerOffRemote));
        assert.strictEqual(await page.evaluate(() => tvPowerOff.id), roku.id);

        // A browser upgrading from local-only remotes has one duplicate and
        // one new TV. Both preferences must follow their assigned server IDs.
        await other.evaluate(roku => {
            const duplicate = {...roku, id: "101-102-103-104"};
            const added = {id: "201-202-203-204", name: "Office", ip: "192.168.1.43",
                type: "bravia", key: "fixture-psk", mac: ""};
            localStorage.guystationTvRemotes = JSON.stringify([duplicate, added]);
            localStorage.guystationWakeRemote = duplicate.id;
            localStorage.guystationLastRemote = added.id;
        }, roku);
        await other.reload();
        await other.waitForSelector(".player-wrapper");
        await other.waitForFunction(() => !localStorage.guystationTvRemotes && tvRemotes.list().length === 2);
        const imported = await other.evaluate(() => tvRemotes.list().find(r => r.name === "Office"));
        assert(imported && imported.id !== "201-202-203-204" && !("key" in imported));
        assert.deepStrictEqual(await other.evaluate(choices), [roku.id, imported.id]);
        assert.strictEqual(await other.evaluate(() => tvWake.id), roku.id);
        await page.waitForFunction(id => tvRemotes.list().some(remote => remote.id === id), {}, imported.id);
        assert(await page.evaluate(() => !localStorage.guystationWakeRemote && !localStorage.guystationTvRemotes));
        assert.deepStrictEqual(errors, []);
    } finally {
        await context.close();
    }
}

async function tapRemote(page, selector, command) {
    const response = page.waitForResponse(res => res.url().endsWith("/tv-remote") &&
        JSON.parse(res.request().postData()).action === command.action);
    await page.tap(selector);
    const result = await response;
    assert(result.ok(), await result.text());
    assert.deepStrictEqual(JSON.parse(result.request().postData()), command);
    return result.json();
}

const keyboardButton = '.tv-toolbar [aria-label="Keyboard"]';
const keyboardKey = key => '#pad-keyboard [data-key="' + key + '"]';
async function openRemoteKeyboard(page, target) {
    await page.waitForSelector(keyboardButton + ":enabled");
    await page.tap(keyboardButton);
    await page.waitForSelector(keyboardKey("Done"), {visible: true});
    assert(await page.$eval("#pad-keyboard", el => el.scrollWidth <= el.clientWidth && el.offsetWidth <= innerWidth),
        "The live keyboard should fit the phone");
    return key => tapRemote(page, keyboardKey(key), {id: "guystation", action: "key", key, target});
}

async function checkAirMouse(page, host) {
    const moves = [], buttons = [];
    let position = {x: 960, y: 540};
    Object.assign(host, {
        DOWN: "down", UP: "up", remotePointerWindow: async () => "456",
        robot: {
            getScreenSize: () => ({width: 1920, height: 1080}),
            getMousePos: () => position,
            moveMouse(x, y) { moves.push(position = {x, y}); },
            mouseToggle(state, button) { buttons.push([state, button]); }
        }
    });
    const pointer = {id: "guystation", action: "pointer", target: "menu", dx: 0, dy: 0};
    await page.waitForSelector("#air-mouse:enabled");
    await page.tap("#air-mouse");
    assert(await page.$eval(".tv-touchpad", el => el.innerText.includes("HTTPS")), "HTTP should offer a touchpad");
    await tapRemote(page, ".tv-touchpad", {...pointer, click: "left"});
    await tapRemote(page, ".tv-air-controls .tv-row button:last-child", {...pointer, click: "right"});
    assert.deepStrictEqual(buttons, [["down", "left"], ["up", "left"], ["down", "right"], ["up", "right"]]);
    const pointerResponse = () => page.waitForResponse(res => res.url().endsWith("/tv-remote") &&
        JSON.parse(res.request().postData()).action === "pointer");
    const box = await (await page.$(".tv-touchpad")).boundingBox();
    await page.mouse.move(box.x + 30, box.y + 30);
    await page.mouse.down();
    await page.waitForTimeout(380);
    await page.mouse.up();
    const swipe = pointerResponse();
    await page.mouse.down();
    await page.mouse.move(box.x + 45, box.y + 50);
    await page.mouse.up();
    assert((await swipe).ok());
    assert(position.x > 960 && position.y > 540);
    assert.strictEqual(buttons.length, 4, "Holding or swiping must not trigger a click");
    position = {x: 960, y: 540};
    await page.tap("#air-mouse");
    await page.evaluate(() => {
        Object.defineProperty(window, "isSecureContext", {configurable: true, value: true});
        window.permissionsAsked = 0;
        window.DeviceMotionEvent = {requestPermission: async () => ++permissionsAsked === 1 ? "denied" : "granted"};
        window.turn = (alpha, beta, gamma) => {
            const event = new Event("devicemotion");
            event.rotationRate = {alpha, beta, gamma};
            event.accelerationIncludingGravity = {x: 0, y: 0, z: 9.8};
            window.dispatchEvent(event);
        };
    });
    await page.tap("#air-mouse");
    await page.waitForFunction(() => document.querySelector(".tv-touchpad").innerText.includes("denied"));
    await page.tap("#air-mouse");
    await page.tap("#air-mouse");
    assert.strictEqual(await page.evaluate(() => permissionsAsked), 2);
    assert(await page.$eval(".modal", el => el.scrollWidth <= el.clientWidth));
    moves.length = 0;
    const response = pointerResponse();
    await page.evaluate(() => turn(25, 0, -35));
    const result = await response;
    assert(result.ok(), await result.text());
    assert(position.x > 960 && position.y < 540, "A right and upward turn should move the station pointer right and up");
    await page.evaluate(() => {
        turn(.2, 0, -.2);
        window.dispatchEvent(new Event("pagehide"));
        turn(70, 70, 70);
    });
    assert.strictEqual(await page.$eval("#air-mouse", el => el.getAttribute("aria-pressed")), "false");
    await page.evaluate(() => { delete window.isSecureContext; delete window.DeviceMotionEvent; });
    await page.waitForTimeout(70);
    assert.strictEqual(moves.length, 1, "Motion should stop when the phone leaves the page");
}

async function checkStationKeyboard(page, station, media, host) {
    // The phone and the station are separate devices, each with its own focused window.
    const session = await station.target().createCDPSession();
    await session.send("Emulation.setFocusEmulationEnabled", {enabled: true});
    await checkAirMouse(page, host);
    const selected = () => station.$eval(".system.selected", el => el.dataset.system);
    const initial = await selected();
    await media("down");
    assert.notStrictEqual(await selected(), initial);
    await media("up");
    assert.strictEqual(await selected(), initial);
    await station.evaluate(() => {
        const button = document.body.appendChild(document.createElement("button"));
        button.id = "remote-enter";
        button.onclick = event => { event.stopPropagation(); button.remove(); };
        button.focus();
    });
    await media("select");
    assert.strictEqual(await station.$("#remote-enter"), null, "OK should activate the focused control");
    await station.focus("#search");
    const key = await openRemoteKeyboard(page, "menu");
    await key("a");
    await key("b");
    await key("ArrowLeft");
    await key("z");
    assert.strictEqual(await station.$eval("#search", el => el.value), "azb");
    await page.tap(keyboardKey("Text"));
    await page.tap(keyboardKey("c"));
    await tapRemote(page, keyboardKey("Send"), {id: "guystation", action: "text", text: "c", target: "menu"});
    assert.strictEqual(await station.$eval("#search", el => el.value), "azcb");
    await station.evaluate(() => {
        clearSearch();
        document.getElementById("search").blur();
        redraw();
    });
    await session.detach();
}

async function checkGameRemote(page, host, media) {
    const keys = [];
    const emulator = {pid: 123, menuRequested: false};
    let focus = "457";
    Object.assign(host, {currentSystem: "nes", currentGame: "Atlas", currentGameStart: 15, currentEmulator: emulator,
        execFile: async (program, args) => {
            if (program === "xwininfo") {
                assert.deepStrictEqual(Array.from(args), ["-id", "456", "-tree"]);
                return {stdout: "  Parent window id: 0x123\n     0x1c9 (has no name)"};
            }
            assert.strictEqual(program, "xdotool");
            if (args[0] === "getactivewindow") return {stdout: "456"};
            if (args[0] === "getwindowpid") return {stdout: "123"};
            if (args[0] === "getwindowfocus") return {stdout: focus};
            assert.strictEqual(args[1], "--window");
            assert.strictEqual(args[2], "457");
            keys.push([args[0], args[args.length - 1]]);
        }
    });
    try {
        await media("right");
        assert.strictEqual(await page.$eval(".tv-media-info strong", el => el.textContent), "Atlas");
        await media("select");
        const key = await openRemoteKeyboard(page, "game:15");
        await key("Tab");
        await key("a");
        await page.tap(keyboardKey("Done"));
        assert.deepStrictEqual(keys.splice(0), [["key", "Right"], ["key", "Return"], ["key", "Tab"], ["type", "a"]]);
        focus = "291";
        await assert.rejects(host.sendMediaCommand("up"), /front/);
        focus = "457";
        emulator.pid = 789;
        await assert.rejects(host.sendMediaCommand("up"), /front/);
        host.currentGameStart = 16;
        await assert.rejects(host.sendMediaCommand("key", "x", "game:15"), /player changed/i);
        assert.deepStrictEqual(keys, [], "Never type into another process or a new session");
    } finally {
        Object.assign(host, {currentSystem: "media", currentGame: null, currentGameStart: null, currentEmulator: true});
    }
}

async function checkTvRemotes(page, station, host) {
    await page.setViewport({width: 390, height: 844, isMobile: true, hasTouch: true});
    await page.reload();
    await page.waitForSelector(".player-wrapper");
    const press = (action, id) => tapRemote(page, '[data-command="' + action + '"]', {action, id});
    await page.tap(".player-wrapper");
    await page.waitForFunction(() => document.querySelector("#functions").getBoundingClientRect().right <= innerWidth);
    await page.tap("#tv-remotes");
    await page.waitForSelector(".modal-shown .tv-media-playback");
    const selectedRemote = () => page.$eval(".tv-toolbar select", el => el.value);
    assert.strictEqual(await selectedRemote(), "guystation");
    assert.deepStrictEqual(await page.evaluate(() => tvRemotes.list()), []);
    assert.strictEqual(await page.$('[aria-label="Edit Remote"]'), null);
    assert(await page.$('[data-command="playPause"]:disabled'));
    await page.waitForSelector(keyboardButton + ":enabled");
    assert.strictEqual(await page.$$eval(".tv-pad button:enabled", buttons => buttons.length), 5);
    const media = action => press(action, "guystation");
    await checkStationKeyboard(page, station, media, host);
    await station.evaluate(() => tvRemotes.open());
    assert.strictEqual((await host.sendMediaCommand("status")).target, null, "A remote cannot type into itself");
    await station.evaluate(() => closeModal(true));
    await station.waitForFunction(() => !disableMenuControls);
    await checkGameRemote(page, host, media);
    assert(await page.$eval(".modal", el => el.scrollWidth === el.clientWidth));
    await page.tap('[aria-label="Add Remote"]');
    await page.tap('.tv-editor button[type=button]');
    assert.strictEqual(await selectedRemote(), "guystation");

    // A separate station page plays a silent clip. Taps on the phone must control that page.
    await station.evaluate(() => {
        systemsDict.media.games = {
            First: {game: "First", rom: "remote.webm"}, Second: {game: "Second", rom: "remote.webm"}
        };
        displayRemoteMedia("media", "First", [], true);
    });
    await station.waitForFunction(() => document.querySelector("#remote-media-form video").readyState >= 2);
    await station.evaluate(() => document.querySelector("#remote-media-form video").pause());
    await page.waitForSelector('.tv-media-info + .tv-row [data-command="playPause"]:enabled');
    assert.strictEqual(await page.$eval(".tv-media-info strong", el => el.textContent), "First");
    assert.strictEqual((await media("playPause")).paused, false);
    await station.waitForFunction(() => document.querySelector("#remote-media-form video").currentTime > 0);
    const paused = await media("playPause");
    assert(paused.paused);
    assert(await station.$eval("#remote-media-form video", el => el.paused));
    assert.strictEqual(await page.$("#remote-media-form"), null);
    assert(Math.abs((await media("forward")).currentTime - paused.currentTime - 10) < 0.05);
    assert(Math.abs((await media("rewind")).currentTime - paused.currentTime) < 0.05);
    assert.strictEqual((await media("rewind")).currentTime, 0);
    assert.strictEqual((await media("volumeDown")).volume, 0.95);
    assert.strictEqual((await media("mute")).volume, 0);
    assert.strictEqual((await media("mute")).volume, 0.95);
    assert.strictEqual((await media("volumeUp")).volume, 1);
    assert.strictEqual((await media("down")).volume, 0.95);
    assert.strictEqual((await media("up")).volume, 1);
    assert.strictEqual((await media("right")).currentTime, 5);
    assert.strictEqual((await media("left")).currentTime, 0);
    assert.strictEqual((await media("select")).paused, false);
    await station.keyboard.press("Space");
    await station.waitForFunction(() => document.querySelector("#remote-media-form video").paused);
    await station.keyboard.press("ArrowDown");
    assert.strictEqual(await station.$eval("#remote-media-form video", v => v.volume), 0.95);
    await station.keyboard.press("ArrowUp");
    await station.keyboard.press("Enter");
    assert.strictEqual((await media("playPause")).paused, true);
    const key = await openRemoteKeyboard(page, "media");
    assert.strictEqual(await page.$(keyboardKey("Text")), null, "The media player only needs individual keys");
    assert.strictEqual((await key("m")).volume, 0);
    assert.strictEqual(await station.$eval("#remote-media-form video", video => video.volume), 0);
    assert.strictEqual((await key("m")).volume, 1);
    assert.strictEqual((await key("ArrowDown")).volume, 0.95);
    assert.strictEqual((await key("ArrowUp")).volume, 1);
    assert.strictEqual((await key("Space")).paused, false);
    assert.strictEqual((await key("Enter")).paused, true);
    await page.tap(keyboardKey("Done"));
    await page.waitForSelector("#pad-keyboard", {hidden: true});
    assert.strictEqual(await selectedRemote(), "guystation");
    assert.strictEqual((await media("next")).title, "Second");
    assert.strictEqual((await media("previous")).title, "First");
    await station.evaluate(() => minimizeRemoteMedia());
    await station.waitForFunction(() => !disableMenuControls);
    assert.strictEqual((await media("mute")).volume, 0);
    const selected = () => station.$eval(".system.selected", el => el.dataset.system);
    const initial = await selected();
    assert.strictEqual((await media("up")).volume, 0);
    assert.notStrictEqual(await selected(), initial, "Minimized media must leave the arrows with the menu");
    assert.strictEqual((await media("volumeUp")).volume, 0.05);
    await checkBrowserMediaRemote(page, station, host, media);
    await page.evaluate(() => tvRemotes.refresh());
    assert.strictEqual(await page.evaluate(() => localStorage.guystationLastRemote), "guystation");
    await page.tap('[aria-label="Add Remote"]');
    await page.waitForSelector(".modal-shown #tv-ip");
    assert.strictEqual(await page.$eval("#tv-type", select => select.options[0].text), "Roku TV");
    await page.type("#tv-name", "Den");
    await page.type("#tv-ip", "192.168.1.41");
    await page.tap(".tv-editor button[type=submit]");
    await page.waitForSelector(".tv-toolbar");
    const roku = await page.evaluate(() => tvRemotes.list().find(r => r.type === "roku"));
    assert.strictEqual(roku.name, "Den");
    assert.strictEqual(await page.$("#air-mouse"), null);
    assert.strictEqual(await page.$(keyboardButton), null);
    await press("volumeUp", roku.id);
    await page.tap('[aria-label="Add Remote"]');
    await page.select("#tv-type", "webos");
    await page.type("#tv-name", "Living room");
    await page.type("#tv-ip", "192.168.1.42");
    await page.tap(".tv-editor button[type=submit]");
    await page.waitForSelector(".tv-toolbar");
    assert.strictEqual(await page.$eval(".tv-numbers", el => el.offsetHeight), 0);
    const lg = await page.evaluate(() => tvRemotes.list().find(r => r.type === "webos"));
    assert.strictEqual(lg.mac, "10:20:30:40:50:60");
    assert.strictEqual(await page.$(keyboardButton), null);
    await press("select", lg.id);
    await page.select(".tv-toolbar select", roku.id);
    assert(await page.$('[data-command="playPause"]'));
    await page.select(".tv-toolbar select", "guystation");
    assert(await page.$(".tv-media-playback"));
    await page.select(".tv-toolbar select", roku.id);
    assert(await page.$eval(".modal", el => el.scrollWidth === el.clientWidth));
    await page.tap(".tv-close");
    await page.waitForFunction(() => !document.querySelector(".dying-modal"));
    await page.tap("#power-options");
    await page.waitForSelector(".modal-shown #open-settings");
    await page.tap("#open-settings");
    await page.waitForSelector("#update-settings-button");
    assert.strictEqual(await page.$('#wake-tv-remote option[value=guystation], #power-off-tv-remote option[value=guystation]'), null);
    assert.strictEqual(await page.$eval("#wake-tv-remote", el => el.closest("label").querySelector("span").textContent.trim()),
        "Wake TV on Controller Press");
    assert.strictEqual(await page.$eval("#power-off-tv-remote", el => el.closest("label").querySelector("span").textContent.trim()),
        "Power Off TV When All Controllers Disconnect");
    assert.strictEqual(await page.$eval("#dedicated-menu-window", el => el.closest("label").textContent.trim()),
        "Dedicated Menu Window");
    await page.select("#wake-tv-remote", lg.id);
    await page.select("#power-off-tv-remote", roku.id);
    await page.tap("#update-settings-button");
    await page.waitForFunction(id => localStorage.guystationWakeRemote === id, {}, lg.id);
    await page.reload();
    await page.waitForSelector(".player-wrapper");
    await page.waitForFunction(id => tvRemotes.list().length === 2 && tvWake.id === id, {}, lg.id);
    assert.strictEqual(await page.evaluate(() => tvPowerOff.id), roku.id);
    const poweredOff = page.waitForResponse(res => res.url().endsWith("/tv-remote") &&
        JSON.parse(res.request().postData()).action === "powerOff");
    await page.evaluate(() => {
        const now = performance.now();
        powerOffTvOnDisconnect([{id: "Local controller", connected: true}], true, now);
        powerOffTvOnDisconnect([], true, now + 1);
        powerOffTvOnDisconnect([], true, now + 1 + TV_DISCONNECT_DELAY_MS);
    });
    const response = await poweredOff;
    assert(response.ok());
    assert.deepStrictEqual(JSON.parse(response.request().postData()), {id: roku.id, action: "powerOff"});
    assert(await page.evaluate(() => !localStorage.guystationTvRemotes));
    await checkSharedRemotes(page, roku, lg);
}

async function checkBrowserMediaRemote(page, station, host, media) {
    const tab = await station.browserContext().newPage();
    try {
        await tab.setContent("<button>Watch</button>");
        await tab.evaluate(() => {
            window.keys = [];
            for (const type of ["keydown", "keyup"]) document.addEventListener(type, e => {
                if (e.isTrusted) window.keys.push([e.type, e.code]);
            });
            const button = document.querySelector("button");
            button.onclick = () => button.textContent = "Watching";
            button.focus();
        });
        Object.assign(host, {currentSystem: "browser", currentGame: "Cinema", currentGameStart: 10, tab});
        const keys = {up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", select: "Enter", playPause: "Space"};
        const events = [];
        for (const [command, key] of Object.entries(keys)) {
            const result = await media(command);
            assert.strictEqual(result.title, "Cinema");
            events.push(["keydown", key], ["keyup", key]);
        }
        assert.deepStrictEqual(await tab.evaluate(() => window.keys), events);
        assert.strictEqual(await tab.$eval("button", button => button.textContent), "Watching");
        await tab.evaluate(() => {
            document.body.appendChild(document.createElement("input")).type = "search";
            document.querySelector("button").focus();
        });
        const target = "browser:10";
        const key = await openRemoteKeyboard(page, target);
        const text = () => tab.$eval("input", input => input.value);
        await key("Tab");
        await key("m");
        await page.tap(keyboardKey("Shift"));
        await key("M");
        await page.tap(keyboardKey("#+="));
        await key("!");
        assert.strictEqual(await text(), "mM!");
        await key("Backspace");
        await key("Space");
        for (const code of ["Tab", "KeyM", "KeyM", "Digit1", "Backspace", "Space"]) {
            events.push(["keydown", code], ["keyup", code]);
        }
        assert.deepStrictEqual(await tab.evaluate(() => window.keys), events);
        assert.strictEqual(await text(), "mM ");
        await page.tap(keyboardKey("Text"));
        await page.waitForSelector("#pad-keyboard-draft", {visible: true});
        await page.tap(keyboardKey("a"));
        await page.tap(keyboardKey("Space"));
        await page.focus("#pad-keyboard-draft");
        await page.keyboard.sendCharacter("Café 🎬");
        const draft = "a Café 🎬";
        assert.strictEqual(await page.$eval("#pad-keyboard-draft", el => el.value), draft);
        assert.strictEqual(await text(), "mM ", "Draft edits must stay on the phone until Send");
        await tapRemote(page, keyboardKey("Send"), {id: "guystation", action: "text", text: draft, target});
        await page.waitForSelector("#pad-keyboard", {hidden: true});
        assert.strictEqual(await text(), "mM " + draft);
        assert.strictEqual(await station.$eval("#remote-media-placeholder video", video => video.volume), 0.05);
        host.pendingGameLaunches = 1;
        assert.strictEqual((await media("left")).active, false);
        host.pendingGameLaunches = 0;
        assert.strictEqual((await host.sendMediaCommand("status")).active, true);
        host.currentGameStart = null;
        await host.sendMediaCommand("right");
        assert.deepStrictEqual(await tab.evaluate(() => window.keys), events);
        host.currentGameStart = 11;
        // A delayed tap or draft from the previous Browser session must
        // never reach the next game, even if the same tab was reused.
        for (const payload of [{action: "key", key: "m"}, {action: "text", text: "stale"}]) {
            const stale = await page.evaluate(async body => {
                const response = await fetch("/tv-remote", {method: "POST", headers: {"Content-Type": "application/json"},
                    body: JSON.stringify(body)});
                return {code: response.status, data: await response.json()};
            }, {id: "guystation", target, ...payload});
            assert.strictEqual(stale.code, 502);
            assert.match(stale.data.error, /player changed/i);
        }
        assert.strictEqual(await text(), "mM " + draft);

        // An iframe can own the video even if the site disables picture-in-picture.
        await tab.setContent(`<iframe srcdoc='<video controls disablepictureinpicture
            src="http://guystation.invalid/systems/media/games/First/remote.webm"></video>'></iframe>`);
        const player = tab.frames()[1];
        await player.waitForFunction(() => document.querySelector("video").readyState >= 2);
        assert.strictEqual((await host.sendMediaCommand("playPause")).paused, false);
        const paused = await host.sendMediaCommand("playPause");
        assert.strictEqual(paused.paused, true);
        assert(Math.abs((await host.sendMediaCommand("forward")).currentTime - paused.currentTime - 10) < 0.05);
        assert.strictEqual((await host.sendMediaCommand("volumeDown")).volume, 0.95);
        assert.strictEqual((await host.sendMediaCommand("mute")).muted, true);
        assert.strictEqual(await station.$eval("#remote-media-placeholder video", v => v.volume), 0.05);

        // A custom embedded player listens on its document instead of the video.
        await player.evaluate(() => {
            const video = document.querySelector("video");
            video.controls = false;
            video.blur();
            window.addEventListener("keydown", event => { if (event.isTrusted) window.lastKey = event.key; });
        });
        await tab.evaluate(() => window.focus());
        await host.sendMediaCommand("right");
        assert.strictEqual(await player.evaluate(() => window.lastKey), "ArrowRight");
        Object.assign(host, {fullscreenPip: true, pipPage: tab, currentGameStart: null});
        assert.strictEqual((await host.sendMediaCommand("left")).target, "pip");
        assert.strictEqual(await player.evaluate(() => window.lastKey), "ArrowLeft");
    } finally {
        Object.assign(host, {currentSystem: "media", currentGameStart: null, currentGame: "First", tab: null,
            fullscreenPip: false, pipPage: null});
        await tab.close();
    }
}

async function run() {
    const launches = [];
    const pipStarts = [];
    const stationSettings = {windowed: false, dedicatedMenuWindow: false, motionDetectGame: null};
    const stationUpdates = [];
    let rejectSettingsSave = false;
    const app = express();
    const server = http.createServer(app);
    const io = require("../src/lib/socket-server")(server);
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "gs-tv-browser-"));
    const file = path.join(directory, "tv-remotes.json");
    const clip = path.join(directory, "remote.webm");
    let station;
    const host = vm.createContext({
        get menuPage() { return station; }, currentSystem: "media", currentEmulator: true, MEDIA: "media", BROWSER: "browser",
        pendingGameLaunches: 0, currentGameStart: null, fullscreenPip: false, controlBrowserMedia, navigationKeys, remoteGameKeyArgs,
        browseTabs: async () => [station, host.tab], isActivePage: async page => page === host.tab
    });
    const source = fs.readFileSync(path.join(__dirname, "../src/index.js"), "utf8");
    for (const name of ["sendMediaCommand", "activeGameWindow", "isBrowserOrClone", "gameHasInput", "sendBrowserText", "browserTextTarget"]) {
        vm.runInContext(source.match(new RegExp("^(?:async )?function " + name + "\\([^]*?^\\}", "m"))[0], host);
    }
    // Use the real shared list and notification path, substituting only the TVs.
    app.use("/tv-remote", createTvRemoteRouter(file, () => io.emit("tv-remotes-changed"), (remote, action) => {
        if (remote.type === "webos") {
            if (action === "pair") return {key: "fixture-pairing", mac: "10:20:30:40:50:60"};
            assert.strictEqual(remote.key, "fixture-pairing");
        }
        return {mac: "02:11:22:33:44:55"};
    }, host.sendMediaCommand));
    const status = {status: "success", fullscreenPip: false};
    function getResponse(url) {
        if (url.startsWith("/data")) return Object.assign({systems, systemsDictHash: "fixture",
            systemsDictHashNoPlaytimeInfo: "fixture", ip: "127.0.0.1"}, status);
        if (url.startsWith("/settings")) return Object.assign({}, stationSettings, status);
        return Object.assign({messages: []}, status);
    }
    io.on("connection", socket => {
        socket.emit("shadow-systems", ["nes", "snes", "browser", "media"]);
        socket.on("request", (req, reply) => reply(JSON.stringify(getResponse(req.url))));
    });
    app.use((req, res, next) => {
        res.set("Access-Control-Allow-Origin", "*");
        res.set("Access-Control-Allow-Headers", "Content-Type");
        res.set("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS");
        if (req.method === "OPTIONS") return res.sendStatus(204);
        next();
    });
    app.use(express.json());
    app.get("/", (req, res) => res.sendFile(path.join(assets, "index.html")));
    app.use("/assets", express.static(assets));
    app.get("/systems/:system/icon.png", (req, res) => res.sendFile(path.join(assets, "logo.png")));
    app.get("/broken-cover.png", (req, res) => res.sendStatus(404));
    app.get("/systems/media/games/:game/remote.webm", (req, res) => res.sendFile(clip));
    app.post("/launch", async (req, res) => {
        const {system, game, parents} = req.body;
        launches.push({system, game, parents});
        if (station && system === "media") {
            await station.evaluate(game => displayRemoteMedia("media", game, [], true), game);
        }
        res.json(status);
    });
    app.post("/recent", (req, res) => res.json(status));
    app.post("/pip/start", (req, res) => {
        const {url, script, muteMode} = req.body;
        pipStarts.push({url, script: script || null, muteMode});
        res.json(status);
    });
    app.put("/settings", (req, res) => {
        stationUpdates.push(req.body.settings);
        if (rejectSettingsSave) return res.status(422).json({status: "failure", message: "Settings save failed"});
        Object.assign(stationSettings, req.body.settings);
        res.json(status);
    });
    app.get("*", (req, res) => res.json(getResponse(req.url)));
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));

    let browser;
    try {
        // The menu uses separate HTTP and socket ports. All resolve to the fixture,
        // including after a reload. Puppeteer creates its own temporary profile.
        browser = await puppeteer.launch({executablePath: process.env.CHROME_BIN ||
            (fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : puppeteer.executablePath()),
            args: ["--no-sandbox", "--no-proxy-server", "--host-resolver-rules=MAP guystation.invalid 127.0.0.1:" + server.address().port]});
        await checkShadowShortcuts(browser, status);
        const page = await browser.newPage();
        await page.evaluateOnNewDocument(() => {
            // Isolate the fixture from controllers being used on the host.
            Object.defineProperty(Navigator.prototype, "getGamepads", {configurable: true, value: () => []});
        });
        page.setDefaultTimeout(6000);
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.setViewport({width: 1280, height: 800});
        await page.goto("http://guystation.invalid/");
        await page.waitForSelector(".player-wrapper");
        const scope = system => '#systems .system[data-system="' + system + '"]';
        const card = (system, name) => scope(system) + ' .bookshelf-game[data-game="' + name + '"]';
        const folder = card("nes", "Folder");
        const archive = card("nes", "Archive");
        const input = await page.target().createCDPSession();
        const centerPoint = selector => page.$eval(selector, el => {
            const {left, top, width, height} = el.getBoundingClientRect();
            return {x: Math.floor(left + width / 2), y: Math.floor(top + height / 2)};
        });
        const wheel = (point, deltaX, deltaY) => input.send("Input.dispatchMouseEvent",
            Object.assign({type: "mouseWheel", deltaX, deltaY}, point));
        async function swipe(start, dx, dy) {
            await input.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [start]});
            for (const part of [0.25, 0.5, 0.75, 1]) {
                await input.send("Input.dispatchTouchEvent", {type: "touchMove",
                    touchPoints: [{x: start.x + part * dx, y: start.y + part * dy}]});
            }
            await input.send("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
        }
        const settleScroll = (selector, axis) => page.$eval(selector, async (element, axis) => {
            let previous = element[axis];
            for (let steadyFrames = 0; steadyFrames < 4; ) {
                await new Promise(requestAnimationFrame);
                steadyFrames = element[axis] === previous ? steadyFrames + 1 : 0;
                previous = element[axis];
            }
        }, axis);
        async function checkCoverSnap(selector) {
            await page.waitForFunction(selector => {
                const cover = document.querySelector(selector), track = cover.parentElement;
                const ideal = cover.offsetLeft + cover.offsetWidth / 2 - track.clientWidth / 2;
                const target = Math.max(0, Math.min(ideal, track.scrollWidth - track.clientWidth));
                return cover.classList.contains("selected") && Math.abs(target - track.scrollLeft) <= 2;
            }, {}, selector);
        }
        async function checkFolder(selector, expanded, child) {
            await page.waitForFunction((selector, expanded, child) => {
                const row = document.querySelector(selector);
                const element = document.querySelector(child);
                return row && row.getAttribute("aria-expanded") === String(expanded) &&
                    !row.parentElement.querySelector(".bookshelf-folding") &&
                    !!(element && element.getClientRects().length) === expanded;
            }, {}, selector, expanded, child);
        }
        const selected = () => page.$eval(".system.selected", shelf => {
            const row = shelf.querySelector(".game.selected");
            return [shelf.dataset.system, row ? decodeURIComponent(row.dataset.game) : null];
        });
        const coverSize = (system, name) => page.$eval(card(system, name), el => [el.offsetWidth, el.offsetHeight]);
        async function waitForShelfSizes() {
            await page.waitForFunction(() => !document.querySelector("#systems").getAnimations({subtree: true})
                .some(animation => animation instanceof CSSTransition));
        }
        async function checkFolderBackground(system, name, expected = true) {
            const geometry = await page.$eval(card(system, name), el => {
                const background = el.previousElementSibling;
                if (!background || !background.matches(".bookshelf-folder-background") || !background.getClientRects().length) return null;
                const paint = getComputedStyle(background, "::before");
                const brightness = style => {
                    const rgb = style.backgroundColor.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
                    return rgb && rgb.slice(1).reduce((sum, value) => sum + Number(value), 0) / 3;
                };
                const shade = brightness(paint);
                const tiles = Array.from(el.parentElement.querySelectorAll(".bookshelf-game:not(.hidden)"));
                const index = tiles.indexOf(el);
                const adjacentShade = tile => {
                    const band = tile && tile.previousElementSibling;
                    return band && band.matches(".bookshelf-folder-background") ? brightness(getComputedStyle(band, "::before")) : 0;
                };
                const coverRadius = getComputedStyle(el).borderTopLeftRadius;
                const left = shade > adjacentShade(tiles[index - 1]) ? coverRadius : "0px";
                const right = shade > adjacentShade(tiles[index + 1]) ? coverRadius : "0px";
                const halfGap = parseFloat(getComputedStyle(el.parentElement).columnGap) / 2;
                return {
                    brightness: shade,
                    roundedEnds: parseFloat(coverRadius) > 0 && paint.borderTopLeftRadius === left && paint.borderBottomLeftRadius === left &&
                        paint.borderTopRightRadius === right && paint.borderBottomRightRadius === right,
                    matchesTile: Math.abs(background.offsetLeft - el.offsetLeft) <= 1 &&
                        Math.abs(background.offsetWidth - el.offsetWidth) <= 1 && background.offsetHeight >= el.offsetHeight - 1,
                    fillsGap: Math.abs(parseFloat(paint.left) + halfGap) <= 1 && Math.abs(parseFloat(paint.right) + halfGap) <= 1,
                    behindArt: getComputedStyle(background).zIndex < 0 && getComputedStyle(el.parentElement).isolation === "isolate",
                    decorative: background.getAttribute("aria-hidden") === "true" && getComputedStyle(background).pointerEvents === "none"
                };
            });
            if (!expected) return assert.strictEqual(geometry, null, name + " should have no visible folder background");
            assert(geometry && geometry.brightness > 0 && geometry.matchesTile && geometry.fillsGap && geometry.roundedEnds && geometry.behindArt && geometry.decorative,
                name + " should have a painted background behind its cover: " + JSON.stringify(geometry));
            return geometry.brightness;
        }
        async function checkSelectionMotion(system, game) {
            const moving = await page.evaluate(() =>
                Array.from(document.querySelectorAll(".bookshelf-heading img, .bookshelf-game, .bookshelf-game img"))
                    .filter(el => getComputedStyle(el).animationName !== "none").map(el =>
                    [el.closest(".system").dataset.system, el.closest(".bookshelf-heading") ? "icon" : el.dataset.game]));
            assert.deepStrictEqual(moving, system ? [[system, "icon"], [system, game]] : []);
            if (game) assert(await page.$eval(card(system, game), el => parseFloat(getComputedStyle(el).outlineWidth) >= 4));
        }
        const shelfGeometry = system => page.$eval(scope(system), shelf => ({
            captionHeight: shelf.querySelector(".bookshelf-title").getBoundingClientRect().height,
            nextShelfDistance: shelf.nextElementSibling.offsetTop - shelf.offsetTop
        }));
        const waitForHitTarget = selector => page.waitForFunction(selector => {
            const target = document.querySelector(selector);
            const bounds = target.getBoundingClientRect();
            return target.contains(document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2));
        }, {}, selector);
        const classicCocoa = new Map();
        async function cocoaLayout() {
            await page.waitForFunction(() => {
                const panel = document.querySelector("#functions.open"), dog = document.querySelector(".player-wrapper");
                return panel && !panel.getAnimations().length && !dog.getAnimations().length;
            });
            return page.evaluate(() => [".player-wrapper", "#functions", "#game-functions", "#save-functions",
                "#more-functions", "#launch-game", "#power-options"].map(selector => {
                const rect = document.querySelector(selector).getBoundingClientRect();
                return [innerWidth - rect.right, innerHeight - rect.bottom, rect.width, rect.height].map(Math.round);
            }));
        }
        async function checkOpenCocoa() {
            const size = await page.evaluate(() => [innerWidth, innerHeight].join("x"));
            assert.deepStrictEqual(await cocoaLayout(), classicCocoa.get(size), "Cocoa should match Classic at " + size);
            assert(await page.$eval("#functions", tray => {
                const buttons = [...tray.querySelectorAll("button")].filter(button => button.offsetWidth);
                const size = buttons[0].offsetWidth;
                return tray.scrollWidth === tray.clientWidth && buttons.every(button => {
                    const rect = button.getBoundingClientRect();
                    const icon = button.firstElementChild.getBoundingClientRect();
                    return rect.width === size && rect.height === size &&
                        Math.abs(rect.left + rect.right - icon.left - icon.right) < 2;
                });
            }), "Cocoa buttons should be uniform and centered at " + size);
            const ids = await page.$$eval("#functions button", buttons => buttons.map(button => button.id));
            for (const id of ids) {
                const selector = "#" + id;
                await page.$eval(selector, button => button.scrollIntoView({block: "nearest", inline: "nearest"}));
                await waitForHitTarget(selector);
            }
            await waitForHitTarget(".player-wrapper");
        }
        async function settings() {
            if (!await page.$("#functions.open")) await page.click(".player-wrapper");
            await waitForHitTarget("#power-options");
            await page.click("#power-options");
            await page.waitForSelector(".modal-shown #power-options-form #open-settings");
            assert.strictEqual(await page.$("#power-options-form #classic-view"), null);
            assert.strictEqual(await page.$$eval("#power-options-form button", buttons =>
                buttons.some(button => button.textContent.trim() === "Players")), false);
            assert(await page.$eval("#open-settings", button => {
                const gapAbove = el => el.getBoundingClientRect().top - el.previousElementSibling.getBoundingClientRect().bottom;
                return gapAbove(button) > gapAbove(button.previousElementSibling);
            }), "Settings should have more space above it than the power actions");
            await page.click(".modal-shown #open-settings");
            await page.waitForSelector(".modal-shown #settings-form #windowed-checkbox");
        }
        async function dismissSettings() {
            await page.mouse.click(2, 2);
            await page.waitForFunction(() => !document.querySelector(".modal, .dying-modal"));
            if (await page.$("#functions.open")) await page.mouse.click(2, 2);
        }
        let checkedLaunches = 0;
        async function checkLaunch(expected) {
            await page.waitForFunction(() => !makingRequest);
            assert.deepStrictEqual(launches.slice(checkedLaunches), [expected]);
            checkedLaunches++;
        }
        async function checkPointerFocus(system, game, changedShelf = true) {
            const clickTime = await page.evaluate(() => performance.now());
            if (changedShelf) await checkFocusedShelf(system);
            else await waitForShelfSizes();
            if (game) assert.deepStrictEqual(await selected(), [system, game]);
            assert.strictEqual(launches.length, checkedLaunches, "Focusing a shelf or cover should not launch anything");
            // The next separate click exercises ordinary launch, outside the remote double-tap window.
            await page.waitForFunction(start => performance.now() - start > DOUBLE_TAP_TIME, {}, clickTime);
        }
        assert.strictEqual(await page.evaluate(() => localStorage.getItem("guystationMenuView")), null);
        await page.waitForSelector("#systems.bookshelf");
        await checkFocusedShelf("recent");
        const initialScroll = await page.$eval("#systems", root => root.scrollTop);
        const bookmark = card("browser", "Bookmark");
        await page.$eval(bookmark, el => el.scrollIntoView({block: "center"}));
        await page.waitForFunction(selector => {
            const tile = document.querySelector(selector), icon = tile.querySelector(".bookshelf-train .bookshelf-site-icon");
            const title = tile.querySelector(".bookshelf-fallback");
            return icon && icon.naturalWidth && icon.offsetHeight > 0 && icon.offsetWidth < tile.offsetWidth &&
                title.innerText === "Bookmark" && title.offsetHeight > 0 && title.style.backgroundColor;
        }, {}, bookmark);
        assert.strictEqual(await page.$$eval(bookmark + " .bookshelf-train", trains => trains.length), 1);
        const bookmarkColor = await page.$eval(bookmark + " .bookshelf-fallback", el => el.style.backgroundColor);
        assert(bookmarkColor, "A working website icon should have a colored backdrop");
        await page.$eval(bookmark + " .bookshelf-train .bookshelf-site-icon", icon => { icon.src = "/broken-cover.png"; });
        await page.waitForFunction(selector => {
            const image = document.querySelector(selector + " .bookshelf-train .bookshelf-animal");
            return image && image.naturalWidth && image.closest(".bookshelf-placeholder").style.backgroundColor;
        }, {}, bookmark);
        assert.deepStrictEqual(await page.$eval(bookmark, tile => [
            tile.querySelectorAll(".bookshelf-train").length, tile.querySelectorAll(".bookshelf-train img").length,
            tile.querySelectorAll(".bookshelf-site-icon").length
        ]), [1, 1, 0], "A failed favicon should leave one animal in a single train");
        assert.notStrictEqual(await page.$eval(bookmark + " .bookshelf-fallback", el => el.style.backgroundColor),
            bookmarkColor, "A broken favicon should use the train's backdrop");
        assert(await page.$eval(card("browser", encodeURIComponent(longTitle)) + " .bookshelf-fallback", el => {
            const train = el.querySelector(".bookshelf-train");
            const image = train.querySelector(".bookshelf-animal");
            const title = el.querySelector(":scope > span:not(.bookshelf-train)").getBoundingClientRect();
            const front = getComputedStyle(train, "::after");
            return (front.backgroundImage + front.maskImage).includes("cover-train.webp") &&
                image.offsetWidth > 0 && image.offsetWidth < el.offsetWidth / 2 && train.offsetHeight > 0 &&
                title.height > 0 && train.getBoundingClientRect().bottom <= title.top + 1 &&
                title.bottom <= el.getBoundingClientRect().bottom + 1;
        }), "A small passenger and its train should leave a long title its own space");
        await page.$eval("#systems", (root, value) => { root.scrollTop = value; }, initialScroll);
        assert.deepStrictEqual(await selected(), ["recent", "Echo"]);
        await page.evaluate(() => document.fonts.ready.then(() => true));
        for (const width of [300, 320, 390, 480, 481, 540, 667, 835, 836, 900, 1024, 1100, 1200, 1920, 1280]) {
            await page.setViewport({width, height: 800});
            await checkBookshelfHeader(page);
        }
        async function checkFocusedShelf(system) {
            assert.strictEqual((await selected())[0], system);
            await waitForShelfSizes();
            try {
                await page.waitForFunction(shelfCentered);
            } catch (error) {
                const bounds = await page.$eval(scope(system), shelf => ({
                    row: shelf.getBoundingClientRect().toJSON(), viewport: shelf.parentElement.getBoundingClientRect().toJSON(),
                    scroll: shelf.parentElement.scrollTop
                }));
                throw new Error(system + " shelf did not center: " + JSON.stringify(bounds) + " (" + error.message + ")");
            }
        }
        function shelfCentered() {
            const root = document.querySelector("#systems");
            const shelf = root.querySelector(".bookshelf-shelf.selected");
            const row = shelf.getBoundingClientRect(), view = root.getBoundingClientRect();
            if (row.height <= view.height) return Math.abs((row.top + row.bottom - view.top - view.bottom) / 2) <= 2;
            const heading = shelf.querySelector(".bookshelf-heading").getBoundingClientRect();
            return heading.top >= view.top - 1 && heading.bottom <= view.bottom;
        }
        async function checkIntermediateMotion(selector, property, act, settle) {
            await page.evaluate((selector, property) => {
                const position = () => document.querySelector(selector)[property];
                const samples = [position()];
                let frame;
                function sample() {
                    samples.push(position());
                    frame = requestAnimationFrame(sample);
                }
                frame = requestAnimationFrame(sample);
                window.finishMotionSample = () => {
                    cancelAnimationFrame(frame);
                    return samples.concat(position());
                };
            }, selector, property);
            await act();
            await settle();
            const samples = await page.evaluate(() => window.finishMotionSample());
            const start = samples[0], end = samples[samples.length - 1];
            assert(samples.some(offset => offset > Math.min(start, end) + 1 && offset < Math.max(start, end) - 1),
                selector + " should pass through intermediate " + property + " positions: " + samples);
        }
        // Trackpad deltas accumulate and the trailing movement of one flick stays on one shelf.
        await checkFocusedShelf("recent");
        const libraryPoint = await centerPoint("#systems.bookshelf");
        await checkIntermediateMotion("#systems", "scrollTop", async () => {
            for (const delta of [18, 18, 18, 16, 13, 10, 8, 4, 1]) await wheel(libraryPoint, 1, delta);
        }, async () => {
            await page.waitForSelector(scope("browser") + ".selected");
            await checkFocusedShelf("browser");
        });
        // A single wheel notch in the opposite direction returns to the first shelf.
        await wheel(libraryPoint, 0, -100);
        await page.waitForSelector(scope("recent") + ".selected");
        await checkFocusedShelf("recent");
        // Separate mouse notches can advance rapidly without waiting for each shelf to settle.
        for (const [delta, system] of [[100, "browser"], [100, "gba"], [-100, "browser"], [-100, "recent"]]) {
            await wheel(libraryPoint, 0, delta);
            await page.waitForSelector(scope(system) + ".selected");
        }
        await checkFocusedShelf("recent");
        // Walk through empty, populated, and final shelves and wrap back to the start.
        const shelfAppearance = (system, game) => page.$eval(card(system, game), tile => ({
            height: tile.offsetHeight, opacity: Number(getComputedStyle(tile.closest(".bookshelf-shelf")).opacity)
        }));
        const recentFocus = await shelfAppearance("recent", "Echo"), browserIdle = await shelfAppearance("browser", "Bookmark");
        assert(recentFocus.height >= page.viewport().height * 0.40, "The focused shelf should use the extra desktop space");
        await checkIntermediateMotion(bookmark, "offsetHeight", () => page.keyboard.press("ArrowDown"), () => checkFocusedShelf("browser"));
        const browserFocus = await shelfAppearance("browser", "Bookmark"), recentIdle = await shelfAppearance("recent", "Echo");
        for (const [focused, idle] of [[recentFocus, recentIdle], [browserFocus, browserIdle]]) {
            assert(focused.height >= idle.height * 1.4, "Focused covers should be noticeably larger");
            assert(focused.opacity === 1 && idle.opacity > 0.4 && idle.opacity < 0.9, "Other shelves should remain visible and dimmed");
        }
        // Reverse the selection while the neighboring shelf is still expanding.
        await page.keyboard.press("ArrowDown");
        await page.waitForFunction((selector, height) => document.querySelector(selector).offsetHeight < height - 1, {}, bookmark, browserFocus.height);
        await page.keyboard.press("ArrowUp");
        await checkFocusedShelf("browser");
        assert.deepStrictEqual(await shelfAppearance("browser", "Bookmark"), browserFocus);
        // Both games fit on one shelf. A fresh swipe can still select the
        // opposite end, without requiring any browser scroll events.
        const shortTrack = scope("browser") + " .bookshelf-track";
        assert(await page.$eval(shortTrack, el => el.scrollWidth === el.clientWidth));
        const shortPoint = await centerPoint(shortTrack);
        await wheel(shortPoint, -90, 0);
        await checkCoverSnap(card("browser", encodeURIComponent(longTitle)));
        await wheel(shortPoint, 90, 0);
        await checkCoverSnap(bookmark);
        // A sideways flick over an empty shelf cannot displace it vertically.
        await page.keyboard.press("ArrowDown");
        await checkFocusedShelf("gba");
        const beforeSideways = await page.$eval("#systems", root => root.scrollTop);
        await wheel(await centerPoint(scope("gba") + " .bookshelf-empty"), 80, 20);
        await settleScroll("#systems", "scrollTop");
        assert.strictEqual(await page.$eval("#systems", root => root.scrollTop), beforeSideways);
        assert.deepStrictEqual(await selected(), ["gba", null]);
        await checkIntermediateMotion("#systems", "scrollTop", () => page.keyboard.press("ArrowDown"), () => checkFocusedShelf("media"));
        for (const system of ["nes", "snes", "recent"]) {
            await page.keyboard.press("ArrowDown");
            await checkFocusedShelf(system);
        }
        await page.evaluate(() => {
            const pad = {connected: true, id: "Bookshelf D-pad", axes: [0, 0], buttons: Array(17).fill(0)};
            pad.buttons[joyMapping.Up[0]] = 1;
            Object.defineProperty(navigator, "getGamepads", {configurable: true, value: () => [pad]});
        });
        await page.waitForSelector(scope("snes") + ".selected");
        await page.evaluate(() => { delete navigator.getGamepads; });
        await checkFocusedShelf("snes");
        await page.keyboard.press("ArrowRight");
        await checkFocusedShelf("snes");
        await page.keyboard.press("ArrowUp");
        await checkFocusedShelf("nes");
        const nesTrack = scope("nes") + " .bookshelf-track";
        await page.setViewport({width: 800, height: 800});
        await checkFocusedShelf("nes");
        await page.waitForFunction(selector => !document.querySelector(selector).shelfScroll, {}, nesTrack);
        // A desktop trackpad flick crosses multiple games. Small diagonal deltas
        // must not move the library or prematurely select an intermediate cover.
        const trackPoint = await centerPoint(nesTrack);
        const toFolder = await page.$eval(folder, el =>
            el.offsetLeft + (el.offsetWidth - el.parentElement.clientWidth) / 2 - el.parentElement.scrollLeft);
        const beforeOverscroll = await page.$eval("#systems", root => root.scrollTop);
        for (const fraction of [0.32, 0.25, 0.18, 0.10, 0.05]) await wheel(trackPoint, toFolder * fraction, 3);
        for (const [dx, dy] of [[2, 8], [1, 8], [1, 3]]) await wheel(trackPoint, dx, dy);
        await page.waitForFunction(selector => document.querySelector(selector).scrollLeft > 0, {}, nesTrack);
        assert.deepStrictEqual(await selected(), ["nes", "Atlas"]);
        await checkCoverSnap(folder);
        assert.deepStrictEqual(await selected(), ["nes", "Folder"]);
        assert.strictEqual(await page.$eval(folder, el => el.getAttribute("aria-expanded")), "false");
        await page.keyboard.press("ArrowRight");
        assert.deepStrictEqual(await selected(), ["nes", "Folder Plus"]);
        await wheel(trackPoint, 1200, 20);
        await checkCoverSnap(card("nes", "Paper"));
        await wheel(trackPoint, -1200, 20);
        await checkCoverSnap(card("nes", "Atlas"));
        // Overshoot from an ordinary fling stops at the edge. A fresh outward
        // trackpad gesture wraps once, including when its tail is diagonal.
        await page.waitForFunction(selector => !document.querySelector(selector).shelfScroll, {}, nesTrack);
        for (const dx of [-14, -18, -17, -12, -7, -3, -1]) await wheel(trackPoint, dx, 2);
        await checkCoverSnap(card("nes", "Paper"));
        await page.waitForFunction(selector => !document.querySelector(selector).shelfScroll, {}, nesTrack);
        await wheel(trackPoint, 110, 0);
        await checkCoverSnap(card("nes", "Atlas"));
        await checkFocusedShelf("nes");
        assert.strictEqual(await page.$eval("#systems", root => root.scrollTop), beforeOverscroll);
        assert.strictEqual(launches.length, checkedLaunches);
        // A programmatic scroll does not change the highlighted game.
        await page.setViewport({width: 390, height: 800});
        await checkFocusedShelf("nes");
        await page.waitForFunction(selector => !document.querySelector(selector).shelfScroll, {}, nesTrack);
        await page.$eval(nesTrack, row => { row.scrollLeft = row.scrollWidth; });
        const browsedOffset = await page.$eval(nesTrack, track => track.scrollLeft);
        assert(await page.$eval(nesTrack, track => {
            const selected = track.querySelector(".game.selected");
            return selected.offsetLeft + selected.offsetWidth < track.scrollLeft;
        }));
        await page.keyboard.press("ArrowDown");
        await checkFocusedShelf("snes");
        await page.evaluate(() => redraw());
        await checkFocusedShelf("snes");
        await page.keyboard.press("ArrowUp");
        await checkFocusedShelf("nes");
        await page.waitForFunction((selector, offset) => Math.abs(document.querySelector(selector).scrollLeft - offset) <= 2,
            {}, nesTrack, browsedOffset);
        assert.deepStrictEqual(await selected(), ["nes", "Atlas"]);
        await settleScroll(nesTrack, "scrollLeft");
        await page.$eval(nesTrack, row => { row.scrollLeft = 0; });
        assert.deepStrictEqual(await page.evaluate(() => {
            const current = document.querySelector(".bookshelf-shelf.selected .game.selected");
            getComputedStyle(current).outlineColor;
            moveMenuDirection("Right");
            const next = document.querySelector(".bookshelf-shelf.selected .game.selected");
            getComputedStyle(next).outlineColor;
            return [current, next].map(el => el.getAnimations().some(a => a.transitionProperty === "outline-color"));
        }), [true, true]);
        await settleScroll(nesTrack, "scrollLeft");
        await checkIntermediateMotion(nesTrack, "scrollLeft", () => page.keyboard.press("ArrowRight"), async () => {
            assert.deepStrictEqual(await selected(), ["nes", "Folder"]);
            await settleScroll(nesTrack, "scrollLeft");
            await page.waitForFunction(selector => {
                const row = document.querySelector(selector), cover = row.querySelector(".selected");
                return cover.offsetLeft + cover.offsetWidth + parseFloat(getComputedStyle(row).paddingLeft)
                    <= row.scrollLeft + row.clientWidth + 1;
            }, {}, nesTrack);
        });
        for (const key of ["ArrowRight", "ArrowRight", "ArrowLeft", "ArrowLeft", "ArrowLeft", "ArrowLeft"]) {
            await page.keyboard.press(key);
        }
        assert.deepStrictEqual(await selected(), ["nes", "Atlas"]);
        await page.waitForFunction(selector => document.querySelector(selector).scrollLeft === 0, {}, nesTrack);
        // A catalog redraw during a move keeps the selected shelf at its intended destination.
        await page.evaluate(() => { moveMenuDirection("Down"); redraw(); });
        await checkFocusedShelf("snes");
        await page.keyboard.press("ArrowUp");
        await checkFocusedShelf("nes");
        await page.setViewport({width: 1280, height: 800});
        await checkLoadingTrain(page);
        await settings();
        await page.waitForSelector("#settings-form #update-settings-button");
        assert.strictEqual(await page.$("#settings-form #back-to-power-options"), null);
        assert.deepStrictEqual(await page.$$eval("#settings-form h3, #settings-form input[type='checkbox'], #settings-form button",
            controls => controls.map(el => el.matches("input") ? el.id : el.textContent.trim())), [
            "Browser", "classic-view", "require-manual-quit", "remote-mode-checkbox", "shadow-mode", "speed-overlay", "receive-walkie-talkie", "Preview",
            "System", "windowed-checkbox", "dedicated-menu-window", "motion-detect-game-checkbox", "Update"
        ]);
        assert.strictEqual(await page.$eval("#require-manual-quit", el => el.closest("label").textContent.trim()), "Require Quit");
        await page.waitForFunction(() => !document.querySelector(".dying-modal"));
        const beforeDialogWheel = await selected();
        await wheel(await centerPoint(".modal-shown #classic-view"), 0, 100);
        await settleScroll("#systems", "scrollTop");
        assert.deepStrictEqual(await selected(), beforeDialogWheel);
        assert.strictEqual(await page.$eval("#classic-view", el => el.checked), false);
        assert.strictEqual(await page.$eval("#classic-view", el => el.closest("label").textContent.trim()), "Classic View");
        assert.strictEqual(await page.$eval("#require-manual-quit", el => el.checked), false);
        assert.strictEqual(await page.$eval("#remote-mode-checkbox", el => el.closest("label").textContent.trim()), "Remote Mode");
        assert.strictEqual(await page.$eval("#shadow-mode", el => el.closest("label").textContent.trim()), "Shadow Mode");
        assert.strictEqual(await page.$eval("#speed-overlay", el => el.closest("label").textContent.trim()), "Speed Overlay");
        assert.deepStrictEqual(await page.$$eval("#screensaver-minutes option", options => options.map(o => o.text)),
            ["Off", "1 Minute", "5 Minutes", "10 Minutes", "15 Minutes", "30 Minutes"]);
        assert.strictEqual(await page.$eval("#screensaver-minutes", el => el.value), "5");
        async function editBothScopes() {
            await page.click("#require-manual-quit");
            await page.click("#classic-view");
            await page.click("#remote-mode-checkbox");
            await page.click("#shadow-mode");
            await page.click("#speed-overlay");
            await page.select("#screensaver-minutes", "10");
            await page.click("#windowed-checkbox");
        }
        const browserPreferences = () => page.evaluate(() => [isBookshelfView(), requireManualQuitBeforeSwitching(),
            remoteModeAppliesToSystem("media"), shadowModeEnabled()]);
        await editBothScopes();
        assert.deepStrictEqual(await browserPreferences(), [true, false, false, false]);
        assert.strictEqual(await page.evaluate(() => screensaverIdleMinutes()), 5);
        await dismissSettings();
        await page.reload();
        await page.waitForSelector("#systems.bookshelf");
        await settings();
        for (const id of ["require-manual-quit", "classic-view", "remote-mode-checkbox", "shadow-mode", "speed-overlay", "windowed-checkbox"]) {
            assert.strictEqual(await page.$eval("#" + id, el => el.checked), false);
        }
        assert.strictEqual(stationUpdates.length, 0);
        await editBothScopes();
        rejectSettingsSave = true;
        await page.click("#update-settings-button");
        await page.waitForFunction(() => Array.from(document.querySelectorAll(".toast"))
            .some(toast => toast.textContent === "Could not update settings"));
        assert.deepStrictEqual(await browserPreferences(), [true, false, false, false]);
        assert.strictEqual(await page.evaluate(() => screensaverIdleMinutes()), 5, "A rejected Update should keep the saved delay");
        assert.strictEqual(stationSettings.windowed, false);
        assert.deepStrictEqual(stationUpdates, [{windowed: true}]);
        rejectSettingsSave = false;
        await page.click("#update-settings-button");
        await page.waitForSelector("#systems:not(.bookshelf)");
        assert.deepStrictEqual(await browserPreferences(), [false, true, true, true]);
        assert.strictEqual(stationSettings.windowed, true);
        assert.deepStrictEqual(stationUpdates, [{windowed: true}, {windowed: true}]);
        const beforeArrows = await selected();
        await page.keyboard.press("ArrowDown");
        assert.deepStrictEqual(await selected(), beforeArrows);
        await dismissSettings();
        await page.reload();
        await page.waitForSelector(".player-wrapper");
        assert.strictEqual(await page.$("#systems.bookshelf"), null);
        assert.strictEqual(await page.evaluate(() => localStorage.guystationMenuView), "classic");
        assert.deepStrictEqual(await selected(), beforeArrows);
        await checkLoadingTrain(page);
        await page.click(".player-wrapper");
        for (const [width, height] of [[390, 844], [500, 375], [667, 375], [836, 500], [1280, 800]]) {
            await page.setViewport({width, height});
            assert(await page.evaluate(() => {
                const bounds = id => document.getElementById(id).getBoundingClientRect();
                const logo = bounds("wordmark"), search = bounds("search-sort"), clock = bounds("time");
                const players = bounds("open-players"), ip = bounds("ip");
                const ipTextRight = ip.right - parseFloat(getComputedStyle(document.getElementById("ip")).paddingRight);
                return Math.abs(logo.left + logo.right - innerWidth) <= 1 && search.left === 10 &&
                    players.width >= 44 && players.right === innerWidth - 10 && players.top === 10 &&
                    search.right <= players.left && (logo.right <= players.left || players.bottom <= logo.top) &&
                    (search.right < logo.left || search.bottom <= logo.top) &&
                    (!clock.width || (search.right <= clock.left && clock.right <= ip.left &&
                        clock.bottom <= logo.top && ipTextRight < players.left));
            }), "Classic header alignment at " + width + "px");
            classicCocoa.set(width + "x" + height, await cocoaLayout());
        }
        await settings();
        assert.strictEqual(await page.$eval("#classic-view", el => el.checked), true);
        assert.strictEqual(await page.$eval("#require-manual-quit", el => el.checked), true);
        assert.strictEqual(await page.$eval("#remote-mode-checkbox", el => el.checked), true);
        assert.strictEqual(await page.$eval("#shadow-mode", el => el.checked), true);
        assert.strictEqual(await page.$eval("#speed-overlay", el => el.checked), true);
        assert.strictEqual(await page.$eval("#screensaver-minutes", el => el.value), "10", "Saved delay survives a reload");
        assert.strictEqual(await page.$eval("#windowed-checkbox", el => el.checked), true);
        await page.click("#shadow-mode");
        await page.select("#screensaver-minutes", "0");
        await page.click("#update-settings-button");
        assert.deepStrictEqual(await browserPreferences(), [false, true, true, false]);
        assert.strictEqual(await page.evaluate(() => screensaverIdleMinutes()), 0);
        await page.click("#require-manual-quit");
        await page.click("#classic-view");
        await page.click("#remote-mode-checkbox");
        await page.click("#update-settings-button");
        await page.waitForSelector("#systems.bookshelf");
        assert.deepStrictEqual(await browserPreferences(), [true, false, false, false]);
        assert.strictEqual(stationUpdates.length, 2, "Changing browser preferences alone should not rewrite station settings");
        await dismissSettings();
        await page.reload();
        await page.waitForSelector("#systems.bookshelf");
        assert.strictEqual(await page.evaluate(() => localStorage.guystationMenuView), "bookshelf");
        await page.focus(".player-wrapper");
        await page.keyboard.press("Enter");
        await checkOpenCocoa();
        assert.strictEqual(await page.$eval(".player-wrapper", el => el.getAttribute("aria-expanded")), "true");
        await page.keyboard.press("Tab");
        assert.strictEqual(await page.evaluate(() => document.activeElement.id), "launch-game");
        await page.keyboard.down("Shift");
        await page.keyboard.press("Tab");
        await page.keyboard.up("Shift");
        await page.keyboard.press("Space");
        await page.waitForFunction(() => !document.querySelector("#functions.open"));
        assert.strictEqual(await page.$eval("#functions", el => el.hasAttribute("inert")), true);
        assert.deepStrictEqual(await page.$$eval(".bookshelf-shelf", shelves => shelves.map(shelf => shelf.dataset.system)),
            ["recent", "browser", "gba", "media", "nes", "snes"]);
        assert(await page.$(scope("gba") + " .bookshelf-empty"));
        for (const system of ["recent", "media"]) {
            await page.click(scope(system) + " .bookshelf-heading img");
            await checkPointerFocus(system);
        }
        // Click the name itself, and then the icon on a different system. Both launch without a ROM.
        const namePoint = await page.$eval(scope("nes") + " .bookshelf-heading button", button => {
            button.scrollIntoView({block: "center"});
            const range = document.createRange();
            range.selectNodeContents(button.lastChild);
            const label = range.getBoundingClientRect();
            return {x: label.left + label.width / 2, y: label.top + label.height / 2,
                outside: button.closest(".system").getBoundingClientRect().right - 5};
        });
        await page.mouse.click(namePoint.outside, namePoint.y);
        assert.strictEqual((await selected())[0], "media");
        assert.strictEqual(launches.length, checkedLaunches);
        await page.mouse.click(namePoint.x, namePoint.y);
        await checkPointerFocus("nes");
        await page.click(scope("nes") + " .bookshelf-heading button");
        await checkLaunch({system: "nes", game: null, parents: []});
        await page.click(scope("gba") + " .bookshelf-heading img");
        await checkPointerFocus("gba");
        await page.click(scope("gba") + " .bookshelf-heading img");
        await checkLaunch({system: "gba", game: null, parents: []});
        await page.focus(scope("snes") + " .bookshelf-heading button");
        await page.keyboard.press("Enter");
        await checkLaunch({system: "snes", game: null, parents: []});
        assert.deepStrictEqual(await page.$$eval(scope("recent") + " .bookshelf-game", rows => rows.map(row => row.dataset.game)), ["Echo"]);
        await checkFolder(folder, false, card("nes", "Echo"));
        assert.strictEqual(await page.$(scope("nes") + " .bookshelf-game.hidden :is(img, .bookshelf-fallback, .bookshelf-stack)"), null);
        assert(await page.$(card("recent", "Echo") + " .bookshelf-cover"));
        assert.strictEqual(await page.$eval(folder + " .bookshelf-folder-label", el => el.innerText), "Folder");
        assert.strictEqual(await page.$eval(folder + " .bookshelf-folder-label",
            el => getComputedStyle(el, "::before").color), "rgb(255, 255, 255)");
        await page.waitForFunction(selector => {
            const covers = document.querySelectorAll(selector + " .bookshelf-stack > .bookshelf-layer img");
            return Array.from(covers).filter(el => el.naturalWidth && el.getBoundingClientRect().height).length >= 2;
        }, {}, folder);
        await page.waitForFunction(selector => {
            const image = document.querySelector(selector + " .bookshelf-cover");
            return image && image.naturalWidth > 0 && image.getBoundingClientRect().height > 0;
        }, {}, card("nes", "Atlas"));
        assert.strictEqual(await page.$(card("nes", "Atlas") + " .bookshelf-animal"), null);
        assert.strictEqual(await page.$(card("nes", "Atlas") + " .bookshelf-fallback"), null);
        const geometry = await page.$eval(scope("nes"), shelf => {
            const covers = shelf.querySelectorAll(".bookshelf-game:not(.hidden)");
            return [covers[0].offsetTop === covers[1].offsetTop, covers[0].offsetLeft < covers[1].offsetLeft,
                shelf.offsetTop < shelf.nextElementSibling.offsetTop,
                getComputedStyle(shelf.querySelector(".bookshelf-track")).borderBottomWidth === "0px"];
        });
        assert.deepStrictEqual(geometry, [true, true, true, true]);
        await page.waitForFunction(selector => {
            const fallback = document.querySelector(selector + " .bookshelf-fallback");
            return fallback && !fallback.hidden && getComputedStyle(fallback).display !== "none";
        }, {}, card("nes", "Broken"));
        assert.strictEqual(await page.$eval(card("nes", "Paper") + " .bookshelf-fallback", el => el.innerText), "Paper");
        for (const name of ["Paper", "Broken"]) {
            await page.waitForFunction(selector => {
                const image = document.querySelector(selector + " .bookshelf-animal");
                return image && image.naturalWidth && image.offsetHeight && image.getAttribute("alt") === "";
            }, {}, card("nes", name));
        }
        await page.click(card("nes", "Paper"));
        await checkPointerFocus("nes", "Paper");
        await page.reload();
        await page.waitForSelector("#systems.bookshelf");
        assert.deepStrictEqual(await selected(), ["nes", "Paper"]);
        await page.click(card("nes", "Paper"));
        await checkLaunch({system: "nes", game: "Paper", parents: []});
        await checkFocusedShelf("nes");
        assert.strictEqual(await page.$(scope("nes") + " .bookshelf-details .playtime"), null);
        const nesGeometry = await shelfGeometry("nes");
        await page.click(card("browser", "Bookmark"));
        await checkPointerFocus("browser", "Bookmark");
        await page.click(card("browser", "Bookmark"));
        await checkLaunch({system: "browser", game: "Bookmark", parents: []});
        assert.strictEqual(await page.$(scope("browser") + " .bookshelf-details .current-save"), null);

        // Selecting a folder on an inactive shelf focuses its cover before the next click expands it.
        await page.click(folder);
        await checkPointerFocus("nes", "Folder");
        await checkFolder(folder, false, card("nes", "Echo"));
        const followingFolder = card("nes", "Folder%20Plus");
        async function checkFolderSlide(expanded) {
            await checkIntermediateMotion(followingFolder, "offsetLeft", () => page.click(folder),
                () => checkFolder(folder, expanded, card("nes", "Echo")));
        }
        await checkFolderSlide(true);
        assert(await page.$(card("nes", "Echo") + " .bookshelf-cover"));
        assert(await page.$(archive + " .bookshelf-stack"));
        assert.strictEqual(await page.$(card("nes", "Leaf") + " .bookshelf-fallback"), null);
        await checkFolder(card("nes", "Folder%20Plus"), false, card("nes", "Pine"));
        assert.deepStrictEqual(await selected(), ["nes", "Folder"]);
        assert.strictEqual(await page.$(scope("nes") + " .bookshelf-details .current-save"), null);
        assert.strictEqual(await page.$eval(scope("nes") + " .bookshelf-details .playtime", el => el.innerText), "01:11");
        await checkFocusedShelf("nes");
        assert.deepStrictEqual(await shelfGeometry("nes"), nesGeometry);
        await checkFolderSlide(false);
        // Reverse an opening folder before its children finish sliding out.
        await page.evaluate(async selector => {
            document.querySelector(selector).click();
            await new Promise(requestAnimationFrame);
            document.querySelector(selector).click();
        }, folder);
        await checkFolder(folder, false, card("nes", "Echo"));
        await page.keyboard.press("ArrowRight");
        assert.strictEqual(await page.$eval(".system.selected .game.selected", el => el.dataset.parents), "");
        await page.keyboard.press("ArrowLeft");
        assert.deepStrictEqual(await selected(), ["nes", "Folder"]);
        await page.keyboard.press("Enter");
        await checkFolder(folder, true, card("nes", "Echo"));
        await checkFolder(archive, false, card("nes", "Leaf"));
        assert.strictEqual(await page.$$eval(card("nes", "Echo") + " .bookshelf-cover", images => images.length), 1);
        // A folder with only missing or broken artwork remains identifiable and interactive.
        assert.strictEqual(await page.$eval(archive + " .bookshelf-folder-label", el => el.innerText), "Archive");
        await page.click(archive);
        await checkPointerFocus("nes", "Archive", false);
        await checkFolder(archive, false, card("nes", "Leaf"));
        await page.click(archive);
        await checkFolder(archive, true, card("nes", "Leaf"));
        assert(await page.$(card("nes", "Leaf") + " .bookshelf-animal"));
        const rootSize = await coverSize("nes", "Atlas");
        assert.deepStrictEqual(await coverSize("nes", "Echo"), rootSize);
        assert.deepStrictEqual(await coverSize("nes", "Leaf"), await coverSize("nes", "Paper"));
        const outerShade = await checkFolderBackground("nes", "Echo"), nestedShade = await checkFolderBackground("nes", "Leaf");
        assert(nestedShade > outerShade, "The nested folder contents should have a lighter background");
        assert.strictEqual(await checkFolderBackground("nes", "Blur"), nestedShade);
        for (const name of ["Archive", "Extra"]) assert.strictEqual(await checkFolderBackground("nes", name), outerShade);
        for (const name of ["Atlas", "Folder", "Folder%20Plus"]) await checkFolderBackground("nes", name, false);
        await page.click(folder);
        await checkPointerFocus("nes", "Folder", false);
        await checkFolder(folder, true, card("nes", "Leaf"));
        await page.click(folder);
        await checkFolder(folder, false, card("nes", "Leaf"));
        await checkFolderBackground("nes", "Echo", false);
        await checkFolderBackground("nes", "Leaf", false);
        await page.evaluate(() => {
            const pad = {connected: true, id: "Bookshelf test pad", axes: [0, 0], buttons: Array(17).fill(0)};
            pad.buttons[joyMapping.A[0]] = 1;
            Object.defineProperty(navigator, "getGamepads", {configurable: true, value: () => [pad]});
        });
        await checkFolder(folder, true, card("nes", "Leaf"));
        await page.evaluate(() => { delete navigator.getGamepads; });
        assert.strictEqual(launches.length, checkedLaunches);
        await page.reload();
        await page.waitForSelector("#systems.bookshelf");
        assert.deepStrictEqual(await selected(), ["nes", "Folder"]);
        await checkFolder(archive, true, card("nes", "Leaf"));
        await page.evaluate(() => {
            window.castRequests = 0;
            displayPreferredScreencast = () => { window.castRequests++; };
        });

        await page.click(card("nes", "Echo"));
        await checkPointerFocus("nes", "Echo", false);
        assert.strictEqual(await page.evaluate(() => window.castRequests), 0);
        await page.click(card("nes", "Echo"));
        const nested = {system: "nes", game: "Echo", parents: ["Folder"]};
        await checkLaunch(nested);
        assert.deepStrictEqual(await selected(), ["nes", "Echo"]);
        const shadowEcho = {...nested, quitId: "nes-echo", ready: true, playing: true};
        const shadowSnes = {system: "snes", game: "Echo", parents: [], quitId: "snes-echo", ready: true, playing: false};
        io.emit("shadow-games", [shadowEcho, {...shadowSnes, ready: false}]);
        await page.waitForSelector(card("nes", "Echo") + " .shadow-playing-icon");
        assert.deepStrictEqual(await selected(), ["nes", "Echo"]);
        assert.strictEqual(await page.$(".game.playing"), null, "the shadow marker must not enable TV controls");
        assert.strictEqual(await page.$$eval(".shadow-playing-icon", icons => icons.length), 2);
        assert.strictEqual(await page.$(card("snes", "Echo") + " .shadow-playing-icon"), null);
        io.emit("shadow-games", [shadowEcho, shadowSnes]);
        await page.waitForSelector(card("snes", "Echo") + " .shadow-playing-icon");
        assert.strictEqual(await page.$$eval(".shadow-playing-icon", icons => icons.length), 3,
            "Show both games and the NES game's Recent shortcut, without marking a pending launch");
        await page.evaluate(() => {
            systemsDict.nes.games.Folder.games.Echo.playing = true;
            redraw();
        });
        await page.keyboard.press("ArrowRight");
        for (const system of ["nes", "recent"]) {
            assert(await page.$eval(card(system, "Echo"), el => {
                const icon = el.querySelector(".bookshelf-playing.fa-gamepad");
                if (!icon || !el.getAttribute("aria-label").includes("Now playing")) return false;
                const moon = el.querySelector(".shadow-playing-icon.fa-moon");
                if (!moon || el.getAttribute("aria-description") !== "Shadow Launch") return false;
                const bounds = icon.getBoundingClientRect();
                const shadow = moon.getBoundingClientRect();
                const style = getComputedStyle(el);
                const outlineTop = el.getBoundingClientRect().top - parseFloat(style.outlineWidth) - parseFloat(style.outlineOffset);
                return shadow.width > 0 && bounds.height > 0 && bounds.right < shadow.left &&
                    Math.max(shadow.bottom, bounds.bottom) <= outlineTop - 6 &&
                    Math.min(shadow.top, bounds.top) >= el.parentElement.getBoundingClientRect().top;
            }));
        }
        io.emit("shadow-games", [shadowSnes]);
        await page.waitForFunction(() => document.querySelectorAll(".shadow-playing-icon").length === 1);
        assert(await page.$(card("snes", "Echo") + " .shadow-playing-icon"));
        io.emit("shadow-games", []);
        await page.waitForSelector(".shadow-playing-icon", {hidden: true});
        assert.strictEqual(await page.$(".shadow-playing"), null);
        assert(await page.$(".playing .fa-gamepad"));
        await page.keyboard.press("ArrowLeft");
        await page.evaluate(() => { delete systemsDict.nes.games.Folder.games.Echo.playing; redraw(); });
        assert.strictEqual(await page.$(".bookshelf-playing"), null);
        await checkSelectionMotion("nes", "Echo");
        await checkFolderBackground("nes", "Echo");
        const motion = await page.target().createCDPSession();
        await motion.send("Emulation.setEmulatedMedia", {features: [{name: "prefers-reduced-motion", value: "reduce"}]});
        await checkSelectionMotion();
        await page.setViewport({width: 390, height: 800});
        await checkFolderBackground("nes", "Echo");
        // Inspect the same frame as each input. Reduced motion lands at the destination immediately.
        assert.deepStrictEqual(await page.evaluate(() => {
            const root = document.querySelector(".bookshelf");
            const oldShelf = root.querySelector(".system.selected");
            moveMenuDirection("Down");
            const newShelf = root.querySelector(".system.selected");
            const resized = newShelf.querySelector(".game").offsetHeight > 1.4 * oldShelf.querySelector(".game").offsetHeight;
            const rowBounds = newShelf.getBoundingClientRect(), view = root.getBoundingClientRect();
            const vertical = Math.abs((rowBounds.top + rowBounds.bottom - view.top - view.bottom) / 2) <= 2;
            moveMenuDirection("Up");
            moveMenuDirection("Right");
            moveMenuDirection("Left");
            const active = root.querySelector(".system.selected .game.selected");
            const row = active.parentElement;
            const horizontal = row.scrollLeft > 0 && active.offsetLeft >= row.scrollLeft &&
                active.offsetLeft + active.offsetWidth <= row.scrollLeft + row.clientWidth + 1;
            return [vertical, horizontal, resized, active.getAnimations().length];
        }), [true, true, true, 0]);
        assert.deepStrictEqual(await page.$eval(folder, el => {
            const child = el.parentElement.querySelector('.game[data-game="Echo"]');
            el.click();
            const focusedOpen = el.classList.contains("selected") && child.getClientRects().length > 0;
            el.click();
            const hidden = child.getClientRects().length === 0;
            el.click();
            return [focusedOpen, hidden, child.getClientRects().length > 0, child.getAnimations().length];
        }), [true, true, true, 0]);
        await page.keyboard.press("ArrowRight");
        assert.deepStrictEqual(await selected(), ["nes", "Echo"]);
        await page.setViewport({width: 1280, height: 800});
        await motion.send("Emulation.setEmulatedMedia", {features: []});
        await motion.detach();
        assert((await page.$eval(scope("nes") + " .bookshelf-title", el => el.innerText)).includes("Echo"));
        const details = scope("nes") + " .bookshelf-title .bookshelf-details";
        assert.deepStrictEqual(await page.$eval(details, el => Array.from(el.children)
            .filter(child => child.getBoundingClientRect().height).map(child => child.innerText)), ["slot-2", "01:11"]);
        assert.deepStrictEqual(await shelfGeometry("nes"), nesGeometry);
        assert.strictEqual(await page.evaluate(() => window.castRequests), 0);
        await page.keyboard.press("ArrowRight");
        const right = await selected();
        assert.strictEqual(right[0], "nes");
        assert.notStrictEqual(right[1], "Echo");
        await page.keyboard.press("ArrowLeft");
        assert.deepStrictEqual(await selected(), ["nes", "Echo"]);
        await page.keyboard.press("ArrowDown");
        assert.notStrictEqual((await selected())[0], "nes");
        await checkSelectionMotion(...await selected());
        await page.keyboard.press("ArrowUp");
        assert.deepStrictEqual(await selected(), ["nes", "Echo"]);
        await checkFocusedShelf("nes");
        // Returning with the D-pad or arrows already selects the cover for the first pointer click.
        await page.click(card("nes", "Echo"));
        await checkLaunch(nested);

        await checkFolderBackground("recent", "Echo", false);
        await page.click(card("recent", "Echo"));
        await checkPointerFocus("recent", "Echo");
        await page.click(card("recent", "Echo"));
        await checkLaunch(nested);
        await checkFocusedShelf("recent");
        assert.deepStrictEqual(await coverSize("recent", "Echo"), rootSize);
        assert.deepStrictEqual(await selected(), ["recent", "Echo"]);
        assert.strictEqual(await page.$eval(scope("recent") + " .bookshelf-details .current-save", el => el.innerText), "slot-2");
        // The second click on the same cover requests a cast without launching again.
        await page.click(card("recent", "Echo"), {clickCount: 2});
        await page.waitForFunction(() => window.castRequests === 1);
        assert.strictEqual(launches.length, checkedLaunches);
        await page.keyboard.press("Enter");
        await checkLaunch(nested);
        const nesButton = scope("nes") + " .bookshelf-heading button";
        // A rapid second click at the same position still belongs to the heading as its shelf moves.
        const headingPoint = await page.$eval(nesButton, button => {
            button.scrollIntoView({block: "center"});
            const {x, y, width, height} = button.getBoundingClientRect();
            return {x: x + width / 2, y: y + height / 2};
        });
        await page.mouse.click(headingPoint.x, headingPoint.y);
        assert.strictEqual((await selected())[0], "nes");
        assert.strictEqual(launches.length, checkedLaunches);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await page.mouse.click(headingPoint.x, headingPoint.y, {clickCount: 2});
        await checkLaunch({system: "nes", game: null, parents: []});
        await page.waitForFunction(() => window.castRequests === 2);
        assert.strictEqual(launches.length, checkedLaunches);
        await page.click(card("nes", "Paper"));
        assert.deepStrictEqual(await selected(), ["nes", "Paper"]);
        assert.strictEqual(launches.length, checkedLaunches);
        // A quick second click on the game just selected retains the remote launch-and-cast gesture.
        await page.click(card("nes", "Paper"), {clickCount: 2});
        await checkLaunch({system: "nes", game: "Paper", parents: []});
        await page.waitForFunction(() => window.castRequests === 3);
        await page.click(folder);
        await checkPointerFocus("nes", "Folder", false);
        await checkFolder(folder, true, card("nes", "Echo"));
        await page.click(folder);
        await checkFolder(folder, false, card("nes", "Echo"));
        await page.type("#search", "Echo");
        await page.waitForFunction(() => !document.querySelector(".bookshelf [data-is-recent]"));
        io.emit("shadow-games", [shadowEcho, shadowSnes]);
        await page.waitForSelector(card("nes", "Echo") + " .shadow-playing-icon");
        assert.strictEqual(await page.$$eval(".shadow-playing-icon", icons => icons.length), 2);
        assert.strictEqual(await page.$$eval(".bookshelf-game", rows => rows.filter(row => row.getClientRects().length).length), 2);
        assert.deepStrictEqual(await coverSize("nes", "Echo"), rootSize);
        await checkFolderBackground("nes", "Echo", false);
        const searchSelection = await selected();
        await page.keyboard.press("ArrowRight");
        assert.deepStrictEqual(await selected(), searchSelection);
        await settings();
        assert.strictEqual(await page.$eval("#classic-view", el => el.checked), false);
        await page.click("#classic-view");
        await page.click("#update-settings-button");
        await page.waitForSelector("#systems:not(.bookshelf)");
        assert.strictEqual(await page.$eval("#search", el => el.value), "Echo");
        assert.deepStrictEqual(await selected(), searchSelection);
        for (const system of ["nes", "snes"]) {
            assert(await page.$$eval(scope(system) + ' .game[data-game="Echo"]', copies =>
                copies.length > 1 && copies.every(el => el.querySelector(".game-title .shadow-playing-icon.fa-moon"))));
        }
        io.emit("shadow-games", []);
        await page.waitForFunction(() => !document.querySelector(".shadow-playing-icon"));
        await page.reload();
        await page.waitForSelector(".player-wrapper");
        assert.strictEqual(await page.$("#systems.bookshelf"), null);
        // The classic carousel keeps several copies of a system. They must agree
        // when the same folder is opened or closed with its normal launch control.
        await page.evaluate(() => {
            const start = generateStartSystem();
            start.system = "nes";
            start.games.nes = {game: "Folder", parents: ""};
            start.openFolders.nes = [];
            draw(start);
        });
        for (const open of [true, false]) {
            await page.keyboard.press("Enter");
            const copies = await page.$$eval(scope("nes"), rows => rows.map(row =>
                !row.querySelector('.game[data-game="Echo"]').classList.contains("hidden")));
            assert(copies.length > 1 && copies.every(value => value === open));
        }

        await page.setViewport({width: 390, height: 844, isMobile: true, hasTouch: true});
        await page.waitForSelector(".player-wrapper");
        // The phone can configure and preview haptics before joining any game.
        const writesBeforeHaptics = stationUpdates.length;
        await page.evaluate(() => {
            window.hapticRequests = [];
            window.GuyStationMirror = {touchHaptics: true, testHaptics: true,
                postMessage: message => hapticRequests.push(message)};
        });
        await settings();
        assert.deepStrictEqual(await page.$$eval("#settings-form h3, #settings-form label[for=touch-haptics]",
            nodes => nodes.map(node => node.textContent.trim())), ["Browser", "Touch Haptics", "System"]);
        await page.tap("#touch-haptics");
        assert.deepStrictEqual(await page.evaluate(() => hapticRequests), ["test-haptics"]);
        await dismissSettings();
        assert.strictEqual(await page.evaluate(() => localStorage.getItem("guystationTouchHaptics")), null);
        await settings();
        assert.strictEqual(await page.$eval("#touch-haptics", el => el.checked), false);
        await page.tap("#touch-haptics");
        await page.tap("#classic-view");
        await page.tap("#update-settings-button");
        await page.waitForSelector("#systems.bookshelf");
        assert.strictEqual(await page.evaluate(() => localStorage.guystationTouchHaptics), "true");
        assert.strictEqual(stationUpdates.length, writesBeforeHaptics);
        await page.evaluate(() => { delete window.GuyStationMirror; });
        await dismissSettings();
        await page.waitForFunction(() => {
            const cocoa = document.querySelector(".player-wrapper");
            return cocoa.getAttribute("aria-expanded") === "false" && !cocoa.getAnimations().length;
        });
        await checkFocusedShelf("nes");
        const shelfTouch = await centerPoint(nesTrack);
        await swipe(shelfTouch, 4, -180);
        await page.waitForSelector(scope("snes") + ".selected");
        await checkFocusedShelf("snes");
        await swipe(await centerPoint(scope("snes") + " .bookshelf-track"), -3, 180);
        await page.waitForSelector(scope("nes") + ".selected");
        await checkFocusedShelf("nes");
        const swipeGames = await page.$$eval(nesTrack + " .bookshelf-game:not(.hidden)",
            rows => rows.map(row => decodeURIComponent(row.dataset.game)));
        const horizontalStart = await centerPoint(nesTrack);
        for (let i = swipeGames.indexOf((await selected())[1]); i > 0; i--) await page.keyboard.press("ArrowLeft");
        await checkCoverSnap(card("nes", encodeURIComponent(swipeGames[0])));
        const start = {x: 350, y: horizontalStart.y};
        const back = {x: 40, y: horizontalStart.y};
        await page.waitForFunction(selector => !document.querySelector(selector).shelfScroll, {}, nesTrack);
        await swipe(back, 35, 1);
        assert.deepStrictEqual(await selected(), ["nes", swipeGames[0]], "An edge nudge must not wrap");
        await input.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [back]});
        await input.send("Input.dispatchTouchEvent", {type: "touchMove", touchPoints: [horizontalStart]});
        await input.send("Input.dispatchTouchEvent", {type: "touchCancel", touchPoints: []});
        assert.deepStrictEqual(await selected(), ["nes", swipeGames[0]], "A cancelled gesture must not wrap");
        await swipe(back, 290, -2);
        await checkCoverSnap(card("nes", encodeURIComponent(swipeGames[swipeGames.length - 1])));
        await page.waitForFunction(selector => !document.querySelector(selector).shelfScroll, {}, nesTrack);
        await swipe(start, -280, 1);
        await checkCoverSnap(card("nes", encodeURIComponent(swipeGames[0])));
        assert.strictEqual(launches.length, checkedLaunches);
        // The row follows a held finger while the selection stays on the original cover.
        await input.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [start]});
        for (const distance of [45, 95, 150, 210]) {
            await input.send("Input.dispatchTouchEvent", {type: "touchMove", touchPoints: [{x: start.x - distance, y: start.y}]});
        }
        await page.waitForFunction(selector => document.querySelector(selector).scrollLeft > 130, {}, nesTrack);
        // Let the finger come to rest so this release has no fling velocity.
        await new Promise(resolve => setTimeout(resolve, 200));
        assert.deepStrictEqual(await selected(), ["nes", swipeGames[0]]);
        const nearest = await page.$eval(nesTrack, track => {
            const center = track.getBoundingClientRect().left + track.clientWidth / 2;
            const tiles = Array.from(track.querySelectorAll(".bookshelf-game:not(.hidden)"));
            const distance = tile => Math.abs(tile.getBoundingClientRect().left + tile.offsetWidth / 2 - center);
            return decodeURIComponent(tiles.reduce((best, tile) => distance(best) < distance(tile) ? best : tile).dataset.game);
        });
        assert.notStrictEqual(nearest, swipeGames[0]);
        await input.send("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
        const chosen = card("nes", encodeURIComponent(nearest));
        await checkCoverSnap(chosen);
        assert.strictEqual(await page.$eval(chosen, row => row.getAttribute("aria-current")), "true");

        // The inactive row keeps the snapped cover in place as it shrinks and grows again.
        await page.$eval(chosen, cover => {
            const track = cover.parentElement;
            let worst = 0;
            const observer = new ResizeObserver(() => {
                const center = cover.offsetLeft + cover.offsetWidth / 2 - track.clientWidth / 2;
                const target = Math.max(0, Math.min(center, track.scrollWidth - track.clientWidth));
                worst = Math.max(worst, Math.abs(target - track.scrollLeft));
            });
            observer.observe(cover);
            window.finishCoverAnchorCheck = () => { observer.disconnect(); return worst; };
        });
        await swipe(horizontalStart, 2, -150);
        await checkFocusedShelf("snes");
        await checkCoverSnap(chosen);
        await swipe(horizontalStart, 2, 150);
        await swipe(horizontalStart, 2, -150);
        await checkFocusedShelf("snes");
        await checkCoverSnap(chosen);
        await swipe(horizontalStart, 2, 150);
        await checkFocusedShelf("nes");
        await checkCoverSnap(chosen);
        const drift = await page.evaluate(() => window.finishCoverAnchorCheck());
        assert(drift <= 2, "The remembered cover moved " + drift + "px away from its horizontal anchor");

        // A quick flick travels farther than the held drag and can skip intervening games.
        await swipe(start, -310, 2);
        await page.waitForFunction((selector, names, initial) => {
            const current = document.querySelector(selector + " .game.selected");
            return names.indexOf(decodeURIComponent(current.dataset.game)) >= initial + 2;
        }, {}, nesTrack, swipeGames, swipeGames.indexOf(nearest));
        const flingGame = (await selected())[1];
        await checkCoverSnap(card("nes", encodeURIComponent(flingGame)));
        await swipe({x: 40, y: horizontalStart.y}, 310, 2);
        await page.waitForFunction((selector, game) =>
            decodeURIComponent(document.querySelector(selector + " .game.selected").dataset.game) !== game, {}, nesTrack, flingGame);
        const reverseGame = (await selected())[1];
        assert(swipeGames.indexOf(reverseGame) < swipeGames.indexOf(flingGame));
        await checkCoverSnap(card("nes", encodeURIComponent(reverseGame)));
        assert.deepStrictEqual(await page.$$eval(nesTrack + " .bookshelf-game:not(.hidden)",
            rows => rows.map(row => decodeURIComponent(row.dataset.game))), swipeGames, "Panning past a folder should keep its contents closed");

        // A pan can select a cover on an inactive shelf once its own row has settled.
        const snesTrack = scope("snes") + " .bookshelf-track";
        // Let selection finish centering NES before bringing its neighbor under the finger.
        await page.waitForFunction(() => !document.getElementById("systems").shelfScroll);
        await page.$eval(snesTrack, track => track.scrollIntoView({block: "center"}));
        assert.strictEqual((await selected())[0], "nes");
        const snesPoint = await centerPoint(snesTrack);
        assert(await page.$eval(snesTrack, (track, y) => track.contains(document.elementFromPoint(350, y)), snesPoint.y));
        await swipe({x: 350, y: snesPoint.y}, -295, 3);
        await page.waitForSelector(scope("snes") + ".selected");
        await checkFocusedShelf("snes");
        const swipeGame = (await selected())[1];
        await checkCoverSnap(card("snes", encodeURIComponent(swipeGame)));
        assert.strictEqual(launches.length, checkedLaunches);
        await page.tap(card("snes", encodeURIComponent(swipeGame)));
        await checkLaunch({system: "snes", game: swipeGame, parents: []});
        await page.tap(".player-wrapper");
        await checkOpenCocoa();
        await page.setViewport({width: 667, height: 375, isMobile: true, hasTouch: true});
        await checkBookshelfHeader(page);
        await checkOpenCocoa();
        await settings();
        assert.strictEqual(await page.$eval("#classic-view", el => el.checked), false);
        assert.strictEqual(await page.$eval("#touch-haptics", el => el.checked), true);
        await dismissSettings();
        await page.tap(scope("browser") + " .bookshelf-heading img");
        await checkPointerFocus("browser");
        await page.tap(scope("browser") + " .bookshelf-heading img");
        await checkLaunch({system: "browser", game: null, parents: []});
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("ArrowUp");
        await page.keyboard.press("ArrowRight");
        assert.deepStrictEqual(await selected(), ["browser", longTitle]);
        await checkFocusedShelf("browser");
        const landscapeCover = await shelfAppearance("browser", "Bookmark");
        assert(landscapeCover.height > (await shelfAppearance("recent", "Echo")).height);
        assert(landscapeCover.height >= page.viewport().height * 0.30, "The focused cover should grow in phone landscape");
        assert(await page.$eval(scope("browser"), shelf => {
            const view = shelf.parentElement.getBoundingClientRect();
            const heading = shelf.querySelector(".bookshelf-heading").getBoundingClientRect();
            const time = shelf.querySelector(".bookshelf-details .playtime").getBoundingClientRect();
            return heading.top >= view.top && time.height > 0 && time.bottom <= view.bottom;
        }), "The selected title and playtime should fit within the bookshelf in phone landscape");
        await page.setViewport({width: 390, height: 844, isMobile: true, hasTouch: true});
        await page.tap(card("browser", "Bookmark"));
        await checkPointerFocus("browser", "Bookmark", false);
        await checkBookshelfHeader(page);
        assert((await shelfAppearance("browser", "Bookmark")).height >= page.viewport().height * 0.38,
            "The focused cover should grow in phone portrait");
        await page.tap(card("browser", "Bookmark"));
        await checkLaunch({system: "browser", game: "Bookmark", parents: []});
        const shortCaption = await shelfGeometry("browser");
        await page.tap(card("browser", encodeURIComponent(longTitle)));
        await checkPointerFocus("browser", longTitle, false);
        await page.tap(card("browser", encodeURIComponent(longTitle)));
        await checkLaunch({system: "browser", game: longTitle, parents: []});
        assert.deepStrictEqual(await selected(), ["browser", longTitle]);
        assert.deepStrictEqual(await shelfGeometry("browser"), shortCaption);
        await page.$eval(folder, el => el.scrollIntoView({block: "center"}));
        await waitForHitTarget(folder);
        const wasOpen = await page.$eval(folder, el => el.getAttribute("aria-expanded") === "true");
        await page.tap(folder);
        await checkPointerFocus("nes", "Folder");
        await checkFolder(folder, wasOpen, card("nes", "Echo"));
        await page.tap(folder);
        await checkFolder(folder, !wasOpen, card("nes", "Echo"));
        await page.$eval(card("snes", "Snow"), el => el.scrollIntoView({block: "center"}));
        await waitForHitTarget(card("snes", "Snow"));
        await page.tap(card("snes", "Snow"));
        await checkPointerFocus("snes", "Snow");
        await page.tap(card("snes", "Snow"));
        await checkLaunch({system: "snes", game: "Snow", parents: []});
        await page.waitForSelector(card("snes", "Snow") + ".selected");
        assert.deepStrictEqual(await selected(), ["snes", "Snow"]);
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
        await page.evaluate(() => {
            localStorage.guystationRemoteMode = "true";
            window.open = url => { window.testOpenedUrl = url; return {}; };
        });
        await page.tap(scope("browser") + " .bookshelf-heading button");
        await checkPointerFocus("browser");
        assert.strictEqual(await page.evaluate(() => window.testOpenedUrl), undefined);
        await page.tap(scope("browser") + " .bookshelf-heading button");
        assert.strictEqual(await page.evaluate(() => window.testOpenedUrl), "https://example.invalid/collection");
        await page.tap(bookmark);
        await checkPointerFocus("browser", "Bookmark", false);
        assert.strictEqual(await page.evaluate(() => window.testOpenedUrl), "https://example.invalid/collection");
        await page.tap(bookmark);
        assert.strictEqual(await page.evaluate(() => window.testOpenedUrl), "https://example.invalid/");
        await page.tap(scope("media") + " .bookshelf-heading button");
        await checkPointerFocus("media");
        assert.strictEqual(await page.$(".modal #remote-media-form"), null);
        await page.tap(scope("media") + " .bookshelf-heading button");
        assert((await page.$eval(".modal #remote-media-form video", video => video.src)).endsWith("/Film/Film.mp4"));
        assert.strictEqual(launches.length, checkedLaunches);
        assert.deepStrictEqual(errors, []);
        await page.goto("http://guystation.invalid/?is_server=true");
        await page.waitForSelector("#systems.bookshelf");
        assert.deepStrictEqual(await page.$$eval(".bookshelf [data-is-recent]", shelves =>
            shelves.map(shelf => shelf.dataset.system)), ["recent"]);
        assert.strictEqual(await page.$eval(".bookshelf-shelf", shelf => shelf.dataset.system), "recent");
        await page.setViewport({width: 1280, height: 800});
        await page.waitForSelector("#systems .system.selected");
        await page.evaluate(() => {
            const start = generateStartSystem();
            localStorage.guystationMenuView = "classic";
            start.system = "browser";
            start.games.browser = {game: "Bookmark", parents: ""};
            draw(start);
        });
        await page.waitForFunction(() => {
            const preview = document.querySelector(".game-preview.website-preview:not(.game-preview-dying)");
            return preview && preview.querySelector("img").naturalWidth > 0 &&
                preview.querySelector(".game-preview-title").textContent === "Bookmark";
        });
        // Two independent open folders and a deep branch exercise the rendered depth limit.
        await page.evaluate(() => {
            const start = generateStartSystem();
            localStorage.guystationMenuView = "bookshelf";
            start.system = "nes";
            start.games.nes = {game: "Folder", parents: ""};
            start.openFolders.nes = ["Folder", "Folder Plus"].map(game => ({game, parents: []}));
            let branch = systemsDict.nes.games["Folder Plus"];
            const parents = [branch.game];
            for (let depth = 1; depth <= 6; depth++) {
                const name = "Level " + depth;
                branch.games[name] = {game: name, isFolder: true, games: {}};
                branch = branch.games[name];
                start.openFolders.nes.push({game: name, parents: parents.slice()});
                parents.push(name);
            }
            draw(start);
        });
        const shades = [];
        for (let i = 1; i <= 6; i++) shades.push(await checkFolderBackground("nes", "Level%20" + i));
        assert(shades[0] < shades[1] && shades[1] < shades[2] && shades[2] < shades[3]);
        assert(shades.slice(4).every(shade => shade === shades[3]), "Deep folder shading should stop getting brighter");
        assert.strictEqual(await checkFolderBackground("nes", "Pine"), await checkFolderBackground("nes", "Echo"));
        await page.click(folder);
        await checkFolder(folder, false, card("nes", "Echo"));
        await checkFolderBackground("nes", "Echo", false);
        assert.strictEqual(await checkFolderBackground("nes", "Pine"), shades[0]);
        assert.strictEqual(await checkFolderBackground("nes", "Level%206"), shades[3]);

        // Reload with two shelves remembering covers beyond their initially visible games.
        for (let i = 1; i <= 12; i++) {
            const name = "Game " + i;
            if (i === 8) systems.snes.games[name] = game(name, {cover: {url: cover.url, width: 800, height: 300}});
            else if (i === 9) systems.snes.games[name] = {game: name, isFolder: true, games: {Child: game("Child")}};
            else systems.snes.games[name] = game(name);
        }
        await page.setViewport({width: 390, height: 844});
        await page.evaluate(() => {
            const start = generateStartSystem();
            start.system = "media";
            start.games.nes = {game: "Extra", parents: "Folder"};
            start.openFolders.nes = [{game: "Folder", parents: []}];
            start.games.snes = {game: "Game 8", parents: ""};
            localStorage.guystationStartSystem = JSON.stringify(start);
        });
        await page.reload();
        await page.waitForSelector(scope("media") + ".selected");
        const restored = [["nes", "Extra"], ["snes", "Game 8"]];
        const coverPosition = (system, name) => page.$eval(card(system, encodeURIComponent(name)), cover => {
            const track = cover.parentElement;
            const x = cover.offsetLeft - track.scrollLeft;
            return {center: x + cover.offsetWidth / 2, width: cover.offsetWidth, scroll: track.scrollLeft,
                selected: cover.classList.contains("selected"),
                visible: cover.offsetWidth > 0 && x >= -1 && x + cover.offsetWidth <= track.clientWidth + 1};
        });
        async function restoredPositions() {
            const positions = [];
            for (const [system, name] of restored) {
                const before = await coverPosition(system, name);
                assert(before.selected && before.visible && before.scroll > 0,
                    system + " should show its saved cover before the shelf receives focus");
                positions.push(before);
            }
            return positions;
        }
        await restoredPositions();
        await page.setViewport({width: 320, height: 740});
        await waitForShelfSizes();
        const beforeFocus = await restoredPositions();
        for (const [index, [system, name]] of restored.entries()) {
            await page.keyboard.press("ArrowDown");
            await checkFocusedShelf(system);
            const after = await coverPosition(system, name), before = beforeFocus[index];
            assert(after.selected && after.visible, system + " should keep its saved cover in view");
            assert(Math.abs(after.center - before.center) <= Math.abs(after.width - before.width) / 2 + 2,
                system + " shifted the cover beyond what was needed for its larger size");
        }
        // Browsing an inactive shelf back to its start takes precedence over the initial placement.
        await page.keyboard.press("ArrowUp");
        await checkFocusedShelf("nes");
        await settleScroll(scope("snes") + " .bookshelf-track", "scrollLeft");
        await page.$eval(scope("snes") + " .bookshelf-track", track => { track.scrollLeft = 0; });
        await page.evaluate(() => redraw());
        const browsed = await coverPosition("snes", "Game 8");
        assert(browsed.selected && !browsed.visible && browsed.scroll === 0);

        // Hit-test the visible edges directly: page.click(selector) would scroll the cover into view.
        const neighborTrack = scope("snes") + " .bookshelf-track";
        async function neighbors() {
            const edges = await page.$eval(neighborTrack, track => {
                const cards = Array.from(track.querySelectorAll(".bookshelf-game:not(.hidden)"));
                const current = cards.indexOf(track.querySelector(".selected"));
                const view = track.getBoundingClientRect();
                return [-1, 1].map(direction => {
                    const item = cards[current + direction];
                    if (!item) return null;
                    const rect = item.getBoundingClientRect();
                    const left = Math.max(view.left, rect.left), right = Math.min(view.right, rect.right);
                    const x = Math.floor(direction < 0 ? right - 8 : left + 8);
                    const y = Math.floor((rect.top + rect.bottom) / 2);
                    return {game: decodeURIComponent(item.dataset.game), width: right - left, x, y,
                        hit: item.contains(document.elementFromPoint(x, y))};
                });
            });
            for (const edge of edges) {
                if (edge) assert(edge.width >= 40 && edge.hit,
                    "Expected a clickable piece of " + edge.game + ", got " + JSON.stringify(edge));
            }
            return edges;
        }
        for (const viewport of [{width: 320, height: 740, isMobile: true, hasTouch: true}, {width: 1280, height: 800}]) {
            await page.evaluate(() => {
                const start = generateStartSystem();
                start.system = "snes";
                start.games.snes = {game: "Game 8", parents: ""};
                localStorage.guystationStartSystem = JSON.stringify(start);
            });
            await page.setViewport(viewport);
            await page.reload();
            await page.waitForSelector(scope("snes") + ".selected");
            await checkFocusedShelf("snes");
            assert.deepStrictEqual(await selected(), ["snes", "Game 8"]);
            for (const [side, expected] of [[1, "Game 9"], [1, "Game 10"], [0, "Game 9"], [0, "Game 8"]]) {
                const edge = (await neighbors())[side];
                assert.strictEqual(edge.game, expected);
                if (viewport.hasTouch) await page.touchscreen.tap(edge.x, edge.y);
                else await page.mouse.click(edge.x, edge.y);
                assert.deepStrictEqual(await selected(), ["snes", expected]);
                await settleScroll(neighborTrack, "scrollLeft");
                assert((await coverPosition("snes", expected)).visible);
                assert.strictEqual(await page.$eval(card("snes", "Game%209"), el => el.getAttribute("aria-expanded")), "false");
                assert.strictEqual(launches.length, checkedLaunches);
            }
            // The first and last covers have a clickable neighbor on just one side.
            for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
            await settleScroll(neighborTrack, "scrollLeft");
            assert.deepStrictEqual(await selected(), ["snes", "Game 12"]);
            assert.strictEqual((await neighbors())[1], null);
            await page.keyboard.press("ArrowRight");
            await settleScroll(neighborTrack, "scrollLeft");
            assert.strictEqual((await neighbors())[0], null);
            const name = (await selected())[1], point = await centerPoint(card("snes", encodeURIComponent(name)));
            if (viewport.hasTouch) await page.touchscreen.tap(point.x, point.y);
            else await page.mouse.click(point.x, point.y);
            await checkLaunch({system: "snes", game: name, parents: []});
        }

        // Use labels for menu order even when IDs and discovery order disagree.
        systems.ngc = {games: {}};
        systems["3ds"] = {games: {}};
        systems.wii = {games: {}};
        systems.steam = {system: "steam", readOnly: true, games: {
            "10": {game: "10", title: "Zeta", cover},
            "70": {game: "70", title: "Alpha", lastLaunched: Date.now()}
        }};
        await page.goto("http://guystation.invalid/");
        await page.waitForSelector(card("steam", "70"));
        assert.deepStrictEqual(await page.$$eval(".bookshelf-shelf", shelves => shelves.map(shelf => shelf.dataset.system)),
            ["recent", "browser", "gba", "ngc", "media", "nes", "3ds", "steam", "snes", "wii"]);
        // The picker displays the raw IDs.
        assert.deepStrictEqual(await page.evaluate(() => {
            const picker = createSystemMenu("steam", false, false, false, false, false, false, false, false, true);
            return Array.from(picker.querySelector("select").options, option => option.value).slice(-3);
        }), ["snes", "steam", "wii"]);
        // Steam AppIDs are permanent keys. Use the game's name for display, search and sorting.
        await page.evaluate(() => {
            delete localStorage.guystationMenuSort;
            delete localStorage.guystationRemoteMode;
            const start = generateStartSystem();
            start.system = "steam";
            start.games.steam = {game: "70", parents: ""};
            draw(start);
        });
        assert.deepStrictEqual(await page.$$eval(scope("steam") + " .game-title", rows => rows.map(el => el.textContent)), ["Alpha", "Zeta"]);
        assert.strictEqual(await page.$eval(scope("steam") + " .bookshelf-name", el => el.textContent), "Alpha");
        assert.strictEqual(await page.$eval(card("steam", "70") + " .bookshelf-fallback", el => el.textContent), "Alpha");
        assert.strictEqual(await page.$eval(scope("steam") + " .bookshelf-heading img", el => el.complete && el.naturalWidth > 0), true);
        assert.strictEqual(await page.$(scope("steam") + " .current-save"), null);
        await checkSteamEditing(page);
        const steamLibrary = {system: "steam", game: null, parents: []};
        const steamHeading = scope("steam") + " .bookshelf-heading button";
        const waitForSeparateClick = () => page.waitForFunction(() => !menuLaunchTaps.has("pointer") ||
            performance.now() - menuLaunchTaps.get("pointer").time > DOUBLE_TAP_TIME);
        // Select the shelf first. Clicking or activating its heading opens the library;
        // the selected game still launches directly by AppID.
        await page.click(scope("snes") + " .bookshelf-heading button");
        await checkPointerFocus("snes");
        await page.click(steamHeading);
        await checkPointerFocus("steam");
        await page.click(steamHeading);
        await checkLaunch(steamLibrary);
        await waitForSeparateClick();
        await page.focus(steamHeading);
        await page.keyboard.press("Enter");
        await checkLaunch(steamLibrary);
        await page.focus(card("steam", "70"));
        await page.keyboard.press("Enter");
        await checkLaunch({system: "steam", game: "70", parents: []});
        assert.strictEqual(await page.$eval(scope("recent") + " .game[data-source-system='steam'][data-game='70'] .game-title",
            el => el.textContent), "Alpha");
        const checks = await page.evaluate(() => {
            currentSearch = "Alpha";
            redraw(null, null, null, null, null, null, true);
            const result = Array.from(document.querySelectorAll(".system[data-system='steam'] .bookshelf-game:not(.hidden)"), row => row.dataset.game);
            const editSystems = createSystemMenu("nes").querySelector("select").options;
            const motionGames = createGameMenu("70", "steam", false, false, []).querySelector("select").options;
            return [result, Array.from(editSystems).some(option => option.value === "steam"), Array.from(motionGames, option => [option.value, option.text])];
        });
        assert.deepStrictEqual(checks, [["70"], false, [["70", "Alpha"], ["10", "Zeta"]]]);
        // The only search match is on Steam. Editing still needs a real game from another shelf.
        await checkSteamEditing(page);
        await page.evaluate(() => {
            localStorage.guystationMenuView = "classic";
            redraw();
        });
        assert.strictEqual(await page.$eval(".system.selected .game.selected .game-title", el => el.textContent), "Alpha");
        // Classic repeats the systems starting at the selection and sorts Recent under R.
        assert.deepStrictEqual(await page.$$eval("#systems > .system", rows => Array.from(new Set(rows.map(row => row.dataset.system)))),
            ["steam", "snes", "wii", "browser", "gba", "ngc", "media", "nes", "3ds", "recent"]);
        const classicSteamHeading = ".system.selected[data-system='steam'] > img[role='button']";
        assert.strictEqual(await page.$eval(classicSteamHeading, el => el.tabIndex), 0);
        await waitForSeparateClick();
        await page.click(classicSteamHeading);
        await checkLaunch(steamLibrary);
        await page.focus(classicSteamHeading);
        await page.keyboard.press("Space");
        await checkLaunch(steamLibrary);
        await page.keyboard.press("Enter");
        await checkLaunch({system: "steam", game: "70", parents: []});
        await page.focus(classicSteamHeading);
        await page.keyboard.press("ArrowRight");
        await page.waitForSelector(scope("snes") + ".selected");
        assert.strictEqual(await page.$(".system[data-system='steam'] > img[tabindex='0']"), null);
        // An empty install still has a Library to open.
        systems.steam.games = {};
        await page.reload();
        await page.waitForSelector(".system[data-system='steam'] > img");
        await page.evaluate(() => {
            const start = generateStartSystem();
            start.system = "steam";
            draw(start);
        });
        assert.strictEqual(await page.$(".system.selected .game"), null);
        await checkSteamEditing(page);
        await page.focus(classicSteamHeading);
        await page.keyboard.press("Enter");
        await checkLaunch(steamLibrary);
        await checkTitleNavigation(page, launches);
        await checkPipSources(page, pipStarts);
        await checkNarrowTitle(page, swipe);
        await checkTrainPassengers(page);
        await checkAnimalCovers(page);
        await checkSlowBookshelf(page);
        require("child_process").execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-f", "lavfi", "-i",
            "color=s=32x32:r=2", "-t", "60", "-an", "-c:v", "libvpx", "-threads", "1", clip]);
        station = await (await browser.createIncognitoBrowserContext()).newPage();
        await station.evaluateOnNewDocument(() => Object.defineProperty(navigator, "getGamepads", {value: () => []}));
        station.on("pageerror", error => errors.push(error.message));
        await station.goto("http://guystation.invalid/?is_server=true");
        await station.waitForSelector(".player-wrapper");
        await page.bringToFront();
        await checkTvRemotes(page, station, host);
        assert.deepStrictEqual(errors, []);
    } finally {
        if (browser) await browser.close();
        await new Promise(resolve => io.close(resolve));
        if (fs.existsSync(file)) fs.unlinkSync(file);
        if (fs.existsSync(clip)) fs.unlinkSync(clip);
        fs.rmdirSync(directory);
    }
}

run().then(() => console.log("Bookshelf browser checks passed")).catch(error => {console.error(error); process.exitCode = 1;});
