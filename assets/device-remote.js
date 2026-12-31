"use strict";

// This remote operates inside the addressed GuyStation page. It never sends
// desktop input or switches to the server's built-in remote on disconnect.
window.deviceRemote = (() => {
    const arrows = {up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", select: "Enter"};
    const codes = {ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Enter: 13, Space: 32,
        Backspace: 8, Delete: 46, Tab: 9, Home: 36, End: 35, PageUp: 33, PageDown: 34};
    let ip, cursor, hide;

    function textField(field) {
        return field.matches("input, textarea") && !field.disabled && !field.readOnly && field.selectionStart !== null;
    }

    // Synthetic key events run the menu's shortcuts but browsers do not edit
    // inputs, navigate tabs or activate a button in response to them.
    function edit(field, text, key) {
        let from = field.selectionStart, to = field.selectionEnd;
        const end = field.value.length;
        if (["ArrowLeft", "ArrowRight", "End", "Home"].includes(key)) {
            const at = key === "Home" ? 0 : key === "End" ? end : key === "ArrowLeft"
                ? Math.max(0, from - (from === to ? 1 : 0)) : Math.min(end, to + (from === to ? 1 : 0));
            field.setSelectionRange(at, at);
            return;
        }
        if (key === "Backspace" && from === to) from = Math.max(0, from - 1);
        if (key === "Delete" && from === to) to = Math.min(end, to + 1);
        if (field.maxLength >= 0) text = text.slice(0, Math.max(0, field.maxLength - end + to - from));
        field.setRangeText(text, from, to, "end");
        field.dispatchEvent(new Event("input", {bubbles: true}));
    }

    function press(key) {
        const el = document.activeElement || document.body;
        const keyCode = codes[key] || key.toUpperCase().charCodeAt(0);
        const code = /^[a-z]$/i.test(key) ? "Key" + key.toUpperCase() : /^\d$/.test(key) ? "Digit" + key : key;
        const name = key === "Space" ? " " : key;
        const event = type => new KeyboardEvent(type, {key: name, code, keyCode, which: keyCode, bubbles: true, cancelable: true});
        if (el.dispatchEvent(event("keydown"))) {
            if (textField(el) && (name.length === 1 || ["ArrowLeft", "ArrowRight", "Home", "End", "Delete", "Backspace"].includes(key))) {
                edit(el, name.length === 1 ? name : "", key);
            } else if ((key === "Enter" || key === "Space") && el.matches("button, a[href], input[type=checkbox]")) {
                el.click();
            } else if (key === "Tab") {
                const panel = document.querySelector(".modal") || document;
                const choices = [...panel.querySelectorAll("input, button, a[href], select, textarea, [tabindex]")]
                    .filter(node => !node.disabled && node.tabIndex >= 0 && node.getClientRects().length);
                if (choices.length) choices[(choices.indexOf(el) + 1) % choices.length].focus();
            } else if (el.matches("select") && ["ArrowUp", "ArrowDown"].includes(key)) {
                const next = el.selectedIndex + (key === "ArrowUp" ? -1 : 1);
                if (el.options[next] && !el.options[next].disabled) {
                    el.selectedIndex = next;
                    el.dispatchEvent(new Event("change", {bubbles: true}));
                }
            }
        }
        (el.isConnected ? el : document).dispatchEvent(event("keyup"));
    }

    function point({dx, dy, click}) {
        if (!cursor) {
            cursor = document.createElement("div");
            cursor.id = "device-remote-pointer";
            cursor.setAttribute("aria-hidden", "true");
            cursor.style.cssText = "position:fixed;pointer-events:none;z-index:2147483647;width:14px;height:14px;" +
                "background:white;border:2px solid #222;border-radius:50%;box-shadow:0 0 5px #0008;transform:translate(-50%,-50%)";
            cursor.x = innerWidth / 2;
            cursor.y = innerHeight / 2;
        }
        const parent = document.fullscreenElement || document.body;
        if (cursor.parentNode !== parent) parent.appendChild(cursor);
        const scale = Math.max(.5, innerWidth / 1920);
        cursor.x = Math.min(innerWidth - 1, Math.max(0, cursor.x + dx * scale));
        cursor.y = Math.min(innerHeight - 1, Math.max(0, cursor.y + dy * scale));
        cursor.style.left = cursor.x + "px";
        cursor.style.top = cursor.y + "px";
        clearTimeout(hide);
        hide = setTimeout(() => cursor.remove(), 3500);
        const hit = document.elementFromPoint(cursor.x, cursor.y);
        if (!hit) return;
        const mouse = type => new MouseEvent(type, {bubbles: true, cancelable: true,
            clientX: cursor.x, clientY: cursor.y, button: click === "right" ? 2 : 0, detail: click ? 1 : 0});
        hit.dispatchEvent(mouse("mousemove"));
        if (click === "right") hit.dispatchEvent(mouse("contextmenu"));
        else if (click === "left") {
            const control = hit.closest("input, button, a, select, textarea, [tabindex]");
            if (control) control.focus({preventScroll: true});
            hit.dispatchEvent(mouse("click"));
        }
    }

    async function receive({action, value, target}) {
        if (document.querySelector(".modal #tv-remotes-form")) return {active: false};
        const status = () => controlStationMedia("status", true);
        const state = await status();
        if (!state.target || (target && target !== state.target)) throw new Error("The player changed. Reopen the remote.");
        if (action === "pointer") {
            point(value);
            return {sent: true};
        }
        if (action === "text") {
            const field = document.activeElement;
            if (!field || !textField(field)) throw new Error("Select a text field on the other device first.");
            edit(field, value);
            return {sent: true};
        }
        const key = action === "key" ? value : arrows[action];
        if (key && state.target === "menu") {
            press(key);
            return status();
        }
        const command = action === "key" ? mediaActionForKey(key) : action;
        return command && command !== "status" ? controlStationMedia(command, true) : state;
    }

    function attach(socket) {
        const register = () => socket.emit("device-remote-register", address => { ip = address; });
        socket.on("connect", register);
        if (socket.connected) register();
        socket.on("disconnect", () => {
            ip = null;
            if (cursor) cursor.remove();
        });
        socket.on("device-remote", async (command, reply) => {
            if (typeof reply !== "function") return;
            try { reply({...await receive(command), visible: !document.hidden}); }
            catch (error) { reply({error: error.message || "Could not control this GuyStation page."}); }
        });
    }

    return {attach, get ip() { return ip; }};
})();
