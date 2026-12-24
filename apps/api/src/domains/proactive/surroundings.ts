import { log } from "../../platform/log.ts";
import type { DeviceCalendarEvent, DeviceContextMessage, DevicePlace } from "@sofy/protocol";
import { localDay } from "@sofy/memory";
import { defineMigrations, type Sql } from "@sofy/sql";
import { formatLocalISO } from "../../platform/time.ts";

/**
 * 他身边的情况：手机交上来的、不用弹权限就有的（电量、低电量模式、打开 App 的时刻、时区变了），
 * 和他给了定位权限以后才有的大致位置（只到城市）加上那里的天气。设计。
 *
 * 这里只把事实存下来、写成几行字交给计划和回话，不在这里变成规则：要不要因为他到了东京、明天下雨做点什么，
 * 是计划那一步的判断。位置不存精确坐标（手机截到 0.1 度，这里再截一次），也只留 60 天。
 * 日历：手机交上来接下来两周的事，整份换掉，只留最新一份。
 */

const DAY_MS = 86_400_000;
/** 位置、时区变化、打开 App 的记录留多久。 */
const KEEP_DAYS = 60;
/** 两次打开隔这么久以内算同一次（切出去回个消息又回来）。 */
const OPEN_MERGE_MS = 10 * 60_000;
/** 电量这种此刻的状态，过了这么久就不算数了。 */
const DEVICE_FRESH_MS = 30 * 60_000;
/** 天气多久重新查一次。 */
const WEATHER_FRESH_MS = 3 * 3_600_000;
/** 位置旧到这个程度，就不按它查天气、也不当成他现在在哪（只说「上次在」）。 */
const PLACE_STALE_MS = 3 * DAY_MS;

/** 坐标截到 0.1 度（约 10 公里）：够查天气、认城市，认不出他住哪栋楼。 */
export function coarse(value: number): number {
  return Math.round(value * 10) / 10;
}

/** 手机交上来的位置：格式不对返回 undefined；坐标不管手机截没截，这里都再截一次。 */
export function parsePlace(value: unknown): DevicePlace | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const { lat, lon, city, region, country, at } = value as Record<string, unknown>;
  if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon)) return undefined;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return undefined;
  if (typeof at !== "string" || Number.isNaN(Date.parse(at))) return undefined;
  const name = (field: unknown, max: number) => (typeof field === "string" && field.trim() && field.length <= max ? field.trim() : undefined);
  const cityName = name(city, 80);
  const regionName = name(region, 80);
  const countryCode = typeof country === "string" && /^[A-Za-z]{2}$/.test(country) ? country.toUpperCase() : undefined;
  return {
    lat: coarse(lat),
    lon: coarse(lon),
    at: new Date(at).toISOString(),
    ...(cityName ? { city: cityName } : {}),
    ...(regionName ? { region: regionName } : {}),
    ...(countryCode ? { country: countryCode } : {}),
  };
}

/** 一天的天气，日期是那个地方的本地日期。 */
export interface WeatherDay {
  date: string;
  low: number;
  high: number;
  /** 一天的降水，毫米。 */
  rainMm: number;
  /** 白天最值得一提的天气（met.no 的 symbol_code，去掉了 _day/_night）。 */
  symbol: string;
}

export interface Weather {
  lat: number;
  lon: number;
  fetchedAt: string;
  days: WeatherDay[];
}

interface DeviceState {
  battery?: number;
  charging?: boolean;
  lowPower?: boolean;
  at: string;
}

/** 他身边的事：手机报的状态、到过哪、换过时区、打开 App、天气、手机日历。 */
export const SURROUNDINGS_MIGRATIONS = defineMigrations("surroundings", [
  {
    id: 0,
    name: "老表登记（原来在构造函数里建）",
    up(sql) {
      sql`CREATE TABLE IF NOT EXISTS device_state (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL, at TEXT NOT NULL)`;
      sql`CREATE TABLE IF NOT EXISTS place_log (at TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL, city TEXT, region TEXT, country TEXT)`;
      sql`CREATE TABLE IF NOT EXISTS timezone_log (at TEXT NOT NULL, from_tz TEXT NOT NULL, to_tz TEXT NOT NULL)`;
      sql`CREATE TABLE IF NOT EXISTS app_open (at TEXT NOT NULL)`;
      sql`CREATE TABLE IF NOT EXISTS weather (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL)`;
      sql`CREATE TABLE IF NOT EXISTS phone_calendar (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL, at TEXT NOT NULL)`;
    },
  },
]);

export class SurroundingsStore {
  #sql: Sql;

  /** 表由 SURROUNDINGS_MIGRATIONS 建。 */
  constructor(sql: Sql) {
    this.#sql = sql;
  }

  /** App 连上或回到前台交的一份：此刻的状态整份换掉，位置有就记一笔。 */
  saveContext(message: DeviceContextMessage, now: Date) {
    const state: DeviceState = {
      at: now.toISOString(),
      ...(message.battery !== undefined ? { battery: message.battery } : {}),
      ...(message.charging !== undefined ? { charging: message.charging } : {}),
      ...(message.lowPower !== undefined ? { lowPower: message.lowPower } : {}),
    };
    this.#sql`INSERT INTO device_state (id, data, at) VALUES (1, ${JSON.stringify(state)}, ${state.at}) ON CONFLICT(id) DO UPDATE SET data = excluded.data, at = excluded.at`;
    if (message.place) this.savePlace(message.place, now);
    if (message.calendar) this.#sql`INSERT INTO phone_calendar (id, data, at) VALUES (1, ${JSON.stringify(message.calendar)}, ${now.toISOString()}) ON CONFLICT(id) DO UPDATE SET data = excluded.data, at = excluded.at`;
  }

  /** 手机日历里还没过去的事，早的在前。三天没交过新的就不算数了（他可能关了权限）。 */
  calendar(now: Date): DeviceCalendarEvent[] {
    const row = this.#sql<{ data: string; at: string }>`SELECT data, at FROM phone_calendar WHERE id = 1`[0];
    if (!row || now.getTime() - Date.parse(row.at) > PLACE_STALE_MS) return [];
    return (JSON.parse(row.data) as DeviceCalendarEvent[])
      .filter((event) => Date.parse(event.end) > now.getTime())
      .sort((a, b) => a.start.localeCompare(b.start));
  }

  /** 记一次位置：和上一次是同一个地方（同一个城市、或者坐标没变）就只更新时间，换了地方才新起一行。 */
  savePlace(place: DevicePlace, now: Date) {
    const latest = this.latestPlace();
    const same = latest && (place.city && latest.city ? place.city === latest.city && place.country === latest.country : latest.lat === place.lat && latest.lon === place.lon);
    if (latest && same) {
      this.#sql`UPDATE place_log SET at = ${place.at}, lat = ${place.lat}, lon = ${place.lon} WHERE rowid = (SELECT rowid FROM place_log ORDER BY at DESC LIMIT 1)`;
    } else {
      this.#sql`INSERT INTO place_log (at, lat, lon, city, region, country) VALUES (${place.at}, ${place.lat}, ${place.lon}, ${place.city ?? null}, ${place.region ?? null}, ${place.country ?? null})`;
    }
    this.#prune(now);
  }

  latestPlace(): DevicePlace | undefined {
    return this.places(1)[0];
  }

  /** 最近换过的地方，新的在前；每一行是他到了那里以后最后一次报的位置。 */
  places(limit: number): DevicePlace[] {
    return this.#sql<{ at: string; lat: number; lon: number; city: string | null; region: string | null; country: string | null }>`SELECT at, lat, lon, city, region, country FROM place_log ORDER BY at DESC LIMIT ${limit}`.map((row) => ({
      at: row.at,
      lat: row.lat,
      lon: row.lon,
      ...(row.city ? { city: row.city } : {}),
      ...(row.region ? { region: row.region } : {}),
      ...(row.country ? { country: row.country } : {}),
    }));
  }

  /** hello 里的时区和上次不一样：多半是出门了（也可能只是手机设置改了），记一笔。 */
  noteTimezone(previous: string | undefined, next: string, now: Date) {
    if (!previous || previous === next) return;
    this.#sql`INSERT INTO timezone_log (at, from_tz, to_tz) VALUES (${now.toISOString()}, ${previous}, ${next})`;
    this.#prune(now);
  }

  timezoneChanges(since: Date): { at: string; from: string; to: string }[] {
    return this.#sql<{ at: string; from_tz: string; to_tz: string }>`SELECT at, from_tz, to_tz FROM timezone_log WHERE at >= ${since.toISOString()} ORDER BY at DESC LIMIT 5`.map((row) => ({ at: row.at, from: row.from_tz, to: row.to_tz }));
  }

  /** 他打开了 App。十分钟内又打开的算同一次。 */
  noteOpen(now: Date) {
    const last = this.#sql<{ at: string }>`SELECT at FROM app_open ORDER BY at DESC LIMIT 1`[0];
    if (last && now.getTime() - Date.parse(last.at) < OPEN_MERGE_MS) return;
    this.#sql`INSERT INTO app_open (at) VALUES (${now.toISOString()})`;
    this.#prune(now);
  }

  opens(since: Date): Date[] {
    return this.#sql<{ at: string }>`SELECT at FROM app_open WHERE at >= ${since.toISOString()}`.map((row) => new Date(row.at));
  }

  deviceState(now: Date): DeviceState | undefined {
    const row = this.#sql<{ data: string; at: string }>`SELECT data, at FROM device_state WHERE id = 1`[0];
    if (!row || now.getTime() - Date.parse(row.at) > DEVICE_FRESH_MS) return undefined;
    return JSON.parse(row.data) as DeviceState;
  }

  weather(): Weather | undefined {
    const row = this.#sql<{ data: string }>`SELECT data FROM weather WHERE id = 1`[0];
    return row ? (JSON.parse(row.data) as Weather) : undefined;
  }

  /** 有新近的位置、天气旧了或者换了地方，就重新查一次。查不到不报错，下次再查。 */
  async refreshWeather(now: Date, timezone: string, fetcher: typeof fetch = fetch): Promise<void> {
    const place = this.latestPlace();
    if (!place || now.getTime() - Date.parse(place.at) > PLACE_STALE_MS) return;
    const cached = this.weather();
    if (cached && cached.lat === place.lat && cached.lon === place.lon && now.getTime() - Date.parse(cached.fetchedAt) < WEATHER_FRESH_MS) return;
    try {
      const days = await fetchWeather(place.lat, place.lon, timezone, now, fetcher);
      if (!days.length) return;
      const weather: Weather = { lat: place.lat, lon: place.lon, fetchedAt: now.toISOString(), days };
      this.#sql`INSERT INTO weather (id, data) VALUES (1, ${JSON.stringify(weather)}) ON CONFLICT(id) DO UPDATE SET data = excluded.data`;
    } catch (error) {
      log.warn("surroundings.weather_failed", {}, error);
    }
  }

  #prune(now: Date) {
    const cutoff = new Date(now.getTime() - KEEP_DAYS * DAY_MS).toISOString();
    this.#sql`DELETE FROM place_log WHERE at < ${cutoff}`;
    this.#sql`DELETE FROM timezone_log WHERE at < ${cutoff}`;
    this.#sql`DELETE FROM app_open WHERE at < ${cutoff}`;
  }
}

/** 手机交上来的日历：不是数组返回 undefined（没给权限就不带）；单件不对的丢掉，最多 40 件。 */
export function parseCalendar(value: unknown): DeviceCalendarEvent[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const events: DeviceCalendarEvent[] = [];
  for (const raw of value.slice(0, 40)) {
    if (typeof raw !== "object" || raw === null) continue;
    const { title, start, end, allDay, location } = raw as Record<string, unknown>;
    if (typeof title !== "string" || !title.trim() || typeof start !== "string" || typeof end !== "string" || typeof allDay !== "boolean") continue;
    if (Number.isNaN(Date.parse(start)) || Number.isNaN(Date.parse(end)) || Date.parse(end) < Date.parse(start)) continue;
    const place = typeof location === "string" && location.trim() ? location.trim().slice(0, 80) : undefined;
    events.push({ title: title.trim().slice(0, 80), start: new Date(start).toISOString(), end: new Date(end).toISOString(), allDay, ...(place ? { location: place } : {}) });
  }
  return events;
}

// MARK: 天气（MET Norway，可商用，CC BY 4.0，要求带上能联系到我们的 User-Agent）

const MET_URL = "https://api.met.no/weatherapi/locationforecast/2.0/compact";
const MET_USER_AGENT = "Sofy/1.0 (+https://example.com)";

interface MetSeries {
  time: string;
  data: {
    instant: { details: { air_temperature?: number } };
    next_1_hours?: { summary?: { symbol_code?: string }; details?: { precipitation_amount?: number } };
    next_6_hours?: { summary?: { symbol_code?: string }; details?: { precipitation_amount?: number } };
  };
}

/** 白天里哪种天气最值得一提：越靠前越要紧。 */
const SYMBOL_WEIGHT = ["thunder", "heavysnow", "snow", "lightsnow", "sleet", "heavyrain", "rain", "lightrain", "fog", "cloudy", "partlycloudy", "fair", "clearsky"];

function weightOf(symbol: string): number {
  const index = SYMBOL_WEIGHT.findIndex((key) => symbol.includes(key));
  return index === -1 ? SYMBOL_WEIGHT.length : index;
}

/** 把 met.no 的逐小时预报合成今天、明天两天（他的本地日期）。纯函数，测试直接喂样例。 */
export function summarizeForecast(series: MetSeries[], timezone: string, now: Date): WeatherDay[] {
  const today = localDay(now, timezone);
  const tomorrow = localDay(new Date(now.getTime() + DAY_MS), timezone);
  const days = new Map<string, { temps: number[]; rain: number; symbol?: string }>();
  for (const entry of series) {
    const at = new Date(entry.time);
    const local = formatLocalISO(at, timezone);
    const date = local.slice(0, 10);
    if (date !== today && date !== tomorrow) continue;
    if (date === today && at.getTime() < now.getTime() - 3_600_000) continue;
    const day = days.get(date) ?? { temps: [], rain: 0 };
    const temperature = entry.data.instant.details.air_temperature;
    if (typeof temperature === "number") day.temps.push(temperature);
    const hourly = entry.data.next_1_hours;
    const sixHourly = entry.data.next_6_hours;
    // 逐小时的那段用一小时的降水；更远的只有六小时一段，只在整六点加一次，不重复算。
    if (hourly) day.rain += hourly.details?.precipitation_amount ?? 0;
    else if (sixHourly && Number(local.slice(11, 13)) % 6 === 0) day.rain += sixHourly.details?.precipitation_amount ?? 0;
    const hour = Number(local.slice(11, 13));
    const code = (hourly ?? sixHourly)?.summary?.symbol_code?.replace(/_(day|night|polartwilight)$/, "");
    if (code && hour >= 7 && hour <= 21 && (!day.symbol || weightOf(code) < weightOf(day.symbol))) day.symbol = code;
    days.set(date, day);
  }
  return [today, tomorrow].flatMap((date) => {
    const day = days.get(date);
    if (!day || day.temps.length === 0) return [];
    return [{ date, low: Math.round(Math.min(...day.temps)), high: Math.round(Math.max(...day.temps)), rainMm: Math.round(day.rain * 10) / 10, symbol: day.symbol ?? "cloudy" }];
  });
}

export async function fetchWeather(lat: number, lon: number, timezone: string, now: Date, fetcher: typeof fetch = fetch): Promise<WeatherDay[]> {
  const response = await fetcher(`${MET_URL}?lat=${lat}&lon=${lon}`, { headers: { "User-Agent": MET_USER_AGENT, Accept: "application/json" } });
  if (!response.ok) throw new Error(`met.no ${response.status}`);
  const body = (await response.json()) as { properties?: { timeseries?: MetSeries[] } };
  return summarizeForecast(body.properties?.timeseries ?? [], timezone, now);
}

const SYMBOL_TEXT: [string, string][] = [
  ["thunder", "雷雨"],
  ["heavysnow", "大雪"],
  ["lightsnow", "小雪"],
  ["snowshowers", "阵雪"],
  ["snow", "雪"],
  ["sleet", "雨夹雪"],
  ["heavyrain", "大雨"],
  ["lightrainshowers", "零星阵雨"],
  ["rainshowers", "阵雨"],
  ["lightrain", "小雨"],
  ["rain", "雨"],
  ["fog", "雾"],
  ["partlycloudy", "多云"],
  ["cloudy", "阴"],
  ["fair", "晴，有点云"],
  ["clearsky", "晴"],
];

function symbolText(symbol: string): string {
  return SYMBOL_TEXT.find(([key]) => symbol.includes(key))?.[1] ?? symbol;
}

function describeDay(day: WeatherDay, label: string): string {
  const rain = day.rainMm >= 0.5 ? `，降水约 ${day.rainMm} 毫米` : "";
  return `${label}${symbolText(day.symbol)}，${day.low === day.high ? day.low : `${day.low}–${day.high}`}°C${rain}`;
}

function placeName(place: DevicePlace): string {
  const name = [place.city, place.region && place.region !== place.city ? place.region : undefined].filter(Boolean).join("，");
  return `${name || `北纬 ${place.lat}、东经 ${place.lon} 附近`}${place.country ? `（${place.country}）` : ""}`;
}

function describeEvent(event: DeviceCalendarEvent, timezone: string): string {
  const day = formatLocalISO(new Date(event.start), timezone).slice(5, 10);
  const time = event.allDay ? `${day} 全天` : `${when(event.start, timezone)}–${formatLocalISO(new Date(event.end), timezone).slice(11, 16)}`;
  return `${time} ${event.title}${event.location ? `（${event.location}）` : ""}`;
}

function when(iso: string, timezone: string): string {
  return formatLocalISO(new Date(iso), timezone).slice(5, 16).replace("T", " ");
}

/**
 * 给计划和回话看的几行：他在哪、那里今明两天的天气、这两周换过的地方和时区、手机快没电了。
 * 什么都不知道就是空串。for 是给谁看：回话只要他此刻在哪和天气，不用看出行的来龙去脉和电量。
 */
export function describeSurroundings(store: SurroundingsStore, now: Date, timezone: string, options: { for: "plan" | "chat" } = { for: "plan" }): string {
  const lines: string[] = [];
  const places = store.places(6);
  const place = places[0];
  if (place) {
    const stale = now.getTime() - Date.parse(place.at) > PLACE_STALE_MS;
    lines.push(stale ? `上次知道他在 ${placeName(place)}，那是 ${when(place.at, timezone)} 的事，之后不知道。` : `他在 ${placeName(place)}（手机 ${when(place.at, timezone)} 报的大致位置，只到城市）。`);
    const weather = store.weather();
    if (!stale && weather && weather.lat === place.lat && weather.lon === place.lon) {
      const today = localDay(now, timezone);
      const days = weather.days.map((day) => describeDay(day, day.date === today ? "今天" : "明天"));
      if (days.length) lines.push(`那里的天气（MET Norway ${when(weather.fetchedAt, timezone)} 的预报）：${days.join("；")}。`);
    }
  }
  const events = store.calendar(now).filter((event) => options.for === "plan" || Date.parse(event.start) - now.getTime() < 2 * DAY_MS);
  if (events.length) {
    const label = options.for === "plan" ? "他手机日历里接下来的事（他自己的安排，你写进去的也在里面）" : "他手机日历里这两天的事";
    lines.push(`${label}：\n${events.slice(0, options.for === "plan" ? 20 : 8).map((event) => `- ${describeEvent(event, timezone)}`).join("\n")}`);
  }
  if (options.for === "chat") return lines.join("\n");

  const since = new Date(now.getTime() - 14 * DAY_MS);
  const moves = places.filter((entry) => Date.parse(entry.at) >= since.getTime());
  if (moves.length > 1) lines.push(`这两周去过的地方（新的在前，时间是最后一次在那里）：${moves.map((entry) => `${placeName(entry)} ${when(entry.at, timezone)}`).join("；")}。`);
  const zones = store.timezoneChanges(since);
  if (zones.length) lines.push(`手机时区换过：${zones.map((entry) => `${when(entry.at, timezone)} 从 ${entry.from} 换到 ${entry.to}`).join("；")}（多半是出门了，也可能只是改了设置）。`);
  const device = store.deviceState(now);
  if (device && ((device.battery !== undefined && device.battery <= 0.2 && !device.charging) || device.lowPower)) {
    const battery = device.battery !== undefined ? `电量 ${Math.round(device.battery * 100)}%${device.charging ? "，在充电" : "，没在充电"}` : "";
    lines.push(`他 ${when(device.at, timezone)} 打开 App 时手机${[battery, device.lowPower ? "开着低电量模式" : ""].filter(Boolean).join("，")}。`);
  }
  return lines.join("\n");
}
