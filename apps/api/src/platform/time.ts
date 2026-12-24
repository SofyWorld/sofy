/**
 * 时间都按用户设备的时区理解和说出来：模型给的是"本地几点"，存的是绝对时间。
 */

import { langFromLocale, type Lang } from "@sofy/i18n/lang";
import { t } from "./messages.ts";

export const DEFAULT_TIMEZONE = "UTC";

export function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

export function isValidLocale(locale: string): boolean {
  try {
    return Intl.getCanonicalLocales(locale).length === 1;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

interface WallClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function wallClock(date: Date, timezone: string): WallClock {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value);
  return { year: read("year"), month: read("month"), day: read("day"), hour: read("hour"), minute: read("minute"), second: read("second") };
}

/** 这个时区在这一刻比 UTC 快多少毫秒。 */
function offsetAt(date: Date, timezone: string): number {
  const wall = wallClock(date, timezone);
  const asUTC = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  return asUTC - Math.floor(date.getTime() / 1000) * 1000;
}

const LOCAL_PATTERN = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/;

/** 把"某时区的本地时间"（YYYY-MM-DDTHH:mm）换成绝对时间；格式不对返回 null。 */
export function zonedLocalToDate(local: string, timezone: string): Date | null {
  const match = LOCAL_PATTERN.exec(local.trim());
  if (!match) return null;
  const [year, month, day, hour, minute, second] = match.slice(1).map((value) => Number(value ?? 0)) as [
    number, number, number, number, number, number,
  ];
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return null;
  // 2 月 30 日、4 月 31 日这种不存在的日子返回 null，不顺延到下个月（Date.UTC 会把 2-30 算成 3-2）。
  if (new Date(Date.UTC(year, month - 1, day)).getUTCDate() !== day) return null;
  const naive = Date.UTC(year, month - 1, day, hour, minute, second);
  // 先按当前偏移猜一次，再用猜出来那一刻的偏移校正，夏令时切换前后也对。
  const guess = naive - offsetAt(new Date(naive), timezone);
  return new Date(naive - offsetAt(new Date(guess), timezone));
}

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 只有日期（YYYY-MM-DD）时，换成那天在这个时区的零点；格式不对返回 null。 */
export function zonedDateToDate(local: string, timezone: string): Date | null {
  return DATE_PATTERN.test(local.trim()) ? zonedLocalToDate(`${local.trim()}T00:00`, timezone) : null;
}

export function isSameLocalDay(a: Date, b: Date, timezone: string): boolean {
  return dayNumber(wallClock(a, timezone)) === dayNumber(wallClock(b, timezone));
}

/** 给人看的时刻：简体中文一律 24 小时（15:00），别的语言按当地习惯（3:00 PM、오후 3:00、下午3:00）。 */
export function formatClock(date: Date, timezone: string, locale: string): string {
  if (langFromLocale(locale) === "zh-Hans") return formatLocalISO(date, timezone).slice(11);
  return koreanDayPeriod(new Intl.DateTimeFormat(locale, { timeZone: timezone, hour: "numeric", minute: "2-digit" }).format(date), locale);
}

/** CLDR 48（Node 24 带的 ICU 78）把韩文的上下午写成 AM/PM，韩国人习惯的是 오전/오후，换回来。 */
function koreanDayPeriod(text: string, locale: string): string {
  return langFromLocale(locale) === "ko" ? text.replace(/\bAM\b/, "오전").replace(/\bPM\b/, "오후") : text;
}

/** 本地钟点 HH:mm 给人看，和 formatClock 一样：简体中文照写，别的语言按当地习惯（9:00 AM）。 */
export function formatClockText(time: string, locale: string): string {
  if (langFromLocale(locale) === "zh-Hans") return time;
  const [hour, minute] = time.split(":").map(Number);
  return koreanDayPeriod(new Intl.DateTimeFormat(locale, { timeZone: "UTC", hour: "numeric", minute: "2-digit" }).format(new Date(Date.UTC(2000, 0, 3, hour ?? 0, minute ?? 0))), locale);
}

/**
 * 星期几（周五、週五、Friday、金曜日、금요일）和一周以后的日子（10月30日、Oct 30、10월 30일）。
 * 中文用简写；日文、韩文的简写只有一个字（金、금），单独放不成话，别的语言也是全称读着顺，都用全称。
 */
export function formatWeekday(date: Date, timezone: string, locale: string): string {
  const lang = langFromLocale(locale);
  return new Intl.DateTimeFormat(locale, { timeZone: timezone, weekday: lang === "zh-Hans" || lang === "zh-Hant" ? "short" : "long" }).format(date);
}

export function formatMonthDay(date: Date, timezone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone: timezone, month: "short", day: "numeric" }).format(date);
}

/** 单独占一行时句首大写：英文、西语的时间和重复规则在字表里是小写开头（好接在句子中间），放在卡片、清单上要大写。 */
export function capitalizeFirst(text: string, locale: string): string {
  const [first = "", ...rest] = text;
  return first.toLocaleUpperCase(locale) + rest.join("");
}

/** 英文界面里很少说 the day after tomorrow，后天也写星期几。 */
const saysDayAfterTomorrow = (lang: Lang) => lang !== "en";

/** 给人看的日期，全天的日程用：今天、明天、后天、周五、10月30日，各语言照 messages 里的说法。跨天时写成"10月30日–11月2日"。 */
export function formatDay(start: Date, lastDay: Date, now: Date, timezone: string, locale: string): string {
  const lang = langFromLocale(locale);
  const day = (date: Date) => {
    const days = dayNumber(wallClock(date, timezone)) - dayNumber(wallClock(now, timezone));
    if (days === 0) return t(lang, "day.today");
    if (days === 1) return t(lang, "day.tomorrow");
    if (days === 2 && saysDayAfterTomorrow(lang)) return t(lang, "day.dayAfterTomorrow");
    if (days > 1 && days < 7) return formatWeekday(date, timezone, locale);
    return formatMonthDay(date, timezone, locale);
  };
  return isSameLocalDay(start, lastDay, timezone) ? t(lang, "day.allDay", { day: day(start) }) : `${day(start)}–${day(lastDay)}`;
}

function dayNumber(wall: WallClock): number {
  return Math.round(Date.UTC(wall.year, wall.month - 1, wall.day) / 86_400_000);
}

const pad = (value: number) => String(value).padStart(2, "0");

/** 给模型看的"现在"：本地日期、星期、时刻，加上时区名。 */
export function describeNow(now: Date, timezone: string): string {
  const wall = wallClock(now, timezone);
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "long" }).format(now);
  return `${wall.year}-${pad(wall.month)}-${pad(wall.day)}T${pad(wall.hour)}:${pad(wall.minute)}（${weekday}，时区 ${timezone}）`;
}

/**
 * 一条外面的消息离现在多久，给模型看（搜索结果、读到的网页）：「3 天前」「4 个月前」「1 年多前」。
 * 模型自己算日期差不靠谱，会把去年的消息当成刚出的，所以替它算好。
 */
export function describeAge(published: Date, now: Date, timezone: string): string {
  const days = dayNumber(wallClock(now, timezone)) - dayNumber(wallClock(published, timezone));
  if (days < 0) return "日期在今天之后";
  if (days === 0) return "今天";
  if (days === 1) return "昨天";
  if (days < 14) return `${days} 天前`;
  if (days < 60) return `${Math.round(days / 7)} 周前`;
  if (days < 365) return `${Math.round(days / 30)} 个月前`;
  const years = Math.floor(days / 365);
  return days % 365 < 30 ? `${years} 年前` : `${years} 年多前`;
}

/** 给模型看的本地时间，和 set_reminder 要的格式一致。 */
export function formatLocalISO(date: Date, timezone: string): string {
  const wall = wallClock(date, timezone);
  return `${wall.year}-${pad(wall.month)}-${pad(wall.day)}T${pad(wall.hour)}:${pad(wall.minute)}`;
}

/** 给人看的时间：今晚 20:00、明天 09:00、周五 09:00、10月30日 09:00，各语言照 messages 里的说法（英文、西语小写开头，单独放时用 capitalizeFirst）。 */
export function formatWhen(date: Date, now: Date, timezone: string, locale: string): string {
  const lang = langFromLocale(locale);
  const target = wallClock(date, timezone);
  const days = dayNumber(target) - dayNumber(wallClock(now, timezone));
  const evening = target.hour >= 18;
  const clock = formatClock(date, timezone, locale);
  if (days === 0) return t(lang, evening ? "when.tonight" : "when.today", { clock });
  if (days === 1) return t(lang, evening ? "when.tomorrowNight" : "when.tomorrow", { clock });
  if (days === 2 && saysDayAfterTomorrow(lang)) return t(lang, "when.dayAfterTomorrow", { clock });
  if (days > 1 && days < 7) return t(lang, "when.weekday", { weekday: formatWeekday(date, timezone, locale), clock });
  return t(lang, "when.date", { date: formatMonthDay(date, timezone, locale), clock });
}
