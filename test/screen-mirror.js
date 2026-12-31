"use strict";

const assert = require("assert");
const http = require("http");
const puppeteer = require("puppeteer");
const createSocketServer = require("../src/lib/socket-server");

// Two real browser contexts and the production signaling path. Only the OS
// screen picker is replaced, so the test never captures the user's desktop.
async function run() {
    const server = http.createServer((req, res) => {
        res.setHeader("Content-Type", "text/html");
        res.end('<!doctype html><meta name="viewport" content="width=device-width"><body><button id="cast-screen"><svg></svg></button>');
    });
    const io = createSocketServer(server);
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const errors = [];
    let browser;
    async function device(tv) {
        const context = await browser.createIncognitoBrowserContext();
        const page = await context.newPage();
        page.on("pageerror", error => errors.push(error.message));
        page.setDefaultTimeout(9000);
        await page.setViewport(tv ? {width: 1024, height: 640} : {width: 360, height: 740, isMobile: true, hasTouch: true});
        await page.goto("http://127.0.0.1:" + server.address().port);
        await page.addStyleTag({path: require.resolve("../assets/index.css")});
        for (const name of ["socket.io", "index", "screen-mirror"]) {
            await page.addScriptTag({path: require.resolve("../assets/" + name + ".js")});
        }
        await page.evaluate(tv => {
            isServer = tv;
            if (tv) localStorage.guystationCastTVName = "GuyStation TV";
            socket = io.connect();
            screenMirror.attach(socket);
            document.querySelector("#cast-screen").onclick = () => screenMirror.open();
            window.source = () => {
                const canvas = document.createElement("canvas");
                canvas.width = 320;
                canvas.height = 180;
                const ctx = canvas.getContext("2d");
                window.paint = "#e52524";
                const interval = setInterval(() => {
                    ctx.fillStyle = paint;
                    ctx.fillRect(0, 0, 320, 180);
                }, 50);
                const stream = canvas.captureStream(20);
                const audio = new AudioContext();
                const output = audio.createMediaStreamDestination();
                stream.addTrack(output.stream.getAudioTracks()[0]);
                window.cleanup = () => { clearInterval(interval); audio.close(); };
                return stream;
            };
            window.requests = 0;
            navigator.mediaDevices.getDisplayMedia = async options => {
                ++requests;
                window.display = source();
                if (!options.audio) display.removeTrack(display.getAudioTracks()[0]);
                return display;
            };
        }, tv);
        await page.waitForFunction(() => socket.connected);
        return page;
    }
    async function choose(page, sound = true) {
        await page.evaluate(() => screenMirror.open());
        await page.waitForFunction(() => document.querySelector(".modal #mirror-destination").value);
        assert(await page.$eval(".modal #mirror-picker", form => form.scrollWidth <= form.clientWidth));
        if (!sound) await page.click(".modal #mirror-picker input[type=checkbox]");
        await page.click(".modal #mirror-share-screen");
    }
    async function watch(page) {
        await page.waitForFunction(() => {
            const v = document.querySelector(".modal #mirror-viewer video");
            return v && v.videoWidth === 320 && !v.paused;
        });
        assert(!await page.$("#mirror-invite"));
    }
    async function pixel(page, channel) {
        await page.waitForFunction(channel => {
            const canvas = document.createElement("canvas");
            const ctx = canvas.getContext("2d");
            ctx.drawImage(document.querySelector(".modal #mirror-viewer video"), 0, 0);
            return ctx.getImageData(1, 1, 1, 1).data[channel] > 160;
        }, {}, channel);
    }
    async function cameraRoll(sender, receiver) {
        // The Android chooser returns a local File. Produce both files here so
        // no user media, camera, microphone or external test assets are needed.
        await sender.evaluate(async () => {
            window.galleryEvents = [];
            window.GuyStationMirror = {playbackAudio: true, postMessage: event => galleryEvents.push(event)};
            const canvas = document.createElement("canvas");
            canvas.width = 320;
            canvas.height = 180;
            const context = canvas.getContext("2d");
            context.fillStyle = "#1818e8";
            context.fillRect(0, 0, 320, 180);
            const blob = await new Promise(resolve => canvas.toBlob(resolve));
            window.photo = new File([blob], "blue.png", {type: "image/png"});
            const stream = canvas.captureStream(15);
            const audio = new AudioContext();
            const output = audio.createMediaStreamDestination();
            const tone = audio.createOscillator();
            tone.connect(output);
            tone.start();
            stream.addTrack(output.stream.getAudioTracks()[0]);
            const recorder = new MediaRecorder(stream, {mimeType: "video/webm;codecs=vp8,opus"});
            const chunks = [];
            recorder.ondataavailable = event => chunks.push(event.data);
            const finished = new Promise(resolve => { recorder.onstop = resolve; });
            // Headless Chrome may report "running" before the audio clock starts.
            const deadline = performance.now() + 8000;
            while (audio.currentTime < .05) {
                if (performance.now() > deadline) throw new Error("Test audio clock never started");
                await new Promise(resolve => setTimeout(resolve, 30));
            }
            recorder.start();
            const redraw = setInterval(() => {
                context.fillStyle = "#15d52f";
                context.fillRect(0, 0, 320, 180);
            }, 50);
            await new Promise(resolve => setTimeout(resolve, 3200));
            recorder.stop();
            await finished;
            clearInterval(redraw);
            tone.stop();
            await audio.close();
            stream.getTracks().forEach(track => track.stop());
            window.movie = new File(chunks, "green.webm", {type: "video/webm"});
        });
        async function select(video) {
            await sender.evaluate(video => {
                if (video) screenMirror.openGallery("testgrant", true);
                else screenMirror.open();
            }, video);
            await sender.waitForSelector(".modal #mirror-gallery:enabled");
            assert(await sender.$eval(".modal #mirror-gallery", button => {
                const row = button.closest("#mirror-picker").querySelector(".mirror-actions");
                return button.getBoundingClientRect().top > row.getBoundingClientRect().bottom;
            }), "The gallery button needs space above it");
            const acceptType = await sender.$eval(".modal #mirror-picker input[type=file]", (input, video) => {
                input.click = () => {
                    const transfer = new DataTransfer();
                    transfer.items.add(video ? movie : photo);
                    input.files = transfer.files;
                    input.dispatchEvent(new Event("change"));
                };
                return input.accept;
            }, video);
            assert.strictEqual(acceptType, video ? "application/x-guystation-testgrant" : "image/*,video/*");
            assert.strictEqual(await sender.$eval(".modal #mirror-share-screen", el => el.hidden), video);
            await sender.click(".modal #mirror-gallery");
            await receiver.waitForSelector(".modal #mirror-viewer video");
            assert(!await sender.evaluate(() => screenMirror.openGallery("another", false)));
        }
        await select(false);
        await watch(receiver);
        await pixel(receiver, 2);
        assert.strictEqual(await receiver.$eval(".modal #mirror-viewer video", v => v.srcObject.getAudioTracks().length), 0);
        await sender.click("#mirror-stop");
        await receiver.waitForFunction(() => !screenMirror.active());
        await select(true);
        await watch(receiver);
        await pixel(receiver, 1);
        assert.strictEqual(await receiver.$eval(".modal #mirror-viewer video", v => v.srcObject.getAudioTracks().length), 1);
        // A signaled audio track alone doesn't prove the file is audible.
        assert(await receiver.evaluate(async () => {
            const stream = document.querySelector(".modal #mirror-viewer video").srcObject;
            const audio = new AudioContext();
            const analyser = audio.createAnalyser();
            const source = audio.createMediaStreamSource(stream);
            source.connect(analyser);
            const silent = audio.createGain();
            silent.gain.value = 0;
            analyser.connect(silent).connect(audio.destination);
            const samples = new Float32Array(analyser.fftSize);
            try {
                for (let i = 0; i < 200; i++) {
                    analyser.getFloatTimeDomainData(samples);
                    if (samples.some(value => Math.abs(value) > .01)) return true;
                    await new Promise(resolve => setTimeout(resolve, 30));
                }
                return false;
            } finally {
                await audio.close();
            }
        }), "The selected video's audio should reach the receiver");
        const play = "body > .mirror-actions button";
        await sender.click(play);
        await sender.waitForFunction(selector => document.querySelector(selector).textContent === "Play", {}, play);
        await sender.click(play);
        await receiver.waitForFunction(() => !screenMirror.active());
        assert(!await sender.$("#mirror-stop, [aria-label='Video position']"));
        assert.deepStrictEqual(await sender.evaluate(() => galleryEvents),
            ["gallery-start", "gallery-stop", "gallery-start", "gallery-stop"]);
        await sender.evaluate(() => { delete window.GuyStationMirror; });
    }
    async function androidCast(sender, receiver) {
        // Install the port after page load, as the wrapper does. Stand in for
        // MediaProjection with a send-only canvas peer, keeping both the real
        // invitation flow and all SDP/ICE messages on the production path.
        await sender.evaluate(() => {
            navigator.mediaDevices.getDisplayMedia = undefined;
            window.commands = [];
            let peer, stream, includeAudio, pending = [];
            window.GuyStationMirror = { async postMessage(json) {
                const {type, id, audio, description, candidate} = JSON.parse(json);
                commands.push(type === "prepare" ? {type, id, audio} : {type, id});
                const send = (type, data) => screenMirror.androidEvent({type, id, ...data});
                if (type === "prepare") {
                    includeAudio = audio;
                } else if (type === "start") {
                    peer = new RTCPeerConnection();
                    stream = source();
                    peer.addTransceiver(stream.getVideoTracks()[0], {direction: "sendonly", streams: [stream]});
                    if (includeAudio) peer.addTransceiver(stream.getAudioTracks()[0], {direction: "sendonly", streams: [stream]});
                    peer.onicecandidate = e => { if (e.candidate) send("signal", {candidate: e.candidate.toJSON()}); };
                    peer.onconnectionstatechange = () => { if (peer.connectionState === "connected") send("connected"); };
                    const offer = await peer.createOffer();
                    await peer.setLocalDescription(offer);
                    send("signal", {description: offer});
                } else if (type === "signal") {
                    if (description) {
                        await peer.setRemoteDescription(description);
                        for (const ice of pending.splice(0)) await peer.addIceCandidate(ice);
                    } else if (peer.remoteDescription) await peer.addIceCandidate(candidate);
                    else pending.push(candidate);
                } else if (type === "stop" && peer) {
                    peer.close();
                    stream.getTracks().forEach(track => track.stop());
                    cleanup();
                }
            }};
        });
        await choose(sender);
        assert(await sender.$eval(".modal #mirror-picker input[type=checkbox]", input => !input.offsetWidth));
        const first = await sender.evaluate(() => commands[0]);
        assert.strictEqual(first.type, "prepare");
        assert.strictEqual(first.audio, false);
        assert(/^[0-9a-f]{32}$/.test(first.id));
        await sender.evaluate(id => screenMirror.androidEvent({type: "denied", id}), first.id);
        assert(!await sender.evaluate(() => screenMirror.active()));
        await sender.evaluate(() => { window.GuyStationMirror.playbackAudio = true; });
        await choose(sender, false);
        assert(await sender.$eval(".modal #mirror-picker input[type=checkbox]", input => input.offsetWidth && !input.checked));
        const second = await sender.evaluate(() => commands[2]);
        assert.strictEqual(second.audio, false);
        assert.notStrictEqual(second.id, first.id);
        await sender.evaluate(id => screenMirror.androidEvent({type: "ready", id}), first.id);
        assert(await sender.$eval(".modal #mirror-picker [role=status]", p => p.textContent.includes("screen selection")));
        assert(!await receiver.$(".modal #mirror-viewer"));
        await sender.evaluate(id => screenMirror.androidEvent({type: "ready", id}), second.id);
        await watch(receiver);
        assert.deepStrictEqual(await sender.evaluate(() => commands.filter(c => c.type !== "signal").map(c => c.type)),
            ["prepare", "stop", "prepare", "start"]);
        await pixel(receiver, 0);
        assert.strictEqual(await receiver.$eval(".modal #mirror-viewer video", v => v.srcObject.getAudioTracks().length), 0);
        await receiver.click(".modal #mirror-viewer .pad-cancel");
        await sender.waitForFunction(() => !screenMirror.active() && !document.querySelector("#mirror-stop"));
        assert.deepStrictEqual(await sender.evaluate(() => commands.pop()), {id: second.id, type: "stop"});
        await choose(sender);
        const third = await sender.evaluate(() => commands[commands.length - 1]);
        assert.strictEqual(third.audio, true);
        await sender.evaluate(id => screenMirror.androidEvent({type: "ready", id}), third.id);
        await watch(receiver);
        await receiver.waitForFunction(() => {
            const video = document.querySelector(".modal #mirror-viewer video");
            return video && video.srcObject && video.srcObject.getAudioTracks().length === 1;
        });
        await sender.click("#mirror-stop");
        await receiver.waitForFunction(() => !screenMirror.active() && !document.querySelector(".modal"));
        await sender.evaluate(() => { delete window.GuyStationMirror; });
    }
    try {
        browser = await puppeteer.launch({executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
            args: ["--no-sandbox", "--disable-background-networking", "--mute-audio", "--disable-background-timer-throttling"]});
        const sender = await device(false);
        await sender.evaluate(() => screenMirror.open());
        await sender.waitForFunction(() => document.querySelector("#mirror-destination").textContent === "No other devices");
        const receiver = await device(true);
        const tvLabel = await receiver.evaluate(() => screenMirror.identify(document.createElement("small"))
            .textContent.replace("This Device · ", ""));
        assert.match(tvLabel, /^GuyStation · [0-9A-F]{4}$/);
        await sender.waitForFunction(name => document.querySelector("#mirror-destination").textContent === name, {}, tvLabel);
        await sender.evaluate(() => {
            const field = document.querySelector("#mirror-picker input");
            field.value = "Office <Screen>";
            field.dispatchEvent(new Event("change"));
        });
        await sender.click("#mirror-share-screen");
        await watch(receiver);
        assert.strictEqual(await receiver.evaluate(() => requests), 0);
        await receiver.click(".modal #mirror-viewer .pad-cancel");
        await sender.waitForFunction(() => !screenMirror.active() && display.getTracks().every(t => t.readyState === "ended"));
        await sender.evaluate(() => cleanup());
        // Leave unfinished work alone, and tell the sender how to proceed.
        await receiver.evaluate(() => {
            const form = document.createElement("div");
            form.id = "settings-form";
            form.appendChild(document.createElement("input")).value = "unfinished";
            launchModal(form);
        });
        await choose(sender);
        await sender.waitForFunction(() => requests === 2 && !screenMirror.active());
        assert(await sender.evaluate(() => document.body.textContent.includes("close the open form")));
        assert.strictEqual(await receiver.$eval(".modal #settings-form input", field => field.value), "unfinished");
        await sender.evaluate(() => cleanup());
        await receiver.evaluate(() => {
            closeModal(true);
            gameInputActive = true;
            window.homeCalls = 0;
            window.savedHome = goHome;
            goHome = async () => { ++homeCalls; gameInputActive = false; return true; };
        });
        // A canceled call with no incoming frames must not pause the TV.
        const canceled = await sender.evaluate(() => new Promise(resolve =>
            socket.emit("mirror-list", devices => socket.emit("mirror-invite", {id: devices[0].id}, reply => resolve(reply.session)))));
        await receiver.waitForFunction(() => screenMirror.active());
        assert(!await receiver.$(".modal"));
        await sender.evaluate(session => socket.emit("mirror-stop", {session}), canceled);
        await receiver.waitForFunction(() => !screenMirror.active());
        assert.strictEqual(await receiver.evaluate(() => homeCalls), 0);
        await choose(sender);
        await watch(receiver);
        assert.strictEqual(await receiver.evaluate(() => homeCalls), 1);
        await pixel(receiver, 0);
        await sender.evaluate(() => { paint = "#17d42f"; });
        await pixel(receiver, 1);
        assert.strictEqual(await receiver.$eval("#mirror-viewer video", v => v.srcObject.getAudioTracks().length), 1);
        await sender.click("#mirror-stop");
        await receiver.waitForFunction(() => !screenMirror.active() && !document.querySelector(".modal"));
        await sender.evaluate(() => cleanup());
        // Detach a Shadow viewer, leaving the underlying game alone.
        await receiver.evaluate(() => {
            const form = document.createElement("div");
            form.id = "remote-screencast-form";
            shadowViewer = {ready: true};
            window.detaches = 0;
            launchModal(form, () => { ++detaches; shadowViewer = null; });
            window.devicePip = {refreshAudio() {
                const video = document.querySelector(".modal #mirror-viewer video");
                if (video) video.muted = true;
            }};
        });
        await choose(sender);
        await watch(receiver);
        assert.deepStrictEqual(await receiver.evaluate(() => [detaches, homeCalls,
            document.querySelector(".modal #mirror-viewer video").muted]), [1, 1, true]);
        await sender.click("#mirror-stop");
        await receiver.waitForFunction(() => !screenMirror.active() && !document.querySelector(".modal"));
        await sender.evaluate(() => cleanup());
        await receiver.evaluate(() => {
            goHome = savedHome;
            delete window.devicePip;
            const form = document.createElement("div");
            form.id = "messaging-form";
            form.appendChild(document.createElement("textarea")).value = "draft";
            launchModal(form);
        });
        await choose(sender);
        await watch(receiver);
        assert(await receiver.evaluate(() => goHomeOnThisDevice()));
        assert.strictEqual(await receiver.$eval(".modal #messaging-form:not([hidden]) textarea", field => field.value), "draft");
        await receiver.evaluate(() => closeModal(true));
        await sender.waitForFunction(() => !screenMirror.active());
        await sender.evaluate(() => cleanup());
        // A linked site in a foreground tab should never be closed just to
        // expose a cast, or play unobserved behind the site.
        await receiver.evaluate(() => {
            isServer = false;
            localBrowserPlayer = {popup: {close() { throw new Error("Closed the linked Browser tab"); }}};
            Object.defineProperty(document, "hidden", {value: true, configurable: true});
        });
        await choose(sender);
        await sender.waitForFunction(() => !screenMirror.active() && document.body.textContent.includes("Switch back to GuyStation"));
        await sender.evaluate(() => cleanup());
        await receiver.evaluate(() => {
            delete document.hidden;
            localBrowserPlayer = null;
            isServer = true;
        });
        // Casting belongs to Messages only, even in a browser with capture support.
        assert(await sender.evaluate(() => {
            const wrapper = document.createElement("div");
            wrapper.appendChild(document.createElement("video"));
            const media = wrapVideoControls(document.createElement("video"), "Video");
            return [createScreencastTools(wrapper), createScreencastTools(wrapper, {guest: false}), media]
                .every(el => !el.querySelector('.cast-video, [aria-label="Cast Video"]'));
        }));
        await androidCast(sender, receiver);
        await cameraRoll(sender, receiver);
        // A browser without screen capture can receive a silent mirror,
        // even if its Cast dialog is still open from checking its name.
        await sender.evaluate(() => {
            navigator.mediaDevices.getDisplayMedia = undefined;
            screenMirror.open();
        });
        assert(await sender.$eval(".modal #mirror-share-screen", button => !button.offsetWidth));
        assert(await sender.$(".modal #mirror-picker input[type=text]"));
        assert(!await sender.$(".modal #mirror-picker input[type=file], .modal #mirror-picker input[type=url]"));
        await choose(receiver, false);
        await watch(sender);
        await pixel(sender, 0);
        assert.strictEqual(await sender.$eval(".modal #mirror-viewer video", v => v.srcObject.getAudioTracks().length), 0);
        await receiver.evaluate(() => socket.disconnect());
        await sender.waitForFunction(() => !screenMirror.active());
        assert(await receiver.evaluate(() => display.getTracks().every(t => t.readyState === "ended")));

        // The TV alone opts in to LAN discovery. Reloading its socket restores
        // the opt-in without requiring another visit to Messages.
        await receiver.evaluate(() => {
            window.dialActions = [];
            let enabled = false;
            window.guystationYoutubeCast = async action => {
                dialActions.push(action);
                if (action === "enable") enabled = true;
                if (action === "disable") enabled = false;
                return enabled;
            };
            socket.connect();
        });
        await receiver.waitForFunction(() => socket.connected);
        await receiver.evaluate(() => screenMirror.open());
        await receiver.waitForSelector(".modal #receive-youtube:enabled");
        assert(!await receiver.$eval(".modal #receive-youtube", field => field.checked));
        await receiver.click(".modal #receive-youtube");
        await receiver.waitForSelector(".modal .youtube-cast button", {visible: true});
        await receiver.click(".modal .youtube-cast button");
        await receiver.evaluate(() => { socket.disconnect(); socket.connect(); });
        await receiver.waitForFunction(() => socket.connected && dialActions.length >= 4);
        assert.deepStrictEqual(await receiver.evaluate(() => dialActions), ["status", "enable", "open", "enable"]);
        await receiver.evaluate(() => screenMirror.open());
        await receiver.waitForSelector(".modal #receive-youtube:checked");
        await receiver.click(".modal #receive-youtube");
        await receiver.waitForFunction(() => localStorage.guystationYoutubeCast === "false");
        assert.strictEqual(await receiver.evaluate(() => dialActions.pop()), "disable");
        assert.deepStrictEqual(errors, []);
        console.log("Messages casting, Android screen sharing, camera roll photo/video, sound, auto-play and cleanup passed.");
    } finally {
        if (browser) await browser.close();
        io.close();
    }
}

run().catch(err => { console.error(err); process.exitCode = 1; });
