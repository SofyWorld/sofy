/**
 * 卡片上的日子和钟点，一律交给 Intl 按语言写（zh：19:30、10月30日、周三；en：7:30 PM、Oct 30、Wednesday），
 * 不手写「月」「日」，也不假定 24 小时制。时区按日程自己的（他的时区），没有就是这台设备的。
 * 和 iPhone 的 EventFace.clock / dayWord / Countdown、AUICardView.updatedText 同一个分法。
 */

const partsCache = new Map<string, Intl.DateTimeFormat>();

/** 时区名能不能用；不能用（拼错、老浏览器不认）就按这台设备的时区。 */
export function validZone(zone: string | undefined): string | undefined {
  if (!zone) return undefined;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return zone;
  } catch {
    return undefined;
  }
}

/** 某个时刻在某个时区里是哪年哪月哪日几点。 */
export function zonedParts(date: Date, zone?: string): { year: number; month: number; day: number; hour: number } {
  const id = zone ?? "";
  let format = partsCache.get(id);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", hourCycle: "h23" });
    partsCache.set(id, format);
  }
  const parts: Record<string, number> = {};
  for (const part of format.formatToParts(date)) if (part.type !== "literal") parts[part.type] = Number(part.value);
  return { year: parts.year ?? 1970, month: parts.month ?? 1, day: parts.day ?? 1, hour: (parts.hour ?? 0) % 24 };
}

/** 那天离今天隔几天：0 是今天，1 是明天，过去的是负数。按那个时区的日历算。 */
export function daysFromToday(date: Date, zone: string | undefined, now: Date): number {
  const a = zonedParts(now, zone);
  const b = zonedParts(date, zone);
  return Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86_400_000);
}

/** 钟点：zh 09:30，en 9:30 AM（系统的短钟点，和 iPhone 的 time: .shortened 一样）。 */
export function clock(date: Date, zone: string | undefined, locale: string): string {
  return new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone: zone }).format(date);
}

/** 几号（全天的事大字写它）。 */
export function dayNumber(date: Date, zone: string | undefined): string {
  return String(zonedParts(date, zone).day);
}

/** 月和日：zh 10月30日，en Oct 30。 */
export function monthDay(date: Date, zone: string | undefined, locale: string): string {
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone: zone }).format(date);
}

export interface DayWords {
  today: string;
  tonight: string;
  tomorrow: string;
  tomorrowNight: string;
  dayAfter: string;
}

/** 今天 / 今晚 / 明天 / 明晚 / 后天 / 周三 / 10月30日。中文写「周三」，别的语言写全称。 */
export function dayWord(date: Date, zone: string | undefined, now: Date, locale: string, words: DayWords): string {
  const evening = zonedParts(date, zone).hour >= 18;
  const days = daysFromToday(date, zone, now);
  if (days === 0) return evening ? words.tonight : words.today;
  if (days === 1) return evening ? words.tomorrowNight : words.tomorrow;
  if (days === 2) return words.dayAfter;
  if (days >= 3 && days < 7) {
    return new Intl.DateTimeFormat(locale, { weekday: locale.toLowerCase().startsWith("zh") ? "short" : "long", timeZone: zone }).format(date);
  }
  return monthDay(date, zone, locale);
}

/** 离一件事还有多久。存的是数，说成哪句话由界面层定。 */
export type Countdown =
  /** 开始了不到一小时。 */
  | { kind: "started" }
  | { kind: "minutes"; minutes: number }
  /** 几小时几分；分钟不到 5 分时是 0，不写。 */
  | { kind: "hours"; hours: number; minutes: number }
  | { kind: "days"; days: number };

/** 还有 3 小时 20 分 / 还有 2 天 / 刚刚开始；过了一小时以上是 null。 */
export function countdownUntil(date: Date, now: Date): Countdown | null {
  const seconds = (date.getTime() - now.getTime()) / 1000;
  if (seconds < 0) return seconds > -3600 ? { kind: "started" } : null;
  const minutes = Math.trunc(seconds / 60);
  if (minutes < 60) return { kind: "minutes", minutes: Math.max(minutes, 1) };
  if (minutes < 24 * 60) return { kind: "hours", hours: Math.trunc(minutes / 60), minutes: minutes % 60 >= 5 ? minutes % 60 : 0 };
  return { kind: "days", days: Math.trunc(minutes / (24 * 60)) };
}

/** 贴纸上的 YYYY-MM-DD（公历），这台设备时区里那天的零点；读不出来是 null。 */
export function isoDay(iso: string): Date | null {
  const match = /^(\d{1,4})-(\d{1,2})-(\d{1,2})$/.exec(iso.trim());
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

/** 两个时刻在这台设备的日历上是不是同一天。 */
export function sameLocalDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** 卡片角上什么时候改过：刚改的、今天几点、昨天几点、哪天。 */
export type Updated = { kind: "justNow" } | { kind: "today"; time: string } | { kind: "yesterday"; time: string } | { kind: "day"; day: string };

export function updatedAt(date: Date, now: Date, locale: string): Updated {
  if (now.getTime() - date.getTime() < 60_000) return { kind: "justNow" };
  const time = clock(date, undefined, locale);
  if (sameLocalDay(date, now)) return { kind: "today", time };
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (sameLocalDay(date, yesterday)) return { kind: "yesterday", time };
  return { kind: "day", day: monthDay(date, undefined, locale) };
}

/** 这个地区一周从哪天排起：1 周一 … 7 周日（Intl 的 weekInfo）。老浏览器没有 weekInfo 时按地区猜。 */
export function firstDayOfWeek(locale: string): number {
  try {
    const intl = new Intl.Locale(locale) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    const info = typeof intl.getWeekInfo === "function" ? intl.getWeekInfo() : intl.weekInfo;
    if (info && info.firstDay >= 1 && info.firstDay <= 7) return info.firstDay;
    const region = intl.maximize().region ?? "";
    return SUNDAY_FIRST.has(region) ? 7 : 1;
  } catch {
    return 1;
  }
}

/** 一周从周日排起的地区（CLDR）。 */
const SUNDAY_FIRST: ReadonlySet<string> = new Set(
  "AG AS BD BR BS BT BW BZ CA CO DM DO ET GT GU HK HN ID IL IN JM JP KE KH KR LA MH MM MO MT MX MZ NI NP PA PE PH PK PR PT PY SA SG SV TH TT TW UM US VE VI WS YE ZA ZW".split(" "),
);

export interface WeekDay {
  date: Date;
  isToday: boolean;
  isEvent: boolean;
}

/** 这件事所在的那一周（没有日子就是这一周）的七天，从这个地区一周的第一天排起。 */
export function weekOf(date: Date | undefined, now: Date, firstDay: number): WeekDay[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const anchor = date ? new Date(date.getFullYear(), date.getMonth(), date.getDate()) : today;
  const first = firstDay % 7;
  const since = (anchor.getDay() - first + 7) % 7;
  return Array.from({ length: 7 }, (_, offset) => {
    const day = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - since + offset);
    return { date: day, isToday: sameLocalDay(day, today), isEvent: date ? sameLocalDay(date, day) : false };
  });
}
