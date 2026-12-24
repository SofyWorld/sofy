import type { CapacitorConfig } from "@capacitor/cli";

/**
 * 安卓 App 就是网页版（dist）装进 Capacitor，原生工程在 apps/android（界面不写原生，系统层面的照做）。
 * 网页有新构建或者改了这里，跑 pnpm --filter @sofy/web android，再在 apps/android 里 ./gradlew assembleDebug 打包。
 * 系统栏：页面画到状态栏和手势条底下（viewport-fit=cover），老版本的系统 WebView 认不出 env(safe-area-inset-*)，
 * 由 Capacitor 注入 --safe-area-inset-* 补上（theme.css 两个都认）。
 */
const config: CapacitorConfig = {
  appId: "com.example.sofy",
  appName: "Sofy",
  webDir: "dist",
  // WebView 透明，网页画出来以前露出窗口的底色（跟着系统深浅色，见 apps/android 的 colors.xml），深色模式下不闪白。
  backgroundColor: "#00000000",
  android: { path: "../android" },
  plugins: {
    SystemBars: { insetsHandling: "css", initialViewportFitValueHint: "cover" },
    // 提醒到点弹的通知：状态栏小图标是 Sofy 的轮廓（res/drawable/ic_stat_sofy.xml），见 src/ui/native/notify.ts。
    LocalNotifications: { smallIcon: "ic_stat_sofy", iconColor: "#111114" },
  },
};

export default config;
