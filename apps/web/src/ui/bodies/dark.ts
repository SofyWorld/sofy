/**
 * 页面现在是不是深色：地址里或设置里强制了 data-theme 就照它，否则跟着系统。
 * 画在 <canvas> 上的 Sofy 要按深浅换世界的颜色（CSS 变量管不到画布里），用这个。
 */
import { useSyncExternalStore } from "react";

const query = "(prefers-color-scheme: dark)";

function subscribe(onChange: () => void): () => void {
  const media = matchMedia(query);
  media.addEventListener("change", onChange);
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => {
    media.removeEventListener("change", onChange);
    observer.disconnect();
  };
}

function snapshot(): boolean {
  const theme = document.documentElement.dataset.theme;
  if (theme === "dark") return true;
  if (theme === "light") return false;
  return matchMedia(query).matches;
}

export function usePageDark(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
