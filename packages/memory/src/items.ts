import { MemoryInputError, type RunLog } from "./runs.ts";
import { bool, json, type Sql } from "./sql.ts";
import { buildMatchQuery, charLength, detectLang, segmentForIndex } from "./text.ts";
import {
  CONFIDENCES,
  ITEM_KINDS,
  ITEM_STATUSES,
  ORIGINS,
  type Confidence,
  type ItemKind,
  type ItemStatus,
  type MemoryItem,
  type Origin,
  type Sensitivity,
} from "./types.ts";

export const ITEM_LIMITS = {
  text: 200,
  detail: 600,
  topic: 80,
} as const;

export interface NewItem {
  kind: ItemKind;
  text: string;
  detail?: string | null;
  topic?: string | null;
  subjectId?: number | null;
  situationId?: number | null;
  validFrom?: string | null;
  validTo?: string | null;
  importance?: number;
  confidence: Confidence;
  origin: Origin;
  sensitivity?: Sensitivity;
  status?: ItemStatus;
  pinned?: boolean;
  /** 出处：他说的话在 feed 里的序号。迁移和手动编辑以外不能为空。 */
  sources: number[];
}

export interface ItemPatch {
  text?: string;
  detail?: string | null;
  topic?: string | null;
  situationId?: number | null;
  validFrom?: string | null;
  validTo?: string | null;
  importance?: number;
  status?: ItemStatus;
  pinned?: boolean;
  sensitivity?: Sensitivity;
  confidence?: Confidence;
}

interface ItemRow {
  id: number;
  kind: string;
  topic: string | null;
  subject_id: number | null;
  situation_id: number | null;
  text: string;
  detail: string | null;
  lang: string;
  valid_from: string | null;
  valid_to: string | null;
  observed_at: string;
  importance: number;
  confidence: string;
  origin: string;
  sensitivity: string;
  status: string;
  superseded_by: number | null;
  pinned: number;
  created_run: number;
  updated_at: string;
}

function toItem(row: ItemRow): MemoryItem {
  return {
    id: row.id,
    kind: row.kind as ItemKind,
    topic: row.topic,
    subjectId: row.subject_id,
    situationId: row.situation_id,
    text: row.text,
    detail: row.detail,
    lang: row.lang,
    validFrom: row.valid_from,
    validTo: row.valid_to,
    observedAt: row.observed_at,
    importance: row.importance,
    confidence: row.confidence as Confidence,
    origin: row.origin as Origin,
    sensitivity: row.sensitivity === "sensitive" ? "sensitive" : "normal",
    status: row.status as ItemStatus,
    supersededBy: row.superseded_by,
    pinned: bool(row.pinned),
    createdRun: row.created_run,
    updatedAt: row.updated_at,
  };
}

function oneOf<T extends string>(value: string, allowed: readonly T[], field: string): T {
  if (!(allowed as readonly string[]).includes(value)) throw new MemoryInputError(`${field} 只能是 ${allowed.join(" / ")}`);
  return value as T;
}

function cleanText(value: string, field: string, max: number): string {
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (trimmed.length === 0) throw new MemoryInputError(`${field} 不能为空`);
  if (charLength(trimmed) > max) throw new MemoryInputError(`${field} 太长了，不超过 ${max} 字`);
  return trimmed;
}

function cleanOptional(value: string | null | undefined, field: string, max: number): string | null {
  if (value === null || value === undefined || value.trim().length === 0) return null;
  return cleanText(value, field, max);
}

function cleanImportance(value: number | undefined): number {
  if (value === undefined) return 5;
  if (!Number.isFinite(value)) throw new MemoryInputError("importance 必须是 1 到 10 的数字");
  return Math.min(10, Math.max(1, Math.round(value)));
}

function cleanIso(value: string | null | undefined, field: string): string | null {
  if (value === null || value === undefined) return null;
  const time = Date.parse(value);
  if (Number.isNaN(time)) throw new MemoryInputError(`${field} 不是合法的时间`);
  return new Date(time).toISOString();
}

/**
 * 记忆条目的读写。全文索引和出处在这里同步维护，每个改动都记进 RunLog。
 * 这一层只管存，不判断该不该存：规则校验在 ops.ts，遗忘的连带处理在 memory.ts。
 */
export class ItemStore {
  readonly #sql: Sql;
  readonly #runs: RunLog;
  /** 索引里带上人名，搜"妈妈"能搜到关于她的条目。由 Memory 注入，避免两个 store 互相依赖。 */
  readonly #personLabel: (personId: number) => string;

  constructor(sql: Sql, runs: RunLog, personLabel: (personId: number) => string) {
    this.#sql = sql;
    this.#runs = runs;
    this.#personLabel = personLabel;
  }

  get(id: number): MemoryItem | null {
    const [row] = this.#sql<ItemRow>`SELECT * FROM memory_item WHERE id = ${id}`;
    return row ? toItem(row) : null;
  }

  getMany(ids: number[]): MemoryItem[] {
    if (ids.length === 0) return [];
    return this.#sql<ItemRow>`SELECT * FROM memory_item WHERE id IN (SELECT value FROM json_each(${json(ids)})) ORDER BY id`.map(toItem);
  }

  list(filter: { statuses?: ItemStatus[]; kinds?: ItemKind[] } = {}): MemoryItem[] {
    const statuses = filter.statuses ?? ["active"];
    const kinds = filter.kinds ?? [...ITEM_KINDS];
    return this.#sql<ItemRow>`SELECT * FROM memory_item
      WHERE status IN (SELECT value FROM json_each(${json(statuses)}))
        AND kind IN (SELECT value FROM json_each(${json(kinds)}))
      ORDER BY id`.map(toItem);
  }

  count(statuses: ItemStatus[] = ["active"]): number {
    return this.#sql<{ count: number }>`SELECT COUNT(*) AS count FROM memory_item
      WHERE status IN (SELECT value FROM json_each(${json(statuses)}))`[0]?.count ?? 0;
  }

  bySubject(personId: number, statuses: ItemStatus[] = ["active"]): MemoryItem[] {
    return this.#sql<ItemRow>`SELECT * FROM memory_item WHERE subject_id = ${personId}
      AND status IN (SELECT value FROM json_each(${json(statuses)})) ORDER BY id`.map(toItem);
  }

  bySituation(situationId: number, statuses: ItemStatus[] = ["active"]): MemoryItem[] {
    return this.#sql<ItemRow>`SELECT * FROM memory_item WHERE situation_id = ${situationId}
      AND status IN (SELECT value FROM json_each(${json(statuses)})) ORDER BY COALESCE(valid_from, observed_at), id`.map(toItem);
  }

  byTopic(topic: string): MemoryItem[] {
    return this.#sql<ItemRow>`SELECT * FROM memory_item WHERE topic = ${topic} AND status IN ('active', 'candidate') ORDER BY id`.map(toItem);
  }

  /** 被取代的前任，按时间倒序。回答"以前在哪"用。 */
  history(id: number): MemoryItem[] {
    return this.#sql<ItemRow>`SELECT * FROM memory_item WHERE superseded_by = ${id}`.flatMap((row) => {
      const previous = toItem(row);
      return [previous, ...this.history(previous.id)];
    });
  }

  sources(id: number): number[] {
    return this.#sql<{ seq: number }>`SELECT seq FROM memory_source WHERE item_id = ${id} ORDER BY seq`.map((row) => row.seq);
  }

  /** 出处落在这段序号里的条目。 */
  idsWithSourcesIn(seqFrom: number, seqTo: number): number[] {
    return this.#sql<{ item_id: number }>`SELECT DISTINCT item_id FROM memory_source WHERE seq BETWEEN ${seqFrom} AND ${seqTo}`.map(
      (row) => row.item_id,
    );
  }

  add(runId: number, input: NewItem, now: Date): MemoryItem {
    const kind = oneOf(input.kind, ITEM_KINDS, "kind");
    const confidence = oneOf(input.confidence, CONFIDENCES, "confidence");
    const origin = oneOf(input.origin, ORIGINS, "origin");
    const status = oneOf(input.status ?? "active", ITEM_STATUSES, "status");
    const text = cleanText(input.text, "text", ITEM_LIMITS.text);
    const detail = cleanOptional(input.detail, "detail", ITEM_LIMITS.detail);
    const topic = cleanOptional(input.topic, "topic", ITEM_LIMITS.topic);
    const stamp = now.toISOString();

    const [row] = this.#sql<ItemRow>`INSERT INTO memory_item (kind, topic, subject_id, situation_id, text, detail, lang,
        valid_from, valid_to, observed_at, importance, confidence, origin, sensitivity, status, pinned, created_run, updated_at)
      VALUES (${kind}, ${topic}, ${input.subjectId ?? null}, ${input.situationId ?? null}, ${text}, ${detail}, ${detectLang(text)},
        ${cleanIso(input.validFrom, "validFrom")}, ${cleanIso(input.validTo, "validTo")}, ${stamp}, ${cleanImportance(input.importance)},
        ${confidence}, ${origin}, ${input.sensitivity ?? "normal"}, ${status}, ${input.pinned ? 1 : 0}, ${runId}, ${stamp})
      RETURNING *`;
    if (!row) throw new Error("写入记忆失败");
    const item = toItem(row);
    this.addSources(item.id, input.sources);
    this.#index(item);
    this.#runs.record(runId, "add", "item", item.id, null, { ...item, sources: input.sources });
    return item;
  }

  addSources(id: number, seqs: number[]): void {
    for (const seq of new Set(seqs)) {
      this.#sql`INSERT INTO memory_source (item_id, seq) VALUES (${id}, ${seq}) ON CONFLICT DO NOTHING`;
    }
  }

  update(runId: number, id: number, patch: ItemPatch, now: Date, sources: number[] = []): MemoryItem {
    const before = this.get(id);
    if (!before) throw new MemoryInputError(`没有 id 为 ${id} 的记忆`);
    const next: MemoryItem = {
      ...before,
      text: patch.text === undefined ? before.text : cleanText(patch.text, "text", ITEM_LIMITS.text),
      detail: patch.detail === undefined ? before.detail : cleanOptional(patch.detail, "detail", ITEM_LIMITS.detail),
      topic: patch.topic === undefined ? before.topic : cleanOptional(patch.topic, "topic", ITEM_LIMITS.topic),
      situationId: patch.situationId === undefined ? before.situationId : patch.situationId,
      validFrom: patch.validFrom === undefined ? before.validFrom : cleanIso(patch.validFrom, "validFrom"),
      validTo: patch.validTo === undefined ? before.validTo : cleanIso(patch.validTo, "validTo"),
      importance: patch.importance === undefined ? before.importance : cleanImportance(patch.importance),
      status: patch.status === undefined ? before.status : oneOf(patch.status, ITEM_STATUSES, "status"),
      pinned: patch.pinned ?? before.pinned,
      sensitivity: patch.sensitivity ?? before.sensitivity,
      confidence: patch.confidence === undefined ? before.confidence : oneOf(patch.confidence, CONFIDENCES, "confidence"),
      updatedAt: now.toISOString(),
    };
    this.#write(next);
    this.addSources(id, sources);
    if (next.text !== before.text || next.detail !== before.detail) {
      this.#index(next);
      // 内容变了，旧向量作废，下次补算。
      this.#sql`DELETE FROM memory_vector WHERE key = ${`item:${id}`}`;
    }
    this.#runs.record(runId, "update", "item", id, before, { ...next, addedSources: sources });
    return next;
  }

  /**
   * 新条目取代旧条目：旧的标成 superseded 并指向新的，历史保留，"以前呢"还答得出。
   * kind、topic、subject、situation 默认沿用旧的。
   */
  supersede(runId: number, oldId: number, input: Partial<NewItem> & { text: string; sources: number[] }, now: Date): MemoryItem {
    const old = this.get(oldId);
    if (!old) throw new MemoryInputError(`没有 id 为 ${oldId} 的记忆`);
    if (old.status === "superseded") throw new MemoryInputError(`记忆 ${oldId} 已经被取代过了`);
    const replacement = this.add(
      runId,
      {
        kind: input.kind ?? old.kind,
        text: input.text,
        detail: input.detail === undefined ? old.detail : input.detail,
        topic: input.topic === undefined ? old.topic : input.topic,
        subjectId: input.subjectId === undefined ? old.subjectId : input.subjectId,
        situationId: input.situationId === undefined ? old.situationId : input.situationId,
        validFrom: input.validFrom ?? null,
        validTo: input.validTo ?? null,
        importance: input.importance ?? old.importance,
        confidence: input.confidence ?? old.confidence,
        origin: input.origin ?? old.origin,
        sensitivity: input.sensitivity ?? old.sensitivity,
        status: input.status ?? "active",
        pinned: old.pinned,
        sources: input.sources,
      },
      now,
    );
    const retired: MemoryItem = { ...old, status: "superseded", supersededBy: replacement.id, pinned: false, updatedAt: now.toISOString() };
    this.#write(retired);
    // 挂在旧近况下的事件跟着搬到新的近况上。
    if (old.kind === "situation") {
      this.#sql`UPDATE memory_item SET situation_id = ${replacement.id} WHERE situation_id = ${old.id}`;
    }
    this.#runs.record(runId, "supersede", "item", old.id, old, retired);
    return replacement;
  }

  /** 真删：行、出处、索引、向量都去掉，历史记录里的原文也清掉。 */
  remove(runId: number, id: number): MemoryItem | null {
    const item = this.get(id);
    if (!item) return null;
    this.#sql`DELETE FROM memory_item WHERE id = ${id}`;
    this.#sql`DELETE FROM memory_source WHERE item_id = ${id}`;
    this.#sql`DELETE FROM memory_item_fts WHERE rowid = ${id}`;
    this.#sql`DELETE FROM memory_vector WHERE key = ${`item:${id}`}`;
    this.#sql`UPDATE memory_item SET situation_id = NULL WHERE situation_id = ${id}`;
    this.#sql`UPDATE memory_item SET superseded_by = NULL WHERE superseded_by = ${id}`;
    this.#runs.scrub("item", id);
    this.#runs.record(runId, "delete", "item", id, null, null);
    return item;
  }

  /** 撤回用：把记录里的整行原样写回（同一个 id）。 */
  restore(runId: number, item: MemoryItem, sources: number[]): void {
    this.#sql`INSERT INTO memory_item (id, kind, topic, subject_id, situation_id, text, detail, lang, valid_from, valid_to,
        observed_at, importance, confidence, origin, sensitivity, status, superseded_by, pinned, created_run, updated_at)
      VALUES (${item.id}, ${item.kind}, ${item.topic}, ${item.subjectId}, ${item.situationId}, ${item.text}, ${item.detail},
        ${item.lang}, ${item.validFrom}, ${item.validTo}, ${item.observedAt}, ${item.importance}, ${item.confidence},
        ${item.origin}, ${item.sensitivity}, ${item.status}, ${item.supersededBy}, ${item.pinned ? 1 : 0}, ${item.createdRun},
        ${item.updatedAt})
      ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, topic = excluded.topic, subject_id = excluded.subject_id,
        situation_id = excluded.situation_id, text = excluded.text, detail = excluded.detail, valid_from = excluded.valid_from,
        valid_to = excluded.valid_to, importance = excluded.importance, confidence = excluded.confidence,
        sensitivity = excluded.sensitivity, status = excluded.status, superseded_by = excluded.superseded_by,
        pinned = excluded.pinned, updated_at = excluded.updated_at`;
    this.addSources(item.id, sources);
    this.#index(item);
    this.#runs.record(runId, "restore", "item", item.id, null, item);
  }

  /** 全文检索，返回 id 和名次（0 最相关）。 */
  search(query: string, limit: number, statuses: ItemStatus[] = ["active"]): { id: number; rank: number }[] {
    const match = buildMatchQuery(query);
    if (!match) return [];
    const rows = this.#sql<{ id: number }>`SELECT memory_item.id AS id FROM memory_item_fts
      JOIN memory_item ON memory_item.id = memory_item_fts.rowid
      WHERE memory_item_fts MATCH ${match}
        AND memory_item.status IN (SELECT value FROM json_each(${json(statuses)}))
      ORDER BY bm25(memory_item_fts) LIMIT ${limit}`;
    return rows.map((row, rank) => ({ id: row.id, rank }));
  }

  /** 人名改了之后重建索引。 */
  reindexSubject(personId: number): void {
    for (const item of this.bySubject(personId, [...ITEM_STATUSES])) this.#index(item);
  }

  #write(item: MemoryItem): void {
    this.#sql`UPDATE memory_item SET topic = ${item.topic}, situation_id = ${item.situationId}, text = ${item.text},
      detail = ${item.detail}, lang = ${detectLang(item.text)}, valid_from = ${item.validFrom}, valid_to = ${item.validTo},
      importance = ${item.importance}, confidence = ${item.confidence}, sensitivity = ${item.sensitivity}, status = ${item.status},
      superseded_by = ${item.supersededBy}, pinned = ${item.pinned ? 1 : 0}, updated_at = ${item.updatedAt}
      WHERE id = ${item.id}`;
  }

  #index(item: MemoryItem): void {
    const subject = item.subjectId === null ? "" : this.#personLabel(item.subjectId);
    const body = segmentForIndex([item.text, item.detail ?? "", subject].join(" "));
    this.#sql`DELETE FROM memory_item_fts WHERE rowid = ${item.id}`;
    this.#sql`INSERT INTO memory_item_fts (rowid, body) VALUES (${item.id}, ${body})`;
  }
}
