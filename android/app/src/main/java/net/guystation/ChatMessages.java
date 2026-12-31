package net.guystation;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;
import android.widget.Toast;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.stream.Collectors;

import javax.net.ssl.HttpsURLConnection;

/** Native permissions and the system save picker for the station's Messages panel. */
final class ChatMessages {
    static final String DOWNLOAD = "message-file:";
    static final String PREPARE = "walkie-permission";
    static final int SAVE_FILE = 11;
    private final Activity activity;
    private final WebView web;
    private PermissionRequest microphone;
    private int nextCode = 100, prompt;
    private String attachment;

    ChatMessages(Activity activity, WebView web) {
        this.activity = activity;
        this.web = web;
    }

    String bridgeScript() {
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                activity.getAssets().open("messages.js"), StandardCharsets.UTF_8))) {
            return reader.lines().collect(Collectors.joining("\n")) + "(port," + canRecord() + ");";
        } catch (IOException missing) { return ""; }
    }

    private boolean home() {
        return !activity.isFinishing() && !activity.isDestroyed()
                && Station.trusted(web.getUrl()) && "/".equals(Uri.parse(web.getUrl()).getEncodedPath());
    }

    private boolean foreground() {
        return home() && web.isShown() && web.hasWindowFocus();
    }

    private boolean canRecord() {
        return activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
    }

    void syncPermission(WebMessagePort port) {
        if (port != null && home()) port.postMessage(new WebMessage(canRecord() ? "walkie:allowed" : "walkie:denied"));
    }

    // Keep the system permission dialog separate from WebView's capture request.
    // Granting Android permission after the finger lifts must never start audio.
    void prepareMicrophone(WebMessagePort port) {
        if (prompt != 0 || microphone != null || !foreground()) return;
        if (++nextCode > 30000) nextCode = 100;
        final int code = prompt = nextCode;
        web.evaluateJavascript("window.__gsTakeWalkiePress && window.__gsTakeWalkiePress(true)", result -> {
            if (prompt != code) return;
            if (!"true".equals(result) || !foreground()) {
                prompt = 0;
            } else if (canRecord()) {
                permissionResult(code, port);
            } else {
                activity.requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, code);
            }
        });
    }

    void permissionResult(int request, WebMessagePort port) {
        if (prompt == 0 || request != prompt) return;
        prompt = 0;
        if (!home() || port == null) return;
        syncPermission(port);
        toast(canRecord() ? "Hold Walkie Talkie again to talk." :
                "Allow microphone access in Android Settings → Apps → GuyStation → Permissions.");
    }

    void requestMicrophone(PermissionRequest request) {
        String[] resources = request.getResources();
        if (microphone != null || prompt != 0 || !foreground() || !canRecord() || request.getOrigin() == null
                || !Station.trusted(request.getOrigin().toString()) || resources.length != 1
                || !PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resources[0])) {
            request.deny();
            return;
        }
        microphone = request;
        web.evaluateJavascript("window.__gsTakeWalkiePress && window.__gsTakeWalkiePress()", result -> {
            if (microphone == request) finishPermission("true".equals(result) && foreground() && canRecord());
        });
    }

    void canceled(PermissionRequest request) {
        if (microphone == request) microphone = null;
    }

    private void finishPermission(boolean allow) {
        PermissionRequest request = microphone;
        if (request == null) return;
        canceled(request);
        if (allow) request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        else request.deny();
    }

    void stop() {
        finishPermission(false);
    }

    void disconnect() {
        prompt = 0;
        stop();
        attachment = null;
    }

    void saveAs(String message) {
        if (attachment != null || !foreground() || message.length() > 2048) return;
        try {
            JSONObject link = new JSONObject(message);
            String path = link.getString("path");
            if (!path.matches("/message-file/[a-f0-9]{32}")) return;
            String name = link.optString("name").replaceAll("[\\\\/\\p{Cc}\\p{Cf}]", "_").trim();
            if (name.isEmpty() || name.equals(".") || name.equals("..")) name = "attachment";
            attachment = Station.ORIGIN + path;
            activity.startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE).setType("application/octet-stream")
                    .putExtra(Intent.EXTRA_TITLE, name), SAVE_FILE);
        } catch (JSONException ignored) {
        } catch (ActivityNotFoundException unavailable) {
            attachment = null;
            toast("No app is available to save this file.");
        }
    }

    void saveResult(int result, Intent data) {
        String address = attachment;
        attachment = null;
        Uri target = data == null ? null : data.getData();
        if (result != Activity.RESULT_OK || target == null || !"content".equals(target.getScheme())
                || !home() || !Station.trusted(address)) return;
        String cookies = CookieManager.getInstance().getCookie(address);
        toast("Saving attachment…");
        new Thread(() -> {
            try {
                toast(download(address, cookies, target) ? "File saved." :
                        "This attachment is gone. The chat history may have been cleared.");
            } catch (IOException | RuntimeException failed) {
                toast("Couldn’t save the attachment. Check your connection and free space.");
            }
        }, "chat-download").start();
    }

    private boolean download(String address, String cookies, Uri target) throws IOException {
        HttpsURLConnection connection = (HttpsURLConnection) new URL(address).openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(30000);
            connection.setRequestProperty("Accept-Encoding", "identity");
            if (cookies != null) connection.setRequestProperty("Cookie", cookies);
            Station.authorize(connection);
            int status = connection.getResponseCode();
            if (status == 404 || status == 410) return false;
            if (status != 200) throw new IOException("Attachment unavailable");
            String type = connection.getHeaderField("Content-Disposition");
            if (type == null || !type.split(";", 2)[0].trim().equalsIgnoreCase("attachment"))
                throw new IOException("Unexpected attachment response");
            try (InputStream in = connection.getInputStream();
                 OutputStream out = activity.getContentResolver().openOutputStream(target, "w")) {
                if (out == null) throw new IOException("File cannot be written");
                copy(in, out, connection.getContentLengthLong());
            }
            return true;
        } finally { connection.disconnect(); }
    }

    // Keep the buffer independent of the attachment size, including over 2 GiB.
    static void copy(InputStream in, OutputStream out, long size) throws IOException {
        byte[] buffer = new byte[65536];
        long count = 0;
        for (int n; (n = in.read(buffer)) != -1; ) {
            count += n;
            if (size >= 0 && count > size) throw new IOException("Unexpected attachment length");
            out.write(buffer, 0, n);
        }
        if (size >= 0 && size != count) throw new IOException("Incomplete attachment");
    }

    private void toast(String message) {
        activity.runOnUiThread(() -> Toast.makeText(activity, message, Toast.LENGTH_SHORT).show());
    }
}
