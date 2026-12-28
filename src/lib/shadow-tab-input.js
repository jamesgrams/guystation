"use strict";

const {createShadowBindings} = require("./shadow-controls");

// The viewer sends legacy key codes, with distinct right modifiers and keypad
// Enter. Let Puppeteer translate physical keys into text and shifted symbols.
const keyCodes = {
    8: "Backspace", 9: "Tab", 13: "Enter", 16: "ShiftLeft", 17: "ControlLeft", 18: "AltLeft",
    19: "Pause", 20: "CapsLock", 32: "Space", 33: "PageUp", 34: "PageDown", 35: "End", 36: "Home",
    37: "ArrowLeft", 38: "ArrowUp", 39: "ArrowRight", 40: "ArrowDown", 44: "PrintScreen", 45: "Insert",
    46: "Delete", 91: "MetaLeft", 92: "MetaRight", 106: "NumpadMultiply", 107: "NumpadAdd",
    109: "NumpadSubtract", 110: "NumpadDecimal", 111: "NumpadDivide", 144: "NumLock", 145: "ScrollLock",
    186: "Semicolon", 187: "Equal", 188: "Comma", 189: "Minus", 190: "Period", 191: "Slash",
    192: "Backquote", 219: "BracketLeft", 220: "Backslash", 221: "BracketRight", 222: "Quote",
    1000: "NumpadEnter", 1001: "ShiftRight", 1002: "ControlRight", 1003: "AltRight",
    1004: "AudioVolumeDown", 1005: "AudioVolumeUp", 1006: "AudioVolumeMute"
};
for (let n = 0; n <= 9; n++) {
    keyCodes[48 + n] = "Digit" + n;
    keyCodes[96 + n] = "Numpad" + n;
}
for (let n = 65; n <= 90; n++) keyCodes[n] = "Key" + String.fromCharCode(n);
for (let n = 1; n <= 12; n++) keyCodes[111 + n] = "F" + n;

const modifiers = {16: 8, 1001: 8, 17: 2, 1002: 2, 18: 1, 1003: 1, 91: 4, 92: 4};
const buttons = {mouse1: "left", mouse2: "middle", mouse3: "right"};
const buttonBits = {left: 1, middle: 4, right: 2};

// All events go to this exact target, including when it is a background tab.
// In particular, never focus Chrome, select the TV's active tab or use X input.
function createShadowTabInput({page, onHome, onError, onPointer}) {
    let client, closing, failed = false, lastMove;
    let x = 640, y = 360, heldButtons = 0;
    const heldModifiers = new Set();
    function fail(error) {
        if (closing || failed || page.isClosed()) return;
        failed = true;
        if (onError) onError(error);
    }
    let pending = page.target().createCDPSession().then(session => { client = session; }).catch(fail);
    function enqueue(action) {
        pending = pending.then(() => {
            if (!failed && !page.isClosed()) return action();
        }).catch(fail);
        return pending;
    }
    function mouse(type, extra = {}) {
        let mask = 0;
        for (const code of heldModifiers) mask |= modifiers[code];
        const packet = {x, y, type, buttons: heldButtons, modifiers: mask, ...extra};
        // Coalesce only consecutive moves. A button or key transition must
        // always observe the position at which the viewer sent it.
        if (type === "mouseMoved" && lastMove) {
            Object.assign(lastMove, packet);
            return pending;
        }
        lastMove = type === "mouseMoved" ? packet : null;
        return enqueue(() => {
            if (lastMove === packet) lastMove = null;
            const sent = client.send("Input.dispatchMouseEvent", packet);
            // CDP delivers events in order, but compositor acknowledgments for
            // motion on a hidden tab can arrive seconds later. A held key or a
            // drag must still be released promptly on Home.
            if (type === "mouseWheel" || type === "mouseMoved") sent.catch(fail);
            else return sent;
        });
    }
    const bindings = createShadowBindings({
        system: "browser", onHome,
        // Like the private browser, scroll the page smoothly with the stick.
        onScroll(left, top) {
            return page.evaluate((left, top) => {
                window.scrollBy({left, top, behavior: "instant"});
            }, left, top).catch(() => {}); // The tab may navigate between ticks.
        },
        move(left, top, relative) {
            x = Math.max(0, Math.min(1279, relative ? x + left : left));
            y = Math.max(0, Math.min(719, relative ? y + top : top));
            if (onPointer) onPointer({x: x / 1280, y: y / 720}, relative);
            mouse("mouseMoved", {button: heldButtons & 1 ? "left" : heldButtons & 2 ? "right" : heldButtons & 4 ? "middle" : "none"});
        },
        wheel(dx, dy) { mouse("mouseWheel", {deltaX: dx * 100, deltaY: dy * 100}); },
        send(key, down) {
            const button = buttons[key];
            if (button) {
                if (down) heldButtons |= buttonBits[button];
                else heldButtons &= ~buttonBits[button];
                mouse(down ? "mousePressed" : "mouseReleased", {button, clickCount: 1});
            } else if (keyCodes[key]) {
                lastMove = null;
                if (modifiers[key]) {
                    if (down) heldModifiers.add(key);
                    else heldModifiers.delete(key);
                }
                enqueue(() => down ? page.keyboard.down(keyCodes[key]) : page.keyboard.up(keyCodes[key]));
            }
        }
    });
    return {
        input(message) { bindings.input(message); return pending; },
        release() { bindings.release(); return pending; },
        close() {
            if (!closing) {
                bindings.close();
                closing = pending.then(() => client && client.detach()).catch(() => {});
            }
            return closing;
        }
    };
}

module.exports = {createShadowTabInput};
