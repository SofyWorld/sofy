import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { useEffect, useRef } from "react";
import type { CardEvent } from "@sofy/protocol";
import { isBlankSofy, type Entry } from "@sofy/client/feed";
import type { HomeSnapshot, HomeStore } from "@sofy/client/home";
import { buildDigest } from "@sofy/client/hub/digest";
import { plainBubble, replyBubbles } from "@sofy/client/markdown";
import type { ThingCard } from "@sofy/client/things/card";
import { faceOf } from "@sofy/client/things/face";
import { todayCards } from "@sofy/client/things/today";
import { attachFiles } from "../home/Composer.tsx";
import { t } from "../i18n.ts";
import { titleLines, whyText } from "../main/ThingCard.tsx";
import { SHELL } from "../shell.ts";

/**
 * 安卓壳里网页够不着的三件事，原生那头是 apps/android 的 SofyShellPlugin（界面是网页，系统层面的做原生）：
 * 桌面小组件上写什么、日程直接交给系统日历、别的 App 分享进来的字和图。
 * 浏览器里、Windows 版里全都不做，日历照旧下 .ics。
 */

/** 小组件上摆的一张今天的卡：标题、左下角那句、底色（照片底的按黑卡摆）。 */
interface WidgetCard {
  title: string;
  line?: string;
  ground: "ink" | "paper" | "klein" | "cadmium";
}

/**
 * 小组件上的字：今天页最前面的两张卡（照 iPhone 的桌面组件）；没有卡时摆接下来的一件事
 * （nextAt 是毫秒，过了点小组件自己拿掉）、Sofy 最近一句。name 是他给 Sofy 起的名字。都没有就是清掉。
 */
interface WidgetData {
  cards?: WidgetCard[];
  next?: string;
  nextAt?: number;
  nextAllDay?: boolean;
  line?: string;
  name?: string;
}

/** 分享进来的一张图：原生拷进了 App 的缓存目录。 */
interface SharedFile {
  path: string;
  name: string;
  type: string;
}

interface Shared {
  text?: string;
  files: SharedFile[];
  /** 超过 4 张没带上的。 */
  dropped?: number;
  /** 读不出来的。 */
  failed?: number;
}

interface SofyShellPlugin {
  setWidget(data: WidgetData): Promise<void>;
  addEvent(event: { title: string; start: number; end?: number; allDay?: boolean; location?: string; notes?: string }): Promise<{ added: boolean }>;
  takeShared(): Promise<Shared>;
  addListener(event: "shared", listener: () => void): Promise<PluginListenerHandle>;
}

const native = SHELL === "android";
const SofyShell = registerPlugin<SofyShellPlugin>("SofyShell");

/** 小组件的字变了等这么久再推：Sofy 连着来几条、提醒和卡先后到，只推最后一次。 */
const WIDGET_DELAY = 1_000;
/** 小组件上 Sofy 那句最多带多少字，再多桌面上也只摆两行。 */
const LINE_LIMIT = 160;
/** 小组件（4×2）上并排两张卡。 */
const WIDGET_CARDS = 2;

/**
 * 对话页挂一次：把小组件的字跟着对话推过去，收别的 App 分享进来的东西。不在安卓壳里什么都不做。
 * 退出登录（对话页拆掉）时把小组件清成空着的样子，不把上一个号的话留在桌面上。
 */
export function useNativeShell(store: HomeStore, snapshot: HomeSnapshot): void {
  // 小组件要「接下来」：提醒只有主控台打开时才要，这里连上就要一份，没开过主控台小组件也有。
  const online = snapshot.status === "online";
  useEffect(() => {
    if (native && online) store.sendHub({ type: "list_upcoming" });
  }, [store, online]);

  // Sofy 正在说的时候不推半句，说完再推。
  const widget = useRef(new WidgetPusher());
  const reminders = snapshot.hub.upcoming?.reminders;
  const sofyName = snapshot.profile.sofyName?.trim();
  const pins = snapshot.pins;
  useEffect(() => {
    if (!native || snapshot.replying) return;
    const now = new Date();
    const next = buildDigest(snapshot.hubEntries, reminders ?? [], now).upcoming.find((entry) => entry.allDay || entry.at > now);
    const line = lastSofyLine(snapshot.entries);
    const cards = widgetCards(todayCards(snapshot.hubEntries, reminders ?? [], pins, now), now);
    widget.current.push({
      ...(cards.length > 0 ? { cards } : {}),
      ...(next ? { next: next.title, nextAt: next.at.getTime(), nextAllDay: next.allDay } : {}),
      ...(line ? { line } : {}),
      ...(sofyName ? { name: sofyName } : {}),
    });
  }, [snapshot.entries, snapshot.hubEntries, snapshot.replying, reminders, sofyName, pins]);

  useEffect(() => {
    if (!native) return;
    const pusher = widget.current;
    // 他回桌面那一下马上推，不等延时，桌面上看到的就是刚才的。
    const flush = () => {
      if (document.visibilityState === "hidden") pusher.flush();
    };
    document.addEventListener("visibilitychange", flush);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      pusher.clear();
    };
  }, []);

  // 分享进来的：App 开着时来的听事件，冷启动、没登录时来的原生留着，这里一挂上就取。
  useEffect(() => {
    if (!native) return;
    let alive = true;
    const take = () => {
      SofyShell.takeShared().then(
        (shared) => {
          if (alive) void receive(store, shared);
        },
        () => {},
      );
    };
    const listener = SofyShell.addListener("shared", take);
    take();
    return () => {
      alive = false;
      void listener.then((handle) => handle.remove()).catch(() => {});
    };
  }, [store]);
}

/**
 * 卡上的「加进日历」：安卓壳里打开系统日历的新建日程（字都填好，他点保存），
 * 浏览器里、或者手机上没有能接的日历 App 时走 fallback（下载 .ics）。
 */
export function addToCalendar(event: CardEvent, fallback: (event: CardEvent) => void): void {
  if (!native) {
    fallback(event);
    return;
  }
  const start = Date.parse(event.start);
  let end = Date.parse(event.end);
  if (Number.isNaN(start)) {
    fallback(event);
    return;
  }
  // 全天的 end 是最后一天的零点，日历要的是结束那一刻（不含）：往后推一天。
  if (event.allDay) end = Math.max(Number.isNaN(end) ? start : end, start) + 86_400_000;
  SofyShell.addEvent({
    title: event.title,
    start,
    ...(Number.isNaN(end) ? {} : { end }),
    allDay: event.allDay,
    ...(event.location ? { location: event.location } : {}),
    ...(event.notes ? { notes: event.notes } : {}),
  }).then(
    (result) => {
      if (!result.added) fallback(event);
    },
    () => fallback(event),
  );
}

/** 今天页最前面几张卡压成小组件上的字：标题一行（数字卡写「上一行 数」）、左下角那句、底色。 */
function widgetCards(cards: readonly ThingCard[], now: Date): WidgetCard[] {
  const out: WidgetCard[] = [];
  for (const card of cards) {
    if (out.length === WIDGET_CARDS) break;
    const face = faceOf(card, now);
    if (!face) continue;
    const { eyebrow, main } = titleLines(face.title);
    const why = face.why ? whyText(face.why) : undefined;
    out.push({
      title: eyebrow ? `${eyebrow} ${main}` : main,
      ...(why ? { line: why } : {}),
      ground: face.ground.kind === "color" ? face.ground.ground : "ink",
    });
  }
  return out;
}

/** 对话里 Sofy 说的最后一句（正在出字的空气泡不算），压成一行。 */
function lastSofyLine(entries: readonly Entry[]): string {
  for (let index = entries.length - 1; index >= 0; index--) {
    const body = entries[index]!.body;
    if (body.type !== "sofy" || isBlankSofy(body)) continue;
    const text = replyBubbles(body.blocks).map(plainBubble).join(" ").replace(/\s+/g, " ").trim();
    if (text) return text.length > LINE_LIMIT ? `${text.slice(0, LINE_LIMIT - 1)}…` : text;
  }
  return "";
}

/** 推小组件：等一会儿再推、和上次一样的不推。 */
class WidgetPusher {
  private sent = "";
  private pending: WidgetData | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  push(data: WidgetData): void {
    this.pending = data;
    if (this.timer === null) this.timer = setTimeout(() => this.flush(), WIDGET_DELAY);
  }

  flush(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    const data = this.pending;
    this.pending = null;
    if (!data) return;
    const key = JSON.stringify(data);
    if (key === this.sent) return;
    this.sent = key;
    SofyShell.setWidget(data).catch(() => {});
  }

  /** 退出登录：清成空着的样子。 */
  clear(): void {
    this.pending = {};
    this.flush();
  }
}

/** 分享进来的字写进输入框（他看一眼再自己发），图放进待发的那排。 */
async function receive(store: HomeStore, shared: Shared): Promise<void> {
  const text = shared.text?.trim();
  if (text) store.startWith(text);
  if (shared.files.length === 0) {
    if (shared.failed) store.toast(t("native.shell.shareFailed"));
    return;
  }
  const files = (await Promise.all(shared.files.map(readShared))).filter((file): file is File => file !== null);
  if (files.length < shared.files.length || shared.failed) store.toast(t("native.shell.shareFailed"));
  else if (shared.dropped) store.toast(t("native.shell.shareTrimmed"));
  await attachFiles(store, files);
}

/** 按路径从 App 的缓存目录读回来（Capacitor 的本地服务认 /_capacitor_file_ 开头的地址）。 */
async function readShared(file: SharedFile): Promise<File | null> {
  try {
    const response = await fetch(Capacitor.convertFileSrc(file.path));
    if (!response.ok) return null;
    const blob = await response.blob();
    return new File([blob], file.name, { type: file.type || blob.type });
  } catch {
    return null;
  }
}
