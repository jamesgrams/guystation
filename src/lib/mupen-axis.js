// Mupen reads both directions from each key(), button() or axis() pair.
// A single axis can use a keyboard for one direction and a joystick for the other.
module.exports = function setMupenDirection(previous, side, type, input) {
    const parts = [];
    for( const [kind, neutral] of [["key", "0"], ["button", "-1"], ["axis", "-1+"]] ) {
        const match = String(previous || "").match(new RegExp(kind + "\\(([^,]*),([^)]*)\\)"));
        const pair = match ? match.slice(1).map(value => {
            value = value.trim();
            if( kind === "axis" && /^-1[+-]?$/.test(value) ) return neutral;
            return value || neutral;
        }) : [neutral, neutral];
        pair[side] = kind === type ? String(input) : neutral;
        if( pair.some(value => value !== neutral) ) parts.push(kind + "(" + pair.join(",") + ")");
    }
    const hat = String(previous || "").match(/\bhat\(\s*(\d+)\s+(\w+)\s+(\w+)\s*\)/);
    if( hat ) {
        const directions = hat.slice(2);
        directions[side] = "None";
        if( directions.some(direction => direction !== "None") ) parts.push("hat(" + [hat[1], ...directions].join(" ") + ")");
    }
    return parts.join(" ");
};
