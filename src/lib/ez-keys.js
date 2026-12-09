const x11 = require("./x11map");
const gdk = require("./gdkmap");
const sdl = require("./sdlmap");
const bindings = {
    "3ds": require("./qtmap"),
    gba: require("./vbammap"),
    n64: sdl,
    nds: gdk.codes,
    nes: sdl,
    ngc: x11.levelZeroNames,
    ps1: x11.levelZeroCodes,
    ps2: x11.levelZeroCodes,
    psp: require("./ppssppmap").keys,
    sg: require("./blastemmap"),
    snes: x11.names,
    wii: x11.levelZeroNames
};
const shortcuts = {
    "3ds": require("./citramap"),
    nds: gdk.names,
    ps2: require("./pcsx2map")
};

module.exports = function translateEzKey(system, key, screenshot) {
    const map = (screenshot && shortcuts[system]) || bindings[system];
    if( !map || !Object.prototype.hasOwnProperty.call(map, key) ) return "";
    const value = map[key];
    if( value == null || value === "" ) return "";
    if( system === "ps2" && !screenshot ) return "0x" + value.toString(16);
    if( (system === "ngc" || system === "wii") && value.length === 1 ) return value.toUpperCase();
    return value;
};
