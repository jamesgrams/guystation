// Edit native INI assignments in place. Emulator readers disagree on quoting,
// inline comments and escapes, so unrelated lines must keep their original text.
module.exports = function readEzNativeIni(text, rootOnly, separator) {
    const bom = text.startsWith("\uFEFF") ? "\uFEFF" : "";
    const newline = text.includes("\r\n") ? "\r\n" : "\n";
    const lines = text.slice(bom.length).split(/\r?\n/);
    const trailingNewline = text.endsWith("\n") || !text;
    if( trailingNewline ) lines.pop();

    const values = Object.create(null);
    const blocks = [];
    const sections = new Map();
    function openBlock(name) {
        const block = { lines: [] };
        blocks.push(block);
        if( (name === null) === rootOnly ) {
            if( !sections.has(name) ) {
                const fields = rootOnly ? values : (values[name] = Object.create(null));
                sections.set(name, { fields, lastEntry: new Map() });
            }
            block.section = sections.get(name);
            block.section.lastBlock = block;
        }
        return block;
    }
    let block = openBlock(null);
    for( const line of lines ) {
        const header = /^\s*\[([^\]]+)\]\s*$/.exec(line);
        if( header ) block = openBlock(header[1]);
        const entry = { line };
        block.lines.push(entry);
        if( !header && block.section ) {
            const pair = /^([^#;=\s][^=]*?)\s*=\s*(.*)$/.exec(line.trim());
            if( pair ) {
                entry.key = pair[1];
                entry.value = pair[2];
                block.section.fields[entry.key] = entry.value;
                block.section.lastEntry.set(entry.key, entry);
            }
        }
    }

    function stringify() {
        const output = [];
        for( const block of blocks ) {
            const section = block.section;
            for( const entry of block.lines ) {
                if( entry.key === undefined ) output.push(entry.line);
                else if( Object.prototype.hasOwnProperty.call(section.fields, entry.key) ) {
                    const value = String(section.fields[entry.key]);
                    const edited = section.lastEntry.get(entry.key) === entry && entry.value !== value;
                    output.push(edited ? entry.key + separator + value : entry.line);
                }
            }
            if( section && section.lastBlock === block ) {
                for( const key of Object.keys(section.fields) ) {
                    if( !section.lastEntry.has(key) ) output.push(key + separator + section.fields[key]);
                }
            }
        }
        if( !rootOnly ) {
            for( const [name, fields] of Object.entries(values) ) {
                if( sections.has(name) || !Object.keys(fields).length ) continue;
                output.push("[" + name + "]");
                for( const [key, value] of Object.entries(fields) ) output.push(key + separator + value);
            }
        }
        return bom + output.join(newline) + (trailingNewline && output.length ? newline : "");
    }
    return { values, stringify };
};
