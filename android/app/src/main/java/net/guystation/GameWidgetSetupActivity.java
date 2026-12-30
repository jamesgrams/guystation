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
import android.widget.LinearLayout;
import android.widget.RadioButton;
import android.widget.ScrollView;
import android.widget.TextView;

/** Each Recent Games or Favorites widget can follow the app or choose its own launch mode. */
public final class GameWidgetSetupActivity extends Activity {
    private int widgetId;
    private ComponentName provider;
    private String currentMode;

    @Override protected void onCreate(Bundle savedState) {
        super.onCreate(savedState);
        setResult(RESULT_CANCELED);
        widgetId = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        if (!AppWidgetManager.ACTION_APPWIDGET_CONFIGURE.equals(getIntent().getAction())
                || widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish();
            return;
        }
        provider = widgetProvider();
        boolean favorites = new ComponentName(this, FavoritesWidget.class).equals(provider);
        if (!favorites && !new ComponentName(this, RecentWidget.class).equals(provider)) {
            finish();
            return;
        }
        currentMode = RecentWidget.mode(this, widgetId);
        ScrollView screen = new ScrollView(this);
        screen.setFitsSystemWindows(true);
        screen.setBackgroundColor(Color.rgb(25, 25, 27));
        LinearLayout panel = column();
        panel.setPadding(dp(22), dp(28), dp(22), dp(28));
        screen.addView(panel);
        TextView title = label(favorites ? "Favorites" : "Recent Games", 28, Color.WHITE);
        title.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        panel.addView(title);
        TextView instructions = label("Choose how this widget launches games.", 16, 0xFFCCCCD0);
        instructions.setPadding(0, dp(8), 0, dp(18));
        panel.addView(instructions);
        panel.addView(choice("app", "Use App Settings", "Follow Remote Mode and Shadow Mode on this device."));
        panel.addView(choice("regular", "Regular", "Launch on the TV."));
        panel.addView(choice("shadow", "Shadow", "Use Shadow Launch without interrupting the TV."));
        setContentView(screen);
    }

    private ComponentName widgetProvider() {
        AppWidgetProviderInfo info = AppWidgetManager.getInstance(this).getAppWidgetInfo(widgetId);
        return info == null ? null : info.provider;
    }

    private View choice(String mode, String name, String description) {
        LinearLayout row = new LinearLayout(this);
        row.setBackgroundResource(R.drawable.widget_key);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(18), dp(14), dp(14), dp(14));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        params.setMargins(0, dp(6), 0, dp(6));
        row.setLayoutParams(params);
        LinearLayout text = column();
        text.addView(label(name, 19, Color.WHITE));
        text.addView(label(description, 14, 0xFFCDCDD4));
        row.addView(text, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        RadioButton indicator = new RadioButton(this);
        indicator.setChecked(mode.equals(currentMode));
        indicator.setClickable(false);
        indicator.setFocusable(false);
        indicator.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        row.addView(indicator);
        row.setSelected(indicator.isChecked());
        row.setFocusable(true);
        row.setFilterTouchesWhenObscured(true);
        row.setOnClickListener(v -> {
            if (provider.equals(widgetProvider())) {
                RecentWidget.configure(this, widgetId, mode);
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
        label.setText(text);
        label.setTextSize(size);
        label.setTextColor(color);
        return label;
    }

    private int dp(int value) {
        return Math.round(getResources().getDisplayMetrics().density * value);
    }
}
