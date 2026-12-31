package net.guystation;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.provider.Settings;
import android.text.InputType;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.HttpAuthHandler;
import android.webkit.PermissionRequest;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.IOException;
import java.util.ArrayList;
import java.util.UUID;

public final class MainActivity extends Activity {
    private static final int PICK_FILE = 10;
    private static final int BG = Color.rgb(25, 25, 25);
    private FrameLayout root;
    private WebView web;
    private ProgressBar progress;
    private LinearLayout offline;
    private TextView offlineReason;
    private View fullscreen;
    private WebChromeClient.CustomViewCallback exitFullscreen;
    private ValueCallback<Uri[]> fileResult;
    private WebMessagePort castPort;
    private MirrorController mirror;
    private ChatMessages chat;
    private GameLinks gameLinks;
    private final GalleryShare gallery = new GalleryShare();
    private MediaMonitor media;
    private AppUpdates updates;
    private Vibrator vibrator;
    private VibrationEffect buttonPress;
    private boolean configuring;
    private boolean ready, authenticating;
    private String remoteId, pendingLink, loadingLink;
    private int navigation;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets edges = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
                view.setPadding(edges.left, edges.top, edges.right, edges.bottom);
                return insets;
            });
        }

        web = new WebView(this);
        web.setBackgroundColor(BG);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        mirror = new MirrorController(this, web);
        chat = new ChatMessages(this, web);
        gameLinks = new GameLinks(this, web);
        media = new MediaMonitor(this, web);
        updates = new AppUpdates(this);
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        root.addView(progress, new FrameLayout.LayoutParams(-1, dp(3), Gravity.TOP));
        configureWebView();
        receive(getIntent(), state == null);
        if (Station.ORIGIN == null) settings();
        else loadHome();
    }

    private void settings() {
        if (configuring || isFinishing() || isDestroyed()) return;
        configuring = true;
        String previous = Station.ORIGIN;
        boolean autoBefore = Station.settings.getBoolean("automatic", false);
        AppSettings panel = new AppSettings(this, () -> {
            if (previous != null && !previous.equals(Station.ORIGIN)) {
                pendingLink = loadingLink = remoteId = null;
                gallery.clear();
                MediaControls.dismissed = null;
            }
            ready = false;
            disconnectBridge();
            stopService(new Intent(this, MediaControls.class));
            web.clearHistory();
            loadHome();
        }, () -> updates.check(true));
        panel.onDismiss(() -> {
            configuring = false;
            if (ready && !autoBefore && Station.settings.getBoolean("automatic", false)) updates.check(false);
        });
        panel.show();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    // The site's service worker forwards GET requests on subsequent visits.
    // Serve the same sender script on both paths, even before a server update.
    private static WebResourceResponse senderScript(android.content.Context app, WebResourceRequest request) {
        Uri url = request.getUrl();
        if (Station.trusted(url.toString()) && "/assets/screen-mirror.js".equals(url.getPath())
                && "GET".equals(request.getMethod())) {
            try {
                return new WebResourceResponse("application/javascript", "UTF-8", app.getAssets().open("screen-mirror.js"));
            } catch (IOException ignored) { /* Fall back to the station's script. */ }
        }
        return null;
    }

    private void configureWebView() {
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportMultipleWindows(false);
        settings.setUserAgentString(settings.getUserAgentString() + " GuyStationAndroid/1.2");
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        ServiceWorkerController.getInstance().setServiceWorkerClient(new SenderClient(getApplicationContext()));
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri url = request.getUrl();
                if (Station.trusted(url.toString())) return false;
                if ("https".equals(url.getScheme()) || "http".equals(url.getScheme())) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE));
                    } catch (ActivityNotFoundException noBrowser) {
                        toast("No browser is available to open this link.");
                    }
                }
                return true;
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return senderScript(getApplicationContext(), request);
            }

            @Override public void onPageStarted(WebView view, String url, Bitmap icon) {
                navigation++;
                ready = false;
                disconnectBridge();
                progress.setVisibility(View.VISIBLE);
            }

            @Override public void onPageFinished(WebView view, String url) {
                progress.setVisibility(View.GONE);
                if (!Station.trusted(url) || !Station.trusted(view.getUrl()) ||
                        offline != null && offline.getVisibility() == View.VISIBLE) return;
                if (!ready) {
                    ready = true;
                    loadingLink = null;
                    attachBridge();
                    gameLinks.attach();
                    media.connected();
                    if (Station.settings.getBoolean("automatic", false)) updates.check(false);
                    CookieManager.getInstance().flush();
                }
                deliverAction();
            }

            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showOffline();
            }

            @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
                // Never send credentials on a connection Android couldn't verify.
                if (!ready && Station.trusted(error.getUrl())) {
                    showOffline();
                    offlineReason.setText("Couldn’t verify the certificate for\n" + Station.HOST);
                }
            }

            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (request.isForMainFrame() && response.getStatusCode() >= 400 && response.getStatusCode() != 401)
                    showOffline();
            }

            @Override public void onReceivedHttpAuthRequest(WebView view, HttpAuthHandler handler, String host, String realm) {
                if (!Station.trusted(view.getUrl()) || !Station.HOST.equalsIgnoreCase(host)) {
                    handler.cancel();
                    return;
                }
                String saved = Station.login();
                if (saved != null && handler.useHttpAuthUsernamePassword()) {
                    int colon = saved.indexOf(':');
                    handler.proceed(saved.substring(0, colon), saved.substring(colon + 1));
                } else if (authenticating) {
                    handler.cancel();
                } else {
                    if (saved != null) Station.forgetLogin();
                    signIn(handler);
                }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView view, int percent) {
                progress.setProgress(percent);
            }

            @Override public void onShowCustomView(View view, CustomViewCallback callback) {
                if (fullscreen != null) { callback.onCustomViewHidden(); return; }
                fullscreen = view;
                exitFullscreen = callback;
                fullscreen.setKeepScreenOn(true);
                root.addView(view, new FrameLayout.LayoutParams(-1, -1));
                bars(false);
            }

            @Override public void onHideCustomView() { leaveFullscreen(); }

            @Override public void onPermissionRequest(PermissionRequest request) {
                if (ready && castPort != null) chat.requestMicrophone(request);
                else request.deny();
            }

            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                chat.canceled(request);
            }

            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (!Station.trusted(view.getUrl()) || fileResult != null) return false;
                if (gallery.deliverFile(params, callback)) return true;
                fileResult = callback;
                try {
                    startActivityForResult(gallery.picker(params), PICK_FILE);
                } catch (ActivityNotFoundException missing) {
                    fileResult = null;
                    callback.onReceiveValue(null);
                }
                return true;
            }
        });
    }

    private static final class SenderClient extends ServiceWorkerClient {
        private final android.content.Context app;
        SenderClient(android.content.Context app) { this.app = app; }

        @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) {
            return senderScript(app, request);
        }
    }

    private void attachBridge() {
        // Transfer a message port only to the top-level GuyStation document.
        // No Java interface is exposed to embedded frames or other origins.
        final int generation = navigation;
        final String token = UUID.randomUUID().toString();
        web.evaluateJavascript("(function(){if(location.origin!=='" + Station.ORIGIN + "')return false;"
                + "function receive(e){if(e.data!==" + JSONObject.quote(token) + "||e.ports.length!==1)return;"
                + "removeEventListener('message',receive);window.GuyStationMirror=e.ports[0];"
                + "window.GuyStationMirror.playbackAudio=" + (Build.VERSION.SDK_INT >= 29) + ";"
                + "window.GuyStationMirror.touchHaptics=true;window.GuyStationMirror.testHaptics=true;"
                + "const port=e.ports[0];" + chat.bridgeScript()
                + "new MutationObserver(()=>{const f=document.getElementById('power-options-form');"
                + "if(!f||f.querySelector('#android-app-settings'))return;"
                + "const b=createButton('Android App',()=>port.postMessage('settings'));"
                + "b.id='android-app-settings';f.appendChild(b)}).observe(document.body,{childList:true,subtree:true});}"
                + "addEventListener('message',receive);return true;})()", installed -> {
            if (!"true".equals(installed) || generation != navigation || !ready || !Station.trusted(web.getUrl())) return;
            WebMessagePort[] channel = web.createWebMessageChannel();
            castPort = channel[0];
            castPort.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                @Override public void onMessage(WebMessagePort port, WebMessage message) {
                    if (generation != navigation || !ready || channel[0] != castPort || !Station.trusted(web.getUrl())) return;
                    if ("settings".equals(message.getData())) { if (web.hasWindowFocus()) settings(); }
                    else if ("touch-haptic".equals(message.getData())) controllerHaptics(false);
                    else if ("test-haptics".equals(message.getData())) controllerHaptics(true);
                    else if ("gallery-start".equals(message.getData())) web.setKeepScreenOn(true);
                    else if ("gallery-stop".equals(message.getData())) web.setKeepScreenOn(false);
                    else if (ChatMessages.PREPARE.equals(message.getData())) chat.prepareMicrophone(port);
                    else if (message.getData() != null && message.getData().startsWith(ChatMessages.DOWNLOAD))
                        chat.saveAs(message.getData().substring(ChatMessages.DOWNLOAD.length()));
                    else mirror.onMessage(message.getData());
                }
            });
            web.postWebMessage(new WebMessage(token, new WebMessagePort[]{channel[1]}),
                    Uri.parse(Station.ORIGIN));
        });
    }

    // Only the foreground station can request these two fixed effects.
    private void controllerHaptics(boolean preview) {
        if (!web.hasWindowFocus() || !web.isShown()) return;
        try {
            if (buttonPress == null) {
                vibrator = Build.VERSION.SDK_INT >= 31
                        ? getSystemService(VibratorManager.class).getDefaultVibrator()
                        : getSystemService(Vibrator.class);
                if (vibrator == null || !vibrator.hasVibrator()) {
                    if (preview) toast("Android reports no vibration motor on this device.");
                    return;
                }
                boolean heavyClick = Build.VERSION.SDK_INT >= 30 &&
                        vibrator.areAllEffectsSupported(VibrationEffect.EFFECT_HEAVY_CLICK)
                                == Vibrator.VIBRATION_EFFECT_SUPPORT_YES;
                buttonPress = heavyClick ? VibrationEffect.createPredefined(VibrationEffect.EFFECT_HEAVY_CLICK)
                        : VibrationEffect.createOneShot(24, 210);
            }
            // Android 13+ applies the device's touch settings through USAGE_TOUCH.
            if (preview || Build.VERSION.SDK_INT < 33) {
                boolean disabled = Settings.System.getInt(getContentResolver(),
                        Settings.System.HAPTIC_FEEDBACK_ENABLED, 1) == 0;
                if (preview) toast(disabled ? "Touch feedback is off in Android. Check Sound & vibration."
                        : "Testing two pulses. No buzz? Check Sound & vibration.");
                if (disabled && Build.VERSION.SDK_INT < 33) return;
            }
            VibrationEffect effect = preview
                    ? VibrationEffect.createWaveform(new long[]{0, 40, 100, 40}, -1) : buttonPress;
            if (Build.VERSION.SDK_INT >= 33) {
                vibrator.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_TOUCH));
            } else {
                vibrator.vibrate(effect, new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            }
        } catch (RuntimeException unavailable) {
            // A device may deny direct vibration while still providing view feedback.
            root.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
            if (preview) toast("Android couldn’t play the two-pulse test. Check vibration settings.");
        }
    }

    private void disconnectBridge() {
        web.setKeepScreenOn(false);
        if (castPort != null) { castPort.close(); castPort = null; }
        chat.disconnect();
        gameLinks.disconnect();
        media.disconnected();
        mirror.stop();
    }

    private void signIn(HttpAuthHandler handler) {
        authenticating = true;
        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        form.setPadding(dp(24), dp(10), dp(24), 0);
        EditText user = new EditText(this);
        user.setHint("Username");
        user.setSingleLine();
        user.setAutofillHints(View.AUTOFILL_HINT_USERNAME);
        EditText password = new EditText(this);
        password.setHint("Password");
        password.setAutofillHints(View.AUTOFILL_HINT_PASSWORD);
        password.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        CheckBox remember = new CheckBox(this);
        remember.setText("Remember for app and widgets");
        form.addView(user);
        form.addView(password);
        form.addView(remember);
        Runnable cancel = () -> { authenticating = false; handler.cancel(); showOffline(); };
        new AlertDialog.Builder(this).setTitle("Sign in to " + Station.HOST).setView(form)
                .setPositiveButton("Sign in", (dialog, which) -> {
                    authenticating = false;
                    String name = user.getText().toString();
                    String pass = password.getText().toString();
                    if (!Station.saveLogin(name, pass, remember.isChecked())) toast("Sign-in saved for this session only.");
                    handler.proceed(name, pass);
                }).setNegativeButton("Cancel", (dialog, which) -> cancel.run())
                .setOnCancelListener(dialog -> cancel.run()).show();
    }

    private void showOffline() {
        ready = false;
        progress.setVisibility(View.GONE);
        if (offline == null) {
            offline = new LinearLayout(this);
            offline.setOrientation(LinearLayout.VERTICAL);
            offline.setGravity(Gravity.CENTER);
            offline.setPadding(dp(24), dp(12), dp(24), dp(12));
            offline.setBackgroundColor(Color.BLACK);
            ImageView logo = new ImageView(this);
            logo.setImageResource(R.drawable.station_train);
            offline.addView(logo, new LinearLayout.LayoutParams(dp(88), dp(88)));
            TextView title = new TextView(this);
            title.setText("Couldn’t reach GuyStation");
            title.setGravity(Gravity.CENTER);
            title.setTextColor(Color.WHITE);
            title.setTextSize(22);
            title.setPadding(0, dp(18), 0, dp(6));
            offline.addView(title);
            offlineReason = new TextView(this);
            offlineReason.setText(Station.HOST);
            offlineReason.setTextSize(16);
            offlineReason.setGravity(Gravity.CENTER);
            offlineReason.setPadding(0, 0, 0, dp(20));
            offline.addView(offlineReason);
            Button retry = new Button(this);
            retry.setText("Try again");
            retry.setAllCaps(false);
            retry.setOnClickListener(view -> loadHome());
            offline.addView(retry, new LinearLayout.LayoutParams(dp(156), dp(50)));
            Button settings = new Button(this);
            settings.setText("Android App Settings");
            settings.setAllCaps(false);
            settings.setOnClickListener(v -> settings());
            offline.addView(settings, new LinearLayout.LayoutParams(-2, dp(50)));
            root.addView(offline, new FrameLayout.LayoutParams(-1, -1));
        }
        offline.setVisibility(View.VISIBLE);
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        receive(intent, true);
        if (Station.ORIGIN == null) settings();
        else if (offline != null && offline.isShown()) loadHome();
        else deliverAction();
    }

    private void receive(Intent intent, boolean fresh) {
        if (!fresh || intent == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        gameLinks.receive(intent);
        if (gallery.receive(intent)) return;
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            ClipData clip = intent.getClipData();
            pendingLink = SharedLink.extract(text);
            if (pendingLink == null && clip != null && clip.getItemCount() > 0) {
                ClipData.Item first = clip.getItemAt(0);
                pendingLink = SharedLink.extract(first.getUri() != null ? first.getUri().toString() : first.getText());
            }
            if (pendingLink == null) toast("Share a web link with GuyStation.");
        } else {
            String id = intent.getStringExtra("remoteId");
            if (id != null && id.length() <= 128) remoteId = id;
        }
    }

    private void loadHome() {
        if (offline != null) {
            offline.setVisibility(View.GONE);
            offlineReason.setText(Station.HOST);
        }
        Uri.Builder url = Uri.parse(Station.ORIGIN + "/").buildUpon();
        if (pendingLink != null) {
            loadingLink = pendingLink;
            pendingLink = null;
        }
        if (loadingLink != null) url.appendQueryParameter("share_url", loadingLink);
        web.loadUrl(url.build().toString());
    }

    private void deliverAction() {
        if (!ready || !Station.trusted(web.getUrl())) return;
        gameLinks.deliver();
        gallery.open(web);
        if (pendingLink != null) {
            // Reuse the PWA's Picture-in-Picture request without reloading a running viewer.
            String link = pendingLink;
            pendingLink = null;
            web.evaluateJavascript("(function(){if(!window.makeRequest)return false;"
                    + "makeRequest('POST','/pip/start',{url:" + JSONObject.quote(link) + ",muteMode:'game'},"
                    + "r=>standardSuccess(r,'PIP enabled',null,null,null,null,null,null,true),standardFailure);"
                    + "return true;})()", result -> {
                if ("false".equals(result)) {
                    pendingLink = link;
                    loadHome();
                }
            });
        }
        if (remoteId != null) {
            String id = JSONObject.quote(remoteId);
            remoteId = null;
            web.evaluateJavascript("(function open(n){if(!window.tvRemotes||window.makingRequest){"
                    + "if(n>0)setTimeout(()=>open(n-1),100);return;}"
                    + "if(document.querySelector('.black-background, .modal #remote-screencast-form')){"
                    + "if(window.createToast)createToast('Close the viewer to open Remotes.');return;}"
                    + "localStorage.guystationLastRemote=" + id + ";window.tvRemotes.open();})(100)", null);
        }
    }

    private void bars(boolean show) {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController window = getWindow().getInsetsController();
            if (window == null) return;
            window.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            if (show) window.show(WindowInsets.Type.systemBars());
            else window.hide(WindowInsets.Type.systemBars());
        } else {
            root.setSystemUiVisibility(show ? View.SYSTEM_UI_FLAG_VISIBLE :
                    View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
    }

    private void leaveFullscreen() {
        if (fullscreen == null) return;
        root.removeView(fullscreen);
        fullscreen = null;
        bars(true);
        WebChromeClient.CustomViewCallback callback = exitFullscreen;
        exitFullscreen = null;
        callback.onCustomViewHidden();
    }

    @Override public void onBackPressed() {
        if (fullscreen != null) { leaveFullscreen(); return; }
        if (!ready || !Station.trusted(web.getUrl())) { super.onBackPressed(); return; }
        web.evaluateJavascript("(function(){const button=document.querySelector('.black-background #exit-button');"
                + "if(button){button.click();return true;}if(document.querySelector('.modal')&&window.closeModal){"
                + "closeModal();return true;}if(document.querySelector('#functions.open')&&window.closeMenu){"
                + "closeMenu();return true;}return false;})()", handled -> {
            if ("true".equals(handled) || isDestroyed()) return;
            if (mirror.isCasting()) moveTaskToBack(true);
            else if (web.canGoBack()) web.goBack();
            else moveTaskToBack(true);
        });
    }

    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        chat.permissionResult(request, castPort);
        mirror.onPermissionResult(request);
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (mirror.onActivityResult(request, result, data)) return;
        if (request == ChatMessages.SAVE_FILE) {
            chat.saveResult(result, data);
            return;
        }
        if (request == PICK_FILE && fileResult != null) {
            ArrayList<Uri> files = new ArrayList<>();
            if (result == RESULT_OK && data != null) {
                ClipData clip = data.getClipData();
                if (clip != null) for (int i = 0; i < clip.getItemCount(); i++) files.add(clip.getItemAt(i).getUri());
                else files.add(data.getData());
            }
            files.removeIf(uri -> uri == null || !"content".equals(uri.getScheme()));
            fileResult.onReceiveValue(files.isEmpty() ? null : files.toArray(new Uri[0]));
            fileResult = null;
        }
    }

    @Override protected void onResume() {
        super.onResume();
        if (ready) chat.syncPermission(castPort);
        media.visible(true);
        updates.resume();
        if (ready && Station.settings.getBoolean("automatic", false)) updates.check(false);
    }

    @Override protected void onPause() {
        media.visible(false);
        super.onPause();
    }

    @Override protected void onStop() {
        chat.stop();
        super.onStop();
    }

    @Override protected void onDestroy() {
        navigation++;
        ready = false;
        disconnectBridge();
        updates.destroy();
        if (fileResult != null) fileResult.onReceiveValue(null);
        root.removeAllViews();
        web.destroy();
        super.onDestroy();
    }

    private void toast(String message) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
    }
}
