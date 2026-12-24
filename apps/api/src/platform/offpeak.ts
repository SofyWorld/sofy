import { DEEPSEEK_PEAK } from "@sofy/memory";

/**
 * 后台的活尽量躲开 DeepSeek 的高峰。
 * 高峰是北京时间工作日 9–12、14–18，其余时间半价（见 @sofy/memory 的 pricing.ts）。不急的活落在高峰里，就挪到高峰前
 * 刚好做完的时候，或者高峰一过；挪得太远（早上那期提前三个钟头以上、晚上那期推后一个半钟头以上）就不挪，照原时间做。
 * 他那边看到的时间不变：提前编好的一期，推送还是到他平时的钟点才发（见 SofyAgent.publishEdition）。
 */

const DAY_MS = 86_400_000;
const BEIJING_OFFSET_MS = 8 * 3_600_000;

/** 离 at 最近的几段高峰（前后各一天），按时间排好。 */
function peakWindowsAround(at: Date): { from: Date; to: Date }[] {
  const windows: { from: Date; to: Date }[] = [];
  // 北京那天的零点（UTC 毫秒）。
  const beijingMidnight = Math.floor((at.getTime() + BEIJING_OFFSET_MS) / DAY_MS) * DAY_MS - BEIJING_OFFSET_MS;
  for (let offset = -1; offset <= 1; offset++) {
    const midnight = beijingMidnight + offset * DAY_MS;
    const weekday = new Date(midnight + BEIJING_OFFSET_MS).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    for (const [from, to] of DEEPSEEK_PEAK.windows) windows.push({ from: new Date(midnight + from * 60_000), to: new Date(midnight + to * 60_000) });
  }
  return windows;
}

/** 从 start 开始跑 runMs 的一件活，碰到的第一段高峰。 */
export function peakOverlap(start: Date, runMs: number): { from: Date; to: Date } | undefined {
  const end = start.getTime() + runMs;
  return peakWindowsAround(start).find((window) => window.from.getTime() < end && window.to.getTime() > start.getTime());
}

export interface OffPeakOptions {
  /** 这件活大概跑多久：整段都要落在空闲时段里。 */
  runMs: number;
  /** 最多提前多久、最多推后多久。 */
  maxEarlierMs: number;
  maxLaterMs: number;
  /** 不能早于这个时刻（一般是现在）。 */
  notBefore: Date;
  /** 两头都行时：earlier 先选提前（早上那期，宁可早编好等着），nearest 选挪得少的那头。 */
  prefer: "earlier" | "nearest";
}

/** 这件活该什么时候做：碰不到高峰就是原来的时间；碰到了挪到高峰前刚好做完，或者高峰一过；都挪不了就照原时间。 */
export function offPeakStart(at: Date, options: OffPeakOptions): Date {
  const window = peakOverlap(at, options.runMs);
  if (!window) return at;
  const earlier = new Date(window.from.getTime() - options.runMs);
  const later = window.to;
  const earlierOk = earlier >= options.notBefore && at.getTime() - earlier.getTime() <= options.maxEarlierMs && !peakOverlap(earlier, options.runMs);
  const laterOk = later.getTime() - at.getTime() <= options.maxLaterMs && !peakOverlap(later, options.runMs);
  if (earlierOk && laterOk && options.prefer === "nearest") return at.getTime() - earlier.getTime() <= later.getTime() - at.getTime() ? earlier : later;
  if (earlierOk) return earlier;
  if (laterOk) return later;
  return at;
}

/**
 * 编一期（想兴趣、查话题、计划、写卡）留多久：一次深想 2–5 分钟，补交一次再来一遍，加上查资料，二十分钟够了。
 * 早上那期宁可早编好（推送照旧等到他的钟点），最多提前三个钟头；晚上那期提前多了会漏掉傍晚的事，最多提前一个钟头、推后一个半钟头，挑近的。
 */
export const EDITION_OFFPEAK = {
  runMs: 20 * 60_000,
  morning: { maxEarlierMs: 3 * 3_600_000, maxLaterMs: 0, prefer: "earlier" },
  evening: { maxEarlierMs: 3_600_000, maxLaterMs: 90 * 60_000, prefer: "nearest" },
} as const;

/** 午间心跳：前后挪两个钟头以内都行，挑近的。 */
export const BEAT_OFFPEAK = { runMs: 10 * 60_000, maxEarlierMs: 2 * 3_600_000, maxLaterMs: 2 * 3_600_000, prefer: "nearest" } as const;

/** 夜里整理记忆：要等他这一天过完（本地 4 点）才整理，只往后挪，最多三个钟头。 */
export const NIGHTLY_OFFPEAK = { runMs: 15 * 60_000, maxEarlierMs: 0, maxLaterMs: 3 * 3_600_000, prefer: "earlier" } as const;
