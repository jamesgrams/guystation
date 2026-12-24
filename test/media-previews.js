const assert = require("assert");
const fs = require("fs-extra");
const os = require("os");
const path = require("path");
const {createHash} = require("crypto");
const {createMediaPreviews} = require("../src/lib/media-previews");

async function check(url, itemTitle, system, expected, verify = async () => { throw new Error("Unexpected video verification"); }) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gs-posters-"));
    const lookups = [];
    const poster = Buffer.from("test image");
    let finishLookup, updated;
    const changed = new Promise(resolve => { updated = resolve; });
    const cached = createMediaPreviews(dir, updated, candidate => {
        lookups.push(candidate);
        return new Promise(resolve => { finishLookup = resolve; });
    }, verify);
    try {
        for (const source of ["https://cars.com", "https://www.youtube.com/results", "/movie/Cars.mp4"]) {
            assert.ok(!await cached(source, "Cars", true, "browser", false));
        }
        assert.ok(!await cached(url, "   ", true, "media"));
        assert.ok(!await cached(url, itemTitle, false, system));
        assert.deepStrictEqual(lookups, []);
        const initial = await Promise.all([cached(url, itemTitle, true, system), cached(url, itemTitle, true, system)]);
        assert.ok(initial.every(value => !value));
        assert.deepStrictEqual(lookups, [expected]);
        finishLookup({name: expected.title, summary: "Test summary", releaseDate: 1149811200,
            poster, width: 500, height: 750});
        await changed;

        // A second process or read-only Samba player can use the poster without an API token.
        const readOnly = createMediaPreviews(dir, () => assert.fail("Unexpected update"));
        const result = await readOnly(url, itemTitle, false, system);
        assert.strictEqual(result.name, expected.title);
        assert.strictEqual(result.tmdb, true);
        assert.deepStrictEqual([result.cover.width, result.cover.height], [500, 750]);
        assert.ok(result.cover.url.startsWith("/systems/media/previews/"));
        assert.deepStrictEqual(await fs.readFile(path.join(dir, path.basename(result.cover.url))), poster);
        assert.ok(!await readOnly(url, "Different movie", false, system));
        assert.ok(!await readOnly("https://cars.com", itemTitle, false, "browser"));
        if (system === "media") {
            // Other files and URLs with the same normalized name can use this record offline.
            assert.deepStrictEqual(await readOnly("https://www.youtube.com/watch?v=abcdefghijk",
                "  " + itemTitle.toUpperCase().replace(/ /g, "  ") + "  ", false, system), result);
            assert.ok(!await readOnly(url, itemTitle.replace("1994", "2019"), false, system));
        } else {
            assert.ok(!await readOnly("https://www.netflix.com/title/99", itemTitle, false, system));
        }
        await fs.unlink(path.join(dir, path.basename(result.cover.url)));
        assert.ok(!await readOnly(url, itemTitle, false, system));
    } finally {
        await fs.remove(dir);
    }
}

async function checkLegacyCache() {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gs-legacy-posters-"));
    const url = "https://www.youtube.com/results?search_query=Woody+Woodpecker";
    const title = "Woody Woodpecker";
    // Previous versions keyed Browser and Media records by the same URL and item title.
    const key = createHash("sha256").update(JSON.stringify([url, title])).digest("hex");
    const filename = path.join(dir, key);
    const requests = [];
    const lookup = async candidate => {
        requests.push(candidate);
        return {name: title, summary: candidate.preferSeries ? "Series synopsis" : "Movie synopsis",
            poster: Buffer.from("new"), width: 50, height: 75};
    };
    const unexpected = () => assert.fail("Unexpected refresh");
    try {
        const previous = {name: title, summary: "Original synopsis", tmdb: true,
            cover: {url: "/systems/media/previews/" + key + ".jpg", width: 50, height: 75}};
        await fs.writeFile(filename + ".jpg", "old");
        await fs.writeJson(filename + ".json", {checked: Date.now(), preview: previous});
        let updated;
        const change = new Promise(resolve => { updated = resolve; });
        const cached = createMediaPreviews(dir, updated, lookup);
        // An old match for the generic Media title "Workout" must not resurface or refresh.
        const workout = createHash("sha256").update(JSON.stringify(["media", "workout"])).digest("hex");
        await fs.writeFile(path.join(dir, workout + ".jpg"), "old");
        await fs.writeJson(path.join(dir, workout + ".json"), {checked: 0, preview: previous});
        assert.ok(!await cached(null, "  WorkOut  ", true, "media"));
        assert.deepStrictEqual(await cached(url, title, false, "browser"), previous);
        assert.deepStrictEqual(requests, []);
        assert.ok(!await cached(url, title, true, "media"));
        await change;
        assert.strictEqual((await cached(null, title, false, "media")).summary, "Movie synopsis");
        // The title-only Media lookup must not overwrite the previous bookmark record.
        assert.deepStrictEqual(await cached(url, title, false, "browser"), previous);
        const browserChange = new Promise(resolve => { updated = resolve; });
        const browser = createMediaPreviews(dir, updated, lookup);
        assert.deepStrictEqual(await browser(url, title, true, "browser"), previous);
        await browserChange;
        const restarted = createMediaPreviews(dir, unexpected, lookup);
        assert.strictEqual((await restarted(url, title, true, "browser")).summary, "Series synopsis");
        assert.strictEqual((await restarted(url, title, true, "media")).summary, "Movie synopsis");
        assert.deepStrictEqual(requests.map(candidate => candidate.preferSeries), [false, true]);
    } finally {
        await fs.remove(dir);
    }
}

async function checkMissCache(system) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gs-tv-cache-"));
    const title = "Noddy";
    const url = "https://www.youtube.com/results?search_query=Noddy";
    const identity = system === "media" ? ["media", title.toLowerCase()] : [url, title];
    const key = createHash("sha256").update(JSON.stringify(identity)).digest("hex") + (system === "browser" ? "-tv" : "");
    const filename = path.join(dir, key);
    const requests = [];
    let updated;
    const changed = new Promise(resolve => { updated = resolve; });
    const lookup = async candidate => {
        requests.push(candidate.title);
        if (candidate.title === title) return null;
        return {name: candidate.title, poster: Buffer.from("new"), width: 50, height: 75};
    };
    const cached = createMediaPreviews(dir, updated, lookup);
    try {
        // Even a fresh miss written by the previous matcher is eligible for a retry.
        await fs.writeJson(filename + ".json", {checked: Date.now(), preview: null, seriesMatchVersion: 2});
        assert.ok(!await cached(url, title, false, system));
        assert.deepStrictEqual(requests, []);
        assert.ok(!await cached(url, title, true, system));
        assert.deepStrictEqual(requests, [title]);

        // The next job completes after the miss has been persisted.
        await cached("https://www.youtube.com/results?search_query=Bluey", "Bluey", true, system);
        await changed;
        const restarted = createMediaPreviews(dir, updated, lookup);
        assert.ok(!await restarted(system === "media" ? null : url, title, true, system));
        assert.deepStrictEqual(requests, [title, "Bluey"]);
    } finally {
        await fs.remove(dir);
    }
}

async function checkRefreshFailure() {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gs-stale-posters-"));
    const url = "https://www.youtube.com/results?search_query=Example";
    const key = createHash("sha256").update(JSON.stringify([url, "Example"])).digest("hex") + "-tv";
    const record = {checked: Date.now(), preview: {name: "Example", cover: {url: "/systems/media/previews/" + key + ".jpg"}}};
    let updated, attempts = 0;
    const changed = new Promise(resolve => { updated = resolve; });
    const cached = createMediaPreviews(dir, updated, async candidate => {
        if (candidate.title === "Example") {
            attempts++;
            throw new Error("Offline");
        }
        return {name: candidate.title, poster: Buffer.from("image"), width: 50, height: 75};
    });
    try {
        await fs.writeFile(path.join(dir, key + ".jpg"), "old");
        await fs.writeJson(path.join(dir, key + ".json"), record);
        assert.deepStrictEqual(await cached(url, "Example", true, "browser"), record.preview);
        // The subsequent worker job completes after the failed refresh.
        await cached("https://www.youtube.com/results?search_query=Bluey", "Bluey", true, "browser");
        await changed;
        assert.deepStrictEqual(await cached(url, "Example", true, "browser"), record.preview);
        assert.deepStrictEqual(await fs.readJson(path.join(dir, key + ".json")), record);
        assert.strictEqual(attempts, 1);
    } finally {
        await fs.remove(dir);
    }
}

async function checkBrowserIconCache(extension) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gs-browser-icons-"));
    const origin = "https://watch.pbs.org";
    const missingOrigin = "https://missing.pbs.org";
    const channel = origin + "/channel/one?private=one";
    const second = origin + "/channel/two?private=two";
    const image = extension === ".jpg" ? Buffer.from("ffd8ffe000040000ffc2000b080020002001011100ffd9", "hex") :
        await fs.readFile(path.join(__dirname, "../assets/icons/favicon-32x32.png"));
    const origins = [], titles = [];
    let finishIcon, onLookup, onUpdate;
    const started = new Promise(resolve => { onLookup = resolve; });
    const changed = new Promise(resolve => { onUpdate = resolve; });
    const cached = createMediaPreviews(dir, onUpdate, async candidate => {
        titles.push(candidate.title);
        return null;
    }, undefined, async source => {
        origins.push(source);
        if (source === missingOrigin) return null;
        await new Promise(resolve => { finishIcon = resolve; onLookup(); });
        return {image, width: 32, height: 32, extension};
    });
    try {
        assert.ok(!await cached(missingOrigin, "Missing site icon", false, "browser", true));
        const noArtwork = await Promise.all([
            cached(channel, "Channel One", false, "browser", true),
            cached(second, "Channel Two", false, "browser", true)
        ]);
        assert(noArtwork.every(value => !value));
        await started;
        assert.deepStrictEqual(origins, [missingOrigin, origin]);
        assert.deepStrictEqual(titles, []);
        finishIcon();
        await changed;
        assert.ok(!await cached(missingOrigin + "/again", "Same site", false, "browser", true));
        assert.deepStrictEqual(origins, [missingOrigin, origin]);

        // A restarted station can read the shared icon without downloading it or saving bookmark URLs.
        const readOnly = createMediaPreviews(dir, () => assert.fail("Unexpected update"));
        const first = await readOnly(channel, "Channel One", false, "browser", false);
        assert.strictEqual(first.favicon, true);
        assert.strictEqual(first.tmdb, undefined);
        assert.deepStrictEqual([first.cover.width, first.cover.height], [32, 32]);
        const filename = path.join(dir, path.basename(first.cover.url));
        assert.strictEqual(path.extname(filename), extension);
        assert.deepStrictEqual(await fs.readFile(filename), image);
        assert.deepStrictEqual(await readOnly(second, "Channel Two", false, "browser", false), first);
        assert.ok(!await readOnly(channel, "Channel One", false, "media", false));
        assert.ok(!await readOnly("https://other.example.com", "Channel One", false, "browser", false));
        for (const name of (await fs.readdir(dir)).filter(name => name.endsWith(".json"))) {
            assert(!(await fs.readFile(path.join(dir, name), "utf8")).includes("private="));
        }
        await fs.unlink(filename);
        assert.ok(!await readOnly(channel, "Channel One", false, "browser", false));
    } finally {
        await fs.remove(dir);
    }
}

const deadline = setTimeout(() => {
    console.error("Timed out waiting for the preview cache");
    process.exitCode = 1;
}, 5000);
Promise.all([
    check(null, "The Lion King (1994)", "media", {type: "either", title: "The Lion King (1994)", preferSeries: false}),
    check("https://www.youtube.com/watch?v=abcdefghijk", "The Lion King (1994)", "media",
        {type: "either", title: "The Lion King (1994)", preferSeries: false}),
    check("https://www.youtube.com/results?search_query=Peppa+Pig", "Kids bookmark", "browser",
        {type: "either", title: "Peppa Pig", preferSeries: true}),
    check("https://www.disneyplus.com/movies/cars/12345abcde", "Cars", "browser",
        {type: "movie", title: "cars", preferSeries: false}),
    check("https://www.youtube.com/watch?v=abcdefghijk", "Film bookmark", "browser",
        {type: "movie", title: "Verified movie", preferSeries: false}, async id => {
            assert.strictEqual(id, "abcdefghijk");
            return {type: "movie", title: "Verified movie"};
        }),
    checkLegacyCache(), checkMissCache("browser"), checkMissCache("media"), checkRefreshFailure(),
    checkBrowserIconCache(".png"), checkBrowserIconCache(".jpg")
]).catch(error => { console.error(error); process.exitCode = 1; }).finally(() => clearTimeout(deadline));
