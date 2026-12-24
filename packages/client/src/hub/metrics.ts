/**
 * 长期里他在看的数（tracked 消息里的一块一块）：日子怎么算、哪些今天该在近期冒一行（照 iPhone BodyViews.swift 的 MetricFormat）。
 * 数写成字（几时几分、步数、单位）是界面的事，在 apps/web/src/ui/hub/long。
 */
import type { TrackedMetricView } from "@sofy/protocol";
import { isToday, isYesterday } from "./digest.ts";

/** 他的本地日期 YYYY-MM-DD 读成这台设备上那天的零点。 */
export function metricDate(day: string | null | undefined): Date | null {
  if (!day) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

export function isMetricToday(day: string | null | undefined, now: Date): boolean {
  const date = metricDate(day);
  return date !== null && isToday(date, now);
}

/** 今天或昨天的数：近期只摆这两天越过线的。 */
export function isMetricRecent(day: string | null | undefined, now: Date): boolean {
  const date = metricDate(day);
  return date !== null && (isToday(date, now) || isYesterday(date, now));
}

/** 今天刚走到终点的数（越多越好的那种）：近期里冒一行，是今天的里程碑。 */
export function reachedToday(metric: TrackedMetricView, now: Date): boolean {
  const target = metric.target;
  if (!target || metric.better === "down" || target.share < 1) return false;
  return isMetricToday(metric.latestDay, now);
}

/**
 * 近期「今天」里冒一行的数：越过了他定的线（今天或昨晚的），或者他自己报的数今天走到了终点
 * 点开是那个数的页面。
 */
export function isMetricNews(metric: TrackedMetricView, now: Date): boolean {
  return (metric.status !== "normal" && isMetricRecent(metric.latestDay, now)) || reachedToday(metric, now);
}
