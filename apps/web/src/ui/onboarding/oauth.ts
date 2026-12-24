import { OAUTH_CLIENTS, WEB_ORIGIN } from "../config.ts";
import { SHELL } from "../shell.ts";
import { authorizeURL, isPending, parseOAuthReturn, type OAuthReturn, type Pending, type Provider } from "./oauth-flow.ts";

export { handoffIn, type OAuthReturn, type Provider } from "./oauth-flow.ts";

/**
 * 网页版、安卓、Windows 的苹果、谷歌登录。不用两家的 SDK，去授权页登，登完带着 id token 回到 /signin/return。
 * 发起前记下随机的 state 和 nonce，回来时 state 对不上不认，nonce 交给后端和令牌里的核对。
 *
 * - 浏览器里：开一个小窗去登（openOAuthPopup），Sofy 这页不动。
 *   小窗回到 /signin/return 不自己登录，把结果从 BroadcastChannel 交回开窗的页面，自己关掉。
 *   不靠 window.opener 传：两家的授权页带 COOP，小窗去过一趟就和开它的页面断开了。所以 state 记在 localStorage（同源的小窗读得到）。
 *   浏览器拦了小窗就整页跳（beginOAuth），和下面一样。
 * - 安卓、Windows 版：苹果、谷歌都不让在 App 自己的 WebView 里登，所以先要一个扫码登录的码，再用系统浏览器打开
 *   /signin/<apple|google>?handoff=<码>。浏览器那头整页跳去登，拿登进去的号替这个码认领（和手机扫码一样），App 这头照旧轮询这个码。
 *   浏览器自己不留登录。
 */

/** 回调地址：两家后台登记的都是正式域名下的这一个。 */
export const RETURN_PATH = "/signin/return";
const PENDING_KEY = "sofy.oauth";
const CHANNEL = "sofy-oauth";

/** 登录页上摆哪几个：配了客户端的。 */
export function availableProviders(): Provider[] {
  return (["apple", "google"] as const).filter((provider) => OAUTH_CLIENTS[provider] !== null);
}

/** 安卓、Windows 版：苹果、谷歌要去系统浏览器里登。 */
export function needsSystemBrowser(): boolean {
  return SHELL !== "web";
}

/** 安卓、Windows 版打开的那个网址（壳把 window.open 的 https 网址交给系统浏览器）。 */
export function handoffURL(provider: Provider, code: string): string {
  return `${WEB_ORIGIN}/signin/${provider}?handoff=${encodeURIComponent(code)}`;
}

/** 整页跳去授权页：小窗被拦了，或者替安卓、Windows 版在系统浏览器里登。配了客户端才会调到这里。 */
export function beginOAuth(provider: Provider, handoff: string | null = null): void {
  const pending = startPending(provider, handoff, false);
  location.assign(authorizeURLFor(pending));
}

/**
 * 开小窗去授权页，要在点按钮的那一下里同步调（不然浏览器当成弹广告拦掉）。拦了回 null，调用方整页跳。
 * 开成了交回这次的 state、nonce：结果从小窗回来时拿它核对（见 listenForPopupReturn）。
 */
export function openOAuthPopup(provider: Provider): Pending | null {
  const pending = startPending(provider, null, true);
  const width = 500;
  const height = 640;
  const left = Math.round(window.screenX + (window.outerWidth - width) / 2);
  const top = Math.round(window.screenY + Math.max(0, (window.outerHeight - height) / 3));
  const opened = window.open(authorizeURLFor(pending), CHANNEL, `popup=yes,width=${width},height=${height},left=${left},top=${top}`);
  if (!opened) {
    clearPending();
    return null;
  }
  return pending;
}

/** 等小窗交回结果：只认这一次的 state（他点了「重新打开」，旧窗口回来的就不认）。交回 stop。 */
export function listenForPopupReturn(pending: Pending, onReturn: (result: OAuthReturn) => void): () => void {
  if (typeof BroadcastChannel !== "function") return () => {};
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (event: MessageEvent<unknown>) => {
    const fragment = typeof event.data === "string" ? event.data : null;
    if (fragment === null) return;
    const params = new URLSearchParams(fragment);
    if (params.get("state") !== pending.state) return;
    onReturn(parseOAuthReturn(params, pending));
  };
  return () => channel.close();
}

/**
 * 这一页是不是登完回来的小窗：是的话把结果原样交给开窗的页面，试着关掉自己，回 true（页面上只留一句「可以关掉了」）。
 * 不登录、不碰后端：state 和 nonce 由开窗的页面核对。
 */
export function relayPopupReturn(location: Pick<Location, "pathname" | "hash" | "search">): boolean {
  if (location.pathname.replace(/\/+$/, "") !== RETURN_PATH) return false;
  const pending = readPending();
  if (!pending?.popup || typeof BroadcastChannel !== "function") return false;
  const fragment = location.hash.replace(/^#/, "") || location.search.replace(/^\?/, "");
  history.replaceState(null, "", RETURN_PATH);
  if (new URLSearchParams(fragment).get("state") !== pending.state) return false;
  clearPending();
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(fragment);
  channel.close();
  window.close();
  return true;
}

/**
 * 地址是 /signin/return 时读出结果，读完就把记下的 state 删掉（同一次结果只认一回）；不是这个地址回 null。
 * 令牌在 # 后面，读完马上从地址栏抹掉：不留在浏览历史里，截图、复制地址也带不走。
 */
export function takeOAuthReturn(location: Pick<Location, "pathname" | "hash" | "search">): OAuthReturn | null {
  if (location.pathname.replace(/\/+$/, "") !== RETURN_PATH) return null;
  const pending = readPending();
  clearPending();
  const params = new URLSearchParams(location.hash.replace(/^#/, "") || location.search.replace(/^\?/, ""));
  history.replaceState(null, "", RETURN_PATH);
  return parseOAuthReturn(params, pending);
}

function startPending(provider: Provider, handoff: string | null, popup: boolean): Pending {
  if (!OAUTH_CLIENTS[provider]) throw new Error(`${provider} 登录没配客户端`);
  const pending: Pending = { provider, state: randomToken(), nonce: randomToken(), handoff, popup };
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify(pending));
  } catch {
    // 存不下（隐私模式把存储关了）：回来时 state 对不上，会说没登上，不会登错号。
  }
  return pending;
}

function authorizeURLFor(pending: Pending): string {
  return authorizeURL(pending.provider, OAUTH_CLIENTS[pending.provider]!, `${location.origin}${RETURN_PATH}`, pending);
}

function readPending(): Pending | null {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(PENDING_KEY) ?? "null");
    return isPending(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function clearPending(): void {
  try {
    localStorage.removeItem(PENDING_KEY);
  } catch {
    // 本来就没存上。
  }
}

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
