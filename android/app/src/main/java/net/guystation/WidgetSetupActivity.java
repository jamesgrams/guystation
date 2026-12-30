package net.guystation;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ComponentName;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.List;

/** Choose one stored remote for this copy of the home-screen widget. */
public final class WidgetSetupActivity extends Activity {
    private int widgetId;
    private LinearLayout televisions;
    private TextView status;
    private Button retry;
    private boolean loading;

    @Override protected void onCreate(Bundle savedState) {
        super.onCreate(savedState);
        setResult(RESULT_CANCELED);
        widgetId = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        if (!AppWidgetManager.ACTION_APPWIDGET_CONFIGURE.equals(getIntent().getAction()) || !ownsWidget()) {
            finish();
            return;
        }
        ScrollView screen = new ScrollView(this);
        screen.setFitsSystemWindows(true);
        screen.setBackgroundColor(Color.rgb(25, 25, 27));
        LinearLayout panel = column();
        panel.setPadding(dp(22), dp(28), dp(22), dp(28));
        screen.addView(panel);
        TextView title = label("Choose Remote", 28, Color.WHITE);
        title.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        panel.addView(title);
        TextView instructions = label("Add a widget for each remote you want on your home screen.", 16, 0xFFCCCCD0);
        instructions.setPadding(0, dp(8), 0, dp(18));
        panel.addView(instructions);
        panel.addView(choice(WidgetApi.MEDIA));
        televisions = column();
        panel.addView(televisions);
        status = label("", 15, 0xFFCCCCD0);
        status.setPadding(0, dp(16), 0, dp(8));
        panel.addView(status);
        retry = new Button(this);
        retry.setText("Refresh Remotes");
        retry.setAllCaps(false);
        retry.setOnClickListener(v -> refresh());
        panel.addView(retry);
        Button open = new Button(this);
        open.setText("Open GuyStation Remotes");
        open.setAllCaps(false);
        open.setOnClickListener(v -> startActivity(new Intent(this, MainActivity.class)
                .putExtra("remoteId", WidgetApi.MEDIA.id)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)));
        panel.addView(open);
        setContentView(screen);
    }

    @Override protected void onResume() {
        super.onResume();
        if (status != null && !loading) refresh();
    }

    private boolean ownsWidget() {
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) return false;
        AppWidgetProviderInfo info = AppWidgetManager.getInstance(this).getAppWidgetInfo(widgetId);
        return info != null && new ComponentName(this, RemoteWidget.class).equals(info.provider);
    }

    private void refresh() {
        loading = true;
        retry.setEnabled(false);
        status.setText("Loading saved TVs…");
        new Thread(() -> {
            try {
                List<WidgetApi.Remote> remotes = WidgetApi.televisions();
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed()) return;
                    televisions.removeAllViews();
                    for (WidgetApi.Remote remote : remotes) televisions.addView(choice(remote));
                    finishRefresh(remotes.isEmpty() ? "Pair a TV in GuyStation Remotes, then refresh this list."
                            : "Tap the widget title to open the full remote. Tap the sliders to switch remotes.");
                });
            } catch (Exception error) {
                runOnUiThread(() -> {
                    if (!isFinishing() && !isDestroyed()) finishRefresh(WidgetApi.message(error));
                });
            }
        }, "WidgetRemoteList").start();
    }

    private void finishRefresh(String message) {
        loading = false;
        status.setText(message);
        retry.setEnabled(true);
    }

    private View choice(WidgetApi.Remote remote) {
        LinearLayout row = column();
        row.setBackgroundResource(R.drawable.widget_key);
        row.setPadding(dp(18), dp(14), dp(18), dp(14));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        params.setMargins(0, dp(6), 0, dp(6));
        row.setLayoutParams(params);
        row.addView(label(remote.name, 19, Color.WHITE));
        row.addView(label(remote.kind(), 14, 0xFFCDCDD4));
        row.setFocusable(true);
        row.setFilterTouchesWhenObscured(true);
        row.setOnClickListener(v -> {
            if (ownsWidget()) {
                RemoteWidget.configure(this, widgetId, remote);
                setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId));
            }
            finish();
        });
        return row;
    }

    private LinearLayout column() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        return layout;
    }

    private TextView label(String text, int size, int color) {
        TextView label = new TextView(this);
        label.setGravity(Gravity.START);
        label.setText(text);
        label.setTextSize(size);
        label.setTextColor(color);
        return label;
    }

    private int dp(int value) {
        return Math.round(getResources().getDisplayMetrics().density * value);
    }
}
