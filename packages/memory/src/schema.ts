import { defineMigrations } from "@sofy/sql";
import type { Sql } from "./sql.ts";

/**
 * 记忆用到的表，都加 memory_ 前缀，和 Agent 自己的 feed、profile 等表分开。
 * 表由迁移建（@sofy/sql 的 defineMigrations）：SofyAgent 起来时连同别的组一起跑（apps/api/src/durable/schemas.ts），
 * Memory 的构造函数里不建表。测试里用 testing.ts 的 createMemorySql。
 */
export const SCHEMA_VERSION = 1;

export const MEMORY_MIGRATIONS = defineMigrations("memory", [
  {
    id: 0,
    // 以前 Memory 每次构造都跑一遍这些（都带 IF NOT EXISTS，补列先看列在不在），原样挪进来。
    name: "记忆的表登记进迁移（以前每次构造都建一遍）",
    up(sql) {
      sql`CREATE TABLE IF NOT EXISTS memory_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`;

      sql`CREATE TABLE IF NOT EXISTS memory_run (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        trigger TEXT NOT NULL,
        model TEXT,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        status TEXT NOT NULL,
        tokens_in INTEGER,
        tokens_out INTEGER,
        summary TEXT
      )`;

      sql`CREATE TABLE IF NOT EXISTS memory_item (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL,
        topic TEXT,
        subject_id INTEGER,
        situation_id INTEGER,
        text TEXT NOT NULL,
        detail TEXT,
        lang TEXT NOT NULL,
        valid_from TEXT,
        valid_to TEXT,
        observed_at TEXT NOT NULL,
        importance INTEGER NOT NULL DEFAULT 5,
        confidence TEXT NOT NULL,
        origin TEXT NOT NULL,
        sensitivity TEXT NOT NULL DEFAULT 'normal',
        status TEXT NOT NULL DEFAULT 'active',
        superseded_by INTEGER,
        pinned INTEGER NOT NULL DEFAULT 0,
        created_run INTEGER NOT NULL,
        updated_at TEXT NOT NULL
      )`;
      sql`CREATE INDEX IF NOT EXISTS memory_item_status ON memory_item (status, kind)`;
      sql`CREATE INDEX IF NOT EXISTS memory_item_subject ON memory_item (subject_id)`;
      sql`CREATE INDEX IF NOT EXISTS memory_item_situation ON memory_item (situation_id)`;
      sql`CREATE INDEX IF NOT EXISTS memory_item_topic ON memory_item (topic)`;

      // 出处只指向他自己说的话（feed 里 user 类型的条目）。
      sql`CREATE TABLE IF NOT EXISTS memory_source (
        item_id INTEGER NOT NULL,
        seq INTEGER NOT NULL,
        PRIMARY KEY (item_id, seq)
      )`;
      sql`CREATE INDEX IF NOT EXISTS memory_source_seq ON memory_source (seq)`;

      sql`CREATE TABLE IF NOT EXISTS memory_person (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        aliases TEXT NOT NULL DEFAULT '[]',
        relation TEXT,
        created_at TEXT NOT NULL,
        created_run INTEGER NOT NULL
      )`;
      // 这个人归在哪一类（家人、同事……），模型记人时一起写，主控台按它给人分组。
      if (!sql<{ name: string }>`SELECT name FROM pragma_table_info('memory_person')`.some((column) => column.name === "circle")) {
        sql`ALTER TABLE memory_person ADD COLUMN circle TEXT`;
      }

      sql`CREATE TABLE IF NOT EXISTS memory_segment (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        seq_from INTEGER NOT NULL,
        seq_to INTEGER NOT NULL,
        started_at TEXT NOT NULL,
        ended_at TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        no_memory INTEGER NOT NULL DEFAULT 0,
        origin TEXT NOT NULL DEFAULT 'user',
        needs_rewrite INTEGER NOT NULL DEFAULT 0,
        created_run INTEGER NOT NULL
      )`;
      sql`CREATE INDEX IF NOT EXISTS memory_segment_range ON memory_segment (seq_from, seq_to)`;

      // 他说过的话的副本，供 recall 按时间搜原话。不碰 Agent 的 feed 表。
      sql`CREATE TABLE IF NOT EXISTS memory_utterance (
        seq INTEGER PRIMARY KEY,
        at TEXT NOT NULL,
        text TEXT NOT NULL,
        from_choice INTEGER NOT NULL DEFAULT 0
      )`;

      sql`CREATE TABLE IF NOT EXISTS memory_intent (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL,
        text TEXT NOT NULL,
        action TEXT NOT NULL,
        fire_at TEXT,
        window_from TEXT,
        window_to TEXT,
        keywords TEXT NOT NULL DEFAULT '[]',
        situation_id INTEGER,
        status TEXT NOT NULL,
        fires INTEGER NOT NULL DEFAULT 0,
        max_fires INTEGER NOT NULL DEFAULT 1,
        cooldown_until TEXT,
        expires_at TEXT NOT NULL,
        created_run INTEGER NOT NULL,
        updated_at TEXT NOT NULL
      )`;
      sql`CREATE INDEX IF NOT EXISTS memory_intent_status ON memory_intent (status, fire_at)`;

      // 每一次改动都记下来，可以撤回。遗忘时把相关行里的原文清掉。
      sql`CREATE TABLE IF NOT EXISTS memory_op (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id INTEGER NOT NULL,
        op TEXT NOT NULL,
        target TEXT NOT NULL,
        target_id INTEGER NOT NULL,
        before TEXT,
        after TEXT
      )`;
      sql`CREATE INDEX IF NOT EXISTS memory_op_run ON memory_op (run_id)`;
      sql`CREATE INDEX IF NOT EXISTS memory_op_target ON memory_op (target, target_id)`;

      // 向量存成 base64 的 Float32Array。Agent 的 sql 只能绑定字符串和数字，存不了 BLOB。
      sql`CREATE TABLE IF NOT EXISTS memory_vector (
        key TEXT PRIMARY KEY,
        model TEXT NOT NULL,
        data TEXT NOT NULL
      )`;

      // 按会话冻结的画像，保住前缀缓存。
      sql`CREATE TABLE IF NOT EXISTS memory_snapshot (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL,
        text TEXT NOT NULL,
        item_ids TEXT NOT NULL
      )`;

      // 每句回复用到了哪些记忆，客户端长按能看到。
      sql`CREATE TABLE IF NOT EXISTS memory_reply_context (
        feed_seq INTEGER PRIMARY KEY,
        item_ids TEXT NOT NULL,
        segment_ids TEXT NOT NULL,
        intent_ids TEXT NOT NULL
      )`;

      // 每天主动联系的次数，防唠叨。
      sql`CREATE TABLE IF NOT EXISTS memory_outreach (day TEXT PRIMARY KEY, count INTEGER NOT NULL)`;

      sql`CREATE VIRTUAL TABLE IF NOT EXISTS memory_item_fts USING fts5(body, tokenize = 'unicode61')`;
      sql`CREATE VIRTUAL TABLE IF NOT EXISTS memory_segment_fts USING fts5(body, tokenize = 'unicode61')`;
      sql`CREATE VIRTUAL TABLE IF NOT EXISTS memory_utterance_fts USING fts5(body, tokenize = 'unicode61')`;

      sql`INSERT INTO memory_meta (key, value) VALUES ('schema_version', ${String(SCHEMA_VERSION)})
        ON CONFLICT(key) DO UPDATE SET value = excluded.value`;
    },
  },
]);

export function getMeta(sql: Sql, key: string): string | null {
  return sql<{ value: string }>`SELECT value FROM memory_meta WHERE key = ${key}`[0]?.value ?? null;
}

export function setMeta(sql: Sql, key: string, value: string): void {
  sql`INSERT INTO memory_meta (key, value) VALUES (${key}, ${value})
    ON CONFLICT(key) DO UPDATE SET value = excluded.value`;
}
