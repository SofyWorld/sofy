/**
 * 主控台用的数据，都从对话流和提醒里算出来（照 iPhone ModulesView.swift 的 Digest）。
 * 卡片按 key 只留最新的一张，过了 keepUntil 的不摆；近期架上的日程和后端的提醒并成一串有钟点的事。
 * 日子按这台设备的时区算（和 iPhone 的 Calendar.current 一样）。
 */
import type { FeedItem, ReminderView } from "@sofy/protocol";
import { eventCore } from "../cards/event.ts";
import { readCard, wireDate, type Card, type Goal } from "../cards/model.ts";

/** 有确切时间的一件事：提醒，或者卡片上的日程。 */
export interface TimedEntry {
  id: string;
  at: Date;
  allDay: boolean;
  title: string;
  detail?: string;
}

/** 放在主控台的一张卡，id 是对话流里那一条的 id。 */
export interface Shelved {
  id: string;
  card: Card;
  /** 在对话流里的位置，越大越新。 */
  order: number;
  /** 重要程度，1 最要紧，没写当 2。 */
  rank: number;
}

export interface Digest {
  /** 还没过去的提醒和日程，按时间先后。 */
  upcoming: TimedEntry[];
  /** 近期架上的卡（不含日程，日程并进 upcoming），没过期的。 */
  shelved: Shelved[];
  /** Sofy 理好的资料（架在 tools 的卡），最新的在前。 */
  made: Shelved[];
}

const minute = (date: Date) => Math.floor(date.getTime() / 60_000);

export function buildDigest(items: readonly FeedItem[], reminders: readonly ReminderView[], now: Date): Digest {
  const upcoming: TimedEntry[] = [];
  const shelved: Shelved[] = [];
  const made: Shelved[] = [];
  const seen = new Set<string>();
  for (let index = items.length - 1; index >= 0; index--) {
    const item = items[index]!;
    const body = item.body;
    if (body.type !== "card") continue;
    // 同一个 key 只留最新的一张。
    if (body.key) {
      if (seen.has(body.key)) continue;
      seen.add(body.key);
    }
    const until = wireDate(body.keepUntil);
    if (until && until <= now) continue;
    if (body.shelf === "now") {
      const card = readCard(body);
      if (card.event) {
        const { start, end, allDay, title, location } = card.event;
        if (end > now || (allDay && isSameDay(start, now))) {
          upcoming.push({ id: item.id, at: start, allDay, title, ...(location ? { detail: location } : {}) });
        }
      } else {
        shelved.push({ id: item.id, card, order: index, rank: body.rank ?? 2 });
      }
    } else if (body.shelf === "tools") {
      made.push({ id: item.id, card: readCard(body), order: index, rank: body.rank ?? 2 });
    }
  }
  // 同一件事只摆一次：一张卡已经带着这个钟点（日程、约好的下一次），后端同一分钟的提醒就不再单独摆一块
  const cardTimes = [...upcoming.map((entry) => entry.at), ...shelved.flatMap((shelf) => shelf.card.remind?.at ?? shelf.card.at ?? [])];
  const taken = new Set(cardTimes.map(minute));
  for (const reminder of reminders) {
    const at = wireDate(reminder.at);
    if (!at || at <= now || taken.has(minute(at))) continue;
    upcoming.push({ id: reminder.id, at, allDay: false, title: reminder.text, ...(reminder.repeat ? { detail: reminder.repeat } : {}) });
  }
  upcoming.sort((a, b) => a.at.getTime() - b.at.getTime());
  return { upcoming, shelved, made };
}

// MARK: 日子

function dayStart(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** 两个时刻在这台设备上差几个日历日（明天是 1，昨天是 -1）。 */
export function daysBetween(from: Date, to: Date): number {
  return Math.round((dayStart(to) - dayStart(from)) / 86_400_000);
}

export function isSameDay(a: Date, b: Date): boolean {
  return daysBetween(a, b) === 0;
}

export function isToday(date: Date, now: Date): boolean {
  return daysBetween(now, date) === 0;
}

export function isTomorrow(date: Date, now: Date): boolean {
  return daysBetween(now, date) === 1;
}

export function isYesterday(date: Date, now: Date): boolean {
  return daysBetween(now, date) === -1;
}

export function todayEntries(digest: Digest, now: Date): TimedEntry[] {
  return digest.upcoming.filter((entry) => isToday(entry.at, now));
}

export function tomorrowEntries(digest: Digest, now: Date): TimedEntry[] {
  return digest.upcoming.filter((entry) => isTomorrow(entry.at, now));
}

/** 明天以后的。 */
export function laterEntries(digest: Digest, now: Date): TimedEntry[] {
  return digest.upcoming.filter((entry) => daysBetween(now, entry.at) > 1);
}

// MARK: 卡

/** 在追的事（track_goal 管的那张卡）。 */
export function isGoal(card: Card): boolean {
  return card.key?.startsWith("goal-") ?? false;
}

/** 卡上的计划块。 */
export function goalOf(card: Card): Goal | undefined {
  for (const block of card.blocks) if (block.type === "goal") return block.goal;
  return undefined;
}

/** 两周内就结束的计划：一场面试、一次考试前几天，算近期的事，不进长期。 */
export function endsSoon(card: Card): boolean {
  const days = goalOf(card)?.daysLeft;
  return days !== undefined && days <= 14;
}

/** 替谁在追（孩子、父母）：计划块上的 who，他自己的事没有。 */
export function whoOf(card: Card): string | undefined {
  return goalOf(card)?.who || undefined;
}

/** 这张卡落在哪天：是事卡就是大字写的那天（日程、提醒、日历贴纸），不然是 at。 */
export function cardDay(card: Card): Date | undefined {
  return eventCore(card)?.date ?? card.at;
}

/** 卡上的日子在明天或更晚。日子和事卡大字写的是同一天，不各算各的。 */
export function isAhead(card: Card, now: Date): boolean {
  const day = cardDay(card);
  return day !== undefined && !isToday(day, now) && day > now;
}
