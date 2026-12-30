package net.guystation;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.util.Base64;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

/** Pinned games and game widgets open the existing menu in the current player profile. */
final class GameLinks {
    private static final String ACTION = "net.guystation.OPEN_GAME";
    private final Activity activity;
    private final WebView web;
    private final SharedPreferences prefs;
    private WebMessagePort port;
    private int generation;
    private String pending;
    private String pendingOrigin;
    private JSONArray favoriteBatch;

    GameLinks(Activity activity, WebView web) {
        this.activity = activity;
        this.web = web;
        prefs = preferences(activity);
    }

    static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("game_links", Context.MODE_PRIVATE);
    }

    static Intent intent(Context context, String id) {
        return new Intent(context, MainActivity.class).setAction(ACTION)
                .setData(Uri.parse("guystation-game://launch/" + id))
                .setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    }

    // MainActivity is exported. An external caller cannot supply an arbitrary
    // game, URL or script. Only resolve opaque IDs created on this device.
    void receive(Intent intent) {
        Uri uri = intent.getData();
        if (!ACTION.equals(intent.getAction()) || uri == null ||
                !"guystation-game".equals(uri.getScheme()) || !"launch".equals(uri.getHost())) return;
        String id = uri.getLastPathSegment();
        if (id == null || !id.matches("[a-f0-9-]{36}")) return;
        pendingOrigin = Station.ORIGIN;
        pending = prefs.getString("pin/" + pendingOrigin + "/" + id, null);
        if (pending == null) {
            int widgetId = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
            // Pre-1.2 Recent widgets omitted the widget ID. Keep those taps working until redrawn.
            boolean favorites = false;
            if (widgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
                AppWidgetProviderInfo info = AppWidgetManager.getInstance(activity).getAppWidgetInfo(widgetId);
                if (info == null) return;
                favorites = new ComponentName(activity, FavoritesWidget.class).equals(info.provider);
                if (!favorites && !new ComponentName(activity, RecentWidget.class).equals(info.provider)) return;
            }
            SharedPreferences library = RecentWidget.library(activity, favorites);
            if (library.getString("origin", "").equals(pendingOrigin)) {
                String key = library.getString("recent/" + id, null);
                if (key != null) try {
                    pending = new JSONObject().put("key", new JSONArray(key))
                            .put("mode", RecentWidget.mode(activity, widgetId)).toString();
                } catch (JSONException ignored) { /* An invalid cached item cannot launch. */ }
            }
        }
        if (pending == null) toast("This shortcut is no longer available.");
    }

    void deliver() {
        if (pending == null || port == null || !Station.trusted(web.getUrl()) || !Station.ORIGIN.equals(pendingOrigin)) return;
        port.postMessage(new WebMessage(pending));
        pending = null;
    }

    void disconnect() {
        generation++;
        favoriteBatch = null;
        if (port != null) port.close();
        port = null;
        if (Station.ORIGIN != null && !Station.ORIGIN.equals(prefs.getString("origin", Station.ORIGIN))) {
            RecentWidget.reset(activity);
        }
    }

    void attach() {
        if (!Station.trusted(web.getUrl())) return;
        final int expected = generation;
        final String token = UUID.randomUUID().toString();
        String script;
        try (InputStream input = activity.getAssets().open("game-links.js")) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            for (int n; (n = input.read(buffer)) > 0; ) bytes.write(buffer, 0, n);
            script = bytes.toString(StandardCharsets.UTF_8.name());
        } catch (IOException missing) { return; }
        web.evaluateJavascript(script + "(" + JSONObject.quote(token) + ")", installed -> {
            if (!"true".equals(installed) || generation != expected || !Station.trusted(web.getUrl())) return;
            WebMessagePort[] ports = web.createWebMessageChannel();
            port = ports[0];
            port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                @Override public void onMessage(WebMessagePort sender, WebMessage message) {
                    if (expected != generation || port != ports[0] || !Station.trusted(web.getUrl())) return;
                    handle(message.getData());
                }
            });
            web.postWebMessage(new WebMessage(token, new WebMessagePort[]{ports[1]}), Uri.parse(Station.ORIGIN));
            deliver();
        });
    }

    private void handle(String data) {
        if (data == null || data.length() > 900000) return;
        try {
            JSONObject message = new JSONObject(data);
            if ("pin".equals(message.optString("type")) && web.hasWindowFocus() && web.isShown()) {
                JSONObject item = message.getJSONObject("item");
                if (valid(item)) pin(item);
            } else if ("recent".equals(message.optString("type")) || "favorites".equals(message.optString("type"))) {
                boolean favorites = "favorites".equals(message.getString("type"));
                JSONArray items = message.getJSONArray("items");
                if (items.length() > (favorites ? 12 : 20)) return;
                for (int i = 0; i < items.length(); i++) {
                    if (!valid(items.getJSONObject(i))) return;
                }
                // Only replace a Favorites shelf after the last thumbnail batch arrives.
                if (favorites) {
                    int offset = message.getInt("offset");
                    if (offset == 0) favoriteBatch = new JSONArray();
                    if (favoriteBatch == null || favoriteBatch.length() != offset) return;
                    for (int i = 0; i < items.length(); i++) favoriteBatch.put(items.getJSONObject(i));
                    if (!message.getBoolean("last")) return;
                    items = favoriteBatch;
                    favoriteBatch = null;
                }
                RecentWidget.update(activity.getApplicationContext(), items, favorites);
            }
        } catch (JSONException ignored) { /* Discard malformed page messages. */ }
    }

    private static boolean valid(JSONObject item) throws JSONException {
        JSONArray key = item.getJSONArray("key");
        return key.length() == 3 && key.get(0) instanceof String && key.get(1) instanceof String
                && key.get(2) instanceof JSONArray && key.toString().length() <= 8192
                && !item.getString("title").trim().isEmpty() && item.getString("title").length() <= 1024
                && item.optString("art").length() <= 51200;
    }

    static Bitmap thumbnail(JSONObject item) {
        try {
            String art = item.optString("art");
            if (art.isEmpty()) return null;
            byte[] data = Base64.decode(art, Base64.NO_WRAP);
            BitmapFactory.Options info = new BitmapFactory.Options();
            info.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(data, 0, data.length, info);
            if (info.outWidth != 144 || info.outHeight != 184) return null;
            return BitmapFactory.decodeByteArray(data, 0, data.length);
        } catch (IllegalArgumentException invalid) {
            return null;
        }
    }

    private void pin(JSONObject item) throws JSONException {
        ShortcutManager launcher = activity.getSystemService(ShortcutManager.class);
        if (launcher == null || !launcher.isRequestPinShortcutSupported()) {
            toast("Your home screen doesn’t support pinned shortcuts.");
            return;
        }
        String key = item.getJSONArray("key").toString();
        String origin = Station.ORIGIN;
        String id = prefs.getString("id/" + origin + "/" + key, null);
        if (id == null) {
            id = UUID.randomUUID().toString();
            prefs.edit().putString("id/" + origin + "/" + key, id).putString("pin/" + origin + "/" + id, key).apply();
        }
        Bitmap art = thumbnail(item);
        Icon icon = art != null ? Icon.createWithBitmap(art) : Icon.createWithResource(activity, R.drawable.station_train);
        String title = item.getString("title");
        try {
            ShortcutInfo shortcut = new ShortcutInfo.Builder(activity, "game-" + id)
                    .setShortLabel(title).setLongLabel(title).setIcon(icon)
                    .setIntent(intent(activity, id)).build();
            if (!launcher.requestPinShortcut(shortcut, null)) toast("Couldn’t pin this game on your home screen.");
        } catch (RuntimeException unavailable) {
            toast("Couldn’t pin this game on your home screen.");
        }
    }

    private void toast(String message) {
        Toast.makeText(activity, message, Toast.LENGTH_SHORT).show();
    }
}
