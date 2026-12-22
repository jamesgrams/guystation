const assert = require("assert");
const {gameSearchQuery, gameFallbackQuery, preferredGamePlatform, selectGameMatch} = require("../src/lib/igdb");

const title = "New Super Mario Bros. Wii";
const official = {id: 2178, name: title, platforms: [5], game_type: {type: "Main Game"},
    cover: {image_id: "co21tj", width: 550, height: 800}, first_release_date: 1257984000,
    total_rating_count: 356, summary: "A side-scrolling platform game."};
const mod = Object.assign({}, official, {id: 394010, name: title + ": New Horizons",
    game_type: {type: "Mod"}, parent_game: 2178, total_rating_count: 1000});
const sequel = Object.assign({}, official, {id: 3, name: title + " 2", total_rating_count: 1000});
const wrongPlatform = Object.assign({}, official, {id: 4, platforms: [7], total_rating_count: 1000});
const lookup = (query, candidates) => selectGameMatch(query, [5], candidates);

assert.strictEqual(lookup(title, [mod, sequel, wrongPlatform, official]), official);
assert.strictEqual(lookup(title, [mod, sequel, wrongPlatform]), null);
assert.strictEqual(lookup(mod.name, [official, mod]), mod);
assert.strictEqual(lookup("New Horizons", [official, mod]), mod);
assert.strictEqual(lookup(title, [Object.assign({}, mod, {name: title}), official]), official);
assert.strictEqual(lookup(title, [Object.assign({}, mod, {alternative_names: [{name: title}]}), official]), official);
assert.strictEqual(lookup("New Super Mario Bros Wii (USA) (Rev 1) [!]", [official]), official);

const localTitle = Object.assign({}, official, {name: "Different title", alternative_names: [{name: "Pokémon & Friends"}]});
assert.strictEqual(lookup("Pokemon and Friends", [localTitle]), localTitle);
const subtitle = Object.assign({}, official, {name: "LEGO Star Wars: The Video Game"});
assert.strictEqual(lookup("Lego Star Wars", [subtitle]), subtitle);
const sequelSubtitle = Object.assign({}, subtitle, {name: "LEGO Star Wars: The Video Game II"});
assert.strictEqual(lookup("Lego Star Wars", [sequelSubtitle]), null);
const exactExpansion = Object.assign({}, official, {id: 44, name: "An Adventure",
    game_type: {type: "Expansion"}, parent_game: 123});
assert.strictEqual(lookup("An Adventure", [exactExpansion, Object.assign({}, official, {name: "An Adventure 2"})]), exactExpansion);
const reordered = Object.assign({}, official, {name: "2006 FIFA World Cup"});
assert.strictEqual(lookup("FIFA World Cup 2006", [reordered]), reordered);
const versioned = Object.assign({}, official, {name: "Pokémon FireRed Version"});
assert.strictEqual(lookup("Pokemon Fire Red", [versioned]), versioned);
const season = Object.assign({}, official, {name: "Madden NFL 10", game_type: {type: "Port"}});
assert.strictEqual(lookup("Madden 10", [season]), season);
assert.strictEqual(lookup("Madden 09", [season]), null);
const baseball = Object.assign({}, official, {name: "Backyard Baseball '10"});
assert.strictEqual(lookup("Backyard Baseball", [baseball]), null);
const spinoff = Object.assign({}, mod, {name: "Scarlet Story", alternative_names: [{name: "Pokémon Fire Red"}]});
assert.strictEqual(lookup("Pokémon Fire Red", [spinoff, versioned]), versioned);
assert.strictEqual(lookup("Scarlet Story", [versioned, spinoff]), spinoff);
for (const [label, name] of [["Super Smash Bros. 3DS", "Super Smash Bros. for Nintendo 3DS"],
    ["Treasure Planet", "Disney's Treasure Planet"], ["Barbie Secret Agent", "Secret Agent Barbie: Royal Jewels Mission"],
    ["Pokémon White 2", "Pokémon White Version 2"], ["Putt Putt & Fatty Bear", "Putt-Putt and Fatty Bear's Activity Pack"]]) {
    const named = Object.assign({}, official, {name});
    assert.strictEqual(lookup(label, [named]), named);
}
assert.strictEqual(lookup("Pokémon White", [Object.assign({}, official, {name: "Pokémon White Version 2"})]), null);

const handheld = [33, 22, 24];
const colorPort = Object.assign({}, official, {id: 11, name: "Monsters, Inc.", platforms: [22], game_type: {type: "Port"}});
const advancePort = Object.assign({}, colorPort, {id: 12, platforms: [24]});
for (const [file, platform] of [["Monsters.GBA", 24], ["Monsters.gbC", 22], ["Monsters.gb", 33],
    ["Archive.gba.zip", null], ["unknown", null], [null, null]]) {
    assert.strictEqual(preferredGamePlatform("gba", file), platform);
}
assert.strictEqual(preferredGamePlatform("dos", "File.gba"), null);
assert.strictEqual(selectGameMatch("Monsters Inc.", handheld, [colorPort, advancePort], 24), advancePort);
assert.strictEqual(selectGameMatch("Monsters Inc.", handheld, [colorPort, advancePort]), null);

for (const weaker of [{cover: {image_id: "broken"}, total_rating_count: 999},
    {first_release_date: undefined}, {total_rating_count: 2}, {summary: ""}]) {
    assert.strictEqual(lookup(title, [Object.assign({}, official, weaker, {id: 7}), official]), official);
}
assert.strictEqual(lookup(title, [official, Object.assign({}, official, {id: 7})]), null);
assert.strictEqual(lookup(title, [null, {}, Object.assign({}, official, {platforms: undefined})]), null);

const query = gameSearchQuery(title + " (USA)", [5, 5, -1, "7", 8]);
assert(query.includes('search "' + title + '"'));
assert(query.includes("where platforms=(5,8); limit 50;"));
for (const field of ["game_type.type", "alternative_names.name", "cover.image_id", "cover.width", "cover.height"]) {
    assert(query.includes(field));
}
const quoted = gameSearchQuery('Game"; limit 1; search "\\Name', [5]);
assert.strictEqual(quoted.split('"').length, 3);
assert.strictEqual(gameSearchQuery("", [5]), null);
assert.strictEqual(gameSearchQuery(title, []), null);
assert.strictEqual(gameSearchQuery(title, ["5); limit 500;"]), null);

const fallback = gameFallbackQuery("The Pokémon - Leaf Green and Green (USA)", [24, 24, 22, "7"]);
assert(fallback.includes('where platforms=(24,22) & slug ~ *"pokemon"* & slug ~ *"leaf"* & slug ~ *"green"*;'));
assert(fallback.endsWith("limit 50;"));
assert.strictEqual((gameFallbackQuery("one two three four five six seven eight nine ten", [5]).match(/slug ~/g) || []).length, 8);
for (const label of [null, "The", "ゲーム", "1", "a".repeat(65)]) {
    assert.strictEqual(gameFallbackQuery(label, [5]), null);
}
assert.strictEqual(gameFallbackQuery(title, ["5); limit 500;"]), null);
console.log("IGDB game matching passed");
