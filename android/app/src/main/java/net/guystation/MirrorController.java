package net.guystation;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.os.RemoteException;
import android.os.ResultReceiver;
import android.webkit.WebView;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;

/** Receives only the origin-bound, top-frame WebMessagePort from MainActivity. */
final class MirrorController {
    private final Activity activity;
    private final WebView web;
    private String id;
    private String destination;
    private int pickerCode = 37000;
    private boolean picking;
    private boolean askingPermissions;
    private boolean includeAudio;
    private Messenger service;

    MirrorController(Activity activity, WebView web) {
        this.activity = activity;
        this.web = web;
    }

    boolean isCasting() {
        return id != null;
    }

    private boolean trusted() {
        return Station.trusted(web.getUrl());
    }

    void onMessage(String json) {
        if (json == null || json.length() > 100000 || !trusted()) return;
        try {
            JSONObject message = new JSONObject(json);
            String token = message.getString("id");
            String action = message.getString("type");
            if ("prepare".equals(action)) {
                if (id != null || !token.matches("[0-9a-f]{32}")) return;
                id = token;
                if (!web.hasWindowFocus() || !web.isShown()) {
                    finish("denied");
                    return;
                }
                String name = message.optString("name", "GuyStation");
                destination = name.length() <= 64 ? name : "GuyStation";
                // A stale picker result from before navigation cannot authorize a new cast.
                pickerCode = pickerCode == 47000 ? 37000 : pickerCode + 1;
                // Choosing another app in Android's picker can leave GuyStation in
                // the background, where Android won't display a permission prompt.
                ArrayList<String> permissions = new ArrayList<>();
                includeAudio = Build.VERSION.SDK_INT >= 29 && message.optBoolean("audio");
                if (includeAudio && !canCaptureAudio()) permissions.add(android.Manifest.permission.RECORD_AUDIO);
                if (Build.VERSION.SDK_INT >= 33
                        && activity.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                            != PackageManager.PERMISSION_GRANTED
                        && !activity.getPreferences(Activity.MODE_PRIVATE).getBoolean("askedNotifications", false)) {
                    activity.getPreferences(Activity.MODE_PRIVATE).edit().putBoolean("askedNotifications", true).apply();
                    permissions.add(android.Manifest.permission.POST_NOTIFICATIONS);
                }
                if (permissions.isEmpty()) openPicker();
                else {
                    askingPermissions = true;
                    activity.requestPermissions(permissions.toArray(new String[0]), pickerCode);
                }
            } else if (token.equals(id)) {
                if ("stop".equals(action)) stop();
                else if (service != null && ("start".equals(action) || "signal".equals(action))) {
                    Message command = Message.obtain();
                    command.getData().putString("json", json);
                    service.send(command);
                }
            }
        } catch (JSONException ignored) {
            // No action on malformed JS messages.
        } catch (RuntimeException | RemoteException error) {
            finish("failed");
        }
    }

    private boolean canCaptureAudio() {
        return activity.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
    }

    void onPermissionResult(int code) {
        // Either permission can be declined without preventing a screen-only cast.
        if (code == pickerCode && askingPermissions && id != null) openPicker();
    }

    private void openPicker() {
        askingPermissions = false;
        if (!trusted() || activity.isFinishing() || activity.isDestroyed()) {
            finish("denied");
            return;
        }
        try {
            picking = true;
            MediaProjectionManager manager = activity.getSystemService(MediaProjectionManager.class);
            activity.startActivityForResult(manager.createScreenCaptureIntent(), pickerCode);
        } catch (RuntimeException error) {
            finish("failed");
        }
    }

    boolean onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode != pickerCode) return false;
        if (!picking || id == null) return true;
        picking = false;
        if (resultCode != Activity.RESULT_OK || data == null || !trusted()) {
            finish("denied");
            return true;
        }
        final String token = id;
        final boolean audio = includeAudio && canCaptureAudio();
        ResultReceiver events = new ResultReceiver(new Handler(Looper.getMainLooper())) {
            @Override protected void onReceiveResult(int code, Bundle event) {
                if (!token.equals(id)) return;
                if (!trusted()) {
                    stop();
                    return;
                }
                String type = event.getString("type");
                if ("ready".equals(type)) {
                    service = event.getParcelable("service");
                    if (includeAudio && !audio) notifyPage(token, "audio-denied", null);
                }
                if ("ended".equals(type) || "failed".equals(type)) {
                    id = null;
                    service = null;
                }
                notifyPage(token, type, event.getString("signal"));
            }
        };
        try {
            activity.startForegroundService(new Intent(activity, MirrorService.class)
                    .putExtra("id", token).putExtra("destination", destination)
                    .putExtra("audio", audio)
                    .putExtra("events", events).putExtra("permission", data));
        } catch (RuntimeException error) {
            finish("failed");
        }
        return true;
    }

    private void notifyPage(String token, String type, String signal) {
        try {
            JSONObject event = signal == null ? new JSONObject() : new JSONObject(signal);
            event.put("id", token).put("type", type);
            String quoted = JSONObject.quote(event.toString()).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
            web.evaluateJavascript("window.screenMirror && window.screenMirror.androidEvent(JSON.parse(" + quoted + "))", null);
        } catch (JSONException ignored) {
            finish("failed");
        }
    }

    void stop() {
        finish("ended");
    }

    private void finish(String reason) {
        String token = id;
        if (token == null) return;
        id = null;
        service = null;
        picking = false;
        askingPermissions = false;
        activity.stopService(new Intent(activity, MirrorService.class));
        if (trusted()) notifyPage(token, reason, null);
    }
}
