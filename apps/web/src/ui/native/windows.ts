import { useEffect } from "react";
import { SHELL } from "../shell.ts";

/**
 * Windows 版（apps/windows，Tauri）和网页之间只有这一处：按 Ctrl+Alt+空格，壳把窗口叫到前面，
 * 再在页面上发一个 sofy:quick-capture 事件，这里把光标放进输入框，他直接打字（和 Mac 的 ⌥空格一个意思）。
 * 通知不用管：壳里的通知插件把 window.Notification 接到了系统通知上，网页照常弹。浏览器和安卓里什么都不做。
 */
export function useQuickCapture(): void {
  useEffect(() => {
    if (SHELL !== "windows") return;
    const focus = () => document.querySelector<HTMLTextAreaElement>(".composer textarea")?.focus();
    window.addEventListener("sofy:quick-capture", focus);
    return () => window.removeEventListener("sofy:quick-capture", focus);
  }, []);
}
