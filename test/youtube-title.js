const assert = require("assert");
const {youtubeTitle, verifyYoutubeTitle} = require("../src/lib/media-title");

const id = "-eYxeRJCYMY";
const candidate = {type: "either", youtubeId: id};
assert.deepStrictEqual(youtubeTitle("https://www.youtube.com/watch?v=" + id + "&t=70"), candidate);
assert.deepStrictEqual(youtubeTitle("https://youtu.be/" + id + "?si=tracking"), candidate);
assert.deepStrictEqual(youtubeTitle("https://www.youtube-nocookie.com/embed/" + id + "/"), candidate);
for (const suffix of ["AbcdEF12-_X", "33x_CdgDqsdfgA465LDxdg"]) {
    assert.deepStrictEqual(youtubeTitle("https://m.youtube.com/playlist?list=EL" + suffix), {type: "tv"});
}
assert.deepStrictEqual(youtubeTitle("https://www.youtube.com/results?search_query=Peppa+Pig"),
    {type: "either", title: "Peppa Pig"});
assert.deepStrictEqual(youtubeTitle("https://m.youtube.com/results/?sp=filter&search_query=%20Chip%20%26%20Dale%20"),
    {type: "either", title: "Chip & Dale"});
for (const url of [
    "https://www.youtube.com/results", "https://youtube.com/results?search_query=++",
    "https://youtube.com/results?search_query=Cars&search_query=Up", "https://youtube.com/@YouTubeMovies",
    "https://youtube.com.example.test/results?search_query=Cars", "https://youtube.com/feed?search_query=Cars",
    "https://www.youtube.com/playlist?list=PL01234567890", "https://www.youtube.com/playlist?list=EL123",
    "https://www.youtube.com/watch?v=one&v=" + id, "https://www.youtube.com/shorts/" + id,
    "https://youtube.com.example.test/watch?v=" + id, "http://example.com@youtube.com/watch?v=" + id,
    "https://youtube.com:3000/watch?v=" + id, "https://youtu.be/" + id + "/clips", "not a URL"
]) assert.strictEqual(youtubeTitle(url), null);

async function checkStorefront() {
    const canonical = "https://play.google.com/store/movies/details/Star_Wars_The_Force_Awakens?hl=en_US&amp;id=" + id;
    const link = '<link rel="canonical" href="' + canonical + '">';
    const head = child => "<!doctype html><html><head>" + child + "</head><body></body></html>";
    const verify = (html, status = 200) => verifyYoutubeTitle(id, async (url, options) => {
        assert.strictEqual(url, "https://play.google.com/store/movies/details");
        assert.deepStrictEqual(options.params, {id});
        assert.strictEqual(options.maxRedirects, 0);
        assert.ok(options.maxContentLength > 0 && options.timeout > 0);
        return {status, data: html};
    });
    assert.deepStrictEqual(await verify(head(link)), {type: "movie", title: "Star Wars The Force Awakens"});
    for (const other of [
        "https://consent.google.com/",
        "https://play.google.com/store/movies",
        canonical.replace("play.google.com", "example.test"),
        canonical.replace("/movies/details/", "/apps/details/"),
        canonical.replace(id, "dQw4w9WgXcQ"),
        canonical + "&amp;id=" + id
    ]) assert.strictEqual(await verify(head(link.replace(canonical, other))), null);
    assert.strictEqual(await verify(head("<script>" + link + "</script><!-- " + link + " -->")), null);
    assert.strictEqual(await verify(head(link), 404), null);
    assert.strictEqual(await verifyYoutubeTitle("invalid", () => { throw Error("unexpected request"); }), null);
}

checkStorefront().catch(error => { console.error(error); process.exitCode = 1; });
