import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { CardAction, CardBody } from "@sofy/protocol";
import type { SofyApi } from "@sofy/client/api";
import type { HomeSnapshot, HomeStore } from "@sofy/client/home";
import { useBackLayer } from "../back.ts";
import { CardDetail } from "../cards/CardView.tsx";
import { lang, t, type MessageId } from "../i18n.ts";
import { Glyph } from "../kit/Glyph.tsx";
import { GlassCircle } from "../kit/kit.tsx";
import { HUB_TABS, HubContext, useHub, type Hub, type HubPage, type HubTab } from "./context.ts";
import "./hub.css";
import { LongTab, ReviewTab, TodayTab } from "../main/MainTabs.tsx";
import { ThingDetail } from "../main/ThingDetail.tsx";
import { RenameDialog, SettingsPage, UserAvatar, AvatarPage, type SettingsProps } from "./settings/SettingsPage.tsx";

/** 收起主控台的动画多长：先收起，再做下一件事（两个满屏的页面不同时出现）。 */
const LEAVE_MS = 280;

export interface HubProps {
  store: HomeStore;
  snapshot: HomeSnapshot;
  api: SofyApi;
  /** 卡上的按钮（加日历、打开链接、复制）：和对话里的卡同一套。 */
  cardAction: (action: CardAction, card: CardBody, itemId?: string) => boolean | void;
  settings: SettingsProps;
}

/**
 * Sofy 的主控台（照 iPhone 的 MainDrawer）：顶上是他的头像和名字，右边设置（手机上还有收起）；下面是三段切换：
 * 今天、长期、回顾，是事的三种状态。往里走的页面（设置、一件事的详情、一个话题）在同一块里推进去，不再叠一层抽屉。
 * 手机上从下面弹上来，盖住对话；电脑上（宽 1024 起）常驻在左栏，和对话同时摆着，读着这一期随手就能问（照 Mac 版）。
 */
export function HubPanel(props: HubProps & { docked: boolean; onClose?: () => void; initialTab?: HubTab }) {
  const { store, snapshot, api } = props;
  const [tab, setTab] = useState<HubTab>(props.initialTab ?? "today");
  const [pages, setPages] = useState<HubPage[]>([]);
  const [renaming, setRenaming] = useState(false);
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;
  const cardAction = useRef(props.cardAction);
  cardAction.current = props.cardAction;

  // 打开主控台时要一次：还没到点的提醒、他在看的数（近期里冒一行的数也要用）、记忆、能力目录。
  // 电脑上主控台常驻，页面一打开就摆着，那时多半还没连上：等连上了再要，断了重连也再要一遍。
  const online = snapshot.status === "online";
  useEffect(() => {
    if (online) store.requestHub();
  }, [store, online]);

  const push = useCallback((page: HubPage) => setPages((current) => (current.some((open) => open.key === page.key) ? current : [...current, page])), []);
  const pop = useCallback(() => setPages((current) => current.slice(0, -1)), []);

  const leave = useCallback(
    (then: () => void) => {
      if (props.docked || !onClose.current) {
        then();
        return;
      }
      onClose.current();
      window.setTimeout(then, LEAVE_MS);
    },
    [props.docked],
  );

  const hub = useMemo<Hub>(
    () => ({
      store,
      snapshot,
      api,
      docked: props.docked,
      push,
      pop,
      openCard: (card, itemId) => {
        if (card.key) store.cardOpened(card.key);
        push({ key: `card:${itemId ?? card.key ?? card.title}`, render: () => <HubCardPage card={card} itemId={itemId} /> });
      },
      openThing: (thing, origin) => {
        if (thing.source.kind === "card" && thing.source.card.key) store.cardOpened(thing.source.card.key);
        push({ key: `thing:${thing.id}`, render: () => <ThingDetail card={thing} origin={origin} /> });
      },
      leave,
      startWith: (prompt) => leave(() => store.startWith(prompt)),
      reply: (text, card) => leave(() => store.tap(text, card)),
      cardAction: (action, card, itemId) => cardAction.current(action, card, itemId),
      switchTab: setTab,
      toast: (text) => store.toast(text),
    }),
    [store, snapshot, api, props.docked, push, pop, leave],
  );

  const name = snapshot.profile.name?.trim() ?? "";
  const openSettings = () => push({ key: "settings", title: t("settings.title"), render: () => <SettingsPage {...props.settings} /> });

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || pages.length === 0) return;
    // 先退推进来的一页：手机上的抽屉看到 defaultPrevented 就不收起。
    event.preventDefault();
    event.stopPropagation();
    pop();
  };

  return (
    <HubContext.Provider value={hub}>
      <div className={`hub ${props.docked ? "docked" : "floating"}`} onKeyDown={onKeyDown}>
        <div className="hub-pages">
          <div className="hub-page root" inert={pages.length > 0} aria-hidden={pages.length > 0 || undefined}>
            <header className="hub-bar head" data-drag-handle>
              <div className="hub-masthead">
                <button
                  type="button"
                  className="hub-avatar-button pressable"
                  aria-label={t("hub.masthead.avatar")}
                  onClick={() => push({ key: "avatar", title: t("hub.avatar.title"), render: () => <AvatarPage /> })}
                >
                  <UserAvatar size={36} />
                </button>
                <button type="button" className="hub-name card-headline pressable" aria-label={name ? t("hub.masthead.rename", { name }) : t("hub.masthead.nameIt")} onClick={() => setRenaming(true)}>
                  {name || t("hub.masthead.you")}
                </button>
              </div>
              <div className="hub-bar-actions">
                <GlassCircle label={t("settings.title")} onClick={openSettings}>
                  <Glyph name="settings" />
                </GlassCircle>
                {!props.docked && props.onClose ? (
                  <GlassCircle label={t("hub.close")} onClick={props.onClose}>
                    <Glyph name="close" />
                  </GlassCircle>
                ) : null}
              </div>
            </header>
            <div className="hub-body">
              <TabStrip selection={tab} onChange={setTab} />
              <div key={tab} className="hub-tab">
                {tab === "today" ? <TodayTab /> : tab === "long" ? <LongTab /> : <ReviewTab />}
              </div>
            </div>
          </div>
          {pages.map((page, index) => (
            <PushedPage key={page.key} page={page} covered={index < pages.length - 1} />
          ))}
        </div>
        <RenameDialog open={renaming} onClose={() => setRenaming(false)} />
      </div>
    </HubContext.Provider>
  );
}

/** 推进来的一页：顶上返回和标题，下面这一页自己滚。被上面一页盖住时不能点、读屏也不念。 */
function PushedPage(props: { page: HubPage; covered: boolean }) {
  const hub = useHub();
  const page = useRef<HTMLDivElement>(null);
  useBackLayer(true, hub.pop);
  useEffect(() => {
    if (!props.covered) page.current?.focus({ preventScroll: true });
  }, [props.covered]);
  return (
    <div ref={page} className="hub-page pushed" inert={props.covered} aria-hidden={props.covered || undefined} tabIndex={-1} aria-label={props.page.title}>
      <header className="hub-bar" data-drag-handle>
        <GlassCircle label={t("common.back")} onClick={hub.pop}>
          <Glyph name="back" />
        </GlassCircle>
        {props.page.title ? <h2 className="hub-bar-title">{props.page.title}</h2> : null}
        <span className="hub-bar-spacer" aria-hidden />
      </header>
      <div className="hub-body">{props.page.render()}</div>
    </div>
  );
}

/** 卡片详情页：推进来以后卡变了（加进日历了、Sofy 改了）跟着换成最新的。回话先退回主控台，再收起主控台去说。 */
function HubCardPage(props: { card: CardBody; itemId?: string | undefined }) {
  const hub = useHub();
  const entry = props.itemId ? hub.snapshot.hubEntries.find((item) => item.id === props.itemId) : undefined;
  const card = entry?.body.type === "card" ? entry.body : props.card;
  return (
    <div className="hub-card-page">
      <CardDetail
        card={card}
        onReply={(text) => {
          hub.pop();
          hub.reply(text, card.key);
        }}
        onAction={(action) => hub.cardAction(action, card, props.itemId)}
      />
    </div>
  );
}

const TAB_TITLES: Record<HubTab, MessageId> = { today: "main.tab.today", long: "main.tab.long", review: "main.tab.review" };

/**
 * 三段切换（照 iPhone 的系统分段切换，字是宋体）：选中的那段浮起一块白底，换段时它滑过去。
 * 拉丁字母的词比两个汉字宽得多，小一号；左右方向键也能换。
 */
function TabStrip(props: { selection: HubTab; onChange: (tab: HubTab) => void }) {
  const index = HUB_TABS.indexOf(props.selection);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (step: number) => {
    const next = HUB_TABS[(index + step + HUB_TABS.length) % HUB_TABS.length]!;
    props.onChange(next);
    buttons.current[HUB_TABS.indexOf(next)]?.focus();
  };
  return (
    <div
      className={`hub-tabs ${lang === "zh-Hans" || lang === "zh-Hant" || lang === "ja" || lang === "ko" ? "" : "latin"}`}
      role="tablist"
      aria-label={t("hub.tab.label")}
      style={{ "--tab": index } as CSSProperties}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight") move(1);
        else if (event.key === "ArrowLeft") move(-1);
        else return;
        event.preventDefault();
      }}
    >
      <span className="hub-tabs-thumb" aria-hidden />
      {HUB_TABS.map((tab, position) => (
        <button
          key={tab}
          ref={(element) => {
            buttons.current[position] = element;
          }}
          type="button"
          role="tab"
          aria-selected={tab === props.selection}
          tabIndex={tab === props.selection ? 0 : -1}
          className="hub-tabs-segment"
          onClick={() => props.onChange(tab)}
        >
          {t(TAB_TITLES[tab])}
        </button>
      ))}
    </div>
  );
}

/**
 * 手机上的主控台：从下面弹上来，顶上留一条露出后面的对话（点那里收起）。往下拖顶上那一栏收起；返回键、Esc 先退推进来的页，再收起。
 * 收起时先往下滑走再拆掉。
 */
export function HubSheet(props: { open: boolean; onClose: () => void; children: (close: () => void) => ReactNode }) {
  const [mounted, setMounted] = useState(props.open);
  const [closing, setClosing] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<{ start: number; pointer: number } | null>(null);
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;

  useEffect(() => {
    if (props.open) {
      setMounted(true);
      setClosing(false);
      return;
    }
    if (!mounted) return;
    setClosing(true);
    const timer = window.setTimeout(() => {
      setMounted(false);
      setClosing(false);
    }, LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [props.open, mounted]);

  useBackLayer(props.open, () => onClose.current());

  useEffect(() => {
    if (!props.open) return;
    const before = document.activeElement as HTMLElement | null;
    panel.current?.focus({ preventScroll: true });
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onClose.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      before?.focus?.({ preventScroll: true });
    };
  }, [props.open]);

  if (!mounted) return null;

  // 往下拖顶上那一栏：跟着手走，拖过 120 或者甩得快就收起，不然弹回去。
  const onPointerDown = (event: PointerEvent) => {
    const target = event.target as HTMLElement;
    if (!target.closest("[data-drag-handle]") || target.closest("button, input, a")) return;
    drag.current = { start: event.clientY, pointer: event.pointerId };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent) => {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId || !panel.current) return;
    const distance = Math.max(0, event.clientY - current.start);
    panel.current.style.transition = "none";
    panel.current.style.transform = `translateY(${distance}px)`;
  };
  const onPointerUp = (event: PointerEvent) => {
    const current = drag.current;
    drag.current = null;
    if (!current || !panel.current) return;
    const distance = event.clientY - current.start;
    panel.current.style.transition = "";
    // 拖过线就从手放开的地方接着滑下去；没过线弹回去。
    if (distance > 120) onClose.current();
    else panel.current.style.transform = "";
  };

  return createPortal(
    <div className={`hub-sheet-backdrop ${closing ? "closing" : ""}`} onClick={(event) => event.target === event.currentTarget && onClose.current()}>
      <div
        ref={panel}
        className={`hub-sheet ${closing ? "closing" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={t("home.hub")}
        tabIndex={-1}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div className="hub-sheet-grabber" aria-hidden data-drag-handle />
        {props.children(() => onClose.current())}
      </div>
    </div>,
    document.body,
  );
}

/** 宽 1024 起主控台常驻在左栏（和 Mac 版一样），窄的时候从下面弹上来。 */
export function useDockedHub(): boolean {
  const query = "(min-width: 1024px)";
  const [docked, setDocked] = useState(() => typeof matchMedia !== "undefined" && matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const update = () => setDocked(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return docked;
}
