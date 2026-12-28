"use strict";

// Browser games get this same factory from Puppeteer. Keep its UI and state
// private to the current page, independent of the site's styles and scripts.
function createPadKeyboard(styles) {
    let keyboard;

    // Browser profiles can predate the keyboard shortcuts, and local menu
    // profiles can be empty. Never take a button already assigned in EZ Config.
    function bindings(pad, configured, defaults = {}) {
        const map = {...configured};
        const standard = pad.mapping === "standard";
        const topIsX = standard && /Nintendo|Vendor: 057e/i.test(pad.id);
        const firstIsA = standard ? !topIsX : /GuyStation Gamepad|Vendor: 0003 Product: 0003/i.test(pad.id);
        const base = standard ? 12 : 13;
        const fallback = {...defaults, A: [firstIsA ? 0 : 1], B: [0, 1],
            X: topIsX ? [3, 2] : [2, 3], Y: topIsX ? [2, 3] : [3, 2],
            Start: [9], L: [4], R: [5], Up: [base], Down: [base + 1], Left: [base + 2], Right: [base + 3],
            "Axis X-": ["0-"], "Axis X+": ["0+"], "Axis Y-": ["1-"], "Axis Y+": ["1+"]};
        const used = new Set();
        for( const keys of Object.values(map) ) {
            if( Array.isArray(keys) ) for( const key of keys ) used.add(String(key));
        }
        for( const [name, choices] of Object.entries(fallback) ) {
            if( map[name] && map[name].length ) continue;
            const free = choices.find(key => !used.has(String(key)));
            if( free !== undefined ) {
                map[name] = [free];
                used.add(String(free));
            }
        }
        return map;
    }

    function open(input, onClose, options = {}) {
        if( keyboard || !input || (!styles && !input.isConnected) || input.disabled || input.readOnly ) return false;
        const multiline = input.tagName === "TEXTAREA";
        const numeric = input.type === "number";
        const modal = !styles && input.closest(".modal");
        const previous = document.activeElement;
        const label = input.labels && input.labels[0];
        const title = options.title || input.getAttribute("aria-label") || (label && label.textContent.trim()) ||
            input.placeholder || "Enter text";
        const done = options.done || "Done";
        let live = !!options.onKey;
        let root = document;
        if( styles ) {
            const host = document.createElement("div");
            root = host.attachShadow({mode: "closed"});
            if( typeof CSSStyleSheet !== "undefined" && CSSStyleSheet.prototype.replaceSync ) {
                const sheet = new CSSStyleSheet();
                sheet.replaceSync(styles);
                root.adoptedStyleSheets = [sheet];
            } else {
                root.appendChild(document.createElement("style")).textContent = styles;
            }
            document.documentElement.appendChild(host);
        }

        const dialog = document.createElement("dialog");
        dialog.id = "pad-keyboard";
        if( live ) dialog.classList.add("pad-live");
        dialog.setAttribute("aria-labelledby", "pad-keyboard-title");
        if( numeric ) dialog.classList.add("pad-number");
        // Build nodes directly on pages that enforce Trusted Types.
        const header = dialog.appendChild(document.createElement("header"));
        const caption = header.appendChild(document.createElement("label"));
        caption.id = "pad-keyboard-title";
        caption.htmlFor = "pad-keyboard-draft";
        caption.textContent = title.replace(/:$/, "");
        for( const [buttons, text] of [[["L", "R"], "Cursor"], [["A"], "Select"]] ) {
            const hint = header.appendChild(document.createElement("span"));
            for( const button of buttons ) {
                hint.appendChild(document.createElement("kbd")).textContent = button;
                hint.append(" ");
            }
            hint.append(text);
        }
        const keys = dialog.appendChild(document.createElement("div"));
        keys.className = "pad-keys";
        // Keep the original field (especially URL search) entirely out of draft edits.
        // Text inputs also allow caret positioning for email and partial numbers like "-".
        const draft = document.createElement(multiline ? "textarea" : "input");
        draft.id = "pad-keyboard-draft";
        if( input.type === "password" ) draft.type = "password";
        draft.autocomplete = "off";
        draft.inputMode = "none";
        draft.spellcheck = false;
        if( input.maxLength >= 0 ) draft.maxLength = input.maxLength;
        draft.value = input.value;
        draft.oninput = () => draft.setCustomValidity("");
        // A real keyboard or paste emits composed events through a shadow root.
        // The underlying site should only react to the finished edit.
        dialog.oninput = dialog.onchange = event => event.stopPropagation();
        dialog.insertBefore(draft, keys);

        let upper = false, symbols = false;
        let row = numeric ? 0 : 1, column = 0, horizontal = 0;
        let selected;
        const shortcuts = {Cancel: "B", Delete: "X", Space: "Y", Done: "Start", [done]: "Start"};
        const liveLabels = {ArrowLeft: "←", ArrowUp: "↑", ArrowDown: "↓", ArrowRight: "→",
            Backspace: "⌫", Delete: "Del", PageUp: "PgUp", PageDown: "PgDn"};

        function highlight() {
            if( selected ) {
                selected.classList.remove("pad-selected");
                selected.tabIndex = -1;
            }
            selected = keys.children[row].children[column];
            selected.classList.add("pad-selected");
            selected.tabIndex = 0;
            if( root.activeElement !== draft ) selected.focus({preventScroll: true});
        }

        function render() {
            const rows = numeric ? ["789", "456", "123", "-0.", ["Clear", "Delete"]] : [
                "1234567890",
                ...(symbols ? ["!@#$%^&*()", "-_=+[]{}\\|", ":;'\"/?<>~`"] :
                    ["qwertyuiop", "asdfghjkl@", "zxcvbnm,./"]),
                [symbols && !live ? ".com" : "Shift", symbols ? "ABC" : "#+=", "Space", live ? "Backspace" : "Delete"]
            ];
            const actions = numeric ? ["Cancel"] : ["Cancel", "Clear"];
            if( multiline ) actions.push("New line");
            else if( options.enter ) actions.push("Enter");
            if( live ) {
                rows.push(["Tab", "ArrowLeft", "ArrowUp", "ArrowDown", "ArrowRight", "Enter"]);
                rows.push(["Home", "End", "PageUp", "PageDown", "Delete", ...(options.apply ? ["Text"] : []), "Done"]);
            } else rows.push([...actions, done]);
            keys.textContent = "";
            rows.forEach((values, y) => {
                const line = document.createElement("div");
                if( y >= 4 ) line.className = "pad-actions";
                Array.from(values).forEach((value, x) => {
                    const key = document.createElement("button");
                    key.type = "button";
                    key.tabIndex = -1;
                    if( upper && value.length === 1 ) value = value.toUpperCase();
                    key.dataset.key = value;
                    if( value === "Shift" ) key.setAttribute("aria-pressed", String(upper));
                    if( live && liveLabels[value] ) key.setAttribute("aria-label", value);
                    if( shortcuts[value] && !live ) {
                        const badge = document.createElement("kbd");
                        badge.textContent = shortcuts[value];
                        key.appendChild(badge);
                    }
                    key.appendChild(document.createTextNode(live && liveLabels[value] || value));
                    key.onmousedown = event => event.preventDefault();
                    key.onclick = () => {
                        row = y;
                        column = x;
                        horizontal = (x + 0.5) / values.length;
                        highlight();
                        activate(value);
                    };
                    line.appendChild(key);
                });
                keys.appendChild(line);
            });
            highlight();
        }

        function close(commit, enter = false) {
            if( !keyboard || keyboard.dialog !== dialog ) return;
            observer.disconnect();
            keyboard = null;
            if( dialog.open ) dialog.close();
            dialog.remove();
            if( styles ) root.host.remove();
            if( previous && previous.isConnected && !previous.closest(".dying-modal") && document.hasFocus() ) {
                previous.focus({preventScroll: true});
            }
            if( commit && !options.apply ) {
                input.value = draft.value;
                input.dispatchEvent(new Event("input", {bubbles: true}));
                input.dispatchEvent(new Event("change", {bubbles: true}));
            }
            // Release the pad before running site handlers that can navigate,
            // replace the active field or close the page.
            if( onClose ) onClose(commit);
            if( commit && options.apply ) options.apply(draft.value, enter, draft.selectionStart, draft.selectionEnd);
        }

        function replace(text) {
            const length = draft.value.length - (draft.selectionEnd - draft.selectionStart) + text.length;
            if( draft.maxLength >= 0 && length > draft.maxLength ) return;
            draft.setRangeText(text, draft.selectionStart, draft.selectionEnd, "end");
            draft.setCustomValidity("");
            revealCaret();
        }

        // Chromium doesn't scroll the caret into view on programmatic edits.
        // Refocus just the private draft so the browser can handle line wrapping and masking.
        function revealCaret() {
            if( root.activeElement === draft &&
                (draft.scrollWidth > draft.clientWidth || draft.scrollHeight > draft.clientHeight + 1) ) {
                draft.blur();
                draft.focus();
            }
        }

        function activate(value) {
            if( live && !["Shift", "ABC", "#+="].includes(value) ) {
                if( value === "Done" || value === "Cancel" ) return close(false);
                if( value !== "Text" ) return options.onKey(value);
                live = false;
                row = 1;
                column = horizontal = 0;
                upper = symbols = false;
                dialog.classList.remove("pad-live");
                caption.textContent = "Send Text";
                draft.focus();
                return render();
            }
            switch( value ) {
                case "Shift": upper = !upper; return render();
                case "ABC": case "#+=": symbols = !symbols; return render();
                case "Space": if( !numeric ) replace(" "); return;
                case "New line": return replace("\n");
                case "Delete":
                    if( draft.selectionStart === draft.selectionEnd ) draft.selectionStart = offset(-1);
                    return replace("");
                case "Clear": draft.select(); return replace("");
                case "Cancel": return close(false);
                case "Enter":
                case done:
                    if( numeric && draft.value ) {
                        const number = input.cloneNode();
                        number.value = draft.value;
                        if( !number.value ) {
                            draft.setCustomValidity("Enter a valid number.");
                            return draft.reportValidity();
                        }
                    }
                    return close(true, value === "Enter");
                default: replace(value);
            }
        }

        // Step by Unicode code point so backspace never leaves half of a surrogate pair.
        function offset(direction) {
            const start = draft.selectionStart, end = draft.selectionEnd;
            if( start !== end ) return direction < 0 ? start : end;
            if( direction < 0 ) return Math.max(0, start - (draft.value.codePointAt(start - 2) > 0xffff ? 2 : 1));
            return Math.min(draft.value.length, end + (draft.value.codePointAt(end) > 0xffff ? 2 : 1));
        }

        function press(action) {
            if( action === "Left" || action === "Right" ) {
                const size = keys.children[row].children.length;
                column = (column + (action === "Left" ? -1 : 1) + size) % size;
                horizontal = (column + 0.5) / size;
                highlight();
            } else if( action === "Up" || action === "Down" ) {
                const size = keys.children.length;
                row = (row + (action === "Up" ? -1 : 1) + size) % size;
                column = Math.floor(horizontal * keys.children[row].children.length);
                highlight();
            } else if( action === "L" || action === "R" ) {
                if( live ) return options.onKey(action === "L" ? "ArrowLeft" : "ArrowRight");
                const index = offset(action === "L" ? -1 : 1);
                draft.setSelectionRange(index, index);
                revealCaret();
            } else if( action === "A" ) activate(selected.dataset.key);
            else if( action === "B" ) activate("Cancel");
            else if( action === "X" ) activate(live ? "Backspace" : "Delete");
            else if( action === "Y" ) activate("Space");
            else if( action === "Start" ) activate(live ? "Done" : done);
        }

        function keydown(event) {
            if( event.isComposing ) return;
            if( live && event.key !== "Escape" ) {
                if( event.ctrlKey || event.metaKey || event.altKey ) return;
                event.preventDefault();
                if( /^[ -~]$/.test(event.key) || liveLabels[event.key] || ["Tab", "Enter"].includes(event.key) ) {
                    options.onKey(event.key === " " ? "Space" : event.key);
                }
                return;
            }
            const typing = root.activeElement === draft;
            if( event.key === "Escape" || (typing && event.key === "Enter" &&
                (!multiline || event.ctrlKey || event.metaKey)) ) {
                event.preventDefault();
                if( !event.repeat ) press(event.key === "Escape" ? "B" : "Start");
            } else if( event.key === "Tab" ) {
                event.preventDefault();
                (typing ? selected : draft).focus();
            } else if( !typing && event.key.startsWith("Arrow") ) {
                event.preventDefault();
                press(event.key.slice(5));
            }
        }

        dialog.onclick = event => {
            event.stopPropagation(); // The body click handler would close the underlying form.
            if( event.target === dialog ) {
                const rect = dialog.getBoundingClientRect();
                if( event.clientX < rect.left || event.clientX > rect.right ||
                    event.clientY < rect.top || event.clientY > rect.bottom ) close(false);
            }
        };
        dialog.onclose = () => close(false);
        const observer = new MutationObserver(() => {
            if( !dialog.isConnected || (options.target && !options.target.isConnected) ||
                (!styles && (!input.isConnected || document.querySelector(".modal") !== modal)) ) close(false);
        });
        observer.observe(document.documentElement, {childList: true, subtree: true});
        if( modal ) observer.observe(modal, {attributes: true, attributeFilter: ["class"]});
        keyboard = {dialog, press, close, keydown, draft};
        (styles ? root : document.body).appendChild(dialog);
        dialog.showModal();
        draft.focus();
        if( styles && input.selectionStart != null ) draft.setSelectionRange(input.selectionStart, input.selectionEnd);
        else draft.setSelectionRange(draft.value.length, draft.value.length);
        render();
        revealCaret();
        return true;
    }

    // Capture before the menu's document listeners. Swallow releases and auto-repeat
    // even if the opening key or a press of Escape/Enter spans a dialog transition.
    const held = new Set();
    window.addEventListener("keydown", event => {
        if( !event.repeat ) held.delete(event.code);
        if( keyboard ) {
            held.add(event.code);
            event.stopImmediatePropagation();
            keyboard.keydown(event);
        } else if( held.has(event.code) ) {
            event.preventDefault();
            event.stopImmediatePropagation();
        }
    }, true);
    window.addEventListener("keyup", event => {
        if( held.delete(event.code) || keyboard ) event.stopImmediatePropagation();
    }, true);

    return {
        open, bindings,
        active: () => !!keyboard,
        draftFocused: () => !!keyboard && keyboard.dialog.getRootNode().activeElement === keyboard.draft,
        press(action) { if( keyboard ) keyboard.press(action); },
        cancel() { if( keyboard ) keyboard.close(false); }
    };
}

if( typeof module !== "undefined" && module.exports ) module.exports = createPadKeyboard;
else window.padKeyboard = createPadKeyboard();
