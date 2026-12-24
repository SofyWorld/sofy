import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type { CardAction } from "@sofy/protocol";
import type { ThingCard } from "@sofy/client/things/card";
import { longFolders, reviewCards, type LongFolder } from "@sofy/client/things/long";
import { todayCards } from "@sofy/client/things/today";
import type { ThingTopic } from "@sofy/client/things/topic";
import { useNow } from "../cards/primitives.tsx";
import { t } from "../i18n.ts";
import { ClayObject } from "../kit/kit.tsx";
import { useHub, type Hub, type HubTab } from "../hub/context.ts";
import { HubEmptyState, StageSticker } from "../hub/kit.tsx";
import { ConnectionsPage } from "../hub/tools/ToolsPages.tsx";
import { LongEmpty } from "./LongEmpty.tsx";
import { ThingCardView, ThingFaceView, topicTitle } from "./ThingCard.tsx";
import { ThingGrid, ThingTile, type ThingHandlers } from "./ThingGrid.tsx";
import { TodayEmpty } from "./TodayEmpty.tsx";
import { RelatedThings } from "./ThingDetail.tsx";
import "./main.css";

/** 今天、长期、回顾三段（照 iPhone TodayView、LongView、ReviewView）。点任何一张卡都推进它的详情。 */

/** 卡右下角的按钮：回一句话先收起主控台回到对话；加日历在详情里确认；别的和对话里的卡同一套。 */
function act(hub: Hub, card: ThingCard, action: CardAction, origin: HubTab): boolean | void {
  const wire = card.source.kind === "card" ? card.source : undefined;
  if (action.do === "reply") {
    hub.reply(action.value ?? action.title, wire?.card.key);
    return true;
  }
  if (action.do === "calendar" || !wire) {
    hub.openThing(card, origin);
    return;
  }
  return hub.cardAction(action, wire.card, wire.itemId);
}

function handlers(hub: Hub, origin: HubTab): ThingHandlers {
  return {
    onOpen: (card) => hub.openThing(card, origin),
    onAction: (card, action) => act(hub, card, action, origin),
  };
}

// 今天

export function useTodayCards(): ThingCard[] {
  const hub = useHub();
  const now = useNow(60_000);
  const { hubEntries, pins } = hub.snapshot;
  const reminders = hub.snapshot.hub.upcoming?.reminders;
  return useMemo(() => todayCards(hubEntries, reminders ?? [], pins, now), [hubEntries, reminders, pins, now]);
}

/** 今天：两列方卡。顶上不写说明；置顶的排最前；长按置顶、不想看这类；点一下进详情。 */
export function TodayTab() {
  const hub = useHub();
  const cards = useTodayCards();
  if (cards.length === 0) return hub.snapshot.synced ? <TodayEmpty /> : <GridSkeleton />;
  return (
    <ThingGrid
      cards={cards}
      {...handlers(hub, "today")}
      onPin={(card) => hub.store.things.togglePin(card.id)}
      onDismiss={(card) => {
        if (card.source.kind === "card" && card.source.card.key) hub.store.dismissCard(card.source.card.key);
      }}
    />
  );
}

/** 卡还在路上：先摆两排灰的方块，不让页面空着跳。 */
function GridSkeleton() {
  return (
    <div className="thing-grid skeleton" role="status" aria-label={t("feed.loading")}>
      {[0, 1, 2, 3].map((index) => (
        <span key={index} className="thing-tile">
          <span className="thing-card ghost" />
        </span>
      ))}
    </div>
  );
}

// 长期

export function useLongFolders(): LongFolder[] | undefined {
  const hub = useHub();
  const now = useNow(60_000);
  const goals = hub.snapshot.hub.goals;
  const tracked = hub.snapshot.hub.tracked;
  return useMemo(() => (goals ? longFolders(goals.goals, tracked, now) : undefined), [goals, tracked, now]);
}

/** 长期：按话题分的文件夹，每个探出最多三张，前面一层玻璃写话题名和件数。点一个推进这个话题的一页。 */
export function LongTab() {
  const hub = useHub();
  const folders = useLongFolders();
  if (!folders) return <GridSkeleton />;
  if (folders.length === 0) return <LongEmpty onConnect={() => openConnections(hub)} />;
  return (
    <div className="long-folders">
      {folders.map((folder) => (
        <button
          key={folder.topic}
          type="button"
          className="long-folder pressable"
          aria-label={`${topicTitle(folder.topic)} ${t("long.count", { count: folder.things.length })}`}
          onClick={() => hub.push({ key: `folder:${folder.topic}`, title: topicTitle(folder.topic), render: () => <FolderPage topic={folder.topic} /> })}
        >
          <ShelfFolder folder={folder} />
        </button>
      ))}
    </div>
  );
}

export function openConnections(hub: Hub): void {
  hub.push({ key: "connections", title: t("settings.entry.connections"), render: () => <ConnectionsPage /> });
}

const SLOTS: readonly { width: number; x: number; y: number; tilt: number }[] = [
  { width: 46, x: 12, y: 13, tilt: -6 },
  { width: 42, x: 50, y: 6, tilt: 5 },
  { width: 34, x: 40, y: 30, tilt: -1.5 },
];

const FOLDER_TONES: Record<ThingTopic, string> = { study: "study", interest: "rest", life: "life", money: "life", health: "sport", work: "done", other: "done" };

/** 一个文件夹：后片是这个话题的颜色，插着最多三张卡（后面的大、前面的小，各歪一点），前片是玻璃，写话题名和件数。 */
function ShelfFolder(props: { folder: LongFolder }) {
  const { folder } = props;
  return (
    <span className={`shelf-folder tone-${FOLDER_TONES[folder.topic]}`} aria-hidden>
      <span className="shelf-back" />
      {folder.things.slice(0, SLOTS.length).map((thing, index) => {
        const slot = SLOTS[index]!;
        return (
          <span key={thing.id} className="shelf-peek" style={{ "--w": `${slot.width}%`, "--x": `${slot.x}%`, "--y": `${slot.y}%`, "--tilt": `${slot.tilt}deg` } as CSSProperties}>
            {thing.face ? <ThingFaceView face={thing.face} title={thing.title} scale="peek" /> : null}
          </span>
        );
      })}
      <span className="shelf-front">
        <span className="shelf-title">{topicTitle(folder.topic)}</span>
        <span className="shelf-count">{t("long.count", { count: folder.things.length })}</span>
      </span>
    </span>
  );
}

/** 一个话题推进来的一页：这个话题里一件件事的方卡。只有一件就一张大卡居中；都做完了写一句。 */
function FolderPage(props: { topic: ThingTopic }) {
  const hub = useHub();
  const folders = useLongFolders();
  const things = folders?.find((folder) => folder.topic === props.topic)?.things ?? [];
  const handle = handlers(hub, "long");
  if (things.length === 0) return <p className="main-note">{t("long.folder.empty")}</p>;
  if (things.length === 1) return <ThingTile card={things[0]!} handlers={handle} scale="large" className="single" />;
  return <ThingGrid cards={things} {...handle} />;
}

// 回顾

export function useReviewCards(): ThingCard[] {
  const hub = useHub();
  const now = useNow(60_000);
  const finished = hub.snapshot.finished;
  return useMemo(() => reviewCards(finished, now), [finished, now]);
}

/** 回顾：一页一枚成就，右边竖着一条时间轴，一个点一页，上下滑翻页。不写日期、不贴徽章。 */
export function ReviewTab() {
  const hub = useHub();
  const cards = useReviewCards();
  const [current, setCurrent] = useState<string | undefined>(cards[0]?.id);
  const pages = useMemo(() => new Map<string, HTMLElement>(), []);
  useEffect(() => {
    if (cards.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const shown = entries.find((entry) => entry.isIntersecting && entry.intersectionRatio > 0.6);
        if (shown) setCurrent((shown.target as HTMLElement).dataset.id);
      },
      { threshold: [0.6] },
    );
    pages.forEach((page) => observer.observe(page));
    return () => observer.disconnect();
  }, [cards, pages]);
  if (cards.length === 0) {
    return (
      <HubEmptyState
        headline={t("review.empty")}
        line={t("review.empty.line")}
        sample={
          <StageSticker order={0} angle={-6}>
            <ClayObject name="gift" size={96} />
          </StageSticker>
        }
      />
    );
  }
  const related = (card: ThingCard) => cards.filter((other) => other.id !== card.id && other.topic === card.topic);
  return (
    <div className="review">
      <div className="review-pages">
        {cards.map((card) => (
          <section
            key={card.id}
            data-id={card.id}
            className="review-page"
            ref={(element) => {
              if (element) pages.set(card.id, element);
              else pages.delete(card.id);
            }}
          >
            <div className="review-card">
              <ThingCardView card={card} scale="large" />
            </div>
            {card.quote ? <p className="review-quote">{card.quote}</p> : null}
            {related(card).length > 0 ? <RelatedThings cards={related(card)} onOpen={(thing) => hub.openThing(thing, "review")} /> : null}
          </section>
        ))}
      </div>
      <nav className="review-rail" aria-label={t("main.tab.review")}>
        {cards.map((card) => (
          <button
            key={card.id}
            type="button"
            className={`review-dot ${card.id === current ? "on" : ""}`}
            aria-label={card.title}
            aria-current={card.id === current || undefined}
            onClick={() => pages.get(card.id)?.scrollIntoView({ behavior: "smooth", block: "start" })}
          />
        ))}
      </nav>
    </div>
  );
}

