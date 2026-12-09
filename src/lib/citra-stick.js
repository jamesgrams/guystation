const translateEzKey = require("./ez-keys");

const names = ["down", "left", "right", "up"];
const axes = ["axis_y", "axis_x", "axis_x", "axis_y"];
const signs = ["+", "-", "+", "-"];
const opposite = [3, 2, 1, 0]; // down/up and left/right pairs
const unbound = "engine$0keyboard$1code$0-1";

function deviceParameters(device) {
    return "$1guid$0" + device.guid + "$1port$0" + device.port;
}

function buttonDevice(previous, fallback) {
    const guid = previous.match(/(?:^|\$1)guid\$0([^$]*)/);
    const port = previous.match(/(?:^|\$1)port\$0(\d+)/);
    return {
        guid: guid ? guid[1] : fallback.guid,
        port: port ? port[1] : fallback.port
    };
}

function inputForDirection(inputs, device) {
    for( const input of inputs ) {
        const code = Array.isArray(input.button) ? input.button[0] : input.button;
        if( input.type === "key" ) {
            const key = translateEzKey("3ds", code);
            if( key !== "" ) return "engine$0keyboard$1code$0" + key;
        }
        if( input.type === "button" && /^\d+$/.test(code) ) return "engine$0sdl$1button$0" + code + deviceParameters(device);
        if( input.type === "axis" && /^\d+[+-]$/.test(code) ) return { axis: code.slice(0, -1), sign: code.slice(-1), device };
    }
    return null;
}

function buttonParameter(input) {
    if( !input ) return unbound;
    if( typeof input === "string" ) return input;
    const threshold = input.sign === "-" ? "-0.5" : "0.5";
    return "engine$0sdl$1axis$0" + input.axis + "$1direction$0" + input.sign + "$1threshold$0" + threshold + deviceParameters(input.device);
}

// Citra stores a whole stick in one setting. Native SDL axes share both
// directions. Its analog_from_button engine accepts a separate device per direction.
module.exports = function updateCitraStick(previous, directions, values) {
    const params = new Map();
    for( const pair of String(previous || "").replace(/^"|"$/g, "").split(",") ) {
        const separator = pair.indexOf(":");
        if( separator > 0 ) params.set(pair.slice(0, separator), pair.slice(separator + 1));
    }
    if( !previous || previous === '""' ) {
        // Missing settings load Citra's keyboard defaults. Keep the untouched
        // directions and its D-key modifier when editing a single direction.
        const cStick = directions[0][1].keys[1].endsWith("\\c_stick");
        const keys = cStick ? [75, 74, 76, 73] : [40, 37, 39, 38];
        const keyboard = key => "engine$0keyboard$1code$0" + translateEzKey("3ds", key);
        names.forEach((name, i) => params.set(name, keyboard(keys[i])));
        params.set("engine", "analog_from_button");
        params.set("modifier", keyboard(68));
        params.set("modifier_scale", "0.5");
    }
    const native = params.get("engine") === "sdl";
    const device = { guid: params.get("guid") || "0", port: params.get("port") || "0" };
    const slots = names.map((name, i) => {
        if( native ) {
            const axis = params.get(axes[i]) || (axes[i] === "axis_x" ? "0" : "1");
            return /^\d+$/.test(axis) ? { axis, sign: signs[i], device } : null;
        }
        const button = params.get(name);
        return button && button !== "[empty]" && !/(?:code|button)\$0-1(?:\$1|$)/.test(button) ? button : null;
    });

    for( const [name, info] of directions ) {
        if( !values[name] ) continue;
        const i = info.selfPosition.button;
        slots[i] = inputForDirection(values[name], buttonDevice(params.get(names[i]) || "", device));
    }
    if( slots.every(input => !input) ) return "[empty]";
    const physical = new Map();
    let axisDevice;
    const useNative = slots.every((input, i) => {
        if( !input ) return true;
        if( typeof input === "string" || input.sign !== signs[i] ) return false;
        // A native axis always activates both directions.
        if( !slots[opposite[i]] ) return false;
        if( physical.has(axes[i]) && physical.get(axes[i]) !== input.axis ) return false;
        if( axisDevice && (axisDevice.guid !== input.device.guid || axisDevice.port !== input.device.port) ) return false;
        axisDevice = input.device;
        physical.set(axes[i], input.axis);
        return true;
    });

    let output;
    if( useNative ) {
        output = native ? params : new Map([["axis_x", "-1"], ["axis_y", "-1"], ["engine", "sdl"], ["guid", axisDevice.guid], ["port", axisDevice.port]]);
        for( const axis of ["axis_x", "axis_y"] ) output.set(axis, physical.get(axis) || "-1");
    } else {
        output = params.get("engine") === "analog_from_button" ? params : new Map([["engine", "analog_from_button"], ["modifier_scale", "0.5"]]);
        names.forEach((name, i) => output.set(name, buttonParameter(slots[i])));
    }
    return '"' + Array.from(output, ([key, value]) => key + ":" + value).join(",") + '"';
};
