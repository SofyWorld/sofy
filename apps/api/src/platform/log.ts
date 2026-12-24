import { createHmac } from "node:crypto";

/**
 * 结构化日志：一条日志是一个对象，Workers Logs 里能按字段筛、按字段统计。
 *
 *   log.info("turn", { user: this.name, ms: 3200, outcome: "spoke" });
 *   log.error("reply.failed", { user: this.name, stage: "streaming" }, error);
 *
 * 每条都带：事件名（event）、这一版的版本号（version，前 8 位）。user 给账号 id，记下来的是它的哈希（同一个人每次一样，
 * 看不出是谁）。值只收数、布尔和短字符串（长的截到 160 个字）。
 *
 * 规矩：不写他说的话、卡上的字、模型的回答、搜的词。只写 id、长度、类别、耗时和数。要查原话去 /admin 的排查接口（有审计）。
 *
 * 版本号和哈希的钥匙从 useLog(env) 拿：worker 的 fetch、scheduled 和各个 DO 起来时调一次（和 cards/resolve.ts 的 useMediaKeys 一样）。
 * 没调过（Node 里的测试）版本是空的，哈希用一把固定的钥匙。
 */

export type LogValue = string | number | boolean | null | undefined;
export type LogFields = Record<string, LogValue | readonly string[]>;
type Level = "info" | "warn" | "error";

const MAX_TEXT = 160;
const MAX_LIST = 12;

let version = "";
let hashKey = "sofy-log-local";

export function useLog(env: { AUTH_SECRET?: string; CF_VERSION_METADATA?: { id: string } }) {
  if (env.CF_VERSION_METADATA?.id) version = env.CF_VERSION_METADATA.id.slice(0, 8);
  if (env.AUTH_SECRET) hashKey = env.AUTH_SECRET;
}

/**
 * 账号 id 的哈希：HMAC-SHA256（钥匙是 AUTH_SECRET），取前 16 位。同一个人每次一样，没有钥匙算不回去。
 * 存进全局账本的（崩溃诊断）也用它，删号时用同一把钥匙算出来再删。
 */
export function userHash(userId: string, key = hashKey): string {
  return createHmac("sha256", key).update(`user:${userId}`).digest("hex").slice(0, 16);
}

/** 错误交给日志时只留：类名、说明（截短）、栈的前几行。 */
export function errorFields(error: unknown): LogFields {
  if (!(error instanceof Error)) return { error: typeof error, message: clip(String(error)) };
  const status = (error as { status?: unknown }).status;
  return {
    error: error.constructor.name || error.name,
    message: clip(error.message),
    ...(typeof status === "number" ? { status } : {}),
    stack: (error.stack ?? "").split("\n").slice(1, 5).map((line) => line.trim()).join(" | ").slice(0, 400),
  };
}

function clip(text: string): string {
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text;
}

/** 拼出要打的那一条（单独拿出来好测）。 */
export function logEntry(level: Level, event: string, fields: LogFields = {}, error?: unknown): Record<string, unknown> {
  const entry: Record<string, unknown> = { event, level, ...(version ? { version } : {}) };
  for (const [key, value] of Object.entries({ ...fields, ...(error === undefined ? {} : errorFields(error)) })) {
    if (value === undefined) continue;
    if (key === "user" && typeof value === "string") entry.user = userHash(value);
    else if (typeof value === "string") entry[key] = key === "stack" ? value : clip(value);
    else if (Array.isArray(value)) entry[key] = value.slice(0, MAX_LIST).map((item) => clip(String(item)));
    else entry[key] = value;
  }
  return entry;
}

export const log = {
  info(event: string, fields?: LogFields) {
    console.log(logEntry("info", event, fields));
  },
  warn(event: string, fields?: LogFields, error?: unknown) {
    console.warn(logEntry("warn", event, fields, error));
  },
  error(event: string, fields?: LogFields, error?: unknown) {
    console.error(logEntry("error", event, fields, error));
  },
};
