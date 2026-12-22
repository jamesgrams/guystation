const assert = require("assert");
const {streamingTitle} = require("../src/lib/media-title");

const uuid = "fa6973b9-e7cf-49fb-81a2-d4908e4bf694";
const primeId = "0HEE485YW6J6S52LRWIBUJJH7T";
const titles = [
    ["https://www.disneyplus.com/browse/entity-" + uuid, {type: "either"}],
    ["https://disneyplus.com/en-gb/series/bluey/1xy9TAOQ0M3r/", {type: "tv", title: "bluey"}],
    ["https://disneyplus.com/movies/cars/12345abcde", {type: "movie", title: "cars"}],
    ["https://www.primevideo.com/detail/" + primeId + "?ref=home", {type: "either"}],
    ["https://www.primevideo.com/detail/Some-Series/" + primeId, {type: "either"}],
    ["https://www.amazon.com/gp/video/detail/B000123456/ref=atv_dp", {type: "either"}],
    ["https://www.netflix.com/title/80057281", {type: "either"}],
    ["https://www.hulu.com/series/the-bear-" + uuid, {type: "tv", title: "the bear"}],
    ["https://www.hulu.com/movie/cars-" + uuid, {type: "movie", title: "cars"}],
    ["https://tv.apple.com/us/show/ted-lasso/umc.cmc.vtoh0mn0xn7t3c643xqonfzy", {type: "tv", title: "ted lasso"}],
    ["https://www.pbs.org/show/nova/", {type: "tv", title: "nova"}],
    ["https://pbskids.org/videos/curious-george", {type: "tv", title: "curious george"}],
    ["https://pbskids.org/videos/playlist/daniel-tigers-neighborhood-full-episodes/1385806",
        {type: "tv", title: "daniel tigers neighborhood"}]
];
for (const [url, expected] of titles) assert.deepStrictEqual(streamingTitle(url), expected, url);

for (const url of [
    undefined, "not a URL", "/videos/curious-george", "https://cars.com",
    "https://netflix.com", "https://netflix.com/search?q=Cars", "https://netflix.com/browse/genre/123",
    "https://disneyplus.com/browse/brand-" + uuid, "https://disneyplus.com/browse/entity-bogus",
    "https://disneyplus.com/movies/foo%2fbar/12345abcde",
    "https://www.primevideo.com/storefront", "https://amazon.com/dp/B000123456",
    "https://www.pbs.org/video/nova-trailer", "https://pbskids.org/videos/", "https://pbskids.org/videos/live-tv",
    "https://pbskids.org/videos/search?q=Bluey", "https://pbskids.org/videos/playlist/winter-break/123",
    "https://watch.spectrum.net/livetv", "https://example.com/?go=https://netflix.com/title/80057281",
    "https://netflix.com.example.com/title/80057281", "https://netflix.com@other.example/title/80057281",
    "ftp://netflix.com/title/80057281", "https://netflix.com:8123/title/80057281",
    "https://youtube.com/results?search_query=bluey"
]) assert.strictEqual(streamingTitle(url), null, String(url));
