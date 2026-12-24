import type { TrackedMetricView } from "@sofy/protocol";
import { amountText, type LongFacts, type LongLayout } from "./compose-long.ts";
import type { CardEnvelope } from "./envelope.ts";
import { guessObject } from "./layout.ts";

/**
 * 长期里一块数的样子信封。
 *
 * 有记录的数不交给模型猜样子：按数据的形状直接定（compose-long.ts 已经按问题算好了证据 figure），数全部从记录里来。
 * - 今天还在涨的累计数，有钟点：1.1.1 大数加迷你走势
 * - 有目标、往上长：1.1.3 进度条
 * - 做没做的：1.7.3 打卡格
 * - 能拆成几部分（睡眠分期、记账名目）：1.5.1 环图
 * - 一段时间的走势：1.3.1 折线带参考线
 * - 都画不了：2.1.2 一个大数，写明是哪天的
 * 哪一样凑不齐（点太少、字放不下）就不出信封，App 照原来的画。
 */

const fits = (text: string | null | undefined, max: number): text is string => !!text && [...text].length <= max;
const round = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits;

/** 图上用的单位（最多两个字）和换算：分钟按小时、米按公里，数才好读。 */
const MONEY_UNITS = new Set(["元", "¥", "￥", "块", "RMB", "CNY"]);

function scale(view: Pick<TrackedMetricView, "unit" | "unitLabel">): { unit: string; factor: number; digits: number; money?: boolean } | undefined {
  switch (view.unit) {
    case "minutes": return { unit: "小时", factor: 1 / 60, digits: 1 };
    case "meters": return { unit: "公里", factor: 1 / 1000, digits: 1 };
    case "steps": return { unit: "步", factor: 1, digits: 0 };
    case "bpm": return { unit: "次", factor: 1, digits: 0 };
    case "kcal": return { unit: "千卡", factor: 1, digits: 0 };
    case "floors": return { unit: "层", factor: 1, digits: 0 };
    case "ms": return { unit: "毫秒", factor: 1, digits: 0 };
    case "percent": return { unit: "%", factor: 1, digits: 1 };
    case "kg": return { unit: "公斤", factor: 1, digits: 1 };
    // 钱按整数写（「¥12,000」，不写「12,000.0」）。
    default: return MONEY_UNITS.has(view.unitLabel?.trim() ?? "") ? { unit: "元", factor: 1, digits: 0, money: true } : fits(view.unitLabel, 2) ? { unit: view.unitLabel, factor: 1, digits: 1 } : undefined;
  }
}

/** 大数的写法：整数带千分位，小数留一位。 */
function numberText(value: number, digits: number): string {
  return digits === 0 ? Math.round(value).toLocaleString("en-US") : String(round(value, digits));
}

export function longEnvelope(view: TrackedMetricView, layout: LongLayout, facts: LongFacts): CardEnvelope | undefined {
  const figure = layout.figure;
  const units = scale(view);
  if (!units || view.latest === null) return undefined;
  if (!figure) return single(view, layout, facts, units, view.latest * units.factor);
  // 左下角说为什么今天给他看：和平常、和目标比的那一句；大数已经写了答案，不重复。
  const label = fits(layout.note, 13) ? layout.note : fits(layout.headline, 13) ? layout.headline : undefined;
  const base = (form: string, background: CardEnvelope["background"], title: CardEnvelope["title"], data: Record<string, unknown>): CardEnvelope => ({
    form, background, title, ...(label ? { label } : {}), corner: { type: "none" }, data,
  });
  const lead = fits(layout.eyebrow, 8) ? layout.eyebrow : fits(view.title, 8) ? view.title : undefined;
  const value = view.latest * units.factor;

  // 能拆成几部分的（记账名目、睡眠分期）先拆：分项不能藏起来，屏幕上只剩一个总数。
  const parts = figure.type === "parts" ? figure : layout.more?.type === "parts" ? layout.more : undefined;
  if (parts && parts.parts.length >= 2) {
    const total = parts.parts.reduce((sum, part) => sum + part.value, 0);
    const totalText = amountText(view, total);
    if (total > 0 && fits(totalText, 7) && parts.parts.every((part) => fits(part.label, 3) && fits(part.text, 7))) {
      const shares = parts.parts.map((part) => Math.round((part.value / total) * 100));
      shares[0]! += 100 - shares.reduce((sum, share) => sum + share, 0);
      const segments = parts.parts.map((part, index) => ({ label: part.label, share: shares[index], valueText: part.text, detail: `${part.label}${part.text}` }));
      if (!fits(view.title, 14)) return undefined;
      return base("1.5.1", "white", { style: "big", text: view.title }, { totalText, segments });
    }
  }
  if (figure.type === "pace" && facts.hours?.length && view.latestDay === facts.today && view.kind === "total") {
    // 今天从零点累加到现在，一小时一个点。
    const byHour = new Map(facts.hours.map((entry) => [entry.hour, entry.value]));
    const now = Math.min(23, Math.floor(facts.hour));
    let sum = 0;
    const series = Array.from({ length: now + 1 }, (_, hour) => round((sum += byHour.get(hour) ?? 0) * units.factor, units.digits));
    series[series.length - 1] = round(value, units.digits);
    const start = Math.max(0, series.length - 24);
    const points = series.slice(start);
    if (points.length >= 6 && lead) {
      return base("1.1.1", "white", { style: "big", lead, text: numberText(value, units.digits) }, { value: round(value, units.digits), unit: units.unit, series: points, seriesStart: `${String(start).padStart(2, "0")}:00`, seriesStep: "1 小时" });
    }
    // 一天才刚开始（不到六个钟点）：今天的数还小、和平常这时候比也没意思
    // 看过完的那几天每天多少，大数是昨天的。
    const done = view.days.filter((day) => day.day < facts.today);
    const yesterdayRow = done.at(-1);
    const doneLead = `昨天${view.title}`;
    if (done.length >= 7 && yesterdayRow?.day === yesterday(facts.today) && fits(doneLead, 12)) {
      const series = done.slice(-31).map((day) => round(day.value * units.factor, units.digits));
      const last = series.at(-1)!;
      return { form: "1.3.1", background: "white", title: { style: "big", lead: doneLead, text: numberText(last, units.digits) }, corner: { type: "none" }, data: { value: last, unit: units.unit, series, seriesEnd: yesterdayRow.day } };
    }
  }
  if (figure.type === "pace" && view.target && figure.better !== "down" && view.target.value > 0) {
    const current = view.target.current * units.factor;
    const target = view.target.value * units.factor;
    const remaining = Math.max(0, target - current);
    // 钱的「还差」写成「1.8万元」这种（amountText），一格放得下。
    const remainingText = units.money ? amountText(view, remaining) : numberText(remaining, units.digits);
    const paceText = figure.expectedText ?? layout.note;
    const percent = Math.min(999, Math.round((current / target) * 100));
    if (!lead || !fits(remainingText, 5) || !fits(paceText, 14)) return undefined;
    return base("1.1.3", "black", { style: "big", lead, text: String(percent) }, {
      current: round(current, units.digits), target: round(target, units.digits), format: units.money ? "money" : units.digits ? "1dp" : "integer", ...(units.money ? {} : { unit: units.unit }), remainingLead: "还差", remainingText, paceText,
    });
  }
  if (figure.type === "week" || figure.type === "calendar") {
    const done = new Set(view.days.filter((day) => day.value > 0).map((day) => day.day));
    const todayAt = Date.parse(`${facts.today}T12:00:00Z`);
    const history = Array.from({ length: 20 }, (_, index) => done.has(new Date(todayAt - (20 - index) * 86_400_000).toISOString().slice(0, 10)));
    let streak = 0;
    for (let index = history.length - 1; index >= 0 && history[index]; index -= 1) streak += 1;
    // 打卡格是卡片库里唯一收黏土物件的图表样子：按这件事的名字猜一件（读书一本书、跑步一双鞋），猜不出不贴。
    const object = guessObject(`${view.title} ${layout.eyebrow ?? ""}`);
    return { ...base("1.7.3", "white", { style: "big", lead: "连着", text: String(view.streak ?? streak), }, {
      kicker: "连着", streak: view.streak ?? streak, unit: "天", history, doneToday: done.has(facts.today), pendingLabel: "今天还没做", doneLabel: "今天做到了",
    }), ...(object ? { corner: { type: "sticker", object } } : {}) };
  }
  // 一段时间的走势；落在平常区间里的一点（睡眠、心率）也画成这条线：几天连起来才看得出今天高了还是低了。
  const points = figure.type === "line" ? figure.points.map((point) => point.value) : figure.type === "band" ? view.days.map((day) => day.value) : [];
  if (points.length >= 7) {
    const series = points.slice(-31).map((point) => round(point * units.factor, units.digits));
    const last = series.at(-1)!;
    const target = view.target && view.target.per !== "once" ? round(view.target.value * units.factor, units.digits) : undefined;
    const lineLead = fits(layout.eyebrow, 12) ? layout.eyebrow : fits(view.title, 12) ? view.title : undefined;
    if (!lineLead) return undefined;
    const end = view.days.at(-1)?.day ?? facts.today;
    return base("1.3.1", "white", { style: "big", lead: lineLead, text: numberText(last, units.digits) }, { value: last, unit: units.unit, series, seriesEnd: end, ...(target !== undefined ? { target } : {}) });
  }
  return single(view, layout, facts, units, value);
}

/**
 * 哪种图都画不了（才记了一两天、只有一个名目）：2.1.2 一个大数，眉上写明是哪天的（「今天记账」「11月7日记账」）、单位跟在数后面，
 * 下面一行和平常、和目标比的那句。不贴物件。
 * 原来这时候不出信封，App 画名字加一个数再摆一枚物件：「记账 38.5 元」看不出是今天、这周还是总共，金币也没说什么。
 */
function single(view: TrackedMetricView, layout: LongLayout, facts: LongFacts, units: NonNullable<ReturnType<typeof scale>>, value: number): CardEnvelope | undefined {
  if (!view.latestDay) return undefined;
  const days = recentDays(view, facts);
  if (days) return days;
  const when = view.latestDay === facts.today ? "今天" : view.latestDay === yesterday(facts.today) ? "昨天" : `${Number(view.latestDay.slice(5, 7))}月${Number(view.latestDay.slice(8, 10))}日`;
  const lead = `${when}${view.title}`;
  // 钱的小数目留一位（38.5 元不写成 37），大了按整数。
  const text = units.money && value < 100 ? String(round(value, 1)) : numberText(value, units.digits);
  if (!fits(lead, 8) || [...text.replace(/[,.]/g, "")].length > 4) return undefined;
  // 那一句里又是同一个数（「42 千卡 / 比平常这时候少 42 千卡」）读着怪，不要。
  const subline = fits(layout.note, 13) && !layout.note.includes(text) ? layout.note : undefined;
  return { form: "2.1.2", background: "white", title: { style: "big", lead, text, unit: units.unit }, corner: { type: "none" }, data: { kind: "score", value: text, ...(subline ? { subline } : {}) } };
}

/**
 * 一天一个总数的（记账、背单词）、这一周里记了两到四天：几天并排（1.2.1），每根柱都是一天的总数，同一个口径。
 * 只写今天那个数、下面又说「记了 2 天」，看着自相矛盾；把几天的数加成合计和单天并排更看不懂。
 */
function recentDays(view: TrackedMetricView, facts: LongFacts): CardEnvelope | undefined {
  if (view.kind !== "total") return undefined;
  const weekAgo = new Date(Date.parse(`${facts.today}T12:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10);
  const recent = view.days.filter((day) => day.value > 0 && day.day >= weekAgo && day.day <= facts.today);
  if (recent.length < 2 || recent.length > 4 || !fits(view.title, 7)) return undefined;
  const units = scale(view);
  if (!units) return undefined;
  const items = recent.map((day) => ({ label: shortDay(day.day, facts.today), value: round(day.value * units.factor, units.money ? 1 : units.digits) }));
  const last = items.length - 1;
  return { form: "1.2.1", background: "white", title: { style: "big", text: `这${items.length === 2 ? "两" : items.length === 3 ? "三" : "四"}天\n${view.title}` }, corner: { type: "none" }, data: { items, format: units.money ? "money" : units.digits ? "1dp" : "integer", highlight: last } };
}

/** 柱下的小字（三个字以内）：今天、昨天、前天，再早写星期几。 */
function shortDay(day: string, today: string): string {
  const back = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${day}T12:00:00Z`)) / 86_400_000);
  if (back === 0) return "今天";
  if (back === 1) return "昨天";
  if (back === 2) return "前天";
  return `周${"日一二三四五六"[new Date(`${day}T12:00:00Z`).getUTCDay()]}`;
}

function yesterday(day: string): string {
  return new Date(Date.parse(`${day}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
}
