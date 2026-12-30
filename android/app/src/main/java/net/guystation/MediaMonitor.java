package net.guystation;

import android.app.Activity;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;

import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;

/** Only discover players while the app is visible. The active media session owns its own refresh. */
final class MediaMonitor {
    static final Handler main = new Handler(Looper.getMainLooper());
    static final ExecutorService requests = Executors.newSingleThreadExecutor();
    private final Activity host;
    private final WebView web;
    private boolean ready, visible, pending;
    private final Runnable check = this::discover;
    private int generation;
    private static MediaMonitor current;

    MediaMonitor(Activity host, WebView web) {
        this.host = host;
        this.web = web;
    }

    void visible(boolean value) {
        visible = value;
        if (visible) main.postDelayed(() -> {
            if (visible && current == this && MediaControls.running != null)
                MediaControls.running.resumeVideo();
        }, 100);
        schedule(250);
    }

    void connected() {
        current = this;
        ready = true;
        schedule(250);
    }

    void disconnected() {
        if (current == this) current = null;
        ready = pending = false;
        generation++;
        main.removeCallbacks(check);
    }

    private void schedule(int delay) {
        main.removeCallbacks(check);
        if (ready && visible) main.postDelayed(check, delay);
    }

    private void discover() {
        if (!ready || !visible) return;
        schedule(4000);
        if (pending || !Station.trusted(web.getUrl())) return;
        final int now = generation;
        pending = true;
        local("status", local -> {
            if (now != generation) return;
            if (MediaControls.running != null) {
                pending = false;
                if (playable(local) && !MediaControls.running.local) {
                    MediaControls.running.finish();
                    schedule(200);
                }
                return;
            }
            if (playable(local)) {
                start(now, local, true);
            } else if (local != null && local.optBoolean("remote")) {
                String origin = Station.ORIGIN;
                requests.execute(() -> {
                    JSONObject status = null;
                    try {
                        if (origin.equals(Station.ORIGIN)) status = WidgetApi.media(origin, "status");
                    } catch (Exception unavailable) { /* Check again next time. */ }
                    final JSONObject result = status;
                    main.post(() -> start(now, result, false));
                });
            } else {
                pending = false;
                MediaControls.dismissed = null;
            }
        });
    }

    private void start(int now, JSONObject status, boolean local) {
        if (now != generation) return;
        pending = false;
        if (!ready || !visible || MediaControls.running != null || host.isFinishing()) return;
        if (!playable(status)) {
            if (status != null) MediaControls.dismissed = null;
            return;
        }
        String key = (local ? "phone:" : "station:") + status.optString("title");
        if (key.equals(MediaControls.dismissed) && (status.optBoolean("paused") || !MediaControls.dismissedPaused)) return;
        MediaControls.dismissed = null;
        try {
            host.startForegroundService(new Intent(host, MediaControls.class)
                    .putExtra("origin", Station.ORIGIN).putExtra("state", status.toString())
                    .putExtra("local", local).putExtra("key", key));
        } catch (RuntimeException background) { /* A new foreground visit can try again. */ }
    }

    static boolean playable(JSONObject state) {
        return state != null && state.optBoolean("active") && state.opt("paused") instanceof Boolean;
    }

    static void restore(String url, long position, boolean playing) {
        MediaMonitor owner = current;
        if (owner == null || !owner.ready || !Station.trusted(owner.web.getUrl())) return;
        owner.web.evaluateJavascript("(()=>{const v=document.querySelector('#remote-media-form video[data-system=media]');"
                + "if(v && (v.currentSrc||v.src)===" + JSONObject.quote(url) + "){v.currentTime=" + (position / 1000.0)
                + (playing ? ";v.play().catch(()=>{})" : ";v.pause()") + "}})()", null);
    }

    static void local(String command, Consumer<JSONObject> result) {
        MediaMonitor owner = current;
        if (owner == null || !owner.ready || !Station.trusted(owner.web.getUrl())) {
            result.accept(null);
            return;
        }
        // The local Media player takes priority over any video on the TV.
        owner.web.evaluateJavascript("(()=>{const f=document.querySelector('#remote-media-form'),"
                + "v=f&&f.querySelector('video[data-system=media]');"
                + "if(!v||f.hasAttribute('data-is-server-launched'))return {remote:!!("
                + "document.querySelector('.game.playing,.system.playing,#tv-remotes-form')||window.fullscreenPip)};"
                + "const a=" + JSONObject.quote(command) + ";"
                + "if(a==='play')v.play().catch(()=>{});else if(a==='pause')v.pause();"
                + "else if(a!=='status'&&window.runMediaAction)runMediaAction(v,a).catch(()=>{});"
                + "return {active:!v.ended,title:(f.querySelector('.video-title')||{}).textContent||'GuyStation',"
                + "paused:v.paused,volume:v.volume,currentTime:v.currentTime,duration:v.duration,"
                + "src:v.currentSrc||v.src,hidden:document.hidden,"
                + "canSkip:Number((f.querySelector('.max-position')||{}).textContent)>1};})()", raw -> {
            JSONObject state = null;
            if (current == owner) try { state = new JSONObject(raw); } catch (Exception ignored) {}
            result.accept(state);
        });
    }
}
