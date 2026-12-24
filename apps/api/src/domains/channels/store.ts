import { randomSecret } from "../../platform/secrets.ts";
import { defineMigrations } from "@sofy/sql";

/**
 * 外面的聊天软件（Telegram、Discord、Slack，见 channels/index.ts）里的账号对应到哪个 Sofy 用户。
 * 全局一份，存在 Accounts（"directory"）里，这里只管表和规则。
 *
 * 连接：他在工具页点「连接」，他的 SofyAgent 在这里开一个一次性的连接码（10 分钟），码跟着他去那边：
 * Telegram 是 /start 后面那串，Discord、Slack 是 OAuth 的 state。那边认出他是谁以后拿码来认领，码随即作废。
 * 一个 Sofy 用户在每个软件上只连一个账号，同一个外部账号也只连一个 Sofy 用户：重新连就换掉旧的。
 */

export const CHANNEL_CODE_TTL_MS = 10 * 60_000;
/** 一个人一小时最多开几次连接码。 */
export const CHANNEL_CODES_PER_HOUR = 20;

export type ChannelCodeState = "pending" | "bound" | "expired";

/** 外面聊天软件的连接码和连上的账号（Accounts 里）。 */
export const CHANNEL_LINK_MIGRATIONS = defineMigrations("channel_links", [
  {
    id: 0,
    name: "老表登记（原来在构造函数里建）",
    up(sql) {
      sql`CREATE TABLE IF NOT EXISTS channel_codes (
        code TEXT PRIMARY KEY,
        channel TEXT NOT NULL,
        user_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        bound INTEGER NOT NULL DEFAULT 0
      )`;
      sql`CREATE TABLE IF NOT EXISTS channel_links (
        channel TEXT NOT NULL,
        external_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (channel, external_id)
      )`;
      sql`CREATE INDEX IF NOT EXISTS channel_links_user ON channel_links (user_id, channel)`;
    },
  },
]);

export class ChannelLinkStore {
  private readonly sql: SqlStorage;

  /** 表由 CHANNEL_LINK_MIGRATIONS 建（Accounts 起来时跑）。 */
  constructor(sql: SqlStorage) {
    this.sql = sql;
  }

  private sweep(now: number) {
    // 认领过的码留到过期：连接页还要靠它知道连上了没有。
    this.sql.exec("DELETE FROM channel_codes WHERE expires_at < ?", now);
  }

  /** 开一个连接码。开得太勤返回 null。码只用 URL 和 Telegram /start 都认的字。 */
  issue(channel: string, userId: string, now: number): string | null {
    this.sweep(now);
    const recent = this.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM channel_codes WHERE user_id = ? AND created_at > ?", userId, now - 3_600_000).one().n;
    if (recent >= CHANNEL_CODES_PER_HOUR) return null;
    const code = randomSecret().replace(/[^A-Za-z0-9]/g, "").slice(0, 32);
    this.sql.exec("INSERT INTO channel_codes (code, channel, user_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)", code, channel, userId, now, now + CHANNEL_CODE_TTL_MS);
    return code;
  }

  /** 那边认出了他是谁：码对得上就把这个外部账号连到码的主人身上，交回 Sofy 用户 id。码不对、过期、用过了返回 null。 */
  claim(channel: string, code: string, externalId: string, now: number): string | null {
    this.sweep(now);
    const row = this.sql.exec<{ user_id: string }>("SELECT user_id FROM channel_codes WHERE code = ? AND channel = ? AND bound = 0 AND expires_at >= ?", code, channel, now).toArray()[0];
    if (!row) return null;
    this.sql.exec("UPDATE channel_codes SET bound = 1 WHERE code = ?", code);
    this.sql.exec("DELETE FROM channel_links WHERE channel = ? AND (user_id = ? OR external_id = ?)", channel, row.user_id, externalId);
    this.sql.exec("INSERT INTO channel_links (channel, external_id, user_id, created_at) VALUES (?, ?, ?, ?)", channel, externalId, row.user_id, new Date(now).toISOString());
    return row.user_id;
  }

  /** 连接页轮询：这个码连上了没有。 */
  state(code: string, now: number): ChannelCodeState {
    const row = this.sql.exec<{ bound: number; expires_at: number }>("SELECT bound, expires_at FROM channel_codes WHERE code = ?", code).toArray()[0];
    if (!row || row.expires_at < now) return "expired";
    return row.bound ? "bound" : "pending";
  }

  /** 这个外部账号连着的 Sofy 用户。 */
  user(channel: string, externalId: string): string | null {
    return this.sql.exec<{ user_id: string }>("SELECT user_id FROM channel_links WHERE channel = ? AND external_id = ?", channel, externalId).toArray()[0]?.user_id ?? null;
  }

  /** 他在工具页断开。 */
  unlink(channel: string, userId: string): void {
    this.sql.exec("DELETE FROM channel_links WHERE channel = ? AND user_id = ?", channel, userId);
    this.sql.exec("DELETE FROM channel_codes WHERE channel = ? AND user_id = ?", channel, userId);
  }

  /** 清空数据、删号：哪儿都不再连着。 */
  forgetUser(userId: string): void {
    this.sql.exec("DELETE FROM channel_links WHERE user_id = ?", userId);
    this.sql.exec("DELETE FROM channel_codes WHERE user_id = ?", userId);
  }
}
