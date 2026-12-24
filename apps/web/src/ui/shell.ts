import { Capacitor } from "@capacitor/core";

/**
 * 网页这份代码现在装在哪：浏览器里、安卓 App（Capacitor）里，还是 Windows 版（Tauri）里。
 * 连上时报给后端（推送、「他在哪台设备前」按这个算）；功能有没有照样看接口在不在，不靠这个猜。
 */
export type Shell = "web" | "android" | "windows";

export const SHELL: Shell = Capacitor.getPlatform() === "android" ? "android" : typeof window !== "undefined" && "__TAURI_INTERNALS__" in window ? "windows" : "web";
