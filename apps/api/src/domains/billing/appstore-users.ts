import type { Sql } from "@sofy/sql";
import { defineMigrations } from "@sofy/sql";

/**
 * 正式版用户的名单。哪个号算正式版用户以他自己的 SofyAgent 为准
 * （appStoreSince：从 App Store 正式版连上过一次就永久记下），这里是全局账本里的一份抄本，给看板用：
 * 「想要」的原话只显示测试包账号的，名单上的号只算进个数。SofyAgent 记下以后告诉这里，没记上的下次从正式版连上再补。
 * 这个文件不碰 Workers 的东西，Node 里能直接测。
 */

export const APPSTORE_USER_MIGRATIONS = defineMigrations("appstore_users", [
  {
    id: 1,
    name: "正式版用户的名单（SofyAgent 的 appStoreSince 抄过来）",
    up: (sql) => {
      sql`CREATE TABLE IF NOT EXISTS appstore_users (user TEXT PRIMARY KEY, since TEXT NOT NULL)`;
    },
  },
]);

export class AppStoreUsers {
  readonly #sql: Sql;

  constructor(sql: Sql) {
    this.#sql = sql;
  }

  /** 记成正式版用户（记过的不动，第一次的时间留着）。 */
  mark(user: string, since: string): void {
    this.#sql`INSERT INTO appstore_users (user, since) VALUES (${user}, ${since}) ON CONFLICT(user) DO NOTHING`;
  }

  /** 名单上这几个号里哪些是正式版用户。 */
  among(users: readonly string[]): Set<string> {
    if (users.length === 0) return new Set();
    return new Set(this.#sql<{ user: string }>`SELECT user FROM appstore_users WHERE user IN (SELECT value FROM json_each(${JSON.stringify([...new Set(users)])}))`.map((row) => row.user));
  }

  /** 删号、清空数据时去掉（清空以后他从正式版一连上就再记一次）。 */
  forget(user: string): void {
    this.#sql`DELETE FROM appstore_users WHERE user = ${user}`;
  }
}
