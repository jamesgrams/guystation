package net.guystation;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.appwidget.AppWidgetProviderInfo;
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

import java.util.HashMap;
import java.util.UUID;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;

/** Recent and Favorites share a layout, with independent launch modes and paging per copy. */
public class RecentWidget extends AppWidgetProvider {
    private static final int[] TILES = {R.id.recent_0, R.id.recent_1, R.id.recent_2, R.id.recent_3};
    private static final int[] COVERS = {R.id.cover_0, R.id.cover_1, R.id.cover_2, R.id.cover_3};
    private static final int[] TITLES = {R.id.title_0, R.id.title_1, R.id.title_2, R.id.title_3};
    private static final int FLAGS = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
    private static final String PAGE = "net.guystation.RECENT_PAGE";
    private static final Executor WORKER = Executors.newSingleThreadExecutor();

    static SharedPreferences library(Context app, boolean favorites) {
        return favorites ? app.getSharedPreferences("favorite_links", Context.MODE_PRIVATE)
                : GameLinks.preferences(app);
    }

    private static SharedPreferences options(Context app) {
        return app.getSharedPreferences("game_widgets", Context.MODE_PRIVATE);
    }

    static String mode(Context app, int id) {
        return options(app).getString("mode/" + id, "app");
    }

    static void configure(Context context, int id, String mode) {
        Context app = context.getApplicationContext();
        AppWidgetProviderInfo info = AppWidgetManager.getInstance(app).getAppWidgetInfo(id);
        if (info == null) return;
        boolean favorites = new ComponentName(app, FavoritesWidget.class).equals(info.provider);
        if (!favorites && !new ComponentName(app, RecentWidget.class).equals(info.provider)) return;
        options(app).edit().putString("mode/" + id, mode).apply();
        WORKER.execute(() -> redraw(app, favorites, new int[]{id}, null));
    }

    @Override public void onDeleted(Context context, int[] ids) {
        SharedPreferences.Editor edit = options(context).edit();
        for (int id : ids) edit.remove("mode/" + id).remove("page/" + id);
        edit.apply();
    }

    static void reset(Context app) {
        update(app.getApplicationContext(), new JSONArray(), false);
        update(app.getApplicationContext(), new JSONArray(), true);
    }

    static void update(Context app, JSONArray items, boolean favorites) {
        final String origin = Station.ORIGIN;
        WORKER.execute(() -> {
            if (origin == null || !origin.equals(Station.ORIGIN)) return;
            SharedPreferences prefs = library(app, favorites);
            SharedPreferences.Editor edit = prefs.edit();
            // Retain opaque IDs for unchanged games while the widget host replaces its views.
            HashMap<String, String> previous = new HashMap<>();
            boolean sameStation = origin.equals(prefs.getString("origin", ""));
            for (String name : prefs.getAll().keySet()) {
                if (!name.startsWith("recent/")) continue;
                if (sameStation) previous.put(prefs.getString(name, ""), name.substring(7));
                edit.remove(name);
            }
            for (int i = 0; i < items.length(); i++) {
                JSONObject item = items.optJSONObject(i);
                String key = item.optJSONArray("key").toString();
                String id = previous.get(key);
                if (id == null) id = UUID.randomUUID().toString();
                edit.putString("recent/" + id, key);
                try { item.put("id", id); } catch (JSONException impossible) { return; }
            }
            edit.putString("items", items.toString()).putString("origin", origin).apply();
            AppWidgetManager manager = AppWidgetManager.getInstance(app);
            Class<?> provider = favorites ? FavoritesWidget.class : RecentWidget.class;
            for (int id : manager.getAppWidgetIds(new ComponentName(app, provider))) {
                render(app, manager, id, items, favorites, favorites ? options(app).getInt("page/" + id, 0) : 0);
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
        refresh(context, ids, null);
    }

    private void refresh(Context context, int[] ids, Integer page) {
        Context app = context.getApplicationContext();
        PendingResult pending = goAsync();
        WORKER.execute(() -> {
            try {
                redraw(app, this instanceof FavoritesWidget, ids, page);
            } finally {
                if (pending != null) pending.finish();
            }
        });
    }

    private static void redraw(Context app, boolean favorites, int[] ids, Integer page) {
        SharedPreferences prefs = library(app, favorites);
        JSONArray items = new JSONArray();
        if (prefs.getString("origin", "").equals(Station.ORIGIN)) {
            try { items = new JSONArray(prefs.getString("items", "[]")); }
            catch (JSONException ignored) { /* Show an empty state until the next sync. */ }
        }
        AppWidgetManager manager = AppWidgetManager.getInstance(app);
        for (int id : ids) render(app, manager, id, items, favorites,
                page != null ? page : options(app).getInt("page/" + id, 0));
    }

    private static void render(Context app, AppWidgetManager manager, int id, JSONArray items, boolean favorites, int page) {
        int pages = Math.max(1, (items.length() + TILES.length - 1) / TILES.length);
        page = Math.floorMod(page, pages);
        options(app).edit().putInt("page/" + id, page).apply();
        RemoteViews views = new RemoteViews(app.getPackageName(), R.layout.widget_recent);
        views.setTextViewText(R.id.recent_header, favorites ? "Favorites" : "Recent Games");
        views.setTextViewText(R.id.recent_empty, favorites
                ? "Open GuyStation and add a game to Favorites." : "Open GuyStation and play a game to see it here.");
        Intent setup = new Intent(app, GameWidgetSetupActivity.class)
                .setAction(AppWidgetManager.ACTION_APPWIDGET_CONFIGURE)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        views.setOnClickPendingIntent(R.id.game_widget_settings, PendingIntent.getActivity(app, id, setup, FLAGS));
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
            Intent click = new Intent(app, favorites ? FavoritesWidget.class : RecentWidget.class).setAction(PAGE)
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
            Intent launch = GameLinks.intent(app, entry.optString("id")).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
            views.setOnClickPendingIntent(TILES[i], PendingIntent.getActivity(app, id, launch, FLAGS));
        }
        manager.updateAppWidget(id, views);
    }
}
