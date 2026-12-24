import { json, type Sql, type SqlValue } from "./sql.ts";
import { RUN_TRIGGERS, type MemoryRun, type RunStatus, type RunTrigger } from "./types.ts";

/** 记忆里出了不该出的输入（参数不合法、目标不存在）。消息可以原样交给模型让它改。 */
export class MemoryInputError extends Error {}

export type OpTarget = "item" | "person" | "segment" | "intent";
export type OpKind = "add" | "update" | "supersede" | "expire" | "delete" | "restore";

export interface OpRecord {
  id: number;
  runId: number;
  op: OpKind;
  target: OpTarget;
  targetId: number;
  before: unknown;
  after: unknown;
}

interface RunRow {
  id: number;
  trigger: string;
  model: string | null;
  started_at: string;
  finished_at: string | null;
  status: string;
  tokens_in: number | null;
  tokens_out: number | null;
  summary: string | null;
}

interface OpRow {
  id: number;
  run_id: number;
  op: string;
  target: string;
  target_id: number;
  before: string | null;
  after: string | null;
}

function parseLogged(value: string | null): unknown {
  if (value === null) return null;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

function toRun(row: RunRow): MemoryRun {
  const trigger = (RUN_TRIGGERS as readonly string[]).includes(row.trigger) ? (row.trigger as RunTrigger) : "turn";
  return {
    id: row.id,
    trigger,
    model: row.model,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    status: row.status as RunStatus,
    tokensIn: row.tokens_in,
    tokensOut: row.tokens_out,
    summary: row.summary,
  };
}

/**
 * 写入记录：每次写记忆（回话时、一段对话收尾、夜间整理、用户手动改）都是一次 run，
 * run 里的每个改动是一条 op，带改动前后的整行，用来撤回和给人看。
 */
export class RunLog {
  readonly #sql: Sql;

  constructor(sql: Sql) {
    this.#sql = sql;
  }

  begin(trigger: RunTrigger, now: Date, model: string | null = null): number {
    const [row] = this.#sql<{ id: number }>`INSERT INTO memory_run (trigger, model, started_at, status)
      VALUES (${trigger}, ${model}, ${now.toISOString()}, 'running') RETURNING id`;
    if (!row) throw new Error("写入记录创建失败");
    return row.id;
  }

  finish(
    id: number,
    result: { status: Exclude<RunStatus, "running">; summary?: string | null; tokensIn?: number | null; tokensOut?: number | null },
    now: Date,
  ): void {
    this.#sql`UPDATE memory_run SET status = ${result.status}, summary = ${result.summary ?? null},
      tokens_in = ${result.tokensIn ?? null}, tokens_out = ${result.tokensOut ?? null}, finished_at = ${now.toISOString()}
      WHERE id = ${id}`;
  }

  get(id: number): MemoryRun | null {
    const [row] = this.#sql<RunRow>`SELECT * FROM memory_run WHERE id = ${id}`;
    return row ? toRun(row) : null;
  }

  recent(limit: number, triggers?: RunTrigger[]): MemoryRun[] {
    const rows = triggers
      ? this.#sql<RunRow>`SELECT * FROM memory_run WHERE trigger IN (SELECT value FROM json_each(${json(triggers)}))
          ORDER BY id DESC LIMIT ${limit}`
      : this.#sql<RunRow>`SELECT * FROM memory_run ORDER BY id DESC LIMIT ${limit}`;
    return rows.map(toRun);
  }

  record(runId: number, op: OpKind, target: OpTarget, targetId: number, before: unknown, after: unknown): void {
    const beforeText: SqlValue = before === null || before === undefined ? null : json(before);
    const afterText: SqlValue = after === null || after === undefined ? null : json(after);
    this.#sql`INSERT INTO memory_op (run_id, op, target, target_id, before, after)
      VALUES (${runId}, ${op}, ${target}, ${targetId}, ${beforeText}, ${afterText})`;
  }

  ops(runId: number): OpRecord[] {
    return this.#sql<OpRow>`SELECT * FROM memory_op WHERE run_id = ${runId} ORDER BY id`.map((row) => ({
      id: row.id,
      runId: row.run_id,
      op: row.op as OpKind,
      target: row.target as OpTarget,
      targetId: row.target_id,
      before: parseLogged(row.before),
      after: parseLogged(row.after),
    }));
  }

  /** 遗忘时调用：把这个对象在所有历史记录里的内容清掉，只留下"某时删过一条"的事实。 */
  scrub(target: OpTarget, targetId: number): void {
    this.#sql`UPDATE memory_op SET before = NULL, after = NULL WHERE target = ${target} AND target_id = ${targetId}`;
  }
}
