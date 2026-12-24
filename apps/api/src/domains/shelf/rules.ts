import type { Card } from "./shelf.ts";

/** 两条日程是不是同一个时间：开始、结束、是不是全天都一样（从 agent/shared.ts 挪来，那边照旧转出去）。 */
export function sameEventTime(a: NonNullable<Card["event"]>, b: NonNullable<Card["event"]>): boolean {
  return a.start === b.start && a.end === b.end && a.allDay === b.allDay;
}
