const assert = require("assert");
const {lookupTmdb} = require("../src/lib/tmdb");

const poster = Buffer.from("ffd8ffe000040000ffc2000b0802ee01f401011100ffd9", "hex");
const movie = {id: 1, title: "Cars", release_date: "2006-06-09", poster_path: "/poster.jpg", overview: "On the road."};
const series = {id: 2, name: "Cars", first_air_date: "1989-01-31", poster_path: "/show.jpg"};
const readToken = "test-token";

function client(moviePages = [[]], showPages = [[]], image = poster, expectedQuery = "Cars") {
    const calls = [];
    return {calls, async get(url, options) {
        calls.push(url);
        assert.strictEqual(options.maxRedirects, 0);
        assert.ok(options.timeout > 0 && options.maxContentLength > 0);
        if (url.startsWith("https://image.tmdb.org/t/p/w500/")) {
            assert.strictEqual(options.headers, undefined);
            assert.strictEqual(options.responseType, "arraybuffer");
            return {data: image};
        }
        const tv = url === "https://api.themoviedb.org/3/search/tv";
        assert.ok(tv || url === "https://api.themoviedb.org/3/search/movie");
        assert.strictEqual(options.headers.Authorization, "Bearer " + readToken);
        assert.strictEqual(options.params.query, expectedQuery);
        const pages = tv ? showPages : moviePages;
        return {data: {total_pages: pages.length, results: pages[options.params.page - 1] || []}};
    }};
}

(async () => {
    const either = {title: "Cars", type: "either"};
    const film = {title: "Cars", type: "movie"};
    const remake = Object.assign({}, movie, {id: 3, release_date: "2023-01-01"});
    const fuzzy = Object.assign({}, movie, {id: 4, title: "Cars 2"});

    const hit = await lookupTmdb(either, readToken, client([[fuzzy, movie]]));
    assert.deepStrictEqual(hit, {id: 1, type: "movie", name: "Cars", summary: "On the road.",
        releaseDate: Date.UTC(2006, 5, 9) / 1000, width: 500, height: 750, poster});
    const original = Object.assign({}, series, {original_name: "Cars", name: "Autos"});
    assert.strictEqual((await lookupTmdb(either, readToken, client([], [[original]]))).name, "Autos");

    for (const [slug, name] of [
        ["daniel tigers neighborhood", "Daniel Tiger’s Neighborhood"],
        ["pinkalicious and peterrific", "Pinkalicious & Peterrific"],
        ["spider man across the spider verse", "Spider-Man: Across the Spider–Verse"]
    ]) {
        const candidate = {title: slug, type: "tv"};
        const show = Object.assign({}, series, {name});
        const renamed = Object.assign({}, show, {id: 29, name: slug});
        const sequel = Object.assign({}, show, {id: 30, name: name + " Returns"});
        assert.strictEqual((await lookupTmdb(candidate, readToken, client([], [[show, sequel]], poster, slug))).name, name);
        assert.strictEqual(await lookupTmdb(candidate, readToken, client([], [[show, renamed]], poster, slug)), null);
        assert.strictEqual(await lookupTmdb(candidate, readToken, client([], [[sequel]], poster, slug)), null);
    }

    assert.strictEqual(await lookupTmdb(either, readToken, client([[fuzzy]])), null);
    // Media compares same-name films and series by the same evidence.
    assert.strictEqual((await lookupTmdb(either, readToken, client([[movie]], [[series]]))).id, movie.id);
    const watchedSeries = {...series, vote_count: 30};
    assert.strictEqual((await lookupTmdb(either, readToken, client([[movie]], [[watchedSeries]]))).id, series.id);
    assert.strictEqual(await lookupTmdb(either, readToken, client([[{...movie, overview: ""}]], [[series]])), null);
    const browser = {...either, preferSeries: true};
    const sharedTitle = client([[movie, remake]], [[series]]);
    assert.strictEqual((await lookupTmdb(browser, readToken, sharedTitle)).id, series.id);
    assert.ok(!sharedTitle.calls.includes("https://api.themoviedb.org/3/search/movie"));
    assert.strictEqual((await lookupTmdb(browser, readToken, client([[movie]]))).id, movie.id);
    assert.strictEqual(await lookupTmdb(browser, readToken, client([[movie]], [[series, {...series, id: 5}]])), null);
    const placeholder = {id: 5, name: "Cars", first_air_date: "", poster_path: null};
    for (const pages of [[[placeholder], [series]], [[series], [placeholder]]]) {
        assert.strictEqual((await lookupTmdb(browser, readToken, client([[movie]], pages))).id, series.id);
        assert.strictEqual((await lookupTmdb(either, readToken, client([], pages))).id, series.id);
    }
    for (const competitor of [{...placeholder, first_air_date: "2025-01-01"}, {...placeholder, poster_path: "/other.jpg"}]) {
        assert.strictEqual((await lookupTmdb(browser, readToken, client([[movie]], [[series, competitor]]))).id, series.id);
    }
    const sparseShows = client([[movie]], [[placeholder, {...placeholder, id: 6}]]);
    assert.strictEqual(await lookupTmdb(browser, readToken, sparseShows), null);
    assert.ok(!sparseShows.calls.includes("https://api.themoviedb.org/3/search/movie"));
    assert.strictEqual(await lookupTmdb(browser, readToken, client([[movie, remake]])), null);
    assert.strictEqual((await lookupTmdb({...film, preferSeries: true}, readToken, client([[movie]], [[series]]))).id, movie.id);
    assert.strictEqual(await lookupTmdb(film, readToken, client([[movie], [remake]])), null);
    const paginated = client([[fuzzy], [], [movie], [{...remake, vote_count: 999}]]);
    assert.strictEqual((await lookupTmdb(film, readToken, paginated)).id, movie.id);
    assert.strictEqual(paginated.calls.filter(url => url.endsWith("/search/movie")).length, 3);
    assert.strictEqual((await lookupTmdb(film, readToken, client([[movie], [movie]]))).id, 1);
    const withYear = await lookupTmdb({title: "Cars (2006)", type: "either"}, readToken,
        client([[movie, remake]], [[series]]));
    assert.strictEqual(withYear.id, 1);
    const wrongYear = Object.assign({}, film, {year: 2022});
    assert.strictEqual(await lookupTmdb(wrongYear, readToken, client([[movie, remake]])), null);

    // Compare evidence on both page orders to rule out an accidental first-result win.
    for (const [strong, weak] of [
        [{poster_path: "/valid.jpg", release_date: ""}, {poster_path: null, vote_count: 100}],
        [{vote_count: 0}, {release_date: "", vote_count: 100}],
        [{vote_count: 30, overview: "", popularity: 1}, {vote_count: 2, popularity: 100}],
        [{overview: "Synopsis", popularity: 1}, {overview: "", popularity: 100}],
        [{popularity: 8}, {popularity: 2}]
    ]) {
        const better = {...movie, ...strong};
        const other = {...remake, ...weak};
        for (const pages of [[[better], [other]], [[other], [better]]]) {
            assert.strictEqual((await lookupTmdb(film, readToken, client(pages))).id, better.id);
        }
    }

    const bears = {title: "Berenstain Bears", type: "either", preferSeries: true};
    const older = {...series, id: 70, name: "The Berenstain Bears", vote_count: 44};
    const newer = {...older, id: 71, vote_count: 18, popularity: 10};
    const looseMovie = {...movie, title: "The Berenstain Bears", vote_count: 200};
    const exactMovie = {...looseMovie, title: bears.title};
    const sequel = {...looseMovie, title: "Berenstain Bears Returns", vote_count: 500};
    const bearClient = movies => client([movies], [[newer], [older]], poster, bears.title);
    assert.strictEqual((await lookupTmdb(bears, readToken, bearClient([looseMovie, sequel]))).id, older.id);
    assert.strictEqual((await lookupTmdb(bears, readToken, bearClient([exactMovie]))).id, exactMovie.id);

    for (const path of ["//external.example/poster.jpg", "/../x.jpg", "/poster.svg", null]) {
        const http = client([[Object.assign({}, movie, {poster_path: path})]]);
        assert.strictEqual(await lookupTmdb(film, readToken, http), null);
        assert.strictEqual(http.calls.length, 1);
    }
    const unused = client();
    assert.strictEqual(await lookupTmdb(film, "", unused), null);
    assert.strictEqual(await lookupTmdb({title: "?!", type: "movie"}, readToken, unused), null);
    assert.strictEqual(await lookupTmdb({title: "Cars (2006)", year: 2023, type: "movie"}, readToken, unused), null);
    assert.deepStrictEqual(unused.calls, []);
    await assert.rejects(lookupTmdb(film, readToken, client([[movie]], [], Buffer.from("incomplete"))), /Invalid TMDB poster/);
    await assert.rejects(lookupTmdb(film, readToken, {get() { throw Error(readToken); }}), /^Error: TMDB title search unavailable$/);
})().catch(error => { console.error(error); process.exitCode = 1; });
