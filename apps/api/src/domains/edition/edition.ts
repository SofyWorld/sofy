import { formatLocalISO } from "../../platform/time.ts";
import { defineMigrations } from "@sofy/sql";

/**
 * 近期是 Sofy 每天早晚替他编的一份
 * 一期是早上或晚上理主控台那一次想出来的：一句开头（也是推送的那句），
 * 加上按分量排好的几张卡。卡还是原来那种卡（同一个 key 原地更新、能划掉、小组件照旧），一期只记下挑了哪几张、什么顺序、
 * 那一刻卡上写的是什么（卡收了以后，往回翻还看得到那天编了什么）。两期之间有新消息就更新那张卡，App 标出刚更新；
 * 新冒出来的卡排在当期前面。设计。
 */

type Sql = <T = Record<string, string | number | null>>(strings: TemplateStringsArray, ...values: (string | number | boolean | null)[]) => T[];

export type EditionSlot = "morning" | "evening";

export interface EditionItem {
  key: string;
  title: string;
  detail?: string;
  /** Sofy 自己从他的兴趣和近况延伸出去挑的（他没开口要过）。 */
  pick?: boolean;
  /** 这件来自哪条线头（App 按兴趣分组用）：编这一期那一刻线头的名字。对话里给的卡没有。 */
  thread?: EditionThread;
}

/** 一期里一件的来处：线头的 id 和名字（proactive.ts 的 Thread.title）。 */
export interface EditionThread {
  id: string;
  name: string;
}

export interface Edition {
  id: string;
  /** 他的本地日期 YYYY-MM-DD。 */
  day: string;
  slot: EditionSlot;
  /** 开头一句，也是推送出去的那句。 */
  lead: string;
  items: EditionItem[];
  publishedAt: string;
  /** 推送出去了没有（没开推送、睡着、今天找够了就没推）。 */
  pushed?: boolean;
  /** 他在哪台设备上收起了这一期：每台设备都不再摆出来（记在服务端，原来只记在那台手机上）。 */
  hidden?: boolean;
  /** 他看过这一期（近期页摆出来了，App 报上来的 edition_seen）。 */
  seen?: boolean;
}

export const EDITION_RULES = {
  /** 一期最多几件：宁缺不凑。 */
  maxItems: 6,
  /** 开头最多几个字。 */
  leadChars: 60,
  /** 往回翻能看到几天。 */
  keepDays: 7,
  /** 编每一期之前，替他留意的话题多久没查过就再查一次（早晚两期都查，两期之间隔得开）。 */
  refreshAfterMs: 10 * 3_600_000,
  /** 编之前一次最多查几个话题。 */
  refreshPerEdition: 4,
  /** 这个时段的一期编好不到这么久（他先打开 App 编过了），到点不再重编。 */
  freshMs: 3 * 3_600_000,
  /** 前面这么多期他都没看，到点就先不编，等他打开 App 再当场编。 */
  unreadToSkip: 2,
} as const;

const DAY_MS = 86_400_000;

/** 一期一期的近期。 */
export const EDITION_MIGRATIONS = defineMigrations("edition", [
  {
    id: 0,
    name: "老表登记（原来在构造函数里建）",
    up(sql) {
      sql`CREATE TABLE IF NOT EXISTS hub_edition (id TEXT PRIMARY KEY, published_at TEXT NOT NULL, data TEXT NOT NULL)`;
    },
  },
]);

export class EditionStore {
  #sql: Sql;

  /** 表由 EDITION_MIGRATIONS 建。 */
  constructor(sql: Sql) {
    this.#sql = sql;
  }

  /** 最近几天的，新的在前。 */
  recent(now: Date, days: number = EDITION_RULES.keepDays): Edition[] {
    const since = new Date(now.getTime() - days * DAY_MS).toISOString();
    return this.#sql<{ data: string }>`SELECT data FROM hub_edition WHERE published_at >= ${since} ORDER BY published_at DESC LIMIT 20`.map((row) => JSON.parse(row.data) as Edition);
  }

  latest(): Edition | undefined {
    const [row] = this.#sql<{ data: string }>`SELECT data FROM hub_edition ORDER BY published_at DESC LIMIT 1`;
    return row ? (JSON.parse(row.data) as Edition) : undefined;
  }

  /** 同一天同一个时段只有一期：再编一次就换掉（他第一次打开时先编了一期，到点理主控台又编一次）。 */
  publish(edition: Edition) {
    this.#sql`DELETE FROM hub_edition WHERE id = ${edition.id}`;
    this.#sql`INSERT INTO hub_edition (id, published_at, data) VALUES (${edition.id}, ${edition.publishedAt}, ${JSON.stringify(edition)})`;
    this.#sql`DELETE FROM hub_edition WHERE id NOT IN (SELECT id FROM hub_edition ORDER BY published_at DESC LIMIT 20)`;
  }

  markPushed(id: string) {
    this.#mark(id, { pushed: true });
  }

  /** 他收起了这一期。 */
  hide(id: string) {
    this.#mark(id, { hidden: true });
  }

  /** 他看过这一期。返回是不是第一次记上。 */
  markSeen(id: string): boolean {
    const [row] = this.#sql<{ data: string }>`SELECT data FROM hub_edition WHERE id = ${id}`;
    if (!row || (JSON.parse(row.data) as Edition).seen) return false;
    this.#mark(id, { seen: true });
    return true;
  }

  #mark(id: string, patch: Pick<Edition, "pushed" | "hidden" | "seen">) {
    const [row] = this.#sql<{ data: string }>`SELECT data FROM hub_edition WHERE id = ${id}`;
    if (!row) return;
    this.#sql`UPDATE hub_edition SET data = ${JSON.stringify({ ...(JSON.parse(row.data) as Edition), ...patch })} WHERE id = ${id}`;
  }

  /** 今天推出去的期数：算进一天的推送上限。 */
  pushedToday(now: Date, timezone: string): number {
    const today = formatLocalISO(now, timezone).slice(0, 10);
    return this.recent(now, 1).filter((edition) => edition.pushed && edition.day === today).length;
  }
}

/** 主动那一块要的：最近几期、今天推了几次、把一期收起来。 */
export type EditionAccess = Pick<EditionStore, "latest" | "recent" | "pushedToday" | "hide">;

/**
 * 付费墙上「最近替你找到的」：从新到旧翻几期近期，Sofy 自己挑的（pick）排前面，同一个标题只要一次。
 * 带上是哪天那期的，App 写成「10月30日」。
 */
export function recentFinds(editions: Edition[], limit: number): { title: string; day: string }[] {
  const items = editions.flatMap((edition) => edition.items.map((item) => ({ title: item.title.trim(), day: edition.day, pick: item.pick === true })));
  const seen = new Set<string>();
  const finds: { title: string; day: string }[] = [];
  for (const item of [...items.filter((entry) => entry.pick), ...items.filter((entry) => !entry.pick)]) {
    if (!item.title || seen.has(item.title)) continue;
    seen.add(item.title);
    finds.push({ title: item.title, day: item.day });
    if (finds.length === limit) break;
  }
  return finds;
}

export function editionId(day: string, slot: EditionSlot): string {
  return `${day}-${slot}`;
}

/** 现在该是哪一期：下午三点以前算早上，之后算晚上（和理主控台分早晚的口径一样）。 */
export function slotAt(now: Date, timezone: string): EditionSlot {
  return Number(formatLocalISO(now, timezone).slice(11, 13)) < 15 ? "morning" : "evening";
}

/**
 * 这次想的时候要不要编一期：早晚理主控台那两次一定编；他打开 App 时，这个时段还没有一期（老用户第一次用上、
 * 或者理主控台那会儿他不在用），也当场编一期，打开就有东西看。
 */
export function editionDue(trigger: string, slot: EditionSlot | undefined, latest: Edition | undefined, now: Date, timezone: string): EditionSlot | undefined {
  if (trigger === "tidy") return slot;
  if (trigger !== "open") return undefined;
  const current = slotAt(now, timezone);
  return latest?.id === editionId(formatLocalISO(now, timezone).slice(0, 10), current) ? undefined : current;
}

/**
 * 早晚理主控台到点了，这一期编不编（不编就只跳一次心跳，有动静才想）。返回不编的理由，要编是 undefined。
 * - 这个时段的一期刚编过（他先打开了 App）：卡和话题都是新的，不重编。
 * - 前两期他都没看：编了也是白编。等他打开 App 再当场编（SofyAgent.onOpen），他看的时候照样是新的一期。
 * read 由调用方判断（App 报的看过、点开过里面的卡、小组件、老版本 App 打开过就算），这里不碰存储，好测。
 */
export function editionSkip(slot: EditionSlot, recent: Edition[], now: Date, timezone: string, read: (edition: Edition) => boolean): "fresh" | "unread" | undefined {
  const id = editionId(formatLocalISO(now, timezone).slice(0, 10), slot);
  const current = recent.find((edition) => edition.id === id);
  if (current && now.getTime() - Date.parse(current.publishedAt) < EDITION_RULES.freshMs) return "fresh";
  const past = recent.filter((edition) => edition.id !== id).slice(0, EDITION_RULES.unreadToSkip);
  if (past.length >= EDITION_RULES.unreadToSkip && !past.some(read)) return "unread";
  return undefined;
}

/** 计划交回的一期（还没对上主控台的卡）。 */
export interface EditionDraft {
  lead: string;
  keys: string[];
  picks: string[];
}

/**
 * 卡写完以后把一期定下来：按交回的顺序对上主控台现在的卡（后台写的卡和对话里的卡撞了 key 时会改成 s- 开头，见 putCard），
 * 对不上的丢掉，记下这一刻卡上的字。一张都对不上、开头也没有，就不算一期。
 */
export function settleEdition(
  draft: EditionDraft,
  cards: { key?: string; title: string; detail?: string }[],
  context: { now: Date; timezone: string; slot: EditionSlot; threadOf?: (key: string) => EditionThread | undefined },
): Edition | undefined {
  const items: EditionItem[] = [];
  for (const key of draft.keys) {
    const card = cards.find((candidate) => candidate.key === key) ?? cards.find((candidate) => candidate.key === `s-${key}`.slice(0, 40));
    if (!card?.key || items.some((item) => item.key === card.key)) continue;
    const thread = context.threadOf?.(key);
    items.push({ key: card.key, title: card.title, ...(card.detail ? { detail: card.detail } : {}), ...(draft.picks.includes(key) ? { pick: true } : {}), ...(thread ? { thread } : {}) });
    if (items.length >= EDITION_RULES.maxItems) break;
  }
  const lead = draft.lead.trim().slice(0, EDITION_RULES.leadChars);
  if (!lead && items.length === 0) return undefined;
  const day = formatLocalISO(context.now, context.timezone).slice(0, 10);
  return { id: editionId(day, context.slot), day, slot: context.slot, lead, items, publishedAt: context.now.toISOString() };
}

/** 给计划那一步看的当期：开头和挑了哪几张。 */
export function describeEdition(edition: Edition | undefined, timezone: string): string {
  if (!edition) return "";
  const when = formatLocalISO(new Date(edition.publishedAt), timezone).replace("T", " ").slice(5, 16);
  const items = edition.items.map((item, index) => `  ${index + 1}. [key ${item.key}] ${item.title}${item.pick ? "（你自己挑的）" : ""}`).join("\n");
  return `当期（${when} 编的${edition.slot === "morning" ? "早上" : "晚上"}那期${edition.pushed ? "，推送过开头" : ""}）：开头「${edition.lead}」\n${items || "  （没有卡）"}`;
}
