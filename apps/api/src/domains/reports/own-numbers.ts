import type { TrackedMetricView } from "@sofy/protocol";
import { amountText, dayLabel } from "../shelf/cards/compose-long.ts";

/**
 * 讲他自己的数（睡眠、步数、记账）的报告，数从哪来
 * 卡上的数是写卡那时模型抄的，原文里的数是别人的。
 * 他自己的数只有一份，就是长期页画的那份（TrackedStore），报告照它写，「平常」也用它的（之前 30 天的中位数）。
 */

/** 最多带几天。 */
const DAYS = 14;

/** 他自己报的数（记账这类）每天一笔笔按名目合起来的分项：长期页只给最近一天的分项，卡讲的常是前几天。 */
export interface DayParts {
  day: string;
  parts: { label: string; value: number }[];
}

/** 长期页那一块，加上每天的分项（他自己报的数才有）。 */
export type OwnMetric = TrackedMetricView & { dayParts?: DayParts[] };

/** 一笔笔记录按天、按名目合起来；没写名目的不算分项。 */
export function dayParts(entries: { day: string; value: number; label: string | null }[]): DayParts[] {
  const days = new Map<string, Map<string, number>>();
  for (const entry of entries) {
    if (!entry.label) continue;
    const parts = days.get(entry.day) ?? new Map<string, number>();
    parts.set(entry.label, Math.round(((parts.get(entry.label) ?? 0) + entry.value) * 100) / 100);
    days.set(entry.day, parts);
  }
  return [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, parts]) => ({ day, parts: [...parts.entries()].map(([label, value]) => ({ label, value })) }));
}

/**
 * 一个值写给报告：他自己报的数写原值，
 * 时长、步数这类照长期页的读法。
 */
function exact(metric: TrackedMetricView, value: number): string {
  return metric.unit === "custom" ? `${Number(value.toFixed(2))}${metric.unitLabel ?? ""}` : amountText(metric, value);
}

/**
 * 这张卡讲到的、他在看的数：名字出现在卡的字里，或者卡上抄了它的两个以上的数（记账那张标题是「三笔合计 48.98，打车占一半多」，
 * 没写「记账」，但 26.08、6.1 是记账里的几笔）。太小的整数（3 笔、2 天）不算，碰巧对上的多。
 */
export function ownMetrics<T extends OwnMetric>(card: string, metrics: T[]): T[] {
  const said = [...card.replace(/(\d),(\d{3})/g, "$1$2").matchAll(/\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
  const telling = (value: number) => !Number.isInteger(value) || value >= 10;
  return metrics.filter((metric) => {
    if (metric.latest === null) return false;
    if (metric.title.length >= 2 && card.includes(metric.title)) return true;
    const values = [metric.latest, ...metric.days.map((day) => day.value), ...(metric.parts ?? []).map((part) => part.value), ...(metric.dayParts ?? []).flatMap((day) => day.parts.map((part) => part.value))].filter(telling);
    return new Set(values.filter((value) => said.some((n) => Math.abs(n - value) < 0.005))).size >= 2;
  });
}

/** 讲解卡的标题里说到他的哪个数：睡眠的几段（深睡、浅睡）都算睡眠。 */
const NAMES: Record<string, RegExp> = { sleep: /睡眠|深睡|浅睡|入睡|睡了|REM/i, steps: /步数|走路/, heart_rate: /心率/, resting_heart_rate: /静息心率/, active_energy: /活动消耗|卡路里/ };

/**
 * 不是讲他自己的数的卡（讲解、新闻），标题讲的就是他在看的那个数（「深睡 44 分钟不算少」）时也带上他的那份，
 * 后端照它画最近几天。只看标题：正文顺嘴提到「心率」不算，
 * 不然讲睡眠知识的报告会去念他两周的心率。
 */
export function titledMetrics<T extends OwnMetric>(title: string, metrics: T[]): T[] {
  return metrics.filter((metric) => metric.latest !== null && (NAMES[metric.id]?.test(title) || (metric.title.length >= 2 && title.includes(metric.title))));
}

/** 写给报告的那一段：每个数一行最新、平常、拆开的几块、最近两周每天。 */
export function ownNumbersText(metrics: OwnMetric[]): string {
  return metrics
    .map((metric) => {
      const amount = (value: number) => exact(metric, value);
      const lines = [`${metric.title}：${metric.latestDay ? dayLabel(metric.latestDay) : "最近"} ${amount(metric.latest!)}`];
      if (metric.usual !== null) lines.push(`平常一天（之前 30 天的中位数）${amount(metric.usual)}`);
      if (metric.band) lines.push(`平常的区间 ${amount(metric.band.low)} 到 ${amount(metric.band.high)}`);
      const days = metric.days.slice(-DAYS);
      if (days.length > 1) lines.push(`每天：${days.map((day) => `${dayLabel(day.day)} ${amount(day.value)}`).join("，")}`);
      // 他自己报的数（钱这类）讲几天的就要有几天的合计，照账上的原值加，不让模型自己加。
      if (metric.unit === "custom" && days.length > 1) lines.push(`这${days.length}天合计 ${amount(Math.round(days.reduce((sum, day) => sum + day.value, 0) * 100) / 100)}`);
      const split = metric.dayParts?.filter((day) => day.day >= (days[0]?.day ?? "")) ?? [];
      if (split.length) lines.push(`每天拆开：\n${split.map((day) => `${dayLabel(day.day)}：${day.parts.map((part) => `${part.label} ${amount(part.value)}`).join("，")}`).join("\n")}`);
      else if (metric.parts?.length) lines.push(`最近那天拆开：${metric.parts.map((part) => `${part.label} ${amount(part.value)}`).join("，")}`);
      return lines.join("\n");
    })
    .join("\n\n");
}

/** 每天的数画柱子时的单位和换算：睡眠的分钟画成小时，米画成公里。 */
function seriesUnit(metric: TrackedMetricView): { unit: string; scale: (value: number) => number } | undefined {
  const round1 = (value: number) => Math.round(value * 10) / 10;
  switch (metric.unit) {
    case "minutes":
      return { unit: "小时", scale: (value) => round1(value / 60) };
    case "meters":
      return { unit: "公里", scale: (value) => round1(value / 1000) };
    case "steps":
      return { unit: "步", scale: Math.round };
    case "kcal":
      return { unit: "千卡", scale: Math.round };
    case "kg":
      return { unit: "公斤", scale: round1 };
    case "floors":
      return { unit: "层", scale: Math.round };
    case "custom":
      // 他自己记的数照原值（最多两位小数）：49.08 画成 49.1 就和卡上、账上对不上。
      return metric.unitLabel ? { unit: metric.unitLabel, scale: (value) => Math.round(value * 100) / 100 } : undefined;
    default:
      return undefined;
  }
}

/**
 * 讲他自己的数的报告，最近几天画成柱子，不靠模型画。
 * 数是长期页那份，日子写「11/3」。三天以上、有起伏才画；没有能画的就是 undefined。
 */
export function ownSeriesPlate(metrics: OwnMetric[], card = ""): string | undefined {
  // 卡讲的是某一天花在哪几样（卡上抄了那天两个以上的分项）：那一天画成一条 100% 横条，数是账上的原值。
  const said = [...card.replace(/(\d),(\d{3})/g, "$1$2").matchAll(/\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
  for (const metric of metrics) {
    const day = (metric.dayParts ?? [])
      .filter((entry) => entry.parts.length >= 2)
      .map((entry) => ({ entry, hits: entry.parts.filter((part) => said.some((n) => Math.abs(n - part.value) < 0.15)).length }))
      .sort((a, b) => b.hits - a.hits)[0];
    if (day && day.hits >= 2) return JSON.stringify({ series: { kind: "share", unit: metric.unitLabel ?? "", items: day.entry.parts.map((part) => ({ label: part.label.slice(0, 6), n: part.value })) } });
  }
  for (const metric of metrics) {
    const unit = seriesUnit(metric);
    const days = metric.days.slice(-DAYS);
    if (!unit || days.length < 3) continue;
    const items = days.map((day) => ({ label: `${Number(day.day.slice(5, 7))}/${Number(day.day.slice(8, 10))}`, n: unit.scale(day.value) }));
    if (new Set(items.map((item) => item.n)).size < 3) continue;
    return JSON.stringify({ series: { kind: "bars", unit: unit.unit, items } });
  }
  return undefined;
}
