import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CardAction, CardBody } from "@sofy/protocol";
import type { Account } from "@sofy/client/account";
import type { ReportReason, SofyApi } from "@sofy/client/api";
import { FeedCache } from "@sofy/client/cache";
import type { Entry } from "@sofy/client/feed";
import { calendarFile, calendarFileName } from "@sofy/client/ics";
import { plainBubble, replyBubbles } from "@sofy/client/markdown";
import type { KeyValue } from "@sofy/client/session";
import { HubPanel, HubSheet, useDockedHub } from "../hub/Hub.tsx";
import type { NotifyState, SettingsProps } from "../hub/settings/SettingsPage.tsx";
import { t } from "../i18n.ts";
import { Glyph } from "../kit/Glyph.tsx";
import { ClayObject, GlassCircle, Toast } from "../kit/kit.tsx";
import { usePhoneHealth } from "../native/health.tsx";
import { useNativeNotify } from "../native/notify.ts";
import { addToCalendar, useNativeShell } from "../native/shell.ts";
import { useQuickCapture } from "../native/windows.ts";
import type { SofyMood } from "../sofy/SofyFigure.tsx";
import { attachFiles, Composer } from "./Composer.tsx";
import { FeedColumn, useChatScroll } from "./Feed.tsx";
import { MessageMenu } from "./MessageMenu.tsx";
import { ReportSheet } from "./ReportSheet.tsx";
import type { MenuRequest, RowActions } from "./Rows.tsx";
import { canNotify, createSession, type Session } from "./session.ts";
import { TopBar } from "./TopBar.tsx";
import { ReportProvider } from "../cards/report.tsx";
import { ThingKeep } from "@sofy/client/things/keep";
import "./home.css";

/**
 * 对话页（照 iPhone 的 HomeView）：登录、同意都过了才到这里。一个号一份对话状态和一条长连接，
 * 进来时建，退出登录（或者换号）时拆，拆的时候最后一页存在本机，下次打开先摆上。
 */
export function Home(props: { api: SofyApi; account: Account; storage: KeyValue; onSignedOut: () => void }) {
  const userId = props.account.current?.userId ?? "";
  const signedOut = useRef(props.onSignedOut);
  signedOut.current = props.onSignedOut;
  const [session, setSession] = useState<Session | null>(null);
  // 清空数据以后从头认识：拆掉这一份对话、清掉本机存的，再建一份新的连上。
  const [generation, setGeneration] = useState(0);
  const wiped = useRef(false);
  useAppViewport();
  usePhoneHealth(userId);

  // 在画第一帧之前建好：本机存的那页对话马上摆上，不先闪一下空白。
  useLayoutEffect(() => {
    // 旧的那份拆的时候会把最后一页存回本机，所以等它拆完（上一次的收尾先跑）再清。
    if (wiped.current) {
      wiped.current = false;
      new FeedCache(props.storage, userId).clear();
      new ThingKeep(props.storage, userId).clear();
    }
    const created = createSession({ api: props.api, userId, storage: props.storage, onSignedOut: () => signedOut.current() });
    setSession(created);
    created.connection.start();
    return () => created.dispose();
  }, [props.api, userId, props.storage, generation]);

  if (!session) return <div className="home" />;
  return (
    <HomeScreen
      key={generation}
      session={session}
      api={props.api}
      token={props.account.token}
      storage={props.storage}
      onSignOut={() => signedOut.current()}
      onWiped={() => {
        wiped.current = true;
        setGeneration((count) => count + 1);
      }}
    />
  );
}

function HomeScreen(props: { session: Session; api: SofyApi; token: string | null; storage: KeyValue; onSignOut: () => void; onWiped: () => void }) {
  const { session, api } = props;
  const store = session.store;
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const scroller = useRef<HTMLDivElement>(null);
  const { atBottom, toBottom } = useChatScroll({ scroller, snapshot, loadOlder: () => store.loadOlder() });
  const [typing, setTyping] = useState(false);
  const [menu, setMenu] = useState<MenuRequest | null>(null);
  const [report, setReport] = useState<{ itemId: string; text: string } | null>(null);
  const docked = useDockedHub();
  const [hubOpen, setHubOpen] = useState(false);
  const [hubShown, setHubShown] = useDockedHubShown(props.storage);
  const [notify, setNotify] = useState<NotifyState>(() => notifyState(session));
  const nativeNotify = useNativeNotify(session);
  const dragging = useDropZone(store);
  usePresence(session);
  useNativeShell(store, snapshot);
  useQuickCapture();

  const sofyName = snapshot.profile.sofyName?.trim() || "Sofy";
  // 她在干什么：在回话时先是想（还没出字），出字了是说；他在输入框里打着字是听。
  const mood: SofyMood = snapshot.replying ? (snapshot.showsTyping ? "think" : "speak") : typing ? "listen" : "idle";

  // 卡上的按钮，对话里的卡和主控台里的卡同一套。itemId 是对话流里那一条；主控台里来自提醒的事没有这一条。
  const cardAction = useCallback(
    (action: CardAction, card: CardBody, itemId?: string): boolean | void => {
      switch (action.do) {
        case "reply":
          store.tap(action.value ?? action.title, card.key);
          return;
        case "open":
          if (action.value) window.open(action.value, "_blank", "noopener,noreferrer");
          return;
        case "copy":
          if (action.value) void navigator.clipboard?.writeText(action.value).catch(() => {});
          return;
        case "calendar":
          // 网页没法直接往系统日历里写：下一个 .ics，系统的日历会问加不加。安卓壳里打开系统日历的新建日程。
          if (!card.event) return false;
          addToCalendar(card.event, (event) => download(calendarFile(event, itemId ?? card.key ?? card.title), calendarFileName(event), "text/calendar;charset=utf-8"));
          if (itemId) session.send({ type: "event_added", itemId });
          return true;
        case "world":
          store.toast(t("feed.storiesLater"));
          return;
      }
    },
    [store, session],
  );

  const actions = useMemo<RowActions>(() => {
    return {
      api,
      sofyName,
      choose: (choice) => store.choose(choice.id),
      reply: (text, card) => store.tap(text, card),
      menu: setMenu,
      // 故事（世界）还没搬过来：先不进去，接受了邀请对面就进了故事，手机上的对话也跟着变。
      acceptInvite: () => store.toast(t("feed.storiesLater")),
      continueWorld: () => store.toast(t("feed.storiesLater")),
      cardAction,
      pageSignal: (itemId, signal, distilled) => session.send({ type: "page_signal", itemId, signal, ...(distilled ? { distilled } : {}) }),
      toast: (text) => store.toast(text),
    };
  }, [api, sofyName, store, session, cardAction]);

  const closeMenu = useCallback(() => setMenu(null), []);
  const closeHub = useCallback(() => setHubOpen(false), []);

  const sendReport = async (reason: ReportReason) => {
    const target = report;
    setReport(null);
    if (!target) return;
    try {
      await api.report({ reason, text: target.text, context: store.reportContext(target.itemId, plainEntry) });
      store.toast(t("report.sent"));
    } catch {
      store.toast(t("report.failed"));
    }
  };

  const toggleNotify = async (on: boolean) => {
    if (!on) {
      session.setNotifications(false);
      setNotify("off");
      return;
    }
    if (typeof Notification === "undefined") return;
    const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    if (permission !== "granted") {
      setNotify(permission === "denied" ? "blocked" : "off");
      return;
    }
    session.setNotifications(true);
    setNotify("on");
  };

  const settings: SettingsProps = {
    notify,
    onNotify: (on) => void toggleNotify(on),
    onSignOut: props.onSignOut,
    token: props.token,
    // 号删掉了：等于退出登录，退出登录会把本机存的对话一起清掉。
    onDeleted: props.onSignOut,
    onWiped: props.onWiped,
    ...nativeNotify,
  };
  const hub = { store, snapshot, api, cardAction, settings };
  // 卡的详情报告：对话里和主控台里点开的详情都从这里取、从这里要。
  const reports = useMemo(() => ({ report: (key: string) => snapshot.hub.reports?.[key], read: (key: string) => store.readCard(key) }), [snapshot.hub.reports, store]);
  const showsColumn = docked && hubShown;

  return (
    <ReportProvider reports={reports}>
    <div className="home">
      {showsColumn ? (
        <aside className="hub-column" aria-label={t("home.hub")}>
          <HubPanel {...hub} docked />
        </aside>
      ) : null}
      <div
        className="feed-scroll"
        ref={scroller}
        onPointerDown={(event) => {
          // 手机上点一下对话（不是底栏）就收起键盘，和 iPhone 一样。
          if (event.pointerType !== "touch" || (event.target as Element).closest(".dock")) return;
          const active = document.activeElement;
          if (active instanceof HTMLTextAreaElement) active.blur();
        }}
      >
        <TopBar
          name={sofyName}
          mood={mood}
          nudgeTick={snapshot.nudgeTick}
          hubOpen={docked ? hubShown : hubOpen}
          onHub={() => (docked ? setHubShown(!hubShown) : setHubOpen(true))}
          onNudge={() => store.nudge()}
        />
        <FeedColumn snapshot={snapshot} actions={actions} onRetry={() => store.retry()} />
        <footer className="dock">
          <div className="dock-inner">
            {!atBottom ? (
              <GlassCircle className="jump-button" size={40} label={t("feed.jumpToLatest")} onClick={() => toBottom(true)}>
                <Glyph name="down" size={18} />
              </GlassCircle>
            ) : null}
            <Composer name={sofyName} store={store} snapshot={snapshot} onDraftChange={setTyping} />
          </div>
        </footer>
      </div>
      <Toast text={snapshot.toast ?? (snapshot.networkTrouble ? t("home.reconnecting") : null)} />
      <MessageMenu
        request={menu}
        onClose={closeMenu}
        onReact={(itemId, emoji) => store.react(itemId, emoji)}
        onReport={(request) => setReport({ itemId: request.itemId, text: request.text })}
        onToast={(text) => store.toast(text)}
      />
      <ReportSheet open={report !== null} onClose={() => setReport(null)} onSend={(reason) => void sendReport(reason)} />
      {!docked ? (
        <HubSheet open={hubOpen} onClose={closeHub}>
          {(close) => <HubPanel {...hub} docked={false} onClose={close} />}
        </HubSheet>
      ) : null}
      {dragging ? (
        <div className="drop-layer" aria-hidden>
          <div>
            <ClayObject name="photos" size={64} />
            <span>{t("composer.dropHint")}</span>
          </div>
        </div>
      ) : null}
    </div>
    </ReportProvider>
  );
}

/** 举报时带上的那几句：纯文字，复制出来什么样就是什么样。 */
function plainEntry(entry: Entry): string {
  const body = entry.body;
  if (body.type === "user") return body.text;
  if (body.type === "sofy") return replyBubbles(body.blocks).map(plainBubble).join("\n\n");
  return "";
}

/** 电脑上左栏摆不摆（左上角的按钮收起、摆出），记在这台上，下次打开照旧。 */
function useDockedHubShown(storage: KeyValue): [boolean, (shown: boolean) => void] {
  const key = "sofy.hub.shown";
  const [shown, setShown] = useState(() => storage.getItem(key) !== "off");
  return [
    shown,
    (next) => {
      setShown(next);
      storage.setItem(key, next ? "on" : "off");
    },
  ];
}

function notifyState(session: Session): NotifyState {
  if (typeof Notification === "undefined") return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  return canNotify() && session.notificationsWanted ? "on" : "off";
}

function download(text: string, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * 页面的高度跟着真正看得见的那块走：手机上键盘弹起来，输入框跟着往上，不被键盘挡住
 * （安卓靠 viewport 的 interactive-widget，iPhone 的 Safari 靠 visualViewport）。放大看的时候不跟。
 */
function useAppViewport(): void {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const update = () => {
      if (viewport.scale > 1.01) return;
      root.style.setProperty("--app-height", `${viewport.height}px`);
      root.style.setProperty("--app-top", `${viewport.offsetTop}px`);
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      root.style.removeProperty("--app-height");
      root.style.removeProperty("--app-top");
    };
  }, []);
}

/**
 * 他在不在看：切到别的标签页、别的程序，就报 background（Sofy 来找他时改弹通知），回来报 foreground，
 * 顺手确认连接还活着，断了马上重连。焦点进了卡片的 iframe 还算在看。
 */
function usePresence(session: Session): void {
  useEffect(() => {
    const update = () => {
      const watching = document.visibilityState === "visible" && document.hasFocus();
      session.store.setPresence(watching ? "foreground" : "background");
      if (document.visibilityState === "visible") session.connection.wake();
    };
    const wake = () => session.connection.wake();
    update();
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    window.addEventListener("online", wake);
    return () => {
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
      window.removeEventListener("online", wake);
    };
  }, [session]);
}

/** 照片、文件拖到页面上：盖一层「松开就放进输入框」，松手放进待发的那排。 */
function useDropZone(store: Session["store"]): boolean {
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    let depth = 0;
    const carriesFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;
    const enter = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      depth++;
      setDragging(true);
    };
    const over = (event: DragEvent) => {
      if (carriesFiles(event)) event.preventDefault();
    };
    const leave = () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const drop = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setDragging(false);
      void attachFiles(store, [...(event.dataTransfer?.files ?? [])]);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, [store]);
  return dragging;
}

