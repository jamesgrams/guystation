"use strict";

const assert = require("assert");
const express = require("express");
const fs = require("fs-extra");
const http = require("http");
const os = require("os");
const path = require("path");
const vm = require("vm");
const axios = require("axios");
const puppeteer = require("puppeteer");
const MessageHistory = require("../src/lib/message-files");
const source = fs.readFileSync(require.resolve("../src/index.js"), "utf8");
const chunkSize = 8 * 1024 * 1024;
const uploadHeaders = {"X-GuyStation-Upload": "message"};
const chunkHeaders = {...uploadHeaders, "Content-Type": "application/octet-stream"};
const status = code => error => error.response && error.response.status === code;
const filePath = id => "/message-file/" + id;

// Mount the station's real routes on both ports and reopen the same scratch
// directory with a new MessageHistory instance to simulate a restart.
async function fixture(root) {
    const app = express(), staticApp = express(), events = [];
    const chat = new MessageHistory(path.join(root, ".local/share/guystation/messages"));
    const state = vm.createContext({
        app, staticApp, console, chat, Buffer, hash: require("object-hash"),
        io: {emit: (...args) => events.push(args)},
        playerView: async device => device === "a".repeat(32) ? {player: {id: "guest", name: "Guest"}} : undefined,
        players: {current: {id: "default", name: "TV"}},
        ERROR_MESSAGES: {invalidMessage: "Invalid message"}, SUCCESS: "success", FAILURE: "failure",
        HTTP_OK: 200, systemsDictHash: "test", systemsDictHashNoPlaytimeInfo: "test", systemsDict: {}, fullscreenPip: false, IP: "127.0.0.1",
        writeActionResponse(req, res, error) { res.status(error ? 422 : 200).json({error}); }
    });
    for (const name of ["writeResponse", "serveMessageIcon", "sendMessage"]) {
        vm.runInContext(source.match(new RegExp("^function " + name + "\\([^]*?^\\}", "m"))[0], state);
    }
    vm.runInContext(source.slice(source.indexOf("const messageFiles = "), source.indexOf("// Middleware to allow cors")), state);
    app.use(express.json());
    for (const method of ["get", "post"]) {
        const start = source.indexOf('app.' + method + '("/message"');
        vm.runInContext(source.slice(start, source.indexOf("\n});", start) + 4), state);
    }
    app.get("/message-icon/:key", state.serveMessageIcon);
    app.get("/", (req, res) => res.send('<!doctype html><meta name="viewport" content="width=device-width">' +
        '<template id="cast-icon"><svg width="20" height="20"></svg></template>'));
    app.use("/assets", express.static(path.resolve(__dirname, "../assets")));
    const listen = router => new Promise(resolve => {
        const server = router.listen(0, "127.0.0.1", () => resolve(server));
    });
    const [server, secondary] = await Promise.all([listen(app), listen(staticApp)]);
    const url = "http://127.0.0.1:" + server.address().port;
    const alt = "http://127.0.0.1:" + secondary.address().port;
    const api = axios.create({baseURL: url, proxy: false, timeout: 5000});
    const history = async params => (await api.get("/message", {params: {omitSystems: true, ...params}})).data;
    const start = async (size, fields = {}) => (await api.post("/message-file", {
        filename: "file.bin", userId: "browser", name: "Sam", content: "Caption", playerId: "default", size, ...fields
    }, {headers: uploadHeaders})).data.id;
    const chunk = (id, offset, data) => api.post(filePath(id) + "?offset=" + offset, data, {headers: chunkHeaders});
    const get = url => api.get(url, {responseType: "arraybuffer"});
    const clear = () => api.delete(alt + "/message", {headers: {"X-GuyStation-Clear": "history"}});
    function close() {
        for (const pending of chat.uploads.values()) clearTimeout(pending.timer);
        server.close();
        secondary.close();
    }
    return {api, url, alt, state, events, chat, history, start, chunk, get, clear, close};
}

async function browserCheck(root, station) {
    const {url, alt, history, get} = station;
    const errors = [];
    const browser = await puppeteer.launch({executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
        args: ["--no-sandbox", "--no-proxy-server", "--disable-background-networking"]});
    try {
        async function pageFor(width) {
            const page = await (await browser.createIncognitoBrowserContext()).newPage();
            page.setDefaultTimeout(8000);
            page.on("pageerror", error => errors.push(error.message));
            await page.setViewport({width, height: 690, isMobile: true, hasTouch: true});
            await page.goto(url);
            await page.addStyleTag({url: "/assets/index.css"});
            for (const script of ["index", "walkie"]) await page.addScriptTag({url: "/assets/" + script + ".js"});
            await page.evaluate(() => {
                window.screenMirror = {updateButtons() {}};
                window.playerProfiles = {id: () => "guest", device: () => "a".repeat(32), sender: () => ({name: "Guest"}), showIcon() {}};
                window.registerNotification = () => {};
                displayMessaging();
            });
            await page.waitForSelector(".modal-shown #message-file");
            return page;
        }
        const first = await pageFor(320), second = await pageFor(920);
        const name = "Café <b>test ✨.html";
        const data = Buffer.alloc(chunkSize + 123);
        for (let i = 0; i < data.length; i++) data[i] = (i * 23) % 251;
        fs.writeFileSync(path.join(root, name), data);
        const select = async filename => {
            const [chooser] = await Promise.all([first.waitForFileChooser(), first.tap("#attach-message-file")]);
            await chooser.accept([path.join(root, filename)]);
            await first.waitForSelector("#send-message:not(:disabled)");
        };
        const send = async () => {
            const sent = first.waitForResponse(res => res.url().includes("?offset=") && res.status() === 201);
            await first.tap("#send-message");
            await sent;
            await first.waitForSelector("#send-message.inactive");
        };
        assert(await first.$("#send-message.inactive"));
        await select(name);
        assert(await first.$eval(".modal", modal => modal.scrollWidth === modal.clientWidth));
        await first.tap("#attach-message-file");
        assert(await first.$("#send-message.inactive"));
        await select(name);
        const offsets = [];
        first.on("request", req => {
            if (req.url().includes("?offset=")) offsets.push(Number(new URL(req.url()).searchParams.get("offset")));
        });
        await send();
        assert.deepStrictEqual(offsets, [0, chunkSize]);
        const [entry] = (await history()).messages;
        assert.strictEqual(entry.content, "");
        assert.strictEqual(entry.user.name, "Guest");
        assert.deepStrictEqual(Object.keys(entry.file).sort(), ["id", "name", "size"]);
        assert.strictEqual(entry.file.name, name);
        assert.strictEqual(entry.file.size, data.length);
        const download = filePath(entry.file.id);
        const link = await second.evaluate(async () => {
            messages = (await (await fetch("/message")).json()).messages;
            updateMessages();
            const a = document.querySelector("#messaging-box a[download]");
            const toast = createMessageRow(messages[0]);
            createToast(toast);
            return [a.pathname, a.download, !!a.querySelector("b"), toast.querySelector("a").pathname];
        });
        assert.deepStrictEqual(link, [download, name, false, download]);
        for (const response of await Promise.all([get(download), get(download), get(alt + download)])) {
            assert(response.data.equals(data));
            assert.match(response.headers["cache-control"], /no-store/);
            assert.match(response.headers["content-disposition"], /^attachment;/);
            assert.strictEqual(response.headers["content-type"], "application/octet-stream");
            assert.strictEqual(response.headers["x-content-type-options"], "nosniff");
        }

        // A zero-byte file still publishes a message, including the alias and caption.
        fs.writeFileSync(path.join(root, "empty.txt"), "");
        await first.type("#username-input", "Sam");
        await first.type("#content-input", "Caption");
        await select("empty.txt");
        await send();
        const item = (await history()).messages[1];
        assert.deepStrictEqual([item.user.name, item.content, item.file.name, item.file.size], ["Sam", "Caption", "empty.txt", 0]);
        assert.strictEqual((await get(filePath(item.file.id))).data.length, 0);
        assert.deepStrictEqual(errors, []);
        return entry;
    } finally { await browser.close(); }
}

async function waitFor(condition, message) {
    for (let i = 0; i < 200 && !condition(); i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert(condition(), message);
}

async function uploadChecks({api, chat, url, start, chunk, history, get}) {
    const part = Buffer.from("abc");
    await assert.rejects(api.post("/message-file", {}), status(403));
    await assert.rejects(start(-1), status(400));
    await assert.rejects(chunk(await start(3, {playerId: "guest"}), 0, part), status(422));
    await assert.rejects(chunk(await start(2), 0, part), status(400));

    // The total file size is independent of the per-request chunk limit.
    const id = await start(5 * 1024 ** 3);
    await assert.rejects(chunk(id, 3, part), status(409));
    assert.strictEqual((await chunk(id, 0, part)).status, 200);
    await assert.rejects(chunk(id, 0, part), status(409));
    await assert.rejects(get(filePath(id)), status(404));
    assert.strictEqual((await history()).messages.length, 2);
    await api.delete(filePath(id), {headers: uploadHeaders});
    await assert.rejects(chunk(id, 3, part), status(410));
    await waitFor(() => !fs.existsSync(chat.partial(id)), "Cancelled attachment was left on disk");

    const aborted = await start(100000);
    await chunk(aborted, 0, part);
    const req = http.request(url + filePath(aborted) + "?offset=3", {method: "POST",
        headers: {...chunkHeaders, "Content-Length": "99997"}});
    req.on("error", () => {});
    req.write(part);
    try { await waitFor(() => chat.uploads.has(aborted) && chat.uploads.get(aborted).busy, "Chunk never reached the server"); }
    finally { req.destroy(); }
    await waitFor(() => !chat.uploads.has(aborted) && !fs.existsSync(chat.partial(aborted)), "Aborted upload leaked a file");

    const large = await start(chunkSize + 4);
    await chunk(large, 0, part);
    await assert.rejects(chunk(large, 3, Buffer.alloc(chunkSize + 1)), status(413));
    await waitFor(() => !chat.uploads.has(large) && !fs.existsSync(chat.partial(large)), "Oversize chunk leaked an upload");
    assert.strictEqual((await history()).messages.length, 2);
}

async function clearChecks({api, chat, state, events, start, chunk, get, clear, history}, entry) {
    await assert.rejects(api.delete("/message"), status(403));
    const pending = await start(2);
    await chunk(pending, 0, Buffer.from("a"));

    // A clear while the last chunk awaits profile validation must win.
    let resume;
    state.playerView = () => new Promise(resolve => { resume = resolve; });
    const inFlight = chunk(await start(1), 0, Buffer.from("x")).then(res => res.status, err => err.response.status);
    await waitFor(() => resume, "Final chunk did not reach validation");
    const through = chat.lastId;
    try {
        assert.strictEqual((await clear()).data.through, through);
    } finally { resume(); }
    assert.deepStrictEqual(events, [["message-history-cleared", through]]);
    assert.strictEqual(await inFlight, 422);
    await assert.rejects(chunk(pending, 1, Buffer.from("b")), status(410));
    await assert.rejects(get(filePath(entry.file.id)), status(404));
    assert.deepStrictEqual((await history({latest: through})).messages, []);
    assert.deepStrictEqual(fs.readdirSync(chat.dir), []);
    assert.deepStrictEqual(fs.readdirSync(chat.root), ["current"]);
}

async function run() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "gs-message-test-"));
    let station;
    try {
        station = await fixture(root);
        const entry = await browserCheck(root, station);
        await uploadChecks(station);
        const photo = Buffer.from("profile snapshot");
        station.state.players.current.icon = "data:image/jpeg;base64," + photo.toString("base64");
        for (let i = 0; i < 100; i++) {
            await station.api.post("/message", {message: {user: {id: "tv"}, content: "Hello " + i, file: {id: "fake"}}});
            delete station.state.players.current.icon;
        }
        const page = await station.history();
        assert(page.hasEarlier && page.messages.length === 100);
        assert(page.messages.every((item, i) => item.content === "Hello " + i && !item.file));
        const icon = page.messages[0].user.icon;
        assert.match(icon, /^\/message-icon\/[a-f0-9]{40}$/);
        assert.strictEqual((await station.history({latest: page.messages[99].id})).messages, null);

        const incomplete = await station.start(2);
        await station.chunk(incomplete, 0, Buffer.from("a"));
        assert(fs.existsSync(station.chat.partial(incomplete)));
        // Simulate a crash after writing the binary but before committing its message.
        const orphan = station.chat.binary("c".repeat(32));
        fs.writeFileSync(orphan, "not committed");
        station.close();
        station = await fixture(root);
        assert(!fs.existsSync(station.chat.partial(incomplete)));
        assert(!fs.existsSync(orphan));
        await assert.rejects(station.chunk(incomplete, 1, Buffer.from("b")), status(410));
        assert.deepStrictEqual(await station.history(), page);
        assert((await station.get(icon)).data.equals(photo));
        const earlier = await station.history({before: page.messages[0].id});
        assert.strictEqual(earlier.hasEarlier, false);
        assert.strictEqual(earlier.messages.length, 2);
        assert.deepStrictEqual(earlier.messages[0], entry);
        assert((await station.get(filePath(entry.file.id))).data.equals(fs.readFileSync(path.join(root, entry.file.name))));
        await clearChecks(station, entry);
        await assert.rejects(station.get(icon), status(404));
        station.close();
        station = await fixture(root);
        assert.deepStrictEqual((await station.history()).messages, []);
        await assert.rejects(station.get(filePath(entry.file.id)), status(404));
    } finally {
        if (station) station.close();
        fs.removeSync(root);
    }
}
run().then(() => console.log("Persistent chat and attachment checks passed."), error => { console.error(error); process.exitCode = 1; });
