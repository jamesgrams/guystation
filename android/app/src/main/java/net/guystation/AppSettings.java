package net.guystation;

import android.app.Activity;
import android.app.AlertDialog;
import android.graphics.Color;
import android.graphics.Typeface;
import android.text.InputType;
import android.view.View;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;


final class AppSettings {
    private final Activity host;
    private final Runnable connected, manualUpdate;
    private final LinearLayout panel;
    private final AlertDialog dialog;
    private final EditText address, name, password;
    private final CheckBox automatic, forget;
    private final boolean first = Station.ORIGIN == null;

    AppSettings(Activity activity, Runnable onConnected, Runnable check) {
        host = activity;
        connected = onConnected;
        manualUpdate = check;
        panel = new LinearLayout(activity);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(22), dp(22), dp(22), dp(16));
        panel.setBackgroundColor(Color.rgb(28, 29, 32));
        ScrollView screen = new ScrollView(activity);
        screen.addView(panel);
        dialog = new AlertDialog.Builder(activity).setView(screen).create();
        dialog.setCanceledOnTouchOutside(!first);
        if (first) dialog.setOnCancelListener(d -> host.finish());

        TextView heading = text(first ? "Connect to GuyStation" : "Android App", 23, Color.WHITE);
        heading.setTypeface(Typeface.DEFAULT_BOLD);
        heading.setPadding(0, 0, 0, dp(8));
        text("Enter your station’s HTTPS address.", 15, 0xffc8cbd2);
        address = field("GuyStation URL", InputType.TYPE_TEXT_VARIATION_URI);
        address.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        if (!first) address.setText(Station.ORIGIN);
        text("HTTP Sign-In  ·  Optional", 15, 0xffc8cbd2).setPadding(0, dp(13), 0, 0);
        name = field("Username", InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        name.setAutofillHints(View.AUTOFILL_HINT_USERNAME);
        password = field("Password", InputType.TYPE_TEXT_VARIATION_PASSWORD);
        password.setAutofillHints(View.AUTOFILL_HINT_PASSWORD);
        forget = option("Forget saved sign-in");
        boolean saved = Station.login() != null;
        forget.setVisibility(saved ? View.VISIBLE : View.GONE);
        forget.setOnCheckedChangeListener((button, checked) -> {
            if (checked) { name.setText(""); password.setText(""); }
            name.setEnabled(!checked);
            password.setEnabled(!checked);
        });
        text(saved ? "Leave both blank to keep your current sign-in." :
                "Credentials are saved encrypted on this device for the app and widgets.", 13, 0xffc8cbd2);
        automatic = option("Automatic Updates");
        automatic.setChecked(Station.settings.getBoolean("automatic", false));
        text("Check this station daily when the app is open. Android asks before installing.", 13, 0xffc8cbd2);
        Button save = button(first ? "Connect" : "Save", v -> apply());
        save.setTextColor(Color.BLACK);
        save.setBackgroundTintList(android.content.res.ColorStateList.valueOf(0xff9bcdff));
        if (!first) {
            button("Check for Updates", v -> { dialog.dismiss(); manualUpdate.run(); });
            button("Cancel", v -> dialog.cancel());
        }
    }

    void show() { dialog.show(); }
    void onDismiss(Runnable callback) { dialog.setOnDismissListener(d -> callback.run()); }
    private int dp(int v) { return Math.round(v * host.getResources().getDisplayMetrics().density); }

    private TextView text(String label, int size, int color) {
        TextView v = new TextView(host);
        v.setText(label);
        v.setTextSize(size);
        v.setTextColor(color);
        panel.addView(v);
        return v;
    }

    private EditText field(String hint, int variation) {
        EditText v = new EditText(host);
        v.setHint(hint);
        v.setSingleLine();
        v.setInputType(InputType.TYPE_CLASS_TEXT | variation);
        panel.addView(v);
        return v;
    }

    private CheckBox option(String label) {
        CheckBox v = new CheckBox(host);
        v.setText(label);
        panel.addView(v);
        return v;
    }

    private Button button(String label, View.OnClickListener action) {
        Button button = new Button(host);
        button.setText(label);
        button.setAllCaps(false);
        button.setOnClickListener(action);
        panel.addView(button);
        return button;
    }

    private void apply() {
        String origin = StationUrl.parse(address.getText().toString());
        if (origin == null) {
            address.setError("Enter a valid HTTPS station address without a path.");
            address.requestFocus();
            return;
        }
        String user = name.getText().toString().trim();
        String pass = password.getText().toString();
        if (user.indexOf(':') != -1 || user.isEmpty() != pass.isEmpty()) {
            name.setError("Enter a username and password together, or leave both blank.");
            name.requestFocus();
            return;
        }
        if (!first && !origin.equals(Station.ORIGIN)) {
            new AlertDialog.Builder(host).setTitle("Switch GuyStation?")
                    .setMessage("Switch to " + origin + "? This disconnects the current station and clears saved sign-in and remote widget choices.")
                    .setPositiveButton("Switch", (d, w) -> save(origin, user, pass))
                    .setNegativeButton("Cancel", null).show();
        } else save(origin, user, pass);
    }

    private void save(String origin, String user, String pass) {
        boolean changed = !origin.equals(Station.ORIGIN);
        if (changed) Station.select(origin);
        if (forget.isChecked()) Station.forgetLogin();
        if (!forget.isChecked() && !user.isEmpty() && !Station.saveLogin(user, pass, true)) {
            android.widget.Toast.makeText(host, "Could only save sign-in for this session.", android.widget.Toast.LENGTH_LONG).show();
        }
        Station.settings.edit().putString("origin", origin).putBoolean("automatic", automatic.isChecked()).apply();
        dialog.dismiss();
        if (changed) {
            RemoteWidget.reset(host);
            RecentWidget.update(host, new org.json.JSONArray());
        }
        if (forget.isChecked() || !user.isEmpty())
            android.webkit.WebViewDatabase.getInstance(host).clearHttpAuthUsernamePassword();
        if (changed || forget.isChecked() || !user.isEmpty()) connected.run();
    }
}
