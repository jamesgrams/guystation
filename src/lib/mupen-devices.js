// Capture the old port assignments before EZ Config edits the selected pad.
function mupenPorts(config, controllers) {
    let next = 0;
    return controllers.map(name => {
        const pad = config[name];
        const plugged = !!pad && String(pad.plugged).toLowerCase() !== "false";
        const manual = plugged && Number(pad.mode) === 0;
        const id = plugged && pad.device !== undefined ? Number(pad.device) : -1;
        const active = plugged && (!manual || id >= 0);
        const custom = active && id >= 0 && id !== next;
        if( active ) next++;
        return { active, custom, id, manual };
    });
}

function updateMupenDevices(config, controllers, selected, before) {
    const pad = config[controllers[selected]];
    if( !pad || Number(pad.mode) !== 0 || String(pad.plugged).toLowerCase() === "false" ) return;
    const usesPad = Object.values(pad).some(value => /\b(?:axis|button|hat)\(/.test(value));
    const previous = before[selected];
    if( !usesPad ) pad.device = -1;
    if( usesPad === previous.active && (!usesPad || previous.id >= 0) ) return;

    // Preserve explicit device IDs while making room for a newly added gamepad
    // or shifting default assignments down when a port switches to keyboard.
    const reserved = new Set();
    before.forEach((port, index) => {
        if( (index !== selected || usesPad) && port.active && (index < selected || port.custom || !port.manual) && port.id >= 0 ) {
            reserved.add(port.id);
        }
    });
    let next = 0;
    before.forEach((port, index) => {
        if( !(index === selected ? usesPad : port.active) ) return;
        if( index < selected || port.custom || (index !== selected && !port.manual) ) {
            if( port.id < 0 ) {
                while( reserved.has(next) ) next++;
                next++;
            }
            return;
        }
        while( reserved.has(next) ) next++;
        config[controllers[index]].device = next++;
    });
}

module.exports = { mupenPorts, updateMupenDevices };
