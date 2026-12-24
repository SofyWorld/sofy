import { localDay } from "@sofy/memory";
import { formatLocalISO, zonedDateToDate } from "../../platform/time.ts";
import type { DailyRow, DailyType, SleepDetail } from "./samples.ts";
import type { HealthReads } from "./health-store.ts";

/** 健康数据写成给 Sofy 看的几行字（从 health.ts 拆出来）。 */

// MARK: 给 Sofy 看的

export const HEALTH_METRICS = ["overview", "activity", "sleep", "heart", "workouts", "body"] as const;
export type HealthMetric = (typeof HEALTH_METRICS)[number];

const METRIC_TYPES: Record<Exclude<HealthMetric, "overview">, DailyType[]> = {
  activity: ["steps", "active_energy", "distance", "floors", "movement", "workout"],
  sleep: ["sleep"],
  heart: ["resting_heart_rate", "heart_rate", "hrv", "hrv_rmssd", "spo2", "skin_temperature"],
  workouts: ["workout"],
  body: ["weight"],
};

function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const clock = (iso: string, timezone: string) => formatLocalISO(new Date(iso), timezone).slice(11);
const minutesText = (minutes: number) => {
  const total = Math.round(minutes);
  return `${Math.floor(total / 60)}h${String(total % 60).padStart(2, "0")}m`;
};

function dailyLine(row: DailyRow, timezone: string): string {
  switch (row.type) {
    case "steps":
      return `步数 ${Math.round(row.value)}`;
    case "active_energy":
      return `活动消耗 ${Math.round(row.value)} kcal`;
    case "distance":
      return `距离 ${(row.value / 1000).toFixed(1)} km`;
    case "floors":
      return `爬楼 ${Math.round(row.value)} 层`;
    case "workout":
      return `运动 ${row.n} 次共 ${Math.round(row.value)} 分钟${row.detail?.kcal ? `（${row.detail.kcal} kcal）` : ""}`;
    case "sleep": {
      const detail = row.detail as SleepDetail | null;
      if (!detail) return `睡了 ${minutesText(row.value)}`;
      const stages = detail.deep || detail.rem || detail.light ? `，深睡 ${minutesText(detail.deep)}、REM ${minutesText(detail.rem)}、浅睡 ${minutesText(detail.light)}、醒着 ${minutesText(detail.awake)}` : "";
      return `睡了 ${minutesText(detail.asleep)}（${clock(detail.bedtime, timezone)} 到 ${clock(detail.wake, timezone)}${stages}）`;
    }
    case "resting_heart_rate":
      return `静息心率 ${Math.round(row.value)}`;
    case "heart_rate":
      return `心率平均 ${Math.round(row.value)}，${row.min ?? "?"} 到 ${row.max ?? "?"}`;
    case "hrv":
      return `HRV ${Math.round(row.value)} ms`;
    case "spo2":
      return `血氧 ${Math.round(row.value)}%${row.min !== null ? `（最低 ${Math.round(row.min)}%）` : ""}`;
    case "weight":
      return `体重 ${row.value.toFixed(1)} kg`;
    case "hrv_rmssd":
      return `HRV（RMSSD）${Math.round(row.value)} ms`;
    case "skin_temperature":
      return `皮肤温度平均 ${row.value.toFixed(1)} °C`;
    case "movement":
      return `活动计数 ${Math.round(row.value)}`;
  }
}

export function average(rows: DailyRow[], type: DailyType): number | null {
  const values = rows.filter((row) => row.type === type).map((row) => row.value);
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

/** 最新的样子：今天到现在、昨晚的睡眠、最近一次心率和运动。 */
export function healthSnapshot(store: HealthReads, now: Date, timezone: string): string {
  const today = localDay(now, timezone);
  const lines: string[] = [];
  const todayRows = store.daily(["steps", "active_energy", "resting_heart_rate", "sleep"], today, today);
  const todayText = todayRows.filter((row) => row.type !== "sleep").map((row) => dailyLine(row, timezone));
  if (todayText.length) lines.push(`今天到现在：${todayText.join("，")}`);
  const sleep = todayRows.find((row) => row.type === "sleep");
  if (sleep) lines.push(`昨晚${dailyLine(sleep, timezone)}`);
  const heart = store.latest("heart_rate");
  if (heart?.value) lines.push(`最近一次心率 ${Math.round(heart.value)}（${formatLocalISO(new Date(heart.end), timezone).replace("T", " ")}）`);
  const workout = store.latest("workout");
  if (workout) {
    const minutes = Math.round((Date.parse(workout.end) - Date.parse(workout.start)) / 60_000);
    lines.push(`最近一次运动：${workout.activity ?? "运动"} ${minutes} 分钟（${formatLocalISO(new Date(workout.start), timezone).replace("T", " ")}）`);
  }
  const weight = store.latest("weight");
  if (weight?.value) lines.push(`最近的体重 ${weight.value.toFixed(1)} kg（${localDay(new Date(weight.start), timezone)}）`);
  const synced = store.status().lastSyncAt;
  if (synced) lines.push(`最后一次同步 ${formatLocalISO(new Date(synced), timezone).replace("T", " ")}`);
  return lines.join("\n");
}

/** 「平常」看之前多少天（和 tracked.ts 的 HISTORY_DAYS 一样）。 */
const USUAL_DAYS = 30;

/** read_health 的结果：一段日期里每天一行，加上平均；overview 再带上最新的样子。 */
export function describeHealth(store: HealthReads, metric: HealthMetric, endDay: string, days: number, now: Date, timezone: string): string {
  const from = addDays(endDay, -(days - 1));
  const types = metric === "overview" ? (["steps", "sleep", "resting_heart_rate", "workout"] as DailyType[]) : METRIC_TYPES[metric];
  const rows = store.daily(types, from, endDay);
  const sections: string[] = [];
  if (metric === "overview") {
    const snapshot = healthSnapshot(store, now, timezone);
    if (snapshot) sections.push(`最新：\n${snapshot}`);
  }
  if (metric === "workouts") {
    const workouts = store.workouts(from, endDay, 20).map((row) => {
      const minutes = Math.round((Date.parse(row.end) - Date.parse(row.start)) / 60_000);
      return `${formatLocalISO(new Date(row.start), timezone).replace("T", " ")} ${row.activity ?? "运动"} ${minutes} 分钟${row.value ? `，${Math.round(row.value)} kcal` : ""}`;
    });
    sections.push(workouts.length ? `${from} 到 ${endDay} 的运动：\n${workouts.join("\n")}` : `${from} 到 ${endDay} 没有运动记录。`);
    return sections.join("\n\n");
  }
  if (rows.length) {
    const byDay = new Map<string, string[]>();
    for (const row of rows) byDay.set(row.day, [...(byDay.get(row.day) ?? []), dailyLine(row, timezone)]);
    sections.push(`${from} 到 ${endDay} 每天：\n${[...byDay.entries()].map(([day, parts]) => `${day}：${parts.join("，")}`).join("\n")}`);
    const averages = (
      [
        ["steps", (value: number) => `步数 ${Math.round(value)}`],
        ["sleep", (value: number) => `睡眠 ${minutesText(value)}`],
        ["resting_heart_rate", (value: number) => `静息心率 ${Math.round(value)}`],
        ["hrv", (value: number) => `HRV ${Math.round(value)} ms`],
      ] as const
    ).flatMap(([type, format]) => {
      const value = types.includes(type) ? average(rows, type) : null;
      return value === null ? [] : [format(value)];
    });
    // 「平常」只有一个算法，和长期页一样（tracked.ts：最新那天之前 30 天的中位数）。步数卡写平均 5,289、
    // 详情写平常 5,472，模型拿这里的平均当「平常」写进卡里。平均照给（问「这周平均」要用），写明它不是平常。
    const usual = (
      [
        ["steps", (value: number) => `步数 ${Math.round(value).toLocaleString("en-US")}`],
        ["sleep", (value: number) => `睡眠 ${minutesText(value)}`],
        ["resting_heart_rate", (value: number) => `静息心率 ${Math.round(value)}`],
        ["hrv", (value: number) => `HRV ${Math.round(value)} ms`],
      ] as const
    ).flatMap(([type, format]) => {
      if (!types.includes(type)) return [];
      const recent = store.daily([type], addDays(endDay, -(USUAL_DAYS - 1)), endDay).sort((a, b) => a.day.localeCompare(b.day));
      const before = recent.slice(0, -1).map((row) => row.value).sort((a, b) => a - b);
      return before.length >= 3 ? [format(before[Math.floor(before.length / 2)]!)] : [];
    });
    if (usual.length) sections.push(`平常一天（App 长期页上写的「平常」，最新那天之前 30 天的中位数，说「平常」就用它）：${usual.join("，")}`);
    if (averages.length && byDay.size > 1) sections.push(`这 ${byDay.size} 天的平均（不是「平常」）：${averages.join("，")}`);
  } else {
    sections.push(`${from} 到 ${endDay} 没有这类数据。`);
  }
  return sections.join("\n\n");
}

/** 工具参数里的日期：没给就是他的今天。 */
export function resolveEndDay(raw: string | undefined, now: Date, timezone: string): string | null {
  if (!raw) return localDay(now, timezone);
  return zonedDateToDate(raw, timezone) ? raw.trim() : null;
}
