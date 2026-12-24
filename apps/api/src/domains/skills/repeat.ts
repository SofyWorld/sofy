import { langFromLocale } from "@sofy/i18n/lang";
import { localDay } from "@sofy/memory";
import { joinItems, t } from "../../platform/messages.ts";
import { formatClockText, zonedLocalToDate } from "../../platform/time.ts";
import { ToolInputError } from "../tools/kit.ts";

/**
 * 重复的时间：每天、每个工作日、每周几、每月几号的某个钟点。
 * 技能「到点自己动」用它；每天重复的提醒就是一个到点说一句话的技能，不另做一套。按他所在时区的本地时间算，夏令时前后也对。
 * 工作日按他所在地区的法定工作日算（days.ts）：放假的不算，调休上班的周末算；没有放假数据的地区只算周一到周五。
 */

export const REPEAT_EVERY = ["day", "weekday", "week", "month"] as const;

export interface Repeat {
  every: (typeof REPEAT_EVERY)[number];
  /** week：周几，1 是周一，7 是周日。 */
  days?: number[];
  /** month：几号，1 到 31；这个月没有那么多天就是月底那天。 */
  date?: number;
  /** 本地钟点 HH:mm。 */
  time: string;
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const WEEKDAY_NAMES = ["", "一", "二", "三", "四", "五", "六", "日"];

/** 模型交来的参数校验成 Repeat，不对的地方说清楚让它改。 */
export function parseRepeat(value: unknown): Repeat {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ToolInputError("schedule 要是一个对象，比如 {\"every\":\"weekday\",\"time\":\"09:00\"}");
  const raw = value as Record<string, unknown>;
  const every = raw.every;
  if (typeof every !== "string" || !(REPEAT_EVERY as readonly string[]).includes(every)) throw new ToolInputError("schedule.every 要是 day、weekday、week、month 之一");
  const time = typeof raw.time === "string" ? raw.time.trim().padStart(5, "0") : "";
  if (!TIME_PATTERN.test(time)) throw new ToolInputError("schedule.time 要是 HH:mm，比如 09:00");
  if (every === "week") {
    const days = Array.isArray(raw.days) ? [...new Set(raw.days.map(Number))].sort((a, b) => a - b) : [];
    if (days.length === 0 || days.some((day) => !Number.isInteger(day) || day < 1 || day > 7)) throw new ToolInputError("每周的要给 schedule.days，1 是周一、7 是周日，比如 [1,3]");
    return { every, days, time };
  }
  if (every === "month") {
    const date = Number(raw.date);
    if (!Number.isInteger(date) || date < 1 || date > 31) throw new ToolInputError("每月的要给 schedule.date，几号，1 到 31");
    return { every, date, time };
  }
  return { every: every as Repeat["every"], time };
}

/** 给模型看的一句：每天 09:00、每个工作日 09:00、每周一、三 20:00、每月 1 号 10:00。给人看的用 repeatText。 */
export function describeRepeat(repeat: Repeat): string {
  switch (repeat.every) {
    case "day":
      return `每天 ${repeat.time}`;
    case "weekday":
      return `每个工作日 ${repeat.time}`;
    case "week":
      return repeat.days?.length === 7 ? `每天 ${repeat.time}` : `每周${(repeat.days ?? []).map((day) => WEEKDAY_NAMES[day]).join("、")} ${repeat.time}`;
    case "month":
      return `每月 ${repeat.date} 号 ${repeat.time}`;
  }
}

/**
 * 给人看的一句，用这种语言：每天 09:00、Every weekday at 9:00 AM。withTime 为 false 时只说多久一次（近期的提醒列表里钟点另外显示）。
 * 星期几：中文写成「一、三」接在「每周」后面，别的语言用当地的简写（Mon、月、월）。
 */
export function repeatText(repeat: Repeat, locale: string, withTime = true): string {
  const lang = langFromLocale(locale);
  const days = repeat.every === "week" && repeat.days?.length !== 7 ? (repeat.days ?? []) : null;
  const rule =
    repeat.every === "weekday"
      ? t(lang, "repeat.weekdays")
      : repeat.every === "month"
        ? t(lang, "repeat.monthly", { date: repeat.date ?? 1 })
        : days
          ? t(lang, "repeat.weekly", { days: joinItems(lang, days.map((day) => weekdayName(day, lang, locale))) })
          : t(lang, "repeat.daily");
  return withTime ? t(lang, "repeat.withTime", { repeat: rule, clock: formatClockText(repeat.time, locale) }) : rule;
}

function weekdayName(day: number, lang: string, locale: string): string {
  if (lang === "zh-Hans" || lang === "zh-Hant") return WEEKDAY_NAMES[day]!;
  // 2001-01-01 是周一。
  return new Intl.DateTimeFormat(locale, { timeZone: "UTC", weekday: "short" }).format(new Date(Date.UTC(2001, 0, day)));
}

/**
 * after 之后（不含）下一次到点的绝对时间。最远看 400 天，找不到返回 null（规则不对时才会）。
 * isWorkday：哪天上班（WorkCalendar.isWorkday），只管「每个工作日」；不给就按周一到周五。
 */
export function nextOccurrence(repeat: Repeat, after: Date, timezone: string, isWorkday?: (day: string) => boolean): Date | null {
  const startDay = localDay(after, timezone);
  const base = Date.UTC(Number(startDay.slice(0, 4)), Number(startDay.slice(5, 7)) - 1, Number(startDay.slice(8, 10)));
  for (let offset = 0; offset <= 400; offset++) {
    const day = new Date(base + offset * 86_400_000);
    if (!matches(repeat, day, isWorkday)) continue;
    const at = zonedLocalToDate(`${day.toISOString().slice(0, 10)}T${repeat.time}`, timezone);
    if (at && at.getTime() > after.getTime()) return at;
  }
  return null;
}

/** 这一天（UTC 零点表示的本地日期）该不该动。 */
function matches(repeat: Repeat, day: Date, isWorkday?: (day: string) => boolean): boolean {
  // getUTCDay：0 是周日。换成 1 周一到 7 周日。
  const weekday = day.getUTCDay() === 0 ? 7 : day.getUTCDay();
  switch (repeat.every) {
    case "day":
      return true;
    case "weekday":
      return isWorkday ? isWorkday(day.toISOString().slice(0, 10)) : weekday <= 5;
    case "week":
      return (repeat.days ?? []).includes(weekday);
    case "month": {
      const lastDay = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0)).getUTCDate();
      return day.getUTCDate() === Math.min(repeat.date ?? 1, lastDay);
    }
  }
}
