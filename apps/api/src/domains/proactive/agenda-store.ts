import { defineMigrations } from "@sofy/sql";
import { formatLocalISO } from "../../platform/time.ts";
import type { ShowCardInput } from "../tools/cards.ts";
import { ALARM_MIN_GAP_MS, DAY_MS, PLAN_VERSION, PROACTIVE_RULES, type Sql, type Thread } from "./threads.ts";
import type { ThreadPatch } from "./plan-prompt.ts";

export const AGENDA_KINDS = ["message", "card", "retire", "prep"] as const;
export type AgendaKind = (typeof AGENDA_KINDS)[number];

export interface AgendaItem {
  id: string;
  /** UTC ISO。 */
  at: string;
  /** 过了就不做了（UTC ISO）。 */
  until: string;
  kind: AgendaKind;
  /** message 用：push 到点推送，open 等他下次打开 App 时说。 */
  channel?: "push" | "open";
  why: string;
  thread?: string;
  /** card：要写的卡（show_card 的参数，key 必有）。 */
  card?: ShowCardInput & { key: string };
  /** retire：要收的卡。 */
  key?: string;
  /** prep：上网查什么。 */
  query?: string;
  status: "pending" | "done" | "skipped";
  outcome?: string;
  createdAt: string;
  doneAt?: string;
}

/** 主动：线头、待办、他划掉的、每天想过几次、他点开过的。 */
export const PROACTIVE_MIGRATIONS = defineMigrations("proactive", [
  {
    id: 0,
    name: "老表登记（原来在构造函数里建）",
    up(sql) {
      sql`CREATE TABLE IF NOT EXISTS proactive_thread (id TEXT PRIMARY KEY, status TEXT NOT NULL, updated_at TEXT NOT NULL, data TEXT NOT NULL)`;
      sql`CREATE TABLE IF NOT EXISTS proactive_agenda (id TEXT PRIMARY KEY, at TEXT NOT NULL, status TEXT NOT NULL, data TEXT NOT NULL)`;
      sql`CREATE TABLE IF NOT EXISTS proactive_dismissal (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL, title TEXT NOT NULL, at TEXT NOT NULL)`;
      sql`CREATE TABLE IF NOT EXISTS proactive_plan (day TEXT PRIMARY KEY, count INTEGER NOT NULL)`;
      sql`CREATE TABLE IF NOT EXISTS proactive_open (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL, at TEXT NOT NULL)`;
    },
  },
]);

/** 他在长期页上自己约的下一次（mine.fields 有 nextAt），钟点还没过：计划那一步不改它。 */
function heldNextAt(thread: Thread, now: Date): boolean {
  return Boolean(thread.mine?.fields.includes("nextAt") && thread.nextAt && Date.parse(thread.nextAt) > now.getTime());
}

export class ProactiveStore {
  #sql: Sql;

  /** 表由 PROACTIVE_MIGRATIONS 建。 */
  constructor(sql: Sql) {
    this.#sql = sql;
  }

  // MARK: 线头

  threads(status: Thread["status"] | "all" = "open"): Thread[] {
    const rows = status === "all"
      ? this.#sql<{ data: string }>`SELECT data FROM proactive_thread ORDER BY updated_at DESC LIMIT 40`
      : this.#sql<{ data: string }>`SELECT data FROM proactive_thread WHERE status = ${status} ORDER BY updated_at DESC LIMIT 40`;
    return rows.map((row) => JSON.parse(row.data) as Thread);
  }

  thread(id: string): Thread | undefined {
    const [row] = this.#sql<{ data: string }>`SELECT data FROM proactive_thread WHERE id = ${id}`;
    return row ? (JSON.parse(row.data) as Thread) : undefined;
  }

  saveThread(thread: Thread) {
    this.#sql`INSERT INTO proactive_thread (id, status, updated_at, data) VALUES (${thread.id}, ${thread.status}, ${thread.updatedAt}, ${JSON.stringify(thread)})
      ON CONFLICT(id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at, data = excluded.data`;
  }

  /** 计划交回的线头变化：有就改、没有就新建、close 就收。 */
  applyThreads(patches: ThreadPatch[], now: Date) {
    for (const patch of patches) {
      const previous = this.thread(patch.id);
      const base: Thread = previous ?? { id: patch.id, kind: patch.kind ?? "loop", title: patch.title ?? patch.id, notes: [], status: "open", updatedAt: now.toISOString() };
      const notes = patch.note ? [{ at: now.toISOString(), text: patch.note, v: PLAN_VERSION }, ...base.notes].slice(0, PROACTIVE_RULES.notesKept) : base.notes;
      const next: Thread = {
        ...base,
        ...(patch.kind ? { kind: patch.kind } : {}),
        ...(patch.title ? { title: patch.title } : {}),
        ...(patch.detail !== undefined ? { detail: patch.detail, detailV: PLAN_VERSION } : {}),
        ...(patch.guess !== undefined ? { guess: patch.guess || undefined } : {}),
        ...(patch.nextAt !== undefined && !heldNextAt(base, now) ? { nextAt: patch.nextAt } : {}),
        ...(patch.targetTime !== undefined ? { targetTime: patch.targetTime } : {}),
        ...(patch.question !== undefined ? { question: patch.question } : {}),
        ...(patch.query !== undefined ? { query: patch.query } : {}),
        ...(patch.strength !== undefined ? { strength: patch.strength } : {}),
        ...(patch.origin !== undefined ? { origin: patch.origin } : {}),
        ...(patch.why !== undefined ? { why: patch.why } : {}),
        ...(patch.asked && !base.askedAt ? { askedAt: now.toISOString() } : {}),
        notes,
        status: patch.close ? "closed" : "open",
        updatedAt: now.toISOString(),
      };
      this.saveThread(next);
    }
  }

  addNote(id: string, text: string, now: Date) {
    const thread = this.thread(id);
    if (!thread) return;
    this.saveThread({ ...thread, notes: [{ at: now.toISOString(), text }, ...thread.notes].slice(0, PROACTIVE_RULES.notesKept), updatedAt: now.toISOString() });
  }

  // MARK: 日程

  pending(): AgendaItem[] {
    return this.#sql<{ data: string }>`SELECT data FROM proactive_agenda WHERE status = 'pending' ORDER BY at`.map((row) => JSON.parse(row.data) as AgendaItem);
  }

  /** 最近做过（或没做）的，给计划那一步看。 */
  recent(limit: number): AgendaItem[] {
    return this.#sql<{ data: string }>`SELECT data FROM proactive_agenda WHERE status != 'pending' ORDER BY at DESC LIMIT ${limit}`.map((row) => JSON.parse(row.data) as AgendaItem);
  }

  /** 计划交回的整张待办换掉原来的：没写进去的旧条目撤掉。 */
  replacePending(items: AgendaItem[]) {
    this.#sql`DELETE FROM proactive_agenda WHERE status = 'pending'`;
    for (const item of items) this.save(item);
    // 做过的留最近两百条。
    this.#sql`DELETE FROM proactive_agenda WHERE status != 'pending' AND id NOT IN (SELECT id FROM proactive_agenda WHERE status != 'pending' ORDER BY at DESC LIMIT 200)`;
  }

  save(item: AgendaItem) {
    this.#sql`INSERT INTO proactive_agenda (id, at, status, data) VALUES (${item.id}, ${item.at}, ${item.status}, ${JSON.stringify(item)})
      ON CONFLICT(id) DO UPDATE SET at = excluded.at, status = excluded.status, data = excluded.data`;
  }

  finish(item: AgendaItem, status: "done" | "skipped", outcome: string, now: Date) {
    this.save({ ...item, status, outcome, doneAt: now.toISOString() });
  }

  /**
   * 下一次要叫醒实例的时间：等他打开 App 才说的不用叫。watch 是替他盯着的事要不要也算闹钟：他这几天没来就不查（fetchWatchedThreads），
   * 也就不为它叫醒。已经过了的时间最早排到一分钟以后（一个三天没来的号，盯着的话题 nextAt 过了又不查，
   * 闹钟排在过去的时刻，一秒响三十次）。
   */
  nextAlarm(now: Date, options: { watch: boolean }): Date | null {
    const next = this.pending().find((item) => !(item.kind === "message" && item.channel === "open"));
    // 替他盯着的事，下一个时刻一到就要去查：也算一个闹钟。
    const watch = options.watch
      ? this.threads()
        .filter((thread) => thread.status === "open" && thread.query && (!thread.checkedAt || (thread.nextAt && thread.checkedAt < thread.nextAt)))
        .map((thread) => (thread.checkedAt ? new Date(thread.nextAt!) : new Date(0)))
        .sort((a, b) => a.getTime() - b.getTime())[0]
      : undefined;
    const times = [next ? new Date(next.at) : undefined, watch].filter((at): at is Date => at !== undefined);
    if (!times.length) return null;
    return new Date(Math.max(Math.min(...times.map((at) => at.getTime())), now.getTime() + ALARM_MIN_GAP_MS));
  }

  /** 按 query 自动查过了：记下时间和查到的（没查到也记时间，不反复查同一次）。 */
  markChecked(id: string, found: string | undefined, now: Date) {
    const thread = this.thread(id);
    if (!thread) return;
    const notes = found ? [{ at: now.toISOString(), text: found }, ...thread.notes].slice(0, PROACTIVE_RULES.notesKept) : thread.notes;
    this.saveThread({ ...thread, notes, checkedAt: now.toISOString(), updatedAt: now.toISOString() });
  }

  /** 今天（他的本地日期）已经说出去的主动消息。 */
  sentToday(channel: "push" | "open", now: Date, timezone: string): number {
    const today = formatLocalISO(now, timezone).slice(0, 10);
    return this.recent(40).filter((item) => item.kind === "message" && item.status === "done" && item.channel === channel && item.doneAt && formatLocalISO(new Date(item.doneAt), timezone).slice(0, 10) === today).length;
  }

  // MARK: 划掉

  dismiss(key: string, title: string, now: Date) {
    this.#sql`INSERT INTO proactive_dismissal (key, title, at) VALUES (${key}, ${title}, ${now.toISOString()})`;
    this.#sql`DELETE FROM proactive_dismissal WHERE id <= (SELECT MAX(id) FROM proactive_dismissal) - 100`;
  }

  /** 他在近期里点开一张卡看全文。 */
  opened(key: string, now: Date) {
    this.#sql`INSERT INTO proactive_open (key, at) VALUES (${key}, ${now.toISOString()})`;
    this.#sql`DELETE FROM proactive_open WHERE id <= (SELECT MAX(id) FROM proactive_open) - 300`;
  }

  opens(days: number, now: Date): { key: string; at: string }[] {
    const since = new Date(now.getTime() - days * DAY_MS).toISOString();
    return this.#sql<{ key: string; at: string }>`SELECT key, at FROM proactive_open WHERE at >= ${since} ORDER BY id DESC LIMIT 200`;
  }

  dismissals(days: number, now: Date, limit = 20): { key: string; title: string; at: string }[] {
    const since = new Date(now.getTime() - days * DAY_MS).toISOString();
    return this.#sql<{ key: string; title: string; at: string }>`SELECT key, title, at FROM proactive_dismissal WHERE at >= ${since} ORDER BY id DESC LIMIT ${limit}`;
  }

  /** 这张卡今天被他划掉过：今天不再摆出来。 */
  dismissedToday(key: string, now: Date, timezone: string): boolean {
    const today = formatLocalISO(now, timezone).slice(0, 10);
    return this.dismissals(1, now).some((entry) => entry.key === key && formatLocalISO(new Date(entry.at), timezone).slice(0, 10) === today);
  }

  // MARK: 一天想几次

  /** 记一次计划；今天已经到上限返回 false。 */
  claimPlan(now: Date, timezone: string): boolean {
    const day = formatLocalISO(now, timezone).slice(0, 10);
    const count = this.#sql<{ count: number }>`SELECT count FROM proactive_plan WHERE day = ${day}`[0]?.count ?? 0;
    if (count >= PROACTIVE_RULES.plansPerDay) return false;
    this.#sql`INSERT INTO proactive_plan (day, count) VALUES (${day}, 1) ON CONFLICT(day) DO UPDATE SET count = count + 1`;
    this.#sql`DELETE FROM proactive_plan WHERE day < ${formatLocalISO(new Date(now.getTime() - 30 * DAY_MS), timezone).slice(0, 10)}`;
    return true;
  }
}

// MARK: 作息
