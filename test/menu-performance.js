const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const document = {addEventListener() {}};
const client = vm.createContext({
    window: {addEventListener() {}, localStorage: {}, location: new URL("https://station.example.test/")},
    navigator: {userAgent: ""}, document, URL,
    Element: class {}, CharacterData: class {}, DocumentType: class {}
});
vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets/index.js"), "utf8"), client);

for( const [title, query] of [["Pokémon", "POKEMON"], ["Café Racer", "Cafe-Racer"], ["Super Mario Bros. 3", "supermariobros3"]] ) {
    assert.strictEqual(client.normalizeSearchTerm(title), client.normalizeSearchTerm(query));
}

// The clock displays minutes. A late callback must still align the next tick to the minute.
const time = {};
document.getElementById = id => { assert.strictEqual(id, "time"); return time; };
client.Date = class extends Date { constructor() { super(2026, 0, 1, 13, 2, 52, 825); } };
let delay;
client.setTimeout = (callback, ms) => { delay = ms; };
client.startTime();
assert.strictEqual(time.textContent, "1:02 PM - 1/1/2026");
assert.strictEqual(delay, 7175);

function row(game, parents = [], source) {
    const attrs = {"data-game": encodeURIComponent(game), "data-parents": client.parentsArrayToString(parents)};
    if( source ) attrs["data-source-system"] = source;
    return {getAttribute: key => attrs[key], hasAttribute: key => key in attrs};
}

const title = "Fish & Chips";
const parents = ["Outer #1", "Nested + 2"];
const game = {game: title, currentSave: "empty", saves: {empty: {}, full: {screenshots: ["one.png"]}}};
const folder = (game, games) => ({game, games, isFolder: true});
const nested = folder(parents[1], {[title]: game});
const outer = folder(parents[0], {[parents[1]]: nested});
const catalog = {[parents[0]]: outer, Mix: {isPlaylist: true, games: {[title]: game}}};
client.systemsDict = {snes: {games: catalog}};
const shortcut = row(title, parents, "snes");

// Reading a menu button's availability should never need the rendered save labels.
assert.strictEqual(client.hasMenuScreenshots("snes", shortcut), false);
assert.strictEqual(client.hasMenuScreenshots("snes", row(parents[0])), false);
game.currentSave = "full";
assert.strictEqual(client.hasMenuScreenshots("snes", shortcut), true);
assert.strictEqual(client.hasMenuScreenshots("snes", row("Mix")), false);
Object.defineProperty(outer.games, "later", {
    enumerable: true, configurable: true,
    get() { throw new Error("The first screenshot should end the search"); }
});
assert.strictEqual(client.hasMenuScreenshots("snes", row(parents[0])), true);
delete outer.games.later;

let folderQueries = 0;
function shelf(system, selection) {
    return {
        getAttribute: () => system,
        hasAttribute: key => key === "data-is-recent" && system === "recent",
        querySelector: () => selection,
        querySelectorAll(selector) {
            assert.strictEqual(selector, ".game.children-showing");
            folderQueries++;
            // A nested folder stays expanded while its parent is collapsed.
            return [row(parents[1], [parents[0]])];
        }
    };
}
const recent = shelf("recent", shortcut);
const snes = shelf("snes", row(parents[0]));
document.querySelectorAll = () => [recent, snes, shelf("snes", row(parents[0]))];
document.querySelector = selector => {
    assert.strictEqual(selector, ".system.selected", "Navigation should not scan the document for every folder");
    return recent;
};
const snapshot = (...args) => JSON.parse(JSON.stringify(client.generateStartSystem(...args)));
const start = snapshot();
assert.strictEqual(folderQueries, 1, "Classic duplicates should share the first copy's folder state");
assert.deepStrictEqual(start.openFolders, {snes: [{game: parents[1], parents: [parents[0]]}]});
assert.deepStrictEqual(start.games.recent, {game: title, parents: client.parentsArrayToString(parents), sourceSystem: "snes"});

// A rename still has to reconcile the new catalog with the old folder identifiers.
client.systemsDict.snes.games = {Renamed: folder("Renamed", outer.games)};
document.querySelector = selector => {
    if( selector === ".system.selected" ) return snes;
    assert(selector.includes(encodeURIComponent(parents[0])));
    return {classList: {contains: key => key === "children-showing"}};
};
const edited = snapshot("snes", "snes", parents[0], "Renamed", [], []);
assert.deepStrictEqual(edited.openFolders.snes, [{game: "Renamed", parents: []}, {game: parents[1], parents: ["Renamed"]}]);
assert.strictEqual(edited.games.snes.game, "Renamed");
assert.strictEqual(edited.games.recent, undefined);
console.log("Menu navigation performance checks passed");
