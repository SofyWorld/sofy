import { PROTOCOL_VERSION, type ClientMessage, type HelloMessage, type NotifyMessage } from "@sofy/protocol";
import type { SofyApi } from "@sofy/client/api";
import { FeedCache } from "@sofy/client/cache";
import { SofyConnection } from "@sofy/client/connection";
import { HomeStore } from "@sofy/client/home";
import { ThingKeep } from "@sofy/client/things/keep";
import type { KeyValue } from "@sofy/client/session";
import { SocketDialer } from "@sofy/client/transport";
import { APP_BUILD } from "../config.ts";
import { deviceLabel } from "../device.ts";
import { t } from "../i18n.ts";
import { handleAccountAuth } from "../hub/tools/account.ts";
import { SHELL } from "../shell.ts";

/** 一个号在这个页面上的对话：对话状态和长连接，登录后建一次，退出登录时拆掉。 */
export interface Session {
  store: HomeStore;
  connection: SofyConnection;
  /** 卡片、故事卡、页面卡要直接发给服务端的（日程加进日历了、对卡片的反应、去看看）。没连上返回 false。 */
  send(message: ClientMessage): boolean;
  /** 他在这台上要不要 Sofy 的通知（浏览器给了权限才算真开着）。 */
  readonly notificationsWanted: boolean;
  /** 在设置里开关通知。开之前浏览器的权限由界面去要。 */
  setNotifications(on: boolean): void;
  dispose(): void;
}

export function createSession(options: { api: SofyApi; userId: string; storage: KeyValue; onSignedOut: () => void }): Session {
  const preference = `sofy.notify.${options.userId}`;
  const wanted = () => options.storage.getItem(preference) !== "off";
  /** 最近一次接通时报没报 notify：没报过的，打开通知后要重新接一次，hello 里才带得上。 */
  let announced = false;
  // 连接要的回调里用到 store，store 发消息又走连接：先占个位，两个都建好再接上。
  let connection: SofyConnection | null = null;
  const send = (message: ClientMessage) => connection?.send(message) ?? false;
  const store = new HomeStore({
    send,
    text: (id, values) => t(id, values),
    cache: new FeedCache(options.storage, options.userId),
    keep: new ThingKeep(options.storage, options.userId),
    upload: (file, name) => options.api.upload(file, name),
    notify: (message) => void showNotification(message),
    accountAuth: (message) => handleAccountAuth(message, store),
  });
  connection = new SofyConnection(new SocketDialer(options.api), {
    hello: (): HelloMessage => {
      const features = canNotify() && wanted() ? ["notify"] : [];
      announced = features.length > 0;
      return {
        type: "hello",
        lastSeq: store.lastSeq,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        locale: navigator.language,
        client: { platform: SHELL, app: APP_BUILD, protocol: PROTOCOL_VERSION, features, device: deviceLabel() || undefined },
        presence: store.presence,
      };
    },
    message: (message) => store.handle(message),
    status: (status) => store.connectionChanged(status),
    signedOut: options.onSignedOut,
  });
  const live = connection;
  return {
    store,
    connection: live,
    send,
    get notificationsWanted() {
      return wanted();
    },
    setNotifications(on) {
      options.storage.setItem(preference, on ? "on" : "off");
      // 刚给了权限、这次接通时没报过 notify：重新接一次，让 Sofy 知道这台能弹通知了。
      if (on && !announced && canNotify()) {
        live.stop();
        live.start();
        return;
      }
      send({ type: "notifications", on });
    },
    dispose() {
      live.stop();
      store.dispose();
    },
  };
}

/** 能自己弹系统通知时才报 notify：没给权限就别让 Sofy 以为这里能弹，她会改走推送或者等他回来。 */
export function canNotify(): boolean {
  return typeof Notification !== "undefined" && Notification.permission === "granted";
}

/**
 * 页面开着但他没在看，Sofy 来找他：弹一条系统通知，点一下回到这个页面。他正看着这个页面就不弹，话已经在对话里了。
 * 走 Service Worker 弹（安卓 Chrome 不让页面直接弹），没有 Service Worker 时页面自己弹。
 */
async function showNotification(message: NotifyMessage): Promise<void> {
  if (!canNotify()) return;
  if (document.visibilityState === "visible" && document.hasFocus()) return;
  // Windows 的系统通知用安装好的 App 自己的图标；给它网页里的 /icon.svg，它当成本机文件去找，找不到这条可能就弹不出来。
  const icon = SHELL === "windows" ? undefined : "/icon.svg";
  const options: NotificationOptions = { body: message.body, icon, tag: "sofy", data: { open: message.open ?? null } };
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration) {
      await registration.showNotification(message.title, options);
      return;
    }
  } catch {
    // 落到下面页面自己弹
  }
  try {
    const notification = new Notification(message.title, options);
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  } catch {
    // 这个浏览器两种都不让弹：话还在对话里，他回来就看到。
  }
}
