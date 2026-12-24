import { USD_TO_CNY, usageCostUsd } from "@sofy/memory";
import { defineMigrations } from "@sofy/sql";
import type { Usage } from "../../platform/llm.ts";
import type { WebUse } from "../tools/web.ts";
import { SLOW_MS, type LatencySample } from "./latency-book.ts";
import { log } from "../../platform/log.ts";
import { entryFromUsage, type SpendEntry } from "../billing/spend-book.ts";

/**
 * 仪表：每一次模型调用和每一轮回话记一行，
 * 存在这个用户自己的 SQLite 里，经 /admin/traces 看；同时打一行 [trace] 日志，Cloudflare 的日志里能按天统计。
 * 不改任何行为，只是看得见：一轮慢在拼上下文、等模型还是跑工具，花了多少钱，缓存命中了多少。
 */

/** 留最近多少行，再多的删掉。 */
const KEEP_ROWS = 2000;
/** 主动开口以后多久内他说话，算回应了这一次。 */
const REPLY_WINDOW_MS = 24 * 3_600_000;

/** 一次调用花了多少美元，价格表在 packages/memory 的 pricing.ts。 */
export function costOf(usage: Pick<Usage, "model" | "prompt" | "cached" | "completion">, startedAt?: Date): number {
  return usageCostUsd(usage, startedAt);
}

/** 什么事调的模型。reply 是回话（一轮可能好几次调用），其余各是一次。 */
export type TraceKind = "reply" | "card" | "memory" | "reaction" | "closer" | "nudge" | "scan" | "metric_check" | "object" | "world" | "plan" | "edition" | "insight" | "glance" | "search" | "layout" | "report" | "prewrite";

/** DeepSeek Search API 一次的美元价（每千次 0.75 美元，见 tools/web.ts），按查了一次记，查不到也记，往高估。读一次网页按同样的价记。 */
export const SEARCH_COST_USD = 0.00075;

/** 谁查的资料（tools/web.ts 的 WebAccess 按这个分开记）。 */
export type WebSource = "agenda" | "chat" | "card" | "video" | "report" | "admin";

/** 查一次资料记进全局账本的那一笔。user 是空的：管理口自己查的，不算谁的。 */
export function webSpendEntry(user: string): SpendEntry {
  return { kind: "search", category: "search", user, model: "deepseek:search", calls: 1, prompt: 0, cached: 0, completion: 0, cny: SEARCH_COST_USD * USD_TO_CNY };
}

/** 一轮回话的经过。时间都是从这一轮开始算的毫秒数。 */
export interface ReplyTrace {
  /** 拼上下文（记忆检索、提醒、场景）用了多久。 */
  contextMs: number;
  /** 第一个字到手机。没说话（只做了事）就没有。 */
  firstTextMs?: number;
  totalMs: number;
  /** 每一次模型调用：用量、耗时、这一次调了哪些工具。 */
  rounds: (Usage & { tools: string[] })[];
  /**
   * 每个工具跑了多久、成没成，是第几次调用（round，从 0 数）要它的。parallel：只读的那一拨（同一轮里一起跑，也和有副作用的那一拨同时跑），
   * 一轮工具实际等了多久 = max(只读里最慢的, 有副作用的加起来)。
   */
  tools: { name: string; ms: number; ok: boolean; round?: number; parallel?: boolean }[];
  /** 这一轮的场景（见 scenarios/）。 */
  scenarios: string[];
  /** 这一轮想没想、为什么。 */
  think?: { on: boolean; why: string };
  /** 这句话的向量：从开始拼上下文到用上（或者不等了）多少毫秒，用上了没有。 */
  embed?: { ms: number; used: boolean };
  /** 这一轮给了几个工具。 */
  toolCount: number;
  /** 主动开口、接他回来，或者回他的话。 */
  trigger: "user" | "initiative" | "homecoming";
  outcome: "spoke" | "acted" | "repeated" | "superseded" | "stopped" | "failed";
  /** 主动开口的那一轮，开头那句是为什么（见 SofyAgent.Initiative）。 */
  initiative?: string;
  /** 回放名单上的号才有：和 replay.ts 里这一轮的几次调用对上用。 */
  turn?: string;
  /** 跑这一轮的 Worker 版本号和发布时间（CF_VERSION_METADATA）：比发版前后快慢用。 */
  version?: string;
  versionAt?: string;
}

type Sql = <T = Record<string, string | number | null>>(strings: TemplateStringsArray, ...values: (string | number | boolean | null)[]) => T[];

/**
 * 仪表的一行去掉带字的字段（正式版用户的内容管理口不能看，见 routes/admin.ts）：主动开口那一轮开头那句的理由、
 * 后台搜的词，换成多少个字。耗时、token、工具名、场景、想没想这些数照旧。
 */
export function traceWithoutText<Row extends { kind: TraceKind; data: unknown }>(row: Row): Row {
  if (typeof row.data !== "object" || row.data === null) return row;
  if (row.kind === "reply" && "initiative" in row.data) {
    const { initiative, ...rest } = row.data as ReplyTrace;
    return { ...row, data: { ...rest, initiativeChars: initiative?.length ?? 0 } };
  }
  if (row.kind === "search" && "query" in row.data) {
    const { query, ...rest } = row.data as { query?: unknown };
    return { ...row, data: { ...rest, queryChars: typeof query === "string" ? query.length : 0 } };
  }
  return row;
}

/** 每次调用同时记进全局的花费账本（见 spend-book.ts）：这是谁的、记到哪去。 */
export interface SpendSink {
  user: string;
  record: (entries: SpendEntry[]) => void;
  /** 每轮回话的快慢也记进全局账本（见 latency-book.ts）。 */
  latency?: (sample: LatencySample) => void;
}

/** 仪表：每一轮的花费、耗时，和每次主动开口。 */
export const TRACE_MIGRATIONS = defineMigrations("traces", [
  {
    id: 0,
    name: "老表登记（原来在构造函数里建）",
    up(sql) {
      sql`CREATE TABLE IF NOT EXISTS traces (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, kind TEXT NOT NULL, cost REAL NOT NULL, ms INTEGER NOT NULL, data TEXT NOT NULL)`;
      // Sofy 主动开口的每一次，和他多久以后回了话：「懂你、主动找你」唯一量得出来的数。
      sql`CREATE TABLE IF NOT EXISTS outreach (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, kind TEXT NOT NULL, pushed INTEGER NOT NULL, replied_at TEXT)`;
    },
  },
]);

export class TraceStore {
  #sql: Sql;
  #spend: SpendSink | undefined;

  constructor(sql: Sql, spend?: SpendSink) {
    this.#sql = sql;
    this.#spend = spend;
  }

  /** Sofy 主动开口说出了话。 */
  outreach(kind: string, pushed: boolean, now = new Date()) {
    this.#sql`INSERT INTO outreach (at, kind, pushed, replied_at) VALUES (${now.toISOString()}, ${kind}, ${pushed ? 1 : 0}, NULL)`;
    this.#sql`DELETE FROM outreach WHERE id <= (SELECT MAX(id) FROM outreach) - ${KEEP_ROWS}`;
  }

  /** 他说话了：24 小时内还没等到回话的那次主动开口，算他回了。 */
  replied(at: Date) {
    const since = new Date(at.getTime() - REPLY_WINDOW_MS).toISOString();
    this.#sql`UPDATE outreach SET replied_at = ${at.toISOString()} WHERE id = (SELECT id FROM outreach WHERE replied_at IS NULL AND at >= ${since} ORDER BY id DESC LIMIT 1)`;
  }

  /** Sofy 一共主动开口了几次（表里留最近 KEEP_ROWS 条，再早的不算）。 */
  outreachCount(): number {
    return this.#sql<{ n: number }>`SELECT COUNT(*) AS n FROM outreach`[0]?.n ?? 0;
  }

  /** 最近几次主动开口，新的在前：计划那一步看他回没回。 */
  recentOutreach(limit: number): { at: string; kind: string; repliedAt: string | null }[] {
    return this.#sql<{ at: string; kind: string; repliedAt: string | null }>`SELECT at, kind, replied_at AS repliedAt FROM outreach ORDER BY id DESC LIMIT ${limit}`;
  }

  /** 最近 days 天主动开口的回应率，按种类分，和回话要等多久（分钟，中位数）。 */
  outreachSummary(days: number, now = new Date()): Record<string, { count: number; replied: number; rate: number; medianMinutes: number }> {
    const since = new Date(now.getTime() - days * 86_400_000).toISOString();
    // 刚开口不到一天的还没定，不算。
    const settled = new Date(now.getTime() - REPLY_WINDOW_MS).toISOString();
    const rows = this.#sql<{ at: string; kind: string; replied_at: string | null }>`SELECT at, kind, replied_at FROM outreach WHERE at >= ${since} AND (at <= ${settled} OR replied_at IS NOT NULL)`;
    const out: Record<string, { count: number; replied: number; rate: number; medianMinutes: number }> = {};
    for (const kind of new Set(rows.map((row) => row.kind))) {
      const list = rows.filter((row) => row.kind === kind);
      const delays = list.flatMap((row) => (row.replied_at ? [(Date.parse(row.replied_at) - Date.parse(row.at)) / 60_000] : []));
      out[kind] = { count: list.length, replied: delays.length, rate: Math.round((delays.length / list.length) * 100) / 100, medianMinutes: Math.round(quantile(delays, 0.5)) };
    }
    return out;
  }

  /** 一次单独的模型调用（排卡、记忆、表情……）。 */
  call(kind: Exclude<TraceKind, "reply">, usage: Usage, now = new Date()) {
    // DeepSeek 按发请求的时刻分高峰和空闲两档价（见 @sofy/memory 的 pricing.ts）。
    const startedAt = new Date(now.getTime() - usage.ms);
    this.#write(kind, costOf(usage, startedAt), usage.ms, usage, now);
    this.#toLedger([entryFromUsage(kind, this.#spend?.user ?? "", usage, undefined, startedAt)]);
  }

  /**
   * 一件事里的一次调用（见 AgentBase.jobMeter）：钱马上记账、扣钱包；trace 等整件事做完由 job 记一条。
   */
  charge(kind: Exclude<TraceKind, "reply">, usage: Usage, now = new Date()) {
    this.#toLedger([entryFromUsage(kind, this.#spend?.user ?? "", usage, undefined, new Date(now.getTime() - usage.ms))]);
  }

  /**
   * 一件事做完（编一期：挑一次、每张卡各写一次；提前写一篇报告：查一次、写一次）：记一条，花费是每次调用之和（各按自己发请求的时刻
   * 算高峰、空闲价），用量加在一起，耗时从第一次发请求到现在。估「下一次大概要多少钱」按条算（AgentBase.budgetFits），
   * 一条就是一件事，不会被里面的小调用拉低。钱在每次调用时已经由 charge 记过账，这里不再记。
   */
  job(kind: Exclude<TraceKind, "reply">, calls: { usage: Usage; at: Date }[], now = new Date()) {
    if (!calls.length) return;
    const started = Math.min(...calls.map(({ usage, at }) => at.getTime() - usage.ms));
    const cost = calls.reduce((sum, { usage, at }) => sum + costOf(usage, new Date(at.getTime() - usage.ms)), 0);
    const total = (field: "prompt" | "cached" | "completion" | "reasoning") => calls.reduce((sum, { usage }) => sum + usage[field], 0);
    const ms = Math.max(0, now.getTime() - started);
    this.#write(kind, cost, ms, { model: calls[0]!.usage.model, calls: calls.length, prompt: total("prompt"), cached: total("cached"), completion: total("completion"), reasoning: total("reasoning"), ms }, now);
  }

  /**
   * 查了一次资料（DeepSeek 的搜索、读网页，tools/web.ts 每次真发出去都记）：按次计价，算进今天的花费。
   * source 是谁查的（后台盯事、排卡、找视频、写报告、回话），后台盯事每天限次数按它数（countSearches）。
   */
  web(use: WebUse, source: WebSource, now = new Date()) {
    this.#write("search", SEARCH_COST_USD, use.ms, { query: use.query, results: use.results, path: use.path, source }, now);
    this.#toLedger([webSpendEntry(this.#spend?.user ?? "")]);
  }

  /** 今天（UTC）这一处查了几次资料。 */
  countSearches(source: WebSource, now = new Date()): number {
    const day = now.toISOString().slice(0, 10);
    return this.#sql<{ n: number }>`SELECT COUNT(*) AS n FROM traces WHERE kind = 'search' AND at >= ${day} AND json_extract(data, '$.source') = ${source}`[0]?.n ?? 0;
  }

  /** 今天（UTC）这一种记了几次。 */
  countToday(kind: TraceKind, now = new Date()): number {
    const day = now.toISOString().slice(0, 10);
    return this.#sql<{ n: number }>`SELECT COUNT(*) AS n FROM traces WHERE kind = ${kind} AND at >= ${day}`[0]?.n ?? 0;
  }

  reply(trace: ReplyTrace, now = new Date()) {
    const startedAt = new Date(now.getTime() - trace.totalMs);
    const cost = trace.rounds.reduce((sum, round) => sum + costOf(round, startedAt), 0);
    this.#write("reply", cost, trace.totalMs, trace, now);
    this.#toLedger(trace.rounds.map((round) => entryFromUsage("reply", this.#spend?.user ?? "", round, trace.trigger, startedAt)));
    if (!this.#spend?.latency) return;
    try {
      this.#spend.latency({
        user: this.#spend.user,
        trigger: trace.trigger,
        ...(trace.version ? { version: trace.version } : {}),
        ...(trace.versionAt ? { versionAt: trace.versionAt } : {}),
        ...(trace.firstTextMs !== undefined ? { firstTextMs: trace.firstTextMs } : {}),
        totalMs: trace.totalMs,
        contextMs: trace.contextMs,
        rounds: trace.rounds.length,
        prompt: trace.rounds[0]?.prompt ?? 0,
        cached: trace.rounds[0]?.cached ?? 0,
        reasoning: trace.rounds.reduce((sum, round) => sum + round.reasoning, 0),
        tools: [...new Set(trace.tools.map((tool) => tool.name))],
        outcome: trace.outcome,
      });
    } catch (error) {
      log.error("latency.failed", {}, error);
    }
  }

  #toLedger(entries: (SpendEntry | null)[]) {
    if (!this.#spend) return;
    const kept = entries.filter((entry): entry is SpendEntry => entry !== null);
    if (!kept.length) return;
    try {
      this.#spend.record(kept);
    } catch (error) {
      log.error("spend.failed", {}, error);
    }
  }

  /** 这个用户今天（UTC）一共花了多少美元。 */
  spentToday(now = new Date()): number {
    const day = now.toISOString().slice(0, 10);
    return this.#sql<{ total: number | null }>`SELECT SUM(cost) AS total FROM traces WHERE at >= ${day}`[0]?.total ?? 0;
  }

  recent(limit: number, kind?: TraceKind): { at: string; kind: TraceKind; cost: number; ms: number; data: unknown }[] {
    const rows = kind
      ? this.#sql<{ at: string; kind: TraceKind; cost: number; ms: number; data: string }>`SELECT at, kind, cost, ms, data FROM traces WHERE kind = ${kind} ORDER BY id DESC LIMIT ${limit}`
      : this.#sql<{ at: string; kind: TraceKind; cost: number; ms: number; data: string }>`SELECT at, kind, cost, ms, data FROM traces ORDER BY id DESC LIMIT ${limit}`;
    return rows.map((row) => ({ ...row, data: JSON.parse(row.data) as unknown }));
  }

  /** 最近 days 天花得最多的几次（花费看板点开一个账号时看），只给用量和用了什么工具，不带对话内容和查的词。 */
  costly(days: number, limit: number, now = new Date()): { at: string; kind: TraceKind; cny: number; ms: number; detail: CostlyDetail }[] {
    const since = new Date(now.getTime() - days * 86_400_000).toISOString();
    const rows = this.#sql<{ at: string; kind: TraceKind; cost: number; ms: number; data: string }>`SELECT at, kind, cost, ms, data FROM traces WHERE at >= ${since} ORDER BY cost DESC LIMIT ${limit}`;
    return rows.map((row) => ({ at: row.at, kind: row.kind, cny: row.cost * USD_TO_CNY, ms: row.ms, detail: costlyDetail(row.kind, JSON.parse(row.data) as unknown) }));
  }

  /** 最近 days 天按种类汇总：次数、花费、耗时的中位数和 90 分位；回话另算首字时间。 */
  summary(days: number, now = new Date()): Record<string, { count: number; cost: number; p50Ms: number; p90Ms: number; firstTextP50?: number; firstTextP90?: number; cacheHit?: number }> {
    const since = new Date(now.getTime() - days * 86_400_000).toISOString();
    const rows = this.#sql<{ kind: string; cost: number; ms: number; data: string }>`SELECT kind, cost, ms, data FROM traces WHERE at >= ${since}`;
    const out: Record<string, { count: number; cost: number; p50Ms: number; p90Ms: number; firstTextP50?: number; firstTextP90?: number; cacheHit?: number }> = {};
    const groups = new Map<string, typeof rows>();
    for (const row of rows) groups.set(row.kind, [...(groups.get(row.kind) ?? []), row]);
    for (const [kind, list] of groups) {
      const ms = list.map((row) => row.ms);
      const entry: (typeof out)[string] = { count: list.length, cost: list.reduce((sum, row) => sum + row.cost, 0), p50Ms: quantile(ms, 0.5), p90Ms: quantile(ms, 0.9) };
      if (kind === "reply") {
        const traces = list.map((row) => JSON.parse(row.data) as ReplyTrace);
        const first = traces.flatMap((trace) => (trace.firstTextMs !== undefined ? [trace.firstTextMs] : []));
        if (first.length) {
          entry.firstTextP50 = quantile(first, 0.5);
          entry.firstTextP90 = quantile(first, 0.9);
        }
        const prompt = traces.reduce((sum, trace) => sum + trace.rounds.reduce((s, round) => s + round.prompt, 0), 0);
        const cached = traces.reduce((sum, trace) => sum + trace.rounds.reduce((s, round) => s + round.cached, 0), 0);
        if (prompt > 0) entry.cacheHit = Math.round((cached / prompt) * 100) / 100;
      }
      out[kind] = entry;
    }
    return out;
  }

  #write(kind: TraceKind, cost: number, ms: number, data: unknown, now: Date) {
    const json = JSON.stringify(data);
    this.#sql`INSERT INTO traces (at, kind, cost, ms, data) VALUES (${now.toISOString()}, ${kind}, ${cost}, ${Math.round(ms)}, ${json})`;
    this.#sql`DELETE FROM traces WHERE id <= (SELECT MAX(id) FROM traces) - ${KEEP_ROWS}`;
    // 结构化日志（log.ts）：回话一轮记 turn（首字超过 SLOW_MS 的是 turn.slow），别的调用记 model.call。只有数和工具名。
    const reply = kind === "reply" ? summarizeReply(data as ReplyTrace) : null;
    const fields = { kind, user: this.#spend?.user, cost: Number(cost.toFixed(6)), ms: Math.round(ms), ...reply };
    if (reply && (reply.firstTextMs ?? 0) > SLOW_MS) log.warn("turn.slow", fields);
    else log.info(reply ? "turn" : "model.call", fields);
  }
}

/** 主动那一块要的：今天找过他几次、最近几次主动找他。 */
export type TraceReads = Pick<TraceStore, "countToday" | "countSearches" | "recentOutreach">;

export interface CostlyDetail {
  prompt: number;
  cached: number;
  completion: number;
  /** 回话：调了几次模型、用了哪些工具、谁先开口、结果。 */
  rounds?: number;
  tools?: string[];
  trigger?: ReplyTrace["trigger"];
  outcome?: ReplyTrace["outcome"];
  initiative?: string;
}

function costlyDetail(kind: TraceKind, data: unknown): CostlyDetail {
  if (kind === "reply") {
    const trace = data as ReplyTrace;
    return {
      prompt: trace.rounds.reduce((sum, round) => sum + round.prompt, 0),
      cached: trace.rounds.reduce((sum, round) => sum + round.cached, 0),
      completion: trace.rounds.reduce((sum, round) => sum + round.completion, 0),
      rounds: trace.rounds.length,
      tools: [...new Set(trace.tools.map((tool) => tool.name))],
      trigger: trace.trigger,
      outcome: trace.outcome,
      ...(trace.initiative ? { initiative: trace.initiative } : {}),
    };
  }
  if (kind === "search") return { prompt: 0, cached: 0, completion: 0 };
  const usage = data as Partial<Usage>;
  return { prompt: usage.prompt ?? 0, cached: usage.cached ?? 0, completion: usage.completion ?? 0 };
}

function summarizeReply(trace: ReplyTrace) {
  return {
    contextMs: trace.contextMs,
    firstTextMs: trace.firstTextMs,
    rounds: trace.rounds.length,
    prompt: trace.rounds.reduce((sum, round) => sum + round.prompt, 0),
    cached: trace.rounds.reduce((sum, round) => sum + round.cached, 0),
    tools: trace.tools.map((tool) => `${tool.name}${tool.ok ? "" : "!"}`),
    outcome: trace.outcome,
    trigger: trace.trigger,
    version: trace.version?.slice(0, 8),
  };
}

function quantile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
}
