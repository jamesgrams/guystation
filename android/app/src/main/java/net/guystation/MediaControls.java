package net.guystation;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadata;
import android.media.VolumeProvider;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;
import android.os.SystemClock;

import org.json.JSONObject;

/** Native lock screen, headset and notification controls for the currently playing video or playlist. */
public final class MediaControls extends Service {
    static MediaControls running;
    static String dismissed;
    static boolean dismissedPaused;
    private static final int NOTICE = 185;
    private static final String CHANNEL = "now_playing";
    private MediaSession session;
    private String origin, key, title;
    boolean local;
    private volatile boolean ended;
    private boolean paused, skip;
    private int failures;
    private long pausedSince;
    private Bitmap artwork;
    private VolumeProvider volume;
    private LockedAudio soundtrack;
    private final Runnable refresh = () -> command("status");
    private final Runnable watchdog = this::finish;

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) { finish(); return START_NOT_STICKY; }
        String action = intent.getAction();
        if (action != null) {
            if (session == null) finish();
            else if ("dismiss".equals(action)) dismiss();
            else command(action);
            return START_NOT_STICKY;
        }
        if (running != null || ended) return START_NOT_STICKY;
        origin = intent.getStringExtra("origin");
        if (!Station.trusted(origin)) { finish(); return START_NOT_STICKY; }
        running = this;
        local = intent.getBooleanExtra("local", false);
        key = intent.getStringExtra("key");
        try {
            getSystemService(NotificationManager.class).createNotificationChannel(
                    new NotificationChannel(CHANNEL, "Now playing", NotificationManager.IMPORTANCE_LOW));
            session = new MediaSession(this, "GuyStation");
            session.setSessionActivity(open());
            session.setCallback(new MediaSession.Callback() {
                @Override public void onPlay() { command("play"); }
                @Override public void onPause() { command("pause"); }
                @Override public void onSkipToNext() { command("next"); }
                @Override public void onSkipToPrevious() { command("previous"); }
                @Override public void onFastForward() { command("forward"); }
                @Override public void onRewind() { command("rewind"); }
                @Override public void onStop() { dismiss(); }
                @Override public void onCustomAction(String action, android.os.Bundle extras) { command(action); }
            });
            if (!local) {
                volume = new VolumeProvider(VolumeProvider.VOLUME_CONTROL_RELATIVE, 20, 10) {
                    @Override public void onAdjustVolume(int direction) {
                        if (direction == 1 || direction == -1) command(direction > 0 ? "volumeUp" : "volumeDown");
                    }
                };
                session.setPlaybackToRemote(volume);
            }
            update(new JSONObject(intent.getStringExtra("state")));
            if (!ended) session.setActive(true);
        } catch (Exception invalid) { finish(); }
        return START_NOT_STICKY;
    }

    private PendingIntent open() {
        Intent launch = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (!local) launch.putExtra("remoteId", WidgetApi.MEDIA.id);
        return PendingIntent.getActivity(this, NOTICE, launch, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private PendingIntent press(String action) {
        return PendingIntent.getService(this, NOTICE, new Intent(this, MediaControls.class).setAction(action),
                PendingIntent.FLAG_IMMUTABLE);
    }

    private Notification notification() {
        String label = local ? "On this phone" : "GuyStation TV";
        Notification.Builder notification = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_media_play).setContentTitle(title).setContentText(label)
                .setLargeIcon(artwork).setContentIntent(open()).setVisibility(Notification.VISIBILITY_PUBLIC)
                .setCategory(Notification.CATEGORY_TRANSPORT).setOnlyAlertOnce(true)
                .setDeleteIntent(press("dismiss"))
                .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken())
                        .setShowActionsInCompactView(0, 1, 2));
        notification.addAction(skip ? android.R.drawable.ic_media_previous : android.R.drawable.ic_media_rew,
                skip ? "Previous" : "Rewind", press(skip ? "previous" : "rewind"));
        notification.addAction(paused ? android.R.drawable.ic_media_play : android.R.drawable.ic_media_pause,
                paused ? "Play" : "Pause", press(paused ? "play" : "pause"));
        notification.addAction(skip ? android.R.drawable.ic_media_next : android.R.drawable.ic_media_ff,
                skip ? "Next" : "Forward", press(skip ? "next" : "forward"));
        return notification.build();
    }

    private void command(String action) {
        if (ended || !origin.equals(Station.ORIGIN)) { finish(); return; }
        MediaMonitor.main.removeCallbacks(refresh);
        MediaMonitor.main.removeCallbacks(watchdog);
        MediaMonitor.main.postDelayed(watchdog, 20000);
        if (local) {
            if (soundtrack != null && ("next".equals(action) || "previous".equals(action)))
                closeAudio(false);
            if (soundtrack != null) soundtrack.command(action);
            else if ("play".equals(action)) MediaMonitor.local("status", this::playLocal);
            else MediaMonitor.local(action, this::update);
            return;
        }
        MediaMonitor.requests.execute(() -> {
            if (ended || !origin.equals(Station.ORIGIN)) return;
            try {
                JSONObject state;
                if ("play".equals(action) || "pause".equals(action)) {
                    // The web remote uses a toggle. Re-read the state to avoid
                    // undoing a change made on the TV or another phone.
                    state = WidgetApi.media(origin, "status");
                    if (!ended && origin.equals(Station.ORIGIN) && MediaMonitor.playable(state) && state.optBoolean("paused") == "play".equals(action))
                        state = WidgetApi.media(origin, "playPause");
                } else state = WidgetApi.media(origin, action);
                final JSONObject result = state;
                MediaMonitor.main.post(() -> update(result));
            } catch (Exception error) {
                MediaMonitor.main.post(() -> {
                    if (ended) return;
                    if (++failures >= 3) finish();
                    else schedule(3000);
                });
            }
        });
    }

    private void playLocal(JSONObject state) {
        if (ended || soundtrack != null) return;
        if (!MediaMonitor.playable(state) || !origin.equals(Station.ORIGIN)) { finish(); return; }
        String url = state.optString("src");
        if (!state.optBoolean("hidden") || !state.optBoolean("paused") || !Station.trusted(url)
                || !url.startsWith(origin + "/systems/media/games/")) {
            MediaMonitor.local("play", this::update);
            return;
        }
        try {
            soundtrack = new LockedAudio(this, state, this::update, this::audioFailed);
            soundtrack.prepare();
        } catch (java.io.IOException | RuntimeException unavailable) {
            audioFailed();
        }
    }

    private void audioFailed() {
        closeAudio(false);
        android.widget.Toast.makeText(this, "Open GuyStation to play this file.", android.widget.Toast.LENGTH_SHORT).show();
        schedule(1000);
    }

    private void closeAudio(boolean resume) {
        if (soundtrack != null) soundtrack.close(resume);
        soundtrack = null;
    }

    void resumeVideo() {
        if (soundtrack == null) return;
        closeAudio(true);
        schedule(300);
    }

    private void schedule(int delay) {
        MediaMonitor.main.removeCallbacks(watchdog);
        MediaMonitor.main.removeCallbacks(refresh);
        MediaMonitor.main.postDelayed(refresh, delay);
    }

    private void update(JSONObject state) {
        if (ended) return;
        if (!origin.equals(Station.ORIGIN) || !MediaMonitor.playable(state)) { finish(); return; }
        failures = 0;
        boolean first = title == null;
        String next = state.optString("title", "GuyStation");
        boolean nextPaused = state.optBoolean("paused");
        boolean nextSkip = state.optBoolean("canSkip");
        boolean changed = first || !next.equals(title) || nextPaused != paused || nextSkip != skip;
        if (!next.equals(title)) artwork = cover(next);
        title = next;
        paused = nextPaused;
        skip = nextSkip;
        key = (local ? "phone:" : "station:") + title;
        if (!paused) pausedSince = 0;
        else if (pausedSince == 0) pausedSince = SystemClock.elapsedRealtime();
        else if (SystemClock.elapsedRealtime() - pausedSince > 600000) { dismiss(); return; }
        if (volume != null && state.has("volume"))
            volume.setCurrentVolume((int) Math.round(state.optDouble("volume", 0.5) * 20));
        long duration = Math.round(state.optDouble("duration", -1) * 1000);
        long position = Math.max(0, Math.round(state.optDouble("currentTime", 0) * 1000));
        long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE;
        if (skip) actions |= PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SKIP_TO_NEXT;
        if (duration > 0) actions |= PlaybackState.ACTION_REWIND | PlaybackState.ACTION_FAST_FORWARD;
        PlaybackState.Builder playback = new PlaybackState.Builder().setActions(actions)
                .setState(paused ? PlaybackState.STATE_PAUSED : PlaybackState.STATE_PLAYING, position, paused ? 0 : 1);
        if (duration > 0) {
            playback.addCustomAction("rewind", "Rewind 10 seconds", android.R.drawable.ic_media_rew);
            playback.addCustomAction("forward", "Forward 10 seconds", android.R.drawable.ic_media_ff);
        }
        session.setPlaybackState(playback.build());
        if (changed || session.getController().getMetadata() == null ||
                session.getController().getMetadata().getLong(MediaMetadata.METADATA_KEY_DURATION) != duration) {
            session.setMetadata(new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, title)
                    .putString(MediaMetadata.METADATA_KEY_ARTIST, local ? "GuyStation · This phone" : "GuyStation TV")
                    .putLong(MediaMetadata.METADATA_KEY_DURATION, duration)
                    .putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, artwork).build());
        }
        if (first) {
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTICE, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(NOTICE, notification());
        } else if (changed) getSystemService(NotificationManager.class).notify(NOTICE, notification());
        schedule(paused ? 6000 : 3000);
    }

    private Bitmap cover(String name) {
        android.content.SharedPreferences prefs = GameLinks.preferences(this);
        if (origin.equals(prefs.getString("origin", null))) {
            try {
                org.json.JSONArray entries = new org.json.JSONArray(prefs.getString("items", "[]"));
                for (int i = 0; i < entries.length(); i++) {
                    JSONObject item = entries.getJSONObject(i);
                    String system = item.getJSONArray("key").getString(0);
                    if (!"media".equals(system) && !"browser".equals(system)) continue;
                    if (name.equals(item.optString("title"))) {
                        Bitmap image = GameLinks.thumbnail(item);
                        if (image != null) return image;
                    }
                }
            } catch (org.json.JSONException ignored) { /* A catalog refresh will replace the cache. */ }
        }
        // Android crops album art across the notification. Leave room for its title.
        Bitmap image = Bitmap.createBitmap(600, 360, Bitmap.Config.ARGB_8888);
        android.graphics.Canvas canvas = new android.graphics.Canvas(image);
        canvas.drawColor(android.graphics.Color.BLACK);
        android.graphics.Paint paint = new android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG);
        paint.setAlpha(110);
        canvas.drawBitmap(BitmapFactory.decodeResource(getResources(), R.drawable.station_train), null,
                new android.graphics.Rect(282, 78, 486, 282), paint);
        return image;
    }

    private void dismiss() {
        dismissed = key;
        dismissedPaused = paused;
        finish();
    }

    void finish() {
        if (ended) return;
        ended = true;
        closeAudio(false);
        MediaMonitor.main.removeCallbacks(watchdog);
        MediaMonitor.main.removeCallbacks(refresh);
        if (session != null) { session.setActive(false); session.release(); session = null; }
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
        if (running == this) running = null;
    }

    @Override public void onTaskRemoved(Intent rootIntent) { finish(); }
    @Override public void onDestroy() { finish(); super.onDestroy(); }
}
