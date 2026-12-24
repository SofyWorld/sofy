import { defineMigrations } from "@sofy/sql";
/**
 * 查到的东西：以前搜到的结果只剩交给模型的一段字，
 * 模型再压成一两句交给写卡的那次，写卡的看不到原来的网址、日期、分数，找图时又只拿着一个名字重新认。
 * 现在每次搜索、读网页，查到的每一条都记成一条：名字、网址、来源、日期、图、几个字段、一段摘录，编号 f12 这样。
 * 模型看到的结果带着编号，写卡时写编号；写卡的那次拿到这几条原件；卡上、按钮上的网址只认这里有的。
 * 存在他自己的 SQLite 里，留 30 天，同一个网址只留一条（再查到就更新）。
 */

type SqlValue = string | number | boolean | null;
type Sql = <T = Record<string, SqlValue>>(strings: TemplateStringsArray, ...values: SqlValue[]) => T[];

export interface Find {
  /** f 加序号，比如 f12。 */
  id: string;
  name: string;
  url?: string;
  /** 来源的名字，比如 CNET、クラシル。 */
  source?: string;
  /** 来源网站的小图标。 */
  icon?: string;
  /** 发布日期 YYYY-MM-DD。 */
  date?: string;
  /** 这一页自己的配图（网页头里的 og:image），已经转成能直接画的地址。 */
  image?: { src: string; ratio?: number };
  /** 网页自己写明的字段：评分、价格、时间、地点、用料这些，键是中文名目。 */
  fields?: Record<string, string>;
  /** 和他问的最沾边的一段原文。 */
  excerpt?: string;
  at: string;
}

export type FindInput = Omit<Find, "id" | "at">;

const KEEP_DAYS = 30;
const MAX_FINDS = 400;
const EXCERPT_CHARS = 600;

/** 同一个网址的几种写法（结尾的 /、#1）算一个。 */
export function sameUrl(url: string): string {
  return url.trim().replace(/#.*$/, "").replace(/\/+$/, "");
}

/** 查到过的东西（卡上的链接只认这些）。 */
export const FIND_MIGRATIONS = defineMigrations("finds", [
  {
    id: 0,
    name: "老表登记（原来在构造函数里建）",
    up(sql) {
      sql`CREATE TABLE IF NOT EXISTS finds (seq INTEGER PRIMARY KEY AUTOINCREMENT, url TEXT UNIQUE, at TEXT NOT NULL, data TEXT NOT NULL)`;
    },
  },
]);

/** 别的领域（搜索、读网页的工具）只能往里记一条，取出来写卡是出卡这边的事。 */
export interface FindLog {
  record(input: FindInput, now: Date): Find;
}

export class FindStore implements FindLog {
  #sql: Sql;

  /** 表由 FIND_MIGRATIONS 建。 */
  constructor(sql: Sql) {
    this.#sql = sql;
  }

  /** 记一条；同一个网址已经有了就更新那一条（编号不变），新给的字段盖掉旧的。 */
  record(input: FindInput, now: Date): Find {
    const url = input.url ? sameUrl(input.url) : null;
    const clean: FindInput = { ...input, ...(input.excerpt ? { excerpt: input.excerpt.slice(0, EXCERPT_CHARS) } : {}) };
    const old = url ? this.#sql<{ seq: number; data: string }>`SELECT seq, data FROM finds WHERE url = ${url}`[0] : undefined;
    const at = now.toISOString();
    if (old) {
      const before = JSON.parse(old.data) as FindInput;
      const fields = { ...before.fields, ...clean.fields };
      const merged: FindInput = { ...before, ...clean, ...(Object.keys(fields).length ? { fields } : {}) };
      this.#sql`UPDATE finds SET at = ${at}, data = ${JSON.stringify(merged)} WHERE seq = ${old.seq}`;
      return { ...merged, id: `f${old.seq}`, at };
    }
    this.#sql`INSERT INTO finds (url, at, data) VALUES (${url}, ${at}, ${JSON.stringify(clean)})`;
    const seq = this.#sql<{ seq: number }>`SELECT last_insert_rowid() AS seq`[0]!.seq;
    this.#prune(now);
    return { ...clean, id: `f${seq}`, at };
  }

  /** 按编号取，认不出的编号不管。 */
  get(ids: string[]): Find[] {
    const seqs = [...new Set(ids)].map((id) => Number(/^f(\d+)$/.exec(id)?.[1])).filter((seq) => Number.isInteger(seq) && seq > 0);
    return seqs.flatMap((seq) => {
      const row = this.#sql<{ seq: number; at: string; data: string }>`SELECT seq, at, data FROM finds WHERE seq = ${seq}`[0];
      return row ? [{ ...(JSON.parse(row.data) as FindInput), id: `f${row.seq}`, at: row.at }] : [];
    });
  }

  /** 留着的所有网址：卡上、按钮上的网址只认这些（和他自己发来的）。 */
  urls(): string[] {
    return this.#sql<{ url: string }>`SELECT url FROM finds WHERE url IS NOT NULL`.map((row) => row.url);
  }

  #prune(now: Date) {
    const cutoff = new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString();
    this.#sql`DELETE FROM finds WHERE at < ${cutoff}`;
    this.#sql`DELETE FROM finds WHERE seq NOT IN (SELECT seq FROM finds ORDER BY at DESC LIMIT ${MAX_FINDS})`;
  }
}

/** 一段字里出现的网址。 */
export function urlsIn(text: string): string[] {
  return text.match(/https?:\/\/[^\s"'<>）」]+/g) ?? [];
}

/**
 * 卡上的网址只留认得的（查到过的、他自己发来的、她刚说过的）：手边没有网址时模型会照着出处编一个，点开是错的页面，宁可点不开。
 * 整个网址对上才算（结尾的 / 和 #1 不算差别），只比包含的话，编出来的首页也算查到过。
 * 走一遍整张卡：正好是网址的字段认不得就去掉；HTML 里 <a href> 认不得就只留字。
 */
export function keepKnownLinks<T>(value: T, known: Iterable<string>): T {
  const set = new Set([...known].map(sameUrl));
  const ok = (url: string) => set.has(sameUrl(url));
  return keepWith(value, ok);
}

/** 这个网址认得吗（见 keepKnownLinks）。 */
export function isKnownUrl(url: string, known: Iterable<string>): boolean {
  const wanted = sameUrl(url);
  for (const item of known) if (sameUrl(item) === wanted) return true;
  return false;
}

function keepWith<T>(value: T, ok: (url: string) => boolean): T {
  const walk = (node: unknown): unknown => {
    if (typeof node === "string") {
      if (/^https?:\/\/\S+$/i.test(node.trim())) return ok(node) ? node : undefined;
      if (!/<a\b/i.test(node)) return node;
      return node.replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (whole, href: string, inner: string) => (ok(href) ? whole : inner));
    }
    if (Array.isArray(node)) return node.map(walk).filter((item) => item !== undefined);
    if (node && typeof node === "object") {
      return Object.fromEntries(Object.entries(node).flatMap(([key, item]) => {
        const next = walk(item);
        return next === undefined ? [] : [[key, next]];
      }));
    }
    return node;
  };
  return walk(value) as T;
}
