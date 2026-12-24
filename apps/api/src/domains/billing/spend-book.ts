import { USD_TO_CNY, usageCostUsd } from "@sofy/memory";
import { defineMigrations } from "@sofy/sql";
import type { Usage } from "../../platform/llm.ts";
import type { TraceKind } from "../ops/trace.ts";

/**
 * DeepSeek 花费账本。DeepSeek 没有用量接口，只有余额，所以：
 * - 每次调 DeepSeek 都在这里记一笔，按小时、种类、用户、模型合成一行（每个人自己的 traces 表只留最近 2000 行，而且分散在各自的实例里）；
 * - 本机评测跑完把这一次的总账报上来；
 * - 每 10 分钟查一次余额（定时任务），余额掉了多少减去记上的，就是没记上的花费；
 * - 余额低、今天花太多、一小时突然花很多、没记上的太多，各提醒一次（每天每种一次），看板上显示，配了 SPEND_ALERT_USER 还推到他手机。
 * 全局一个实例（spend.ts 里的 SpendLedger），看板在 /admin/spend。金额一律人民币（价格表是美元，按 USD_TO_CNY 折算）。
 * 这个文件不碰 Workers 的东西，Node 里能直接测。
 */

/** 看板上的大类。回他的话、主动找他、后台查资料、评测；记忆整理单列。 */
export type SpendCategory = "live" | "proactive" | "search" | "memory" | "eval" | "card" | "other";

/** 记账的种类：trace 里的种类，加上评测和没进 trace 的几处（世界里的主持人、拍照识菜的第二步、黏土物件）。 */
export type SpendKind = TraceKind | "eval" | "dishes" | "critique";

/** 看板上排卡单列一类；账里存的仍是回话，读的时候按种类拆出来，新旧记录一致。 */
function displayCategory(kind: string, category: SpendCategory): SpendCategory {
  return kind === "card" ? "card" : category;
}

/** 回话按谁先开口分：他说话是回话，Sofy 主动开口、接他回来算主动。 */
export function categoryOf(kind: SpendKind, trigger?: "user" | "initiative" | "homecoming"): SpendCategory {
  switch (kind) {
    case "reply":
      return trigger && trigger !== "user" ? "proactive" : "live";
    case "card":
    case "reaction":
    case "closer":
    case "scan":
    case "dishes":
    case "object":
    case "world":
    case "critique":
      return "live";
    case "plan":
    case "edition":
    case "prewrite":
    case "insight":
    case "glance":
    case "layout":
    case "nudge":
    case "metric_check":
      return "proactive";
    case "search":
      return "search";
    case "memory":
      return "memory";
    case "eval":
      return "eval";
    default:
      return "other";
  }
}

export interface SpendEntry {
  kind: SpendKind;
  category: SpendCategory;
  /** 用户 id；全局的事（黏土物件）记 shared，评测记评测的名字。 */
  user: string;
  model: string;
  calls: number;
  prompt: number;
  cached: number;
  completion: number;
  cny: number;
}

/** 一次模型调用记成一笔。只记 DeepSeek：Claude 走 Anthropic，不扣这个余额。 */
export function entryFromUsage(kind: SpendKind, user: string, usage: Pick<Usage, "model" | "prompt" | "cached" | "completion">, trigger?: "user" | "initiative" | "homecoming", startedAt?: Date): SpendEntry | null {
  if (!usage.model.startsWith("deepseek:")) return null;
  return { kind, category: categoryOf(kind, trigger), user, model: usage.model, calls: 1, prompt: usage.prompt, cached: usage.cached, completion: usage.completion, cny: usageCostUsd(usage, startedAt) * USD_TO_CNY };
}

/** 评测报上来的一次总账：名字、模型、调用次数、token、花了多少人民币。不对就是 null。 */
export function parseEvalSpend(body: unknown): SpendEntry | null {
  if (!body || typeof body !== "object") return null;
  const raw = body as Record<string, unknown>;
  const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : null);
  const label = typeof raw.label === "string" ? raw.label.trim().slice(0, 80) : "";
  const model = typeof raw.model === "string" && raw.model.startsWith("deepseek:") ? raw.model : "deepseek:deepseek-flash";
  const cny = typeof raw.cny === "number" && Number.isFinite(raw.cny) && raw.cny >= 0 && raw.cny < 1000 ? raw.cny : null;
  const calls = count(raw.calls);
  const prompt = count(raw.prompt);
  const cached = count(raw.cached);
  const completion = count(raw.completion);
  if (!label || cny === null || calls === null || prompt === null || cached === null || completion === null) return null;
  return { kind: "eval", category: "eval", user: label, model, calls, prompt, cached, completion, cny };
}

export interface AlertLimits {
  /** 余额低于这个提醒。 */
  balanceCny: number;
  /** 今天（北京时间）余额掉了超过这个提醒。 */
  dailyCny: number;
  /** 最近一小时记上的超过这个，并且是过去七天平均每小时的 5 倍以上，算突然花很多。 */
  hourlyFloorCny: number;
  /** 今天没记上的（余额掉的减去记上的）超过这个提醒：多半是有人拿这个 key 在别处用。 */
  unaccountedCny: number;
}

export const DEFAULT_LIMITS: AlertLimits = { balanceCny: 20, dailyCny: 30, hourlyFloorCny: 3, unaccountedCny: 5 };

export function limitsFrom(env: Pick<Env, "SPEND_ALERT_BALANCE_CNY" | "SPEND_ALERT_DAILY_CNY">): AlertLimits {
  const read = (raw: string | undefined, fallback: number) => {
    const value = Number(raw);
    return raw && Number.isFinite(value) && value > 0 ? value : fallback;
  };
  return { ...DEFAULT_LIMITS, balanceCny: read(env.SPEND_ALERT_BALANCE_CNY, DEFAULT_LIMITS.balanceCny), dailyCny: read(env.SPEND_ALERT_DAILY_CNY, DEFAULT_LIMITS.dailyCny) };
}

/** 北京时间的日期。"今天"按他的一天算。 */
export function chinaDay(at: Date | string): string {
  const time = typeof at === "string" ? Date.parse(at) : at.getTime();
  return new Date(time + 8 * 3_600_000).toISOString().slice(0, 10);
}

/** 整点（UTC），账按小时合并。 */
function hourOf(now: Date): string {
  return `${now.toISOString().slice(0, 13)}:00:00.000Z`;
}

/** 账留多久。 */
const KEEP_DAYS = 120;

type SqlValue = string | number | null;
type Sql = <T = Record<string, SqlValue>>(strings: TemplateStringsArray, ...values: SqlValue[]) => T[];

export interface SpendReport {
  now: string;
  balance: { cny: number; at: string; available: boolean } | null;
  /** 最近的余额，画余额曲线用。 */
  balanceHistory: { at: string; cny: number }[];
  /** 每天（北京时间）按大类的花费，加上余额实际掉了多少。 */
  days: { day: string; byCategory: Partial<Record<SpendCategory, number>>; recorded: number; balanceDrop: number | null }[];
  /** 最近 48 小时每小时按大类。 */
  hours: { hour: string; byCategory: Partial<Record<SpendCategory, number>> }[];
  byKind: { kind: string; category: SpendCategory; calls: number; cny: number; prompt: number; cached: number; completion: number }[];
  /** 每个账号（不含评测）：区间合计、今天、近 7 天、调用次数、按大类。label 由 routes/admin.ts 从账号目录补上。 */
  byUser: UserSpend[];
  /** 评测按名字合并，单列，不和账号混在一起。 */
  evals: { label: string; calls: number; cny: number; today: number; week: number }[];
  byModel: { model: string; calls: number; cny: number }[];
  today: { recorded: number; balanceDrop: number | null; byCategory: Partial<Record<SpendCategory, number>> };
  alerts: { day: string; key: string; at: string; message: string }[];
  limits: AlertLimits;
  rangeDays: number;
}

export interface UserSpend {
  user: string;
  label?: string;
  calls: number;
  cny: number;
  today: number;
  week: number;
  byCategory: Partial<Record<SpendCategory, number>>;
}

/** 一个账号的明细：每天按大类、按种类。 */
export interface UserSpendDetail {
  user: string;
  days: { day: string; byCategory: Partial<Record<SpendCategory, number>> }[];
  byKind: { kind: string; category: SpendCategory; calls: number; cny: number; prompt: number; cached: number; completion: number }[];
  calls: number;
  cny: number;
}

/** 这本账的表（见 migrations.ts）。0 号是 以前写在构造函数里的那几句，老实例里表早就有了。 */
export const SPEND_MIGRATIONS = defineMigrations("spend", [
  {
    id: 0,
    name: "花费、余额、提醒三张表（原来在 SpendBook 的构造函数里）",
    up: (sql) => {
      sql`CREATE TABLE IF NOT EXISTS usage (hour TEXT NOT NULL, kind TEXT NOT NULL, category TEXT NOT NULL, user TEXT NOT NULL, model TEXT NOT NULL, calls INTEGER NOT NULL, prompt INTEGER NOT NULL, cached INTEGER NOT NULL, completion INTEGER NOT NULL, cny REAL NOT NULL, PRIMARY KEY (hour, kind, category, user, model))`;
      sql`CREATE TABLE IF NOT EXISTS balance (at TEXT PRIMARY KEY, cny REAL NOT NULL, available INTEGER NOT NULL)`;
      // 看对话的查看记录试过一版，表删掉。
      sql`DROP TABLE IF EXISTS chat_views`;
      sql`CREATE TABLE IF NOT EXISTS alerts (day TEXT NOT NULL, key TEXT NOT NULL, at TEXT NOT NULL, message TEXT NOT NULL, PRIMARY KEY (day, key))`;
    },
  },
  {
    id: 1,
    name: "没付钱的号每天一共花了多少（免费用户的日预算）",
    up: (sql) => {
      sql`CREATE TABLE IF NOT EXISTS free_usage (day TEXT PRIMARY KEY, cny REAL NOT NULL)`;
    },
  },
]);

/** 表由 SPEND_MIGRATIONS 建（SpendLedger 起来时跑），这里只读写。 */
export class SpendBook {
  #sql: Sql;

  constructor(sql: Sql) {
    this.#sql = sql;
  }

  record(entries: SpendEntry[], now = new Date()) {
    const hour = hourOf(now);
    for (const entry of entries) {
      this.#sql`INSERT INTO usage (hour, kind, category, user, model, calls, prompt, cached, completion, cny) VALUES (${hour}, ${entry.kind}, ${entry.category}, ${entry.user}, ${entry.model}, ${entry.calls}, ${entry.prompt}, ${entry.cached}, ${entry.completion}, ${entry.cny})
        ON CONFLICT (hour, kind, category, user, model) DO UPDATE SET calls = calls + excluded.calls, prompt = prompt + excluded.prompt, cached = cached + excluded.cached, completion = completion + excluded.completion, cny = cny + excluded.cny`;
    }
  }

  /** 没付钱的号（试用中、用完了）花的另记一笔，按北京时间的天合计：免费用户一起的日预算按它算。 */
  recordFree(cny: number, now = new Date()) {
    if (!(cny > 0)) return;
    this.#sql`INSERT INTO free_usage (day, cny) VALUES (${chinaDay(now)}, ${cny}) ON CONFLICT (day) DO UPDATE SET cny = cny + excluded.cny`;
  }

  /** 今天没付钱的号一共花了多少。 */
  freeSpentToday(now = new Date()): number {
    return this.#sql<{ cny: number }>`SELECT cny FROM free_usage WHERE day = ${chinaDay(now)}`[0]?.cny ?? 0;
  }

  /** 今天 DeepSeek 余额实际掉了多少（充值不算）：记漏的花费也在里面，全站的刹车拿它和记上的取大的。 */
  balanceDropToday(now = new Date()): number {
    const day = chinaDay(now);
    const start = new Date(Date.parse(`${day}T00:00:00+08:00`)).toISOString();
    return this.#balanceDrops(start).get(day) ?? 0;
  }

  /** 最近一次查到的余额，没查过是 null。 */
  latestBalance(): { cny: number; available: boolean } | null {
    const row = this.#sql<{ cny: number; available: number }>`SELECT cny, available FROM balance ORDER BY at DESC LIMIT 1`[0];
    return row ? { cny: row.cny, available: row.available === 1 } : null;
  }

  /** 今天花得最多的那个号（不算评测、不算全站共用的）。 */
  topUserToday(now = new Date()): { user: string; cny: number } | null {
    const start = new Date(Date.parse(`${chinaDay(now)}T00:00:00+08:00`)).toISOString();
    return this.#sql<{ user: string; cny: number }>`SELECT user, SUM(cny) AS cny FROM usage WHERE hour >= ${start} AND category != 'eval' AND user != 'shared' GROUP BY user ORDER BY cny DESC LIMIT 1`[0] ?? null;
  }

  /** 今天（北京时间）所有人一共记上了多少钱，不算评测。全站每天的硬上限按这个（见 SpendLedger.record）。 */
  spentToday(now = new Date()): number {
    const start = new Date(Date.parse(`${chinaDay(now)}T00:00:00+08:00`)).toISOString();
    return this.#sql<{ total: number | null }>`SELECT SUM(cny) AS total FROM usage WHERE hour >= ${start} AND category != 'eval'`[0]?.total ?? 0;
  }

  recordBalance(cny: number, available: boolean, now = new Date()) {
    this.#sql`INSERT OR REPLACE INTO balance (at, cny, available) VALUES (${now.toISOString()}, ${cny}, ${available ? 1 : 0})`;
    const cutoff = new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString();
    this.#sql`DELETE FROM balance WHERE at < ${cutoff}`;
    this.#sql`DELETE FROM usage WHERE hour < ${cutoff}`;
    this.#sql`DELETE FROM alerts WHERE at < ${cutoff}`;
    this.#sql`DELETE FROM free_usage WHERE day < ${chinaDay(cutoff)}`;
  }

  /** 每天（北京时间）余额实际掉了多少：相邻两次之间往下掉的加起来，充值（往上跳）不算。没有余额记录的天是 null。 */
  #balanceDrops(since: string): Map<string, number> {
    // 往前多取一条，当天第一次查之前掉的也算进当天。
    const before = this.#sql<{ at: string; cny: number }>`SELECT at, cny FROM balance WHERE at < ${since} ORDER BY at DESC LIMIT 1`;
    const rows = [...before, ...this.#sql<{ at: string; cny: number }>`SELECT at, cny FROM balance WHERE at >= ${since} ORDER BY at`];
    const drops = new Map<string, number>();
    for (let index = 1; index < rows.length; index++) {
      const day = chinaDay(rows[index]!.at);
      drops.set(day, (drops.get(day) ?? 0) + Math.max(0, rows[index - 1]!.cny - rows[index]!.cny));
    }
    return drops;
  }

  report(rangeDays: number, limits: AlertLimits, now = new Date()): SpendReport {
    const days = Math.min(Math.max(Math.round(rangeDays), 1), KEEP_DAYS);
    const today = chinaDay(now);
    // 从 days 天前那天的北京时间零点算起。
    const firstDay = chinaDay(new Date(now.getTime() - (days - 1) * 86_400_000));
    const since = new Date(Date.parse(`${firstDay}T00:00:00+08:00`)).toISOString();
    // 按账号的表还要今天和近 7 天，区间比 7 天短时多取几天。
    const todayStart = new Date(Date.parse(`${today}T00:00:00+08:00`)).toISOString();
    const weekStart = new Date(Date.parse(`${chinaDay(new Date(now.getTime() - 6 * 86_400_000))}T00:00:00+08:00`)).toISOString();
    const earliest = weekStart < since ? weekStart : since;
    const allRows = this.#sql<{ hour: string; kind: string; category: SpendCategory; user: string; model: string; calls: number; prompt: number; cached: number; completion: number; cny: number }>`SELECT hour, kind, category, user, model, calls, prompt, cached, completion, cny FROM usage WHERE hour >= ${earliest}`.map((row) => ({ ...row, category: displayCategory(row.kind, row.category) }));
    const rows = allRows.filter((row) => row.hour >= since);
    const drops = this.#balanceDrops(since);

    const dayMap = new Map<string, Partial<Record<SpendCategory, number>>>();
    for (let offset = days - 1; offset >= 0; offset--) dayMap.set(chinaDay(new Date(now.getTime() - offset * 86_400_000)), {});
    const hourStart = new Date(Math.floor(now.getTime() / 3_600_000) * 3_600_000 - 47 * 3_600_000);
    const hourMap = new Map<string, Partial<Record<SpendCategory, number>>>();
    for (let index = 0; index < 48; index++) hourMap.set(new Date(hourStart.getTime() + index * 3_600_000).toISOString(), {});
    const kinds = new Map<string, SpendReport["byKind"][number]>();
    const users = new Map<string, UserSpend>();
    const evals = new Map<string, SpendReport["evals"][number]>();
    const models = new Map<string, SpendReport["byModel"][number]>();
    const add = (bucket: Partial<Record<SpendCategory, number>> | undefined, category: SpendCategory, cny: number) => {
      if (bucket) bucket[category] = (bucket[category] ?? 0) + cny;
    };

    for (const row of rows) {
      add(dayMap.get(chinaDay(row.hour)), row.category, row.cny);
      add(hourMap.get(row.hour), row.category, row.cny);
      const kindKey = `${row.kind}\u0000${row.category}`;
      const kind = kinds.get(kindKey) ?? { kind: row.kind, category: row.category, calls: 0, cny: 0, prompt: 0, cached: 0, completion: 0 };
      kind.calls += row.calls;
      kind.cny += row.cny;
      kind.prompt += row.prompt;
      kind.cached += row.cached;
      kind.completion += row.completion;
      kinds.set(kindKey, kind);
      const model = models.get(row.model) ?? { model: row.model, calls: 0, cny: 0 };
      model.calls += row.calls;
      model.cny += row.cny;
      models.set(row.model, model);
    }

    for (const row of allRows) {
      const inRange = row.hour >= since;
      const isToday = row.hour >= todayStart;
      const inWeek = row.hour >= weekStart;
      if (row.category === "eval") {
        const run = evals.get(row.user) ?? { label: row.user, calls: 0, cny: 0, today: 0, week: 0 };
        if (inRange) {
          run.calls += row.calls;
          run.cny += row.cny;
        }
        if (isToday) run.today += row.cny;
        if (inWeek) run.week += row.cny;
        evals.set(row.user, run);
        continue;
      }
      const user = users.get(row.user) ?? { user: row.user, calls: 0, cny: 0, today: 0, week: 0, byCategory: {} };
      if (inRange) {
        user.calls += row.calls;
        user.cny += row.cny;
        add(user.byCategory, row.category, row.cny);
      }
      if (isToday) user.today += row.cny;
      if (inWeek) user.week += row.cny;
      users.set(row.user, user);
    }

    const sum = (bucket: Partial<Record<SpendCategory, number>>) => Object.values(bucket).reduce((total, value) => total + (value ?? 0), 0);
    const dayList = [...dayMap].map(([day, byCategory]) => ({ day, byCategory, recorded: sum(byCategory), balanceDrop: drops.get(day) ?? null }));
    const todayEntry = dayList.find((entry) => entry.day === today);
    const latest = this.#sql<{ at: string; cny: number; available: number }>`SELECT at, cny, available FROM balance ORDER BY at DESC LIMIT 1`[0];
    const historySince = new Date(now.getTime() - Math.min(days, 14) * 86_400_000).toISOString();
    const balanceHistory = this.#sql<{ at: string; cny: number }>`SELECT at, cny FROM balance WHERE at >= ${historySince} ORDER BY at`;
    const alerts = this.#sql<{ day: string; key: string; at: string; message: string }>`SELECT day, key, at, message FROM alerts ORDER BY at DESC LIMIT 30`;

    return {
      now: now.toISOString(),
      balance: latest ? { cny: latest.cny, at: latest.at, available: latest.available === 1 } : null,
      balanceHistory,
      days: dayList,
      hours: [...hourMap].map(([hour, byCategory]) => ({ hour, byCategory })),
      byKind: [...kinds.values()].sort((a, b) => b.cny - a.cny),
      byUser: [...users.values()].filter((user) => user.cny > 0 || user.week > 0).sort((a, b) => b.cny - a.cny || b.week - a.week).slice(0, 100),
      evals: [...evals.values()].filter((run) => run.cny > 0 || run.week > 0).sort((a, b) => b.cny - a.cny || b.week - a.week),
      byModel: [...models.values()].sort((a, b) => b.cny - a.cny),
      today: { recorded: todayEntry?.recorded ?? 0, balanceDrop: todayEntry?.balanceDrop ?? null, byCategory: todayEntry?.byCategory ?? {} },
      alerts,
      limits,
      rangeDays: days,
    };
  }

  /** 一个账号最近 rangeDays 天：每天按大类、按种类。 */
  userDetail(user: string, rangeDays: number, now = new Date()): UserSpendDetail {
    const days = Math.min(Math.max(Math.round(rangeDays), 1), KEEP_DAYS);
    const firstDay = chinaDay(new Date(now.getTime() - (days - 1) * 86_400_000));
    const since = new Date(Date.parse(`${firstDay}T00:00:00+08:00`)).toISOString();
    const rows = this.#sql<{ hour: string; kind: string; category: SpendCategory; calls: number; prompt: number; cached: number; completion: number; cny: number }>`SELECT hour, kind, category, calls, prompt, cached, completion, cny FROM usage WHERE user = ${user} AND hour >= ${since}`;
    const dayMap = new Map<string, Partial<Record<SpendCategory, number>>>();
    for (let offset = days - 1; offset >= 0; offset--) dayMap.set(chinaDay(new Date(now.getTime() - offset * 86_400_000)), {});
    const kinds = new Map<string, UserSpendDetail["byKind"][number]>();
    let calls = 0;
    let cny = 0;
    for (const row of rows) {
      const category = displayCategory(row.kind, row.category);
      const bucket = dayMap.get(chinaDay(row.hour));
      if (bucket) bucket[category] = (bucket[category] ?? 0) + row.cny;
      const key = `${row.kind}\u0000${category}`;
      const kind = kinds.get(key) ?? { kind: row.kind, category, calls: 0, cny: 0, prompt: 0, cached: 0, completion: 0 };
      kind.calls += row.calls;
      kind.cny += row.cny;
      kind.prompt += row.prompt;
      kind.cached += row.cached;
      kind.completion += row.completion;
      kinds.set(key, kind);
      calls += row.calls;
      cny += row.cny;
    }
    return { user, days: [...dayMap].map(([day, byCategory]) => ({ day, byCategory })), byKind: [...kinds.values()].sort((a, b) => b.cny - a.cny), calls, cny };
  }

  /** since 所在的整点起记上账的模型调用次数（评测、按次计价的搜索不算）。模型错误率的分母（见 ops-book.ts）。 */
  callsSince(since: Date): number {
    return this.#sql<{ n: number | null }>`SELECT SUM(calls) AS n FROM usage WHERE hour >= ${hourOf(since)} AND kind != 'eval' AND model != 'deepseek:search'`[0]?.n ?? 0;
  }

  /**
   * 服务的告警（回话失败率、首字、模型错误、新崩溃，见 ops-book.ts）：同一件事 everyMs 里只提醒一次，返回这次提不提醒。
   * 和余额那几种记在同一张表里，看板「最近的提醒」一起看；一天里同一件事推了几次，表里留最后一次。
   */
  raiseEvery(key: string, message: string, everyMs: number, now = new Date()): boolean {
    const [last] = this.#sql<{ at: string }>`SELECT at FROM alerts WHERE key = ${key} ORDER BY at DESC LIMIT 1`;
    if (last && now.getTime() - Date.parse(last.at) < everyMs) return false;
    this.#sql`INSERT INTO alerts (day, key, at, message) VALUES (${chinaDay(now)}, ${key}, ${now.toISOString()}, ${message}) ON CONFLICT (day, key) DO UPDATE SET at = excluded.at, message = excluded.message`;
    return true;
  }

  /** 看一遍该不该提醒，返回这次新出的提醒（同一天同一种只提醒一次）。 */
  checkAlerts(limits: AlertLimits, now = new Date()): string[] {
    const day = chinaDay(now);
    const fired: string[] = [];
    const raise = (key: string, message: string) => {
      const inserted = this.#sql<{ key: string }>`INSERT INTO alerts (day, key, at, message) VALUES (${day}, ${key}, ${now.toISOString()}, ${message}) ON CONFLICT (day, key) DO NOTHING RETURNING key`;
      if (inserted.length) fired.push(message);
    };
    const yuan = (value: number) => `¥${value.toFixed(2)}`;

    const latest = this.#sql<{ cny: number; available: number }>`SELECT cny, available FROM balance ORDER BY at DESC LIMIT 1`[0];
    if (latest && latest.available === 0) raise("unavailable", `DeepSeek 余额用不了了（${yuan(latest.cny)}），Sofy 现在回不了话，去充值`);
    else if (latest && latest.cny < limits.balanceCny) raise("balance", `DeepSeek 余额只剩 ${yuan(latest.cny)}，低于 ${yuan(limits.balanceCny)}`);

    const dayStart = new Date(Date.parse(`${day}T00:00:00+08:00`)).toISOString();
    const drop = this.#balanceDrops(dayStart).get(day) ?? 0;
    const recorded = this.#sql<{ total: number | null }>`SELECT SUM(cny) AS total FROM usage WHERE hour >= ${dayStart}`[0]?.total ?? 0;
    if (drop > limits.dailyCny) raise("daily", `今天 DeepSeek 已经花了 ${yuan(drop)}，超过 ${yuan(limits.dailyCny)}`);
    if (drop - recorded > limits.unaccountedCny) raise("unaccounted", `今天余额掉了 ${yuan(drop)}，记上的只有 ${yuan(recorded)}，有 ${yuan(drop - recorded)} 不知道花在哪（别处在用这个 key？）`);

    // 上一个整点起到现在（一到两个小时）记上的，和过去七天平均每小时比，超过 5 倍、也超过下限才算。
    const lastHour = new Date(Math.floor(now.getTime() / 3_600_000) * 3_600_000 - 3_600_000).toISOString();
    const weekAgo = new Date(now.getTime() - 7 * 86_400_000).toISOString();
    const recent = this.#sql<{ total: number | null }>`SELECT SUM(cny) AS total FROM usage WHERE hour >= ${lastHour} AND category != 'eval'`[0]?.total ?? 0;
    const week = this.#sql<{ total: number | null }>`SELECT SUM(cny) AS total FROM usage WHERE hour >= ${weekAgo} AND hour < ${lastHour} AND category != 'eval'`[0]?.total ?? 0;
    const hourlyAverage = week / (7 * 24);
    if (recent > limits.hourlyFloorCny && recent > hourlyAverage * 2 * 5) {
      const top = this.#sql<{ kind: string; total: number }>`SELECT kind, SUM(cny) AS total FROM usage WHERE hour >= ${lastHour} AND category != 'eval' GROUP BY kind ORDER BY total DESC LIMIT 1`[0];
      raise("spike", `最近一小时 App 花了 ${yuan(recent)}，平时一小时 ${yuan(hourlyAverage)}${top ? `，大头是 ${top.kind}` : ""}`);
    }
    return fired;
  }
}
