import { Solar } from "lunar-javascript";
import { HOLIDAY_CN } from "./data/holiday-cn.ts";

/**
 * 日子本身的事：哪天放假、哪天调休上班、农历几号、哪天是节气。
 * 中国大陆按国务院的放假通知（holiday-cn，带调休）；别的地区按 Nager.Date 的公众假期（没有调休这回事）。农历和节气本地算（lunar-javascript）。
 * 「每个工作日」的技能按这里的工作日跑：国庆不响，调休上班的周日照响。
 */

export interface DayFacts {
  /** 本地日期 YYYY-MM-DD。 */
  day: string;
  /** 1 是周一，7 是周日。 */
  weekday: number;
  workday: boolean;
  /** 放假的节日名（春节、元旦、Labour Day）。 */
  holiday?: string;
  /** 调休上班：本来是周末，因为哪个节日要上班。 */
  swapFor?: string;
  /** 农历日期：九月廿九；初一写成月份（十月）。 */
  lunar: string;
  /** 节气：立冬。 */
  term?: string;
  /** 农历节日：中秋节、重阳节（放不放假看 holiday）。 */
  festival?: string;
}

interface Special {
  name: string;
  off: boolean;
}

/** 一个地区几年里特殊的日子。没有数据的地区只按周一到周五算。 */
export class WorkCalendar {
  readonly region: string | undefined;
  private readonly specials: Map<string, Special>;

  constructor(region: string | undefined, specials: Map<string, Special>) {
    this.region = region;
    this.specials = specials;
  }

  /** 这一天上不上班：放假的不上，调休的周末要上，其余周一到周五上。 */
  isWorkday(day: string): boolean {
    const special = this.specials.get(day);
    if (special) return !special.off;
    return weekdayOf(day) <= 5;
  }

  facts(day: string): DayFacts {
    const special = this.specials.get(day);
    const weekday = weekdayOf(day);
    const lunar = Solar.fromYmd(Number(day.slice(0, 4)), Number(day.slice(5, 7)), Number(day.slice(8, 10))).getLunar();
    const lunarDay = lunar.getDayInChinese();
    const term = lunar.getJieQi();
    const festival = lunar.getFestivals()[0];
    return {
      day,
      weekday,
      workday: this.isWorkday(day),
      ...(special?.off ? { holiday: special.name } : {}),
      ...(special && !special.off ? { swapFor: special.name } : {}),
      lunar: lunarDay === "初一" ? `${lunar.getMonthInChinese()}月` : `${lunar.getMonthInChinese()}月${lunarDay}`,
      ...(term ? { term } : {}),
      ...(festival ? { festival } : {}),
    };
  }
}

/** 1 是周一，7 是周日。 */
export function weekdayOf(day: string): number {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

/** 从 day 起往后数 offset 天的本地日期。 */
export function addDays(day: string, offset: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
}

const HOLIDAY_CN_URL = (year: number) => `https://cdn.jsdelivr.net/gh/NateScarlet/holiday-cn@master/${year}.json`;
const NAGER_URL = (year: number, region: string) => `https://date.nager.at/api/v3/PublicHolidays/${year}/${region}`;
/** 放假通知一年一份，取到的在边缘缓存里放一天；同一个 Sofy 实例里放半天。 */
const EDGE_TTL_SECONDS = 86_400;
const MEMORY_TTL_MS = 12 * 3_600_000;
const FETCH_TIMEOUT_MS = 3000;

const loaded = new Map<string, { at: number; specials: Map<string, Special> }>();

/**
 * 他所在地区这几年的日历。取不到网上的就用随包带的（中国大陆），再不行就只按周一到周五算，从不报错：
 * 放假数据是锦上添花，技能和提醒不能因为它取不到就不排。
 */
export async function loadWorkCalendar(region: string | undefined, years: number[]): Promise<WorkCalendar> {
  const specials = new Map<string, Special>();
  if (region) {
    const parts = await Promise.all([...new Set(years)].map((year) => yearSpecials(region, year)));
    for (const part of parts) for (const [day, special] of part) specials.set(day, special);
  }
  return new WorkCalendar(region, specials);
}

/**
 * 不等网的版本：用这个实例里已经取到的；没取到过的年份用随包的（中国大陆）或者只按周一到周五。
 * 给同步的地方用（后台计划的输入），回话那一轮先用 loadWorkCalendar 取过，这里一般都是新的。
 */
export function cachedWorkCalendar(region: string | undefined, years: number[]): WorkCalendar {
  const specials = new Map<string, Special>();
  if (region) {
    for (const year of new Set(years)) {
      const part = loaded.get(`${region}:${year}`)?.specials ?? (region === "CN" ? bundledChina(year) : new Map<string, Special>());
      for (const [day, special] of part) specials.set(day, special);
    }
  }
  return new WorkCalendar(region, specials);
}

async function yearSpecials(region: string, year: number): Promise<Map<string, Special>> {
  const key = `${region}:${year}`;
  const cached = loaded.get(key);
  if (cached && Date.now() - cached.at < MEMORY_TTL_MS) return cached.specials;
  const specials = region === "CN" ? await chinaYear(year) : await nagerYear(region, year);
  // 网上没取到（null）时不记，下回再试；中国大陆退回随包的那份。
  if (specials) loaded.set(key, { at: Date.now(), specials });
  return specials ?? (region === "CN" ? bundledChina(year) : new Map());
}

function bundledChina(year: number): Map<string, Special> {
  return new Map((HOLIDAY_CN[year] ?? []).map(([monthDay, name, off]) => [`${year}-${monthDay}`, { name, off: off === 1 }]));
}

interface HolidayCnFile {
  days?: { name?: string; date?: string; isOffDay?: boolean }[];
}

async function chinaYear(year: number): Promise<Map<string, Special> | null> {
  const file = await getJSON<HolidayCnFile>(HOLIDAY_CN_URL(year));
  if (!file || !Array.isArray(file.days)) return null;
  // 通知还没出（明年的，十一月前后才发）时是空的：随包的有就用随包的。
  if (file.days.length === 0) return HOLIDAY_CN[year] ? bundledChina(year) : new Map();
  const specials = new Map<string, Special>();
  for (const entry of file.days) {
    if (entry.date && entry.name && typeof entry.isOffDay === "boolean") specials.set(entry.date, { name: entry.name, off: entry.isOffDay });
  }
  return specials;
}

interface NagerHoliday {
  date?: string;
  localName?: string;
  name?: string;
  global?: boolean;
  types?: string[];
}

async function nagerYear(region: string, year: number): Promise<Map<string, Special> | null> {
  const holidays = await getJSON<NagerHoliday[]>(NAGER_URL(year, region));
  if (!holidays) return null;
  const specials = new Map<string, Special>();
  // 只要全国放的公众假期：只在某个州放的、银行假日、纪念日不算他放假。
  for (const holiday of Array.isArray(holidays) ? holidays : []) {
    if (!holiday.date || holiday.global === false || !(holiday.types ?? ["Public"]).includes("Public")) continue;
    specials.set(holiday.date, { name: holiday.localName || holiday.name || "", off: true });
  }
  return specials;
}

/** 取一个 JSON，失败、超时、不是 JSON 都返回 null。Nager 对没数据的地区回 204 或 404，也是 null（那就当没有假期数据）。 */
async function getJSON<T>(url: string): Promise<T | null> {
  try {
    const response = await fetch(url, {
      headers: { "user-agent": "Sofy/1.0 (https://example.com; hello@example.com)", accept: "application/json" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": EDGE_TTL_SECONDS, "300-599": -1 } },
    });
    if (response.status === 204 || response.status === 404) return [] as unknown as T;
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

const WEEKDAY_ZH = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];

/** 给模型看的一天：周四 放假（国庆节） 农历八月廿一。 */
export function describeDay(facts: DayFacts, withLunar: boolean): string {
  const parts = [`${facts.day} ${WEEKDAY_ZH[facts.weekday]}`];
  if (facts.holiday) parts.push(`放假（${facts.holiday}）`);
  else if (facts.swapFor) parts.push(`调休上班（${facts.swapFor}）`);
  else parts.push(facts.workday ? "上班" : "休息");
  if (withLunar) parts.push(`农历${facts.lunar}`);
  if (facts.term) parts.push(facts.term);
  if (withLunar && facts.festival && facts.festival !== facts.holiday) parts.push(facts.festival);
  return parts.join(" ");
}

/** 连着放假的一段（周末连上节日算一段）：给模型的「接下来的假期」用。 */
interface Break {
  name: string;
  from: string;
  to: string;
  swaps: string[];
}

/**
 * 每轮带给模型的日子（短短一段）：今天农历几号、接下来一个月里的节气和农历节日、两个月里的假期和调休。
 * 不用他问，Sofy 排计划、说「这周末」「放假前」时心里有数。没有放假数据的地区只写节气（说中文的才写农历）。
 */
export function describeComingDays(calendar: WorkCalendar, today: string, withLunar: boolean): string {
  const lines: string[] = [];
  const todayFacts = calendar.facts(today);
  lines.push(`今天：${describeDay(todayFacts, withLunar)}。`);
  const marks: string[] = [];
  for (let offset = 1; offset <= 30; offset++) {
    const facts = calendar.facts(addDays(today, offset));
    if (facts.term) marks.push(`${facts.day.slice(5)} ${facts.term}`);
    if (withLunar && facts.festival && !facts.holiday) marks.push(`${facts.day.slice(5)} ${facts.festival}`);
  }
  if (marks.length) lines.push(`一个月里的节气和节日：${marks.join("，")}。`);
  const breaks = comingBreaks(calendar, today, 62);
  for (const item of breaks) {
    const swaps = item.swaps.length ? `，${[...item.swaps].sort().map((day) => `${day.slice(5)}（${WEEKDAY_ZH[weekdayOf(day)]}）`).join("、")} 调休上班` : "";
    const span = item.from === item.to ? `${item.from.slice(5)} 放假一天` : `${item.from.slice(5)} 到 ${item.to.slice(5)} 放假，共 ${dayCount(item.from, item.to)} 天`;
    lines.push(`${item.name}：${span}${swaps}。`);
  }
  return lines.join("\n");
}

/** within 天里的假期（只算有名字的节日带出来的那几段，普通周末不算）。 */
export function comingBreaks(calendar: WorkCalendar, today: string, within: number): Break[] {
  const breaks: Break[] = [];
  const pendingSwaps: { name: string; day: string }[] = [];
  let current: Break | undefined;
  for (let offset = 0; offset <= within; offset++) {
    const day = addDays(today, offset);
    const facts = calendar.facts(day);
    if (facts.holiday) {
      if (!current) {
        // 往前把连着的周末带上：周六周日接着周一放假，假期从周六算。
        let from = day;
        while (!calendar.isWorkday(addDays(from, -1)) && from > today) from = addDays(from, -1);
        current = { name: facts.holiday, from, to: day, swaps: [] };
      } else current.to = day;
    } else if (current && !facts.workday) {
      current.to = day;
    } else if (current) {
      breaks.push(current);
      current = undefined;
    }
    if (facts.swapFor) {
      const owner = breaks.find((item) => item.name === facts.swapFor) ?? (current?.name === facts.swapFor ? current : undefined);
      if (owner) owner.swaps.push(day);
      else pendingSwaps.push({ name: facts.swapFor, day });
    }
  }
  if (current) breaks.push(current);
  // 调休在假期前面的（先上班后放假）：挂到后面同名的那段上。
  for (const swap of pendingSwaps) breaks.find((item) => item.name === swap.name)?.swaps.push(swap.day);
  return breaks;
}

function dayCount(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}
