import type { Sql } from "@sofy/sql";
import { ModelRequestError, ModelUnavailableError } from "../../platform/llm.ts";
import { defineMigrations } from "@sofy/sql";

/**
 * 服务的健康：模型调用出错的账，和每 10 分钟的定时任务里算的几条告警（spend.ts 的 tick）：
 * 回话失败率、他说话以后首字的 90 分位、模型错误率、新出现的崩溃签名。超过阈值推到 SPEND_ALERT_USER，
 * 同一件事一小时只推一次（SpendBook.raiseEvery，也记在看板「最近的提醒」里）。
 * 这个文件不碰 Workers 的东西，Node 里能直接测。
 */

export const MODEL_ERROR_MIGRATIONS = defineMigrations("model_errors", [
  {
    id: 1,
    name: "模型调用出错的账（按小时、种类、原因合一行）",
    up: (sql) => {
      sql`CREATE TABLE IF NOT EXISTS model_errors (hour TEXT NOT NULL, kind TEXT NOT NULL, reason TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (hour, kind, reason))`;
    },
  },
]);

/** 账留多久。 */
const KEEP_DAYS = 30;

/** 模型调用失败归成哪一类（看板和告警里按它分）。 */
export function modelErrorReason(error: unknown): string {
  if (error instanceof ModelUnavailableError) return "unavailable";
  if (error instanceof ModelRequestError) {
    if (error.status === 0) return "network";
    if (error.status === 504) return "timeout";
    if (error.status === 429 || error.status === 503) return "busy";
    if (error.status === 402) return "balance";
    if (error.status === 401 || error.status === 403) return "auth";
    if (error.status >= 500) return "server";
    if (error.status === 200) return "bad_output";
    return `http_${error.status}`;
  }
  return "other";
}

/** 原因的中文，推送和看板用。 */
export const REASON_NAMES: Record<string, string> = {
  unavailable: "联系不上",
  network: "连不上服务商",
  timeout: "超时",
  busy: "服务商忙",
  balance: "余额不足",
  auth: "密钥不对",
  server: "服务商出错",
  bad_output: "返回的内容不对",
  other: "别的",
};

function hourOf(now: Date): string {
  return `${now.toISOString().slice(0, 13)}:00:00.000Z`;
}

export interface ModelErrorReport {
  total: number;
  byReason: { reason: string; count: number }[];
  byKind: { kind: string; count: number }[];
  /** 最近 48 小时，每小时几次。 */
  hours: { hour: string; count: number }[];
}

export class ModelErrorBook {
  #sql: Sql;

  constructor(sql: Sql) {
    this.#sql = sql;
  }

  record(kind: string, reason: string, now = new Date()) {
    this.#sql`INSERT INTO model_errors (hour, kind, reason, count) VALUES (${hourOf(now)}, ${kind.slice(0, 40)}, ${reason.slice(0, 40)}, 1) ON CONFLICT (hour, kind, reason) DO UPDATE SET count = count + 1`;
    const cutoff = hourOf(new Date(now.getTime() - KEEP_DAYS * 86_400_000));
    this.#sql`DELETE FROM model_errors WHERE hour < ${cutoff}`;
  }

  /** 从 since 所在的整点起出了几次错，按原因。 */
  since(since: Date): { total: number; byReason: Record<string, number> } {
    const rows = this.#sql<{ reason: string; n: number }>`SELECT reason, SUM(count) AS n FROM model_errors WHERE hour >= ${hourOf(since)} GROUP BY reason`;
    return { total: rows.reduce((sum, row) => sum + row.n, 0), byReason: Object.fromEntries(rows.map((row) => [row.reason, row.n])) };
  }

  report(rangeDays: number, now = new Date()): ModelErrorReport {
    const since = hourOf(new Date(now.getTime() - Math.min(Math.max(rangeDays, 1), KEEP_DAYS) * 86_400_000));
    const byReason = this.#sql<{ reason: string; count: number }>`SELECT reason, SUM(count) AS count FROM model_errors WHERE hour >= ${since} GROUP BY reason ORDER BY count DESC`;
    const byKind = this.#sql<{ kind: string; count: number }>`SELECT kind, SUM(count) AS count FROM model_errors WHERE hour >= ${since} GROUP BY kind ORDER BY count DESC`;
    const recent = hourOf(new Date(now.getTime() - 48 * 3_600_000));
    const hours = this.#sql<{ hour: string; count: number }>`SELECT hour, SUM(count) AS count FROM model_errors WHERE hour >= ${recent} GROUP BY hour ORDER BY hour`;
    return { total: byReason.reduce((sum, row) => sum + row.count, 0), byReason, byKind, hours };
  }
}

/** 告警的阈值。都是最近一小时里的。 */
export const OPS_THRESHOLDS = {
  /** 他说话、Sofy 回他的轮数到这么多才看失败率和首字（人少的时候一两轮失败不算事）。 */
  minTurns: 5,
  /** 回话失败的占比、至少失败几轮。 */
  replyFailRate: 0.2,
  minFailed: 2,
  /** 首字 90 分位超过这么多毫秒。1.0 的目标是 8 秒以内，告警按「明显坏了」定。 */
  firstP90Ms: 15_000,
  /** 模型调用至少错几次、占比多少。 */
  minModelErrors: 5,
  modelErrorRate: 0.1,
} as const;

export interface OpsInput {
  /** 最近一小时他说话、Sofy 回他的那些轮（LatencyBook.window）。 */
  replies: { n: number; failed: number; spoke: number; firstP90: number };
  /** 最近一小时（按整点）模型调用：记上账的次数，和出错的次数。 */
  model: { calls: number; errors: number; byReason: Record<string, number> };
  /** 还没推过的新崩溃签名。 */
  newCrashes: { title: string; count: number; versions: string[] }[];
}

export interface OpsAlert {
  /** 同一件事一小时只推一次，按这个认。 */
  key: string;
  message: string;
}

const percent = (value: number) => `${Math.round(value * 100)}%`;

/** 该推哪几条。只看数，推不推、一小时推过没有由调用方管。 */
export function checkOps(input: OpsInput, thresholds: typeof OPS_THRESHOLDS = OPS_THRESHOLDS): OpsAlert[] {
  const alerts: OpsAlert[] = [];
  const { replies, model } = input;
  if (replies.n >= thresholds.minTurns && replies.failed >= thresholds.minFailed && replies.failed / replies.n >= thresholds.replyFailRate) {
    alerts.push({ key: "ops:reply-failed", message: `最近一小时回话失败 ${replies.failed}/${replies.n} 轮（${percent(replies.failed / replies.n)}），去看 /admin/spend 和日志里的 reply.failed` });
  }
  if (replies.spoke >= thresholds.minTurns && replies.firstP90 > thresholds.firstP90Ms) {
    alerts.push({ key: "ops:first-p90", message: `最近一小时首字的 90 分位是 ${(replies.firstP90 / 1000).toFixed(1)} 秒（${replies.spoke} 轮），超过 ${thresholds.firstP90Ms / 1000} 秒` });
  }
  const attempts = model.calls + model.errors;
  if (model.errors >= thresholds.minModelErrors && attempts > 0 && model.errors / attempts >= thresholds.modelErrorRate) {
    const [top] = Object.entries(model.byReason).sort((a, b) => b[1] - a[1]);
    const reason = top ? `，最多的是${REASON_NAMES[top[0]] ?? top[0]}（${top[1]} 次）` : "";
    alerts.push({ key: "ops:model-errors", message: `最近一小时模型调用出错 ${model.errors} 次，占 ${percent(model.errors / attempts)}${reason}` });
  }
  if (input.newCrashes.length === 1) {
    const [crash] = input.newCrashes;
    alerts.push({ key: "ops:new-crash", message: `新的崩溃：${crash!.title}（${crash!.versions.slice(0, 3).join("、") || "版本不明"}，${crash!.count} 次）` });
  } else if (input.newCrashes.length > 1) {
    const top = [...input.newCrashes].sort((a, b) => b.count - a.count)[0]!;
    alerts.push({ key: "ops:new-crash", message: `${input.newCrashes.length} 种新的崩溃，最多的是：${top.title}（${top.count} 次），去看 /admin/spend` });
  }
  return alerts;
}
