import assert from "node:assert/strict";
import { test } from "node:test";
import { runMigrations, type MigrationSet } from "@sofy/sql";
import { createTestDb } from "@sofy/sql/testing";
import { ACCOUNTS_MIGRATIONS, OBJECT_LIBRARY_MIGRATIONS, SOFY_AGENT_MIGRATIONS, SPEND_LEDGER_MIGRATIONS, WALLET_MIGRATIONS, WORLD_AGENT_MIGRATIONS } from "./schemas.ts";

const tables = (db: ReturnType<typeof createTestDb>) => db.sql<{ name: string }>`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`.map((row) => row.name);

const LISTS: Record<string, readonly MigrationSet[]> = {
  SofyAgent: SOFY_AGENT_MIGRATIONS,
  WorldAgent: WORLD_AGENT_MIGRATIONS,
  Accounts: ACCOUNTS_MIGRATIONS,
  Wallet: WALLET_MIGRATIONS,
  ObjectLibrary: OBJECT_LIBRARY_MIGRATIONS,
  SpendLedger: SPEND_LEDGER_MIGRATIONS,
};

test("每个 DO 的单子：空库上跑得通，再跑一次什么都不做", () => {
  for (const [name, sets] of Object.entries(LISTS)) {
    const db = createTestDb();
    assert.ok(runMigrations(db, sets).length > 0, name);
    assert.deepEqual(runMigrations(db, sets), [], name);
  }
});

test("第 0 号能在老实例上再跑一遍：表早就在（以前构造函数建的），建表带 IF NOT EXISTS、补列先看列在不在", () => {
  for (const [name, sets] of Object.entries(LISTS)) {
    const db = createTestDb();
    runMigrations(db, sets);
    // 老实例：表都在，_migrations 里却什么都没记。
    db.sql`DELETE FROM _migrations WHERE id = 0`;
    assert.doesNotThrow(() => runMigrations(db, sets.map((set) => ({ ...set, migrations: set.migrations.filter((migration) => migration.id === 0) }))), name);
  }
});

test("SofyAgent 的表都由迁移建：对话流、记忆、健康、主动、技能……一张不少", () => {
  const db = createTestDb();
  runMigrations(db, SOFY_AGENT_MIGRATIONS);
  const names = tables(db);
  for (const table of ["profile", "feed", "memory_item", "files", "hub_edition", "finds", "goals", "goal_reviews", "health_samples", "custom_metric", "health_tracked", "traces", "card_attention", "proactive_agenda", "weather", "calendar_pending", "card_reports", "card_shelf", "user_skills", "skill_runs", "replay_call", "hub_given"]) {
    assert.ok(names.includes(table), `${table} 没建`);
  }
});

test("花费账本：几本账的表都由迁移建，老实例（表早就有）照样过", () => {
  const fresh = createTestDb();
  runMigrations(fresh, SPEND_LEDGER_MIGRATIONS);
  assert.deepEqual(tables(fresh), ["_migrations", "admin_audit", "alerts", "appstore_users", "balance", "diagnostic_days", "diagnostic_signatures", "diagnostics", "flag_overrides", "flags", "free_usage", "model_errors", "reply_latency", "reports", "sqlite_sequence", "usage", "wishes"]);
  // 迁移以前的老实例：构造函数早就建过这些表，有数据。
  const old = createTestDb();
  old.sql`CREATE TABLE usage (hour TEXT NOT NULL, kind TEXT NOT NULL, category TEXT NOT NULL, user TEXT NOT NULL, model TEXT NOT NULL, calls INTEGER NOT NULL, prompt INTEGER NOT NULL, cached INTEGER NOT NULL, completion INTEGER NOT NULL, cny REAL NOT NULL, PRIMARY KEY (hour, kind, category, user, model))`;
  old.sql`INSERT INTO usage VALUES ('2026-11-04T10', 'reply', 'live', 'u', 'deepseek:deepseek-flash', 1, 10, 0, 5, 0.01)`;
  old.sql`CREATE TABLE chat_views (id INTEGER)`;
  runMigrations(old, SPEND_LEDGER_MIGRATIONS);
  assert.equal(old.sql<{ n: number }>`SELECT COUNT(*) AS n FROM usage`[0]!.n, 1);
  assert.ok(!tables(old).includes("chat_views"));
});
