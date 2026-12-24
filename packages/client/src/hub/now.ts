/**
 * 近期这一页摆什么、按什么顺序（照 iPhone ModulesView.swift 的 NowTab、NowEdition.swift、HubDesk.swift 的 DeskEvent）。
 * 只算数据：哪几件是到点的事、怎么按类型叠成一摞、哪一件是这一屏唯一的色场、一期里有哪几张卡、之后还有几件。
 * 字（今晚、几点、还有多久）由界面层按语言写，这里不碰界面文案。
 */
import type { EditionView, TrackedMetricView } from "@sofy/protocol";
import { eventCore, guessObject, guessTone, type EventCore, type Tone } from "../cards/event.ts";
import { extraBlocks, hasMore, type FoldLabels } from "../cards/fold.ts";
import type { Block, Card } from "../cards/model.ts";
import { zonedParts } from "../cards/time.ts";
import { endsSoon, goalOf, isAhead, isGoal, isToday, isTomorrow, laterEntries, todayEntries, tomorrowEntries, cardDay, type Digest, type Shelved, type TimedEntry } from "./digest.ts";
import { cardFacets, infoVolume, timeFacets } from "./info.ts";
import { isMetricNews } from "./metrics.ts";

// MARK: 一件到点的事

/** 桌面上一件有时间的事：可以来自提醒、日程，也可以来自一张事卡。 */
export interface DeskEvent {
  /** 对话流里那一条的 id，或者提醒的 id。 */
  id: string;
  tone: Tone;
  /** 色场上的大字和眉上的哪天按它写（界面层的 faceText）。来自提醒、日程的，按钟点拼一个。 */
  core: EventCore;
  /** 来自提醒、日程的全天的事：大字写「全天」，不写几号。 */
  allDayEntry: boolean;
  title: string;
  /** 地点、一句说明：方块上不写，宽的那块写在标题下面一行；拿起来时在下一步里也写。 */
  detail?: string;
  /** 这件事的时刻；没有时刻的排在最后。 */
  date: Date;
  /** 顶行小字是「今天」（今天、六点以前）：一期里今天的事只写钟点。 */
  saysToday: boolean;
  /** 挑物件用的字：和对话里那张卡同一个挑法（标题加详情），两边立的是同一件物件。 */
  hint: string;
  /** 来自事卡时点开看整张卡。 */
  card?: Card;
  /** 对话流里那一条（来自卡时），收起、点开都按它。 */
  itemId?: string;
}

const FAR_FUTURE = new Date(8_640_000_000_000_000);

/** 和 dayWord 同一个分法：今天、六点以前（六点以后是「今晚」）。 */
function isDaytimeToday(date: Date, zone: string | undefined, now: Date): boolean {
  const day = zonedParts(date, zone);
  const today = zonedParts(now, zone);
  return day.year === today.year && day.month === today.month && day.day === today.day && day.hour < 18;
}

export function eventFromEntry(entry: TimedEntry, now: Date): DeskEvent {
  const tone = guessTone(entry.title);
  return {
    id: entry.id,
    tone,
    core: { tone, time: { kind: "clock", date: entry.at }, allDay: entry.allDay, isTicket: false, date: entry.at },
    allDayEntry: entry.allDay,
    title: entry.title,
    ...(entry.detail ? { detail: entry.detail } : {}),
    date: entry.at,
    saysToday: isDaytimeToday(entry.at, undefined, now),
    hint: entry.title,
  };
}

/** 一张卡是不是到点的事（日程、钟、取件码、日历贴纸）；不是就是 null。 */
export function eventFromShelf(shelf: Shelved, now: Date): DeskEvent | null {
  const core = eventCore(shelf.card);
  if (!core) return null;
  const card = shelf.card;
  return {
    id: shelf.id,
    tone: core.tone,
    core,
    allDayEntry: false,
    title: card.title,
    ...(card.detail ? { detail: card.detail } : {}),
    date: core.date ?? card.at ?? FAR_FUTURE,
    saysToday: !core.isTicket && core.date !== undefined && isDaytimeToday(core.date, core.zone, now),
    hint: card.title + (card.detail ?? ""),
    card,
    itemId: shelf.id,
  };
}

/** 说明：和标题一样就不放。 */
export function eventSupport(event: DeskEvent): string | undefined {
  const detail = event.detail;
  return detail && detail !== event.title ? detail : undefined;
}

/** 顶行小字：标题里已经说了（老的卡、没改好的卡），就不再写这一行，宁可少一行也不说两遍。 */
export function eyebrowUnlessSaid(event: DeskEvent, text: string): string | undefined {
  return event.title.toLowerCase().includes(text.toLowerCase()) ? undefined : text;
}

/** 今天到点的事按类型分摞：一摞的先后按里面最早那件，一摞里按时间。 */
export function stacksByTone(events: readonly DeskEvent[]): { tone: Tone; events: DeskEvent[] }[] {
  const order: Tone[] = [];
  const byTone = new Map<Tone, DeskEvent[]>();
  for (const event of [...events].sort((a, b) => a.date.getTime() - b.date.getTime())) {
    if (!byTone.has(event.tone)) {
      order.push(event.tone);
      byTone.set(event.tone, []);
    }
    byTone.get(event.tone)!.push(event);
  }
  return order.map((tone) => ({ tone, events: byTone.get(tone) ?? [] }));
}

/** 一屏的贴纸配额：按摆放顺序发，发完三件就不再给。卡上配了物件就用它（Sofy 按这件事挑的），没配才按名字猜。 */
export function stickerNames(events: readonly DeskEvent[]): Map<string, string> {
  const names = new Map<string, string>();
  let left = 3;
  for (const event of events) {
    if (left === 0) break;
    const name = event.card?.object?.name ?? guessObject(event.hint);
    if (!name) continue;
    if (!names.has(event.id)) names.set(event.id, name);
    left -= 1;
  }
  return names;
}

// MARK: 拿起来

/**
 * 点一摞最前面那张能不能拿起来：拿起来要有新东西。
 * 宽的那块已经写了说明（faceShowsDetail），说明不再算「更多」。
 */
export function liftHasMore(event: DeskEvent, faceShowsDetail: boolean): boolean {
  if (event.card) return hasMore(event.card, "summary") || event.card.actions.length > 0 || (!faceShowsDetail && (event.card.detail ?? "") !== "");
  return !faceShowsDetail && (event.detail ?? "") !== "";
}

/** 拿起来以后底下那块写的：卡面之外的块。方块的卡面不写说明，那时把说明补在最前面；宽的那块已经写了，就不再补。 */
export function liftBlocks(event: DeskEvent, faceShowsDetail: boolean, labels: FoldLabels): Block[] {
  const card = event.card;
  if (!card) return faceShowsDetail || !event.detail ? [] : [{ type: "text", text: event.detail }];
  const blocks = extraBlocks(card, "summary", labels);
  const detail = card.detail;
  if (!faceShowsDetail && detail && !blocks.some((block) => block.type === "text" && block.text === detail)) blocks.unshift({ type: "text", text: detail });
  return blocks;
}

// MARK: 一期

/** 现在该看的那一期：最新的一期，不超过 20 小时（昨晚那期到今早新的一期编好之前还算数）。 */
export function currentEdition(editions: readonly EditionView[], now: Date): EditionView | undefined {
  const latest = editions[0];
  if (!latest) return undefined;
  const published = Date.parse(latest.publishedAt);
  return Number.isNaN(published) || now.getTime() - published >= 20 * 3_600_000 ? undefined : latest;
}

/** 一期里一张卡顶行的灰字：编好以后刚写上的、编好以后又更新过的、Sofy 照他的兴趣找来的。 */
export type EditionNote = "justNow" | "updated" | "picked";

export interface EditionEntry {
  shelf: Shelved;
  note?: EditionNote;
  /** 到点的事画成事卡，和下面今天的安排一个样子。 */
  event: DeskEvent | null;
  /** 哪一类：事卡按它的类型色，其余按内容猜。 */
  tone: Tone;
  /** 压在右上角的黏土物件：Sofy 配了就用它，没配按名字猜。 */
  object?: string;
}

function entryOf(shelf: Shelved, note: EditionNote | undefined, now: Date): EditionEntry {
  const event = eventFromShelf(shelf, now);
  const words = shelf.card.title + (shelf.card.detail ?? "");
  const object = shelf.card.object?.name ?? guessObject(words) ?? undefined;
  return { shelf, ...(note ? { note } : {}), event, tone: event?.tone ?? guessTone(words), ...(object ? { object } : {}) };
}

/** 这一期里的卡：编好以后才写上的排最前（「刚刚」），然后按编的顺序；收掉了的就不在了。 */
export function editionEntries(edition: EditionView, digest: Digest, now: Date): EditionEntry[] {
  const cards = digest.shelved.filter((shelf) => !isGoal(shelf.card));
  const byKey = new Map<string, Shelved>();
  for (const shelf of cards) if (shelf.card.key && !byKey.has(shelf.card.key)) byKey.set(shelf.card.key, shelf);
  const keys = new Set(edition.items.map((item) => item.key));
  const published = Date.parse(edition.publishedAt);
  const fresh = cards
    .filter((shelf) => !keys.has(shelf.card.key ?? "") && (shelf.card.updatedAt?.getTime() ?? 0) > published)
    .sort((a, b) => b.order - a.order)
    .map((shelf) => entryOf(shelf, "justNow", now));
  const picked = edition.items.flatMap((item) => {
    const shelf = byKey.get(item.key);
    if (!shelf) return [];
    const updated = (shelf.card.updatedAt?.getTime() ?? 0) - published > 60_000;
    return [entryOf(shelf, updated ? "updated" : item.pick ? "picked" : undefined, now)];
  });
  return [...fresh, ...picked];
}

// MARK: 之后

/** 明天以后的一件事：左边写哪天（明天写上钟点），右边事情。日子由界面层按语言写。 */
export interface AheadRow {
  at: Date;
  /** 只有日子没有钟点（全天的事、带日子的卡）。 */
  allDay: boolean;
  tomorrow: boolean;
  title: string;
}

function entryRow(entry: TimedEntry, now: Date): AheadRow {
  return { at: entry.at, allDay: entry.allDay, tomorrow: isTomorrow(entry.at, now), title: entry.title };
}

function cardRow(shelf: Shelved, now: Date): AheadRow {
  const at = cardDay(shelf.card) ?? FAR_FUTURE;
  return { at, allDay: true, tomorrow: isTomorrow(at, now), title: shelf.card.title };
}

const byTime = (a: AheadRow, b: AheadRow) => a.at.getTime() - b.at.getTime();

/** 明天以后的事，按时间先后：提醒、日程和带日子的卡。 */
export function aheadRows(digest: Digest, cards: readonly Shelved[], now: Date): AheadRow[] {
  return [...tomorrowEntries(digest, now), ...laterEntries(digest, now)].map((entry) => entryRow(entry, now)).concat(cards.map((shelf) => cardRow(shelf, now))).sort(byTime);
}

/** 「之后的安排」那一页：明天的提醒和日程、明天的卡，再往后的一行一件。 */
export function aheadPage(digest: Digest, cards: readonly Shelved[], now: Date): { tomorrow: TimedEntry[]; tomorrowCards: Shelved[]; later: AheadRow[] } {
  const isTomorrowCard = (shelf: Shelved) => {
    const day = cardDay(shelf.card);
    return day !== undefined && isTomorrow(day, now);
  };
  const tomorrowCards = cards.filter(isTomorrowCard);
  const later = laterEntries(digest, now)
    .map((entry) => entryRow(entry, now))
    .concat(cards.filter((shelf) => !isTomorrowCard(shelf)).map((shelf) => cardRow(shelf, now)))
    .sort(byTime);
  return { tomorrow: tomorrowEntries(digest, now), tomorrowCards, later };
}

// MARK: 整页

/** 近期这一页摆的东西，从上往下。 */
export interface NowPlan {
  edition?: EditionView;
  /** 这一期里的卡（有一期时）。 */
  entries: EditionEntry[];
  /** 今天到点的事，按类型叠成一摞一摞。 */
  stacks: { tone: Tone; events: DeskEvent[] }[];
  /** 摞里每件事压的物件（一屏最多三件）。 */
  objects: Map<string, string>;
  /** 这一屏唯一的色场落在哪件到点的事上；没有就是封面。 */
  loudId?: string;
  /** 「今天」里冒一行的数：越过了他定的线，或者今天走到了终点。 */
  metrics: TrackedMetricView[];
  /** 长期计划约好的下一步落在今天。 */
  goalSteps: Shelved[];
  /** Sofy 今天递来的、不是到点的事的卡。 */
  plainCards: Shelved[];
  /** 「这几天」：两周内就结束的计划，三天以内的长成一块，其余一行。 */
  soonNear: Shelved[];
  soonFar: Shelved[];
  /** 明天以后的事（最后一行「之后还有 N 件」）和带日子的卡（那一页用）。 */
  ahead: AheadRow[];
  aheadCards: Shelved[];
  /** 之前几期，新的在上（有一期时）。 */
  past: EditionView[];
  /** 什么都没有：摆空态。 */
  empty: boolean;
}

/**
 * 近期：他这会儿打开 App，Sofy 觉得他需要知道的。有一期就按一期摆，Sofy 挑的卡由它排，下面只剩今天的提醒和日程、这几天、之后；
 * 没有一期时，今天的卡自己排：到点的事叠成一摞一摞，其余一行一件。
 */
export function planNow(digest: Digest, editions: readonly EditionView[], metrics: readonly TrackedMetricView[], now: Date): NowPlan {
  const edition = currentEdition(editions, now);
  const cards = edition
    ? []
    : digest.shelved.filter((shelf) => !isGoal(shelf.card)).sort((a, b) => a.rank - b.rank || b.order - a.order);
  const goals = digest.shelved.filter((shelf) => isGoal(shelf.card)).sort((a, b) => b.order - a.order);
  const soonGoals = goals.filter((shelf) => endsSoon(shelf.card));
  const goalSteps = goals
    .filter((shelf) => !endsSoon(shelf.card) && shelf.card.remind !== undefined && isToday(shelf.card.remind.at, now))
    .sort((a, b) => a.card.remind!.at.getTime() - b.card.remind!.at.getTime());
  const todayCards = cards.filter((shelf) => !isAhead(shelf.card, now));
  const aheadCards = cards.filter((shelf) => isAhead(shelf.card, now));
  const todayEvents = [
    ...todayEntries(digest, now).map((entry) => eventFromEntry(entry, now)),
    ...todayCards.flatMap((shelf) => eventFromShelf(shelf, now) ?? []),
  ].sort((a, b) => a.date.getTime() - b.date.getTime());
  const stacks = stacksByTone(todayEvents);
  const objects = stickerNames(stacks.flatMap((stack) => stack.events));
  const plainCards = todayCards.filter((shelf) => eventCore(shelf.card) === null);
  const entries = edition ? editionEntries(edition, digest, now) : [];
  // 最前面那件几小时内就到，才是色场（音量看离现在多近，不是排第一就大声）。一屏只有这一处大声。
  // 有一期时，这一期里到点的事也一起挑：最早的那件够近就是色场，都不够近，色场就是这一期的封面。
  const lead = [...entries.flatMap((entry) => entry.event ?? []), ...stacks.flatMap((stack) => stack.events)]
    .filter((event) => event.date > now)
    .sort((a, b) => a.date.getTime() - b.date.getTime())[0];
  const loudId = lead && infoVolume(timeFacets(lead.date), now) === "loud" ? lead.id : undefined;
  const news = metrics.filter((metric) => isMetricNews(metric, now));
  const soonNear = soonGoals.filter((shelf) => infoVolume(cardFacets(shelf.card), now) === "tile");
  const soonFar = soonGoals.filter((shelf) => !soonNear.includes(shelf));
  const empty = !edition && stacks.length === 0 && news.length === 0 && goalSteps.length === 0 && plainCards.length === 0 && soonGoals.length === 0;
  return {
    ...(edition ? { edition } : {}),
    entries,
    stacks,
    objects,
    ...(loudId ? { loudId } : {}),
    metrics: news,
    goalSteps,
    plainCards,
    soonNear,
    soonFar,
    ahead: aheadRows(digest, aheadCards, now),
    aheadCards,
    past: edition ? editions.filter((other) => other.id !== edition.id) : [],
    empty,
  };
}

// MARK: 在追的事（这几天的 2×1）

/** 在追的事的 2×1 右边：还剩几天（老的卡从详情里的中文「还有 45 天」读），下面一行节奏。 */
export function goalDaysLeft(card: Card): number | undefined {
  const days = goalOf(card)?.daysLeft;
  if (days !== undefined) return days;
  const match = card.detail ? /还有\s*(\d+)\s*天/.exec(card.detail) : null;
  return match ? Number(match[1]) : undefined;
}

/** 天数拿出来当主角以后，下面那一行（「一三五晚上半小时」）。老的卡把截止日、还有几天也写进了详情，拿掉这两段只留节奏。 */
export function goalNote(card: Card): string | undefined {
  const detail = card.detail;
  if (!detail) return undefined;
  if (goalOf(card)?.daysLeft !== undefined) return detail;
  const rest = detail
    .split(/[，,。]/)
    .map((part) => part.trim())
    .filter((part) => part && !part.includes("还有") && !part.includes("月"));
  return rest.length > 0 ? rest.join("，") : undefined;
}

/** 没约时间的下一步：Sofy 在 when 里写「下一步」。 */
export function isUntimedNext(when: string): boolean {
  return when === "下一步" || when === "Next";
}
