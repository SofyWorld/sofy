/**
 * 时区换算。模型给的是他所在时区的本地时间，换成绝对时间由代码做，不让模型算时差。
 * 和 apps/api/src/platform/time.ts 做的是同一件事，记忆包不依赖 apps/api，所以单独实现。
 */

const LOCAL_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?$/;

interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timezone: string): Intl.DateTimeFormat {
  let cached = formatters.get(timezone);
  if (!cached) {
    cached = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(timezone, cached);
  }
  return cached;
}

export function localParts(date: Date, timezone: string): LocalParts & { second: number } {
  const values: Record<string, number> = {};
  for (const part of formatter(timezone).formatToParts(date)) {
    if (part.type !== "literal") values[part.type] = Number(part.value);
  }
  return {
    year: values.year ?? 1970,
    month: values.month ?? 1,
    day: values.day ?? 1,
    hour: values.hour ?? 0,
    minute: values.minute ?? 0,
    second: values.second ?? 0,
  };
}

/** 这个时刻在该时区比 UTC 快多少毫秒。 */
function offsetMs(date: Date, timezone: string): number {
  const parts = localParts(date, timezone);
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

function partsToDate(parts: LocalParts, timezone: string): Date {
  const naive = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  // 用两次迭代处理夏令时切换前后的偏移变化。
  let guess = naive - offsetMs(new Date(naive), timezone);
  guess = naive - offsetMs(new Date(guess), timezone);
  return new Date(guess);
}

/**
 * "YYYY-MM-DD" 或 "YYYY-MM-DDTHH:mm"（该时区的本地时间）转成绝对时间。
 * 只有日期时按当天 00:00。格式不对或日期不存在返回 null。
 */
export function localToDate(local: string, timezone: string): Date | null {
  const match = LOCAL_PATTERN.exec(local.trim());
  if (!match) return null;
  const parts: LocalParts = {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: match[4] === undefined ? 0 : Number(match[4]),
    minute: match[5] === undefined ? 0 : Number(match[5]),
  };
  if (parts.month < 1 || parts.month > 12 || parts.day < 1 || parts.day > 31 || parts.hour > 23 || parts.minute > 59) return null;
  const date = partsToDate(parts, timezone);
  const check = localParts(date, timezone);
  if (check.year !== parts.year || check.month !== parts.month || check.day !== parts.day) return null;
  return date;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** 该时区的本地日期 "YYYY-MM-DD"。 */
export function localDay(date: Date, timezone: string): string {
  const parts = localParts(date, timezone);
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
}

/** 该时区的本地时间 "YYYY-MM-DDTHH:mm"，给模型看。 */
export function formatLocal(date: Date, timezone: string): string {
  const parts = localParts(date, timezone);
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}`;
}

/** date 之后（不含）第一个本地 hour:00。 */
export function nextLocalHour(date: Date, hour: number, timezone: string): Date {
  const parts = localParts(date, timezone);
  let candidate = partsToDate({ year: parts.year, month: parts.month, day: parts.day, hour, minute: 0 }, timezone);
  if (candidate.getTime() <= date.getTime()) {
    const tomorrow = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + 1));
    candidate = partsToDate(
      { year: tomorrow.getUTCFullYear(), month: tomorrow.getUTCMonth() + 1, day: tomorrow.getUTCDate(), hour, minute: 0 },
      timezone,
    );
  }
  return candidate;
}

export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

export function addMs(date: Date, ms: number): Date {
  return new Date(date.getTime() + ms);
}
