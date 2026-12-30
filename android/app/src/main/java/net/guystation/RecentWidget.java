package net.guystation;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.UUID;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;

/** Per-widget paging through the latest 20 entries synced by the Android menu. */
public final class RecentWidget extends AppWidgetProvider {
    private static final int[] TILES = {R.id.recent_0, R.id.recent_1, R.id.recent_2, R.id.recent_3};
    private static final int[] COVERS = {R.id.cover_0, R.id.cover_1, R.id.cover_2, R.id.cover_3};
    private static final int[] TITLES = {R.id.title_0, R.id.title_1, R.id.title_2, R.id.title_3};
    private static final int FLAGS = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
    private static final String PAGE = "net.guystation.RECENT_PAGE";
    private static final Executor WORKER = Executors.newSingleThreadExecutor();

    static void update(Context app, JSONArray items) {
        final String origin = Station.ORIGIN;
        WORKER.execute(() -> {
            if (origin == null || !origin.equals(Station.ORIGIN)) return;
            SharedPreferences prefs = GameLinks.preferences(app);
            SharedPreferences.Editor edit = prefs.edit();
            for (String name : prefs.getAll().keySet()) if (name.startsWith("recent/")) edit.remove(name);
            for (int i = 0; i < items.length(); i++) {
                JSONObject item = items.optJSONObject(i);
                String id = UUID.randomUUID().toString();
                edit.putString("recent/" + id, item.optJSONArray("key").toString());
                try { item.put("id", id); } catch (JSONException impossible) { return; }
            }
            edit.putString("items", items.toString()).putString("origin", origin).apply();
            AppWidgetManager manager = AppWidgetManager.getInstance(app);
            for (int id : manager.getAppWidgetIds(new ComponentName(app, RecentWidget.class))) {
                render(app, manager, id, items, 0);
            }
        });
    }

    @Override public void onReceive(Context context, Intent intent) {
        if (!PAGE.equals(intent.getAction())) {
            super.onReceive(context, intent);
            return;
        }
        int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        if (id != AppWidgetManager.INVALID_APPWIDGET_ID) {
            refresh(context, new int[]{id}, intent.getIntExtra("page", 0));
        }
    }

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        refresh(context, ids, 0);
    }

    private void refresh(Context context, int[] ids, int page) {
        Context app = context.getApplicationContext();
        PendingResult pending = goAsync();
        WORKER.execute(() -> {
            try {
                SharedPreferences prefs = GameLinks.preferences(app);
                JSONArray items = new JSONArray();
                if (prefs.getString("origin", "").equals(Station.ORIGIN)) {
                    try { items = new JSONArray(prefs.getString("items", "[]")); }
                    catch (JSONException ignored) { /* Show an empty state until the next sync. */ }
                }
                AppWidgetManager manager = AppWidgetManager.getInstance(app);
                for (int id : ids) render(app, manager, id, items, page);
            } finally {
                if (pending != null) pending.finish();
            }
        });
    }

    private static void render(Context app, AppWidgetManager manager, int id, JSONArray items, int page) {
        int pages = Math.max(1, (items.length() + TILES.length - 1) / TILES.length);
        page = Math.floorMod(page, pages);
        RemoteViews views = new RemoteViews(app.getPackageName(), R.layout.widget_recent);
        PendingIntent home = PendingIntent.getActivity(app, 0, new Intent(app, MainActivity.class)
                .setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), FLAGS);
        views.setOnClickPendingIntent(R.id.recent_header, home);
        views.setOnClickPendingIntent(R.id.recent_empty, home);
        views.setViewVisibility(R.id.recent_empty, items.length() == 0 ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.recent_games, items.length() == 0 ? View.GONE : View.VISIBLE);
        views.setViewVisibility(R.id.recent_pages, pages == 1 ? View.GONE : View.VISIBLE);
        views.setTextViewText(R.id.recent_page, (page + 1) + " / " + pages);
        for (int button : new int[]{R.id.recent_prev, R.id.recent_next}) {
            int target = page + (button == R.id.recent_prev ? -1 : 1);
            Intent click = new Intent(app, RecentWidget.class).setAction(PAGE)
                    .setData(Uri.parse("guystation-recent://page/" + id + "/" + button))
                    .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).putExtra("page", target);
            views.setOnClickPendingIntent(button, PendingIntent.getBroadcast(app, 0, click, FLAGS));
        }
        for (int i = 0; i < TILES.length; i++) {
            JSONObject entry = items.optJSONObject(page * TILES.length + i);
            views.setViewVisibility(TILES[i], entry == null ? View.INVISIBLE : View.VISIBLE);
            if (entry == null) continue;
            String title = entry.optString("title");
            views.setTextViewText(TITLES[i], title);
            views.setContentDescription(TILES[i], title);
            Bitmap art = GameLinks.thumbnail(entry);
            if (art != null) views.setImageViewBitmap(COVERS[i], art);
            else views.setImageViewResource(COVERS[i], R.drawable.station_train);
            Intent launch = GameLinks.intent(app, entry.optString("id"));
            views.setOnClickPendingIntent(TILES[i], PendingIntent.getActivity(app, 0, launch, FLAGS));
        }
        manager.updateAppWidget(id, views);
    }
}
