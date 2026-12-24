import { defineMigrations } from "@sofy/sql";
import { Sofy, SofyT, type ShelfRecord } from "./skill.generated.js";

/**
 * 他的模板架（卡片 1.6 的「你的模板」）：他说「好看」的卡抽成带空位的模板，或者记下对某个库模板的偏好；
 * 说「不要这样」就记下少用哪个模板。排下一张卡时，最贴近的几条写进提示词。存在他自己账号的实例里，换手机也在。
 *
 * 除了长按的明确表态，还记几种隐式信号（点开、收藏、划走），给模板架的分数做小幅加减，原始记录留着以后分析。
 * 规则：明确表态 ±2，隐式信号 ±0.5，分数掉到 0 就下架，最多留 30 条。
 *
 * 防止越学越偏：分数按 30 天减半，半年前的一次喜欢不再压着现在；他在工具页能看到每一条、删掉一条、
 * 暂停学习（只记信号不改架子）、全部重来。
 */

export type CardSignal = "like" | "dislike" | "open" | "save" | "dismiss";

/** 一张卡是怎么排出来的，表态时按它找到要加减分的那条。 */
export interface PageMeta {
  ask: string;
  /** 套：库模板只填空；改：库模板改了一区；你的：他的模板；从零：自己排的。 */
  mode: "套" | "改" | "你的" | "从零";
  t: string | null;
  tags: string[];
  cat: string;
}

const MAX_RECORDS = 30;
const EXPLICIT = 2;
const IMPLICIT = 0.5;
/** 分数减半要多少天。 */
export const HALF_LIFE_DAYS = 30;
/** 淡到这个分以下就下架，等于一次隐式信号的一半。 */
const FLOOR = IMPLICIT / 2;
const DAY_MS = 86_400_000;

/** 从 scoredAt 到 now，分数淡掉之后是多少。指数衰减没有记忆，所以每次存的时候把分数折算到当下、时间改成当下就行。 */
export function decayed(score: number, scoredAt: Date, now: Date): number {
  const days = Math.max(0, now.getTime() - scoredAt.getTime()) / DAY_MS;
  return score * 0.5 ** (days / HALF_LIFE_DAYS);
}

type Sql = <T = Record<string, unknown>>(strings: TemplateStringsArray, ...values: (string | number | boolean | null)[]) => T[];

/** 模板架、每张卡怎么排的、他对卡的反应。 */
export const TASTE_MIGRATIONS = defineMigrations("taste", [
  {
    id: 0,
    name: "老表登记（原来在构造函数里建）",
    up(sql) {
      sql`CREATE TABLE IF NOT EXISTS card_shelf (id TEXT PRIMARY KEY, record TEXT NOT NULL)`;
      // 每张卡是怎么排的（表态时要用），和他对卡的每一次反应。
      sql`CREATE TABLE IF NOT EXISTS card_pages (item_id TEXT PRIMARY KEY, meta TEXT NOT NULL, created_at TEXT NOT NULL)`;
      sql`CREATE TABLE IF NOT EXISTS card_signals (item_id TEXT NOT NULL, signal TEXT NOT NULL, at TEXT NOT NULL)`;
      // 分数是哪一刻的，衰减从这里算。旧数据没有这一列，当作现在。老实例上可能已经补过，先看在不在。
      const columns = sql<{ name: string }>`SELECT name FROM pragma_table_info('card_shelf')`;
      if (!columns.some((column) => column.name === "scored_at")) sql`ALTER TABLE card_shelf ADD COLUMN scored_at TEXT`;
    },
  },
]);

export class TasteStore {
  readonly #sql: Sql;

  /** 表由 TASTE_MIGRATIONS 建。 */
  constructor(sql: Sql) {
    this.#sql = sql;
  }

  /** 模板架，分数已经折算到 now，淡没了的不算。 */
  shelf(now: Date = new Date()): ShelfRecord[] {
    return this.#sql<{ record: string; scored_at: string | null }>`SELECT record, scored_at FROM card_shelf`
      .map((row) => {
        const record = JSON.parse(row.record) as ShelfRecord;
        return row.scored_at ? { ...record, score: decayed(record.score, new Date(row.scored_at), now) } : record;
      })
      .filter((record) => record.score >= FLOOR)
      .sort((a, b) => b.score - a.score);
  }

  /** 他在工具页删掉一条。 */
  remove(id: string, now: Date): boolean {
    const shelf = this.shelf(now);
    const kept = shelf.filter((record) => record.id !== id);
    if (kept.length === shelf.length) return false;
    this.#save(kept, now);
    return true;
  }

  /** 全部重来：架子和信号都清掉。 */
  reset(): void {
    this.#sql`DELETE FROM card_shelf`;
    this.#sql`DELETE FROM card_signals`;
  }

  /** 提示词里的「这个人的模板」：和这句话最贴近的三条。 */
  linesFor(ask: string): string {
    return Sofy.shelfLines(this.shelf(), ask);
  }

  /** 模型挑了他的某个模板时，卡片容器要拿到它的骨架去填空。 */
  record(id: string): ShelfRecord | undefined {
    return this.shelf().find((record) => record.id === id);
  }

  rememberPage(itemId: string, meta: PageMeta, now: Date): void {
    this.#sql`INSERT INTO card_pages (item_id, meta, created_at) VALUES (${itemId}, ${JSON.stringify(meta)}, ${now.toISOString()})
      ON CONFLICT(item_id) DO UPDATE SET meta = excluded.meta`;
  }

  page(itemId: string): PageMeta | undefined {
    const [row] = this.#sql<{ meta: string }>`SELECT meta FROM card_pages WHERE item_id = ${itemId}`;
    return row ? (JSON.parse(row.meta) as PageMeta) : undefined;
  }

  /**
   * 他对一张卡的反应。like 时 distilled 是卡片容器里引擎从这张卡抽出来的模板（Sofy.distill），没有就只记信号。
   * 返回一句给人看的说明（调试用）。
   */
  signal(itemId: string, signal: CardSignal, distilled: unknown, now: Date, paused = false): string {
    this.#sql`INSERT INTO card_signals (item_id, signal, at) VALUES (${itemId}, ${signal}, ${now.toISOString()})`;
    if (paused) return "暂停学习中，只记下";
    const page = this.page(itemId);
    if (!page) return "不认识这张卡";
    const shelf = this.shelf(now);
    const note = applySignal(shelf, page, signal, distilled);
    this.#save(shelf, now);
    return note;
  }

  #save(shelf: ShelfRecord[], now: Date): void {
    const kept = shelf.filter((record) => record.score >= FLOOR).sort((a, b) => b.score - a.score).slice(0, MAX_RECORDS);
    this.#sql`DELETE FROM card_shelf`;
    for (const record of kept) this.#sql`INSERT INTO card_shelf (id, record, scored_at) VALUES (${record.id}, ${JSON.stringify(record)}, ${now.toISOString()})`;
  }
}

/** 记忆那边要的：他喜欢什么的那一架、删掉一条。 */
export type TasteAccess = Pick<TasteStore, "shelf" | "remove">;

/** 按一次反应改模板架（原地改 shelf），返回说明。纯函数，测试直接调它。 */
export function applySignal(shelf: ShelfRecord[], page: PageMeta, signal: CardSignal, distilled: unknown): string {
  const own = page.mode === "你的" && page.t ? shelf.find((record) => record.id === page.t) : undefined;
  const pref = page.t ? shelf.find((record) => record.type === "pref" && record.base === page.t) : undefined;
  const bump = (record: ShelfRecord | undefined, by: number) => {
    if (!record) return false;
    record.score += by;
    if (by > 0) record.uses += 1;
    return true;
  };
  switch (signal) {
    case "open":
    case "save":
      return bump(own ?? pref, signal === "save" ? IMPLICIT * 2 : IMPLICIT) ? "加了一点分" : "只记下";
    case "dismiss":
      return bump(own ?? pref, -IMPLICIT) ? "减了一点分" : "只记下";
    case "dislike": {
      if (own) return (bump(own, -EXPLICIT), `${own.id} 减 ${EXPLICIT} 分`);
      if (!page.t || !SofyT.T[page.t]) return "这张是从零排的，下次本来就会重新排";
      const avoid = shelf.find((record) => record.type === "avoid" && record.base === page.t);
      if (avoid) avoid.score += EXPLICIT;
      else shelf.push({ id: nextId(shelf, "x"), type: "avoid", base: page.t, cat: page.cat, tags: page.tags, from: page.ask, score: EXPLICIT, uses: 0 });
      return `下次少用 ${page.t}`;
    }
    case "like": {
      if (own) return (bump(own, EXPLICIT), `${own.id} 加 ${EXPLICIT} 分`);
      const record = parseDistilled(distilled);
      if (!record) return "这张没有能抽成空位的字";
      // 也说过不要这个模板的话，以这次为准。
      const avoidIndex = shelf.findIndex((candidate) => candidate.type === "avoid" && candidate.base === page.t);
      if (avoidIndex >= 0) shelf.splice(avoidIndex, 1);
      if (record.type === "pref") {
        if (pref) {
          pref.score += EXPLICIT;
          pref.tags = [...new Set([...(pref.tags ?? []), ...(record.tags ?? [])])].slice(0, 4);
          return `偏好 ${pref.base} 加 ${EXPLICIT} 分`;
        }
        shelf.push({ ...record, id: nextId(shelf, "p"), from: page.ask, score: EXPLICIT, uses: 0 });
        return `记下一条偏好：喜欢模板 ${record.base}`;
      }
      shelf.push({ ...record, id: nextId(shelf, "u"), from: page.ask, score: EXPLICIT, uses: 0 });
      return `抽成了一个模板，${record.slots?.length ?? 0} 个空位`;
    }
  }
}

function nextId(shelf: ShelfRecord[], prefix: string): string {
  const used = shelf.filter((record) => record.id.startsWith(prefix)).map((record) => Number.parseInt(record.id.slice(prefix.length), 10) || 0);
  return `${prefix}${Math.max(0, ...used) + 1}`;
}

/** 卡片容器交上来的模板只信形状对的：类型、骨架长度、空位个数都有上限。 */
function parseDistilled(value: unknown): ShelfRecord | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : undefined);
  const tags = Array.isArray(raw.tags) ? raw.tags.filter((tag): tag is string => typeof tag === "string").map((tag) => tag.slice(0, 8)).slice(0, 3) : [];
  const common = { cat: str(raw.cat, 12) ?? "", tags, kind: str(raw.kind, 12) ?? "life", volume: str(raw.volume, 12) ?? "normal", object: str(raw.object, 16) ?? null };
  if (raw.type === "pref") {
    const base = str(raw.base, 24);
    return base && SofyT.T[base] ? { id: "", type: "pref", base, ...common, score: 0, uses: 0 } : undefined;
  }
  if (raw.type !== "skel") return undefined;
  const skel = str(raw.skel, 12_000);
  const slots = Array.isArray(raw.slots)
    ? raw.slots
        .filter((slot): slot is Record<string, unknown> => Boolean(slot) && typeof slot === "object")
        .map((slot) => ({ id: str(slot.id, 4) ?? "", role: str(slot.role, 12) ?? "", ex: str(slot.ex, 24) ?? "" }))
        .filter((slot) => /^[sfg]\d+$/.test(slot.id))
        .slice(0, 24)
    : [];
  if (!skel || slots.length === 0) return undefined;
  const play = str(raw.play, 40);
  return { id: "", type: "skel", skel, slots, ...common, ...(play ? { play } : {}), score: 0, uses: 0 };
}
