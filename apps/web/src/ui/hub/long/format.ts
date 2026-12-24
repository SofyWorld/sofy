/**
 * 他在看的数怎么写成字（照 iPhone BodyViews.swift 的 MetricFormat）：睡眠写几时几分，距离写公里，其余照数写，单位用灰字。
 * 数字和单位跟着他的语言走：Intl 认得的单位交给 Intl，别的单位、整句话都是 t()，一句话一个 key。
 * 算的部分（日子、形状、越线）在 @sofy/client/hub/long。
 */
import type { TrackedMetricView } from "@sofy/protocol";
import { isToday, isYesterday } from "@sofy/client/hub/digest";
import type { InfoFigure } from "@sofy/client/hub/info";
import { lastDays, metricCrossing, metricShare, shareOfUsual, sleepNight } from "@sofy/client/hub/long";
import { isMetricToday, metricDate } from "@sofy/client/hub/metrics";
import { locale, t } from "../../i18n.ts";

/** 大数拆成「数」和「单位」两段，好分开上字体：「6 时 48 分」「6,842」「58 次/分」。 */
export interface NumberPart {
  text: string;
  unit: boolean;
}

/** 钱、步数、字数这类常上万的单位（后端按他的语言原样给），过万就缩写。 */
const COMPACT_UNITS: ReadonlySet<string> = new Set(["元", "块", "塊", "步", "字", "円", "歩", "원", "걸음", "자", "yuan", "steps", "words", "pasos", "palabras"]);

const number = (digits: [number, number] = [0, 1]) => new Intl.NumberFormat(locale, { minimumFractionDigits: digits[0], maximumFractionDigits: digits[1] });

/** 「32」「7.5」「1,200」：整数分位，小数留一位。 */
function trimmed(value: number): string {
  return number().format(value);
}

/** 「6,842」：取整，按语言分位。 */
function grouped(value: number): string {
  return number([0, 0]).format(Math.round(value));
}

/** 「1.8万」「18K」：过万的钱、字数按语言缩写。 */
function compact(value: number): string {
  return new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

/** 「46%」：按语言写百分比（西语是「46 %」）。 */
export function percent(share: number): string {
  return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(share);
}

/** 用 Intl 按他的语言写数和单位（45 分钟、3.2 公里），再拆回「数」「单位」两段。 */
function measured(value: number, unit: "minute" | "kilometer" | "millisecond", digits = 0): NumberPart[] {
  const parts = new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "short", minimumFractionDigits: digits, maximumFractionDigits: digits }).formatToParts(value);
  const pieces: NumberPart[] = [];
  for (const part of parts) {
    const isUnit = part.type === "unit" || (part.type === "literal" && pieces[pieces.length - 1]?.unit === true);
    const last = pieces[pieces.length - 1];
    if (last && (last.unit === isUnit || part.type === "literal")) last.text += part.value;
    else pieces.push({ text: part.value, unit: isUnit });
  }
  return pieces.map((piece) => ({ ...piece, text: piece.text.trim() })).filter((piece) => piece.text);
}

export function metricParts(metric: TrackedMetricView, value: number | null): NumberPart[] {
  if (value === null) return [{ text: "—", unit: false }];
  const plain = (text: string, unit?: string): NumberPart[] => [{ text, unit: false }, ...(unit ? [{ text: unit, unit: true }] : [])];
  switch (metric.unit) {
    case "minutes": {
      if (metric.id !== "sleep") return measured(Math.round(value), "minute");
      const total = Math.round(value);
      return [...plain(String(Math.floor(total / 60)), t("hub.long.unit.hour")), ...plain(String(total % 60), t("hub.long.unit.minute"))];
    }
    case "steps":
      return plain(grouped(value));
    case "bpm":
      return plain(String(Math.round(value)), t("hub.long.unit.bpm"));
    case "kcal":
      return plain(grouped(value), t("hub.long.unit.kcal"));
    case "meters":
      return measured(value / 1000, "kilometer", 1);
    case "floors":
      return plain(String(Math.round(value)), t("hub.long.unit.floors"));
    case "ms":
      return measured(Math.round(value), "millisecond");
    case "percent":
      return plain(String(Math.round(value <= 1 ? value * 100 : value)), "%");
    case "kg":
      return plain(number([1, 1]).format(value), t("hub.long.unit.kg"));
    case "custom": {
      // 他自己报的数：做没做的大数是连续几天；钱过万写几万；别的照数写，单位是他的说法（后端原样给的）。
      const label = metric.kind === "activity" ? t("hub.long.unit.days") : (metric.unitLabel ?? "");
      if (Math.abs(value) >= 10_000 && COMPACT_UNITS.has(label.toLowerCase())) return plain(compact(value), label);
      return plain(trimmed(value), label || undefined);
    }
  }
}

/** 写成一句话里的样子：「6 时 50 分」「7,800 步」。 */
export function metricText(metric: TrackedMetricView, value: number): string {
  if (metric.unit === "steps") return t("hub.long.steps", { steps: grouped(value) });
  return metricParts(metric, value)
    .map((part) => part.text)
    .join(" ")
    .replace(" %", "%");
}

/** 一段时长：「6 时 48 分」「45 分」。 */
export function duration(minutes: number): string {
  const total = Math.round(minutes);
  return total >= 60 ? t("hub.long.duration.hours", { hours: Math.floor(total / 60), minutes: total % 60 }) : t("hub.long.duration.minutes", { minutes: total });
}

/** 一部分、一个区间端点这类小数：时长写几时几分，别的照数写。 */
export function amount(metric: TrackedMetricView, value: number): string {
  return metric.unit === "minutes" ? duration(value) : metricText(metric, value);
}

/** 名字右边的小字：越过他定的线才有。 */
export function metricFlag(metric: TrackedMetricView): string | undefined {
  switch (metricCrossing(metric)) {
    case "over":
      return t("hub.long.flag.over");
    case "low":
      return t("hub.long.flag.low");
    case "high":
      return t("hub.long.flag.high");
    default:
      return undefined;
  }
}

/** 一个数的大标题那句：「只睡了 5 时 15 分」「体重 72.5 公斤，偏多」。他自己报的数用后端写好的那句。 */
export function headline(metric: TrackedMetricView): string {
  const latest = metric.latest;
  if (latest === null) return metric.title;
  if (metric.unit === "custom" && metric.line) return `${metric.title}${metric.line}`;
  if (metric.id === "sleep") {
    const slept = duration(latest);
    return metric.status === "low" ? t("hub.long.sleep.short", { slept }) : t("hub.long.sleep.slept", { slept });
  }
  const values = { title: metric.title, value: metricText(metric, latest) };
  switch (metricCrossing(metric)) {
    case "over":
      return t("hub.long.headline.over", values);
    case "low":
      return t("hub.long.headline.low", values);
    case "high":
      return t("hub.long.headline.high", values);
    default:
      return t("hub.long.headline.plain", values);
  }
}

/** 近期那一行的第二行：标题已经说了这件事怎么样，这里补一句为什么（超了的花钱说最大那一项）；说不出新东西就不写。 */
export function nowDetail(metric: TrackedMetricView, now: Date): string | undefined {
  if (metric.unit !== "custom") return compare(metric, now);
  const parts = metric.parts ?? [];
  if (parts.length >= 2) {
    const lead = parts.reduce((best, part) => (part.value > best.value ? part : best));
    return t("hub.long.partLead", { label: lead.label, amount: metricText(metric, lead.value) });
  }
  return undefined;
}

/** 比平常：差不到一成写「和平常差不多」。 */
export function compare(metric: TrackedMetricView, now: Date): string | undefined {
  // 他自己报的数：那句话已经在标题或底下说了，这里补别的——最大的那一项，或者他定的终点。
  if (metric.unit === "custom" && (metric.target !== undefined || metric.kind === "activity")) {
    return nowDetail(metric, now) ?? (metric.target ? alertLine(metric) : undefined);
  }
  const { latest, usual } = metric;
  if (latest === null || usual === null || usual <= 0) return undefined;
  const gap = latest - usual;
  if (Math.abs(gap) < usual * 0.1) return t("hub.long.compare.same");
  const difference = metric.id === "sleep" ? duration(Math.abs(gap)) : metricText(metric, Math.abs(gap));
  // 今天的步数这类还在涨，比少了不说"少"，写平常一天多少。
  if (gap < 0 && isMetricToday(metric.latestDay, now) && ["steps", "kcal", "meters", "floors"].includes(metric.unit)) {
    return t("hub.long.compare.running", { amount: metricText(metric, usual) });
  }
  return gap < 0 ? t("hub.long.compare.less", { amount: difference }) : t("hub.long.compare.more", { amount: difference });
}

/** 方块最底下那句大白话（「平常 6 时 50 分」「这周平均 7,800」「一直很稳」）。后端写好的那句优先。 */
export function summary(metric: TrackedMetricView, shape: InfoFigure, now: Date): string {
  if (metric.line) return metric.line;
  const latest = metric.latest;
  if (latest === null) return tileLine(metric, now);
  switch (shape) {
    case "progress":
      if ((shareOfUsual(metric) ?? 0) >= 1) return t("hub.long.summary.overUsual");
      return metric.usual !== null ? t("hub.long.summary.usualDay", { amount: metricText(metric, metric.usual) }) : tileLine(metric, now);
    case "band": {
      const band = metric.band;
      if (!band) return tileLine(metric, now);
      if (latest < band.low) return t("hub.long.summary.lower");
      if (latest > band.high) return t("hub.long.summary.higher");
      return t("hub.long.summary.steady");
    }
    case "line": {
      const values = lastDays(metric, 30, now).flatMap((point) => (point.value === null ? [] : [point.value]));
      const first = values[0];
      if (first === undefined || values.length < 2) return t("hub.long.summary.logged", { count: values.length });
      const change = latest - first;
      if (Math.abs(change) < 0.05) return t("hub.long.summary.flatMonth");
      const moved = amount(metric, Math.abs(change));
      return change < 0 ? t("hub.long.summary.monthLess", { amount: moved }) : t("hub.long.summary.monthMore", { amount: moved });
    }
    case "week":
      return t("hub.long.summary.weekDays", { count: lastDays(metric, 7, now).filter((point) => (point.value ?? 0) > 0).length });
    case "parts": {
      if (metric.usual !== null) return t("hub.long.summary.usual", { amount: amount(metric, metric.usual) });
      const parts = metric.parts ?? [];
      if (parts.length === 0) return tileLine(metric, now);
      const lead = parts.reduce((best, part) => (part.value > best.value ? part : best));
      return t("hub.long.summary.part", { label: lead.label, amount: amount(metric, lead.value) });
    }
    default: {
      const week = lastDays(metric, 7, now).flatMap((point) => (point.value === null ? [] : [point.value]));
      if (week.length === 0) return tileLine(metric, now);
      return t("hub.long.summary.weekAverage", { amount: amount(metric, week.reduce((sum, value) => sum + value, 0) / week.length) });
    }
  }
}

/** 方块最底下那行灰字，什么都说不出时的退路。 */
export function tileLine(metric: TrackedMetricView, now: Date): string {
  if (metric.line) return metric.line;
  // 体重手表不记，他报给 Sofy 才有。
  if (metric.latest === null) return metric.id === "weight" ? t("hub.long.tile.weighIn") : t("hub.long.tile.waiting");
  const date = metricDate(metric.latestDay);
  if (date && !isToday(date, now) && !isYesterday(date, now)) return t("hub.long.tile.lastTime", { day: monthDay(date) });
  if (metric.usual !== null) return t("hub.long.summary.usual", { amount: metricText(metric, metric.usual) });
  return metric.id === "sleep" ? t("hub.long.tile.lastNight") : t("hub.long.day.today");
}

/** 走势页大标题下面那行：睡眠写几点睡几点醒，别的写哪天的数。 */
export function when(metric: TrackedMetricView, now: Date): string {
  const night = sleepNight(metric);
  if (night?.bedtime && night.wake) {
    const times = { bed: clock(night.bedtime), wake: clock(night.wake) };
    // 一夜算在醒来那天：今天的数就是昨晚。
    const day = metricDate(metric.latestDay);
    if (!day) return t("hub.long.when.sleep", times);
    if (isToday(day, now)) return t("hub.long.when.lastNight", times);
    if (isYesterday(day, now)) return t("hub.long.when.yesterday", times);
    return t("hub.long.when.day", { ...times, day: monthDay(day) });
  }
  const day = metricDate(metric.latestDay);
  if (!day) return t("hub.long.day.none");
  if (isToday(day, now)) return t("hub.long.day.today");
  if (isYesterday(day, now)) return t("hub.long.day.yesterday");
  return monthDay(day);
}

/** 走势图下面那句：这段时间平均多少；余额、体重这类读数说变了多少。 */
export function averageLine(metric: TrackedMetricView, days: number, now: Date): string {
  const values = lastDays(metric, days, now).flatMap((point) => (point.value === null ? [] : [point.value]));
  if (values.length === 0) return t("hub.long.average.none");
  const count = values.length;
  if (metric.kind === "reading") {
    const change = values[values.length - 1]! - values[0]!;
    if (Math.abs(change) < 0.01) return t("hub.long.average.flat", { count });
    const moved = metricText(metric, Math.abs(change));
    return change > 0 ? t("hub.long.average.more", { amount: moved, count }) : t("hub.long.average.less", { amount: moved, count });
  }
  const average = values.reduce((sum, value) => sum + value, 0) / count;
  const shown = metric.id === "sleep" ? duration(average) : metricText(metric, average);
  return days === 7 ? t("hub.long.average.week", { amount: shown, count }) : t("hub.long.average.month", { amount: shown, count });
}

/** 他定的终点或提醒线写成一句。 */
export function alertLine(metric: TrackedMetricView): string {
  const target = metric.target;
  if (target) {
    const goal = metricText(metric, target.value);
    const fewer = metric.better === "down";
    switch (target.per) {
      case "day":
        return fewer ? t("hub.long.alert.dayOver", { goal }) : t("hub.long.alert.dayGoal", { goal });
      case "week":
        return fewer ? t("hub.long.alert.weekOver", { goal }) : t("hub.long.alert.weekGoal", { goal });
      case "month":
        return fewer ? t("hub.long.alert.monthOver", { goal }) : t("hub.long.alert.monthGoal", { goal });
      case "once": {
        const by = metricDate(target.by);
        return by ? t("hub.long.alert.by", { day: new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(by), goal }) : t("hub.long.alert.reach", { goal });
      }
    }
  }
  const line = (value: number) => (metric.id === "sleep" ? duration(value) : metricText(metric, value));
  if (metric.alert?.below !== undefined) return t("hub.long.alert.below", { amount: line(metric.alert.below) });
  if (metric.alert?.above !== undefined) return t("hub.long.alert.above", { amount: line(metric.alert.above) });
  return t("hub.long.alert.none");
}

/** 走到终点的几成写成百分比（环中间那个数）。 */
export function shareText(metric: TrackedMetricView): string {
  return percent(metricShare(metric) ?? 0);
}

/** 走势图纵轴：睡眠写几时，体重、距离留一位小数，大数按语言缩写。 */
export function axisText(metric: TrackedMetricView, value: number): string {
  if (metric.id === "sleep") return t("hub.long.axis.hours", { hours: Math.round(value) });
  if (metric.unit === "kg" || metric.unit === "meters") return number([1, 1]).format(value);
  if (Math.abs(value) >= 1000) return compact(value);
  return String(Math.round(value));
}

/** 长期页「身体」右上角：「刚刚同步」「5 分钟前同步」「13:27 同步」。 */
export function synced(date: Date, now: Date): string {
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return t("hub.long.synced.now");
  if (minutes < 60) return t("hub.long.synced.minutes", { minutes });
  return t("hub.long.synced.at", { when: isToday(date, now) ? clock(date) : monthDay(date) });
}

/** 「20:30」「8:30 PM」：按他的语言写钟点。 */
export function clock(date: Date): string {
  return new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(date);
}

/** 「10/28」：月和日都写数字。 */
export function monthDay(date: Date): string {
  return new Intl.DateTimeFormat(locale, { month: "numeric", day: "numeric" }).format(date);
}

/** 图下面一周七天的字：「一」「M」。 */
export function weekdayNarrow(date: Date): string {
  return new Intl.DateTimeFormat(locale, { weekday: "narrow" }).format(date);
}
