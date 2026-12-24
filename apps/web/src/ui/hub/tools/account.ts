import type { ConnectorView, ServerMessage } from "@sofy/protocol";
import type { HomeStore } from "@sofy/client/home";
import { t } from "../../i18n.ts";
import { SHELL } from "../../shell.ts";

/**
 * 账号插件的登录（照 iPhone AccountLink.swift，Notion）：点「连接」发 set_tool，服务端回 account_auth 带对方的授权页，
 * 登录、换令牌都在服务端；登完对方跳回 api 的回调页，那一页跳不回 App 时写一句「连上了，回到 Sofy 就行」。
 * 网页：授权页要等服务端回来才知道，小窗得在点按钮的那一下先开出来（不然浏览器当弹广告拦掉），地址到了再填进去。
 * 安卓、Windows：壳把 window.open 的 https 地址交给系统浏览器，地址到了直接开。
 * 回来的时候（小窗关了、页面重新拿到焦点）重新要一份目录，连上了说一句。
 */

type AccountAuth = Extract<ServerMessage, { type: "account_auth" }>;

const WINDOW = "sofy-account";

let pending: { id: string; title: string; popup: Window | null } | null = null;

/** 点了连接：网页先开一个空的小窗占住，再发 set_tool。 */
export function beginAccount(connector: ConnectorView, send: () => boolean): boolean {
  let popup: Window | null = null;
  if (SHELL === "web") {
    const width = 520;
    const height = 680;
    const left = Math.round(window.screenX + (window.outerWidth - width) / 2);
    const top = Math.round(window.screenY + Math.max(0, (window.outerHeight - height) / 3));
    popup = window.open("about:blank", WINDOW, `popup=yes,width=${width},height=${height},left=${left},top=${top}`);
  }
  if (!send()) {
    popup?.close();
    return false;
  }
  pending = { id: connector.id, title: connector.title, popup };
  return true;
}

/** 服务端回了授权页（或者连不了的原因）。 */
export function handleAccountAuth(message: AccountAuth, store: HomeStore): void {
  const current = pending && pending.id === message.connector ? pending : null;
  if (!message.url) {
    current?.popup?.close();
    pending = null;
    if (message.error) store.toast(message.error);
    store.sendHub({ type: "list_tools" });
    return;
  }
  const url = message.url;
  let popup = current?.popup && !current.popup.closed ? current.popup : null;
  if (popup) popup.location.href = url;
  else popup = window.open(url, SHELL === "web" ? WINDOW : "_blank");
  if (!popup && SHELL === "web") {
    pending = null;
    store.toast(t("hub.tools.account.blocked"));
    return;
  }
  const id = message.connector;
  const title = current?.title ?? store.getSnapshot().hub.toolkit?.connectors.find((connector) => connector.id === id)?.title ?? id;
  watchReturn(store, id, title, SHELL === "web" ? popup : null);
}

/** 等他回来：小窗关了，或者从系统浏览器切回来（页面重新拿到焦点）。回来就要一份目录，看连上没有。 */
function watchReturn(store: HomeStore, id: string, title: string, popup: Window | null): void {
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    window.clearInterval(timer);
    window.removeEventListener("focus", onFocus);
    pending = null;
    const before = store.getSnapshot().hub.toolkit;
    store.sendHub({ type: "list_tools" });
    const stop = store.subscribe(() => {
      const toolkit = store.getSnapshot().hub.toolkit;
      if (toolkit === before) return;
      stop();
      if (toolkit?.connectors.some((connector) => connector.id === id && connector.status === "on")) store.toast(t("hub.tools.account.connected", { title }));
    });
    window.setTimeout(stop, 10_000);
  };
  const onFocus = () => {
    // 网页的小窗开着时焦点也会回来（他点了一下 Sofy 这页）：小窗还开着就接着等。
    if (popup && !popup.closed) return;
    finish();
  };
  const timer = window.setInterval(() => {
    if (popup?.closed) finish();
  }, 700);
  window.addEventListener("focus", onFocus);
  // 十分钟还没回来就不等了。
  window.setTimeout(finish, 10 * 60_000);
}
