"use strict";

const http = require("http");
const https = require("https");

const rokuKeys = {
    up: "Up", down: "Down", left: "Left", right: "Right", select: "Select",
    home: "Home", back: "Back", menu: "Info", mute: "VolumeMute",
    volumeUp: "VolumeUp", volumeDown: "VolumeDown", channelUp: "ChannelUp", channelDown: "ChannelDown",
    playPause: "Play", rewind: "Rev", forward: "Fwd", powerOff: "PowerOff",
    hdmi1: "InputHDMI1", hdmi2: "InputHDMI2", hdmi3: "InputHDMI3", hdmi4: "InputHDMI4", tuner: "InputTuner"
};

// Sony's documented IRCC-IP commands. Power uses the separate, explicit state API.
const braviaKeys = {
    up: "AAAAAQAAAAEAAAB0Aw==", down: "AAAAAQAAAAEAAAB1Aw==", left: "AAAAAQAAAAEAAAA0Aw==",
    right: "AAAAAQAAAAEAAAAzAw==", select: "AAAAAQAAAAEAAABlAw==", home: "AAAAAQAAAAEAAABgAw==",
    back: "AAAAAgAAAJcAAAAjAw==", menu: "AAAAAgAAAJcAAAA2Aw==", input: "AAAAAQAAAAEAAAAlAw==",
    volumeUp: "AAAAAQAAAAEAAAASAw==", volumeDown: "AAAAAQAAAAEAAAATAw==", mute: "AAAAAQAAAAEAAAAUAw==",
    channelUp: "AAAAAQAAAAEAAAAQAw==", channelDown: "AAAAAQAAAAEAAAARAw==",
    play: "AAAAAgAAAJcAAAAaAw==", pause: "AAAAAgAAAJcAAAAZAw==",
    hdmi1: "AAAAAgAAABoAAABaAw==", hdmi2: "AAAAAgAAABoAAABbAw==",
    hdmi3: "AAAAAgAAABoAAABcAw==", hdmi4: "AAAAAgAAABoAAABdAw==",
    0: "AAAAAQAAAAEAAAAJAw==", 1: "AAAAAQAAAAEAAAAAAw==", 2: "AAAAAQAAAAEAAAABAw==",
    3: "AAAAAQAAAAEAAAACAw==", 4: "AAAAAQAAAAEAAAADAw==", 5: "AAAAAQAAAAEAAAAEAw==",
    6: "AAAAAQAAAAEAAAAFAw==", 7: "AAAAAQAAAAEAAAAGAw==", 8: "AAAAAQAAAAEAAAAHAw==",
    9: "AAAAAQAAAAEAAAAIAw=="
};

const rokuAccess = "Enable Control by mobile apps in the Roku TV’s advanced system settings.";
const braviaAccess = "Check IP control and the pre-shared key on the BRAVIA TV.";

// Only the router supplies a validated local IPv4 address. Keep the paths and ports
// fixed here, never follow redirects, and bound slow or unexpected responses.
function request(ip, port, path, body, headers = {}, timeout = 2500) {
    return new Promise((resolve, reject) => {
        const method = body === undefined ? "GET" : "POST";
        if( method === "POST" ) headers["Content-Length"] = Buffer.byteLength(body);
        // Samsung's local HTTPS service presents a self-signed certificate.
        const options = {host: ip, port, method, path, headers, agent: false};
        const secure = port === 8002 || port === 1516;
        if( secure ) options.rejectUnauthorized = false;
        const req = (secure ? https : http).request(options, res => {
            if( res.statusCode < 200 || res.statusCode >= 300 ) {
                reject(new Error(port === 8060 ? rokuAccess : port === 80 ? braviaAccess : "TV information unavailable."));
                res.destroy();
                return;
            }
            let text = "";
            res.setEncoding("utf8");
            res.on("data", chunk => {
                text += chunk;
                if( text.length > 65536 ) {
                    reject(new Error("The TV sent an unexpected response."));
                    res.destroy();
                }
            });
            res.on("aborted", unavailable);
            res.on("error", unavailable);
            res.on("end", () => resolve(text));
        });
        function unavailable() {
            const error = new Error("The TV did not respond. Check its IP address and network settings.");
            error.offline = true;
            reject(error);
        }
        const timer = setTimeout(() => { unavailable(); req.destroy(); }, timeout);
        req.on("close", () => clearTimeout(timer));
        req.on("error", unavailable);
        req.end(body);
    });
}

function paired(mac) {
    if( !/^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(mac) || /^(?:00:){5}00$|^(?:ff:){5}ff$/i.test(mac) ) return {};
    return {mac: mac.toUpperCase()};
}

// Never send a power toggle on input. A sleeping network interface may need
// Wake-on-LAN before the TV can accept an explicit display-on request.
async function powerOn(remote, wake, isOn, turnOn, setting) {
    try {
        if( !await isOn() ) await turnOn();
    } catch(err) {
        if( !err.offline ) throw err;
        if( !remote.mac ) throw new Error("TV unreachable. Enable " + setting + " or add the TV’s MAC address.");
        await wake(remote.mac, remote.ip);
        await new Promise(resolve => setTimeout(resolve, 1800));
        try { await turnOn(); }
        catch(retry) {
            if( !retry.offline ) throw retry;
            throw new Error("Wake packet sent. If the TV stays off, enable " + setting + ".");
        }
    }
    return {};
}

async function rokuCommand(remote, action, wake) {
    const press = key => request(remote.ip, 8060, "/keypress/" + key, "");
    async function info() {
        const xml = await request(remote.ip, 8060, "/query/device-info");
        if( !/<device-info[\s>]/i.test(xml) || !/<\/device-info>/i.test(xml) ) {
            throw new Error("Check the Roku TV’s IP address.");
        }
        return xml;
    }
    if( action === "pair" ) {
        const xml = await info();
        if( /<ecp-setting-mode>\s*disabled\s*<\/ecp-setting-mode>/i.test(xml) ) throw new Error(rokuAccess);
        const tag = /<network-type>\s*ethernet\s*<\/network-type>/i.test(xml) ? "ethernet-mac" : "wifi-mac";
        const match = xml.match(new RegExp("<" + tag + ">\\s*([a-f0-9:]+)\\s*</" + tag + ">", "i"));
        return paired(match && match[1]);
    }
    if( action === "wake" ) {
        return powerOn(remote, wake, async () => /<power-mode>\s*PowerOn\s*<\/power-mode>/i.test(await info()),
            () => press("PowerOn"), "Fast TV Start");
    }
    if( !Object.prototype.hasOwnProperty.call(rokuKeys, action) ) throw new Error("Unsupported Roku TV button.");
    await press(rokuKeys[action]);
    return {};
}

async function braviaCommand(remote, action, wake) {
    if( !/^[\x20-\x7e]{1,128}$/.test(remote.key || "") ) throw new Error(braviaAccess);
    const auth = {"X-Auth-PSK": remote.key};
    async function system(method, params = []) {
        const body = JSON.stringify({id: 1, version: "1.0", method, params});
        const text = await request(remote.ip, 80, "/sony/system", body, {...auth, "Content-Type": "application/json"});
        let data;
        try { data = JSON.parse(text); }
        catch(err) { throw new Error("Check the BRAVIA TV’s IP address."); }
        if( !data || !Array.isArray(data.result) ) throw new Error(braviaAccess);
        return data.result[0] || {};
    }
    if( action === "pair" ) return paired((await system("getSystemInformation")).macAddr);
    if( action === "wake" ) {
        return powerOn(remote, wake, async () => (await system("getPowerStatus")).status === "active",
            () => system("setPowerStatus", [{status: true}]), "Remote Start");
    }
    if( action === "powerOff" ) {
        await system("setPowerStatus", [{status: false}]);
        return {};
    }
    if( !Object.prototype.hasOwnProperty.call(braviaKeys, action) ) throw new Error("Unsupported BRAVIA TV button.");
    const service = "urn:schemas-sony-com:service:IRCC:1";
    const body = '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" ' +
        's:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body>' +
        '<u:X_SendIRCC xmlns:u="' + service + '"><IRCCCode>' + braviaKeys[action] +
        '</IRCCCode></u:X_SendIRCC></s:Body></s:Envelope>';
    const result = await request(remote.ip, 80, "/sony/IRCC", body, {
        ...auth, "Content-Type": "text/xml; charset=UTF-8", SOAPACTION: '"' + service + '#X_SendIRCC"'
    });
    if( /<(?:\w+:)?Fault[\s>]/.test(result) ) throw new Error("The BRAVIA TV rejected that button.");
    return {};
}

module.exports = {rokuCommand, braviaCommand, request};
