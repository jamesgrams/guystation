"use strict";

const assert = require("assert");
const {execFileSync} = require("child_process");
const {once} = require("events");
const fs = require("fs-extra");
const https = require("https");
const os = require("os");
const path = require("path");
const {pairPower, controlPower} = require("../src/lib/samsung-power");

async function run() {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gs-frame-test-"));
    const ip = "192.168.1.45", token = "test-ip-key";
    const original = https.request, calls = [];
    let tv, response;
    try {
        // A disposable, self-signed HTTPS endpoint like the local TV service.
        execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
            "-subj", "/CN=Frame Test", "-keyout", "key.pem", "-out", "cert.pem"], {cwd: dir, stdio: "ignore"});
        tv = https.createServer({
            key: fs.readFileSync(path.join(dir, "key.pem")), cert: fs.readFileSync(path.join(dir, "cert.pem"))
        }, (req, res) => {
            assert.strictEqual(req.method, "POST");
            assert.strictEqual(req.url, "/");
            assert.strictEqual(req.headers["content-type"], "application/json");
            assert.strictEqual(req.headers.accept, "application/json");
            let body = "";
            req.on("data", chunk => { body += chunk; });
            req.on("end", () => {
                calls.push(JSON.parse(body));
                if( response === null ) return req.socket.destroy();
                res.end(typeof response === "string" ? response : JSON.stringify({jsonrpc: "2.0", id: 1, ...response}));
            });
        });
        tv.listen(0, "127.0.0.1");
        await once(tv, "listening");
        https.request = (options, callback) => {
            assert.strictEqual(options.host, ip);
            assert.strictEqual(options.port, 1516);
            return original({...options, host: "127.0.0.1", port: tv.address().port}, callback);
        };
        response = {result: {AccessToken: token}};
        assert.strictEqual(await pairPower(ip), token);
        assert.deepStrictEqual(calls.pop(), {jsonrpc: "2.0", id: 1, method: "createAccessToken"});
        for( const power of [undefined, "powerOff", "powerOn"] ) {
            response = {result: {power: power || "powerOn"}};
            assert.strictEqual(await controlPower(ip, token, power), response.result.power);
            const params = {AccessToken: token};
            if( power ) params.power = power;
            assert.deepStrictEqual(calls.pop(), {jsonrpc: "2.0", id: 1, method: "powerControl", params});
        }
        await assert.rejects(controlPower(ip, "", "powerOff"), /Pair Power/);
        await assert.rejects(controlPower(ip, token, "reboot"), /Invalid power/);
        assert.strictEqual(calls.length, 0);
        response = {error: {code: -32700, message: token}};
        await assert.rejects(controlPower(ip, token), err => /Pair Power/.test(err.message) && !err.message.includes(token));
        await assert.rejects(pairPower(ip), /choose Allow/);
        response = {result: {AccessToken: "bad\ntoken"}};
        await assert.rejects(pairPower(ip), /choose Allow/);
        for( response of ["bad reply", {id: 2, result: {power: "powerOff"}}, {result: {power: "powerOn"}}] ) {
            await assert.rejects(controlPower(ip, token, "powerOff"), /did not confirm/);
        }
        response = null;
        await assert.rejects(controlPower(ip, token, "powerOn"), err => err.offline === true);
    } finally {
        https.request = original;
        if( tv ) tv.close();
        await fs.remove(dir);
    }
}

run().then(() => console.log("Samsung Frame IP power checks passed"), err => {
    console.error(err);
    process.exitCode = 1;
});
