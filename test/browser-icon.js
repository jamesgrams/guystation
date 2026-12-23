const assert = require("assert");
const fs = require("fs");
const path = require("path");
const {browserIconOrigin, lookupBrowserIcon} = require("../src/lib/browser-icon");

const origin = "https://watch.pbs.org";
const fixture = name => fs.readFileSync(path.join(__dirname, "../assets/icons", name));
const png = fixture("favicon-32x32.png");

async function check() {
    assert.strictEqual(browserIconOrigin(origin + "/episode/42?session=private#player"), origin);
    for (const url of [undefined, "not a URL", "file:///video.mp4", "ftp://shows.example.com",
        "https://user:pass@pbs.org", "https://pbs.org:8080", "http://guystation.local", "http://localhost",
        "http://127.0.0.1", "http://192.168.1.1"]) {
        assert.ok(!browserIconOrigin(url), String(url));
    }

    function read(status, data, type = "image/png") {
        return async (url, options) => {
            assert.strictEqual(url, "https://t2.gstatic.com/faviconV2");
            assert.strictEqual(options.params.url, origin);
            assert.strictEqual(options.maxRedirects, 0);
            return {status, data, headers: {"content-type": type}};
        };
    }
    const icon = await lookupBrowserIcon(origin + "/private/path?account=test", read(200, png));
    assert.deepStrictEqual([icon.width, icon.height], [32, 32]);
    assert.deepStrictEqual(icon.image, png);
    assert.strictEqual(icon.extension, ".png");
    const jpeg = Buffer.from("ffd8ffe000040000ffc2000b080040006001011100ffd9", "hex");
    const photoIcon = await lookupBrowserIcon(origin, read(200, jpeg, "image/jpeg"));
    assert.deepStrictEqual([photoIcon.extension, photoIcon.width, photoIcon.height], [".jpg", 96, 64]);
    assert.deepStrictEqual(photoIcon.image, jpeg);
    await assert.rejects(lookupBrowserIcon(origin, read(200, png, "image/jpeg")));
    await assert.rejects(lookupBrowserIcon(origin, read(200, jpeg.slice(0, -2), "image/jpeg")));
    assert.ok(!await lookupBrowserIcon(origin, read(404, Buffer.alloc(0))));
    assert.ok(!await lookupBrowserIcon(origin, read(200, fixture("favicon-16x16.png"))));
    await assert.rejects(lookupBrowserIcon(origin, read(200, Buffer.from("Missing image"))));
    await assert.rejects(lookupBrowserIcon(origin, read(200, Buffer.from("<html>Unavailable</html>"), "text/html")));
}

check().catch(error => { console.error(error); process.exitCode = 1; });
