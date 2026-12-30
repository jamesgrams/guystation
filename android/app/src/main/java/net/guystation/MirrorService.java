package net.guystation;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Messenger;
import android.os.ResultReceiver;

import org.json.JSONException;
import org.json.JSONObject;

/** The foreground notification and the projection have the same lifetime. */
public final class MirrorService extends Service {
    private static final String CHANNEL = "mirroring";
    private static final String STOP = "net.guystation.STOP_MIRROR";
    private static final int NOTIFICATION = 183;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable timeout = () -> finish("failed");
    private String id;
    private ResultReceiver events;
    private Intent permission;
    private boolean includeAudio;
    private MirrorPeer peer;
    private boolean finished;

    @Override public IBinder onBind(Intent intent) {
        return null;
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || STOP.equals(intent.getAction())) {
            if (id == null || intent == null || id.equals(intent.getStringExtra("id"))) finish("ended");
            return START_NOT_STICKY;
        }
        if (id != null) return START_NOT_STICKY;
        id = intent.getStringExtra("id");
        events = intent.getParcelableExtra("events");
        permission = intent.getParcelableExtra("permission");
        includeAudio = intent.getBooleanExtra("audio", false);
        if (id == null || events == null || permission == null) {
            finish("failed");
            return START_NOT_STICKY;
        }
        try {
            getSystemService(NotificationManager.class).createNotificationChannel(
                    new NotificationChannel(CHANNEL, "Screen sharing", NotificationManager.IMPORTANCE_LOW));
            PendingIntent stop = PendingIntent.getService(this, NOTIFICATION,
                    new Intent(this, MirrorService.class).setAction(STOP).putExtra("id", id),
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            PendingIntent open = PendingIntent.getActivity(this, NOTIFICATION,
                    new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP |
                            Intent.FLAG_ACTIVITY_CLEAR_TOP), PendingIntent.FLAG_IMMUTABLE);
            Notification.Builder builder = new Notification.Builder(this, CHANNEL)
                    .setSmallIcon(android.R.drawable.ic_menu_share)
                    .setContentTitle("GuyStation screen sharing")
                    .setContentText("Casting to " + intent.getStringExtra("destination"))
                    .setContentIntent(open).setOngoing(true).setOnlyAlertOnce(true)
                    .setCategory(Notification.CATEGORY_SERVICE).setVisibility(Notification.VISIBILITY_PRIVATE)
                    .addAction(new Notification.Action.Builder(android.R.drawable.ic_menu_close_clear_cancel,
                            "Stop casting", stop).build());
            if (Build.VERSION.SDK_INT >= 31) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(NOTIFICATION, builder.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
            } else startForeground(NOTIFICATION, builder.build());

            // Do not start capturing until the destination accepts the invitation.
            main.postDelayed(timeout, 60000);
            Bundle ready = new Bundle();
            ready.putParcelable("service", new Messenger(new Handler(Looper.getMainLooper(), msg -> {
                command(msg.getData().getString("json"));
                return true;
            })));
            send("ready", ready);
        } catch (RuntimeException error) {
            finish("failed");
        }
        return START_NOT_STICKY;
    }

    private void command(String json) {
        if (finished || json == null) return;
        try {
            JSONObject msg = new JSONObject(json);
            if (!id.equals(msg.optString("id"))) return;
            if ("start".equals(msg.optString("type")) && permission != null) {
                main.removeCallbacks(timeout);
                main.postDelayed(timeout, 30000);
                peer = new MirrorPeer(getApplicationContext(), this::onPeerEvent);
                peer.start(permission, includeAudio);
                permission = null;
            } else if ("signal".equals(msg.optString("type")) && peer != null) {
                peer.signal(msg);
            }
        } catch (JSONException | RuntimeException | LinkageError error) {
            finish("failed");
        }
    }

    private void onPeerEvent(String type, String signal) {
        main.post(() -> {
            if (finished) return;
            if ("failed".equals(type) || "ended".equals(type)) {
                finish(type);
                return;
            }
            if ("connected".equals(type)) main.removeCallbacks(timeout);
            if ("disconnected".equals(type)) {
                main.removeCallbacks(timeout);
                main.postDelayed(timeout, 8000);
                return;
            }
            Bundle event = new Bundle();
            if (signal != null) event.putString("signal", signal);
            send(type, event);
        });
    }

    private void send(String type, Bundle event) {
        if (events != null) {
            event.putString("type", type);
            events.send(0, event);
        }
    }

    private void finish(String reason) {
        if (finished) return;
        finished = true;
        main.removeCallbacksAndMessages(null);
        if (peer != null) peer.close();
        peer = null;
        permission = null;
        send(reason, new Bundle());
        events = null;
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override public void onTaskRemoved(Intent rootIntent) {
        finish("ended");
    }

    @Override public void onDestroy() {
        finish("ended");
        super.onDestroy();
    }
}
