// Leave the real menu in place so waking always restores the same selection.
window.guystationScreensaver = (function() {
    "use strict";
    let lastInput, delay, timer, canvas, stopScene, previewForm, suppressUntil = 0;
    const wakeKeys = new Set();

    function busy() {
        return document.hidden || !document.hasFocus() || gameInputActive || hostCapture ||
            screencastViewerId || shadowViewer || voiceRecording || (isServer && fullscreenPip) ||
            (window.screenMirror && window.screenMirror.active()) ||
            (window.devicePip && window.devicePip.receiving()) ||
            (window.padKeyboard && window.padKeyboard.active());
    }

    function reset() {
        lastInput = performance.now();
        if( !canvas ) return;
        if( stopScene ) stopScene();
        canvas.remove();
        canvas = stopScene = previewForm = null;
        if( !delay ) clearInterval(timer);
    }

    function show(form) {
        if( canvas || busy() ) return;
        previewForm = form;
        canvas = document.createElement("canvas");
        canvas.id = "screensaver";
        canvas.setAttribute("aria-hidden", "true");
        document.body.appendChild(canvas);
        try {
            stopScene = drawScreensaver(canvas);
            if( !delay ) timer = setInterval(check, 1000);
        } catch(error) {
            reset();
            console.error("Could not start the screensaver", error);
        }
    }

    function check() {
        if( busy() || (previewForm ? !previewForm.isConnected :
            disableMenuControls || makingRequest || isInteractionHappening()) ) return reset();
        if( !canvas && delay && performance.now() - lastInput >= delay ) show();
    }

    function configure() {
        clearInterval(timer);
        delay = screensaverIdleMinutes() * 60000;
        reset();
        if( delay ) timer = setInterval(check, 1000);
    }

    function activity(now) {
        lastInput = now;
        if( canvas ) {
            reset();
            // Touch can generate a click, and a controller can also emit
            // a keyboard event. Consume the whole gesture once.
            suppressUntil = now + 250;
        }
        return now < suppressUntil;
    }

    function input(event) {
        const key = event.code || event.key;
        const release = event.type === "keyup";
        if( release && !wakeKeys.has(key) ) return;
        if( event.type === "keydown" && !event.repeat ) wakeKeys.delete(key);
        if( !activity(performance.now()) && !wakeKeys.has(key) ) return;
        if( release ) wakeKeys.delete(key);
        else if( event.type === "keydown" ) wakeKeys.add(key);
        if( event.cancelable ) event.preventDefault();
        event.stopImmediatePropagation();
    }

    function watch() {
        if( delay !== undefined ) return;
        configure();
        for( const type of ["keydown", "keyup", "pointermove", "pointerdown", "mousedown", "mousemove",
            "click", "contextmenu", "wheel", "touchstart", "touchmove", "touchend"] ) {
            window.addEventListener(type, input, {capture: true, passive: false});
        }
        for( const type of ["focus", "blur", "pagehide"] ) window.addEventListener(type, reset);
        document.addEventListener("visibilitychange", reset);
        window.addEventListener("screensaverchange", configure);
        window.addEventListener("storage", event => {
            if( !event.key || event.key === "guystationScreensaverMinutes" ) configure();
        });
    }

    return {watch, reset, controller: activity, preview() {
        const form = document.getElementById("screensaver-minutes");
        if( form ) show(form);
    }};
})();
