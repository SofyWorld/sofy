package com.example.sofy;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 通知用到的那一小块原生：建 Sofy 的通知频道（提醒和推送都走它，名字跟着系统语言），
 * 看这台能不能用 FCM 推送，打开系统里 Sofy 的通知设置。定时弹提醒、推送本身交给 Capacitor 的两个通知插件。
 */
@CapacitorPlugin(name = "SofyNotify")
public class SofyNotifyPlugin extends Plugin {

    /** 和后端 fcm.ts 里的 channel_id 一致。 */
    static final String CHANNEL_ID = "sofy";

    @Override
    public void load() {
        createChannel(getContext());
    }

    /** 频道建一次就在，再建只会更新名字（换了系统语言）；重要程度建了就改不了，定成会弹横幅的那档。 */
    static void createChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            context.getString(R.string.notify_channel_name),
            NotificationManager.IMPORTANCE_HIGH
        );
        manager.createNotificationChannel(channel);
    }

    /**
     * 能不能注册 FCM：打包时带了 google-services.json（才有 google_app_id），这台也装着谷歌服务。
     * 没带配置就调 PushNotifications.register 会直接让 App 崩掉，所以网页那边先问这里。国产 ROM 没有谷歌服务，这里返回 false。
     */
    @PluginMethod
    public void pushAvailable(PluginCall call) {
        Context context = getContext();
        boolean configured = context.getResources().getIdentifier("google_app_id", "string", context.getPackageName()) != 0;
        boolean services = false;
        if (configured) {
            try {
                context.getPackageManager().getPackageInfo("com.google.android.gms", 0);
                services = true;
            } catch (PackageManager.NameNotFoundException e) {
                services = false;
            }
        }
        JSObject result = new JSObject();
        result.put("available", configured && services);
        call.resolve(result);
    }

    /** 他在系统里关了 Sofy 的通知（或者拒绝过两次，系统不再弹框）：带他去系统设置里打开。 */
    @PluginMethod
    public void openSettings(PluginCall call) {
        String packageName = getContext().getPackageName();
        Intent intent;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName);
        } else {
            intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + packageName));
        }
        try {
            getActivity().startActivity(intent);
        } catch (ActivityNotFoundException e) {
            // 有的 ROM 没有通知设置这一页：退回应用详情页，那里也能进通知。
            try {
                getActivity().startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + packageName)));
            } catch (ActivityNotFoundException ignored) {
                call.reject("unavailable");
                return;
            }
        }
        call.resolve();
    }
}
