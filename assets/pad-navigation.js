"use strict";

// The gamepad poll in index.js owns input. This layer handles only the
// library and its dialogs, never a running game, player or live stream.
window.padNavigation = (() => {
    const defaults = joyMapping;
    const parents = new WeakMap();
    const names = {
        "quit-game": "Quit Game", "go-home": "Home", "add-game": "Add Game",
        "update-game": "Update Game", "delete-game": "Delete Game",
        "add-save": "Add Save", "update-save": "Update Save", "change-save": "Change Save",
        "delete-save": "Delete Save", "power-options": "Power Options",
        "remote-media": "Open Media or Screenshots", "joypad-config": "Joypad Configuration",
        "browser-controls": "Browser Controls", messaging: "Messages", "picture-in-picture": "Picture-in-Picture",
        "previous-screenshot": "Previous Screenshot", "next-screenshot": "Next Screenshot",
        "scroll-up": "Scroll Up", "scroll-down": "Scroll Down", "go-back": "Back", "go-forward": "Forward",
        "add-tab": "New Tab", "pause-pip": "Pause", "play-pip": "Play", "toggle-fs-pip": "Fullscreen"
    };
    const directions = {Left: "Axis X-", Right: "Axis X+", Up: "Axis Y-", Down: "Axis Y+"};
    const buttons = ["A", "Start", "B", "X", "Y", "L", "R"];
    const cache = new Map();
    const activators = new Map();
    let refocusing = false;
    let owner = null, available = false, transitioning = false;
    let panel, selected, trayItem, hints, hintTimer, repeat = {};
    let editing, recording, recordTimer;
    const holdTime = 500;
    let padPress, keyPress;
    const keyboard = () => window.padKeyboard && padKeyboard.active();

    function canHold(button) {
        return button && button.matches && button.matches("#go-home, #quit-game") && button.closest("#functions.open") &&
            !button.matches(":disabled, .inactive") && !makingRequest && !disableMenuControls && !gameInputActive;
    }

    // EZ Config may have saved only part of a profile, or an empty one.
    // Fill unused controls per device without modifying the stored profile.
    function bindings(pad) {
        const layout = pad.mapping === "standard" ? "standard" : "raw";
        const id = layout + pad.id;
        const saved = cache.get(id);
        if( saved && saved.source === joyMapping ) return saved.map;
        const map = padKeyboard.bindings(pad, joyMapping === defaults ? {} : joyMapping, defaults);
        cache.set(id, {map, source: joyMapping});
        return map;
    }

    function controls(root) {
        return Array.from(root.querySelectorAll("button, input, select, textarea, a[href], [role=button], .browser-tab, .browser-tab-quit, #add-tab"))
            .filter(el => !el.matches(":disabled, .inactive, [type=hidden]") &&
                !el.closest("[hidden], .hidden, [inert]") && el.getClientRects().length &&
                getComputedStyle(el).visibility !== "hidden");
    }

    function initial(items) {
        return items.find(el => el.id === "open-settings" || el.matches(".tv-toolbar select")) ||
            items.find(el => !el.matches(".tv-close, #quit-game, #delete-game, #delete-save")) || items[0];
    }

    // Use the actual rows so the same directions work on a wide TV, a
    // stacked tray, and mixed grids such as the remote's directional pad.
    function neighbor(items, direction) {
        const horizontal = direction === "Left" || direction === "Right";
        const sign = direction === "Left" || direction === "Up" ? -1 : 1;
        const tray = panel.id === "functions";
        // Cocoa can be a single strip or several rows, including two
        // sections side by side. Follow the visible order across row ends.
        if( tray && horizontal ) {
            const rowOrder = items.map(el => ({el, box: el.getBoundingClientRect()}))
                .sort((a, b) => a.box.top - b.box.top || a.box.left - b.box.left);
            const index = rowOrder.findIndex(item => item.el === selected);
            return rowOrder[(index + sign + rowOrder.length) % rowOrder.length].el;
        }
        const rect = selected.getBoundingClientRect();
        let best, score = Infinity;
        let wrap, wrapDistance = 0, wrapOffset;
        for( const el of items ) {
            if( el === selected ) continue;
            const box = el.getBoundingClientRect();
            const dx = (box.left + box.right - rect.left - rect.right) / 2;
            const dy = (box.top + box.bottom - rect.top - rect.bottom) / 2;
            const distance = sign * (horizontal ? dx : dy);
            // At the top or bottom of the tray, use the closest column
            // on the opposite row. Dialogs keep their existing boundaries.
            if( tray && distance < -3 && (distance < wrapDistance ||
                (distance === wrapDistance && Math.abs(dx) < wrapOffset)) ) {
                wrap = el;
                wrapDistance = distance;
                wrapOffset = Math.abs(dx);
            }
            if( distance < 4 ) continue;
            const sameRow = Math.min(rect.bottom, box.bottom) - Math.max(rect.top, box.top) > 3;
            if( horizontal !== sameRow ) continue;
            const cost = horizontal ? distance : distance + Math.abs(dx) * .45;
            if( cost < score ) { best = el; score = cost; }
        }
        return best || wrap;
    }

    function section(step) {
        const groups = Array.from(panel.children).map(controls).filter(items => items.length);
        const index = groups.findIndex(items => items.includes(selected));
        return groups[(index + step + groups.length) % groups.length][0];
    }

    function label(el) {
        if( !el ) return "";
        if( el.matches(".browser-tab-quit") ) return "Close Tab";
        if( el.matches(".browser-tab") ) return el.firstChild.textContent;
        const field = el.closest("label");
        const caption = field && field.querySelector("span");
        return names[el.id] || el.getAttribute("aria-label") || (caption && caption.innerText) ||
            el.title || el.innerText || el.placeholder || "";
    }

    function showHints() {
        if( !hints ) {
            hints = document.createElement("div");
            hints.id = "pad-hints";
            hints.setAttribute("aria-live", "polite");
            document.body.appendChild(hints);
        }
        clearTimeout(hintTimer);
        hints.hidden = keyboard() || owner === null;
        if( hints.hidden ) return;
        const tray = panel && panel.id === "functions";
        const adjust = selected && selected.matches("select, input[type=range]");
        const action = recording ? "Press a button or move a stick" : label(selected);
        let keys = [["A", "Select"], ["B", "Back"]];
        if( !panel ) keys = [["A", "Launch"], ["B", "Back"], ["X", "Menu"], ["Y", "Search"]];
        else if( recording ) keys = [];
        else if( editing ) keys = [["↔", "Change"], ["A", "Apply"], ["B", "Cancel"]];
        else if( tray && canHold(selected) ) keys.push(["Hold A", selected.id === "go-home" ? "Choose Device" : "Running Management"]);
        else if( tray ) keys.push(["L/R", "Section"], ["Y", "Library"]);
        else if( adjust ) keys.push(["↔", "Change"]);
        else if( selected && selected.matches("[data-ez-button] input") ) keys.push(["X", "Clear"], ["Y", "Key"]);
        else if( selected && selected.matches("[data-virtual-button] input") ) keys.push(["X", "Reset"]);
        hints.textContent = "";
        if( action ) hints.appendChild(document.createElement("strong")).textContent = action;
        for( const [key, text] of keys ) {
            const item = hints.appendChild(document.createElement("span"));
            item.appendChild(document.createElement("kbd")).textContent = key;
            item.append(text);
        }
        positionHints();
        if( !panel ) hintTimer = setTimeout(dismiss, 4500);
    }

    function positionHints() {
        if( hints ) hints.style.bottom = panel && panel.id === "functions" ? panel.offsetHeight + 10 + "px" : "";
    }
    const resize = typeof ResizeObserver === "function" && new ResizeObserver(positionHints);

    function highlight(el) {
        if( selected ) selected.classList.remove("pad-focus");
        selected = el;
        if( el ) {
            el.classList.add("pad-focus");
            if( panel.id === "functions" ) trayItem = el;
            const area = panel.getBoundingClientRect();
            const rect = el.getBoundingClientRect();
            if( rect.top < area.top + 8 ) panel.scrollTop -= area.top + 8 - rect.top;
            else if( rect.bottom > area.bottom - 8 ) panel.scrollTop += rect.bottom - area.bottom + 8;
            if( rect.left < area.left + 8 ) panel.scrollLeft -= area.left + 8 - rect.left;
            else if( rect.right > area.right - 8 ) panel.scrollLeft += rect.right - area.right + 8;
        }
        showHints();
    }

    function stopEditing(restore) {
        if( editing ) {
            if( editing.binding ) {
                selected.remove();
                selected = editing.binding;
                selected.hidden = false;
                selected.classList.add("pad-focus");
            } else if( restore && selected ) selected.value = editing.value;
            editing = null;
        }
        if( recording ) {
            clearTimeout(recordTimer);
            pendingDpadAxis = null;
            recording.blur();
            recording = null;
        }
    }

    function clearPanel() {
        observer.disconnect();
        padPress = null;
        if( resize ) resize.disconnect();
        stopEditing(true);
        if( selected ) selected.classList.remove("pad-focus");
        if( panel ) panel.classList.remove("pad-active");
        selected = panel = null;
    }

    function dismiss() {
        if( owner === null ) return;
        clearPanel();
        owner = null;
        repeat = {};
        if( hints ) hints.hidden = true;
    }

    // Watch only the open panel. Some forms replace controls when a server
    // response arrives, or when changing system, folder or TV.
    const observer = new MutationObserver(() => {
        if( !panel ) return;
        if( panel.querySelector("#remote-media-form") ||
            (panel.querySelector(".screencast-wrapper") && !panel.querySelector("#browser-controls-form")) ) return dismiss();
        // startRequest temporarily disables modal buttons. Keep the return
        // position until the next dialog has recorded its parent.
        if( makingRequest && selected && panel.contains(selected) && selected.matches("button.inactive") ) return;
        const items = controls(panel);
        if( !items.includes(selected) || (selected.matches(".tv-close") && items.length > 1) ) {
            stopEditing(false);
            const tab = selected && selected.closest(".browser-tab");
            const replacement = tab && items.find(item => item.matches(".browser-tab") && item.dataset.id === tab.dataset.id);
            const picker = selected && selected.closest("#player-icons") && panel.querySelector('[aria-controls="player-icons"]');
            highlight(picker || replacement || initial(items));
        }
    });

    function syncPanel(restore) {
        const next = document.querySelector(".modal") || document.querySelector("#functions.open");
        if( panel === next && !restore ) return;
        clearPanel();
        panel = next;
        if( !panel ) return showHints();
        panel.classList.add("pad-active");
        if( resize ) resize.observe(panel);
        const items = controls(panel);
        const previous = restore || (panel.id === "functions" && trayItem);
        highlight(items.includes(previous) ? previous : initial(items));
        observer.observe(panel, {subtree: true, childList: true, attributes: true, attributeFilter: ["hidden", "disabled", "class"]});
    }

    // A press belongs to exactly one surface. Block only inputs still down
    // so a fresh Back works even during the previous panel's animation.
    function changed() {
        if( owner === null ) return;
        transitioning = true;
        repeat = {};
        for( const i of Object.keys(gamepadButtonsDown) ) {
            const down = gamepadButtonsDown[i];
            if( down ) heldGameInputs[i] = Object.keys(down).filter(key => down[key]);
        }
        profileTaps.length = heldMenuLaunches.length = gamepadMenuRepeats.length = 0;
        menuLaunchTaps.clear();
        syncPanel();
    }

    // Only these dialogs replace another form. Reuse the actual form so
    // unsaved selections and listeners survive Back without relaunching it.
    function rememberParent(form) {
        if( !panel || !panel.matches(".modal") || !["settings-form", "are-you-sure", "save-history-form",
            "player-profiles", "player-editor"].includes(form.id) ) return;
        const previous = panel.firstElementChild;
        if( previous && ["power-options-form", "delete-game-form", "delete-save-form", "change-save-form",
            "save-history-form", "pad-library", "player-profiles"].includes(previous.id) ) {
            parents.set(form, {form: previous, selected, scroll: panel.scrollTop});
        }
    }

    function back() {
        if( !panel ) {
            if( currentSearch ) {
                clearSearch();
                redraw(null, null, null, null, null, null, true, true);
                return;
            }
            const row = document.querySelector(".system.selected .game.selected");
            if( !row ) return;
            const path = parentsStringToArray(row.getAttribute("data-parents") || "");
            if( path.length ) selectMenuFolder(gameSourceSystem(row), path);
            else if( row.matches("[data-is-folder].children-showing") ) toggleMenuFolder(row);
        } else if( panel.id === "functions" ) {
            closeMenu();
        } else {
            const expanded = panel.querySelector('.tv-row button[aria-expanded=true], button[aria-controls="player-icons"][aria-expanded=true]');
            if( expanded ) {
                expanded.click();
                return highlight(expanded);
            }
            const cancel = panel.querySelector(".pad-cancel") || panel.querySelector(".tv-editor button[type=button]");
            if( cancel ) return cancel.click();
            const prior = parents.get(panel.firstElementChild);
            if( !prior ) return closeModal();
            launchModal(prior.form);
            panel.scrollTop = prior.scroll;
            syncPanel(prior.selected);
        }
    }

    // Keep the editor mounted while confirming. The TV editor owns an
    // in-flight request and aborts it when the surrounding modal closes.
    function confirmAction(message, accept) {
        const editor = panel.firstElementChild;
        const prior = selected;
        const question = document.createElement("div");
        const cancel = createButton("Cancel", restore);
        cancel.className = "pad-cancel";
        function restore() {
            question.remove();
            editor.hidden = false;
            if( panel && panel.contains(prior) ) highlight(prior);
        }
        question.append(createFormTitle("Are You Sure?"), createWarning(message), cancel,
            createButton("Delete", () => { restore(); accept(); }));
        editor.hidden = true;
        panel.appendChild(question);
        highlight(cancel);
        changed();
    }

    function openKeyboard(input) {
        if( input.id === "search" ) clearTimeout(searchTimeout);
        if( padKeyboard.open(input, () => {
            changed();
            if( owner !== null ) showHints();
        }) ) {
            changed();
            hints.hidden = true;
        }
    }

    // Make the header and system actions outside Cocoa's tray accessible by controller.
    function library() {
        const shelf = document.querySelector(".system.selected");
        const form = document.createElement("div");
        form.id = "pad-library";
        form.appendChild(createFormTitle("Library"));
        const sort = document.createElement("select");
        sort.id = "pad-sort";
        for( const [value, name] of [["", "Title"], ["totalPlaytime", "Playtime"], ["mostRecentPlaytime", "Last Played"]] ) {
            sort.add(new Option(name, value));
        }
        sort.value = localStorage.guystationMenuSort || "";
        sort.onchange = () => setMenuSort(sort.value);
        form.appendChild(addLabel(sort, "Sort By"));
        if( window.playerProfiles ) form.appendChild(createButton("Players", window.playerProfiles.display));
        const system = shelf && shelf.dataset.system;
        if( shelf && !shelf.hasAttribute("data-is-recent") && !shelf.hasAttribute("data-is-favorites") &&
            system !== "media" && !remoteModeAppliesToSystem(system) ) {
            form.appendChild(createButton("Open " + (shelfNames[system] || system), () => {
                closeModal();
                closeMenu();
                launchGame(system, null, []);
            }));
        }
        launchModal(form);
    }

    function changeValue(delta) {
        if( selected.tagName === "SELECT" ) {
            const options = Array.from(selected.options).filter(o => !o.disabled && !o.hidden);
            if( !options.length ) return;
            const index = options.indexOf(selected.options[selected.selectedIndex]);
            selected.selectedIndex = options[(index + delta + options.length) % options.length].index;
        } else if( delta < 0 ) selected.stepDown();
        else selected.stepUp();
        if( !editing ) commitValue();
        showHints();
    }

    function commitValue() {
        const el = selected;
        if( editing && editing.binding ) {
            appendEzBinding(editing.binding, "key(" + el.value + ")");
            return stopEditing(false);
        }
        editing = null;
        el.dispatchEvent(new Event("input", {bubbles: true}));
        el.dispatchEvent(new Event("change", {bubbles: true}));
    }

    function chooseKey() {
        const select = document.createElement("select");
        select.setAttribute("aria-label", "Keyboard Key");
        for( const [key, name] of Object.entries(KEYCODE_MAP) ) select.add(new Option(name, key));
        const previous = selected.value.match(/key\((\d+)\)/);
        if( previous && KEYCODE_MAP[previous[1]] ) select.value = previous[1];
        editing = {binding: selected};
        selected.hidden = true;
        selected.after(select);
        highlight(select);
    }

    function activate() {
        const el = selected;
        if( el.matches("select, input[type=range]") ) {
            editing = {value: el.value};
            return showHints();
        }
        if( el.closest("[data-ez-button], [data-virtual-button]") ) {
            if( EZ_EMULATOR_CONFIG_BUTTONS[el.parentElement.dataset.ezButton] === "Screenshot" ) {
                return chooseKey();
            }
            recording = el;
            el.focus({preventScroll: true});
            recordTimer = setTimeout(() => { stopEditing(false); showHints(); }, 8000);
            return showHints();
        }
        if( el.type === "file" && navigator.userActivation && !navigator.userActivation.isActive ) {
            return createToast("Choose the file with a mouse, touchscreen or keyboard");
        }
        if( el.matches("textarea, input") && !el.matches("[type=checkbox], [type=radio], [type=file], [type=button], [type=submit]") ) {
            return openKeyboard(el);
        }
        if( el.matches("#are-you-sure button:first-of-type") && parents.has(el.parentElement) ) return back();
        if( el.id === "delete-profile" ) {
            return confirmAction("Delete the selected controller profile?", deleteEzProfile);
        }
        if( el.id === "launch-game" && !document.querySelector(".system.selected .game.selected[data-is-folder]") ) closeMenu();
        el.click();
    }

    function navigate(action) {
        if( keyboard() ) return padKeyboard.press(action);
        if( editing ) {
            if( action === "B" ) stopEditing(true);
            else if( action === "A" || action === "Start" ) commitValue();
            else if( directions[action] ) changeValue(action === "Left" || action === "Up" ? -1 : 1);
            return showHints();
        }
        if( action === "B" ) return back();
        if( action === "Y" && panel && panel.id === "functions" ) return library();
        if( action === "X" && (!panel || panel.id === "functions") ) {
            if( !panel ) trayItem = null;
            return document.querySelector(".player-wrapper").click();
        }
        if( !panel ) {
            if( action === "Y" ) openKeyboard(document.getElementById("search"));
            return;
        }
        const items = controls(panel);
        if( !items.includes(selected) ) return highlight(initial(items));
        if( action === "Y" && selected.matches("[data-ez-button] input") ) return chooseKey();
        if( action === "X" && selected.matches("[data-ez-button] input, [data-virtual-button] input") ) {
            selected.value = selected.parentElement.dataset.virtualButton || "";
            selected.dispatchEvent(new Event("change", {bubbles: true}));
            return;
        }
        if( action === "A" || action === "Start" ) return activate();
        if( panel.id === "functions" && (action === "L" || action === "R") ) {
            return highlight(section(action === "L" ? -1 : 1));
        }
        if( !directions[action] ) return;
        const next = neighbor(items, action);
        if( !next && (action === "Left" || action === "Right") && selected.matches("select, input[type=range]") &&
            !selected.closest(".tv-row") ) return changeValue(action === "Left" ? -1 : 1);
        if( next ) highlight(next);
    }

    function poll(pads, focused, enabled) {
        available = focused && enabled;
        transitioning = available && refocusing;
        if( !focused && owner !== null && (panel || keyboard()) ) refocusing = true;
        if( available ) refocusing = false;
        for( const [index, key] of activators ) {
            if( !pads[index] || !pads[index].buttons || !buttonPressed(pads[index].buttons[key]) ) activators.delete(index);
        }
        if( owner !== null && (!available || !pads[owner] || pads[owner].connected === false) ) {
            if( keyboard() ) padKeyboard.cancel();
            dismiss();
        }
    }

    function handle(pad, index, now, menu) {
        if( !available ) return false;
        if( transitioning ) {
            // A later controller in the same poll was not sampled at the time
            // the first player changed panels.
            const down = gamepadButtonsDown[index];
            heldGameInputs[index] = Object.keys(down).filter(key => down[key]);
            return true;
        }
        const tray = document.getElementById("functions").classList.contains("open");
        const modal = !menu && document.querySelector(".modal");
        if( !menu && !modal && !keyboard() ) return false;
        const exclusive = tray || modal || keyboard();
        if( exclusive && owner !== null && index !== owner ) return true;
        // Pointer-focused binding inputs retain their original automatic capture.
        if( modal && !panel && document.activeElement.closest("[data-ez-button], [data-virtual-button]") ) return false;
        if( recording ) {
            const form = recording.closest("#joypad-config-form");
            if( !form || document.activeElement !== recording ) stopEditing(false);
            else if( captureGamepadBinding(form, pad, index, now, true) ) {
                const items = controls(panel);
                stopEditing(false);
                highlight(items[items.indexOf(selected) + 1] || selected);
                changed();
            }
            return true;
        }
        const pressed = gamepadButtonsPressed[index], down = gamepadButtonsDown[index];
        const ignored = heldGameInputs[index];
        const map = bindings(pad);
        function matches(name, state) {
            return map[name] && map[name].some(key => state[key] && !(ignored && ignored.includes(String(key))));
        }
        if( !menu && ignored ) heldGameInputs[index] = ignored.filter(key => down[key]);
        let action = buttons.find(name => matches(name, pressed));
        if( action === "A" || action === "Start" ) {
            // A stream starts with a fresh gamepad snapshot. Do not replay
            // the press used to launch it as the game's first button.
            const key = map[action].find(key => pressed[key]);
            if( /^\d+$/.test(key) ) activators.set(index, Number(key));
        }
        if( exclusive ) {
            const direction = Object.keys(directions).find(name => matches(name, down) || matches(directions[name], down));
            if( !action && shouldRepeatMenuMove(repeat, direction, now) ) action = direction;
        } else {
            if( !action ) action = Object.keys(directions).find(name => matches(name, pressed) || matches(directions[name], pressed));
            if( !["B", "X", "Y"].includes(action) ) {
                if( action ) { owner = index; showHints(); }
                return false;
            }
        }
        // Home and Stop cannot fire on button-down. In particular, tapping
        // Stop quits the game that a hold is meant to manage.
        if( padPress ) {
            const {button, key, time} = padPress;
            if( action || selected !== button || !canHold(button) ) padPress = null;
            else if( !down[key] || now - time >= holdTime ) {
                padPress = null;
                if( now - time >= holdTime ) openHeldMenuAction(button);
                else button.click();
                return true;
            }
        }
        if( !action || makingRequest ) return !!exclusive;
        owner = index;
        syncPanel();
        if( !hints ) showHints();
        if( (action === "A" || action === "Start") && !keyboard() && canHold(selected) ) {
            padPress = {button: selected, key: map[action].find(key => pressed[key]), time: now};
            return true;
        }
        navigate(action);
        return true;
    }

    function pointer() {
        if( !keyboard() ) dismiss();
    }
    document.addEventListener("pointerdown", pointer, true);
    document.addEventListener("pointermove", pointer, true);
    document.addEventListener("wheel", pointer, true);
    // Suppress native Enter clicks and key repeat even if a hold moves
    // focus into a dialog before the user releases the key.
    function cancelKeyPress() {
        if( !keyPress ) return;
        clearTimeout(keyPress.timer);
        keyPress.timer = null;
    }
    document.addEventListener("focusout", cancelKeyPress);
    window.addEventListener("blur", () => {
        cancelKeyPress();
        padPress = null;
    });
    document.addEventListener("keydown", event => {
        if( (event.key === "Enter" || event.key === " ") &&
            ((event.repeat && keyPress && keyPress.key === event.key) || canHold(event.target)) ) {
            event.preventDefault();
            event.stopImmediatePropagation();
            if( event.repeat ) return;
            pointer();
            cancelKeyPress();
            const button = event.target;
            keyPress = {key: event.key, button, timer: setTimeout(() => {
                keyPress.timer = null;
                if( document.activeElement === button && canHold(button) ) openHeldMenuAction(button);
            }, holdTime)};
            return;
        }
        cancelKeyPress();
        if( event.key === "Escape" && panel && !recording && !keyboard() ) {
            event.preventDefault();
            event.stopImmediatePropagation();
            if( !event.repeat && !makingRequest ) navigate("B");
        } else pointer();
    }, true);
    document.addEventListener("keyup", event => {
        if( !keyPress || event.key !== keyPress.key ) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        const {button, timer} = keyPress;
        clearTimeout(timer);
        keyPress = null;
        if( timer && document.activeElement === button && canHold(button) ) button.click();
    }, true);
    window.addEventListener("resize", () => { if( panel ) highlight(selected); });
    return {bindings, poll, handle, changed, rememberParent, confirmAction, consumed: (index, key) => activators.get(index) === key};
})();
