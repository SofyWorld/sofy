import { MemoryInputError, type RunLog } from "./runs.ts";
import { json, parseStringArray, type Sql } from "./sql.ts";
import { charLength, mentions } from "./text.ts";
import { DAY_MS, HOUR_MS, addMs, localDay } from "./time.ts";
import {
  INTENT_ACTIONS,
  INTENT_KINDS,
  type Intent,
  type IntentAction,
  type IntentKind,
  type IntentStatus,
} from "./types.ts";

/**
 * 防唠叨的规则写死在这里，不靠模型自觉。
 * TriggerBench（arXiv 2606.23459）发现模型在"该提"和"别乱提"之间会偏向什么都提一下。
 */
export const INTENT_RULES = {
  text: 160,
  keywords: 12,
  /** 每轮最多提几件事。 */
  perTurn: 3,
  /** 提过一次后多久内不再提。 */
  cooldownMs: 24 * HOUR_MS,
  /** 每天最多主动联系几次（推送）。 */
  outreachPerDay: 1,
  /** 到点的意图这么久还没提就作废："面试完问一声"过了两天就没意义了，也免得它每轮都冒出来。 */
  armedTtlMs: 48 * HOUR_MS,
  defaultMaxFires: { reminder: 1, follow_up: 1, prepare: 1, watch: 3, promise: 1 } satisfies Record<IntentKind, number>,
  defaultLifetimeMs: { reminder: 30 * DAY_MS, follow_up: 14 * DAY_MS, prepare: 30 * DAY_MS, watch: 90 * DAY_MS, promise: 30 * DAY_MS } satisfies Record<
    IntentKind,
    number
  >,
} as const;

export interface NewIntent {
  kind: IntentKind;
  text: string;
  action: IntentAction;
  fireAt?: string | null;
  windowFrom?: string | null;
  windowTo?: string | null;
  keywords?: string[];
  situationId?: number | null;
  maxFires?: number;
  expiresAt?: string | null;
}

interface IntentRow {
  id: number;
  kind: string;
  text: string;
  action: string;
  fire_at: string | null;
  window_from: string | null;
  window_to: string | null;
  keywords: string;
  situation_id: number | null;
  status: string;
  fires: number;
  max_fires: number;
  cooldown_until: string | null;
  expires_at: string;
  created_run: number;
}

function toIntent(row: IntentRow): Intent {
  return {
    id: row.id,
    kind: row.kind as IntentKind,
    text: row.text,
    action: row.action as IntentAction,
    fireAt: row.fire_at,
    windowFrom: row.window_from,
    windowTo: row.window_to,
    keywords: parseStringArray(row.keywords),
    situationId: row.situation_id,
    status: row.status as IntentStatus,
    fires: row.fires,
    maxFires: row.max_fires,
    cooldownUntil: row.cooldown_until,
    expiresAt: row.expires_at,
    createdRun: row.created_run,
  };
}

function iso(value: string | null | undefined, field: string): string | null {
  if (value === null || value === undefined) return null;
  const time = Date.parse(value);
  if (Number.isNaN(time)) throw new MemoryInputError(`${field} 不是合法的时间`);
  return new Date(time).toISOString();
}

/** 意图在 `now` 这一刻是否落在有效窗口里。 */
function inWindow(intent: Intent, now: Date): boolean {
  const time = now.toISOString();
  if (intent.windowFrom && time < intent.windowFrom) return false;
  if (intent.windowTo && time > intent.windowTo) return false;
  return true;
}

export interface IntentMatch {
  intent: Intent;
  /** armed：时间到了；keyword：他这句话碰到了触发词。 */
  reason: "armed" | "keyword";
}

/**
 * 意图：Sofy"该主动说的事"。匹配全在代码里，不调模型；模型只看到"这一轮有这几件事可以提"，
 * 提了就用 handled_intent 确认，没提就不算触发。
 */
export class IntentStore {
  readonly #sql: Sql;
  readonly #runs: RunLog;

  constructor(sql: Sql, runs: RunLog) {
    this.#sql = sql;
    this.#runs = runs;
  }

  get(id: number): Intent | null {
    const [row] = this.#sql<IntentRow>`SELECT * FROM memory_intent WHERE id = ${id}`;
    return row ? toIntent(row) : null;
  }

  open(): Intent[] {
    return this.#sql<IntentRow>`SELECT * FROM memory_intent WHERE status IN ('pending', 'armed', 'fired') ORDER BY id`.map(toIntent);
  }

  bySituation(situationId: number): Intent[] {
    return this.#sql<IntentRow>`SELECT * FROM memory_intent WHERE situation_id = ${situationId}
      AND status IN ('pending', 'armed', 'fired') ORDER BY id`.map(toIntent);
  }

  create(runId: number, input: NewIntent, now: Date): Intent {
    if (!(INTENT_KINDS as readonly string[]).includes(input.kind)) throw new MemoryInputError(`kind 只能是 ${INTENT_KINDS.join(" / ")}`);
    if (!(INTENT_ACTIONS as readonly string[]).includes(input.action)) throw new MemoryInputError(`action 只能是 ${INTENT_ACTIONS.join(" / ")}`);
    const text = input.text.trim();
    if (text.length === 0) throw new MemoryInputError("text 不能为空");
    if (charLength(text) > INTENT_RULES.text) throw new MemoryInputError(`text 太长了，不超过 ${INTENT_RULES.text} 字`);
    const keywords = [...new Set((input.keywords ?? []).map((keyword) => keyword.trim()).filter((keyword) => keyword.length > 0))].slice(
      0,
      INTENT_RULES.keywords,
    );
    const fireAt = iso(input.fireAt, "fireAt");
    if (!fireAt && keywords.length === 0) throw new MemoryInputError("意图要么有触发时间，要么有触发词");
    const expiresAt = iso(input.expiresAt, "expiresAt") ?? addMs(fireAt ? new Date(fireAt) : now, INTENT_RULES.defaultLifetimeMs[input.kind]).toISOString();
    if (expiresAt <= now.toISOString()) throw new MemoryInputError("这个意图已经过期了");
    const maxFires = Math.max(1, Math.min(5, Math.round(input.maxFires ?? INTENT_RULES.defaultMaxFires[input.kind])));

    const [row] = this.#sql<IntentRow>`INSERT INTO memory_intent (kind, text, action, fire_at, window_from, window_to, keywords,
        situation_id, status, max_fires, expires_at, created_run, updated_at)
      VALUES (${input.kind}, ${text}, ${input.action}, ${fireAt}, ${iso(input.windowFrom, "windowFrom")}, ${iso(input.windowTo, "windowTo")},
        ${json(keywords)}, ${input.situationId ?? null}, 'pending', ${maxFires}, ${expiresAt}, ${runId}, ${now.toISOString()})
      RETURNING *`;
    if (!row) throw new Error("写入意图失败");
    const intent = toIntent(row);
    this.#runs.record(runId, "add", "intent", intent.id, null, intent);
    return intent;
  }

  /** 下一个要到点的时间，SofyAgent 据此排定时任务。 */
  nextFireAt(): string | null {
    return this.#sql<{ at: string | null }>`SELECT MIN(fire_at) AS at FROM memory_intent WHERE status = 'pending' AND fire_at IS NOT NULL`[0]?.at ?? null;
  }

  /** 到点的定时意图改成 armed，过期的收掉。返回新 armed 的。 */
  tick(now: Date): Intent[] {
    const time = now.toISOString();
    const armedBefore = addMs(now, -INTENT_RULES.armedTtlMs).toISOString();
    this.#sql`UPDATE memory_intent SET status = 'expired', updated_at = ${time}
      WHERE (status IN ('pending', 'armed', 'fired') AND expires_at <= ${time})
         OR (status = 'armed' AND fire_at IS NOT NULL AND fire_at <= ${armedBefore})`;
    return this.#sql<IntentRow>`UPDATE memory_intent SET status = 'armed', updated_at = ${time}
      WHERE status = 'pending' AND fire_at IS NOT NULL AND fire_at <= ${time} RETURNING *`.map(toIntent);
  }

  /** 这一轮可以提的事：先是到点的，再是被这句话触发的，最多 perTurn 件。 */
  match(text: string, now: Date, mentionedNames: string[] = []): IntentMatch[] {
    this.tick(now);
    const time = now.toISOString();
    const cooled = (intent: Intent) => !intent.cooldownUntil || intent.cooldownUntil <= time;
    const open = this.open().filter((intent) => cooled(intent) && inWindow(intent, now));

    const matches: IntentMatch[] = open.filter((intent) => intent.status === "armed").map((intent) => ({ intent, reason: "armed" as const }));
    for (const intent of open) {
      if (intent.status === "armed" || intent.keywords.length === 0) continue;
      // 定时意图在到点之前不靠触发词提前冒出来。
      if (intent.fireAt && intent.fireAt > time) continue;
      const hit = intent.keywords.some((keyword) => mentions(text, keyword) || mentionedNames.some((name) => name.toLowerCase() === keyword.toLowerCase()));
      if (hit) matches.push({ intent, reason: "keyword" });
    }
    return matches.slice(0, INTENT_RULES.perTurn);
  }

  /** 模型确认提过了。到了次数上限就结束，否则进入冷却。 */
  markHandled(runId: number, id: number, now: Date): Intent {
    const before = this.get(id);
    if (!before) throw new MemoryInputError(`没有 id 为 ${id} 的意图`);
    if (!["pending", "armed", "fired"].includes(before.status)) throw new MemoryInputError(`意图 ${id} 已经结束了`);
    const fires = before.fires + 1;
    const status: IntentStatus = fires >= before.maxFires ? "done" : "fired";
    const cooldownUntil = addMs(now, INTENT_RULES.cooldownMs).toISOString();
    this.#sql`UPDATE memory_intent SET fires = ${fires}, status = ${status}, cooldown_until = ${cooldownUntil}, updated_at = ${now.toISOString()}
      WHERE id = ${id}`;
    const after: Intent = { ...before, fires, status, cooldownUntil };
    this.#runs.record(runId, "update", "intent", id, before, after);
    return after;
  }

  cancel(runId: number, id: number, now: Date): Intent | null {
    const before = this.get(id);
    if (!before || !["pending", "armed", "fired"].includes(before.status)) return null;
    this.#sql`UPDATE memory_intent SET status = 'cancelled', updated_at = ${now.toISOString()} WHERE id = ${id}`;
    const after: Intent = { ...before, status: "cancelled" };
    this.#runs.record(runId, "update", "intent", id, before, after);
    return after;
  }

  /** 改写意图的文字（遗忘时抹掉名字用），历史记录里的原文一起清掉。 */
  rewriteText(runId: number, id: number, text: string, now: Date): void {
    this.#sql`UPDATE memory_intent SET text = ${text}, updated_at = ${now.toISOString()} WHERE id = ${id}`;
    this.#runs.scrub("intent", id);
    this.#runs.record(runId, "update", "intent", id, null, null);
  }

  /** 真删，遗忘时用。 */
  remove(runId: number, id: number): void {
    this.#sql`DELETE FROM memory_intent WHERE id = ${id}`;
    this.#runs.scrub("intent", id);
    this.#runs.record(runId, "delete", "intent", id, null, null);
  }

  // MARK: 主动联系的预算

  canReachOut(now: Date, timezone: string): boolean {
    const day = localDay(now, timezone);
    const count = this.#sql<{ count: number }>`SELECT count FROM memory_outreach WHERE day = ${day}`[0]?.count ?? 0;
    return count < INTENT_RULES.outreachPerDay;
  }

  /** 今天因为意图主动找了他几次（和日程里的推送一起算他的每天上限）。 */
  outreachCount(now: Date, timezone: string): number {
    const day = localDay(now, timezone);
    return this.#sql<{ count: number }>`SELECT count FROM memory_outreach WHERE day = ${day}`[0]?.count ?? 0;
  }

  recordOutreach(now: Date, timezone: string): void {
    const day = localDay(now, timezone);
    this.#sql`INSERT INTO memory_outreach (day, count) VALUES (${day}, 1)
      ON CONFLICT(day) DO UPDATE SET count = count + 1`;
  }
}
