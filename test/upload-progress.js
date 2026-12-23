const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const asset = name => fs.readFileSync(path.join(__dirname, "../assets", name), "utf8");
const listeners = new Map();
vm.runInNewContext(asset("sw.js"), {
    self: {addEventListener: (name, handler) => listeners.set(name, handler)}, URL,
    fetch: () => assert.fail("The service worker must let the browser send the upload directly")
});
for (const method of ["POST", "PUT"]) {
    const request = {method, url: "http://station.test:8080/game",
        headers: {get: () => "multipart/form-data; boundary=fixture"}};
    if (listeners.has("fetch")) listeners.get("fetch")({request, respondWith: () => assert.fail("Upload intercepted")});
}

let xhr;
class XMLHttpRequest {
    constructor() { xhr = this; this.upload = {}; }
    open(method, url) {
        assert.strictEqual(method, "POST");
        assert.strictEqual(url, "http://station.test:8080/game");
    }
    send(data) { this.data = data; }
    finish(status) {
        this.status = status;
        this.readyState = 4;
        this.onreadystatechange();
    }
}
const client = vm.createContext({
    XMLHttpRequest, FormData: class extends Map { append(key, value) { this.set(key, value); } },
    systemsDictHash: "", socket: null, sambaUrl: null, window: {location: new URL("http://station.test")}
});
const source = asset("index.js");
for (const name of ["makeRequest", "addGame"]) {
    vm.runInContext(source.match(new RegExp("^function " + name + "\\([^]*?^\\}", "m"))[0], client);
}

const fill = new Map();
const button = {
    textContent: "Add Game", classList: new Set(),
    style: {setProperty: (key, value) => fill.set(key, value), removeProperty: key => fill.delete(key)}
};
button.classList.remove = button.classList.delete;
const file = {name: "Sample.rom", size: 1000};
for (const status of [500, 200]) {
    let result;
    client.standardSuccess = () => { result = "added"; };
    client.standardFailure = () => { result = "failed"; };
    client.addGame("nes", "Sample", file, [], false, false, [], button);
    assert.strictEqual(xhr.data.get("file"), file);
    assert(button.classList.has("uploading"));
    function progress(loaded, total, expected) {
        xhr.upload.onprogress({loaded, total, lengthComputable: total > 0});
        assert.strictEqual(fill.get("--upload-progress"), expected);
        assert(button.textContent.includes(expected));
    }
    progress(400, 2000, "20%"); // A supplied total includes multipart framing.
    progress(650, 0, "65%"); // Only the file size is available.
    progress(1060, 0, "99%"); // Multipart headers can carry loaded past the file size.
    if (status === 200) {
        xhr.upload.onload();
        assert.strictEqual(fill.get("--upload-progress"), "100%");
        assert.strictEqual(button.textContent, "Processing…");
    }
    xhr.finish(status);
    assert.strictEqual(result, status === 200 ? "added" : "failed");
    assert.strictEqual(button.textContent, "Add Game");
    assert(!button.classList.has("uploading"));
    assert(!fill.has("--upload-progress"));
}
