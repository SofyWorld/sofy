import type { Sql } from "@sofy/sql";
import { defineMigrations } from "@sofy/sql";

/**
 * 运行时开关：不发版就能开关一样东西，也是出事时的熔断。
 *
 * 一个开关怎么算（evaluate）：
 * 1. 这个号单独设过（override）就听它的；
 * 2. 设了最低 App 版本（minApp），这台设备的版本比它低就是关（不知道版本的，比如后台自己跑的，不看这条）；
 * 3. 设了比例（percent，0–100）：按号的 id 和开关名算一个固定的桶，桶号小于比例就开（同一个号每次一样，比例调大只会多开、不会把开着的关掉）；
 * 4. 都没设就是开关表里的 enabled；表里没有这一行就是代码里的默认（有的默认看环境变量，比如以前的 BILLING_ENFORCED）。
 *
 * 开关表全局一份，存在花费账本那个实例里（spend.ts 的 SpendLedger），/admin/flags 改。每个 SofyAgent 留一份快照，
 * 一分钟内用快照、过期了在后台再取一次，所以关掉一个熔断一分钟内全站生效；worker 里的路由按号缓存 30 秒（flag-client.ts）。
 * 这个文件不碰 Workers 的东西，Node 里能直接测。
 */

export interface FlagDefinition {
  /** 一句话：开着是什么。 */
  title: string;
  /** 表里没有这一行时开不开。 */
  defaultOn: (env: FlagEnv) => boolean;
  /** hello 时发给 App（App 自己用得上的才发）。 */
  client: boolean;
}

/** 默认值会看的几个环境变量（以前的写死开关）。 */
export type FlagEnv = Partial<Pick<Env, "BILLING_ENFORCED" | "CLOUD_VOICE" | "NEW_CLIENT_SIGNUPS">>;

/**
 * 代码里认得的开关。前五个是熔断（默认开，花钱失控、模型出事时关掉止血）：
 * - proactive：Sofy 主动的事。后台想事情的模型调用（计划、心跳、兴趣、后台搜索，写卡在计划里）和她自己开口
 *   （他打开 App 时先说一句、后台想好的到点说、意图到点）。他自己设的提醒、约好的练习、技能到点照做法办、记忆整理照常。
 * - edition：编近期的一期（早晚各一期，后台最花钱的一块）。要停掉后台全部的花费，proactive、edition 一起关。
 * - cards：后台排卡：长期方块的模型排版，和后台写好的卡往主控台上放。
 * - models：全站的模型调用，最后的刹车：关掉以后每次调用都直接当「联系不上」，回话那边说暂时联系不上。
 * - free_tier：免费用户的总闸：关掉以后没付钱的号不再调模型（聊天说一句今天先歇一下），付过钱的照常。
 * 后面几个是从写死的开关迁进来的，默认照旧（看原来的环境变量）。
 * 表里还可以加代码不认得的名字：那种一律发给 App，给客户端按比例、按版本放新功能用。
 */
export const FLAGS = {
  proactive: { title: "Sofy 主动的事：后台想事情（计划、心跳、兴趣、后台搜索、写卡）和自己开口", defaultOn: () => true, client: false },
  edition: { title: "编「今天」的一期", defaultOn: () => true, client: false },
  cards: { title: "后台排卡：长期方块的排版，后台写好的卡放上主控台", defaultOn: () => true, client: false },
  models: { title: "全站的模型调用（最后的刹车）", defaultOn: () => true, client: false },
  free_tier: { title: "没付钱的号（试用中、用完了）能调模型：关掉就是免费用户的总闸，付过钱的照常", defaultOn: () => true, client: false },
  stories: { title: "故事：Sofy 在对话里发世界的邀请（原 STORIES_ENABLED）", defaultOn: () => false, client: true },
  billing: { title: "按钱包收费，用完就拦（原 BILLING_ENFORCED）", defaultOn: (env) => env.BILLING_ENFORCED === "1", client: true },
  cloud_voice: { title: "云端的声音 /tts（原 CLOUD_VOICE）", defaultOn: (env) => env.CLOUD_VOICE === "on", client: true },
  new_client_signups: { title: "网页版、安卓、Windows 能开新号（原 NEW_CLIENT_SIGNUPS）", defaultOn: (env) => env.NEW_CLIENT_SIGNUPS === "on", client: false },
} satisfies Record<string, FlagDefinition>;

export type KnownFlag = keyof typeof FLAGS;

export const FLAG_NAME = /^[a-z][a-z0-9_]{1,39}$/;

/** 开关表里的一行（都没设的字段是 undefined）。 */
export interface FlagRule {
  name: string;
  enabled?: boolean;
  percent?: number;
  minApp?: string;
  note?: string;
  updatedAt: string;
}

/** 给一个号用的快照：表里的全部规则，加上这个号自己的单独设置。 */
export interface FlagSnapshot {
  rules: FlagRule[];
  overrides: Record<string, boolean>;
}

export interface FlagContext {
  user?: string;
  /** 这台设备的 App 版本（hello 里 client.app），比如「0.1.0 (57)」。 */
  app?: string;
}

/** 版本号按数比：「0.1.10 (3)」比「0.1.9 (80)」新。 */
export function compareVersions(a: string, b: string): number {
  const parts = (version: string) => (version.match(/\d+/g) ?? []).map(Number);
  const left = parts(a);
  const right = parts(b);
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return Math.sign(difference);
  }
  return 0;
}

/** 这个号在这个开关上落在哪个桶（0–99）：同一个号、同一个开关每次一样，不同开关互不相干。 */
export function bucketOf(user: string, name: string): number {
  // FNV-1a，够散、Node 和 Workers 里都是同步的。
  let hash = 0x811c9dc5;
  for (const char of `${name}:${user}`) {
    hash ^= char.codePointAt(0)!;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % 100;
}

export function evaluate(name: string, snapshot: FlagSnapshot | undefined, context: FlagContext, env: FlagEnv): boolean {
  const override = snapshot?.overrides[name];
  if (override !== undefined) return override;
  const rule = snapshot?.rules.find((entry) => entry.name === name);
  if (rule?.minApp && context.app && compareVersions(context.app, rule.minApp) < 0) return false;
  if (rule?.percent !== undefined) return context.user ? bucketOf(context.user, name) < rule.percent : rule.percent >= 100;
  if (rule?.enabled !== undefined) return rule.enabled;
  const definition = (FLAGS as Record<string, FlagDefinition>)[name];
  return definition ? definition.defaultOn(env) : false;
}

/** 发给这台设备的那些：代码里标了 client 的，加上表里有、代码不认得的。 */
export function clientFlags(snapshot: FlagSnapshot | undefined, context: FlagContext, env: FlagEnv): Record<string, boolean> {
  const names = new Set<string>(Object.entries(FLAGS as Record<string, FlagDefinition>).filter(([, definition]) => definition.client).map(([name]) => name));
  for (const rule of snapshot?.rules ?? []) if (!(rule.name in FLAGS)) names.add(rule.name);
  for (const name of Object.keys(snapshot?.overrides ?? {})) if (!(name in FLAGS)) names.add(name);
  return Object.fromEntries([...names].sort().map((name) => [name, evaluate(name, snapshot, context, env)]));
}

export const FLAGS_MIGRATIONS = defineMigrations("flags", [
  {
    id: 1,
    name: "运行时开关和按号的单独设置",
    up: (sql) => {
      sql`CREATE TABLE IF NOT EXISTS flags (name TEXT PRIMARY KEY, enabled INTEGER, percent INTEGER, min_app TEXT, note TEXT, updated_at TEXT NOT NULL)`;
      sql`CREATE TABLE IF NOT EXISTS flag_overrides (name TEXT NOT NULL, user TEXT NOT NULL, enabled INTEGER NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (name, user))`;
    },
  },
]);

/** 改一个开关：给了的字段照改，null 是清掉这一项（回到下一条规则），reset 是整行删掉（回到代码里的默认）。 */
export interface FlagChange {
  name: string;
  enabled?: boolean | null;
  percent?: number | null;
  minApp?: string | null;
  note?: string | null;
  reset?: boolean;
}

export class FlagInputError extends Error {}

type FlagRow = { name: string; enabled: number | null; percent: number | null; min_app: string | null; note: string | null; updated_at: string };

export class FlagBook {
  #sql: Sql;

  constructor(sql: Sql) {
    this.#sql = sql;
  }

  rules(): FlagRule[] {
    return this.#sql<FlagRow>`SELECT name, enabled, percent, min_app, note, updated_at FROM flags ORDER BY name`.map((row) => ({
      name: row.name,
      ...(row.enabled === null ? {} : { enabled: row.enabled === 1 }),
      ...(row.percent === null ? {} : { percent: row.percent }),
      ...(row.min_app === null ? {} : { minApp: row.min_app }),
      ...(row.note === null ? {} : { note: row.note }),
      updatedAt: row.updated_at,
    }));
  }

  snapshot(user?: string): FlagSnapshot {
    const overrides = user ? this.#sql<{ name: string; enabled: number }>`SELECT name, enabled FROM flag_overrides WHERE user = ${user}` : [];
    return { rules: this.rules(), overrides: Object.fromEntries(overrides.map((row) => [row.name, row.enabled === 1])) };
  }

  change(change: FlagChange, now = new Date()): FlagRule | null {
    if (!FLAG_NAME.test(change.name)) throw new FlagInputError(`开关名只用小写字母、数字和 _：${change.name}`);
    if (change.reset) {
      this.#sql`DELETE FROM flags WHERE name = ${change.name}`;
      return null;
    }
    if (change.percent !== undefined && change.percent !== null && !(Number.isInteger(change.percent) && change.percent >= 0 && change.percent <= 100)) throw new FlagInputError("percent 是 0 到 100 的整数");
    if (change.minApp !== undefined && change.minApp !== null && !/\d/.test(change.minApp)) throw new FlagInputError("minApp 要是版本号，比如 0.1.0 或 0.1.0 (57)");
    const current = this.rules().find((rule) => rule.name === change.name);
    const pick = <T>(given: T | null | undefined, kept: T | undefined): T | null => (given === undefined ? (kept ?? null) : given);
    const enabled = pick(change.enabled, current?.enabled);
    const percent = pick(change.percent, current?.percent);
    const minApp = pick(change.minApp?.trim().slice(0, 40), current?.minApp);
    const note = pick(change.note?.trim().slice(0, 200), current?.note);
    this.#sql`INSERT INTO flags (name, enabled, percent, min_app, note, updated_at) VALUES (${change.name}, ${enabled === null ? null : enabled ? 1 : 0}, ${percent}, ${minApp || null}, ${note || null}, ${now.toISOString()})
      ON CONFLICT (name) DO UPDATE SET enabled = excluded.enabled, percent = excluded.percent, min_app = excluded.min_app, note = excluded.note, updated_at = excluded.updated_at`;
    return this.rules().find((rule) => rule.name === change.name) ?? null;
  }

  /** 这个号单独开、单独关；enabled 是 null 就是删掉单独设置。 */
  override(name: string, user: string, enabled: boolean | null, now = new Date()): void {
    if (!FLAG_NAME.test(name)) throw new FlagInputError(`开关名只用小写字母、数字和 _：${name}`);
    if (enabled === null) {
      this.#sql`DELETE FROM flag_overrides WHERE name = ${name} AND user = ${user}`;
      return;
    }
    this.#sql`INSERT INTO flag_overrides (name, user, enabled, updated_at) VALUES (${name}, ${user}, ${enabled ? 1 : 0}, ${now.toISOString()})
      ON CONFLICT (name, user) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at`;
  }

  overrides(): { name: string; user: string; enabled: boolean; updatedAt: string }[] {
    return this.#sql<{ name: string; user: string; enabled: number; updated_at: string }>`SELECT name, user, enabled, updated_at FROM flag_overrides ORDER BY name, updated_at DESC`.map((row) => ({ name: row.name, user: row.user, enabled: row.enabled === 1, updatedAt: row.updated_at }));
  }

  /** 删号、清空数据：他的单独设置删掉。 */
  forget(user: string): void {
    this.#sql`DELETE FROM flag_overrides WHERE user = ${user}`;
  }
}

/** 快照留多久：过了在后台再取一次，取到之前照旧用它。 */
export const FLAG_SNAPSHOT_TTL_MS = 60_000;

/**
 * 全站的那一份（不分号）：给不知道是谁在调的地方用，比如 llm.ts 的 models 熔断。这个 isolate 里谁取到了新快照就更新它。
 * 太久没更新（10 分钟，这个 isolate 里一直没人取）就当不知道，熔断不拦：熔断是尽力而为的刹车，不能因为取不到开关就把模型停了。
 */
let siteWide: { snapshot: FlagSnapshot; at: number } | undefined;

export function noteGlobalFlags(snapshot: FlagSnapshot, now = Date.now()) {
  siteWide = { snapshot: { rules: snapshot.rules, overrides: {} }, at: now };
}

/** 全站这个开关是不是关着（只看表里的规则，不看按号的）。不知道就当开着。 */
export function globallyOff(name: KnownFlag, env: FlagEnv, now = Date.now()): boolean {
  if (!siteWide || now - siteWide.at > 10 * 60_000) return false;
  return !evaluate(name, siteWide.snapshot, {}, env);
}

/** /admin/flags 交来的改动认一遍，不对交回一句给开发者看的话。 */
export function parseFlagChange(body: unknown): { change: FlagChange } | { error: string } {
  if (!body || typeof body !== "object") return { error: "要一个对象：{ name, enabled?, percent?, minApp?, note?, reset? }" };
  const raw = body as Record<string, unknown>;
  if (typeof raw.name !== "string" || !FLAG_NAME.test(raw.name)) return { error: "name 只用小写字母、数字和 _" };
  const change: FlagChange = { name: raw.name };
  if (raw.reset === true) return { change: { ...change, reset: true } };
  if (raw.enabled !== undefined) {
    if (raw.enabled !== null && typeof raw.enabled !== "boolean") return { error: "enabled 是 true、false 或 null" };
    change.enabled = raw.enabled;
  }
  if (raw.percent !== undefined) {
    if (raw.percent !== null && !(typeof raw.percent === "number" && Number.isInteger(raw.percent) && raw.percent >= 0 && raw.percent <= 100)) return { error: "percent 是 0 到 100 的整数或 null" };
    change.percent = raw.percent;
  }
  if (raw.minApp !== undefined) {
    if (raw.minApp !== null && !(typeof raw.minApp === "string" && /\d/.test(raw.minApp))) return { error: "minApp 是版本号（比如 0.1.0 或 0.1.0 (57)）或 null" };
    change.minApp = raw.minApp;
  }
  if (raw.note !== undefined) {
    if (raw.note !== null && typeof raw.note !== "string") return { error: "note 是一句话或 null" };
    change.note = raw.note;
  }
  return { change };
}

/** /admin/flags/override 交来的：{ name, user, enabled }，enabled 是 null 就是删掉单独设置。 */
export function parseFlagOverride(body: unknown, isAccount: (user: string) => boolean): { name: string; user: string; enabled: boolean | null } | { error: string } {
  if (!body || typeof body !== "object") return { error: "要一个对象：{ name, user, enabled }" };
  const { name, user, enabled } = body as Record<string, unknown>;
  if (typeof name !== "string" || !FLAG_NAME.test(name)) return { error: "name 只用小写字母、数字和 _" };
  if (typeof user !== "string" || !isAccount(user)) return { error: "user 要是账号 id" };
  if (enabled !== null && typeof enabled !== "boolean") return { error: "enabled 是 true、false 或 null" };
  return { name, user, enabled };
}
