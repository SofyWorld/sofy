import { defineMigrations } from "@sofy/sql";
import { chinaDay } from "../billing/spend-book.ts";

/**
 * 回话速度账：每个人自己的 traces 表只留最近 2000 行、分散在各自的实例里，
 * 看不出一次发版前后整体变快还是变慢。所以每一轮回话再往全局账本（SpendLedger，和花费放在一起）记一行：
 * 第一个字多久到、整轮多久、几次模型调用、用了什么工具，带上这一版的版本号。看板（/admin/spend）按天画趋势、按版本比。
 * 只记数和工具名，不带他说的话。这个文件不碰 Workers 的东西，Node 里能直接测。
 */

export interface LatencySample {
  user: string;
  trigger: "user" | "initiative" | "homecoming";
  /** 这一版 Worker 的版本号和发布时间（CF_VERSION_METADATA），本地开发没有。 */
  version?: string;
  versionAt?: string;
  /** 第一个字到手机。只做了事没说话就没有。 */
  firstTextMs?: number;
  totalMs: number;
  contextMs: number;
  rounds: number;
  /** 第一次模型调用的输入 token：上下文有多长。 */
  prompt: number;
  /** 第一次模型调用命中缓存的 token。 */
  cached: number;
  /** 这一轮所有调用的思考 token 加起来。 */
  reasoning: number;
  /** 这一轮用了哪些工具（去重）。 */
  tools: string[];
  outcome: string;
}

export interface LatencyStats {
  n: number;
  /** 说了话的轮数（有首字时间的）。 */
  spoke: number;
  firstP50: number;
  firstP90: number;
  totalP50: number;
  totalP90: number;
  /** 首字超过 SLOW_MS 的占几成。 */
  slowShare: number;
  rounds: number;
  /** 第一次调用平均多少输入 token。 */
  prompt: number;
  /** 查了资料的轮数占几成。 */
  searchShare: number;
}

export interface LatencyReport {
  /** 他说话、Sofy 回他的那些轮，每天（北京时间）一行；主动开口不算，没人等着它。 */
  days: ({ day: string } & LatencyStats)[];
  /** 按版本，新的在前：哪一次发版以后变慢了一眼看得出。 */
  versions: ({ version: string; versionAt: string | null; from: string; to: string } & LatencyStats)[];
  /** 最近两天首字最慢的几轮。 */
  slowest: { at: string; user: string; firstTextMs: number | null; totalMs: number; rounds: number; tools: string[]; version: string | null }[];
  slowMs: number;
}

/** 首字超过这个算慢。 */
export const SLOW_MS = 5000;
/** 账留多久。 */
const KEEP_DAYS = 120;

type SqlValue = string | number | null;
type Sql = <T = Record<string, SqlValue>>(strings: TemplateStringsArray, ...values: SqlValue[]) => T[];

interface Row {
  at: string;
  user: string;
  version: string | null;
  version_at: string | null;
  first_ms: number | null;
  total_ms: number;
  rounds: number;
  prompt: number;
  tools: string;
}

/** 回话速度账的表（见 migrations.ts）。0 号是 以前写在构造函数里的那两句。 */
export const LATENCY_MIGRATIONS = defineMigrations("latency", [
  {
    id: 0,
    name: "回话速度（原来在 LatencyBook 的构造函数里）",
    up: (sql) => {
      sql`CREATE TABLE IF NOT EXISTS reply_latency (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, user TEXT NOT NULL, trigger TEXT NOT NULL, version TEXT, version_at TEXT, first_ms INTEGER, total_ms INTEGER NOT NULL, context_ms INTEGER NOT NULL, rounds INTEGER NOT NULL, prompt INTEGER NOT NULL, cached INTEGER NOT NULL, reasoning INTEGER NOT NULL, tools TEXT NOT NULL, outcome TEXT NOT NULL)`;
      sql`CREATE INDEX IF NOT EXISTS reply_latency_at ON reply_latency (at)`;
    },
  },
]);

/** 表由 LATENCY_MIGRATIONS 建（SpendLedger 起来时跑），这里只读写。 */
export class LatencyBook {
  #sql: Sql;

  constructor(sql: Sql) {
    this.#sql = sql;
  }

  record(sample: LatencySample, now = new Date()) {
    this.#sql`INSERT INTO reply_latency (at, user, trigger, version, version_at, first_ms, total_ms, context_ms, rounds, prompt, cached, reasoning, tools, outcome)
      VALUES (${now.toISOString()}, ${sample.user}, ${sample.trigger}, ${sample.version ?? null}, ${sample.versionAt ?? null}, ${sample.firstTextMs === undefined ? null : Math.round(sample.firstTextMs)}, ${Math.round(sample.totalMs)}, ${Math.round(sample.contextMs)}, ${sample.rounds}, ${sample.prompt}, ${sample.cached}, ${sample.reasoning}, ${JSON.stringify(sample.tools)}, ${sample.outcome})`;
    const cutoff = new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString();
    this.#sql`DELETE FROM reply_latency WHERE at < ${cutoff}`;
  }

  /**
   * since 以后他说话、Sofy 回他的那些轮（告警用，见 ops-book.ts）：几轮、失败几轮、说出话的几轮和它们首字的 90 分位。
   */
  window(since: Date): { n: number; failed: number; spoke: number; firstP90: number } {
    const rows = this.#sql<{ first_ms: number | null; outcome: string }>`SELECT first_ms, outcome FROM reply_latency WHERE trigger = 'user' AND at >= ${since.toISOString()}`;
    const first = rows.flatMap((row) => (row.first_ms === null ? [] : [row.first_ms]));
    return { n: rows.length, failed: rows.filter((row) => row.outcome === "failed").length, spoke: first.length, firstP90: quantile(first, 0.9) };
  }

  /** 删号、清空数据时把他的回话耗时也删掉。 */
  forget(user: string): void {
    this.#sql`DELETE FROM reply_latency WHERE user = ${user}`;
  }

  report(rangeDays: number, now = new Date()): LatencyReport {
    const since = new Date(now.getTime() - rangeDays * 86_400_000).toISOString();
    const rows = this.#sql<Row>`SELECT at, user, version, version_at, first_ms, total_ms, rounds, prompt, tools FROM reply_latency WHERE trigger = 'user' AND at >= ${since} ORDER BY at`;

    const byDay = new Map<string, Row[]>();
    for (const row of rows) byDay.set(chinaDay(row.at), [...(byDay.get(chinaDay(row.at)) ?? []), row]);
    const byVersion = new Map<string, Row[]>();
    for (const row of rows) byVersion.set(row.version ?? "", [...(byVersion.get(row.version ?? "") ?? []), row]);

    const recent = new Date(now.getTime() - 2 * 86_400_000).toISOString();
    const slowest = rows
      .filter((row) => row.at >= recent)
      .sort((a, b) => (b.first_ms ?? b.total_ms) - (a.first_ms ?? a.total_ms))
      .slice(0, 10)
      .map((row) => ({ at: row.at, user: row.user, firstTextMs: row.first_ms, totalMs: row.total_ms, rounds: row.rounds, tools: JSON.parse(row.tools) as string[], version: row.version }));

    return {
      days: [...byDay].map(([day, list]) => ({ day, ...stats(list) })),
      versions: [...byVersion]
        .map(([version, list]) => ({ version: version || "（没有版本号）", versionAt: list[0]!.version_at, from: list[0]!.at, to: list.at(-1)!.at, ...stats(list) }))
        .sort((a, b) => (b.versionAt ?? b.from).localeCompare(a.versionAt ?? a.from))
        .slice(0, 20),
      slowest,
      slowMs: SLOW_MS,
    };
  }
}

function stats(rows: Row[]): LatencyStats {
  const first = rows.flatMap((row) => (row.first_ms === null ? [] : [row.first_ms]));
  const total = rows.map((row) => row.total_ms);
  return {
    n: rows.length,
    spoke: first.length,
    firstP50: quantile(first, 0.5),
    firstP90: quantile(first, 0.9),
    totalP50: quantile(total, 0.5),
    totalP90: quantile(total, 0.9),
    slowShare: first.length ? round2(first.filter((ms) => ms > SLOW_MS).length / first.length) : 0,
    rounds: round2(rows.reduce((sum, row) => sum + row.rounds, 0) / rows.length),
    prompt: Math.round(rows.reduce((sum, row) => sum + row.prompt, 0) / rows.length),
    searchShare: round2(rows.filter((row) => (JSON.parse(row.tools) as string[]).includes("search_web")).length / rows.length),
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function quantile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
}
