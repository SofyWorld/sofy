import { App } from "@capacitor/app";
import { useEffect, useRef } from "react";
import { SHELL } from "./shell.ts";

/**
 * 安卓的返回键和返回手势：先关最上面那一层（抽屉、菜单、全屏阅读），没有可关的再回上一步（登录那几步记在浏览器历史里），
 * 都没有了就把 App 退到后台，不直接关掉（和系统自带的 App 一样，回来还在原处）。浏览器里不管，返回键照浏览器的来。
 */
const layers: (() => void)[] = [];

/** 这一层开着的时候，返回键先关它。 */
export function useBackLayer(open: boolean, close: () => void): void {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return;
    const layer = () => latest.current();
    layers.push(layer);
    return () => {
      const index = layers.lastIndexOf(layer);
      if (index >= 0) layers.splice(index, 1);
    };
  }, [open]);
}

if (SHELL === "android") {
  void App.addListener("backButton", ({ canGoBack }) => {
    const top = layers.at(-1);
    if (top) top();
    else if (canGoBack) history.back();
    else void App.minimizeApp();
  });
}
