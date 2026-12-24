/**
 * 长期那一页的数据（照 iPhone ModulesView.swift 的 LongTab、PeopleViews.swift 的 LongPerson、BodyViews.swift 的 MetricFormat、
 * InfoForm.swift 的 InfoFacets(metric:)）：计划和人怎么分组、他在看的数报出哪些信息、一串日子怎么排。
 * 这里只算，不写给人看的字；字在 apps/web/src/ui/hub/long。
 */
import type { PersonView, TrackedMetricView } from "@sofy/protocol";
import type { Tone } from "../cards/event.ts";
import type { Card } from "../cards/model.ts";
import { endsSoon, goalOf, isGoal, type Shelved } from "./digest.ts";
import { cardFacets, infoFigure, type InfoFacets, type InfoFigure } from "./info.ts";
import { isMetricRecent, isMetricToday, metricDate } from "./metrics.ts";

// MARK: 计划和人

/** 他替一个人在追的事，按人归在一起：孩子、爸妈、伴侣、学生都是同一个样子。 */
export interface LongPerson {
  /** 名字：记忆里认得这个人就用记忆里的名字，不然用卡上 who 的字面。 */
  name: string;
  /** 记忆里的这个人；记忆还没取回来、或者还没记住他时没有。 */
  person?: PersonView;
  /** 他替这个人在追的事（goal- 卡），新的在前。 */
  goals: Shelved[];
  /** 这些事的每周小结（week- 卡），新的在前。 */
  weeks: Shelved[];
}

/** 一个人在页面上认哪个：记忆里有就按记忆里的 id，没有按名字。记忆取回来以后会从 who- 换成 person-。 */
export function personKey(group: LongPerson): string {
  return group.person ? `person-${group.person.id}` : `who-${group.name}`;
}

/** 最近有动静的那张卡在对话流里的位置，几个人按它排。 */
export function personLatest(group: LongPerson): number {
  return Math.max(0, ...[...group.goals, ...group.weeks].map((shelf) => shelf.order));
}

/** 这个名字说的是不是这个人：名字或别名，不分大小写。 */
export function answersTo(person: PersonView, name: string): boolean {
  const needle = name.trim().toLowerCase();
  return [person.name, ...(person.aliases ?? [])].some((alias) => alias.toLowerCase() === needle);
}

/** 这个人归在哪一类：Sofy 记人时自己定的（家人、同事、学生……）；还没归类的没有，界面上算「身边的人」。 */
export function personCircle(group: LongPerson): string | undefined {
  return group.person?.circle?.trim() || undefined;
}

/** 字形的颜色：他替这个人在追的第一件事的类型色（学习就是学习色）。 */
export function personTone(group: LongPerson): Tone {
  const first = group.goals[0];
  return first ? cardFacets(first.card).tone : "life";
}

/** 卡上「这周」那一行的标签，后端按他的语言写（apps/api/messages 的 goal.fact.week），六种都认。 */
const WEEK_LABELS: ReadonlySet<string> = new Set(["这周", "這週", "This Week", "今週", "이번 주", "Esta semana"]);

/** 卡上「这周」那一行的前半句：「练了 2 次，一共 40 分钟」只取「练了 2 次」，一行放得下。 */
export function weekCount(card: Card): string | undefined {
  for (const block of card.blocks) {
    if (block.type !== "facts") continue;
    const row = block.rows.find((fact) => WEEK_LABELS.has(fact.label));
    if (!row) continue;
    const first = row.value.split(/[，,、]/)[0]?.trim();
    if (first) return first;
  }
  return undefined;
}

function whoOfCard(card: Card): string | undefined {
  return goalOf(card)?.who?.trim() || undefined;
}

/**
 * 在追的事里有 who 的，按人分组。名字或别名对得上记忆里同一个人的算一组；记忆里没有的按 who 的字面分。
 * 每周小结（week-<id>）跟着同 id 的 goal-<id> 卡走。几个人按最近有动静的先。
 */
export function groupPeople(shelved: readonly Shelved[], people: readonly PersonView[]): LongPerson[] {
  const groups: LongPerson[] = [];
  const whoByGoal = new Map<string, string>();
  const find = (who: string, person: PersonView | undefined) =>
    groups.find((group) => (person && group.person ? group.person.id === person.id : group.name.trim().toLowerCase() === who.trim().toLowerCase()));
  for (const shelf of shelved) {
    if (!isGoal(shelf.card)) continue;
    const who = whoOfCard(shelf.card);
    if (!who) continue;
    whoByGoal.set(shelf.card.key!.slice("goal-".length), who);
    const person = people.find((candidate) => answersTo(candidate, who));
    const group = find(who, person);
    if (group) group.goals.push(shelf);
    else groups.push({ name: person?.name ?? who, ...(person ? { person } : {}), goals: [shelf], weeks: [] });
  }
  for (const shelf of shelved) {
    const key = shelf.card.key;
    if (!key?.startsWith("week-")) continue;
    const who = whoByGoal.get(key.slice("week-".length));
    if (!who) continue;
    find(who, people.find((candidate) => answersTo(candidate, who)))?.weeks.push(shelf);
  }
  const newest = (a: Shelved, b: Shelved) => b.order - a.order;
  return groups
    .map((group) => ({ ...group, goals: [...group.goals].sort(newest), weeks: [...group.weeks].sort(newest) }))
    .sort((a, b) => personLatest(b) - personLatest(a));
}

/** 长期里的一组：他自己的计划，或者他替之追事的那些人（circle 是这些人共同的那一类，混着的没有）。 */
export type LongSection = { kind: "plans"; goals: Shelved[] } | { kind: "people"; circle?: string; people: LongPerson[] };

/**
 * 计划和人分成两组：他自己的事是「计划」，人都在一组。
 * 两周内就结束的计划（一场面试）不算长期，在近期的「这几天」；替别人追的事不管还剩几天都算在那个人身上。
 * 人那一组的名字看实际情况：关系都是同一类就用那一类，混着的界面上叫「身边的人」。两组的先后按组里最新那一行。
 */
export function longSections(shelved: readonly Shelved[], people: readonly PersonView[]): LongSection[] {
  const goals = shelved.filter((shelf) => isGoal(shelf.card) && !endsSoon(shelf.card) && !whoOfCard(shelf.card)).sort((a, b) => b.order - a.order);
  const groups = groupPeople(shelved, people);
  const circles = new Set(groups.map((group) => personCircle(group) ?? null));
  const only = circles.size === 1 ? [...circles][0] : null;
  const sections: { order: number; section: LongSection }[] = [];
  if (goals.length > 0) sections.push({ order: goals[0]!.order, section: { kind: "plans", goals } });
  if (groups.length > 0) sections.push({ order: personLatest(groups[0]!), section: { kind: "people", ...(only ? { circle: only } : {}), people: groups } });
  return sections.sort((a, b) => b.order - a.order).map((entry) => entry.section);
}

// MARK: 他在看的数

/** 某一天（他的本地日期）和它的值，没数据是 null。 */
export interface MetricPoint {
  day: string;
  date: Date;
  value: number | null;
}

/** 这台设备上的一天写成 YYYY-MM-DD（公历）。 */
export function dayKey(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 到最新那天为止的 count 个日子（没有最新的就到今天），从早到晚。 */
export function lastDays(metric: TrackedMetricView, count: number, now: Date): MetricPoint[] {
  const end = metricDate(metric.latestDay) ?? new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const values = new Map(metric.days.map((day) => [day.day, day.value]));
  const points: MetricPoint[] = [];
  for (let back = count - 1; back >= 0; back--) {
    const date = new Date(end.getFullYear(), end.getMonth(), end.getDate() - back);
    const day = dayKey(date);
    points.push({ day, date, value: values.get(day) ?? null });
  }
  return points;
}

/** 今天走到平常一天的几成（累加的数）。 */
export function shareOfUsual(metric: TrackedMetricView): number | undefined {
  if (metric.latest === null || metric.usual === null || metric.usual <= 0) return undefined;
  return metric.latest / metric.usual;
}

/** 走到终点的几成：有终点看终点，没有看平常一天。 */
export function metricShare(metric: TrackedMetricView): number | undefined {
  return metric.target?.share ?? shareOfUsual(metric);
}

/** 方块上的大数：有终点的写这一期走到哪（这个月花了多少、存了多少），做没做的写连续几天，其余是最新一天。 */
export function metricLead(metric: TrackedMetricView): number | null {
  if (metric.kind === "activity" && metric.streak !== undefined) return metric.streak;
  if (metric.target) return metric.target.current;
  return metric.latest;
}

/** 越过他定的线是哪一种：越少越好的有终点的数（预算）越线是超了，不是"偏多"。 */
export function metricCrossing(metric: TrackedMetricView): "over" | "low" | "high" | undefined {
  if (metric.status === "high" && metric.better === "down" && metric.target) return "over";
  if (metric.status === "low") return "low";
  if (metric.status === "high") return "high";
  return undefined;
}

/** 长期里的一个数报出的信息（照 InfoFacets(metric:)）。 */
export function metricFacets(metric: TrackedMetricView, now: Date): InfoFacets {
  const recent = lastDays(metric, 14, now).filter((point) => point.value !== null).length;
  const running = metric.kind === "total" && isMetricToday(metric.latestDay, now) && (metric.usual ?? 0) > 0;
  // 越多越好的终点：走得越满越亮，到了换翡翠（3.7）。越少越好的（预算）不算长大，超了是越线。
  const toward = metric.target && metric.better !== "down" ? metric.target.share : undefined;
  const growth = toward ?? (running ? shareOfUsual(metric) : undefined);
  const facets: InfoFacets = {
    hasNumber: metric.latest !== null,
    series: metric.kind,
    sparse: recent < 7,
    hasParts: (metric.parts?.length ?? 0) >= 2,
    runningToday: running,
    hasBand: metric.band !== undefined,
    hasTarget: metric.target !== undefined,
    crossedLine: metric.status !== "normal" && (isMetricRecent(metric.latestDay, now) || metric.target !== undefined),
    tone: metric.tone,
  };
  if (metric.target) facets.progress = metric.target.share;
  if (growth !== undefined) facets.growth = growth;
  return facets;
}

/** 一块数画成什么形状：只看数据报出的信息（InfoForm），不看是哪个数。 */
export function metricFigure(metric: TrackedMetricView, now: Date): InfoFigure {
  return infoFigure(metricFacets(metric, now));
}

/** 走势页的图：有终点的读数（存款）和打分画成线，不画成一天一根柱子。 */
export function trendFigure(metric: TrackedMetricView, now: Date): InfoFigure {
  const figure = metricFigure(metric, now);
  return figure === "progress" && (metric.kind === "reading" || metric.kind === "level") ? "line" : figure;
}

/** 睡眠的一夜：分期（分钟）和几点睡几点醒，在 detail 里。别的数没有。 */
export interface SleepNight {
  deep?: number;
  light?: number;
  rem?: number;
  awake?: number;
  bedtime?: Date;
  wake?: Date;
}

export function sleepNight(metric: TrackedMetricView): SleepNight | undefined {
  if (metric.id !== "sleep" || !metric.detail) return undefined;
  const detail = metric.detail;
  const minutes = (key: string) => (typeof detail[key] === "number" && Number.isFinite(detail[key]) ? (detail[key] as number) : undefined);
  const time = (key: string) => {
    const value = detail[key];
    if (typeof value !== "string") return undefined;
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? undefined : new Date(parsed);
  };
  const night: SleepNight = {};
  for (const key of ["deep", "light", "rem", "awake"] as const) {
    const value = minutes(key);
    if (value !== undefined) night[key] = value;
  }
  const bedtime = time("bedtime");
  const wake = time("wake");
  if (bedtime) night.bedtime = bedtime;
  if (wake) night.wake = wake;
  return night;
}

/** 柱图里的值：睡眠画成小时，距离画成公里，轴上的数才好读。 */
export function plotted(metric: TrackedMetricView, value: number): number {
  if (metric.id === "sleep") return value / 60;
  if (metric.unit === "meters") return value / 1000;
  return value;
}

/** 纵轴上大约 count 个好读的刻度（1、2、5 乘 10 的几次方），盖住 low 到 high。 */
export function niceTicks(low: number, high: number, count = 3): number[] {
  if (!Number.isFinite(low) || !Number.isFinite(high)) return [];
  if (high <= low) high = low + 1;
  const rough = (high - low) / Math.max(count - 1, 1);
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 2.5, 5, 10].find((factor) => factor * power >= rough) ?? 10) * power;
  const ticks: number[] = [];
  for (let value = Math.floor(low / step) * step; value <= high + step * 1e-9; value += step) ticks.push(Number(value.toFixed(10)));
  if (ticks[ticks.length - 1]! < high) ticks.push(Number((ticks[ticks.length - 1]! + step).toFixed(10)));
  return ticks;
}

/**
 * 一组数里贴纸怎么发（照 iPhone StickerBudget.takeName(for: metric)）：后端按信息挑了物件就用它，没挑才按名字猜；
 * 一屏最多三件，认不出的不硬凑。guess 由外面给（按名字猜物件那张表在卡片那边）。
 */
export function metricObject(metric: TrackedMetricView, guess: (text: string) => string | undefined): string | undefined {
  if (metric.object && /^[a-z][a-z-]{1,23}$/.test(metric.object)) return metric.object;
  return guess(metric.title);
}
