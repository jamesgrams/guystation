const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const context = vm.createContext({Math: {floor: Math.floor, random: () => 0}});
vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets/screensaver-library.js"), "utf8"), context);
const library = systems => JSON.parse(JSON.stringify(context.screensaverLibrary(systems)));
const art = url => ({cover: {url}});
const shots = files => ({currentSave: "A&B", saves: {
    "A&B": {screenshots: files}, other: {screenshots: ["unused.png"]}
}});
const cover = "/systems/nes/games/Bird%20Watch/cover.jpg?image=abc";
const systems = {
    recent: {games: {Copy: art("/assets/recent.png")}},
    steam: {games: {"42": {...art("/steam/art/42"), title: "Steam Game"}}},
    nes: {games: {
        "Bird Watch": art(cover),
        "Game #1": {isFolder: true, games: {
            "Café?": shots(["readme.txt", "../bad.png", "play #2.JPG", "next.png"])
        }},
        Empty: {}, Missing: null, Invalid: shots(["..", "x/y.png"])
    }},
    media: {games: {
        Poster: art("/systems/media/previews/film.jpg"),
        Site: {...art("/systems/media/previews/favicon.png"), favicon: true},
        List: {isPlaylist: true, games: {Track: art("/assets/track.jpg")}}
    }}
};
const before = JSON.stringify(systems);
const frames = library(systems);
assert.strictEqual(JSON.stringify(systems), before);
assert.strictEqual(frames.length, 4);
assert.deepStrictEqual(frames[0], {title: "Café?", screenshot: true,
    src: "/systems/nes/games/Game%20%231/Caf%C3%A9%3F/saves/A%26B/screenshots/play%20%232.JPG"});
assert.deepStrictEqual(frames[1], {title: "Steam Game", screenshot: false, src: "/steam/art/42"});
assert(frames.some(frame => frame.src === cover));
assert(frames.some(frame => frame.title === "Poster"));
assert.deepStrictEqual(library(null), []);
for (const url of ["//example.org/photo.png", "https://example.org/cover.jpg", "/system/restart",
    "/assets/../cover.png", "/systems/%2E./cover.png", "/systems/a\\..\\cover.png", "data:image/png,abc"]) {
    assert.deepStrictEqual(library({nes: {games: {Untrusted: art(url)}}}), []);
}
assert.strictEqual(library({nes: {games: {First: art(cover), Second: art(cover)}}}).length, 1);

// With many titles and screenshots, keep both kinds in rotation without
// enumerating the screenshot files in each save.
const games = {};
const many = ["first.png"];
Object.defineProperty(many, 1, {get() { throw new Error("Read past the chosen screenshot"); }});
for (let i = 0; i < 120; i++) games[i] = {...art("/assets/" + i + ".png"), ...shots(many)};
const sample = library({gba: {games}});
assert.strictEqual(sample.length, 48);
assert.strictEqual(sample.filter(frame => frame.screenshot).length, 16);
assert.strictEqual(new Set(sample.map(frame => frame.src)).size, 48);
console.log("Screensaver library checks passed");
