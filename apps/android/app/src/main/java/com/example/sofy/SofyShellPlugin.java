package com.example.sofy;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.provider.CalendarContract;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 网页够不着的三件系统层面的事（网页那头见 apps/web/src/ui/native/shell.ts）：
 * 桌面小组件上写什么、日程交给系统日历、别的 App 分享进来的字和图。
 * 都不要权限，也不靠 Google 服务：手机上没有对应的系统组件时悄悄退回网页原来的做法。
 */
@CapacitorPlugin(name = "SofyShell")
public class SofyShellPlugin extends Plugin {

    /** 拷图、转码放在一条后台线程上排队做，不卡界面。 */
    private final ExecutorService worker = Executors.newSingleThreadExecutor();

    /** 分享进来还没被网页取走的那一份；网页没登录时就一直等着。 */
    private JSObject pendingShare;

    // MARK: 小组件

    /** 网页算好的「接下来」和 Sofy 最近一句，存下来，所有摆着的小组件跟着换。传空的就是清掉（退出登录）。 */
    @PluginMethod
    public void setWidget(PluginCall call) {
        JSObject data = call.getData();
        JSONArray cards = data.optJSONArray("cards");
        SofyWidget.save(
            getContext(),
            cards == null ? "" : cards.toString(),
            data.optString("next", ""),
            longOf(data, "nextAt"),
            data.optBoolean("nextAllDay", false),
            data.optString("line", ""),
            data.optString("name", "")
        );
        call.resolve();
    }

    // MARK: 日历

    /**
     * 打开系统日历的「新建日程」，字都填好，他点保存。走 ACTION_INSERT，不用日历权限；
     * 没有能接的日历 App 就回 added: false，网页退回下载 .ics。
     */
    @PluginMethod
    public void addEvent(PluginCall call) {
        JSObject data = call.getData();
        long start = longOf(data, "start");
        if (start <= 0) {
            call.reject("start is required");
            return;
        }
        long end = longOf(data, "end");
        boolean allDay = data.optBoolean("allDay", false);
        Intent intent = new Intent(Intent.ACTION_INSERT)
            .setData(CalendarContract.Events.CONTENT_URI)
            .putExtra(CalendarContract.Events.TITLE, data.optString("title", ""))
            .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, start)
            .putExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, allDay);
        if (end > start) intent.putExtra(CalendarContract.EXTRA_EVENT_END_TIME, end);
        String location = data.optString("location", "");
        if (!location.isEmpty()) intent.putExtra(CalendarContract.Events.EVENT_LOCATION, location);
        String notes = data.optString("notes", "");
        if (!notes.isEmpty()) intent.putExtra(CalendarContract.Events.DESCRIPTION, notes);
        JSObject result = new JSObject();
        try {
            getActivity().startActivity(intent);
            result.put("added", true);
        } catch (ActivityNotFoundException | SecurityException e) {
            result.put("added", false);
        }
        call.resolve(result);
    }

    // MARK: 分享进来

    /** 冷启动时 BridgeActivity 也会把启动的 Intent 交到这里，所以不另外在 load() 里读。 */
    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        SofyShare.Incoming incoming = SofyShare.read(getContext(), intent, intent == getActivity().getIntent());
        if (incoming == null) return;
        worker.execute(() -> {
            JSObject shared = SofyShare.collect(getContext(), incoming);
            // 回到插件自己的线程上交出去（网页的调用、加监听都在那条线程上跑），不用另外加锁。
            getBridge().execute(() -> {
                pendingShare = shared;
                // 网页还没开始听（还在登录、还没加载完）就留着，开始听时补发。
                notifyListeners("shared", new JSObject(), true);
            });
        });
    }

    /** 取走分享进来的那一份，取一次就没了；没有时 files 是空的。 */
    @PluginMethod
    public void takeShared(PluginCall call) {
        JSObject shared = pendingShare;
        pendingShare = null;
        if (shared == null) {
            shared = new JSObject();
            shared.put("files", new JSArray());
        }
        call.resolve(shared);
    }

    @Override
    protected void handleOnDestroy() {
        worker.shutdown();
        super.handleOnDestroy();
    }

    /** 网页传来的毫秒数：JSON 里可能是 Integer、Long 或者 Double。 */
    private static long longOf(JSObject data, String name) {
        Object value = data.opt(name);
        return value instanceof Number ? ((Number) value).longValue() : 0;
    }
}
