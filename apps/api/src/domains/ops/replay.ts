import type { CallRecord, ChatMessage, ToolDefinition, Usage } from "../../platform/llm.ts";
import { defineMigrations } from "@sofy/sql";

/**
 * 零成本回放：回放名单上的号每一次模型调用的输入和输出原样记下，
 * 留 14 天。
 * 不调模型、不花钱，是后面每一步提速的尺子。
 *
 * 存法：消息和工具说明按内容哈希各存一份（相邻两次调用大半一样，同一份工具说明每轮都发），每次调用只记顺序、长度和哈希；
 * 照片只留哈希和长度，不留图。删号、清空数据时整个实例的存储一起清（SofyAgent.eraseAccount → destroy），不用另删。
 */

/** 留多少天。 */
export const REPLAY_KEEP_DAYS = 14;
/** 一段内容最多存多少字，再长的截掉（只为不撞上 SQLite 单行的上限，正常的上下文远到不了）。 */
const MAX_BLOB_CHARS = 400_000;
/** 隔多久清一次过期的记录。 */
const PRUNE_EVERY_MS = 3_600_000;

/** env 里配的回放名单（逗号或空白隔开的账号 id），这个号在不在里面。 */
export function replayEnabled(env: Pick<Env, "REPLAY_ACCOUNTS">, userId: string): boolean {
  return (env.REPLAY_ACCOUNTS ?? "").split(/[\s,]+/).some((id) => id.length > 0 && id === userId);
}

/** 同步的内容哈希（两遍 cyrb53，26 位十六进制）：只用来认出两段内容一样，不防人造碰撞。 */
export function contentHash(text: string): string {
  const half = (seed: number) => {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let index = 0; index < text.length; index++) {
      const code = text.charCodeAt(index);
      h1 = Math.imul(h1 ^ code, 2654435761);
      h2 = Math.imul(h2 ^ code, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0").slice(-13);
  };
  return half(1) + half(2);
}

/** 存进去的一条消息：照片换成哈希和长度（data: URL 动辄几百 KB），其余原样。 */
export function storedMessage(message: ChatMessage): string {
  if (message.role !== "user" || typeof message.content === "string") return JSON.stringify(message);
  const content = message.content.map((part) => {
    if (part.type !== "image_url" || !part.image_url.url.startsWith("data:")) return part;
    const url = part.image_url.url;
    return { type: "image_url" as const, image_url: { url: `data:image;sha=${contentHash(url)};chars=${url.length}` } };
  });
  return JSON.stringify({ ...message, content });
}

/** 一次调用的一条消息在记录里的样子：谁说的、多长、内容的哈希。 */
export interface ReplayMessageRef {
  role: ChatMessage["role"];
  hash: string;
  chars: number;
}

/** 一次记下来的模型调用。 */
export interface ReplayCall {
  id: number;
  /** 什么事调的模型（同 trace.ts 的 TraceKind）。回话每一轮一条，同一轮回话的几次调用 turn 一样、round 从 0 数。 */
  kind: string;
  turn?: string;
  round?: number;
  /** 回话是谁先开口的（user、initiative、homecoming）。 */
  trigger?: string;
  startedAt: string;
  params: Record<string, unknown>;
  tools?: { hash: string; names: string[]; chars: number };
  messages: ReplayMessageRef[];
  output: CallRecord["output"];
  usage: Usage;
}

/** 回话这一轮的来历，跟着每一次调用记下。 */
export interface ReplayTurn {
  kind: "reply";
  turn: string;
  round: number;
  trigger: string;
}

type Sql = <T = Record<string, string | number | null>>(strings: TemplateStringsArray, ...values: (string | number | boolean | null)[]) => T[];

/** 回放的两张表（SofyAgent 起来时跑，见 schemas.ts）。表只在回放名单上的号里有数据，别的号是空表。 */
export const REPLAY_MIGRATIONS = defineMigrations("replay", [
  {
    id: 1,
    name: "回放的两张表",
    up: (sql) => {
      sql`CREATE TABLE IF NOT EXISTS replay_call (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL)`;
      sql`CREATE INDEX IF NOT EXISTS replay_call_at ON replay_call (at)`;
      // used_at：最近一次被哪次调用用到。它早于留存期的，留下来的调用都用不到它，可以删。
      sql`CREATE TABLE IF NOT EXISTS replay_blob (hash TEXT PRIMARY KEY, text TEXT NOT NULL, used_at TEXT NOT NULL)`;
    },
  },
]);

/** 表由 REPLAY_MIGRATIONS 建好，这里只读写。 */
export class ReplayStore {
  #sql: Sql;
  #prunedAt = 0;

  constructor(sql: Sql) {
    this.#sql = sql;
  }

  /** 记一次调用。kind 是 trace 的种类；回话的那几轮带上 turn。 */
  record(kind: string, call: CallRecord, turn?: Omit<ReplayTurn, "kind">, now = new Date()) {
    const at = now.toISOString();
    const messages = call.messages.map((message) => {
      const text = storedMessage(message);
      return { role: message.role, hash: this.#blob(text, now), chars: text.length };
    });
    const tools = call.tools?.length ? this.#tools(call.tools, now) : undefined;
    const data: Omit<ReplayCall, "id"> = {
      kind,
      ...(turn ? { turn: turn.turn, round: turn.round, trigger: turn.trigger } : {}),
      startedAt: call.startedAt,
      params: call.params,
      ...(tools ? { tools } : {}),
      messages,
      output: call.output,
      usage: call.usage,
    };
    this.#sql`INSERT INTO replay_call (at, kind, data) VALUES (${at}, ${kind}, ${JSON.stringify(data)})`;
    this.prune(now);
  }

  /**
   * 最近 days 天的调用（新的在前，before 给了就只要比它早的），连着它们用到的内容。只读，给 /admin/replay。
   * kind 给了只要这一种。
   */
  list(options: { days: number; limit: number; before?: number; kind?: string }, now = new Date()): { calls: ReplayCall[]; blobs: Record<string, string>; more: boolean } {
    const since = new Date(now.getTime() - options.days * 86_400_000).toISOString();
    const before = options.before ?? Number.MAX_SAFE_INTEGER;
    const limit = Math.min(Math.max(options.limit, 1), 500);
    const rows = options.kind
      ? this.#sql<{ id: number; data: string }>`SELECT id, data FROM replay_call WHERE at >= ${since} AND id < ${before} AND kind = ${options.kind} ORDER BY id DESC LIMIT ${limit + 1}`
      : this.#sql<{ id: number; data: string }>`SELECT id, data FROM replay_call WHERE at >= ${since} AND id < ${before} ORDER BY id DESC LIMIT ${limit + 1}`;
    const calls = rows.slice(0, limit).map((row) => ({ id: row.id, ...(JSON.parse(row.data) as Omit<ReplayCall, "id">) }));
    const hashes = [...new Set(calls.flatMap((call) => [...call.messages.map((message) => message.hash), ...(call.tools ? [call.tools.hash] : [])]))];
    const blobs: Record<string, string> = {};
    for (const row of this.#sql<{ hash: string; text: string }>`SELECT hash, text FROM replay_blob WHERE hash IN (SELECT value FROM json_each(${JSON.stringify(hashes)}))`) blobs[row.hash] = row.text;
    return { calls, blobs, more: rows.length > limit };
  }

  /** 删掉留存期以外的调用和没人再用的内容。一小时最多清一次。 */
  prune(now = new Date(), force = false) {
    if (!force && now.getTime() - this.#prunedAt < PRUNE_EVERY_MS) return;
    this.#prunedAt = now.getTime();
    const cutoff = now.getTime() - REPLAY_KEEP_DAYS * 86_400_000;
    this.#sql`DELETE FROM replay_call WHERE at < ${new Date(cutoff).toISOString()}`;
    // used_at 一天才往后挪一次，所以内容多留一天：留存期里最早那次调用用到的内容，used_at 最多比它早一天。
    this.#sql`DELETE FROM replay_blob WHERE used_at < ${new Date(cutoff - 86_400_000).toISOString()}`;
  }

  /** 一共记了几次调用、存了几段内容（测试和看板用）。 */
  counts(): { calls: number; blobs: number } {
    return {
      calls: this.#sql<{ n: number }>`SELECT COUNT(*) AS n FROM replay_call`[0]?.n ?? 0,
      blobs: this.#sql<{ n: number }>`SELECT COUNT(*) AS n FROM replay_blob`[0]?.n ?? 0,
    };
  }

  #tools(tools: ToolDefinition[], now: Date): { hash: string; names: string[]; chars: number } {
    const text = JSON.stringify(tools);
    return { hash: this.#blob(text, now), names: tools.map((tool) => tool.function.name), chars: text.length };
  }

  /** 存一段内容（已经有了就只把 used_at 往后挪，一天最多挪一次），返回它的哈希。 */
  #blob(text: string, now: Date): string {
    const kept = text.length > MAX_BLOB_CHARS ? `${text.slice(0, MAX_BLOB_CHARS)}…（截掉了 ${text.length - MAX_BLOB_CHARS} 字）` : text;
    const hash = contentHash(text);
    const at = now.toISOString();
    const dayAgo = new Date(now.getTime() - 86_400_000).toISOString();
    this.#sql`INSERT INTO replay_blob (hash, text, used_at) VALUES (${hash}, ${kept}, ${at})
      ON CONFLICT(hash) DO UPDATE SET used_at = excluded.used_at WHERE replay_blob.used_at < ${dayAgo}`;
    return hash;
  }
}
