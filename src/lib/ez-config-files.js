// Edit native INI assignments in place. Emulator readers disagree on quoting,
// inline comments and escapes, so unrelated lines must keep their original text.
function readEzNativeIni(text, rootOnly, separator) {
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
}

// BlastEm uses whitespace-separated keys and values inside nested blocks.
// Keep original lines for comments and settings that EZ Config doesn't change.
function readBlastemConfig(text) {
    const newline = text.includes("\r\n") ? "\r\n" : "\n";
    const lines = text.split(/\r?\n/);
    if( lines[lines.length - 1] === "" ) lines.pop();
    function section() {
        return { values: Object.create(null), entries: [], last: new Map(), end: null };
    }
    const root = section();
    const stack = [root];
    for( const [index, line] of lines.entries() ) {
        const parent = stack[stack.length - 1];
        const value = line.trim();
        if( value.startsWith("}") ) {
            if( stack.length === 1 ) throw new Error("Unexpected closing brace in BlastEm configuration");
            const closed = stack.pop();
            closed.end = line;
            closed.lastLine = index;
            continue;
        }
        const entry = { line, index };
        parent.entries.push(entry);
        if( !value || value.startsWith("#") ) continue;
        const block = value.match(/^(.+?)\s*\{(\})?$/);
        if( block ) {
            entry.key = block[1];
            entry.block = section();
            parent.values[entry.key] = entry.block.values;
            if( !block[2] ) stack.push(entry.block);
        } else {
            const pair = value.match(/^(\S+)\s+(.+)$/);
            if( !pair ) continue;
            entry.key = pair[1];
            entry.original = pair[2];
            parent.values[entry.key] = entry.original;
        }
        parent.last.set(entry.key, entry);
    }
    if( stack.length !== 1 ) throw new Error("Unclosed block in BlastEm configuration");

    function render(block, values, indent, inBindings = false) {
        const output = [];
        const seen = new Set();
        function write(key, entry) {
            const value = values[key];
            if( typeof value === "object" ) {
                const child = entry && entry.block;
                const bindingSection = inBindings || (block === root && key === "bindings");
                const contents = render(child, value, indent + "\t", bindingSection);
                // BlastEm cannot save a binding block with no settings. Keep its
                // comments while dropping the empty block, including in older files.
                if( bindingSection && contents.every(line => !line.trim() || line.trim().startsWith("#")) ) {
                    output.push(...contents);
                    return;
                }
                if( child && child.end === null && !Object.keys(value).length ) {
                    output.push(entry.line);
                    return;
                }
                output.push(child && child.end !== null ? entry.line : indent + key + " {");
                output.push(...contents);
                output.push(child && child.end !== null ? child.end : indent + "}");
            } else {
                if( entry && entry.original !== undefined ) {
                    output.push(entry.original === value ? entry.line : entry.line.replace(/^(\s*\S+\s+).*?(\s*)$/, (_, prefix, suffix) => prefix + value + suffix));
                } else output.push(indent + key + " " + value);
            }
        }
        for( const entry of block ? block.entries : [] ) {
            if( entry.key === undefined ) output.push(entry.line);
            else if( Object.prototype.hasOwnProperty.call(values, entry.key) ) {
                seen.add(entry.key);
                // BlastEm uses the final occurrence of a repeated key.
                if( block.last.get(entry.key) !== entry ) {
                    const lastLine = entry.block && entry.block.lastLine;
                    output.push(...lines.slice(entry.index, (lastLine || entry.index) + 1));
                } else write(entry.key, entry);
            }
        }
        for( const key of Object.keys(values) ) {
            if( !seen.has(key) ) write(key);
        }
        return output;
    }
    return { values: root.values, stringify: () => render(root, root.values, "").join(newline) + (text.endsWith("\n") || !text ? newline : "") };
}

// OnePAD2 uses a sequential fscanf reader. It consumes settings in a fixed
// order, then port bindings, then the SDL2 controller mappings.
function orderOnepadConfig(text) {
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
}

module.exports = { readEzNativeIni, readBlastemConfig, orderOnepadConfig };
