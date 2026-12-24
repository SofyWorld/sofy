import type { CardEvent } from "@sofy/protocol";
import { defineMigrations } from "@sofy/sql";
import { isSameLocalDay } from "../../platform/time.ts";

/**
 * 手机没连着时要写进、要从他手机日历里删掉的日程：他只开着电脑（网页版、电脑版），
 * 或者 Sofy 在后台改在追的事时一台设备都没连着。先记下，手机上的 Sofy 连上时补上（见 SofyAgent.replayCalendar）。
 * 要写的那条记着写成以后挂回哪里：哪张日程卡、哪件在追的事（这件事本身的时间，还是约好的下一次）。
 * 同一处只留最新的一条：他在电脑上把面试改了两次时间，手机上只写最后那次。补之前再看一眼还要不要
 * （卡撤了、事结束了、时间改了或者已经过了就不补）。
 */

type Sql = <T = Record<string, string | number | null>>(strings: TemplateStringsArray, ...values: (string | number | boolean | null)[]) => T[];

/** 写成以后挂回哪里。 */
export type CalendarOwner = { kind: "card"; key: string } | { kind: "goal"; id: string; field: "deadlineEventId" | "sessionEventId" };

export type CalendarChange =
  | { write: CardEvent; alarm?: boolean; owner: CalendarOwner }
  /** 以前写进去的那条（eventId 是手机给的标识）。 */
  | { remove: string };

export interface PendingCalendarChange {
  id: number;
  change: CalendarChange;
  /** 试过几次（手机连上了，但那边没回音）。 */
  tries: number;
  at: string;
}

export const CALENDAR_QUEUE_RULES = {
  /** 手机连上了还是没做成（一直没回音），试这么多次就不再试。 */
  maxTries: 3,
  /** 删的那几条最多留这么久：他这么久都没开手机上的 Sofy，多半也不用了。 */
  keepRemovalsDays: 30,
} as const;

const DAY_MS = 86_400_000;

/** 手机没连着时记下、等它连上再写进日历的改动。 */
export const CALENDAR_QUEUE_MIGRATIONS = defineMigrations("calendar_queue", [
  {
    id: 0,
    name: "老表登记（原来在构造函数里建）",
    up(sql) {
      // slot：同一处只留一条（写的是挂回哪里，删的是那条日程）。
      sql`CREATE TABLE IF NOT EXISTS calendar_pending (id INTEGER PRIMARY KEY AUTOINCREMENT, slot TEXT NOT NULL UNIQUE, data TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL)`;
    },
  },
]);

export class CalendarQueue {
  #sql: Sql;

  /** 表由 CALENDAR_QUEUE_MIGRATIONS 建。 */
  constructor(sql: Sql) {
    this.#sql = sql;
  }

  /** 记下一条；同一处已经有一条在等，换成这条。 */
  add(change: CalendarChange, now: Date) {
    const slot = slotOf(change);
    this.#sql`DELETE FROM calendar_pending WHERE slot = ${slot}`;
    this.#sql`INSERT INTO calendar_pending (slot, data, at) VALUES (${slot}, ${JSON.stringify(change)}, ${now.toISOString()})`;
  }

  /** 先记下的先补。 */
  list(): PendingCalendarChange[] {
    return this.#sql<{ id: number; data: string; tries: number; at: string }>`SELECT id, data, tries, at FROM calendar_pending ORDER BY id`.map((row) => ({
      id: row.id,
      change: JSON.parse(row.data) as CalendarChange,
      tries: row.tries,
      at: row.at,
    }));
  }

  drop(id: number) {
    this.#sql`DELETE FROM calendar_pending WHERE id = ${id}`;
  }

  /** 等着补写的那条改挂到另一处（日程卡并进了在追的事）。from 那里没有在等的，返回 false。 */
  move(from: CalendarOwner, to: CalendarOwner): boolean {
    const row = this.#sql<{ id: number; data: string }>`SELECT id, data FROM calendar_pending WHERE slot = ${ownerSlot(from)}`[0];
    if (!row) return false;
    const change = JSON.parse(row.data) as CalendarChange;
    if ("remove" in change) return false;
    this.#sql`DELETE FROM calendar_pending WHERE slot = ${ownerSlot(to)}`;
    this.#sql`UPDATE calendar_pending SET slot = ${ownerSlot(to)}, data = ${JSON.stringify({ ...change, owner: to })} WHERE id = ${row.id}`;
    return true;
  }

  /** 这次又没做成：记一次，试够了就不再试。 */
  failed(entry: PendingCalendarChange) {
    if (entry.tries + 1 >= CALENDAR_QUEUE_RULES.maxTries) this.drop(entry.id);
    else this.#sql`UPDATE calendar_pending SET tries = tries + 1 WHERE id = ${entry.id}`;
  }

  get size(): number {
    return this.#sql<{ count: number }>`SELECT COUNT(*) AS count FROM calendar_pending`[0]?.count ?? 0;
  }
}

function slotOf(change: CalendarChange): string {
  return "remove" in change ? `remove:${change.remove}` : ownerSlot(change.owner);
}

function ownerSlot(owner: CalendarOwner): string {
  return owner.kind === "card" ? `card:${owner.key}` : `goal:${owner.id}:${owner.field}`;
}

/** 这条现在补还来得及：有时刻的还没开始，全天的那天还没过完；删的不太旧。 */
export function stillInTime(entry: PendingCalendarChange, now: Date, timezone: string): boolean {
  const { change } = entry;
  if ("remove" in change) return now.getTime() - Date.parse(entry.at) <= CALENDAR_QUEUE_RULES.keepRemovalsDays * DAY_MS;
  const event = change.write;
  if (!event.allDay) return Date.parse(event.start) > now.getTime();
  const end = new Date(event.end);
  return end > now || isSameLocalDay(end, now, timezone);
}
