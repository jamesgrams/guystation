const fields = "name,alternative_names.name,platforms,game_type.type,parent_game,version_parent," +
    "cover.image_id,cover.width,cover.height,first_release_date,total_rating_count,summary";

function catalogTitle(title) {
    if (typeof title !== "string") return "";
    // Remove dump annotations while keeping subtitles and named editions.
    return title.trim().replace(/(?:\s*(?:\((?:USA|Europe|Japan|World|Rev\s+[\w.]+)\)|\[!\]))+$/i, "").trim()
        .replace(/^(.+),\s*(the|an|a)$/i, "$2 $1");
}

function platformFilter(platformIds) {
    if (!Array.isArray(platformIds)) return null;
    const platforms = Array.from(new Set(platformIds.filter(id => Number.isSafeInteger(id) && id > 0)));
    return platforms.length ? "platforms=(" + platforms.join(",") + ")" : null;
}

function gameSearchQuery(title, platformIds) {
    const search = catalogTitle(title).replace(/[\u0000-\u001f"\\]+/g, " ").replace(/\s+/g, " ").trim();
    const filter = platformFilter(platformIds);
    if (!search || !filter) return null;
    return 'fields ' + fields + '; search ' + JSON.stringify(search) +
        '; where ' + filter + '; limit 50;';
}

function words(title) {
    return typeof title === "string" ? title.replace(/[™®©]/g, "").normalize("NFKD").toLowerCase()
        .replace(/\p{M}/gu, "").replace(/['’‘.]/g, "").replace(/&/g, " and ").replace(/\+/g, " plus ")
        .replace(/[^\p{L}\p{N}]+/gu, " ").trim() : "";
}

function gameFallbackQuery(title, platformIds) {
    const platform = platformFilter(platformIds);
    const tokens = words(catalogTitle(title)).split(" ").filter(word =>
        /^[a-z0-9]{1,64}$/.test(word) && !/^(?:a|an|the|of|and|in|to|for|on|with)$/.test(word));
    const distinct = Array.from(new Set(tokens)).slice(0, 8);
    if (!platform || !distinct.some(word => word.length >= 3 && /[a-z]/.test(word))) return null;
    // Slugs can join words that appear separately in a library title.
    const filters = distinct.map(word => 'slug ~ *"' + word + '"*');
    return "fields " + fields + "; where " + [platform].concat(filters).join(" & ") +
        "; sort total_rating_count desc; limit 50;";
}

function compact(value) {
    return value.replace(/ /g, "");
}

function sameWords(a, b) {
    return a.split(" ").sort().join(" ") === b.split(" ").sort().join(" ");
}

function titleQuality(wanted, name, canUseBaseTitle) {
    const full = words(name);
    if (!full) return 0;
    if (compact(wanted) === compact(full)) return 4;
    const withoutArticle = value => value.replace(/^the /, "");
    if (compact(withoutArticle(wanted)) === compact(withoutArticle(full))) return 3;

    // Some catalog titles put the subtitle first, or place the year after the name.
    if (wanted.split(" ").length >= 3 && sameWords(wanted, full)) return 3;

    if (canUseBaseTitle) {
        // Short catalog labels often omit a publisher credit or spell out only the console.
        const unbranded = name.replace(/^[\p{L}\p{N} -]+?['’]s\s+/iu, "");
        if (wanted.includes(" ") && compact(wanted) === compact(words(unbranded))) return 3;
        if (wanted === full.replace(/ for (?:nintendo|sega|sony|microsoft) /, " ")) return 3;
        if (compact(wanted) === compact(full.replace(/ version(?= \d+$|$)/, ""))) return 3;
        // A catalog can identify a named pair by their names alone, without the possessive subtitle.
        const pair = /^(.+\s(?:and|&)\s.+)['’]s\s+([\p{L}]+(?:\s+[\p{L}]+)?)$/iu.exec(name);
        if (pair && !/\b[ivx]+\b/i.test(pair[2]) && compact(wanted) === compact(words(pair[1]))) return 1;
    }
    // Sports libraries sometimes omit the league from the name but keep the season.
    if (canUseBaseTitle && / \d{2,4}$/.test(wanted) &&
        wanted === full.replace(/ (?:nfl|nba|wnba|nhl|mlb|ncaa) (?=\d{2,4}$)/, " ")) return 2;
    const parts = name.split(/:\s+|\s+[-–—]\s+/);
    if (parts.length > 1 && wanted.includes(" ")) {
        // A named subtitle can identify a specific hack or expansion in its own right.
        if (compact(wanted) === compact(words(parts.slice(1).join(" ")))) return 2;
        // Matching the base of a mod, sequel or bundle would attribute it to the original.
        if (canUseBaseTitle && !/\b(?:\d+|[ivx]+)\b/i.test(parts.slice(1).join(" "))) {
            const base = withoutArticle(words(parts[0]));
            if (compact(withoutArticle(wanted)) === compact(base) ||
                (wanted.split(" ").length >= 3 && sameWords(withoutArticle(wanted), base))) return 1;
        }
    }
    return 0;
}

function compareRank(a, b) {
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) return a[i] - b[i];
    }
    return 0;
}

function preferredGamePlatform(system, rom) {
    if (system !== "gba" || typeof rom !== "string") return null;
    const extension = /\.(gb|gbc|gba)$/i.exec(rom);
    return extension ? {gb: 33, gbc: 22, gba: 24}[extension[1].toLowerCase()] : null;
}

function selectGameMatch(title, platformIds, candidates, preferredPlatform) {
    const wanted = words(catalogTitle(title));
    if (!wanted || !Array.isArray(platformIds) || !Array.isArray(candidates)) return null;
    let best = null;
    let bestRank;
    let tied = false;
    for (const game of candidates) {
        if (!game || !Number.isSafeInteger(game.id) || game.id <= 0 || !words(game.name) ||
            !Array.isArray(game.platforms) || !game.platforms.some(id => platformIds.includes(id))) continue;
        const type = game.game_type && game.game_type.type;
        const independent = !game.parent_game && !game.version_parent;
        const original = type === "Main Game" && independent;
        const fanWork = type === "Mod" || type === "Fork";
        const canUseBaseTitle = original || type === "Port" || type === "Remake" || type === "Remaster";
        const primary = titleQuality(wanted, game.name, canUseBaseTitle);
        let quality = primary;
        if (Array.isArray(game.alternative_names)) {
            for (const alias of game.alternative_names) {
                if (alias && typeof alias.name === "string") {
                    quality = Math.max(quality, titleQuality(wanted, alias.name, false));
                }
            }
        }
        if (!quality) continue;
        if (fanWork && game.parent_game && !primary) {
            // A mod can borrow its parent's title as an alias. Prefer the identified parent.
            const parent = candidates.find(candidate => candidate && candidate.id === game.parent_game);
            if (parent && Array.isArray(parent.platforms) && parent.platforms.some(id => platformIds.includes(id)) &&
                titleQuality(wanted, parent.name, true)) continue;
        }
        const cover = game.cover;
        const hasCover = cover && typeof cover.image_id === "string" && /^[\w-]+$/.test(cover.image_id) &&
            Number.isInteger(cover.width) && cover.width > 0 && Number.isInteger(cover.height) && cover.height > 0;
        const nativePlatform = platformIds.includes(preferredPlatform) && game.platforms.includes(preferredPlatform);
        const rank = [quality, Number(!fanWork), Number(nativePlatform), Number(original), Number(canUseBaseTitle), Number(independent),
            Number(primary === quality), Number(!!hasCover), Number(Number.isFinite(game.first_release_date)),
            Number.isFinite(game.total_rating_count) ? game.total_rating_count : 0, Number(!!game.summary)];
        const difference = best ? compareRank(rank, bestRank) : 1;
        if (difference > 0) {
            best = game;
            bestRank = rank;
            tied = false;
        } else if (difference === 0 && best.id !== game.id) {
            tied = true;
        }
    }
    return tied ? null : best;
}

module.exports = {gameSearchQuery, gameFallbackQuery, preferredGamePlatform, selectGameMatch};
