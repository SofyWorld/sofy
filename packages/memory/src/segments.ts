import { MemoryInputError, type RunLog } from "./runs.ts";
import { bool, json, type Sql } from "./sql.ts";
import { buildMatchQuery, segmentForIndex } from "./text.ts";
import { addMs, nextLocalHour } from "./time.ts";
import type { Origin, Segment } from "./types.ts";

/** 他最后一句话之后空闲这么久，这段对话就算结束。 */
export const SEGMENT_IDLE_MS = 30 * 60_000;
/** 跨过本地这个钟点，也算一段结束，同时是夜间整理的时间。 */
export const DAY_BOUNDARY_HOUR = 4;
/** 一段对话很长时，不等结束，每这么多句他说的话先提取一次。 */
export const INCREMENTAL_EXTRACTION_TURNS = 30;

export const SEGMENT_LIMITS = { title: 60, summary: 800 } as const;

/** 这段对话该在什么时候收尾：空闲 30 分钟，或者跨过本地凌晨 4 点，取先到的。 */
export function segmentCloseAt(lastUserAt: Date, timezone: string, idleMs: number = SEGMENT_IDLE_MS): Date {
  const idle = addMs(lastUserAt, idleMs);
  const boundary = nextLocalHour(lastUserAt, DAY_BOUNDARY_HOUR, timezone);
  return idle.getTime() <= boundary.getTime() ? idle : boundary;
}

/** 夜间整理的时间：本地凌晨 4 点过 5 分，在那一刻的段落收尾之后。 */
export function nightlyAt(after: Date, timezone: string): Date {
  return addMs(nextLocalHour(after, DAY_BOUNDARY_HOUR, timezone), 5 * 60_000);
}

interface SegmentRow {
  id: number;
  seq_from: number;
  seq_to: number;
  started_at: string;
  ended_at: string;
  title: string;
  summary: string;
  no_memory: number;
  origin: string;
  needs_rewrite: number;
}

function toSegment(row: SegmentRow): Segment {
  return {
    id: row.id,
    seqFrom: row.seq_from,
    seqTo: row.seq_to,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    title: row.title,
    summary: row.summary,
    noMemory: bool(row.no_memory),
    origin: row.origin as Origin,
    needsRewrite: bool(row.needs_rewrite),
  };
}

export interface Utterance {
  seq: number;
  at: string;
  text: string;
  fromChoice: boolean;
}

export interface TimeRange {
  /** ISO 时间，含。 */
  from?: string | null;
  /** ISO 时间，含。 */
  to?: string | null;
}

/**
 * 一段段对话的摘要，加上他说过的话的副本（只为按时间搜原话）。
 */
export class SegmentStore {
  readonly #sql: Sql;
  readonly #runs: RunLog;

  constructor(sql: Sql, runs: RunLog) {
    this.#sql = sql;
    this.#runs = runs;
  }

  // MARK: 他说过的话

  /** SofyAgent 每写一条 user 消息就调一次。 */
  indexUtterance(seq: number, at: string, text: string, fromChoice = false): void {
    this.#sql`INSERT INTO memory_utterance (seq, at, text, from_choice) VALUES (${seq}, ${at}, ${text}, ${fromChoice ? 1 : 0})
      ON CONFLICT(seq) DO UPDATE SET at = excluded.at, text = excluded.text, from_choice = excluded.from_choice`;
    this.#indexText(seq, text);
  }

  /** 忘掉一个人时，副本里他的名字抹掉。 */
  rewriteUtterance(seq: number, text: string): void {
    this.#sql`UPDATE memory_utterance SET text = ${text} WHERE seq = ${seq}`;
    this.#indexText(seq, text);
  }

  #indexText(seq: number, text: string): void {
    this.#sql`DELETE FROM memory_utterance_fts WHERE rowid = ${seq}`;
    this.#sql`INSERT INTO memory_utterance_fts (rowid, body) VALUES (${seq}, ${segmentForIndex(text)})`;
  }

  utterances(seqFrom: number, seqTo: number): Utterance[] {
    return this.#sql<{ seq: number; at: string; text: string; from_choice: number }>`SELECT * FROM memory_utterance
      WHERE seq BETWEEN ${seqFrom} AND ${seqTo} ORDER BY seq`.map((row) => ({
      seq: row.seq,
      at: row.at,
      text: row.text,
      fromChoice: bool(row.from_choice),
    }));
  }

  utteranceSeqsSince(seqExclusive: number): number[] {
    return this.#sql<{ seq: number }>`SELECT seq FROM memory_utterance WHERE seq > ${seqExclusive} ORDER BY seq`.map((row) => row.seq);
  }

  searchUtterances(query: string, range: TimeRange, limit: number): Utterance[] {
    const match = buildMatchQuery(query);
    if (!match) return [];
    return this.#sql<{ seq: number; at: string; text: string; from_choice: number }>`SELECT u.* FROM memory_utterance_fts f
      JOIN memory_utterance u ON u.seq = f.rowid
      WHERE memory_utterance_fts MATCH ${match}
        AND u.at >= ${range.from ?? ""} AND u.at <= ${range.to ?? "9999"}
      ORDER BY bm25(memory_utterance_fts) LIMIT ${limit}`.map((row) => ({
      seq: row.seq,
      at: row.at,
      text: row.text,
      fromChoice: bool(row.from_choice),
    }));
  }

  removeUtterances(seqs: number[]): void {
    if (seqs.length === 0) return;
    this.#sql`DELETE FROM memory_utterance WHERE seq IN (SELECT value FROM json_each(${json(seqs)}))`;
    this.#sql`DELETE FROM memory_utterance_fts WHERE rowid IN (SELECT value FROM json_each(${json(seqs)}))`;
  }

  // MARK: 段落

  create(
    runId: number,
    input: { seqFrom: number; seqTo: number; startedAt: string; endedAt: string; title: string; summary: string; noMemory?: boolean; origin?: Origin },
  ): Segment {
    if (input.seqTo < input.seqFrom) throw new MemoryInputError("段落的结束序号不能小于开始序号");
    const title = input.title.trim().slice(0, SEGMENT_LIMITS.title);
    const summary = input.summary.trim().slice(0, SEGMENT_LIMITS.summary);
    const [row] = this.#sql<SegmentRow>`INSERT INTO memory_segment (seq_from, seq_to, started_at, ended_at, title, summary,
        no_memory, origin, created_run)
      VALUES (${input.seqFrom}, ${input.seqTo}, ${input.startedAt}, ${input.endedAt}, ${title}, ${summary},
        ${input.noMemory ? 1 : 0}, ${input.origin ?? "user"}, ${runId})
      RETURNING *`;
    if (!row) throw new Error("写入段落失败");
    const segment = toSegment(row);
    this.#index(segment);
    this.#runs.record(runId, "add", "segment", segment.id, null, segment);
    return segment;
  }

  get(id: number): Segment | null {
    const [row] = this.#sql<SegmentRow>`SELECT * FROM memory_segment WHERE id = ${id}`;
    return row ? toSegment(row) : null;
  }

  getMany(ids: number[]): Segment[] {
    if (ids.length === 0) return [];
    return this.#sql<SegmentRow>`SELECT * FROM memory_segment WHERE id IN (SELECT value FROM json_each(${json(ids)})) ORDER BY id`.map(
      toSegment,
    );
  }

  /** 最近几段，新的在后。 */
  /** 最近 limit 段，按时间正序。startedBefore 给了就只要在这条序号之前开始的段（回话的原文从它开始，前面的才要摘要）。 */
  recent(limit: number, startedBefore?: number): Segment[] {
    const rows = startedBefore === undefined
      ? this.#sql<SegmentRow>`SELECT * FROM memory_segment ORDER BY seq_to DESC LIMIT ${limit}`
      : this.#sql<SegmentRow>`SELECT * FROM memory_segment WHERE seq_from < ${startedBefore} ORDER BY seq_to DESC LIMIT ${limit}`;
    return rows.map(toSegment).reverse();
  }

  between(range: TimeRange): Segment[] {
    return this.#sql<SegmentRow>`SELECT * FROM memory_segment
      WHERE ended_at >= ${range.from ?? ""} AND started_at <= ${range.to ?? "9999"} ORDER BY seq_from`.map(toSegment);
  }

  /** 已经收尾到哪条序号。 */
  lastSeqTo(): number {
    return this.#sql<{ seq: number | null }>`SELECT MAX(seq_to) AS seq FROM memory_segment`[0]?.seq ?? 0;
  }

  search(query: string, range: TimeRange, limit: number): Segment[] {
    const match = buildMatchQuery(query);
    if (!match) return [];
    return this.#sql<SegmentRow>`SELECT s.* FROM memory_segment_fts f JOIN memory_segment s ON s.id = f.rowid
      WHERE memory_segment_fts MATCH ${match} AND s.no_memory = 0
        AND s.ended_at >= ${range.from ?? ""} AND s.started_at <= ${range.to ?? "9999"}
      ORDER BY bm25(memory_segment_fts) LIMIT ${limit}`.map(toSegment);
  }

  /** 提到某个人的段落（按名字全文检索），遗忘这个人时用。 */
  mentioning(names: string[]): Segment[] {
    const ids = new Set<number>();
    for (const name of names) for (const segment of this.search(name, {}, 200)) ids.add(segment.id);
    return this.getMany([...ids]);
  }

  rewrite(runId: number, id: number, title: string, summary: string): void {
    const before = this.get(id);
    if (!before) throw new MemoryInputError(`没有 id 为 ${id} 的段落`);
    const after: Segment = { ...before, title: title.trim().slice(0, SEGMENT_LIMITS.title), summary: summary.trim().slice(0, SEGMENT_LIMITS.summary), needsRewrite: false };
    this.#sql`UPDATE memory_segment SET title = ${after.title}, summary = ${after.summary}, needs_rewrite = 0 WHERE id = ${id}`;
    this.#sql`DELETE FROM memory_vector WHERE key = ${`segment:${id}`}`;
    this.#index(after);
    this.#runs.scrub("segment", id);
    this.#runs.record(runId, "update", "segment", id, null, null);
  }

  remove(runId: number, id: number): Segment | null {
    const segment = this.get(id);
    if (!segment) return null;
    this.#sql`DELETE FROM memory_segment WHERE id = ${id}`;
    this.#sql`DELETE FROM memory_segment_fts WHERE rowid = ${id}`;
    this.#sql`DELETE FROM memory_vector WHERE key = ${`segment:${id}`}`;
    this.#runs.scrub("segment", id);
    this.#runs.record(runId, "delete", "segment", id, null, null);
    return segment;
  }

  #index(segment: Segment): void {
    this.#sql`DELETE FROM memory_segment_fts WHERE rowid = ${segment.id}`;
    if (segment.noMemory) return;
    this.#sql`INSERT INTO memory_segment_fts (rowid, body) VALUES (${segment.id}, ${segmentForIndex(`${segment.title} ${segment.summary}`)})`;
  }
}
