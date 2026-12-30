package net.guystation;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.webkit.CookieManager;
import android.widget.ProgressBar;
import android.widget.Toast;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Locale;

import javax.net.ssl.HttpsURLConnection;

/** Optional station-hosted updates. Android always asks the user before installing. */
final class AppUpdates {
    private static final long DAY = 86400000L;
    private final Activity host;
    private volatile boolean destroyed;
    private volatile Thread worker;
    private Release waiting;
    private AlertDialog dialog;

    AppUpdates(Activity host) { this.host = host; }

    private static final class Release {
        final long version, size;
        final String name, digest, origin;

        Release(String origin, JSONObject info) throws JSONException, IOException {
            this.origin = origin;
            version = info.getLong("versionCode");
            name = info.getString("versionName");
            size = info.getLong("size");
            digest = info.getString("sha256");
            if (version < 1 || !name.matches("[A-Za-z0-9][A-Za-z0-9.+_-]{0,47}") ||
                    size <= 0 || size > 256L * 1024 * 1024 || !digest.matches("[0-9a-f]{64}")) {
                throw new IOException("Invalid Android release");
            }
        }
    }

    private boolean current(String origin) {
        return !destroyed && origin != null && origin.equals(Station.ORIGIN);
    }

    private void toast(String message) { Toast.makeText(host, message, Toast.LENGTH_LONG).show(); }

    private HttpsURLConnection request(String origin, String query) throws IOException {
        String address = origin + "/app/android?" + query;
        if (!current(origin) || !Station.trusted(address)) throw new IOException("Station changed");
        HttpsURLConnection connection = (HttpsURLConnection) new URL(address).openConnection();
        connection.setConnectTimeout(7000);
        connection.setReadTimeout(20000);
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        connection.setRequestProperty("Accept-Encoding", "identity");
        String cookies = CookieManager.getInstance().getCookie(address);
        if (cookies != null && !cookies.isEmpty()) connection.setRequestProperty("Cookie", cookies);
        Station.authorize(connection);
        return connection;
    }

    private static InputStream response(HttpsURLConnection connection) throws IOException {
        int status = connection.getResponseCode();
        if (status != 200) throw new IOException("HTTP " + status);
        return connection.getInputStream();
    }

    void check(boolean manual) {
        String origin = Station.ORIGIN;
        if (!current(origin) || waiting != null || worker != null ||
                (dialog != null && dialog.isShowing())) return;
        String last = "updateChecked/" + origin;
        long age = System.currentTimeMillis() - Station.settings.getLong(last, 0);
        if (!manual && age >= 0 && age < DAY) return;
        // A station without an APK also gets only one automatic probe per day.
        if (!manual) Station.settings.edit().putLong(last, System.currentTimeMillis()).apply();
        if (manual) toast("Checking for updates…");
        worker = new Thread(() -> {
            Release available = null;
            String result = "Couldn’t check for updates. Check your sign-in and the station’s Android download page.";
            try {
                HttpsURLConnection conn = request(origin, "version=1");
                try (InputStream in = response(conn)) {
                    ByteArrayOutputStream data = new ByteArrayOutputStream();
                    byte[] chunk = new byte[1024];
                    for (int n; (n = in.read(chunk)) != -1;) {
                        if (data.size() + n > 16384) throw new IOException("Unexpected version response");
                        data.write(chunk, 0, n);
                    }
                    Release release = new Release(origin, new JSONObject(data.toString("UTF-8")));
                    PackageInfo installed = host.getPackageManager().getPackageInfo(host.getPackageName(), 0);
                    if (release.version > version(installed)) available = release;
                    else result = "GuyStation is up to date.";
                    if (manual) Station.settings.edit().putLong(last, System.currentTimeMillis()).apply();
                } finally { conn.disconnect(); }
            } catch (Exception failed) {
                if ("HTTP 503".equals(failed.getMessage())) result = "No Android build is available on this station.";
            }
            final Release release = available;
            final String message = result;
            host.runOnUiThread(() -> {
                worker = null;
                if (!current(origin) || host.isFinishing()) return;
                if (!manual && !Station.settings.getBoolean("automatic", false)) return;
                if (release != null) offer(release);
                else if (manual) toast(message);
            });
        }, "CheckGuyStationUpdate");
        worker.start();
    }

    private void offer(Release release) {
        dialog = new AlertDialog.Builder(host).setTitle("Update GuyStation?")
                .setMessage(String.format(Locale.getDefault(), "Download version %s (%.1f MB) from %s? Android will ask before installing.",
                        release.name, release.size / 1000000.0, release.origin))
                .setNegativeButton("Later", null)
                .setPositiveButton("Download", (d, w) -> {
                    if (!current(release.origin)) return;
                    if (host.getPackageManager().canRequestPackageInstalls()) download(release);
                    else {
                        waiting = release;
                        try {
                            host.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                    Uri.parse("package:" + host.getPackageName())));
                        } catch (RuntimeException blocked) {
                            waiting = null;
                            toast("Allow GuyStation to install updates in Android Settings, then try again.");
                        }
                    }
                }).show();
    }

    void resume() {
        Release release = waiting;
        waiting = null;
        if (release == null || !current(release.origin)) return;
        if (host.getPackageManager().canRequestPackageInstalls()) download(release);
        else toast("Update canceled. Android needs permission to install updates from GuyStation.");
    }

    private void download(Release release) {
        ProgressBar progress = new ProgressBar(host, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        dialog = new AlertDialog.Builder(host).setTitle("Downloading GuyStation " + release.name)
                .setView(progress).setNegativeButton("Cancel", (d,w) -> cancel())
                .setOnCancelListener(d -> cancel()).show();
        worker = new Thread(() -> {
            File apk = null;
            Thread task = Thread.currentThread();
            boolean staged = false;
            try {
                apk = File.createTempFile("guystation-", ".apk", host.getCacheDir());
                HttpsURLConnection conn = request(release.origin, "download=1");
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                long size = 0;
                int reported = 0;
                try (InputStream in = response(conn); FileOutputStream out = new FileOutputStream(apk)) {
                    byte[] buffer = new byte[65536];
                    for (int n; (n = in.read(buffer)) != -1;) {
                        size += n;
                        if (size > release.size || !current(release.origin) || task != worker) return;
                        out.write(buffer, 0, n);
                        digest.update(buffer, 0, n);
                        int percent = (int) (100 * size / release.size);
                        if (percent > reported) {
                            reported = percent;
                            host.runOnUiThread(() -> progress.setProgress(percent));
                        }
                    }
                } finally { conn.disconnect(); }
                StringBuilder hex = new StringBuilder();
                for (byte b : digest.digest()) hex.append(String.format(Locale.ROOT, "%02x", b & 255));
                if (size != release.size || !hex.toString().equals(release.digest) || !matchesInstalledApp(apk, release)) return;
                stage(apk, release);
                staged = true;
            } catch (Exception failed) {
                // Never fall back to an unverified or externally supplied installer.
            } finally {
                if (apk != null) apk.delete();
                final boolean success = staged;
                host.runOnUiThread(() -> {
                    if (task != worker) return;
                    worker = null;
                    if (dialog != null) dialog.dismiss();
                    if (!success && current(release.origin)) toast("Couldn’t download or verify the GuyStation update.");
                });
            }
        }, "InstallGuyStationUpdate");
        worker.start();
    }

    private static long version(PackageInfo info) {
        return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
    }

    private static Signature[] signers(PackageInfo info) {
        if (Build.VERSION.SDK_INT < 28) return info.signatures;
        return info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners();
    }

    private boolean matchesInstalledApp(File apk, Release release) throws PackageManager.NameNotFoundException {
        PackageManager pm = host.getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo installed = pm.getPackageInfo(host.getPackageName(), flags);
        PackageInfo candidate = pm.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
        if (candidate == null || !installed.packageName.equals(candidate.packageName) ||
                version(candidate) != release.version || version(candidate) <= version(installed) ||
                !release.name.equals(candidate.versionName)) return false;
        Signature[] trusted = signers(installed);
        return trusted != null && trusted.length > 0 && Arrays.equals(trusted, signers(candidate));
    }

    private void stage(File apk, Release release) throws IOException {
        PackageInstaller installer = host.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(host.getPackageName());
        params.setSize(release.size);
        if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED);
        int id = installer.createSession(params);
        boolean committed = false;
        try (PackageInstaller.Session session = installer.openSession(id)) {
            try (FileInputStream in = new FileInputStream(apk); OutputStream out = session.openWrite("base.apk", 0, release.size)) {
                byte[] bytes = new byte[65536];
                for (int n; (n = in.read(bytes)) != -1;) {
                    if (Thread.currentThread() != worker || !current(release.origin)) throw new IOException("Canceled");
                    out.write(bytes, 0, n);
                }
                session.fsync(out);
            }
            // PackageInstaller fills in the status and system confirmation Intent.
            // The target is an explicit private receiver, including on Android 15.
            PendingIntent result = PendingIntent.getBroadcast(host, id, new Intent(host, Result.class),
                    PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0));
            if (Thread.currentThread() != worker || !current(release.origin)) throw new IOException("Canceled");
            session.commit(result.getIntentSender());
            committed = true;
        } finally {
            if (!committed) installer.abandonSession(id);
        }
    }

    public static final class Result extends BroadcastReceiver {
        @Override public void onReceive(Context context, Intent result) {
            int status = result.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent approval = result.getParcelableExtra(Intent.EXTRA_INTENT);
                if (approval != null) {
                    try {
                        context.startActivity(approval.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                        return;
                    } catch (RuntimeException unavailable) { /* Show an error below. */ }
                }
            }
            if (status != PackageInstaller.STATUS_SUCCESS && status != PackageInstaller.STATUS_FAILURE_ABORTED) {
                Toast.makeText(context, "Android couldn’t install this GuyStation update.", Toast.LENGTH_LONG).show();
            }
        }
    }

    private void cancel() {
        Thread task = worker;
        worker = null;
        if (task != null) task.interrupt();
    }

    void destroy() {
        destroyed = true;
        cancel();
        if (dialog != null) dialog.dismiss();
    }
}
