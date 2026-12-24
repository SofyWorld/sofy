import { formatLocalISO, zonedLocalToDate } from "../../platform/time.ts";
import { regionRhythm, type RhythmSignals } from "./rhythm.ts";
import { DAY_MS } from "./threads.ts";

/** 他一天的节奏，全是本地钟点 HH:mm。learned 为 false 时是按他所在地区估的（还没有他自己的数据）。 */
export interface Rhythm {
  /** 一般几点起来（安静时段到这结束）。 */
  wake: string;
  /** 一般几点之后睡了（安静时段从这之后开始）。 */
  sleep: string;
  /** 早上、晚上理主控台的钟点。 */
  morning: string;
  evening: string;
  learned: boolean;
  /** 他平时隔几天来一次（最近两周按说过话的天数算）。 */
  usualGapDays: number;
  /** 给模型看的一句话。 */
  summary: string;
  /**
   * 接下来几天里和平时不一样的早上（本地日期 → 钟点）：周末晚起，或者手机日历里一早有安排。
   * 只管起来的时间和早上那一期，睡的时间照常。
   */
  days?: Record<string, { wake: string; morning: string }>;
}

/** 一天从凌晨 5 点算起：00:30 的话算前一天的晚上。 */
const DAY_START_MINUTES = 5 * 60;

function minutesOf(date: Date, timezone: string): number {
  const local = formatLocalISO(date, timezone);
  return Number(local.slice(11, 13)) * 60 + Number(local.slice(14, 16));
}

function clock(minutes: number): string {
  const wrapped = ((Math.round(minutes / 15) * 15) % 1440 + 1440) % 1440;
  return `${String(Math.floor(wrapped / 60)).padStart(2, "0")}:${String(wrapped % 60).padStart(2, "0")}`;
}

function clockMinutes(value: string): number {
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
}

function quantile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** 本地日期是不是周六、周日。 */
function isWeekend(day: string): boolean {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  return weekday === 0 || weekday === 6;
}

function localDayOf(at: Date, timezone: string): string {
  return formatLocalISO(at, timezone).slice(0, 10);
}

/** 一个来源看出来的起床时间（分钟）：工作日的，周末的（够两天才有），用了几天的数据。 */
interface WakeEstimate {
  wake: number;
  weekendWake?: number;
  sleep?: number;
  count: number;
}

/** 按天分好的起床时刻（分钟）分成工作日和周末，各取 q 分位。工作日不够三天就全拿来算。 */
function splitWeek(byDay: Map<string, number>, q: number): Omit<WakeEstimate, "count" | "sleep"> {
  const weekday = [...byDay].filter(([day]) => !isWeekend(day)).map(([, minutes]) => minutes);
  const weekend = [...byDay].filter(([day]) => isWeekend(day)).map(([, minutes]) => minutes);
  return {
    wake: quantile(weekday.length >= 3 ? weekday : [...byDay.values()], q),
    ...(weekend.length >= 2 && weekday.length >= 3 ? { weekendWake: quantile(weekend, q) } : {}),
  };
}

/** 手机「健康」、手表记的睡眠：三晚以上才算。三小时以内的算午睡，不要。 */
function fromNights(nights: { bedtime: Date; wake: Date }[], now: Date, timezone: string): WakeEstimate | undefined {
  const wakes = new Map<string, number>();
  const bedtimes: number[] = [];
  for (const night of nights) {
    if (night.wake.getTime() > now.getTime() || night.wake.getTime() - night.bedtime.getTime() < 3 * 3_600_000) continue;
    wakes.set(localDayOf(night.wake, timezone), minutesOf(night.wake, timezone));
    const bed = minutesOf(night.bedtime, timezone);
    bedtimes.push(bed < 12 * 60 ? bed + 1440 : bed);
  }
  if (wakes.size < 3) return undefined;
  // 睡着之前那半小时也别吵他。
  return { ...splitWeek(wakes, 0.5), sleep: quantile(bedtimes, 0.5) - 30, count: wakes.size };
}

/** 每天早上最早走动的那个小时（凌晨四点半到中午之间）：三天以上才算。 */
function fromSteps(hours: Date[], now: Date, timezone: string): WakeEstimate | undefined {
  const firsts = new Map<string, number>();
  for (const at of hours) {
    if (at.getTime() > now.getTime()) continue;
    const minutes = minutesOf(at, timezone);
    if (minutes < 4 * 60 + 30 || minutes >= 12 * 60) continue;
    const day = localDayOf(at, timezone);
    firsts.set(day, Math.min(firsts.get(day) ?? minutes, minutes));
  }
  if (firsts.size < 3) return undefined;
  return { ...splitWeek(firsts, 0.5), count: firsts.size };
}

/** 没有周末的数据时，估周末多睡一小时。 */
const WEEKEND_LIE_IN = 60;

/**
 * 他的作息，按能拿到的最准的来：
 * 1. 手机「健康」、手表记的睡眠（三晚以上）：几点睡、几点醒都是真的。
 * 2. 每天早上开始走动的时间（步数，三天以上）：只说明几点起，几点睡还按地区估。
 * 3. 他所在地区常见的作息（rhythm.ts）。
 * 他说话、打开 App 的时间（五天以上，从他最后出现之前两周算）只说明他那会儿醒着，用来把起床提早、睡觉推迟，不拿来定作息。
 * 健康数据 iPhone 第一次同步就推两周的，给了权限的人第一天就是自己的作息。
 * 工作日、周末分开看：周末晚起的人，周末的早上那期和推送跟着晚。手机日历里一早有安排的那天，早上那期提前到出门前。
 */
export function rhythmOf(spoken: Date[], now: Date, timezone: string, opens: Date[] = [], signals: RhythmSignals = {}): Rhythm {
  const userTimes = [...spoken, ...opens];
  const came = opens.length ? "来过" : "说过话";
  const last = [...userTimes].filter((at) => at.getTime() <= now.getTime()).sort((a, b) => b.getTime() - a.getTime())[0];
  // 按他最后出现之前的两周算节奏：安静了十天的人，不能拿这十天的空白算他「平时」多久来一次。
  const since = (last ?? now).getTime() - 14 * DAY_MS;
  const days = new Map<string, number[]>();
  for (const at of userTimes) {
    if (at.getTime() < since || at.getTime() > now.getTime()) continue;
    // 往回挪 5 小时再取日期，凌晨的话归到前一天。
    const day = formatLocalISO(new Date(at.getTime() - DAY_START_MINUTES * 60_000), timezone).slice(0, 10);
    const shifted = (minutesOf(at, timezone) - DAY_START_MINUTES + 1440) % 1440;
    days.set(day, [...(days.get(day) ?? []), shifted]);
  }
  const gapDays = last ? Math.floor((now.getTime() - last.getTime()) / DAY_MS) : 0;
  // 他不见了，要按他平时来不来算：平时天天来的人三天没动静才算少见。
  const usualGap = days.size > 0 ? 14 / days.size : 14;
  const absent = gapDays >= 2 && gapDays >= 2 * usualGap ? `，已经 ${gapDays} 天没来了，按他平时的节奏这算少见（open 的话他不来就看不到）` : gapDays >= 2 ? `，${gapDays} 天没来了` : "";
  const lastSeen = last ? `上次${opens.length ? "来" : "说话"}是 ${formatLocalISO(last, timezone).replace("T", " ")}${absent}` : `还没${came}`;
  const activeDays = `最近两周有 ${days.size} 天${came}`;

  // 说话、打开 App 的时间看他什么时候肯定醒着，要满 5 天：天数太少时算出来的睡觉时间会离谱，
  // 晚上的睡前提醒会被当成吵他睡觉挪走。
  // 一天最后一句只说明他那会儿还醒着：取比较晚的那几天（第三个四分位）；最早的取比较早的那几天；
  // 再框在常人的范围里（22:30 到 02:30，06:00 到 11:00），不会因为他哪几天只在白天说话就把白天当成他睡觉的时候。
  let use: { wake: number; sleep: number } | undefined;
  if (days.size >= 5) {
    const firsts = [...days.values()].map((list) => Math.min(...list));
    const lasts = [...days.values()].map((list) => Math.max(...list));
    use = {
      wake: clamp(quantile(firsts, 0.25) + DAY_START_MINUTES, 6 * 60, 11 * 60),
      sleep: clamp(quantile(lasts, 0.75) + DAY_START_MINUTES + 30, 22 * 60 + 30, 26 * 60 + 30),
    };
  }
  const nights = signals.nights?.length ? fromNights(signals.nights, now, timezone) : undefined;
  const steps = signals.activeHours?.length ? fromSteps(signals.activeHours, now, timezone) : undefined;
  const local = regionRhythm(signals.region, timezone);
  const region = { wake: clockMinutes(local.wake), sleep: clockMinutes(local.sleep) < 12 * 60 ? clockMinutes(local.sleep) + 1440 : clockMinutes(local.sleep) };

  // 几点起、几点睡：睡眠记录 > 走动（只看得出几点起） > 地区。早上那期在他起来以后不久送到：
  // 睡眠、走动看到的是真起床，过一刻钟；按地区估的不确定，晚一点（起来后 45 分钟）。
  const wakeSource = nights ? "sleep" : steps ? "steps" : "region";
  const wakeFrom = nights ?? steps;
  let wake = nights ? clamp(nights.wake, 4 * 60 + 30, 12 * 60) : steps ? clamp(steps.wake, 5 * 60, 11 * 60) : region.wake;
  let sleep = nights?.sleep !== undefined ? clamp(nights.sleep, 21 * 60 + 30, 27 * 60) : region.sleep;
  // 打开 App、说话的时间不拿来算作息，
  // 只说明他那会儿醒着：平时比估的起得还早就提早，比估的睡得还晚就推迟，不在他明明醒着的时候当他睡了。
  const awakeEarlier = use !== undefined && use.wake < wake;
  const awakeLater = use !== undefined && use.sleep > sleep;
  if (use && awakeEarlier) wake = use.wake;
  if (use && awakeLater) sleep = use.sleep;
  const lead = wakeSource === "region" && !awakeEarlier ? 45 : 15;
  const morning = Math.max(wake + lead, 6 * 60);
  // 晚上在睡前两小时，最早 18:00。
  const evening = Math.max(sleep - 120, 18 * 60);

  // 周末晚多少：用同一个来源的；它没有周末的数据就看别的来源；都没有就估多睡一小时。最多晚三小时，差不到半小时算一样。
  const weekendFrom = [wakeFrom, nights, steps].find((estimate) => estimate?.weekendWake !== undefined);
  const lieIn = weekendFrom ? clamp(weekendFrom.weekendWake! - weekendFrom.wake, 0, 180) : WEEKEND_LIE_IN;
  const weekendShift = lieIn >= 30 ? Math.round(lieIn / 15) * 15 : 0;

  // 接下来三天（今天、明天、后天）和平时不一样的早上。
  const overrides: Record<string, { wake: string; morning: string }> = {};
  const notes: string[] = [];
  for (let offset = 0; offset <= 2; offset++) {
    const day = localDayOf(new Date(now.getTime() + offset * DAY_MS), timezone);
    let dayWake = wake + (isWeekend(day) ? weekendShift : 0);
    let dayMorning = morning + (isWeekend(day) ? weekendShift : 0);
    // 手机日历里那天一早有安排（六点以后、平时那期送到后一小时以内开始）：那期提前到开始前一小时，他起来的时间也算提前。
    const early = signals.calendar
      ?.filter((event) => !event.allDay && localDayOf(event.start, timezone) === day && event.start.getTime() > now.getTime())
      .map((event) => ({ title: event.title, minutes: minutesOf(event.start, timezone) }))
      .filter((event) => event.minutes >= 6 * 60 && event.minutes < dayMorning + 60)
      .sort((a, b) => a.minutes - b.minutes)[0];
    if (early) {
      dayMorning = Math.max(early.minutes - 60, 5 * 60);
      dayWake = Math.min(dayWake, dayMorning);
      notes.push(`${day.slice(5)} ${clock(early.minutes)} 有「${early.title}」，那天早上提前到 ${clock(dayMorning)}`);
    }
    if (dayWake !== wake || dayMorning !== morning) overrides[day] = { wake: clock(dayWake), morning: clock(dayMorning) };
  }

  const how = {
    sleep: `按手机健康里最近 ${nights?.count} 晚的睡眠，一般 ${clock(sleep + 30)} 前后睡着、${clock(wake)} 前后醒`,
    steps: `按最近 ${steps?.count} 天早上开始走动的时间，一般 ${clock(wake)} 前后起来；${clock(sleep)} 以后睡是按当地常见的作息估的`,
    region: `还看不出作息（按当地常见的 ${clock(wake)} 起、${clock(sleep)} 睡估计）`,
  }[wakeSource];
  const awake = [awakeEarlier ? `早上 ${clock(wake)} 就${came}` : "", awakeLater ? `夜里 ${clock(sleep - 30)} 还${came}` : ""].filter(Boolean);
  const awakeText = awake.length ? `（他平时${awake.join("，")}，按这个算）` : "";
  const weekendText = weekendShift ? `；周末${weekendFrom ? "" : "估计"}晚 ${weekendShift % 60 === 0 ? `${weekendShift / 60} 小时` : `${weekendShift} 分钟`}起（${clock(wake + weekendShift)} 前后）` : "";
  const summary = [`${activeDays}；${how}${awakeText}${weekendText}`, ...notes, lastSeen].join("；");
  return {
    wake: clock(wake),
    sleep: clock(sleep),
    morning: clock(morning),
    evening: clock(evening),
    learned: wakeSource !== "region" || awakeEarlier || awakeLater,
    usualGapDays: usualGap,
    summary,
    ...(Object.keys(overrides).length ? { days: overrides } : {}),
  };
}

/** 那一天（本地日期）几点起来、早上那期几点：周末、一早有安排的那天和平时不一样。 */
export function morningOf(rhythm: Rhythm, day: string): { wake: string; morning: string } {
  return rhythm.days?.[day] ?? { wake: rhythm.wake, morning: rhythm.morning };
}

/** 那一天理主控台的钟点。 */
export function slotTime(rhythm: Rhythm, day: string, slot: "morning" | "evening"): string {
  return slot === "morning" ? morningOf(rhythm, day).morning : rhythm.evening;
}

/** 这个时刻在他的安静时段里（睡着的时候）。早上几点结束按那一天的。 */
export function inQuietHours(at: Date, rhythm: Rhythm, timezone: string): boolean {
  const minute = minutesOf(at, timezone);
  const from = clockMinutes(rhythm.sleep);
  const to = clockMinutes(morningOf(rhythm, localDayOf(at, timezone)).wake);
  return from <= to ? minute >= from && minute < to : minute >= from || minute < to;
}

/** at 之后他第一次醒来的时刻（那一天的起床钟点）。 */
export function nextWake(at: Date, rhythm: Rhythm, timezone: string): Date {
  for (let offset = 0; offset <= 1; offset++) {
    const day = formatLocalISO(new Date(at.getTime() + offset * DAY_MS), timezone).slice(0, 10);
    const candidate = zonedLocalToDate(`${day}T${morningOf(rhythm, day).wake}`, timezone);
    if (candidate && candidate > at) return candidate;
  }
  return new Date(at.getTime() + DAY_MS);
}

/** 下一次理主控台：今天或明天的早上、晚上，取最近的那个。 */
export function nextTidy(now: Date, rhythm: Rhythm, timezone: string): { at: Date; slot: "morning" | "evening" } {
  const options: { at: Date; slot: "morning" | "evening" }[] = [];
  for (let offset = 0; offset <= 1; offset++) {
    const day = formatLocalISO(new Date(now.getTime() + offset * DAY_MS), timezone).slice(0, 10);
    for (const slot of ["morning", "evening"] as const) {
      const at = zonedLocalToDate(`${day}T${slotTime(rhythm, day, slot)}`, timezone);
      if (at && at.getTime() > now.getTime() + 60_000) options.push({ at, slot });
    }
  }
  return options.sort((a, b) => a.at.getTime() - b.at.getTime())[0] ?? { at: new Date(now.getTime() + DAY_MS / 2), slot: "morning" };
}

/** 下一次午间心跳：早上、晚上理主控台两个钟点的正中间，今天的过了就明天。 */
export function nextMidday(now: Date, rhythm: Rhythm, timezone: string): Date {
  for (let offset = 0; offset <= 1; offset++) {
    const day = formatLocalISO(new Date(now.getTime() + offset * DAY_MS), timezone).slice(0, 10);
    const morning = clockMinutes(slotTime(rhythm, day, "morning"));
    const evening = clockMinutes(rhythm.evening);
    const middle = clock(Math.round((morning + (evening > morning ? evening : evening + 24 * 60)) / 2) % (24 * 60));
    const at = zonedLocalToDate(`${day}T${middle}`, timezone);
    if (at && at.getTime() > now.getTime() + 60_000) return at;
  }
  return new Date(now.getTime() + DAY_MS);
}

// MARK: 他安静下来以后

/**
 * 朋友不来了，联系会自然变少。
 * 最近 activeDays 天打开过 App 或说过话算还在用；不在用的时候不理主控台（没人看）、不替他查外面的事、不为手表数据想。
 * 只在几个时刻想一次要不要轻轻找他一句：第一次在他平时间隔的两倍（至少 activeDays 天），之后间隔翻倍，stopAfterDays 天以后不再找。
 * 他一打开 App 或说话就全部恢复。没开推送的，找了他也看不到，一次都不想。
 */
export const QUIET_RULES = { activeDays: 3, stopAfterDays: 21 } as const;

/** 他这会儿还在用，还是已经安静了几天。 */
export function quietDays(lastSeenAt: Date | undefined, now: Date): number {
  if (!lastSeenAt) return Number.POSITIVE_INFINITY;
  return Math.floor((now.getTime() - lastSeenAt.getTime()) / DAY_MS);
}

export function isActive(lastSeenAt: Date | undefined, now: Date): boolean {
  return quietDays(lastSeenAt, now) < QUIET_RULES.activeDays;
}

/** 安静以后想一次要不要找他的那几天（离他上次出现第几天）。 */
export function quietCheckDays(usualGapDays: number): number[] {
  const first = Math.max(QUIET_RULES.activeDays, Math.ceil(usualGapDays * 2));
  return [first, first * 2, first * 4].filter((day) => day <= QUIET_RULES.stopAfterDays);
}

/** 已经想过 checksDone 次，这一天该不该再想一次。 */
export function quietCheckDue(days: number, usualGapDays: number, checksDone: number): boolean {
  const next = quietCheckDays(usualGapDays)[checksDone];
  return next !== undefined && days >= next;
}
