import type { DeviceCalendarEvent } from "@sofy/protocol";
import type { HealthReads } from "../health/health.ts";

/**
 * 推算作息用的东西。
 * 算法在 proactive.ts 的 rhythmOf；这里只管把原料备好：他在哪个地区（定默认作息）、手机「健康」里的睡眠和早上第一次走动、
 * 手机日历里接下来几天的安排。iPhone 第一次同步就推两周的健康数据，所以给了健康权限的人第一天就有自己的作息，不用等聊满五天。
 */

export interface RhythmSignals {
  /** 他所在的地区（ISO 3166 国家码），定默认作息用。 */
  region?: string;
  /** 手机「健康」或手表记的每晚睡眠：入睡、醒来的时刻。 */
  nights?: { bedtime: Date; wake: Date }[];
  /** 走动过的小时：每小时步数过了门槛的那些（取小时中间）。每天早上最早的那个算他起来了。 */
  activeHours?: Date[];
  /** 接下来几天手机日历里的安排。 */
  calendar?: { title: string; start: Date; allDay: boolean }[];
}

/**
 * 各地常见的作息（几点起、几点睡），只在他自己的数据还看不出来时用。
 * 大致按各国的睡眠调查取整：日韩睡得晚起得早，北美早睡早起，西班牙和拉美整体晚半小时到一小时。
 */
const REGION_RHYTHM: Record<string, { wake: string; sleep: string }> = {
  CN: { wake: "07:30", sleep: "23:30" },
  HK: { wake: "07:30", sleep: "00:00" },
  MO: { wake: "07:30", sleep: "00:00" },
  TW: { wake: "07:30", sleep: "00:00" },
  JP: { wake: "06:45", sleep: "23:45" },
  KR: { wake: "07:00", sleep: "00:00" },
  US: { wake: "06:45", sleep: "23:00" },
  CA: { wake: "06:45", sleep: "23:00" },
  GB: { wake: "07:00", sleep: "23:00" },
  ES: { wake: "07:30", sleep: "00:00" },
  MX: { wake: "07:00", sleep: "23:30" },
  AR: { wake: "07:30", sleep: "00:00" },
  CO: { wake: "06:30", sleep: "23:00" },
  CL: { wake: "07:00", sleep: "23:30" },
  PE: { wake: "07:00", sleep: "23:30" },
};

/** 不在表里的地区按大洲估；什么都不知道按中国的（最早的用户在国内，以前的默认值就是这个）。 */
const CONTINENT_RHYTHM: Record<string, { wake: string; sleep: string }> = {
  Europe: { wake: "07:00", sleep: "23:00" },
  America: { wake: "07:00", sleep: "23:30" },
};
const FALLBACK_RHYTHM = { wake: "07:30", sleep: "23:30" };

/** 时区能直接说明他在哪的几个；美洲、欧洲的时区一个国家好几个，交给语言设置里的地区。 */
const TIMEZONE_REGION: Record<string, string> = {
  "Asia/Shanghai": "CN",
  "Asia/Chongqing": "CN",
  "Asia/Harbin": "CN",
  "Asia/Urumqi": "CN",
  PRC: "CN",
  "Asia/Hong_Kong": "HK",
  "Asia/Macau": "MO",
  "Asia/Taipei": "TW",
  "Asia/Tokyo": "JP",
  Japan: "JP",
  "Asia/Seoul": "KR",
  "Europe/Madrid": "ES",
  "Atlantic/Canary": "ES",
  "Africa/Ceuta": "ES",
};

/** 他在哪：时区说得清的按时区，说不清的按手机语言设置里的地区（zh-Hans-CN 的 CN）。 */
export function regionOf(timezone: string, locale: string | undefined): string | undefined {
  const byZone = TIMEZONE_REGION[timezone];
  if (byZone) return byZone;
  if (!locale) return undefined;
  try {
    return new Intl.Locale(locale).maximize().region;
  } catch {
    return undefined;
  }
}

/** 这个地区常见的几点起、几点睡。 */
export function regionRhythm(region: string | undefined, timezone: string): { wake: string; sleep: string } {
  if (region && REGION_RHYTHM[region]) return REGION_RHYTHM[region];
  return CONTINENT_RHYTHM[timezone.split("/")[0] ?? ""] ?? FALLBACK_RHYTHM;
}

/** 一小时走了这么多步才算起来了（夜里起来上厕所那几十步不算）。 */
const STEPS_UP = 80;

/** 从健康数据里取作息的原料：最近三周每晚的睡眠、每小时的步数。 */
export function healthSignals(store: Pick<HealthReads, "daily" | "activeHours">, now: Date): Pick<RhythmSignals, "nights" | "activeHours"> {
  const since = new Date(now.getTime() - 21 * 86_400_000);
  const fromDay = since.toISOString().slice(0, 10);
  const toDay = new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10);
  const nights = store
    .daily(["sleep"], fromDay, toDay)
    .flatMap((row) => {
      const bedtime = typeof row.detail?.bedtime === "string" ? new Date(row.detail.bedtime) : undefined;
      const wake = typeof row.detail?.wake === "string" ? new Date(row.detail.wake) : undefined;
      return bedtime && wake && !Number.isNaN(bedtime.getTime()) && !Number.isNaN(wake.getTime()) ? [{ bedtime, wake }] : [];
    });
  const activeHours = store.activeHours("steps", since, STEPS_UP).map((hour) => new Date(hour.getTime() + 30 * 60_000));
  return { nights, activeHours };
}

/** 手机日历里接下来几天的安排，只要算得上早上起床时间的那几样（有具体钟点的）。 */
export function calendarSignals(events: DeviceCalendarEvent[]): RhythmSignals["calendar"] {
  return events.map((event) => ({ title: event.title, start: new Date(event.start), allDay: event.allDay === true })).filter((event) => !Number.isNaN(event.start.getTime()));
}
