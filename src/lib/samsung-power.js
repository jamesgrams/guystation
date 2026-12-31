"use strict";

const {request} = require("./http-remotes");

// Samsung IP Control has its own consent prompt and credential. Remote keys
// use a different service and can switch Art Mode instead of powering off.
const pairHelp = "Enable IP Remote, leave Art Mode and choose Allow on the TV when pairing power control.";
const rePair = "Edit this Frame remote and choose Pair Power again.";
const invalidReply = "The TV did not confirm the power request. Check IP Remote on the TV.";

async function call(ip, method, params) {
    const pairing = method === "createAccessToken";
    const body = JSON.stringify({jsonrpc: "2.0", id: 1, method, params});
    let reply;
    try {
        const data = await request(ip, 1516, "/", body, {Accept: "application/json", "Content-Type": "application/json"}, pairing ? 55000 : 3000);
        reply = JSON.parse(data);
    } catch(err) {
        if( pairing ) throw new Error(pairHelp);
        if( err.offline ) throw err; // A sleeping network interface may need Wake-on-LAN.
        throw new Error(invalidReply);
    }
    // Never forward raw responses or error messages containing a TV token.
    if( !reply || (reply.id != null && reply.id !== 1 && reply.id !== "1") ) throw new Error(invalidReply);
    if( reply.error ) {
        if( pairing ) throw new Error(pairHelp);
        if( reply.error.code === -32700 ) throw new Error(rePair);
        throw new Error(invalidReply);
    }
    return reply.result;
}

function validToken(token) {
    return typeof token === "string" && /^[!-~]{1,1024}$/.test(token);
}

async function pairPower(ip) {
    const result = await call(ip, "createAccessToken");
    if( !result || !validToken(result.AccessToken) ) throw new Error(pairHelp);
    return result.AccessToken;
}

async function controlPower(ip, token, power) {
    if( !validToken(token) ) throw new Error(rePair);
    if( power !== undefined && power !== "powerOn" && power !== "powerOff" ) throw new Error("Invalid power command.");
    // Omitting power reads the state without changing it.
    const result = await call(ip, "powerControl", {AccessToken: token, power});
    if( !result || !["powerOn", "powerOff"].includes(result.power) ||
        (power !== undefined && result.power !== power) ) throw new Error(invalidReply);
    return result.power;
}

// On supported Frames use the same paired service for both power and
// Art Mode. Connecting to the Art app during startup can open its gallery.
async function resumeTV(ip, token) {
    const params = {AccessToken: token};
    const result = await call(ip, "artModeControl", params);
    if( result && result.artMode === "artModeOff" ) return;
    if( !result || result.artMode !== "artModeOn" ) throw new Error(invalidReply);
    const updated = await call(ip, "artModeControl", {...params, artMode: "artModeOff"});
    if( !updated || updated.artMode !== "artModeOff" ) throw new Error(invalidReply);
}

module.exports = {pairPower, controlPower, resumeTV};
