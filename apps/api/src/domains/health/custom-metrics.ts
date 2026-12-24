import { intlLocale, type Lang } from "@sofy/i18n/lang";
import { defineMigrations } from "@sofy/sql";
import type { TrackedMetricView } from "@sofy/protocol";
import { t, type MessageId } from "../../platform/messages.ts";

/**
 * 他自己报的数：读了几页、花了多少、心情几分、喝了几杯水、连续打卡、存了多少。
 * 手表不记、目录里也没有，Sofy 在对话里听到就当场定义一个"在看的数"，之后他每说一次记一笔。
 *
 * Sofy 只说清这件事带着哪些信息（单位、哪一种数、往哪边好、终点、能不能拆、哪一类、一个物件），
 * 长成什么样由 App 按约定的规则推（InfoForm.swift）。这里把一笔笔记录汇成每天的值、算进度和连续天数，
 * 再按信息写那一句大白话。
 */

export const CUSTOM_KINDS = ["total", "level", "reading", "activity"] as const;
export type CustomKind = (typeof CUSTOM_KINDS)[number];
export const BETTER = ["up", "down", "none"] as const;
export const TARGET_PERIODS = ["day", "week", "month", "once"] as const;
export const TONES = ["study", "sport", "rest", "life"] as const;

export interface CustomTarget {
  value: number;
  /** 按天、按周、按月算一次，或者一次性（到 by 那天为止）。 */
  per: (typeof TARGET_PERIODS)[number];
  /** 一次性目标的截止日，他的本地日期。 */
  by?: string;
}

export interface CustomDef {
  /** c_ 开头，模型起的英文短名。 */
  id: string;
  /** 他自己怎么叫它：读书、花钱、心情、喝水。 */
  name: string;
  /** 他怎么数它：页、元、分、杯、天。 */
  unit: string;
  /** total 一天越加越多；level 给状态打分，一天多次取平均；reading 看一眼读数或余额，取最新；activity 做没做。 */
  kind: CustomKind;
  better: (typeof BETTER)[number];
  target: CustomTarget | null;
  /** 同一天的几笔能按名目分开（午饭、打车）。 */
  split: boolean;
  tone: (typeof TONES)[number];
  /** 能一眼认出它的物件名（book、cup、wallet……），App 从黏土物件库里找，找不到就不放。 */
  object: string | null;
  /** 第一次说起时已经连续了几天（多邻国 41 天），从 seedDay 那天算起。 */
  seed?: { streak: number; day: string };
  createdAt: string;
}

export interface CustomEntry {
  day: string;
  value: number;
  label: string | null;
}

/** 一页最多几块：和手表的数共用 tracked.ts 的 MAX_TRACKED。 */
const ID_PATTERN = /^c_[a-z0-9_]{1,24}$/;

export function isCustomId(id: string): boolean {
  return ID_PATTERN.test(id);
}

/** 模型给的英文短名规整成 c_ 开头的 id。 */
export function customId(raw: string): string | null {
  const slug = raw.trim().toLowerCase().replace(/^c_/, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 24);
  return slug ? `c_${slug}` : null;
}

/** 他自己报的数：定义和一笔笔记录。 */
export const CUSTOM_METRIC_MIGRATIONS = defineMigrations("custom_metrics", [
  {
    id: 0,
    name: "老表登记（原来在构造函数里建）",
    up(sql) {
      sql`CREATE TABLE IF NOT EXISTS custom_metric (id TEXT PRIMARY KEY, def TEXT NOT NULL)`;
      sql`CREATE TABLE IF NOT EXISTS custom_log (id TEXT NOT NULL, day TEXT NOT NULL, value REAL NOT NULL, label TEXT, at TEXT NOT NULL)`;
    },
  },
]);

export class CustomStore {
  private readonly sql: SqlStorage;

  /** 表由 CUSTOM_METRIC_MIGRATIONS 建。 */
  constructor(sql: SqlStorage) {
    this.sql = sql;
  }

  get(id: string): CustomDef | undefined {
    const row = this.sql.exec<{ def: string }>("SELECT def FROM custom_metric WHERE id = ?", id).toArray()[0];
    return row ? (JSON.parse(row.def) as CustomDef) : undefined;
  }

  all(): CustomDef[] {
    return this.sql.exec<{ def: string }>("SELECT def FROM custom_metric").toArray().map((row) => JSON.parse(row.def) as CustomDef);
  }

  put(def: CustomDef): void {
    this.sql.exec("INSERT INTO custom_metric (id, def) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET def = excluded.def", def.id, JSON.stringify(def));
  }

  log(id: string, day: string, value: number, label: string | null, at: Date): void {
    this.sql.exec("INSERT INTO custom_log (id, day, value, label, at) VALUES (?, ?, ?, ?, ?)", id, day, value, label, at.toISOString());
  }

  /** 读数类（余额、体重）一天只留最后一笔：改口时覆盖。 */
  replaceDay(id: string, day: string, value: number, at: Date): void {
    this.sql.exec("DELETE FROM custom_log WHERE id = ? AND day = ?", id, day);
    this.log(id, day, value, null, at);
  }

  /** 撤掉某天的记录（他说记错了）。 */
  clearDay(id: string, day: string): number {
    return this.sql.exec("DELETE FROM custom_log WHERE id = ? AND day = ?", id, day).rowsWritten;
  }

  entries(id: string, from: string, to: string): CustomEntry[] {
    return this.sql
      .exec<{ day: string; value: number; label: string | null }>("SELECT day, value, label FROM custom_log WHERE id = ? AND day >= ? AND day <= ? ORDER BY day, at", id, from, to)
      .toArray();
  }

  /** 最后一次记是哪天：长期满了时，最久没记的那块先退下去。 */
  lastDay(id: string): string | null {
    return this.sql.exec<{ day: string | null }>("SELECT MAX(day) AS day FROM custom_log WHERE id = ?", id).toArray()[0]?.day ?? null;
  }
}

/** 一笔笔记录汇成每天一个值：累加的求和，打分的取平均，读数取最后一笔，做没做记 1（做了多久就是分钟数）。 */
export function dailyValues(def: CustomDef, entries: CustomEntry[]): { day: string; value: number }[] {
  const byDay = new Map<string, number[]>();
  for (const entry of entries) byDay.set(entry.day, [...(byDay.get(entry.day) ?? []), entry.value]);
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, values]) => {
      const sum = values.reduce((total, value) => total + value, 0);
      const value = def.kind === "level" ? sum / values.length : def.kind === "reading" ? values.at(-1)! : sum;
      return { day, value: Math.round(value * 100) / 100 };
    });
}

/** 目标这一期从哪天开始：今天、本周一、本月一号，一次性的从记下它那天起。 */
export function periodStart(def: CustomDef, today: string): string {
  const per = def.target?.per ?? "day";
  if (per === "day") return today;
  if (per === "month") return `${today.slice(0, 8)}01`;
  if (per === "week") {
    const date = new Date(`${today}T00:00:00Z`);
    const back = (date.getUTCDay() + 6) % 7;
    return addDays(today, -back);
  }
  return def.createdAt.slice(0, 10);
}

/** 第一次说起时已经连续的那些天：没有一笔笔记录，按他说的补成做了，一周七个点才对得上"连续 41 天"。不存进库。 */
export function withSeedDays(def: CustomDef, days: { day: string; value: number }[], from: string): { day: string; value: number }[] {
  if (def.kind !== "activity" || !def.seed || def.seed.streak <= 1) return days;
  const have = new Set(days.map((day) => day.day));
  const seeded: { day: string; value: number }[] = [];
  for (let back = 1; back < def.seed.streak; back++) {
    const day = addDays(def.seed.day, -back);
    if (day < from) break;
    if (!have.has(day)) seeded.push({ day, value: 1 });
  }
  return [...seeded, ...days].sort((a, b) => a.day.localeCompare(b.day));
}

/** 做没做的连续天数：从最新一天往回数；连到第一次说起的那天，接上他报的天数。 */
export function streakOf(def: CustomDef, days: { day: string; value: number }[], today: string): number {
  const done = new Set(days.filter((day) => day.value > 0).map((day) => day.day));
  // 今天还没做不算断：从昨天往回数。
  const end = done.has(today) ? today : addDays(today, -1);
  if (def.seed && def.seed.day <= end) {
    let unbroken = true;
    for (let day = addDays(def.seed.day, 1); day <= end; day = addDays(day, 1)) {
      if (!done.has(day)) {
        unbroken = false;
        break;
      }
    }
    if (unbroken) return def.seed.streak + daysBetween(def.seed.day, end);
  }
  let count = 0;
  for (let day = end; done.has(day); day = addDays(day, -1)) count += 1;
  return count;
}

export interface CustomFigures {
  target?: NonNullable<TrackedMetricView["target"]>;
  streak?: number;
  parts?: { label: string; value: number }[];
  /** 越少越好的数这一期超过了目标：算越线。 */
  over: boolean;
  line: string;
}

/** 进度、连续天数、分项，和方块最底下那句大白话（用 lang 写；给模型看的传 zh-Hans）。 */
export function customFigures(def: CustomDef, days: { day: string; value: number }[], entries: CustomEntry[], today: string, lang: Lang): CustomFigures {
  const start = periodStart(def, today);
  const inPeriod = days.filter((day) => day.day >= start && day.day <= today);
  const latest = days.at(-1);
  let current: number | null = null;
  if (def.target) {
    if (def.kind === "reading") current = latest?.value ?? null;
    else if (def.kind === "level") current = inPeriod.length ? inPeriod.reduce((sum, day) => sum + day.value, 0) / inPeriod.length : null;
    else current = inPeriod.reduce((sum, day) => sum + day.value, 0);
  }
  const target = def.target && current !== null
    ? { value: def.target.value, per: def.target.per, ...(def.target.by ? { by: def.target.by } : {}), current: Math.round(current * 100) / 100, share: def.target.value > 0 ? Math.max(0, current / def.target.value) : 0 }
    : undefined;
  const streak = def.kind === "activity" ? streakOf(def, days, today) : undefined;
  // 分项：有目标的按这一期汇总（这个月花在哪），没有的按最近七天（到最新那天）汇总。
  // 原来没有目标的只看最新那天，那天只记了一类就没有分项，长期页不分类、卡上却分了。
  let parts: { label: string; value: number }[] | undefined;
  if (def.split) {
    const to = def.target ? today : latest?.day ?? today;
    const from = def.target ? start : addDays(to, -6);
    const sums = new Map<string, number>();
    for (const entry of entries) if (entry.label && entry.day >= from && entry.day <= to) sums.set(entry.label, (sums.get(entry.label) ?? 0) + entry.value);
    const list = [...sums.entries()].map(([label, value]) => ({ label, value: Math.round(value * 100) / 100 })).sort((a, b) => b.value - a.value);
    if (list.length >= 2) parts = list.slice(0, 5);
  }
  const over = Boolean(target && def.better === "down" && target.share > 1);
  return { ...(target ? { target } : {}), ...(streak !== undefined ? { streak } : {}), ...(parts ? { parts } : {}), over, line: plainLine(def, days, today, target, streak, parts, lang) };
}

const PER: Record<"day" | "week" | "month", MessageId> = { day: "custom.per.day", week: "custom.per.week", month: "custom.per.month" };

/** 方块最底下那句：从信息推，不按名字写。 */
function plainLine(def: CustomDef, days: { day: string; value: number }[], today: string, target: CustomFigures["target"], streak: number | undefined, parts: CustomFigures["parts"], lang: Lang): string {
  // 「46 元」「3 万元」「8 杯」「46円」「$12」。
  const amount = (value: number) => formatQuantity(value, def.unit, lang);
  if (!days.length) return t(lang, "custom.empty");
  if (streak !== undefined) {
    const doneToday = days.some((day) => day.day === today && day.value > 0);
    if (streak === 0) return t(lang, "custom.notYetToday");
    return t(lang, doneToday ? "custom.streak" : "custom.streakNotToday", { days: streak });
  }
  if (target) {
    // 一次性的目标没有「今天」「这周」这一截；别的语言里它可能在句尾，空出来的空格收掉。
    const per = target.per === "once" ? "" : t(lang, PER[target.per]);
    const left = target.value - target.current;
    if (def.better === "down") {
      const line = left >= 0 ? t(lang, isMoney(def.unit) ? "custom.leftSpend" : "custom.leftUse", { per, value: amount(left) }) : t(lang, "custom.over", { per, value: amount(-left) });
      return line.replace(/\s+/g, " ").trim();
    }
    if (left <= 0) return per ? t(lang, "custom.reachedPer", { per, value: amount(target.value) }) : t(lang, "custom.reached", { value: amount(target.value) });
    // 方块一行放得下十来个字：终点的值大数和进度条已经说了，这句只说还差多少、还剩几天。
    if (target.by) return t(lang, "custom.byLeft", { value: formatAmount(left, def.unit, lang), days: Math.max(0, daysBetween(today, target.by)) });
    return t(lang, "custom.toGo", { target: amount(target.value), value: amount(left) });
  }
  const latest = days.at(-1)!;
  // 能拆的数：说最大的那一项（午饭最多），比"今天开始记"有用。
  const lead = parts?.[0];
  if (lead && parts!.length >= 2) return t(lang, "custom.lead", { label: lead.label, value: amount(lead.value) });
  const before = days.filter((day) => day.day !== latest.day).map((day) => day.value);
  if (before.length >= 3) {
    const usual = [...before].sort((a, b) => a - b)[Math.floor(before.length / 2)]!;
    return t(lang, "custom.usual", { value: amount(usual) });
  }
  if (def.kind === "level" || def.kind === "reading") return days.length === 1 ? t(lang, "custom.firstReading") : t(lang, "custom.readings", { count: days.length });
  return days.length === 1 ? t(lang, "custom.firstDay") : t(lang, "custom.days", { days: days.length });
}

/** 他说的单位是不是钱：越少越好的钱说「还能花」，别的说「还能用」。 */
const MONEY = /^(元|块|块钱|塊|塊錢|圓|円|원|₩|¥|￥|\$|US\$|€|£|美元|美金|日元|日圓|韩元|韓元|欧元|歐元|英镑|英鎊|港币|港幣|台币|台幣|新台币|新台幣|ドル|ユーロ|달러|유로|dollars?|bucks?|usd|eur|euros?|pesos?|yen|won|yuan|rmb|cny|jpy|krw|mxn|ars|clp|cop|pen|soles?|gbp|pounds?)$/i;

function isMoney(unit: string): boolean {
  return MONEY.test(unit.trim());
}

/** 「1.8 万」「46」「7.5」「18,000」：中文里过万的钱、步数、字数写成几万，别的语言按各自的习惯分位。 */
export function formatAmount(value: number, unit: string, lang: Lang): string {
  const chinese = lang === "zh-Hans" || lang === "zh-Hant";
  if (chinese && Math.abs(value) >= 10000 && /元|块|塊|步|字/.test(unit)) return `${trim(value / 10000, lang, 1)} ${lang === "zh-Hant" ? "萬" : "万"}`;
  return trim(value, lang, 2);
}

/**
 * 数接上他说的单位：「46 元」「1.8 万元」「8 杯」「46円」「3잔」「30 pages」「$12」「12 €」。
 * 货币符号写在前面（西语的欧元写在后面）；日文、韩文的单位紧贴着数，拉丁字母的单位（km）空一格。
 */
export function formatQuantity(value: number, unit: string, lang: Lang): string {
  const number = formatAmount(value, unit, lang);
  if (/^(\$|US\$|£|¥|￥|₩)$/.test(unit) || (unit === "€" && lang !== "es")) return `${unit}${number}`;
  if (/[万萬]$/.test(number) || ((lang === "ja" || lang === "ko") && !/^[A-Za-z]/.test(unit))) return `${number}${unit}`;
  return `${number} ${unit}`.trim();
}

/** 照原值写，最多 digits 位小数（他记的 49.08 不写成 49.1；上万缩成「1.8 万」时留一位）。 */
function trim(value: number, lang: Lang, digits: number): string {
  return new Intl.NumberFormat(intlLocale(lang), { maximumFractionDigits: digits }).format(Math.round(value * 10 ** digits) / 10 ** digits);
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
