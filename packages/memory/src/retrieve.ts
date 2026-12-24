import type { Memory } from "./memory.ts";
import type { TimeRange, Utterance } from "./segments.ts";
import { DAY_MS } from "./time.ts";
import type { MemoryItem, Segment } from "./types.ts";

/** 新近度衰减的半衰期。 */
export const RECENCY_HALF_LIFE_MS = 30 * DAY_MS;
/** 向量相似度低于这个不算命中。 */
const VECTOR_FLOOR = 0.35;
/** 倒数名次融合（RRF）的常数。 */
const RRF_K = 60;

export type Lane = "person" | "fulltext" | "vector" | "situation";

export interface ItemHit {
  item: MemoryItem;
  score: number;
  lanes: Lane[];
}

export interface RetrieveOptions {
  now: Date;
  limit?: number;
  /** 这句话的向量。没有就只走全文和人名两条道。 */
  queryVector?: number[] | null;
  embedderModel?: string | null;
}

/**
 * 只有这些来源能被自动注入。世界里带回来的、外部数据源、系统产生的，只能被显式检索。
 * 见设计文档 8.1。
 */
function autoInjectable(item: MemoryItem): boolean {
  return item.status === "active" && (item.origin === "user" || item.origin === "import");
}

function recency(item: MemoryItem, now: Date): number {
  const anchor = Date.parse(item.updatedAt) || Date.parse(item.observedAt);
  const age = Math.max(0, now.getTime() - anchor);
  return Math.pow(0.5, age / RECENCY_HALF_LIFE_MS);
}

function importanceWeight(item: MemoryItem): number {
  return 0.5 + item.importance / 10;
}

/**
 * 常规道：每轮都跑，不调生成模型。
 * - 人名：这句话里提到谁，就把关于谁的条目拿出来。最便宜也最准。
 * - 全文：汉字两两成词的 bm25。
 * - 向量：换了说法的同一件事。
 * - 近况：命中某条近况时，带上挂在它下面的事件。
 * 各道按名次做倒数名次融合，再乘新近度和重要度。
 */
export function retrieveItems(memory: Memory, text: string, options: RetrieveOptions): ItemHit[] {
  const limit = options.limit ?? 5;
  const lanes = new Map<number, { rrf: number; lanes: Set<Lane> }>();
  const add = (id: number, rank: number, lane: Lane) => {
    const entry = lanes.get(id) ?? { rrf: 0, lanes: new Set<Lane>() };
    entry.rrf += 1 / (RRF_K + rank);
    entry.lanes.add(lane);
    lanes.set(id, entry);
  };

  const mentioned = memory.people.mentionedIn(text);
  mentioned
    .flatMap((person) => memory.items.bySubject(person.id))
    .sort((a, b) => b.importance - a.importance)
    .forEach((item, rank) => add(item.id, rank, "person"));

  for (const { id, rank } of memory.items.search(text, 20)) add(id, rank, "fulltext");

  if (options.queryVector && options.embedderModel) {
    memory.vectors
      .nearest(options.queryVector, "item:", options.embedderModel, 20)
      .filter((hit) => hit.score >= VECTOR_FLOOR)
      .forEach((hit, rank) => add(hit.id, rank, "vector"));
  }

  // 命中近况时，带上它最近的进展。
  for (const id of [...lanes.keys()]) {
    const item = memory.items.get(id);
    if (item?.kind !== "situation") continue;
    memory.items
      .bySituation(id)
      .slice(-3)
      .forEach((event, rank) => add(event.id, rank + 1, "situation"));
  }

  const hits: ItemHit[] = [];
  const items = memory.items.getMany([...lanes.keys()]);
  for (const item of items) {
    if (!autoInjectable(item)) continue;
    const entry = lanes.get(item.id);
    if (!entry) continue;
    hits.push({ item, score: entry.rrf * recency(item, options.now) * importanceWeight(item), lanes: [...entry.lanes] });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

export interface RecallResult {
  segments: Segment[];
  utterances: Utterance[];
}

/**
 * 深度道：按时间范围搜以前的段落摘要和原话，返回带日期的结果。recall 工具用这个。
 */
export function recall(
  memory: Memory,
  query: string,
  range: TimeRange,
  options: { limit?: number; queryVector?: number[] | null; embedderModel?: string | null } = {},
): RecallResult {
  const limit = options.limit ?? 4;
  const segments = new Map<number, Segment>();
  for (const segment of memory.segments.search(query, range, limit)) segments.set(segment.id, segment);
  if (options.queryVector && options.embedderModel && segments.size < limit) {
    const allowed = new Set(memory.segments.between(range).map((segment) => segment.id));
    const nearest = memory.vectors.nearest(options.queryVector, "segment:", options.embedderModel, limit, allowed);
    for (const segment of memory.segments.getMany(nearest.filter((hit) => hit.score >= VECTOR_FLOOR).map((hit) => hit.id))) {
      if (!segment.noMemory) segments.set(segment.id, segment);
    }
  }
  const utterances = memory.segments.searchUtterances(query, range, limit * 2).filter((utterance) => !inNoMemorySegment(memory, utterance.seq));
  return { segments: [...segments.values()].slice(0, limit), utterances };
}

function inNoMemorySegment(memory: Memory, seq: number): boolean {
  return (
    memory.sql<{ id: number }>`SELECT id FROM memory_segment WHERE no_memory = 1 AND ${seq} BETWEEN seq_from AND seq_to LIMIT 1`.length > 0
  );
}
