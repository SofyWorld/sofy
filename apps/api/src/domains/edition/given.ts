import { sameUrl } from "./finds.ts";
import { defineMigrations } from "@sofy/sql";
import { isRecord } from "../tools/kit.ts";

/**
 * 「已经给过他」的账：一期里递给他的每张卡，记下它的 key、它讲的那篇原文的网址、它讲到的真东西（队、片、店……）。
 * 编下一期挑候选之前，代码先按这本账滤掉给过的：同一篇文章、同一件东西不再端上来。以前只靠提示词里一句「上一期放过的不再放」。
 * 留 30 天，之后同一个东西有了新进展可以再给。
 */

export const GIVEN_KEEP_DAYS = 30;

export type GivenKind = "key" | "url" | "entity";

export interface GivenEntry {
  kind: GivenKind;
  value: string;
  /** 是哪张卡给的。 */
  key?: string;
}

/** 已经给过他的账这一张表（SofyAgent 起来时跑，见 schemas.ts）。 */
export const GIVEN_MIGRATIONS = defineMigrations("given", [
  {
    id: 1,
    name: "已经给过他的账",
    up: (sql) => {
      sql`CREATE TABLE IF NOT EXISTS hub_given (kind TEXT NOT NULL, value TEXT NOT NULL, card_key TEXT, at TEXT NOT NULL, PRIMARY KEY (kind, value))`;
    },
  },
]);

type Sql = <T = Record<string, string | number | null>>(strings: TemplateStringsArray, ...values: (string | number | boolean | null)[]) => T[];

/** 记账前统一写法：网址去掉结尾的 / 和 #…，名字小写、去空白。 */
export function givenValue(kind: GivenKind, value: string): string {
  if (kind === "url") return sameUrl(value);
  if (kind === "entity") return value.toLowerCase().replace(/\s+/g, "");
  return value;
}

export class GivenStore {
  #sql: Sql;

  constructor(sql: Sql) {
    this.#sql = sql;
  }

  record(entries: GivenEntry[], now = new Date()) {
    const at = now.toISOString();
    for (const entry of entries) {
      const value = givenValue(entry.kind, entry.value);
      if (!value) continue;
      this.#sql`INSERT INTO hub_given (kind, value, card_key, at) VALUES (${entry.kind}, ${value}, ${entry.key ?? null}, ${at})
        ON CONFLICT(kind, value) DO UPDATE SET card_key = excluded.card_key, at = excluded.at`;
    }
    this.#sql`DELETE FROM hub_given WHERE at < ${new Date(now.getTime() - GIVEN_KEEP_DAYS * 86_400_000).toISOString()}`;
  }

  /** 最近 days 天给过的这一类（记账写法），新的在前，最多 limit 条。 */
  recent(kind: GivenKind, days: number, now = new Date(), limit = 60): string[] {
    const since = new Date(now.getTime() - days * 86_400_000).toISOString();
    return this.#sql<{ value: string }>`SELECT value FROM hub_given WHERE kind = ${kind} AND at >= ${since} ORDER BY at DESC LIMIT ${limit}`.map((row) => row.value);
  }

  /** 这些里哪些给过（留存期内）。返回记账写法的值。 */
  given(kind: GivenKind, values: string[], now = new Date()): Set<string> {
    const wanted = [...new Set(values.map((value) => givenValue(kind, value)).filter(Boolean))];
    if (!wanted.length) return new Set();
    const since = new Date(now.getTime() - GIVEN_KEEP_DAYS * 86_400_000).toISOString();
    return new Set(this.#sql<{ value: string }>`SELECT value FROM hub_given WHERE kind = ${kind} AND at >= ${since} AND value IN (SELECT value FROM json_each(${JSON.stringify(wanted)}))`.map((row) => row.value));
  }
}

/** 别的领域只往里记一笔给过他的东西。 */
export type GivenLog = Pick<GivenStore, "record">;

/** 卡面上的 finds（page、video 的 q 是原文网址，别的带名字），认不出的不要。 */
function faceFinds(face: unknown): { find: string; q: string; name?: string }[] {
  if (!isRecord(face) || !Array.isArray(face.finds)) return [];
  return face.finds.flatMap((find: unknown) =>
    isRecord(find) && typeof find.find === "string" && typeof find.q === "string" ? [{ find: find.find, q: find.q, ...(typeof find.name === "string" ? { name: find.name } : {}) }] : [],
  );
}

/** 卡上讲的原文网址（page、video），记账写法：主控台上已经摆着的卡讲过的文章，编一期时和账上的一样不再端上来。 */
export function cardUrls(card: { face?: unknown }): string[] {
  return faceFinds(card.face).filter((find) => find.find === "page" || find.find === "video").map((find) => givenValue("url", find.q));
}

/** 一张递出去的卡要记的账：key、原文网址（page、video 的 q）、讲到的真东西的名字（别的 finds）。 */
export function givenOf(card: { key?: string; face?: unknown }, sources: string[] = []): GivenEntry[] {
  const entries: GivenEntry[] = [];
  if (card.key) entries.push({ kind: "key", value: card.key, key: card.key });
  for (const find of faceFinds(card.face)) {
    if (find.find === "page" || find.find === "video") entries.push({ kind: "url", value: find.q, ...(card.key ? { key: card.key } : {}) });
    else if (find.find !== "image") entries.push({ kind: "entity", value: find.name ?? find.q, ...(card.key ? { key: card.key } : {}) });
  }
  for (const url of sources) entries.push({ kind: "url", value: url, ...(card.key ? { key: card.key } : {}) });
  return entries;
}
