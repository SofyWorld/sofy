import type { FeedBody } from "@sofy/protocol";
import { localDay } from "@sofy/memory";
import { zonedDateToDate } from "../../platform/time.ts";

/**
 * 主控台（近期、理好的）上的卡怎么活、怎么收
 * 规则都在这里，服务端说了算，App 只认 keepUntil：
 * - 一件事一张卡：每张放上主控台的卡都有 key；没给 key、或者给了个新 key 但标题和一张还开着的卡说的是同一件事，就更新那张。
 * - 点卡上的按钮，接着办的还是那张卡（见 sofy-agent 的 fromCard）。
 * - 自己收：有时间的事过了它说到的最后一天就收；没时间的 7 天没动静就收（理好的资料 30 天）；步骤全勾完的，当天收。
 */

export type Card = Extract<FeedBody, { type: "card" }>;

/** 近期里没有时间的卡，多久没更新就收起来。 */
export const NOW_STALE_DAYS = 7;
/**
 * 一张卡讲的是哪两方：卡面原料里的两方（face.sides），或者排好的积木里的两方（对阵、比分、A 和 B 比）。
 * 两边都有名字才算认得出，名字排好序连起来；只是提到几家公司的卡不算（宁可多一张，不错并两件事）。两张卡讲的是同一组东西，新的出来旧的就下去：同一件事有了新消息，旧的预告、
 * 旧结论不再并排摆着。认不出是 undefined，照旧按 key 去重。
 */
export function thingSignature(card: Card): string | undefined {
  const face = card.face as { sides?: { a?: { name?: unknown }; b?: { name?: unknown } } } | undefined;
  const layout = (card.compose as { layout?: { blocks?: Record<string, unknown>[] } } | undefined)?.layout;
  const block = (layout?.blocks ?? []).find((item) => item.type === "faceoff" || item.type === "score") as { a?: { name?: unknown }; b?: { name?: unknown } } | undefined;
  const sides = face?.sides ?? block;
  const names = new Set([sides?.a?.name, sides?.b?.name].flatMap((name) => (typeof name === "string" && name.trim() ? [name.trim().toLowerCase()] : [])));
  return names.size >= 2 ? [...names].sort().join("|") : undefined;
}
/** 理好的资料，多久没更新就收起来。 */
export const MADE_STALE_DAYS = 30;
const DAY_MS = 86_400_000;

/** 在追的事的卡由 track_goal 管，不走这里的自动收起。 */
export function isGoalCard(card: Card): boolean {
  return card.key?.startsWith("goal-") ?? false;
}

/** 那一天（他的本地日期）结束的时刻。 */
export function endOfLocalDay(at: Date, timezone: string): Date {
  const day = localDay(at, timezone);
  const start = zonedDateToDate(day, timezone);
  return start ? new Date(start.getTime() + DAY_MS) : new Date(at.getTime() + DAY_MS);
}

/** 卡上说到的最晚那一天：at 和日历贴纸里靠后的那个。都没有就是 undefined。 */
function lastDayOf(card: Card, timezone: string): Date | undefined {
  const days = [card.at ? new Date(card.at) : undefined, card.sticker?.kind === "calendar" ? zonedDateToDate(card.sticker.date, timezone) ?? undefined : undefined]
    .filter((day): day is Date => day !== undefined && Number.isFinite(day.getTime()));
  return days.length ? new Date(Math.max(...days.map((day) => day.getTime()))) : undefined;
}

/** 近期只管两周以内的事。 */
export const NOW_HORIZON_DAYS = 14;

/**
 * 一张"一段日子"的总览卡：卡的头一天（at）和它说到的最后一天不是同一天，而且要么列了一串日子（三行以上），
 * 要么要过两周以上才结束。赛程、课表、一段行程的安排表都是这种，它是理好的资料，不是近期里的一件事。
 * 「世界赛剩下的关键日子」放在近期，成了大块的「今天」，下面还有一行同一件事的决赛提醒。
 * 真要他留意的那一天另有提醒或日程，在近期里按那天出现。
 */
export function isSpanOverview(card: Card, now: Date, timezone: string): boolean {
  if (card.event || !card.at) return false;
  const firstDay = new Date(card.at);
  const lastDay = lastDayOf(card, timezone);
  if (!lastDay || localDay(firstDay, timezone) === localDay(lastDay, timezone)) return false;
  const listsDays = (card.blocks ?? []).some((block) => block.type === "rows" && block.rows.length >= 3);
  return listsDays || lastDay.getTime() > now.getTime() + NOW_HORIZON_DAYS * DAY_MS;
}

/** 放上主控台前定它在哪一页：一段日子的总览从近期挪到理好的资料（长期里「资料」）。 */
export function placeOnShelf(card: Card, now: Date, timezone: string): Card {
  if (card.shelf === "now" && !isGoalCard(card) && isSpanOverview(card, now, timezone)) return { ...card, shelf: "tools" };
  return card;
}

/** 步骤块全部勾完了：这件事办完了。 */
function allStepsDone(card: Card): boolean {
  const steps = (card.blocks ?? []).filter((block) => block.type === "steps");
  return steps.length > 0 && steps.every((block) => block.type === "steps" && block.items.every((item) => item.done === true));
}

/**
 * 放在主控台的卡该留到什么时候。updatedAt 是这次更新的时刻（旧卡没有就用它进对话流的时刻）。
 * explicit 是模型这次明说的 keepUntil，有就照它。
 */
export function shelfKeepUntil(card: Card, updatedAt: Date, now: Date, timezone: string, explicit?: string): string | undefined {
  if (!card.shelf || card.shelf === "memory" || isGoalCard(card)) return explicit ?? card.keepUntil;
  if (explicit) return explicit;
  if (allStepsDone(card)) return new Date(Math.max(endOfLocalDay(now, timezone).getTime(), now.getTime() + 3_600_000)).toISOString();
  // 日程过了结束时间 App 自己会收，这里只管没日程的卡。
  if (card.event) return card.keepUntil;
  // 有时间的卡留到它说到的最后一天：赛程、行程这种跨好几天的事，at 是头一天，日历贴纸常是最后那天
  const lastDay = lastDayOf(card, timezone);
  if (lastDay) return endOfLocalDay(lastDay, timezone).toISOString();
  const days = card.shelf === "tools" ? MADE_STALE_DAYS : NOW_STALE_DAYS;
  return new Date(updatedAt.getTime() + days * DAY_MS).toISOString();
}

/** 标题去掉标点空白、统一大小写，用来比是不是同一件事。 */
function normalize(title: string): string {
  return title.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");
}

function bigrams(text: string): Map<string, number> {
  const grams = new Map<string, number>();
  const chars = [...text];
  for (let index = 0; index < chars.length - 1; index++) {
    const gram = chars[index]! + chars[index + 1]!;
    grams.set(gram, (grams.get(gram) ?? 0) + 1);
  }
  return grams;
}

/**
 * 两个标题说的是不是同一件事：一样、一个包含另一个（够长），或者字面上大半相同（二元组 Dice 系数）。
 * 宁可漏判（多一张卡）也不错判（把两件事并成一张），所以门槛定得偏高。
 */
export function sameTopic(a: string, b: string): boolean {
  const left = normalize(a);
  const right = normalize(b);
  if (!left || !right) return false;
  if (left === right) return true;
  const shorter = left.length <= right.length ? left : right;
  const longer = shorter === left ? right : left;
  if ([...shorter].length >= 4 && longer.includes(shorter)) return true;
  const leftGrams = bigrams(left);
  const rightGrams = bigrams(right);
  let overlap = 0;
  let total = 0;
  for (const count of leftGrams.values()) total += count;
  for (const count of rightGrams.values()) total += count;
  for (const [gram, count] of leftGrams) overlap += Math.min(count, rightGrams.get(gram) ?? 0);
  return total > 0 && (2 * overlap) / total >= 0.6;
}

/** 新卡的 key：没给的时候系统起一个，好让模型以后能更新、撤掉它。 */
export function generatedKey(): string {
  return `c-${crypto.randomUUID().slice(0, 8)}`;
}
