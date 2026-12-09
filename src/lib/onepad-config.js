// OnePAD2 uses a sequential fscanf reader. It consumes settings in a fixed
// order, then port bindings, then the SDL2 controller mappings.
module.exports = function orderOnepadConfig(text) {
    const newline = text.includes("\r\n") ? "\r\n" : "\n";
    const trailing = text.endsWith("\n");
    const lines = text.split(/\r?\n/);
    if( trailing ) lines.pop();
    const names = ["first_time_wizard", "log", "options", "mouse_sensibility", "ff_intensity", "uid[0]", "uid[1]"];
    const headers = new Map();
    const bindings = [];
    const mappings = [];
    const other = [];
    for( const line of lines ) {
        const key = line.split("=", 1)[0].trim();
        const port = /^PAD (\d+):KEYSYM 0x[\da-f]+$/i.exec(key);
        if( names.includes(key) && !headers.has(key) ) headers.set(key, line.trimStart());
        else if( port ) {
            // The plugin aliases higher ports onto ports 0 and 1.
            if( Number(port[1]) < 2 ) bindings.push(line.trimStart());
        } else if( key === "SDL2" ) mappings.push(line.trimStart());
        else other.push(line);
    }
    const ordered = names.filter(name => headers.has(name)).map(name => headers.get(name));
    return [...ordered, ...bindings, ...mappings, ...other].join(newline) + (trailing ? newline : "");
};
