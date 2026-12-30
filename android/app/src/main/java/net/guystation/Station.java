package net.guystation;

import android.app.Application;
import android.content.SharedPreferences;
import android.net.Uri;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.HttpsURLConnection;

/** All native requests and credentials are scoped to the user's configured HTTPS origin. */
public final class Station extends Application {
    static volatile String HOST, ORIGIN;
    static SharedPreferences settings;
    private static final String KEY = "GuyStationHttpAuth";
    private static SharedPreferences prefs;
    private static volatile String session;

    @Override public void onCreate() {
        super.onCreate();
        prefs = getSharedPreferences("station", MODE_PRIVATE);
        settings = getSharedPreferences("connection", MODE_PRIVATE);
        select(StationUrl.parse(settings.getString("origin", null)));
    }

    static synchronized void select(String origin) {
        if (!java.util.Objects.equals(origin, prefs.getString("origin", null)) || origin == null) forgetLogin();
        HOST = origin == null ? null : Uri.parse(origin).getHost();
        ORIGIN = origin;
    }

    static boolean trusted(String url) {
        if (url == null || ORIGIN == null) return false;
        Uri page = Uri.parse(url);
        return "https".equals(page.getScheme()) && page.getUserInfo() == null
                && ORIGIN.equalsIgnoreCase("https://" + page.getEncodedAuthority());
    }

    private static SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(KEY)) return (SecretKey) store.getKey(KEY, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }

    static synchronized boolean saveLogin(String name, String password, boolean remember) {
        session = name + ":" + password;
        prefs.edit().clear().apply();
        if (!remember) return true;
        try {
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, key());
            byte[] sealed = c.doFinal(session.getBytes(StandardCharsets.UTF_8));
            prefs.edit().putString("origin", ORIGIN).putString("iv", Base64.encodeToString(c.getIV(), Base64.NO_WRAP))
                    .putString("account", Base64.encodeToString(sealed, Base64.NO_WRAP)).apply();
            return true;
        } catch (Exception unavailable) {
            return false;
        }
    }

    static synchronized void forgetLogin() {
        session = null;
        prefs.edit().clear().apply();
    }

    static synchronized String login() {
        if (session == null && prefs.contains("account")) {
            try {
                Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
                c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128,
                        Base64.decode(prefs.getString("iv", ""), Base64.NO_WRAP)));
                session = new String(c.doFinal(Base64.decode(prefs.getString("account", ""), Base64.NO_WRAP)),
                        StandardCharsets.UTF_8);
            } catch (Exception unavailable) {
                forgetLogin();
            }
        }
        return session;
    }

    static synchronized void authorize(HttpsURLConnection connection) {
        if (!trusted(connection.getURL().toString())) return;
        String account = login();
        if (account != null) connection.setRequestProperty("Authorization",
                "Basic " + Base64.encodeToString(account.getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP));
    }
}
