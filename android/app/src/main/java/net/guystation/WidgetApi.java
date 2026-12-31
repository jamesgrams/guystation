package net.guystation;

import android.webkit.CookieManager;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

import javax.net.ssl.HttpsURLConnection;

/** The widget talks only to GuyStation. TV addresses and pairing keys stay on the station. */
final class WidgetApi {
    static final Remote MEDIA = new Remote("guystation", "GuyStation Media", "media", false);

    static final class Remote {
        final String id, name, type;
        final boolean canWake;

        Remote(String id, String name, String type, boolean canWake) {
            this.id = id;
            this.name = name;
            this.type = type;
            this.canWake = canWake;
        }

        String kind() {
            switch (type) {
                case "roku": return "Roku TV";
                case "webos": return "LG webOS";
                case "frame": return "Samsung The Frame";
                case "samsung": return "Samsung TV";
                case "bravia": return "Sony BRAVIA";
                default: return "Keyboard and playback";
            }
        }

        String encode() {
            return new JSONArray().put(id).put(name).put(type).put(canWake).toString();
        }

        static Remote decode(String stored) {
            if (stored == null) return null;
            try {
                JSONArray data = new JSONArray(stored);
                return new Remote(data.getString(0), data.getString(1), data.getString(2), data.getBoolean(3));
            } catch (JSONException invalid) {
                return null;
            }
        }
    }

    static List<Remote> televisions() throws IOException, JSONException {
        JSONArray list = post(new JSONObject().put("action", "list")).getJSONArray("remotes");
        List<Remote> choices = new ArrayList<>();
        for (int i = 0; i < list.length(); i++) {
            JSONObject tv = list.getJSONObject(i);
            String type = tv.getString("type");
            boolean needsWakeSetup = "webos".equals(type) || "samsung".equals(type) || "frame".equals(type);
            boolean wake = !needsWakeSetup || (!tv.isNull("mac") && !tv.getString("mac").isEmpty()) ||
                    tv.optBoolean("powerPaired");
            choices.add(new Remote(tv.getString("id"), tv.getString("name"), type, wake && !MEDIA.type.equals(type)));
        }
        return choices;
    }

    static void press(Remote remote, String action) throws IOException, JSONException {
        post(new JSONObject().put("id", remote.id).put("action", action));
    }

    static final class RemoteError extends IOException {
        RemoteError(String message) { super(message); }
    }

    static String message(Exception error) {
        return error instanceof RemoteError ? error.getMessage() :
                "Couldn’t reach GuyStation. Check your connection and open the app to sign in.";
    }

    static JSONObject media(String origin, String action) throws IOException, JSONException {
        return post(origin, new JSONObject().put("id", MEDIA.id).put("action", action));
    }

    private static JSONObject post(JSONObject body) throws IOException, JSONException {
        return post(Station.ORIGIN, body);
    }

    private static JSONObject post(String origin, JSONObject body) throws IOException, JSONException {
        if (origin == null || !origin.equals(Station.ORIGIN)) throw new RemoteError("Open GuyStation to set up your station first.");
        String endpoint = origin + "/tv-remote";
        HttpsURLConnection conn = (HttpsURLConnection) new URL(endpoint).openConnection();
        try {
            conn.setInstanceFollowRedirects(false);
            conn.setUseCaches(false);
            conn.setConnectTimeout(2500);
            // Allow for both LG wake rounds and The Frame's four-second Power hold.
            String action = body.optString("action");
            conn.setReadTimeout("wake".equals(action) ? 32000 : "powerOff".equals(action) ? 12000 : 4500);
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setRequestProperty("Origin", origin);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("Accept", "application/json");
            String cookies = CookieManager.getInstance().getCookie(endpoint);
            if (cookies != null && !cookies.isEmpty()) conn.setRequestProperty("Cookie", cookies);
            Station.authorize(conn);
            byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
            // Stream exactly once. A repeat could undo a mute or playback toggle.
            conn.setFixedLengthStreamingMode(bytes.length);
            if (!origin.equals(Station.ORIGIN)) throw new RemoteError("Station changed. Try again.");
            try (OutputStream out = conn.getOutputStream()) { out.write(bytes); }

            int status = conn.getResponseCode();
            if (status == 401 || status == 403 || (status >= 300 && status < 400)) {
                throw new RemoteError("Open GuyStation and sign in, then try again.");
            }
            if (status == 404) throw new RemoteError("Remote unavailable. Tap the widget’s settings to choose another.");
            if (status != 200) throw new RemoteError("Command failed. Check the remote in GuyStation.");
            String contentType = conn.getContentType();
            if (contentType == null || !contentType.startsWith("application/json")) {
                throw new RemoteError("Open GuyStation and sign in, then try again.");
            }
            try (InputStream in = conn.getInputStream()) {
                ByteArrayOutputStream response = new ByteArrayOutputStream();
                byte[] buffer = new byte[2048];
                for (int n; (n = in.read(buffer)) > 0; ) {
                    if (response.size() + n > 131072) throw new IOException("Remote response too large");
                    response.write(buffer, 0, n);
                }
                return new JSONObject(response.toString("UTF-8"));
            }
        } finally {
            conn.disconnect();
        }
    }

    private WidgetApi() {}
}
