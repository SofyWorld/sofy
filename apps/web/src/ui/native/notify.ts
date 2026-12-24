import { App } from "@capacitor/app";
import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { PushNotifications } from "@capacitor/push-notifications";
import type { ReminderView } from "@sofy/protocol";
import { useEffect, useRef, useState } from "react";
import type { Session } from "../home/session.ts";
import type { NotifyState, SettingsProps } from "../hub/settings/SettingsPage.tsx";
import { t } from "../i18n.ts";
import { SHELL } from "../shell.ts";

/**
 * 安卓 App 的通知。两条路，各自独立：
 * - 提醒：服务端的「接下来」列表（upcoming）一到，就在手机上排好本地通知，到点由系统弹，不靠推送、不用连着网。
 *   vivo 这类没有谷歌服务的手机只有这一条路。
 * - 推送：有 Firebase 配置、也有谷歌服务的手机，注册 FCM，把 token 报给服务端，Sofy 主动说的话也能推过来。没有就悄悄跳过。
 * 设置里的通知开关在安卓上就是：系统的通知权限 + 他想不想要（和网页版记在同一个地方）。浏览器里这里什么都不做。
 */

/** 自己写的那一小块原生（SofyNotifyPlugin.java）。 */
const SofyNotify = registerPlugin<{
  pushAvailable(): Promise<{ available: boolean }>;
  openSettings(): Promise<void>;
}>("SofyNotify");

/** 只排一周以内的：再远的等以后连上时列表刷新了再排。 */
const AHEAD_MS = 7 * 24 * 3_600_000;
/** 和 SofyNotifyPlugin.CHANNEL_ID、后端 fcm.ts 的 channel_id 一致。 */
const CHANNEL = "sofy";
/** 本地通知上做的记号：只动自己排的。 */
const MARK = "reminder";

/**
 * 排通知、注册推送都是异步的：一件做完再做下一件，前后两次同步不会交叉（换号时旧的那份先撤完，新的再排）。
 * 出错只是这次没排上，下次列表一变再来。
 */
let chain = Promise.resolve();
function queue(task: () => Promise<void>): Promise<void> {
  chain = chain.then(task).catch(() => {});
  return chain;
}

export interface PlannedReminder {
  id: number;
  at: Date;
  text: string;
}

/**
 * 该排哪些：还没到点、一周以内的。重复的提醒服务端给的 at 就是下一次，只排这一次，下一次等列表刷新。
 * 编号由提醒 id、时间、内容算出来：改了时间或内容就是另一条，旧的撤掉；重复提醒的下一次也换编号，不会盖掉刚弹出来还没看的那条。
 */
export function planReminders(reminders: readonly ReminderView[], now: number): PlannedReminder[] {
  const planned = new Map<number, PlannedReminder>();
  for (const reminder of reminders) {
    const at = Date.parse(reminder.at);
    if (!(at > now + 5_000 && at <= now + AHEAD_MS)) continue;
    const id = notificationId(`${reminder.id}|${reminder.at}|${reminder.text}`);
    planned.set(id, { id, at: new Date(at), text: reminder.text });
  }
  return [...planned.values()];
}

/** 本地通知的编号得是正的 32 位整数（安卓那边是 int）：FNV-1a 哈希，同一条提醒每次算出来都一样。 */
export function notificationId(key: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < key.length; index++) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash & 0x7fffffff || 1;
}

/** 安卓上接管设置里的通知开关，返回要盖到 SettingsProps 上的那两项；浏览器里返回空的，照网页版的来。 */
export function useNativeNotify(session: Session): Partial<Pick<SettingsProps, "notify" | "onNotify">> {
  const [state, setState] = useState<NotifyState>("off");
  const control = useRef<NativeNotify | null>(null);
  useEffect(() => {
    if (SHELL !== "android") return;
    const created = startNativeNotify(session, setState);
    control.current = created;
    return () => {
      control.current = null;
      created.dispose();
    };
  }, [session]);
  if (SHELL !== "android") return {};
  return { notify: state, onNotify: (on) => void control.current?.toggle(on) };
}

interface NativeNotify {
  toggle(on: boolean): Promise<void>;
  dispose(): void;
}

function startNativeNotify(session: Session, report: (state: NotifyState) => void): NativeNotify {
  const store = session.store;
  let alive = true;
  let granted = false;
  /** 这次打开 App 自己问过一次权限了：他点了不允许就不再追着问。 */
  let asked = false;
  /** 这台能不能用 FCM：问过一次就记着（null 是还没问）。 */
  let pushable: boolean | null = null;
  let pushListener: Promise<PluginListenerHandle> | null = null;
  let status = store.getSnapshot().status;
  let upcoming = store.getSnapshot().hub.upcoming;

  const active = () => alive && granted && session.notificationsWanted;

  const refresh = async () => {
    granted = (await LocalNotifications.checkPermissions()).display === "granted";
    if (alive) report(granted && session.notificationsWanted ? "on" : "off");
  };

  /** 手机上排着的和服务端的列表对齐：多的撤掉，少的补上。开关关着、没给权限时全撤掉。 */
  const sync = () =>
    queue(async () => {
      if (active() && !upcoming) return; // 列表还没到：先留着上次排好的
      const planned = active() && upcoming ? planReminders(upcoming.reminders, Date.now()) : [];
      const wanted = new Set(planned.map((reminder) => reminder.id));
      const pending = (await LocalNotifications.getPending()).notifications.filter((item) => item.extra?.sofy === MARK);
      const stale = pending.filter((item) => !wanted.has(item.id));
      if (stale.length > 0) await LocalNotifications.cancel({ notifications: stale.map((item) => ({ id: item.id })) });
      const scheduled = new Set(pending.map((item) => item.id));
      const fresh = planned.filter((reminder) => !scheduled.has(reminder.id));
      // 没权限时 schedule 会自己弹框要：只在确认有权限时排（权限变了 resume 时会重新看），不让它在背后弹。
      if (fresh.length === 0 || !active()) return;
      // 「闹钟和提醒」权限没开（安卓 12 上他自己关了）就排不准点的，不然插件会把他带去设置页。
      const exact = (await LocalNotifications.checkExactNotificationSetting()).exact_alarm === "granted";
      await LocalNotifications.schedule({
        notifications: fresh.map((reminder) => ({
          id: reminder.id,
          title: "Sofy",
          body: reminder.text,
          channelId: CHANNEL,
          schedule: { at: reminder.at, allowWhileIdle: true },
          isExactNotification: exact,
          extra: { sofy: MARK },
        })),
      });
    });

  /** 每次连上都报一次 FCM token（服务端这么要）。没配 Firebase、没有谷歌服务的手机直接跳过，注册出错也不吭声。 */
  const registerPush = () =>
    queue(async () => {
      if (!active() || status !== "online") return;
      pushable ??= await SofyNotify.pushAvailable().then(
        (result) => result.available,
        () => false,
      );
      if (!pushable) return;
      pushListener ??= PushNotifications.addListener("registration", ({ value }) => {
        if (active()) session.send({ type: "push_register", channel: "fcm", platform: "android", token: value });
      });
      await pushListener;
      await PushNotifications.register();
    });

  /** 列表里有了一周内的提醒、他没关通知、系统也还没问过他：这时候问权限，他刚让 Sofy 提醒他，知道为什么要。 */
  const askIfUseful = async () => {
    if (asked || granted || !session.notificationsWanted || !upcoming || document.visibilityState !== "visible") return;
    if (planReminders(upcoming.reminders, Date.now()).length === 0) return;
    asked = true;
    if ((await LocalNotifications.checkPermissions()).display !== "prompt") return;
    await LocalNotifications.requestPermissions();
    await refresh();
    void registerPush();
  };

  const unsubscribe = store.subscribe(() => {
    const snapshot = store.getSnapshot();
    if (snapshot.status !== status) {
      status = snapshot.status;
      // 主控台没打开时没人要提醒列表：连上就自己要一次，之后有变化服务端会主动推。
      if (status === "online") {
        session.send({ type: "list_upcoming" });
        void registerPush();
      }
    }
    if (snapshot.hub.upcoming !== upcoming) {
      upcoming = snapshot.hub.upcoming;
      void askIfUseful()
        .catch(() => {})
        .then(sync);
    }
  });

  // 从系统设置回来、隔了几天再打开：权限可能变了，一周的窗口也往后挪了。
  const resumed = App.addListener("resume", () => {
    void refresh()
      .then(() => {
        void sync();
        void registerPush();
      })
      .catch(() => {});
  });

  void refresh()
    .then(() => {
      if (status === "online") session.send({ type: "list_upcoming" });
      void sync();
      void registerPush();
    })
    .catch(() => {});

  return {
    async toggle(on) {
      if (!on) {
        // 服务端那边忘掉这台的推送 token；手机上排着的提醒全撤掉。
        session.setNotifications(false);
        report("off");
        await sync();
        return;
      }
      session.setNotifications(true);
      let permission = (await LocalNotifications.checkPermissions()).display;
      if (permission === "prompt" || permission === "prompt-with-rationale") {
        permission = (await LocalNotifications.requestPermissions()).display;
        if (permission !== "granted") store.toast(t("native.notify.denied"));
      } else if (permission === "denied") {
        // 系统不会再弹框了（拒绝过两次，或者在系统设置里关了）：直接带他去设置里打开，回来时 resume 会重新看一遍。
        await SofyNotify.openSettings().catch(() => store.toast(t("native.notify.openSettings")));
      }
      await refresh();
      await sync();
      await registerPush();
    },
    dispose() {
      alive = false;
      unsubscribe();
      void resumed.then((handle) => handle.remove()).catch(() => {});
      void pushListener?.then((handle) => handle.remove()).catch(() => {});
      // 退出登录（或者清空数据从头来）：这个号排着的提醒别再弹。active() 已经是 false，sync 会全撤掉。
      void sync();
    },
  };
}
