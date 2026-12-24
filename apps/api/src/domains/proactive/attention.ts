import { defineMigrations, type Sql } from "@sofy/sql";
import type { CardAttention, CardAttentionMessage } from "@sofy/protocol";

/**
 * 他在小组件上看了哪些卡（App 交上来的 card_attention，见 apps/apple/Sofy/Shared/WidgetAttention.swift）。
 * 小组件自己按看了多久轮换；这里只把事实留着，计划那一步排近期时看得到：哪张卡他看了好几个钟头没点（已经知道了，或者不在意），
 * 哪张他点进来接着聊了（在意）。不在这里变成规则，也不为它多想一次（不多花钱）。
 */

export interface AttentionReport {
  widget: boolean;
  cards: CardAttention[];
  at: string;
}

/** 挂了这么久（分钟）才值得写给计划看：扫过几眼的不算数。 */
const WORTH_MINUTES = 30;
/** 挂够这么久算他看过好几遍了（和 App 里 WidgetAttention.enough 一样是三个钟头）。 */
const SEEN_MINUTES = 180;
/** 这么久以前交的就不算了：他这两天没打开 App，小组件上换过什么不知道。 */
const STALE_MS = 2 * 86_400_000;

/** 小组件、卡片的关注（App 交的整份）。 */
export const ATTENTION_MIGRATIONS = defineMigrations("attention", [
  {
    id: 0,
    name: "老表登记（原来在构造函数里建）",
    up(sql) {
      sql`CREATE TABLE IF NOT EXISTS card_attention (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL, at TEXT NOT NULL)`;
    },
  },
]);

export class AttentionStore {
  #sql: Sql;

  /** 表由 ATTENTION_MIGRATIONS 建。 */
  constructor(sql: Sql) {
    this.#sql = sql;
  }

  /** App 每次交的是一份完整的，整份换掉。 */
  save(message: CardAttentionMessage, now: Date) {
    const data = JSON.stringify({ widget: message.widget, cards: message.cards });
    this.#sql`INSERT INTO card_attention (id, data, at) VALUES (1, ${data}, ${now.toISOString()}) ON CONFLICT(id) DO UPDATE SET data = excluded.data, at = excluded.at`;
  }

  latest(now: Date): AttentionReport | undefined {
    const row = this.#sql<{ data: string; at: string }>`SELECT data, at FROM card_attention WHERE id = 1`[0];
    if (!row || now.getTime() - Date.parse(row.at) > STALE_MS) return undefined;
    const parsed = JSON.parse(row.data) as { widget: boolean; cards: CardAttention[] };
    return { ...parsed, at: row.at };
  }
}

function hours(minutes: number): string {
  if (minutes < 60) return `${minutes} 分钟`;
  const whole = Math.floor(minutes / 60);
  const rest = Math.round((minutes % 60) / 10) * 10;
  return rest ? `${whole} 小时 ${rest} 分` : `${whole} 小时`;
}

/** 一张卡后面接的那半句：「，小组件上挂了 5 小时，他没点」。没什么可说的是空串。 */
export function describeCardAttention(report: AttentionReport | undefined, key: string | undefined): string {
  if (!report?.widget || !key) return "";
  const card = report.cards.find((entry) => entry.key === key);
  const flips = card?.flips ?? 0;
  if (!card || (card.shownMinutes < WORTH_MINUTES && card.taps === 0 && flips === 0)) return "";
  const shown = card.shownMinutes >= WORTH_MINUTES ? `小组件上挂了 ${hours(card.shownMinutes)}${card.leading ? "（现在还在最前面）" : ""}` : "";
  const tapped = card.taps === 0
    ? flips > 0 ? "他没点，翻过去了" : "他没点"
    : card.after === "chatted" ? "他点进来接着跟你聊了" : card.after === "done" ? "他在小组件上做完了" : "他点进来看了，没说话";
  return `，${[shown, tapped].filter(Boolean).join("，")}`;
}

/** 计划里「小组件」那一段：他放了小组件才有。卡上的明细跟在每张卡后面（describeCardAttention）。 */
export function describeWidget(report: AttentionReport | undefined, shelfKeys: string[]): string {
  if (!report?.widget) return "";
  const onShelf = report.cards.filter((card) => shelfKeys.includes(card.key));
  const allSeen = onShelf.length > 0 && onShelf.length >= shelfKeys.length && onShelf.every((card) => card.taps > 0 || (card.flips ?? 0) > 0 || card.shownMinutes >= SEEN_MINUTES);
  return [
    "他在手机桌面上放了你的小组件：解锁、回桌面时扫一眼，看到的是「今天」最前面那张卡，挂够几个钟头会换下一张，他也能自己翻到下一张。卡后面写着它在小组件上挂了多久、他点没点：挂了好几个钟头没点、或者被他翻过去的，他多半已经知道了或者不在意，别原样一直挂着；点进来接着聊的，是他在意的。",
    allSeen ? "「今天」的卡他在小组件上都看过了。" : "",
  ].filter(Boolean).join("");
}
