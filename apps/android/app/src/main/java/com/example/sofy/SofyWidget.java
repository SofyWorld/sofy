package com.example.sofy;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.text.format.DateFormat;
import android.text.format.DateUtils;
import android.view.View;
import android.widget.RemoteViews;
import java.util.Date;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * 桌面小组件（4×2）：有今天的卡就并排摆今天页最前面两张（标题、左下角那句、卡的底色，照 iPhone 的桌面组件）；
 * 没有卡时上半是接下来的一件事和钟点，下半是 Sofy 最近说的一句。点一下打开 App。
 * 字由网页算好经 SofyShellPlugin.setWidget 存进来，这里只负责摆；过了点的事不再摆，
 * 系统每半小时叫一次 onUpdate，App 没开着时也会按存着的时间把过期的拿掉。
 */
public class SofyWidget extends AppWidgetProvider {

    private static final String PREFS = "sofy_widget";

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        manager.updateAppWidget(ids, render(context));
    }

    /** 存下网页给的字，所有摆着的小组件马上换。 */
    static void save(Context context, String cards, String next, long nextAt, boolean nextAllDay, String line, String name) {
        context
            .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString("cards", cards)
            .putString("next", next)
            .putLong("nextAt", nextAt)
            .putBoolean("nextAllDay", nextAllDay)
            .putString("line", line)
            .putString("name", name)
            .apply();
        refresh(context);
    }

    static void refresh(Context context) {
        try {
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            if (manager == null) return;
            int[] ids = manager.getAppWidgetIds(new ComponentName(context, SofyWidget.class));
            if (ids != null && ids.length > 0) manager.updateAppWidget(ids, render(context));
        } catch (RuntimeException ignored) {
            // 有的系统没有小组件服务（或者桌面不支持）：没有就算了。
        }
    }

    private static RemoteViews render(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String next = prefs.getString("next", "");
        long nextAt = prefs.getLong("nextAt", 0);
        boolean allDay = prefs.getBoolean("nextAllDay", false);
        String line = prefs.getString("line", "");
        String name = prefs.getString("name", "");
        long now = System.currentTimeMillis();
        // 过了点的不摆：有钟点的到点就算过了，全天的过完那一天才算。
        boolean passed = nextAt > 0 && (allDay ? nextAt + DateUtils.DAY_IN_MILLIS <= now : nextAt <= now);
        boolean hasNext = next != null && !next.isEmpty() && !passed;
        boolean hasLine = line != null && !line.isEmpty();

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.sofy_widget);
        JSONArray cards = cardsOf(prefs.getString("cards", ""));
        boolean hasCards = cards.length() > 0;
        views.setViewVisibility(R.id.widget_cards, hasCards ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.widget_text, hasCards ? View.GONE : View.VISIBLE);
        if (hasCards) {
            card(context, views, cards.optJSONObject(0), R.id.widget_card_0, R.id.widget_card_0_title, R.id.widget_card_0_line);
            card(context, views, cards.optJSONObject(1), R.id.widget_card_1, R.id.widget_card_1_title, R.id.widget_card_1_line);
        }
        views.setViewVisibility(R.id.widget_next, hasNext ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.widget_next_empty, hasNext ? View.GONE : View.VISIBLE);
        views.setTextViewText(R.id.widget_next, hasNext ? next : "");
        views.setTextViewText(R.id.widget_when, hasNext && nextAt > 0 ? when(context, nextAt, allDay, now) : "");
        views.setViewVisibility(R.id.widget_line, hasLine ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.widget_line_empty, hasLine ? View.GONE : View.VISIBLE);
        views.setTextViewText(R.id.widget_line, hasLine ? line : "");
        views.setTextViewText(R.id.widget_name, name == null || name.isEmpty() ? context.getString(R.string.app_name) : name);

        Intent open = new Intent(context, MainActivity.class)
            .setAction(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent tap = PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(R.id.widget_root, tap);
        return views;
    }

    private static JSONArray cardsOf(String raw) {
        if (raw == null || raw.isEmpty()) return new JSONArray();
        try {
            return new JSONArray(raw);
        } catch (JSONException ignored) {
            return new JSONArray();
        }
    }

    /** 摆一张卡：底色换成这张卡的，白纸上用墨色字；只有一张时第二格空着不摆。 */
    private static void card(Context context, RemoteViews views, JSONObject card, int root, int title, int line) {
        if (card == null) {
            views.setViewVisibility(root, View.INVISIBLE);
            return;
        }
        String ground = card.optString("ground", "ink");
        boolean paper = "paper".equals(ground);
        int background;
        switch (ground) {
            case "paper":
                background = R.drawable.sofy_widget_card_paper;
                break;
            case "klein":
                background = R.drawable.sofy_widget_card_klein;
                break;
            case "cadmium":
                background = R.drawable.sofy_widget_card_cadmium;
                break;
            default:
                background = R.drawable.sofy_widget_card_ink;
        }
        String said = card.optString("line", "");
        views.setViewVisibility(root, View.VISIBLE);
        views.setInt(root, "setBackgroundResource", background);
        views.setTextViewText(title, card.optString("title", ""));
        views.setTextColor(title, context.getColor(paper ? R.color.widget_card_paper_text : R.color.widget_card_text));
        views.setTextViewText(line, said);
        views.setViewVisibility(line, said.isEmpty() ? View.GONE : View.VISIBLE);
        views.setTextColor(line, context.getColor(paper ? R.color.widget_card_paper_line : R.color.widget_card_line));
    }

    /** 钟点按手机的语言和 12/24 小时设置写：今天只写几点，明天写「明天 几点」，再往后写日子。 */
    private static String when(Context context, long at, boolean allDay, long now) {
        if (DateUtils.isToday(at)) {
            return allDay ? context.getString(R.string.widget_today) : DateFormat.getTimeFormat(context).format(new Date(at));
        }
        if (DateUtils.isToday(at - DateUtils.DAY_IN_MILLIS)) {
            return allDay
                ? context.getString(R.string.widget_tomorrow_all_day)
                : context.getString(R.string.widget_tomorrow, DateFormat.getTimeFormat(context).format(new Date(at)));
        }
        if (allDay && at < now) return context.getString(R.string.widget_today);
        int flags = DateUtils.FORMAT_SHOW_DATE | DateUtils.FORMAT_NO_YEAR | DateUtils.FORMAT_SHOW_WEEKDAY | DateUtils.FORMAT_ABBREV_ALL;
        if (!allDay) flags |= DateUtils.FORMAT_SHOW_TIME;
        return DateUtils.formatDateTime(context, at, flags);
    }
}
