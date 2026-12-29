// Use the menu's existing catalog. Leave image loading to the visible frames.
function screensaverLibrary(systems) {
    var covers = new Map(), shots = [];
    function safeCover(url) {
        if( typeof url !== "string" ) return false;
        if( /^\/steam\/art\/\d+$/.test(url) ) return true;
        return /^\/(?:systems|assets)\/[^?#\\]+\.(?:png|jpe?g|webp|avif)(?:\?[^#]*)?$/i.test(url) &&
            !/\/(?:\.|%2e){1,2}\/|%(?:2f|5c)|[\x00-\x1f]/i.test(url);
    }
    function validName(name) {
        return typeof name === "string" && name && name !== "." && name !== ".." && !/[\/\\\x00-\x1f]/.test(name);
    }
    function collect(games, path) {
        for( var [name, entry] of Object.entries(games || {}) ) {
            if( !entry || entry.isPlaylist || !validName(name) ) continue;
            if( entry.isFolder ) {
                collect(entry.games, path.concat(name));
                continue;
            }
            var title = entry.title || entry.game || name;
            var cover = entry.cover && entry.cover.url;
            if( !entry.favicon && safeCover(cover) ) covers.set(cover, {title, src: cover, screenshot: false});

            // Some saves have thousands of screenshots. Sample one per game
            // without building URLs for every file or reading the rendered menu.
            var save = entry.currentSave;
            var current = validName(save) && entry.saves && entry.saves[save];
            var files = current && current.screenshots;
            if( !Array.isArray(files) || !files.length ) continue;
            var start = Math.floor(Math.random() * files.length);
            for( var i = 0; i < files.length; i++ ) {
                var file = files[(start + i) % files.length];
                if( !validName(file) || !/\.(?:png|jpe?g|webp|avif)$/i.test(file) ) continue;
                var owner = validName(entry.saveOwner) ? ["guystation-players", entry.saveOwner] : [];
                var parts = path.concat(name, owner, "saves", save, "screenshots", file);
                shots.push({title, src: "/" + parts.map(encodeURIComponent).join("/"), screenshot: true});
                break;
            }
        }
    }
    for( var [system, shelf] of Object.entries(systems || {}) ) {
        if( shelf && system !== "recent" && validName(system) ) collect(shelf.games, ["systems", system, "games"]);
    }

    // Mix a screenshot into every three frames while both kinds are available.
    var art = Array.from(covers.values()), frames = [];
    var offset = Math.floor(Math.random() * 3);
    while( frames.length < 48 && (art.length || shots.length) ) {
        var pool = !art.length || (shots.length && frames.length % 3 === offset) ? shots : art;
        var index = Math.floor(Math.random() * pool.length);
        frames.push(pool[index]);
        pool[index] = pool[pool.length - 1];
        pool.pop();
    }
    return frames;
}
