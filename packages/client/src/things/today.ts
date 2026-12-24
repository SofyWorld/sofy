import type { CardBody, FeedItem, ReminderView } from "@sofy/protocol";
import { thingFromCard, thingFromReminder, type ThingCard } from "./card.ts";
import { computeFace, type ThingFace } from "./face.ts";
import { balanceGrounds, composeLayout, sameDay, separateGrounds, type ThingGround } from "./ground.ts";
import { arr, obj, str } from "./json.ts";

/**
 * 今天摆哪几张、什么顺序（照 iPhone SofyCore 的 TodayPicker，纯规则）：
 * - 卡：放在主控台「今天」那一格的（shelf 是 now），没过期，同一个 key 只留最新一张；日程、到点、更新时间有一样落在今天才算今天的。
 *   没置顶的过了今天就不摆了。
 * - 提醒：一次性的、今天到点的也摆进来；重复的提醒是某件事每天那一步，不单独摆。卡上已经带着同一分钟的钟点，就不再单摆一张。
 * - 一件事一天只摆一张：在追的事的卡（goal-<id>）和它的周小结（week-<id>）是同一件事，留在追的那张；同一对的对阵、比分算一件事。
 * - 顺序：置顶的在最前（后置顶的在前），再按钟点先后，没钟点的新的在前。
 * 套不进五层的（标题是空的）不摆。
 */

interface Picked {
  card: ThingCard;
  at?: Date;
  order: number;
}

function minute(date: Date): number {
  return Math.floor(date.getTime() / 60_000);
}

function parse(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** 卡上的两方（排好的积木里 faceoff / score 的 a、b），名字排好序连起来；不是两方的卡是 undefined。 */
export function matchPair(card: CardBody): string | undefined {
  const blocks = arr(composeLayout(card)?.blocks) ?? [];
  const block = blocks.map(obj).find((candidate) => candidate && ["faceoff", "score"].includes(str(candidate.type) ?? ""));
  const names = [obj(block?.a)?.name, obj(block?.b)?.name].flatMap((name) => (typeof name === "string" && name.trim() ? [name.trim().toLowerCase()] : []));
  return names.length === 2 ? names.sort().join("|") : undefined;
}

/** 卡是哪件事：在追的事和它的小结按 goal 的 id 认，别的卡各是各的。 */
export function thingKey(card: ThingCard): string {
  if (card.source.kind !== "card") return card.id;
  const wire = card.source.card;
  const pair = matchPair(wire);
  if (pair) return `match:${pair}`;
  const key = wire.key;
  if (!key) return card.id;
  for (const prefix of ["goal-", "week-"]) if (key.startsWith(prefix)) return `goal:${key.slice(prefix.length)}`;
  return card.id;
}

function onePerThing(picked: Picked[]): Picked[] {
  const rank = (entry: Picked): [number, number, number] => [
    entry.card.pinned ? 1 : 0,
    entry.card.source.kind === "card" && entry.card.source.card.key?.startsWith("goal-") ? 1 : 0,
    entry.order,
  ];
  const better = (a: [number, number, number], b: [number, number, number]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  const best = new Map<string, Picked>();
  for (const entry of picked) {
    const key = thingKey(entry.card);
    const kept = best.get(key);
    if (kept && better(rank(kept), rank(entry)) >= 0) continue;
    best.set(key, entry);
  }
  const kept = new Set([...best.values()].map((entry) => entry.card.id));
  return picked.filter((entry) => kept.has(entry.card.id));
}

function ordered(feed: readonly FeedItem[], reminders: readonly ReminderView[], pins: readonly string[], now: Date): ThingCard[] {
  const pinned = new Set(pins);
  const seenKeys = new Set<string>();
  let picked: Picked[] = [];
  for (let order = feed.length - 1; order >= 0; order--) {
    const item = feed[order]!;
    if (item.body.type !== "card") continue;
    const card = item.body;
    if (card.shelf !== "now") continue;
    if (card.key) {
      if (seenKeys.has(card.key)) continue;
      seenKeys.add(card.key);
    }
    const until = parse(card.keepUntil);
    if (until && until <= now) continue;
    const id = `card-${item.id}`;
    const start = parse(card.event?.start);
    const end = parse(card.event?.end);
    const when = start ?? parse(card.remind?.at) ?? parse(card.at);
    const isToday = [start, parse(card.remind?.at), parse(card.at), parse(card.updatedAt)].some((date) => date !== undefined && sameDay(date, now)) || (start !== undefined && end !== undefined && start <= now && end > now);
    if (!isToday && !pinned.has(id)) continue;
    picked.push({ card: thingFromCard(card, item.id, pinned.has(id), now), ...(when ? { at: when } : {}), order });
  }
  const cardMinutes = new Set(picked.flatMap((entry) => (entry.at ? [minute(entry.at)] : [])));
  for (const reminder of reminders) {
    const at = parse(reminder.at);
    if (reminder.repeat || !at || at <= now || !sameDay(at, now) || cardMinutes.has(minute(at))) continue;
    const id = `reminder-${reminder.id}`;
    picked.push({ card: thingFromReminder(reminder, pinned.has(id), now), at, order: Number.MAX_SAFE_INTEGER });
  }
  picked = onePerThing(picked);
  return picked
    .sort((lhs, rhs) => {
      const left = pins.indexOf(lhs.card.id);
      const right = pins.indexOf(rhs.card.id);
      if (left >= 0 && right >= 0) return left - right;
      if (left >= 0) return -1;
      if (right >= 0) return 1;
      if (lhs.at && rhs.at && lhs.at.getTime() !== rhs.at.getTime()) return lhs.at.getTime() - rhs.at.getTime();
      if (lhs.at && !rhs.at) return -1;
      if (!lhs.at && rhs.at) return 1;
      return rhs.order - lhs.order;
    })
    .map((entry) => entry.card);
}

function drawnGround(face: ThingFace | null | undefined): ThingGround | undefined {
  return face?.ground.kind === "color" ? face.ground.ground : undefined;
}

/** 一屏的底色混排：红最多一张，全一个色时换掉几张；最后按真画出来的底再隔一遍同色。铺照片的卡不参与。 */
export function painted(cards: readonly ThingCard[], now: Date): ThingCard[] {
  const faces = cards.map((card) => computeFace(card, now));
  const photo = faces.map((face) => face !== null && face.ground.kind !== "color");
  const grounds = balanceGrounds(
    cards.map((card) => card.ground),
    photo,
  );
  const balanced = cards.map((card, index) => {
    const ground = grounds[index]!;
    if (ground === card.ground) return { ...card, face: faces[index] ?? null };
    const changed = { ...card, ground };
    return { ...changed, face: computeFace(changed, now) };
  });
  const drawn = balanced.map((card) => drawnGround(card.face));
  const separated = separateGrounds(
    drawn.map((ground) => ground ?? "paper"),
    drawn.map((ground) => ground === undefined),
  );
  return balanced.map((card, index) => {
    const before = drawn[index];
    if (!before || separated[index] === before || !card.face) return card;
    return { ...card, face: { ...card.face, ground: { kind: "color", ground: separated[index]! } } };
  });
}

/** 今天的卡，置顶的在前；套不进五层的不摆。 */
export function todayCards(feed: readonly FeedItem[], reminders: readonly ReminderView[], pins: readonly string[], now: Date): ThingCard[] {
  return painted(ordered(feed, reminders, pins, now), now).filter((card) => card.face);
}

/** 一件在追的事给过的卡（GoalView.cards，新的在前），长期里点开它时挂在「相关」：流里同一个 key 只认最后一张。 */
export function linkedCards(keys: readonly string[], feed: readonly FeedItem[], now: Date): ThingCard[] {
  if (!keys.length) return [];
  const latest = new Map<string, ThingCard>();
  for (let index = feed.length - 1; index >= 0; index--) {
    const item = feed[index]!;
    if (item.body.type !== "card") continue;
    const key = item.body.key;
    if (!key || !keys.includes(key) || latest.has(key)) continue;
    latest.set(key, thingFromCard(item.body, item.id, false, now));
  }
  return painted(
    keys.flatMap((key) => (latest.has(key) ? [latest.get(key)!] : [])),
    now,
  ).filter((card) => card.face);
}
