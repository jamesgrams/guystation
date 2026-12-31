package net.guystation;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.Toast;

import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/** Each widget has its own server-side remote ID and immutable button intents. */
public final class RemoteWidget extends AppWidgetProvider {
    private static final String PRESS = "net.guystation.PRESS_WIDGET_KEY";
    private static final int FLAGS = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
    private static final ThreadPoolExecutor COMMANDS = new ThreadPoolExecutor(
            0, 1, 15, TimeUnit.SECONDS, new ArrayBlockingQueue<>(16));
    // TV wake verification can take several seconds. Keep the media and TV keys responsive.
    private static final ThreadPoolExecutor WAKE = new ThreadPoolExecutor(
            0, 1, 15, TimeUnit.SECONDS, new ArrayBlockingQueue<>(2));

    private static SharedPreferences bindings(Context context) {
        return context.getSharedPreferences("remote_widgets", Context.MODE_PRIVATE);
    }

    static void reset(Context context) {
        bindings(context).edit().clear().apply();
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (int id : manager.getAppWidgetIds(new android.content.ComponentName(context, RemoteWidget.class)))
            render(context, manager, id);
    }

    static void configure(Context context, int appWidgetId, WidgetApi.Remote remote) {
        bindings(context).edit().putString(String.valueOf(appWidgetId), remote.encode()).apply();
        render(context, AppWidgetManager.getInstance(context), appWidgetId);
    }

    private static WidgetApi.Remote read(Context context, int appWidgetId) {
        return WidgetApi.Remote.decode(bindings(context).getString(String.valueOf(appWidgetId), null));
    }

    @Override public void onDeleted(Context context, int[] ids) {
        SharedPreferences.Editor edit = bindings(context).edit();
        for (int id : ids) edit.remove(String.valueOf(id));
        edit.apply();
    }

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) render(context, manager, id);
    }

    @Override public void onReceive(Context context, Intent intent) {
        if (!PRESS.equals(intent.getAction())) {
            super.onReceive(context, intent);
            return;
        }
        int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        String key = intent.getStringExtra("key");
        String remoteId = intent.getStringExtra("remoteId");
        if (key == null || remoteId == null) return;
        Context app = context.getApplicationContext();
        PendingResult result = goAsync();
        long pressed = SystemClock.elapsedRealtime();
        try {
            // Deliver rapid taps in order. A stale tap after a timeout or widget change is discarded.
            ThreadPoolExecutor executor = "wake".equals(key) ? WAKE : COMMANDS;
            executor.execute(() -> {
                try {
                    WidgetApi.Remote current = read(app, id);
                    if (current == null || !current.id.equals(remoteId) ||
                            SystemClock.elapsedRealtime() - pressed >= 1800) return;
                    awaitNetwork(app);
                    WidgetApi.press(current, key);
                } catch (Exception error) {
                    new Handler(Looper.getMainLooper()).post(() ->
                            Toast.makeText(app, WidgetApi.message(error), Toast.LENGTH_LONG).show());
                } finally {
                    result.finish();
                }
            });
        } catch (RejectedExecutionException busy) {
            result.finish();
        }
    }

    // Android may deliver the tap a few milliseconds before it restores network access to
    // a cached app. Wait briefly before DNS so a blocked lookup isn't cached as a failure.
    // Never retry a command after sending it, as a second tap could undo the first.
    private static void awaitNetwork(Context app) throws WidgetApi.RemoteError {
        ConnectivityManager network = app.getSystemService(ConnectivityManager.class);
        long deadline = SystemClock.elapsedRealtime() + 750;
        while (network.getActiveNetwork() == null) {
            if (SystemClock.elapsedRealtime() >= deadline) {
                throw new WidgetApi.RemoteError("Network unavailable. Check your connection and background data.");
            }
            SystemClock.sleep(25);
        }
    }

    private static void render(Context context, AppWidgetManager manager, int id) {
        WidgetApi.Remote remote = read(context, id);
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_remote);
        Intent edit = new Intent(context, WidgetSetupActivity.class)
                .setAction(AppWidgetManager.ACTION_APPWIDGET_CONFIGURE)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        PendingIntent choose = PendingIntent.getActivity(context, id, edit, FLAGS);
        views.setOnClickPendingIntent(R.id.widget_choose, choose);
        if (remote == null) {
            views.setTextViewText(R.id.widget_title, "Choose Remote");
            views.setOnClickPendingIntent(R.id.widget_title, choose);
            manager.updateAppWidget(id, views);
            return;
        }

        Intent launch = new Intent(context, MainActivity.class)
                .setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra("remoteId", remote.id);
        PendingIntent open = PendingIntent.getActivity(context, id, launch, FLAGS);
        views.setTextViewText(R.id.widget_title, remote.name);
        views.setContentDescription(R.id.widget_title, "Open " + remote.name + " in GuyStation");
        views.setOnClickPendingIntent(R.id.widget_title, open);

        // Navigation and volume are shared by every TV and the built-in media remote.
        Buttons buttons = new Buttons(context, id, remote.id, views);
        buttons.bind(R.id.widget_left, "left");
        buttons.bind(R.id.widget_right, "right");
        buttons.bind(R.id.widget_up, "up");
        buttons.bind(R.id.widget_down, "down");
        buttons.bind(R.id.widget_ok, "select");
        buttons.bind(R.id.widget_mute, "mute");
        buttons.bind(R.id.widget_louder, "volumeUp");
        buttons.bind(R.id.widget_quieter, "volumeDown");
        boolean media = WidgetApi.MEDIA.type.equals(remote.type);
        boolean roku = "roku".equals(remote.type);
        boolean frame = "frame".equals(remote.type);
        views.setViewVisibility(R.id.widget_on, media ? View.GONE : View.VISIBLE);
        views.setViewVisibility(R.id.widget_off, media ? View.GONE : View.VISIBLE);
        // Launchers can reapply a RemoteViews update onto the previous layout.
        // Restore every changed icon, label and color when switching remotes.
        if (media) {
            buttons.icon(R.id.widget_top_left, "previous", R.drawable.widget_previous, "Previous track");
            buttons.icon(R.id.widget_top_right, "next", R.drawable.widget_next, "Next track");
        } else {
            buttons.icon(R.id.widget_top_left, "back", R.drawable.widget_back, "Back");
            buttons.icon(R.id.widget_top_right, "home", R.drawable.widget_home, "Home");
            buttons.bind(R.id.widget_off, "powerOff");
            views.setTextViewText(R.id.widget_on, "On");
            views.setTextColor(R.id.widget_on, 0xFFA8EFBD);
            views.setContentDescription(R.id.widget_on, "Power on");
            if (remote.canWake) {
                buttons.bind(R.id.widget_on, "wake");
            } else if (frame) {
                views.setTextViewText(R.id.widget_on, "TV");
                views.setContentDescription(R.id.widget_on, "TV mode");
                buttons.bind(R.id.widget_on, "tv");
            } else {
                views.setTextColor(R.id.widget_on, 0xFFAAAAAA);
                views.setContentDescription(R.id.widget_on, "Open remote to set up power on");
                views.setOnClickPendingIntent(R.id.widget_on, open);
            }
        }
        if (media || roku) {
            buttons.icon(R.id.widget_bottom_left, "rewind", R.drawable.widget_rewind, "Rewind");
            buttons.icon(R.id.widget_bottom_right, "forward", R.drawable.widget_forward, "Fast forward");
            buttons.icon(R.id.widget_mode, "playPause", R.drawable.widget_play_pause, "Play or pause");
        } else {
            buttons.icon(R.id.widget_bottom_left, "play", R.drawable.widget_play, "Play");
            buttons.icon(R.id.widget_bottom_right, "pause", R.drawable.widget_pause, "Pause");
            if (frame) buttons.icon(R.id.widget_mode, "toggleArt", R.drawable.widget_art, "Switch TV / Art");
            else buttons.icon(R.id.widget_mode, "menu", R.drawable.widget_menu, "Menu");
        }
        manager.updateAppWidget(id, views);
    }

    private static final class Buttons {
        final Context context;
        final int widget;
        final String remote;
        final RemoteViews views;

        Buttons(Context context, int widget, String remote, RemoteViews views) {
            this.context = context;
            this.widget = widget;
            this.remote = remote;
            this.views = views;
        }

        void icon(int view, String key, int icon, String label) {
            views.setImageViewResource(view, icon);
            views.setContentDescription(view, label);
            bind(view, key);
        }

        void bind(int view, String key) {
            // Extras alone do not distinguish PendingIntents for different widget copies.
            Intent intent = new Intent(context, RemoteWidget.class)
                    .setAction(PRESS)
                    .setData(Uri.parse("guystation-widget://remote/" + widget + "/" + view))
                    .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget)
                    .putExtra("remoteId", remote)
                    .putExtra("key", key);
            views.setOnClickPendingIntent(view, PendingIntent.getBroadcast(context, 0, intent, FLAGS));
        }
    }
}
