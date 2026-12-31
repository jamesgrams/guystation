// Installed only in the top-level station by MainActivity's WebMessagePort bridge.
(function (port, canRecord) {
    if (window !== top || location.pathname !== "/") return;

    // A WebView PermissionRequest has an origin but no user-gesture flag.
    // Allow one audio request following an actual press on Walkie Talkie.
    let button, until = 0;
    function clearPress() { button = null; }
    port.addEventListener("message", event => {
        if (event.data !== "walkie:allowed" && event.data !== "walkie:denied") return;
        canRecord = event.data === "walkie:allowed";
        clearPress();
    });
    port.start();
    function press(e) {
        if (!e.isTrusted || e.repeat) return;
        if (e.type === "click" && (e.detail !== 0 || e.pointerType)) return;
        clearPress();
        if (e.type === "pointerdown" && (!e.isPrimary || e.button !== 0)) return;
        if (e.type === "keydown" && e.key !== "Enter" && e.key !== " ") return;
        if (e.target instanceof Element) button = e.target.closest(".modal #messaging-form:not([hidden]) #walkie-talkie:enabled");
        if (!button || document.hidden || button.dataset.state === "busy" || button.dataset.state === "live") return clearPress();
        until = performance.now() + 3000;
        // Some WebViews reject getUserMedia before onPermissionRequest
        // when Android hasn't granted RECORD_AUDIO yet. Ask Android first.
        if (!canRecord) {
            e.preventDefault();
            e.stopImmediatePropagation();
            port.postMessage("walkie-permission");
        }
    }
    for (const type of ["pointerdown", "keydown", "click"]) addEventListener(type, press, true);
    for (const type of ["pointerup", "pointercancel", "keyup", "pagehide"]) addEventListener(type, clearPress, true);
    addEventListener("blur", clearPress);
    document.addEventListener("visibilitychange", clearPress);
    Object.defineProperty(window, "__gsTakeWalkiePress", {value(prompt = false) {
        const allow = !!button && prompt === !canRecord && button.isConnected &&
            !!button.closest(".modal #messaging-form:not([hidden])") && !document.hidden && performance.now() < until;
        clearPress();
        return allow;
    }});

    addEventListener("click", e => {
        if (!e.isTrusted || e.button !== 0 || !(e.target instanceof Element)) return;
        const link = e.target.closest("#messaging-form a[download], .toast a[download]");
        if (!link) return;
        const url = new URL(link.href, location.href);
        if (url.origin !== location.origin || url.username || url.password || url.search || url.hash ||
                !/^\/message-file\/[a-f0-9]{32}$/.test(url.pathname)) return;
        e.preventDefault();
        port.postMessage("message-file:" + JSON.stringify({path: url.pathname, name: link.download}));
    }, true);
})
