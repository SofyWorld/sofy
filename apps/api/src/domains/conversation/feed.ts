import { defineMigrations, type Sql } from "@sofy/sql";
import type { FeedBody, FeedItem } from "@sofy/protocol";

interface FeedRow {
  seq: number;
  id: string;
  at: string;
  body: string;
}

function toItem(row: FeedRow): FeedItem {
  return { id: row.id, seq: row.seq, at: row.at, body: JSON.parse(row.body) as FeedBody };
}

/** 对话流的表（SofyAgent 和每个 WorldAgent 各一份）。 */
export const FEED_MIGRATIONS = defineMigrations("feed", [
  {
    id: 0,
    name: "老表登记（原来在构造函数里建）",
    up(sql) {
      sql`CREATE TABLE IF NOT EXISTS feed (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL UNIQUE,
        at TEXT NOT NULL,
        body TEXT NOT NULL
      )`;
    },
  },
]);

/**
 * 一条对话流：Sofy 的现实对话和每个世界的对话都是这样存的。序号递增，断线重连时按序号补发。
 */
export class FeedStore {
  private readonly sql: Sql;

  /** 表由 FEED_MIGRATIONS 建（SofyAgent、WorldAgent 起来时跑）。 */
  constructor(sql: Sql) {
    this.sql = sql;
  }

  append(body: FeedBody, id: string = crypto.randomUUID()): FeedItem {
    const at = new Date().toISOString();
    const [row] = this.sql<FeedRow>`INSERT INTO feed (id, at, body) VALUES (${id}, ${at}, ${JSON.stringify(body)})
      RETURNING seq, id, at, body`;
    if (!row) throw new Error("写入对话流失败");
    return toItem(row);
  }

  update(item: FeedItem) {
    this.sql`UPDATE feed SET body = ${JSON.stringify(item.body)} WHERE id = ${item.id}`;
  }

  /**
   * 把一条挪到对话流最后：id 不变，换一个新的序号和时刻。断线的设备按序号补发时会收到它，按新序号排到最后。
   */
  moveToEnd(item: FeedItem): FeedItem {
    this.remove(item.id);
    return this.append(item.body, item.id);
  }

  /** seq 之后有没有他说的话。 */
  hasUserSince(seq: number): boolean {
    return this.sql<{ found: number }>`SELECT EXISTS(SELECT 1 FROM feed WHERE seq > ${seq} AND json_extract(body, '$.type') = 'user') AS found`[0]?.found === 1;
  }

  /** 这个时刻以前他说过话没有。 */
  hasUserBefore(at: string): boolean {
    return this.sql<{ found: number }>`SELECT EXISTS(SELECT 1 FROM feed WHERE at < ${at} AND json_extract(body, '$.type') = 'user') AS found`[0]?.found === 1;
  }

  remove(id: string) {
    this.sql`DELETE FROM feed WHERE id = ${id}`;
  }

  get(id: string): FeedItem | undefined {
    const [row] = this.sql<FeedRow>`SELECT seq, id, at, body FROM feed WHERE id = ${id}`;
    return row ? toItem(row) : undefined;
  }

  since(lastSeq: number): FeedItem[] {
    return this.sql<FeedRow>`SELECT seq, id, at, body FROM feed WHERE seq > ${lastSeq} ORDER BY seq`.map(toItem);
  }

  /** beforeSeq 之前的 limit 条，按时间正序。往上翻历史用。 */
  before(beforeSeq: number, limit: number): FeedItem[] {
    return this.sql<FeedRow>`SELECT seq, id, at, body FROM feed WHERE seq < ${beforeSeq} ORDER BY seq DESC LIMIT ${limit}`.reverse().map(toItem);
  }

  /** seq 之前还有没有条目。 */
  hasBefore(seq: number): boolean {
    return this.sql<{ found: number }>`SELECT EXISTS(SELECT 1 FROM feed WHERE seq < ${seq}) AS found`[0]?.found === 1;
  }

  /** 这个时刻（含）以后的第一条的序号，没有是 null。回话的原文从一天的第一条开始（见 context-day.ts）。 */
  firstSeqSince(at: string): number | null {
    return this.sql<{ seq: number | null }>`SELECT MIN(seq) AS seq FROM feed WHERE at >= ${at}`[0]?.seq ?? null;
  }

  /** 最后一条的序号，一条都没有是 0。 */
  lastSeq(): number {
    return this.sql<{ seq: number | null }>`SELECT MAX(seq) AS seq FROM feed`[0]?.seq ?? 0;
  }

  /** lastSeq 之后有多少条。 */
  countSince(lastSeq: number): number {
    return this.sql<{ count: number }>`SELECT COUNT(*) AS count FROM feed WHERE seq > ${lastSeq}`[0]?.count ?? 0;
  }

  /** 最近的 limit 条，按时间正序。 */
  recent(limit: number): FeedItem[] {
    return this.sql<FeedRow>`SELECT seq, id, at, body FROM feed ORDER BY seq DESC LIMIT ${limit}`.reverse().map(toItem);
  }

  count(): number {
    return this.sql<{ count: number }>`SELECT COUNT(*) AS count FROM feed`[0]?.count ?? 0;
  }

  /** 最早的一条是什么时候：他和 Sofy 从哪天开始的。一条都没有是 null。 */
  firstAt(): string | null {
    return this.sql<{ at: string | null }>`SELECT MIN(at) AS at FROM feed`[0]?.at ?? null;
  }
}

/** 别的领域经 AgentContext 拿到的对话流：按 key 找卡、原地改、挪到最后、读最近几条。 */
export type FeedLog = Pick<FeedStore, "append" | "get" | "hasUserBefore" | "hasUserSince" | "moveToEnd" | "recent" | "remove" | "update">;
