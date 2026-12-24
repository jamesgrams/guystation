"use strict";

const assert = require("assert");
const {once} = require("events");
const http = require("http");
const {rokuCommand, braviaCommand} = require("../src/lib/http-remotes");

async function run() {
    const remote = {ip: "192.168.50.20", key: "example", mac: "02:00:00:00:00:03"};
    let reply;
    const requests = [];
    const server = http.createServer((req, res) => {
        let body = "";
        req.on("data", chunk => { body += chunk; });
        req.on("end", () => {
            requests.push({method: req.method, path: req.url, headers: req.headers, body});
            reply(req, res, body);
        });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const request = http.request;
    http.request = (options, callback) => {
        assert.strictEqual(options.host, remote.ip);
        assert.strictEqual(options.port, options.path.startsWith("/sony/") ? 80 : 8060);
        return request({...options, host: "127.0.0.1", port: server.address().port}, callback);
    };
    try {
        let mode = "PowerOn";
        reply = (req, res) => res.end(req.url === "/query/device-info" ?
            "<device-info><network-type>ethernet</network-type><wifi-mac>02:00:00:00:00:02</wifi-mac>" +
            "<ethernet-mac>02:00:00:00:00:03</ethernet-mac><power-mode>" + mode + "</power-mode></device-info>" : "");
        assert.deepStrictEqual(await rokuCommand(remote, "pair"), {mac: remote.mac});
        await rokuCommand(remote, "wake");
        assert.strictEqual(requests.length, 2, "no keypress when already awake");
        mode = "Ready";
        await rokuCommand(remote, "wake");
        await rokuCommand(remote, "select");
        await rokuCommand(remote, "playPause");
        await rokuCommand(remote, "powerOff");
        assert.deepStrictEqual(requests.splice(2).map(r => [r.method, r.path]), [
            ["GET", "/query/device-info"], ["POST", "/keypress/PowerOn"], ["POST", "/keypress/Select"],
            ["POST", "/keypress/Play"], ["POST", "/keypress/PowerOff"]
        ]);
        reply = (req, res) => res.end("<device-info><network-type>wifi</network-type></device-info>");
        assert.deepStrictEqual(await rokuCommand(remote, "pair"), {});
        reply = (req, res) => res.end("<device-info><ecp-setting-mode>disabled</ecp-setting-mode></device-info>");
        await assert.rejects(rokuCommand(remote, "pair"), /Control by mobile apps/);
        reply = (req, res) => { res.writeHead(403); res.end(); };
        await assert.rejects(rokuCommand(remote, "select"), /Control by mobile apps/);
        await assert.rejects(rokuCommand(remote, "constructor"), /Unsupported/);
        await assert.rejects(braviaCommand(remote, "pair"), /pre-shared key/);
        await assert.rejects(braviaCommand({...remote, key: "bad\nkey"}, "select"), /pre-shared key/);

        let status = "active";
        reply = (req, res, body) => {
            if( req.url === "/sony/IRCC" ) return res.end();
            const method = JSON.parse(body).method;
            const result = method === "getSystemInformation" ? [{macAddr: remote.mac}] : [{status}];
            res.end(JSON.stringify({result, id: 1}));
        };
        requests.length = 0;
        assert.deepStrictEqual(await braviaCommand(remote, "pair"), {mac: remote.mac});
        await braviaCommand(remote, "wake");
        assert.strictEqual(requests.length, 2);
        status = "standby";
        await braviaCommand(remote, "wake");
        await braviaCommand(remote, "powerOff");
        await braviaCommand(remote, "select");
        assert(requests.every(r => r.headers["x-auth-psk"] === remote.key));
        const select = requests.pop();
        assert.strictEqual(select.path, "/sony/IRCC");
        assert.match(select.body, /<IRCCCode>AAAAAQAAAAEAAABlAw==<\/IRCCCode>/);
        assert.match(select.headers.soapaction, /#X_SendIRCC/);
        const commands = requests.map(r => JSON.parse(r.body));
        assert.deepStrictEqual(commands.map(r => r.method), ["getSystemInformation", "getPowerStatus",
            "getPowerStatus", "setPowerStatus", "setPowerStatus"]);
        assert.deepStrictEqual(commands.slice(-2).map(r => r.params[0].status), [true, false]);
        reply = (req, res) => res.end('{"error":[403,"Forbidden"]}');
        await assert.rejects(braviaCommand(remote, "wake"), /pre-shared key/);

        reply = req => req.socket.destroy();
        await assert.rejects(rokuCommand({...remote, mac: ""}, "wake"), /Fast TV Start/);
        let wakePackets = 0;
        await rokuCommand(remote, "wake", async (mac, ip) => {
            assert.deepStrictEqual([mac, ip], [remote.mac, remote.ip]);
            wakePackets++;
            reply = (req, res) => res.end();
        });
        assert.strictEqual(wakePackets, 1);
        assert.strictEqual(requests.pop().path, "/keypress/PowerOn");
    } finally {
        http.request = request;
        server.close();
    }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
