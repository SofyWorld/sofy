import { defineMigrations, type MigrationSet } from "@sofy/sql";
import { MEMORY_MIGRATIONS } from "@sofy/memory";
import { APPSTORE_USER_MIGRATIONS } from "../domains/billing/appstore-users.ts";
import { AUDIT_MIGRATIONS } from "../domains/ops/audit-book.ts";
import { DIAGNOSTICS_MIGRATIONS } from "../domains/ops/diagnostics-book.ts";
import { FLAGS_MIGRATIONS } from "../platform/flags.ts";
import { LATENCY_MIGRATIONS } from "../domains/ops/latency-book.ts";
import { MODEL_ERROR_MIGRATIONS } from "../domains/ops/ops-book.ts";
import { GIVEN_MIGRATIONS } from "../domains/edition/given.ts";
import { REPLAY_MIGRATIONS } from "../domains/ops/replay.ts";
import { REPORT_MIGRATIONS } from "../domains/ops/reports.ts";
import { SPEND_MIGRATIONS } from "../domains/billing/spend-book.ts";
import { WISH_MIGRATIONS } from "../domains/ops/wishes.ts";

import { PAIRING_MIGRATIONS } from "../domains/accounts/pairing.ts";
import { CHANNEL_LINK_MIGRATIONS } from "../domains/channels/store.ts";
import { FEED_MIGRATIONS } from "../domains/conversation/feed.ts";
import { FILE_MIGRATIONS } from "../domains/conversation/files.ts";
import { EDITION_MIGRATIONS } from "../domains/edition/edition.ts";
import { FIND_MIGRATIONS } from "../domains/edition/finds.ts";
import { GOAL_MIGRATIONS } from "../domains/goals/goals.ts";
import { CUSTOM_METRIC_MIGRATIONS } from "../domains/health/custom-metrics.ts";
import { HEALTH_MIGRATIONS } from "../domains/health/health.ts";
import { TRACKED_MIGRATIONS } from "../domains/health/tracked.ts";
import { TRACE_MIGRATIONS } from "../domains/ops/trace.ts";
import { ATTENTION_MIGRATIONS } from "../domains/proactive/attention.ts";
import { PROACTIVE_MIGRATIONS } from "../domains/proactive/proactive.ts";
import { SURROUNDINGS_MIGRATIONS } from "../domains/proactive/surroundings.ts";
import { CALENDAR_QUEUE_MIGRATIONS } from "../domains/reminders/calendar-queue.ts";
import { CARD_REPORT_MIGRATIONS } from "../domains/reports/card-report.ts";
import { TASTE_MIGRATIONS } from "../domains/shelf/cards/taste.ts";
import { THING_MEDIA_MIGRATIONS } from "../domains/shelf/playable/store.ts";
import { WEB_CACHE_MIGRATIONS } from "../domains/tools/web-cache.ts";
import { SKILL_MIGRATIONS } from "../domains/skills/skills.ts";
import { PUSH_OWNER_MIGRATIONS } from "../platform/push-devices.ts";

/**
 * 每个 Durable Object 起来时跑的迁移（@sofy/sql 的 migrations.ts）：一个 DO 一张单子，按顺序跑，跑过的记在它自己的 _migrations 表里。
 * 一个 store 的表写成一组（defineMigrations，和 store 放在一起）；DO 自己的几张表写在这个文件里。新的组加进用它的那个 DO 的单子末尾，
 * 同一个 store 用在两个 DO 里（对话流）就两张单子都加。单独放一个文件：各个 DO 的文件引了 cloudflare:workers，Node 里的测试引不了它们。
 *
 * 以前的表原来在构造函数、onStart 里建，都原样登记成了各组的第 0 号（老实例上表早就在，0 号只记一笔）。
 * 领域测试的假上下文（domains/kernel/testing.ts）跑的就是 SOFY_AGENT_MIGRATIONS：单子漏了哪一组，用到它的测试先炸。
 */

const OLD_TABLES = "2026-11-05 老表登记（原来在构造函数、onStart 里建）";

/** SofyAgent 自己的几张表：资料、世界、旅行志、邀请、照片、看过的种子。 */
export const AGENT_TABLE_MIGRATIONS = defineMigrations("agent", [
  {
    id: 0,
    name: OLD_TABLES,
    up(sql) {
      sql`CREATE TABLE IF NOT EXISTS profile (key TEXT PRIMARY KEY, value TEXT NOT NULL)`;
      // 他留下来的世界，世界页"继续"里用。内容由各个 WorldAgent 推过来。
      sql`CREATE TABLE IF NOT EXISTS worlds (id TEXT PRIMARY KEY, summary TEXT NOT NULL, visited_at TEXT NOT NULL)`;
      // 旅行志：每一趟回来时记一条，Sofy 靠它知道你在游戏里经历了什么。
      sql`CREATE TABLE IF NOT EXISTS journeys (id INTEGER PRIMARY KEY AUTOINCREMENT, world_id TEXT NOT NULL, at TEXT NOT NULL, data TEXT NOT NULL)`;
      sql`CREATE TABLE IF NOT EXISTS invites (id TEXT PRIMARY KEY, data TEXT NOT NULL)`;
      // 他发来的照片：JPEG 的 base64，按 id 取。手机已经缩过，一张一两百 KB。
      sql`CREATE TABLE IF NOT EXISTS images (id TEXT PRIMARY KEY, data TEXT NOT NULL, at TEXT NOT NULL)`;
      sql`CREATE TABLE IF NOT EXISTS seen_seeds (seed TEXT PRIMARY KEY, at TEXT NOT NULL)`;
    },
  },
]);

/** 账号目录自己的表：外部身份、验证码、发码和口令输错的限频、同意过的说明。 */
export const ACCOUNT_TABLE_MIGRATIONS = defineMigrations("accounts", [
  {
    id: 0,
    name: OLD_TABLES,
    up(sql) {
      sql`CREATE TABLE IF NOT EXISTS identities (identity TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at TEXT NOT NULL)`;
      // 每个邮箱、手机号同一时间只有一个有效的码，重发就覆盖。
      sql`CREATE TABLE IF NOT EXISTS codes (identity TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0)`;
      // 发送记录，只用来限频。key 是身份或者 "ip:<地址>"。
      sql`CREATE TABLE IF NOT EXISTS code_sends (key TEXT NOT NULL, sent_at INTEGER NOT NULL)`;
      sql`CREATE INDEX IF NOT EXISTS code_sends_key ON code_sends (key, sent_at)`;
      // 固定口令输错的记录，只用来限次数。key 是 "review"、"test"，或者再加上 ":ip:<地址>"。
      sql`CREATE TABLE IF NOT EXISTS secret_failures (key TEXT NOT NULL, at INTEGER NOT NULL)`;
      sql`CREATE INDEX IF NOT EXISTS secret_failures_key ON secret_failures (key, at)`;
      // 他同意把数据交给第三方 AI 的那一版说明（App Store 5.1.2(i)）。跟着账号走：清空数据不清，删号才清。
      sql`CREATE TABLE IF NOT EXISTS consents (user_id TEXT PRIMARY KEY, version TEXT NOT NULL, at TEXT NOT NULL)`;
    },
  },
]);

/** 钱包：加量包按交易号入账，同一笔只入一次；退款时按交易号扣回。 */
export const WALLET_TABLE_MIGRATIONS = defineMigrations("wallet", [
  {
    id: 0,
    name: OLD_TABLES,
    up(sql) {
      sql`CREATE TABLE IF NOT EXISTS packs (transaction_id TEXT PRIMARY KEY, product_id TEXT NOT NULL, cny REAL NOT NULL, at TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0)`;
    },
  },
]);

/** 黏土物件库：写好的物件。 */
export const OBJECT_TABLE_MIGRATIONS = defineMigrations("objects", [
  {
    id: 0,
    name: OLD_TABLES,
    up(sql) {
      sql`CREATE TABLE IF NOT EXISTS objects (name TEXT PRIMARY KEY, spec TEXT NOT NULL, hint TEXT, model TEXT NOT NULL, created_at TEXT NOT NULL)`;
    },
  },
]);

/** 世界：这个世界的整份文档。 */
export const WORLD_TABLE_MIGRATIONS = defineMigrations("world", [
  {
    id: 0,
    name: OLD_TABLES,
    up(sql) {
      sql`CREATE TABLE IF NOT EXISTS doc (key TEXT PRIMARY KEY, value TEXT NOT NULL)`;
    },
  },
]);

/** 花费账本（spend.ts 的 SpendLedger）：花费、想要、回话速度、举报、崩溃和卡顿、模型出错、运行时开关、管理口的审计、正式版用户的名单。 */
export const SPEND_LEDGER_MIGRATIONS: readonly MigrationSet[] = [SPEND_MIGRATIONS, WISH_MIGRATIONS, LATENCY_MIGRATIONS, REPORT_MIGRATIONS, DIAGNOSTICS_MIGRATIONS, MODEL_ERROR_MIGRATIONS, FLAGS_MIGRATIONS, AUDIT_MIGRATIONS, APPSTORE_USER_MIGRATIONS];

/** 账号目录（accounts.ts 的 Accounts）：在构造函数里跑。 */
export const ACCOUNTS_MIGRATIONS: readonly MigrationSet[] = [ACCOUNT_TABLE_MIGRATIONS, PUSH_OWNER_MIGRATIONS, PAIRING_MIGRATIONS, CHANNEL_LINK_MIGRATIONS];

/** 钱包（wallet.ts 的 Wallet），每个号一个：在构造函数里跑。 */
export const WALLET_MIGRATIONS: readonly MigrationSet[] = [WALLET_TABLE_MIGRATIONS];

/** 黏土物件库（clay-objects.ts 的 ObjectLibrary）：在构造函数里跑。 */
export const OBJECT_LIBRARY_MIGRATIONS: readonly MigrationSet[] = [OBJECT_TABLE_MIGRATIONS];

/** 每个人的 Sofy（sofy-agent.ts 的 SofyAgent）：onStart 的第一步。 */
export const SOFY_AGENT_MIGRATIONS: readonly MigrationSet[] = [
  AGENT_TABLE_MIGRATIONS,
  FEED_MIGRATIONS,
  MEMORY_MIGRATIONS,
  FILE_MIGRATIONS,
  EDITION_MIGRATIONS,
  FIND_MIGRATIONS,
  GOAL_MIGRATIONS,
  HEALTH_MIGRATIONS,
  CUSTOM_METRIC_MIGRATIONS,
  TRACKED_MIGRATIONS,
  TRACE_MIGRATIONS,
  ATTENTION_MIGRATIONS,
  PROACTIVE_MIGRATIONS,
  SURROUNDINGS_MIGRATIONS,
  CALENDAR_QUEUE_MIGRATIONS,
  CARD_REPORT_MIGRATIONS,
  TASTE_MIGRATIONS,
  SKILL_MIGRATIONS,
  REPLAY_MIGRATIONS,
  GIVEN_MIGRATIONS,
  THING_MEDIA_MIGRATIONS,
  WEB_CACHE_MIGRATIONS,
];

/** 世界（world-agent.ts 的 WorldAgent）：onStart 里跑。 */
export const WORLD_AGENT_MIGRATIONS: readonly MigrationSet[] = [WORLD_TABLE_MIGRATIONS, FEED_MIGRATIONS];
