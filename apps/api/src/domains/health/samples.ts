import { localDay } from "@sofy/memory";
import { isValidTimezone } from "../../platform/time.ts";
import { isRecord } from "../tools/kit.ts";

/**
 * 健康数据：不认来源的一层。手表、手机把采到的数据按统一的格式推上来（POST /v1/health/ingest），
 * 以后 iPhone 上的 HealthKit 也推到这里。
 * 原始数据去重存一份，同时按他的本地日期汇总成每天一行，Sofy 读的时候只读汇总，便宜。
 *
 * 推数据的设备拿的是"设备令牌"，和 App 登录用的 token 分开：放在手表上丢了也只能往里写健康数据，
 * 他在工具页里随时作废。令牌里带着用户 id，后端直接找到他的 SofyAgent 核对，不用全局目录。
 */

export const HEALTH_TYPES = [
  "steps",
  "heart_rate",
  "resting_heart_rate",
  "hrv",
  "sleep_stage",
  "sleep_session",
  "active_energy",
  "distance",
  "floors",
  "spo2",
  "workout",
  "weight",
  // Galaxy Watch 上 Samsung Health Sensor SDK 的原始一点的数据：
  // ibi 是一串心跳间隔（毫秒，values 里一批），hrv_rmssd 是一个时间窗算出的 RMSSD，movement 是每分钟的加速度活动计数。
  "ibi",
  "hrv_rmssd",
  "skin_temperature",
  "movement",
] as const;
export type HealthType = (typeof HEALTH_TYPES)[number];

export const SLEEP_STAGES = ["awake", "light", "deep", "rem", "asleep"] as const;
export type SleepStage = (typeof SLEEP_STAGES)[number];

/** 存下来的单位：推上来的换算成这些。 */
const CANONICAL_UNIT: Record<HealthType, string> = {
  steps: "count",
  heart_rate: "bpm",
  resting_heart_rate: "bpm",
  hrv: "ms",
  sleep_stage: "min",
  sleep_session: "min",
  active_energy: "kcal",
  distance: "m",
  floors: "count",
  spo2: "%",
  workout: "kcal",
  weight: "kg",
  ibi: "ms",
  hrv_rmssd: "ms",
  skin_temperature: "c",
  movement: "count",
};

/** 推上来的单位换成存的单位。没写单位按存的单位算。 */
const UNIT_FACTORS: Partial<Record<HealthType, Record<string, number>>> = {
  distance: { m: 1, km: 1000, mi: 1609.344, ft: 0.3048 },
  active_energy: { kcal: 1, kj: 1 / 4.184, cal: 0.001 },
  workout: { kcal: 1, kj: 1 / 4.184 },
  weight: { kg: 1, g: 0.001, lb: 0.45359237 },
  hrv: { ms: 1, s: 1000 },
  heart_rate: { bpm: 1, "count/min": 1 },
  resting_heart_rate: { bpm: 1, "count/min": 1 },
  steps: { count: 1 },
  floors: { count: 1 },
  hrv_rmssd: { ms: 1, s: 1000 },
  movement: { count: 1 },
};

/** 一次最多推多少条：手表攒了一天的心率也在这以内，再多分几次推。 */
export const MAX_SAMPLES_PER_BATCH = 5000;
/** 请求体上限。 */
export const MAX_INGEST_BYTES = 4 * 1024 * 1024;
/** 最早收多久以前的数据。 */
export const MAX_AGE_DAYS = 400;
/** 心率这种一分钟一条的原始数据留多久；汇总一直留着。ibi 最占地方，只留两周，够以后重算睡眠和压力。 */
export const RETENTION_DAYS: Partial<Record<HealthType, number>> = {
  ibi: 14,
  heart_rate: 60,
  spo2: 60,
  hrv: 60,
  hrv_rmssd: 60,
  skin_temperature: 60,
  movement: 60,
};
/** 一条 ibi 里最多几个心跳间隔：手表一般一分钟一批。 */
const MAX_IBI_VALUES = 600;
/** 一个人最多几个设备令牌。 */
export const MAX_DEVICE_TOKENS = 5;

/** 校验过、换算过单位的一条数据。时间都是 UTC 的 ISO 字符串。 */
export interface HealthSample {
  type: HealthType;
  start: string;
  end: string;
  value: number | null;
  stage?: SleepStage;
  /** 运动的种类：running、walking、cycling……原样存。 */
  activity?: string;
  /** ibi 的一串心跳间隔（毫秒）。 */
  values?: number[];
  /** 时间里写明了时区偏移（+08:00）时记下来，按设备当时的钟点算哪一天。 */
  offsetMinutes?: number;
}

export interface IngestBatch {
  source: string;
  device?: string;
  /** 设备的时区（IANA，比如 Asia/Shanghai）。给了就按它分天，最准。 */
  timezone?: string;
  samples: HealthSample[];
}

export interface RejectedSample {
  index: number;
  reason: string;
}

export class HealthInputError extends Error {}

/** 时间：ISO 8601（要带时区或 Z）或者毫秒时间戳。 */
function parseInstant(raw: unknown): Date | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return new Date(raw);
  if (typeof raw !== "string") return null;
  if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(raw.trim())) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** 时间里写明的偏移（+08:00 → 480）。Z 和时间戳不算写明。 */
function explicitOffset(raw: unknown): number | undefined {
  if (typeof raw !== "string") return undefined;
  const match = /([+-])(\d{2}):?(\d{2})$/.exec(raw.trim());
  return match ? (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) : undefined;
}

function normalizeStage(raw: unknown): SleepStage | null {
  if (typeof raw !== "string") return null;
  const stage = raw.trim().toLowerCase();
  // Health Connect 的 OUT_OF_BED、SLEEPING，HealthKit 的 core、unspecified。
  if (stage === "out_of_bed" || stage === "awake_in_bed") return "awake";
  if (stage === "sleeping" || stage === "unspecified" || stage === "asleep_unspecified") return "asleep";
  if (stage === "core") return "light";
  return (SLEEP_STAGES as readonly string[]).includes(stage) ? (stage as SleepStage) : null;
}

function parseSample(raw: unknown, now: Date): HealthSample | string {
  if (!isRecord(raw)) return "不是对象";
  const type = raw.type;
  if (typeof type !== "string" || !(HEALTH_TYPES as readonly string[]).includes(type)) return `type 不认识：${String(type)}`;
  const healthType = type as HealthType;
  const start = parseInstant(raw.start);
  const end = raw.end === undefined ? start : parseInstant(raw.end);
  if (!start || !end) return "start、end 要是带时区的 ISO 时间或毫秒时间戳";
  if (end < start) return "end 早于 start";
  if (end.getTime() - start.getTime() > 2 * 86_400_000) return "一条数据不能超过 48 小时";
  if (start.getTime() > now.getTime() + 3_600_000) return "时间在未来";
  if (start.getTime() < now.getTime() - MAX_AGE_DAYS * 86_400_000) return "太久以前的数据不收";

  const sample: HealthSample = { type: healthType, start: start.toISOString(), end: end.toISOString(), value: null };
  const offsetMinutes = explicitOffset(raw.start);
  if (offsetMinutes !== undefined) sample.offsetMinutes = offsetMinutes;
  if (healthType === "sleep_stage") {
    const stage = normalizeStage(raw.stage ?? raw.value);
    if (!stage) return "sleep_stage 要带 stage：awake、light、deep、rem、asleep";
    sample.stage = stage;
    return sample;
  }
  if (healthType === "sleep_session") return sample;
  if (healthType === "workout" && typeof raw.activity === "string" && raw.activity.trim()) {
    sample.activity = raw.activity.trim().toLowerCase().slice(0, 40);
  }

  if (healthType === "ibi") {
    const values = raw.values;
    if (!Array.isArray(values) || !values.length || values.length > MAX_IBI_VALUES) return `ibi 要带 values：1 到 ${MAX_IBI_VALUES} 个毫秒数`;
    if (!values.every((value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 200 && value <= 3000)) return "ibi 的每个间隔要在 200 到 3000 毫秒之间";
    sample.values = values.map((value: number) => Math.round(value));
    // value 存平均间隔，方便看一眼。
    sample.value = Math.round(sample.values.reduce((sum, value) => sum + value, 0) / sample.values.length);
    return sample;
  }
  if (raw.value === undefined || raw.value === null) {
    return healthType === "workout" ? sample : "缺少 value";
  }
  let value = typeof raw.value === "number" ? raw.value : Number.NaN;
  if (!Number.isFinite(value) || value < 0) return "value 要是非负数";
  const unit = typeof raw.unit === "string" ? raw.unit.trim().toLowerCase() : "";
  if (healthType === "spo2") {
    // 0.97 和 97% 都收。
    if (unit && unit !== "%" && unit !== "percent" && unit !== "fraction") return `spo2 的单位不认识：${unit}`;
    if (unit === "fraction" || value <= 1) value *= 100;
    if (value > 100) return "spo2 超过 100%";
  } else if (healthType === "skin_temperature") {
    if (unit === "f" || unit === "°f" || unit === "fahrenheit") value = ((value - 32) * 5) / 9;
    else if (unit && unit !== "c" && unit !== "°c" && unit !== "celsius") return `skin_temperature 的单位不认识：${unit}`;
    if (value < 20 || value > 45) return "皮肤温度不在 20 到 45 °C 之间";
  } else if (unit && unit !== CANONICAL_UNIT[healthType]) {
    const factor = UNIT_FACTORS[healthType]?.[unit];
    if (factor === undefined) return `${healthType} 的单位不认识：${unit}`;
    value *= factor;
  }
  if ((healthType === "heart_rate" || healthType === "resting_heart_rate") && (value < 20 || value > 250)) return "心率不在 20 到 250 之间";
  sample.value = Math.round(value * 1000) / 1000;
  return sample;
}

/** 校验一次推送。整体不对抛 HealthInputError；单条不对的跳过，记在 rejected 里交回去。 */
export function parseIngestBatch(raw: unknown, now: Date): { batch: IngestBatch; rejected: RejectedSample[] } {
  if (!isRecord(raw)) throw new HealthInputError("请求体要是 JSON 对象");
  const source = typeof raw.source === "string" ? raw.source.trim().toLowerCase() : "";
  if (!/^[a-z0-9][a-z0-9_.-]{0,31}$/.test(source)) throw new HealthInputError("source 要是 1 到 32 位的小写字母、数字，比如 wearos、healthkit");
  const device = typeof raw.device === "string" && raw.device.trim() ? raw.device.trim().slice(0, 60) : undefined;
  const timezone = typeof raw.timezone === "string" && raw.timezone.length <= 64 && isValidTimezone(raw.timezone) ? raw.timezone : undefined;
  if (!Array.isArray(raw.samples)) throw new HealthInputError("samples 要是数组");
  if (raw.samples.length > MAX_SAMPLES_PER_BATCH) throw new HealthInputError(`一次最多 ${MAX_SAMPLES_PER_BATCH} 条，分几次推`);
  const samples: HealthSample[] = [];
  const rejected: RejectedSample[] = [];
  raw.samples.forEach((item: unknown, index: number) => {
    const parsed = parseSample(item, now);
    if (typeof parsed === "string") rejected.push({ index, reason: parsed });
    else samples.push(parsed);
  });
  return { batch: { source, ...(device ? { device } : {}), ...(timezone ? { timezone } : {}), samples }, rejected };
}

/**
 * 一条数据算在他哪一天，按设备当时的钟点：推送里给了时区就用它，没给看时间里写的偏移，再没有用他账号的时区。
 * 睡眠按醒来那天算：晚上 6 点以后开始的睡眠算第二天的。分天定下就不再改，出差换了时区之前的日子不重算。
 */
export function healthDay(sample: Pick<HealthSample, "type" | "start" | "offsetMinutes">, timezone: string, deviceTimezone?: string): string {
  const sleep = sample.type === "sleep_stage" || sample.type === "sleep_session";
  const moment = Date.parse(sample.start) + (sleep ? 6 * 3_600_000 : 0);
  if (!deviceTimezone && sample.offsetMinutes !== undefined) return new Date(moment + sample.offsetMinutes * 60_000).toISOString().slice(0, 10);
  return localDay(new Date(moment), deviceTimezone ?? timezone);
}

// MARK: 汇总

/** 汇总表里的类型：sleep 由 sleep_stage 和 sleep_session 合成。 */
export type DailyType = Exclude<HealthType, "sleep_stage" | "sleep_session" | "ibi"> | "sleep";

/** ibi 不做每天的汇总，原始数据留着：以后自己算指标时（没有手表分期就用每分钟活动计数加心率推睡眠时段和分期，用 ibi 的 RMSSD 估压力），算出来的用单独的来源写进 health_daily。 */
export function dailyTypeOf(type: HealthType): DailyType | null {
  if (type === "ibi") return null;
  return type === "sleep_stage" || type === "sleep_session" ? "sleep" : type;
}

export const SUMMED: DailyType[] = ["steps", "active_energy", "distance", "floors", "movement"];
export const AVERAGED: DailyType[] = ["heart_rate", "resting_heart_rate", "hrv", "hrv_rmssd", "spo2", "skin_temperature"];

export interface DailyRow {
  day: string;
  type: DailyType;
  source: string;
  /** 累加的是当天总数；心率这类是平均；体重是当天最后一次；睡眠是睡着的分钟数；运动是总分钟数。 */
  value: number;
  min: number | null;
  max: number | null;
  n: number;
  detail: Record<string, number | string> | null;
}

export interface SleepDetail {
  [key: string]: number | string;
  asleep: number;
  deep: number;
  light: number;
  rem: number;
  awake: number;
  inBed: number;
  bedtime: string;
  wake: string;
}

/** 一夜的睡眠：有分期就按分期算睡着多久，没有就用整段的时长。分钟。 */
export function summarizeSleep(rows: { type: string; start: string; end: string; stage: string | null }[]): SleepDetail | null {
  if (!rows.length) return null;
  const minutes = (row: { start: string; end: string }) => (Date.parse(row.end) - Date.parse(row.start)) / 60_000;
  const stages = rows.filter((row) => row.type === "sleep_stage");
  const sessions = rows.filter((row) => row.type === "sleep_session");
  const totals = { deep: 0, light: 0, rem: 0, awake: 0, asleep: 0 };
  for (const row of stages) {
    const stage = row.stage as SleepStage;
    if (stage === "awake") totals.awake += minutes(row);
    else {
      totals.asleep += minutes(row);
      if (stage !== "asleep") totals[stage] += minutes(row);
    }
  }
  const spans = sessions.length ? sessions : stages;
  const bedtime = spans.reduce((earliest, row) => (row.start < earliest ? row.start : earliest), spans[0]!.start);
  const wake = spans.reduce((latest, row) => (row.end > latest ? row.end : latest), spans[0]!.end);
  const inBed = sessions.length ? sessions.reduce((sum, row) => sum + minutes(row), 0) : totals.asleep + totals.awake;
  const asleep = stages.length ? totals.asleep : inBed;
  const round = Math.round;
  return { asleep: round(asleep), deep: round(totals.deep), light: round(totals.light), rem: round(totals.rem), awake: round(totals.awake), inBed: round(inBed), bedtime, wake };
}
