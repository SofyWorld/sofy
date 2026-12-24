package com.example.sofy;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.os.Build;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 网页那边（apps/web/src/ui/native/health.tsx）调的 Health Connect：查状态、要权限、存令牌、推数据、断开。
 * 真正读和推的在 HealthSync。读数据、推数据都要等一会儿，放在自己的一条线程上排着做，
 * 不占 Capacitor 给所有插件共用的那条，也保证同一时间只有一次同步。
 * 安卓 8 以下（库要 API 26）一律回「没有」，不碰 Health Connect 的类。
 */
@CapacitorPlugin(name = "SofyHealth")
public class SofyHealthPlugin extends Plugin {

    private final ExecutorService worker = Executors.newSingleThreadExecutor();

    private static boolean supported() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.O;
    }

    /** { available: "yes" | "needs_install" | "no", granted, connected, deviceId?, lastSyncAt? } */
    @PluginMethod
    public void status(PluginCall call) {
        background(call, () -> call.resolve(supported() ? HealthSync.status(getContext()) : unsupported()));
    }

    /** 弹 Health Connect 的授权页，回来以后回最新的 status。 */
    @PluginMethod
    public void requestPermission(PluginCall call) {
        if (!supported()) {
            call.resolve(unsupported());
            return;
        }
        try {
            startActivityForResult(call, HealthSync.permissionIntent(getContext()), "permissionResult");
        } catch (ActivityNotFoundException | IllegalStateException e) {
            // 有的 ROM 报有 Health Connect，其实没有能弹授权页的界面。
            getBridge().releaseCall(call);
            status(call);
        }
    }

    @ActivityCallback
    private void permissionResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        getBridge().releaseCall(call);
        status(call);
    }

    /** 网页用登录的 token 换好的设备令牌：{ token, ingestUrl, account, deviceId }。 */
    @PluginMethod
    public void configure(PluginCall call) {
        String token = call.getString("token");
        String ingestUrl = call.getString("ingestUrl");
        String account = call.getString("account");
        if (token == null || ingestUrl == null || account == null || !ingestUrl.startsWith("http")) {
            call.reject("token, ingestUrl and account are required");
            return;
        }
        HealthSync.configure(getContext(), token, ingestUrl, account, call.getString("deviceId", ""));
        call.resolve();
    }

    /** { account, force? }：回前台时网页叫一次；刚连上时带 force，不管离上次多久都推。 */
    @PluginMethod
    public void sync(PluginCall call) {
        String account = call.getString("account");
        boolean force = Boolean.TRUE.equals(call.getBoolean("force", false));
        background(call, () -> {
            if (!supported()) {
                JSObject result = new JSObject();
                result.put("ok", false);
                result.put("reason", "unavailable");
                call.resolve(result);
                return;
            }
            call.resolve(HealthSync.sync(getContext(), account, force));
        });
    }

    /** 忘掉令牌，收回 Health Connect 的权限。后端那边的令牌由网页作废。 */
    @PluginMethod
    public void disconnect(PluginCall call) {
        background(call, () -> {
            if (supported()) HealthSync.disconnect(getContext());
            call.resolve();
        });
    }

    /** 去 Play 商店装 Health Connect（status 回 needs_install 时才有这个按钮）。 */
    @PluginMethod
    public void openInstall(PluginCall call) {
        open(call, supported() ? HealthSync.installIntent() : null);
    }

    /** 打开 Health Connect 里管 Sofy 权限的地方（他拒过两次，授权页不再弹了）。 */
    @PluginMethod
    public void openSettings(PluginCall call) {
        Intent intent = null;
        if (supported()) {
            try {
                intent = HealthSync.settingsIntent(getContext());
            } catch (RuntimeException e) {
                intent = null;
            }
        }
        open(call, intent);
    }

    private void open(PluginCall call, Intent intent) {
        if (intent == null) {
            call.reject("unavailable");
            return;
        }
        try {
            getActivity().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException | SecurityException e) {
            call.reject("unavailable");
        }
    }

    private static JSObject unsupported() {
        JSObject result = new JSObject();
        result.put("available", "no");
        result.put("granted", false);
        result.put("connected", false);
        return result;
    }

    /** 在自己的线程上做，出了没想到的错也要给网页一个回音，不让那边一直等。 */
    private void background(PluginCall call, Runnable task) {
        worker.execute(() -> {
            try {
                task.run();
            } catch (Throwable e) {
                call.reject(e.getClass().getSimpleName());
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        worker.shutdown();
    }
}
