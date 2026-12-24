import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./ui/App.tsx";
import { lang } from "./ui/i18n.ts";
import { SHELL } from "./ui/shell.ts";
import "./ui/theme.css";

document.documentElement.lang = lang;

// 只管通知（安卓的 Chrome 不让页面自己弹，要从 Service Worker 弹）。不缓存页面，不拦请求。
// Windows 版不注册：WebView2 里从 Service Worker 弹的通知出不来，页面直接 new Notification，由壳的通知插件弹成系统通知。
if ("serviceWorker" in navigator && SHELL !== "windows") navigator.serviceWorker.register("/sw.js").catch(() => {});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
