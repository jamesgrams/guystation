// BlastEm uses whitespace-separated keys and values inside nested blocks.
// Keep original lines for comments and settings that EZ Config doesn't change.
module.exports = function readBlastemConfig(text) {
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
};
