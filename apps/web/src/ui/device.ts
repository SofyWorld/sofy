import { deviceKind } from "@sofy/client/device";
import { t } from "./i18n.ts";
import { SHELL } from "./shell.ts";

/**
 * 这台设备报给后端的名字：扫码登录时手机上显示「Mac 上的 Chrome 已经登进你的账号」，设置里列着连过的设备。
 * 认不出来就不报（空串），后端叫它「电脑」。
 */
export function deviceLabel(): string {
  if (typeof navigator === "undefined") return "";
  // 安卓 App 里的 WebView 报的是 Chrome，说成「Android 上的 Chrome」会让他以为是浏览器登的。
  if (SHELL === "android") return "Android";
  // Windows 版同理，WebView2 报的是 Edge。
  if (SHELL === "windows") return "Windows";
  const { system, browser } = deviceKind(navigator.userAgent, navigator.maxTouchPoints ?? 0);
  if (system && browser) return t("pair.device", { system, browser });
  return system ?? browser ?? "";
}

/** 这台本身就是手机（安卓 App，或者手机上的浏览器）：扫码登录说成「用另一台手机登录」。 */
export function onPhone(): boolean {
  if (SHELL === "android") return true;
  if (typeof navigator === "undefined") return false;
  const { system } = deviceKind(navigator.userAgent, navigator.maxTouchPoints ?? 0);
  return system === "Android" || system === "iPhone";
}
