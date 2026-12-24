import { defineMigrations, type Sql } from "@sofy/sql";
import type { WebCache } from "./web.ts";

/**
 * 查资料的缓存（今天的钱一半花在没记账的搜索上）：DeepSeek 的搜索、读网页按次收钱，同一个请求几小时内的结果
 * 不会变。重套一整页卡（管理口验收、App 报视频坏了）每张卡都要重新搜视频、搜别家报道、读原文，一天重套二十来次就是几百次一样的请求。
 * 按请求本身（路径加请求体）存着，没过期就直接用，不再花钱。每个号自己一份，存在他自己的实例里。
 */
export const WEB_CACHE_MIGRATIONS = defineMigrations("web_cache", [
  {
    id: 1,
    name: "搜索、读网页的结果缓存",
    up(sql) {
      // key：路径加请求体（web.ts 的 cacheKey）。value：接口回的 JSON。until：过了这个时间不再用。
      sql`CREATE TABLE IF NOT EXISTS web_cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, until TEXT NOT NULL, at TEXT NOT NULL)`;
      sql`CREATE INDEX IF NOT EXISTS web_cache_until ON web_cache (until)`;
    },
  },
]);

/** 最多留多少条：一页卡重套一次三四十条，留够一天的量。 */
const MAX_ROWS = 400;

export class WebCacheStore implements WebCache {
  readonly #sql: Sql;

  /** 表由 WEB_CACHE_MIGRATIONS 建。 */
  constructor(sql: Sql) {
    this.#sql = sql;
  }

  get(key: string, now: Date): string | undefined {
    const [row] = this.#sql<{ value: string }>`SELECT value FROM web_cache WHERE key = ${key} AND until > ${now.toISOString()}`;
    return row?.value;
  }

  put(key: string, value: string, until: Date, now: Date): void {
    const at = now.toISOString();
    this.#sql`INSERT INTO web_cache (key, value, until, at) VALUES (${key}, ${value}, ${until.toISOString()}, ${at})
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, until = excluded.until, at = excluded.at`;
    this.#sql`DELETE FROM web_cache WHERE until <= ${at}`;
    this.#sql`DELETE FROM web_cache WHERE key NOT IN (SELECT key FROM web_cache ORDER BY at DESC LIMIT ${MAX_ROWS})`;
  }
}
