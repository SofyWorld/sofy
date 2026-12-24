import { formatLocalISO, zonedLocalToDate } from "../../platform/time.ts";

/**
 * 回话上下文的「一天」：前缀缓存要整天接得上，画像、前几段对话的摘要、原文从哪条开始，一天只定一次。
 * 一天从他那里的凌晨 4 点算起：半夜还在聊的算前一天，接着聊的话不会在零点被切开。
 */
export const CONTEXT_DAY_HOUR = 4;

/** now 所在的那一天从什么时候开始（他那里的凌晨 4 点；4 点以前算前一天）。 */
export function contextDayStart(now: Date, timezone: string, hour = CONTEXT_DAY_HOUR): Date {
  const local = formatLocalISO(now, timezone);
  const today = local.slice(0, 10);
  const clock = `T${String(hour).padStart(2, "0")}:00`;
  const start = zonedLocalToDate(`${today}${clock}`, timezone) ?? now;
  if (start.getTime() <= now.getTime()) return start;
  const yesterday = new Date(Date.parse(`${today}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  return zonedLocalToDate(`${yesterday}${clock}`, timezone) ?? now;
}

/** 那一天叫什么（他那里的日期，按 4 点起算）。 */
export function contextDayKey(now: Date, timezone: string): string {
  return formatLocalISO(contextDayStart(now, timezone), timezone).slice(0, 10);
}

/** 存在 profile 里的这一天的起点：哪天、原文从哪条序号开始。 */
export interface ContextAnchor {
  day: string;
  seq: number;
}

export function parseAnchor(saved: string | undefined): ContextAnchor | undefined {
  if (!saved) return undefined;
  try {
    const value = JSON.parse(saved) as Partial<ContextAnchor>;
    return typeof value.day === "string" && typeof value.seq === "number" && Number.isFinite(value.seq) ? { day: value.day, seq: value.seq } : undefined;
  } catch {
    return undefined;
  }
}
