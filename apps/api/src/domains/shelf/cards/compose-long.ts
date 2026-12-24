import type { TrackedMetricView } from "@sofy/protocol";
import type { ChatMessage } from "../../../platform/llm.ts";

/**
 * 长期里一块数长什么样。从第一性原理推：长期的东西单看没有意义，意义在和什么比，
 * 参照只有两种（过去的自己、他想要的样子），由此只有三个问题：now 现在怎么样、change 在往哪变、goal 离想要的还有多远；
 * 和问题无关的另一维是拆开看（hours 按钟点、parts 按部分）。证据怎么画只看问题和数据的形状，查 evidence() 那张表。
 *
 * 模型只说问哪个问题、要不要拆开、写那几行字（眉、答案、宋体一句、一句）；图里的数和参照全由这里从数据算，
 * 所以图不会画错，也不用核对图。模型没排、排的没过检查、数据变了还没重排时，用 ruleLayout 按同一张表排一份。
 */

/** 规矩改了就加一：所有人的方块下次都重排（存下的 basis 带着它）。 */
export const LONG_VERSION = 9;

export type LongQuestion = "now" | "change" | "goal";
export type LongSplit = "hours" | "parts";

/** 证据：都带参照，数全由代码算。 */
export type LongFigure =
  /** 区间里一点：value 落在平常 low 到 high 的哪里。 */
  | { type: "band"; value: number; low: number; high: number; lowText: string; highText: string }
  /** 一条线压在平常那一带上：最新一点标出来。 */
  | { type: "line"; points: { label: string; value: number }[]; low: number | null; high: number | null; lastText: string }
  /**
   * 实际走到哪，对照该到哪：end 是终点（目标、上限、平常一天），expected 是按时间此刻该到哪（没有就不画刻度）。
   * 两段字都是写全的标签（「平常这时2,038步」「平常一天3,100步」），图上只写一段：有刻度写刻度，已经过了终点写终点。
   */
  | { type: "pace"; actual: number; expected: number | null; end: number; endText: string; expectedText: string | null; better: "up" | "down" | "none" }
  /** 一周七格：做了的填色；expect 是平常一周几次或他定的次数。 */
  | { type: "week"; days: { label: string; done: boolean; today: boolean }[]; expect: number | null }
  /** 几周的日历：每天做没做。 */
  | { type: "calendar"; days: boolean[] }
  /** 一天按钟点：今天每个钟点（没到的是 null），后面衬平常同一时段。 */
  | { type: "hours"; today: (number | null)[]; usual: number[]; now: number; peak: { hour: number; text: string } | null }
  /** 按部分：每段直接写名字和值。 */
  | { type: "parts"; parts: { label: string; value: number; text: string }[] };

export interface LongLayout {
  v: 2;
  question: LongQuestion;
  split: LongSplit | null;
  size: "square" | "wide";
  eyebrow: string;
  answer: string;
  headline: string | null;
  note: string | null;
  figure: LongFigure | null;
  /**
   * 拆开看的那张（按钟点、按部分）：方块上画不下 24 根柱子，方块只画回答问题的那张，拆开的放到点开的页面上，接在同一张图下面。
   */
  more: LongFigure | null;
  by: "model" | "rule";
}

/** 一块数算证据要用的事实：平常的区间、钟点、按时间该到哪、这一周做了几天。 */
export interface LongFacts {
  today: string;
  /** 他那边现在几点（0 到 23 加分钟的小数）。 */
  hour: number;
  hours?: { hour: number; value: number }[];
  usualHours?: { hour: number; value: number }[];
  /** 一次性目标从哪天算起（他记下它那天）。 */
  since?: string;
}

/** 模型交回的一块：问题、拆不拆、几行字。 */
export interface LongChoice {
  question: LongQuestion;
  split: LongSplit | null;
  range: 7 | 14 | 30;
  eyebrow: string;
  answer: string;
  headline: string | null;
  note: string | null;
}

/** 每个区的字数上限：放不下的不上屏，不截成省略号。 */
export const LIMITS = { eyebrow: 8, answer: 10, headline: 20, noteSquare: 14, noteWide: 16 } as const;

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

/** 「11/3 周二」。 */
export function dayLabel(day: string): string {
  const date = new Date(`${day}T12:00:00Z`);
  return `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))} ${WEEKDAYS[date.getUTCDay()]}`;
}

/** 一个值按它的单位说成人话（只做中文）。 */
export function amountText(view: Pick<TrackedMetricView, "unit" | "unitLabel">, value: number): string {
  const round1 = (n: number) => Math.round(n * 10) / 10;
  switch (view.unit) {
    case "minutes": {
      const total = Math.round(value);
      if (total < 60) return `${total}分钟`;
      return total % 60 ? `${Math.floor(total / 60)}时${total % 60}分` : `${Math.floor(total / 60)}小时`;
    }
    case "meters":
      return value >= 1000 ? `${round1(value / 1000)}公里` : `${Math.round(value)}米`;
    case "steps":
      return `${Math.round(value).toLocaleString("en-US")}步`;
    case "bpm":
      return `${Math.round(value)}次/分`;
    case "kcal":
      return `${Math.round(value)}千卡`;
    case "floors":
      return `${Math.round(value)}层`;
    case "ms":
      return `${Math.round(value)}毫秒`;
    case "percent":
      return `${round1(value)}%`;
    case "kg":
      return `${round1(value)}公斤`;
    default: {
      // 他自己报的数：上万的说成「1.8万」；别的照原值，最多两位小数（49.08 不写成 49.1，和卡上、账上一样）。
      const unit = view.unitLabel ?? "";
      return Math.abs(value) >= 10000 ? `${round1(value / 10000)}万${unit}` : `${(Math.round(value * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}${unit}`;
    }
  }
}

/** 做没做的数（打卡、运动）：一天一个是不是。 */
function isOccurrence(view: TrackedMetricView): boolean {
  return view.kind === "activity";
}

/** 一天里还在累加、今天还没过完的数（步数、喝水、今天的花销）。 */
function accumulatingToday(view: TrackedMetricView, facts: LongFacts): boolean {
  return view.kind === "total" && view.latestDay === facts.today;
}

/** 平常的区间：最新那天之前每天从低往高的两成到八成，少于 4 天不算。 */
function usualBand(view: TrackedMetricView): { low: number; high: number } | null {
  if (view.band) return view.band;
  const before = view.days.filter((day) => day.day !== view.latestDay).map((day) => day.value).sort((a, b) => a - b);
  if (before.length < 4) return null;
  const at = (q: number) => before[Math.min(before.length - 1, Math.floor(before.length * q))]!;
  return { low: at(0.2), high: at(0.8) };
}

/** 平常一天到这个钟点通常走到哪（之前几天同一时段累加起来），没有按钟点的数据就按醒着的时间均摊。 */
function usualByNow(view: TrackedMetricView, facts: LongFacts): number | null {
  if (view.usual === null) return null;
  const usual = facts.usualHours;
  if (usual?.length) {
    const whole = Math.floor(facts.hour);
    const sum = usual.reduce((total, entry) => total + (entry.hour < whole ? entry.value : entry.hour === whole ? entry.value * (facts.hour - whole) : 0), 0);
    return Math.round(sum);
  }
  return Math.round(view.usual * awakeShare(facts.hour));
}

/** 醒着的时间（7 点到 23 点）走了几成。 */
function awakeShare(hour: number): number {
  return Math.min(1, Math.max(0, (hour - 7) / 16));
}

/** 有目标的：按时间此刻该走到哪。一次性没截止日的没有。 */
function goalExpected(view: TrackedMetricView, facts: LongFacts): number | null {
  const target = view.target;
  if (!target) return null;
  const date = new Date(`${facts.today}T12:00:00Z`);
  const dayShare = awakeShare(facts.hour);
  switch (target.per) {
    case "day":
      return target.value * dayShare;
    case "week":
      return target.value * ((((date.getUTCDay() + 6) % 7) + dayShare) / 7);
    case "month": {
      const days = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
      return target.value * ((date.getUTCDate() - 1 + dayShare) / days);
    }
    case "once": {
      if (!target.by || !facts.since) return null;
      const span = Date.parse(`${target.by}T00:00:00Z`) - Date.parse(`${facts.since}T00:00:00Z`);
      const gone = Date.parse(`${facts.today}T00:00:00Z`) - Date.parse(`${facts.since}T00:00:00Z`);
      return span > 0 ? target.value * Math.min(1, Math.max(0, gone / span)) : null;
    }
  }
}

/** 这一周（周一到周日）每天做没做。 */
function thisWeek(view: TrackedMetricView, today: string): { label: string; done: boolean; today: boolean }[] {
  const date = new Date(`${today}T12:00:00Z`);
  const monday = Date.parse(`${today}T12:00:00Z`) - ((date.getUTCDay() + 6) % 7) * 86_400_000;
  const done = new Set(view.days.filter((day) => day.value > 0).map((day) => day.day));
  return ["一", "二", "三", "四", "五", "六", "日"].map((label, index) => {
    const day = new Date(monday + index * 86_400_000).toISOString().slice(0, 10);
    return { label, done: done.has(day), today: day === today };
  });
}

/** 之前几周平均一周做几次（至少要两周的数据）。 */
function usualPerWeek(view: TrackedMetricView, today: string): number | null {
  const done = view.days.filter((day) => day.value > 0 && day.day < today);
  const first = view.days[0]?.day;
  if (!first) return null;
  const weeks = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / (7 * 86_400_000);
  return weeks >= 2 ? Math.round((done.length / weeks) * 10) / 10 : null;
}

/**
 * 按钟点拆得开：至少三个钟点有数，而且平均一个钟点不止一（一天爬了 3 层楼拆成 24 根柱子，三根细线什么也读不出）。
 */
function spreadsOverHours(facts: LongFacts): boolean {
  const hours = facts.hours ?? [];
  return hours.filter((entry) => entry.value > 0).length >= 3 && hours.reduce((sum, entry) => sum + entry.value, 0) >= 24;
}

/** 区间两头的读法：单位相同的只在后一头写（「64到69次/分」）；时长这种单位夹在中间的两头都写全。 */
function rangeTexts(view: TrackedMetricView, low: number, high: number): { lowText: string; highText: string } {
  const lowText = amountText(view, low);
  const highText = amountText(view, high);
  const suffix = (text: string) => text.match(/[^\d.,]+$/)?.[0] ?? "";
  if (view.unit !== "minutes" && suffix(lowText) && suffix(lowText) === suffix(highText)) return { lowText: lowText.slice(0, -suffix(lowText).length), highText };
  return { lowText, highText };
}

/** 这件事问得了哪些问题、拆得开哪些。 */
export function answerable(view: TrackedMetricView, facts: LongFacts): { questions: LongQuestion[]; splits: LongSplit[] } {
  const questions: LongQuestion[] = [];
  if (view.target) questions.push("goal");
  const canNow = isOccurrence(view) || (accumulatingToday(view, facts) ? view.usual !== null : usualBand(view) !== null);
  if (canNow) questions.push("now");
  if (view.days.length >= 3) questions.push("change");
  const splits: LongSplit[] = [];
  if (spreadsOverHours(facts) && facts.usualHours?.length) splits.push("hours");
  if (view.parts && view.parts.length >= 2) splits.push("parts");
  return { questions, splits };
}

/**
 * 证据：问题 × 数据形状。拆开看优先：他要了拆开，证据就是拆开的那一层。
 * 答不了就是 null（不画图，用字说）。
 */
export function evidence(view: TrackedMetricView, facts: LongFacts, question: LongQuestion, split: LongSplit | null, range: 7 | 14 | 30 = 14): LongFigure | null {
  if (split === "hours" && facts.hours && spreadsOverHours(facts)) {
    const byHour = new Map(facts.hours.map((entry) => [entry.hour, entry.value]));
    const usual = new Map((facts.usualHours ?? []).map((entry) => [entry.hour, entry.value]));
    const viewingToday = view.latestDay === facts.today;
    const nowHour = viewingToday ? Math.floor(facts.hour) : 23;
    const peak = facts.hours.reduce((best, entry) => (entry.value > best.value ? entry : best), facts.hours[0]!);
    return {
      type: "hours",
      today: Array.from({ length: 24 }, (_, hour) => (hour > nowHour ? null : byHour.get(hour) ?? 0)),
      usual: Array.from({ length: 24 }, (_, hour) => usual.get(hour) ?? 0),
      now: viewingToday ? Math.round(facts.hour * 100) / 100 : 24,
      peak: { hour: peak.hour, text: amountText(view, peak.value) },
    };
  }
  if (split === "parts" && view.parts?.length) {
    return { type: "parts", parts: view.parts.slice(0, 4).map((part) => ({ label: part.label, value: part.value, text: amountText(view, part.value) })) };
  }
  if (question === "goal" && view.target) {
    if (isOccurrence(view)) return { type: "week", days: thisWeek(view, facts.today), expect: view.target.per === "week" ? view.target.value : null };
    const reached = view.target.current >= view.target.value;
    const expected = reached ? null : goalExpected(view, facts);
    return {
      type: "pace",
      actual: view.target.current,
      expected: expected === null ? null : Math.round(expected * 100) / 100,
      end: view.target.value,
      endText: `${view.better === "down" ? "上限" : "目标"}${amountText(view, view.target.value)}`,
      expectedText: expected === null ? null : `该到${amountText(view, expected)}`,
      better: view.better ?? "up",
    };
  }
  if (question === "now") {
    if (isOccurrence(view)) return { type: "week", days: thisWeek(view, facts.today), expect: usualPerWeek(view, facts.today) };
    if (accumulatingToday(view, facts) && view.usual !== null && view.latest !== null) {
      // 已经超过平常一整天：「平常这个钟点」没意义了，图上只留平常一天那道线，多出去的一截越过它。
      const expected = view.latest >= view.usual ? null : usualByNow(view, facts);
      return { type: "pace", actual: view.latest, expected, end: view.usual, endText: `平常一天${amountText(view, view.usual)}`, expectedText: expected === null ? null : `平常这时${amountText(view, expected)}`, better: view.better ?? "up" };
    }
    const band = usualBand(view);
    if (band && view.latest !== null) return { type: "band", value: view.latest, low: band.low, high: band.high, ...rangeTexts(view, band.low, band.high) };
    return null;
  }
  if (isOccurrence(view)) {
    const done = new Set(view.days.filter((day) => day.value > 0).map((day) => day.day));
    const start = Date.parse(`${facts.today}T12:00:00Z`);
    return { type: "calendar", days: Array.from({ length: 28 }, (_, index) => done.has(new Date(start - (27 - index) * 86_400_000).toISOString().slice(0, 10))) };
  }
  const recent = view.days.slice(-range);
  if (recent.length < 3) return null;
  const band = usualBand(view);
  return {
    type: "line",
    points: recent.map((day) => ({ label: dayLabel(day.day), value: day.value })),
    low: band?.low ?? null,
    high: band?.high ?? null,
    lastText: amountText(view, recent.at(-1)!.value),
  };
}

/** 没人挑时问哪个：有想要的样子问 goal；能和平常比的问 now；都不行看走势。 */
export function ruleQuestion(view: TrackedMetricView, facts: LongFacts): LongQuestion {
  const { questions } = answerable(view, facts);
  return questions.includes("goal") ? "goal" : questions.includes("now") ? "now" : "change";
}

/** 规则那一份的字：眉是名字，答案是数，那一句和平常或目标比。 */
export function ruleTexts(view: TrackedMetricView, facts: LongFacts, question: LongQuestion): Pick<LongChoice, "eyebrow" | "answer" | "headline" | "note"> {
  const eyebrow = view.title.slice(0, LIMITS.eyebrow);
  if (question === "goal" && view.target) {
    return { eyebrow, answer: amountText(view, view.target.current).slice(0, LIMITS.answer), headline: view.line ?? null, note: goalNote(view, facts) };
  }
  if (isOccurrence(view)) {
    const week = thisWeek(view, facts.today).filter((day) => day.done).length;
    return { eyebrow, answer: `${week}次`, headline: null, note: view.streak && view.streak > 1 ? `连续${view.streak}天` : "这一周" };
  }
  const latest = view.latest === null ? "—" : amountText(view, view.latest);
  return { eyebrow, answer: latest.slice(0, LIMITS.answer), headline: null, note: compareText(view, facts) };
}

function goalNote(view: TrackedMetricView, facts: LongFacts): string | null {
  const target = view.target!;
  const expected = goalExpected(view, facts);
  if (expected === null) return `还差${amountText(view, Math.max(0, target.value - target.current))}`;
  const gap = target.current - expected;
  if (Math.abs(gap) < target.value * 0.03) return "和该到的差不多";
  if (view.better === "down") return gap > 0 ? `比该花的多${amountText(view, gap)}` : `比该花的少${amountText(view, -gap)}`;
  return gap > 0 ? `比该到的多${amountText(view, gap)}` : `比该到的少${amountText(view, -gap)}`;
}

/** 和平常比的现成说法。今天还在累加的，和平常这个钟点比。 */
export function compareText(view: TrackedMetricView, facts: LongFacts): string | null {
  if (view.latest === null || view.usual === null || view.usual === 0) return null;
  if (accumulatingToday(view, facts)) {
    if (view.latest >= view.usual) return `比平常一天还多${amountText(view, view.latest - view.usual)}`;
    const expected = usualByNow(view, facts);
    if (!expected) return null;
    const gap = view.latest - expected;
    if (Math.abs(gap) / expected < 0.08) return "和平常这时候差不多";
    return `比平常这时候${gap > 0 ? "多" : "少"}${amountText(view, Math.abs(gap))}`;
  }
  const gap = view.latest - view.usual;
  // 落在平常的区间外面就不说「差不多」：图上那个点在灰带外头，字得和图对得上。
  const band = usualBand(view);
  const inside = band ? view.latest >= band.low && view.latest <= band.high : Math.abs(gap) / Math.abs(view.usual) < 0.08;
  if (inside) return "和平常差不多";
  return `比平常${gap > 0 ? "多" : "少"}${amountText(view, Math.abs(gap))}`;
}

/** 规则那一份。keep 是模型上次挑的问题和拆法（数据变了、字还没重写时，问题照它的）。 */
export function ruleLayout(view: TrackedMetricView, facts: LongFacts, keep?: Pick<LongChoice, "question" | "split" | "range">): LongLayout {
  const { questions, splits } = answerable(view, facts);
  const question = keep && questions.includes(keep.question) ? keep.question : ruleQuestion(view, facts);
  // 能按部分拆的（记账有名目）默认就拆：他记的分项不能藏起来，屏幕上只剩一个总数。
  const split = keep?.split && splits.includes(keep.split) ? keep.split : splits.includes("parts") ? "parts" : null;
  const range = keep?.range ?? 14;
  const figure = evidence(view, facts, question, null, range);
  const more = split ? evidence(view, facts, question, split, range) : null;
  // 问题本身画不出图（才记了一两天，走势画不了）：拆开的那一层顶上来当主图，不留一块只有数的空方块。
  if (!figure && more) return { v: 2, question, split, size: "square", ...ruleTexts(view, facts, question), figure: more, more: null, by: "rule" };
  return { v: 2, question, split, size: "square", ...ruleTexts(view, facts, question), figure, more, by: "rule" };
}

/** 模型那一份：问题、拆开由它挑，字用它写的，图照样由这里算。 */
export function modelLayout(view: TrackedMetricView, facts: LongFacts, choice: LongChoice): LongLayout {
  // 模型没写那一句：用和平常比的现成说法补上，图上一个点、一条线总得有一句话告诉他是高是低。
  const note = choice.note ?? (choice.question === "now" ? compareText(view, facts) : null);
  return {
    v: 2, question: choice.question, split: choice.split, size: "square", eyebrow: choice.eyebrow, answer: choice.answer, headline: choice.headline, note,
    figure: evidence(view, facts, choice.question, null, choice.range),
    more: choice.split ? evidence(view, facts, choice.question, choice.split, choice.range) : null,
    by: "model",
  };
}

// MARK: 交给模型

export const LONG_RULES = `你在给一个人的「长期」页排他在看的几个数。长期是一面镜子，回答「这段时间，我怎么样」。每个数一块。

一个数单看没有意义，意义在和什么比。参照只有两种：过去的他（平常）、他想要的样子（目标、上限）。所以每块只回答三个问题里的一个：
- now 现在怎么样：和平常比，今天或最近这次落在哪。
- change 在往哪变：和更早的他比，这段时间往哪走。
- goal 离想要的还有多远、来不来得及：和他定的目标、上限比，按时间此刻该到哪。
另外可以拆开看（split）：hours 按一天的钟点（几点多、几点少，和平常同一时段比），parts 按部分（花在哪、深睡几成）。
每块信息里的 questions、splits 列了这一块答得了、拆得开的，只能从里面挑。

你只挑问题和拆不拆，写几行字；图由系统按你挑的问题从数据画，图里的数你不用写。怎么挑：
- 他对这一块提过要求（request），照他的要求挑。他要看几点、要更详细，多半是 split hours；他要看最近有没有变，是 change，看一个月 range 写 30。
- 没提要求：能问 goal 就问 goal；越过线（status 不是 normal）或者最新的数明显离开平常，问 now；这几天明显在往一个方向走，问 change；其余问 now。

字只有四样，都是答案和图里看不出的那一点：
- eyebrow 眉：这一块是什么（「今天的步数」「昨晚的睡眠」），8 字内。
- answer 答案：这个问题的答案，一个数的读法（用交来的读法，「6时18分」「5,656」「56」），10 字内。
- headline：只在系统把这块排成宽块时显示，宋体一句说这件事现在怎么样，20 字内；没有要说的给 null。
- note 一句：图里看不出来的那件事（「中午比平常少走200步」「晚上6点最多」），14 字内，不用句号结尾。不复述答案；图上已经标着平常的区间、平常这时、平常一天、目标，不再写这些数，也不写另一套区间。没有就给 null。
数字只用交来的：信息里出现过的数和读法，不自己换算、不自己加减。钟点可以说成「晚上6点」。不说教、不鼓励、不抖机灵；不用「不是……而是……」、感叹号、省略号。`;

const ITEM_PROPERTIES = {
  key: { type: "string", description: "这块数的 key，原样抄。" },
  question: { type: "string", enum: ["now", "change", "goal"] },
  split: { type: ["string", "null"], enum: ["hours", "parts", null] },
  range: { type: "integer", enum: [7, 14, 30], description: "change 看几天，默认 14；他要看一个月写 30。" },
  eyebrow: { type: "string" },
  answer: { type: "string" },
  headline: { type: ["string", "null"] },
  note: { type: ["string", "null"] },
};

export const LONG_TOOL = {
  type: "function" as const,
  function: {
    name: "compose_long",
    description: "交回长期里每一块数问哪个问题、拆不拆开、写哪几行字，按交来的 key，一块都不漏。",
    parameters: {
      type: "object",
      properties: { cards: { type: "array", items: { type: "object", properties: ITEM_PROPERTIES, required: ["key", "question", "eyebrow", "answer"] } } },
      required: ["cards"],
    },
  },
};

/** 一块数交给模型看的样子：能问的问题、能拆的、平常、目标，值都是现成的读法。 */
export function longInput(view: TrackedMetricView, facts: LongFacts, request: string | null): string {
  const { questions, splits } = answerable(view, facts);
  const band = usualBand(view);
  const expected = view.target ? goalExpected(view, facts) : null;
  return JSON.stringify({
    key: view.id,
    name: view.title,
    questions,
    splits,
    status: view.status,
    latest: view.latest === null ? null : `${view.latestDay ? dayLabel(view.latestDay) : ""}${accumulatingToday(view, facts) ? "（今天，还没过完）" : ""} ${amountText(view, view.latest)}`,
    usual: view.usual === null ? null : amountText(view, view.usual),
    ...(band ? { usualRange: `${amountText(view, band.low)}到${amountText(view, band.high)}` } : {}),
    compare: compareText(view, facts),
    ...(view.target ? { target: { end: amountText(view, view.target.value), now: amountText(view, view.target.current), per: view.target.per, ...(view.target.by ? { by: view.target.by } : {}), ...(expected !== null ? { shouldBe: amountText(view, expected) } : {}), note: goalNote(view, facts) } } : {}),
    ...(view.streak ? { streak: `连续${view.streak}天` } : {}),
    ...(view.line ? { line: view.line } : {}),
    days: view.days.slice(-14).map((day) => `${dayLabel(day.day)} ${amountText(view, day.value)}`),
    ...(facts.hours?.length ? { hours: facts.hours.map((entry) => `${entry.hour}时 ${amountText(view, entry.value)}`) } : {}),
    ...(facts.usualHours?.length ? { usualHours: facts.usualHours.map((entry) => `${entry.hour}时 ${amountText(view, entry.value)}`) } : {}),
    ...(view.parts?.length ? { parts: view.parts.map((part) => `${part.label} ${amountText(view, part.value)}`) } : {}),
    ...(request ? { request } : {}),
  });
}

export function longMessages(inputs: string[], now: string): ChatMessage[] {
  return [
    { role: "system", content: LONG_RULES },
    { role: "user", content: `${now}长期里这 ${inputs.length} 块要排：\n${inputs.map((input, index) => `${index + 1}. ${input}`).join("\n")}\n\n调用 compose_long 交回。` },
  ];
}

/** 交回的一块能不能用：问题答得了、拆得开，字数放得下，字里的数都在交来的信息里。不能用交回原因（写日志）。 */
export function judgeLong(value: unknown, view: TrackedMetricView, facts: LongFacts, input: string): { choice: LongChoice } | { reason: string } {
  if (!value || typeof value !== "object") return { reason: "模型没交这一块" };
  const raw = value as Record<string, unknown>;
  const { questions, splits } = answerable(view, facts);
  const question = raw.question;
  if (question !== "now" && question !== "change" && question !== "goal") return { reason: "问题不认识" };
  if (!questions.includes(question)) return { reason: `答不了 ${question}` };
  const split = raw.split === "hours" || raw.split === "parts" ? raw.split : null;
  if (split && !splits.includes(split)) return { reason: `拆不开 ${split}` };
  const text = (key: string, max: number, required: boolean): string | null | undefined => {
    const value = typeof raw[key] === "string" ? (raw[key] as string).trim().replace(/[。.]$/, "") : "";
    if (!value) return required ? undefined : null;
    return value.length > max ? undefined : value;
  };
  const eyebrow = text("eyebrow", LIMITS.eyebrow, true);
  const answer = text("answer", LIMITS.answer, true);
  const headline = text("headline", LIMITS.headline, false);
  const note = text("note", LIMITS.noteSquare, false);
  if (!eyebrow || !answer || headline === undefined || note === undefined) return { reason: "字放不下或没写" };
  const issue = numberIssue([eyebrow, answer, headline, note].filter((entry): entry is string => Boolean(entry)), input);
  if (issue) return { reason: `数对不上（${issue}）` };
  const range = raw.range === 7 || raw.range === 30 ? raw.range : 14;
  return { choice: { question, split, range, eyebrow, answer, headline, note } };
}

/** 字里的每串数字都要在交来的信息里出现过；钟点可以说成 12 小时制（18时 说成 6 点）。 */
export function numberIssue(texts: string[], input: string): string | null {
  const source = input.replace(/(\d),(\d)/g, "$1$2");
  const numbers = new Set(source.match(/\d+/g) ?? []);
  for (const hour of source.match(/(\d+)时/g) ?? []) numbers.add(String(Number(hour.replace(/\D/g, "")) % 12 || 12));
  for (const text of texts) {
    for (const digits of text.replace(/(\d),(\d)/g, "$1$2").match(/\d+/g) ?? []) if (!numbers.has(digits)) return `${digits}：${text}`;
  }
  return null;
}
