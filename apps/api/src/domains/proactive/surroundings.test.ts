import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedSql } from "@sofy/sql/testing";
import { rhythmOf } from "./proactive.ts";
import { describeSurroundings, parseCalendar, parsePlace, summarizeForecast, SurroundingsStore, SURROUNDINGS_MIGRATIONS } from "./surroundings.ts";

const TZ = "Asia/Tokyo";
const now = new Date("2026-10-26T03:00:00Z"); // 东京 12:00

function hourly(iso: string, temperature: number, symbol: string, rain = 0) {
  return { time: iso, data: { instant: { details: { air_temperature: temperature } }, next_1_hours: { summary: { symbol_code: symbol }, details: { precipitation_amount: rain } } } };
}

test("坐标不管手机截没截，存之前都截到 0.1 度；格式不对的不要", () => {
  assert.deepEqual(parsePlace({ lat: 35.68123, lon: 139.76712, city: "千代田区", country: "jp", at: "2026-10-26T02:58:00Z" }), {
    lat: 35.7, lon: 139.8, city: "千代田区", country: "JP", at: "2026-10-26T02:58:00.000Z",
  });
  assert.equal(parsePlace({ lat: 120, lon: 0, at: "2026-10-26T02:58:00Z" }), undefined);
  assert.equal(parsePlace({ lat: 35, lon: 139 }), undefined);
});

test("逐小时预报合成今天、明天：最高最低、降水、白天最值得一提的天气", () => {
  const days = summarizeForecast([
    hourly("2026-10-26T01:30:00Z", 30, "clearsky_day"), // 一小时以前的不算
    hourly("2026-10-26T03:00:00Z", 19, "partlycloudy_day"),
    hourly("2026-10-26T06:00:00Z", 21, "lightrain", 0.4),
    hourly("2026-10-26T13:00:00Z", 14, "heavyrain", 3), // 东京 22:00，夜里的天气不算进白天，降水算
    hourly("2026-10-27T00:00:00Z", 12, "cloudy"),
    hourly("2026-10-27T05:00:00Z", 16, "fair_day"),
    hourly("2026-10-28T05:00:00Z", 25, "clearsky_day"), // 后天不要
  ], TZ, now);
  assert.deepEqual(days, [
    { date: "2026-10-26", low: 14, high: 21, rainMm: 3.4, symbol: "lightrain" },
    { date: "2026-10-27", low: 12, high: 16, rainMm: 0, symbol: "cloudy" },
  ]);
});

test("计划看得到他在哪、天气、换过的城市和时区、快没电；回话只看在哪和天气", async () => {
  const store = new SurroundingsStore(migratedSql(SURROUNDINGS_MIGRATIONS));
  store.savePlace({ lat: 31.2, lon: 121.5, city: "上海市", country: "CN", at: "2026-10-22T12:00:00Z" }, now);
  store.savePlace({ lat: 31.2, lon: 121.4, city: "上海市", country: "CN", at: "2026-10-24T01:00:00Z" }, now);
  store.noteTimezone("Asia/Shanghai", "Asia/Tokyo", new Date("2026-10-25T10:00:00Z"));
  store.noteTimezone("Asia/Tokyo", "Asia/Tokyo", new Date("2026-10-25T11:00:00Z"));
  store.saveContext({ type: "device_context", battery: 0.12, charging: false, place: { lat: 35.7, lon: 139.8, city: "千代田区", region: "东京都", country: "JP", at: "2026-10-26T02:50:00Z" } }, now);
  const fake = (async () => new Response(JSON.stringify({ properties: { timeseries: [hourly("2026-10-26T04:00:00Z", 18, "rain", 2), hourly("2026-10-27T03:00:00Z", 15, "clearsky_day")] } }))) as typeof fetch;
  await store.refreshWeather(now, TZ, fake);

  const plan = describeSurroundings(store, now, TZ);
  assert.match(plan, /他在 千代田区，东京都（JP）/);
  assert.match(plan, /今天雨，18°C，降水约 2 毫米；明天晴，15°C/);
  assert.match(plan, /去过的地方.*千代田区.*上海市（CN） 10-24 10:00/);
  assert.equal(store.places(5).length, 2, "同一个城市只更新时间，不新起一行");
  assert.match(plan, /10-25 19:00 从 Asia\/Shanghai 换到 Asia\/Tokyo/);
  assert.match(plan, /电量 12%，没在充电/);

  const chat = describeSurroundings(store, now, TZ, { for: "chat" });
  assert.doesNotMatch(chat, /电量|时区|去过/);
  assert.match(chat, /千代田区/);

  // 位置旧了：只说上次在哪，不给天气。
  const later = new Date("2026-10-30T03:00:00Z");
  assert.match(describeSurroundings(store, later, TZ, { for: "chat" }), /^上次知道他在 千代田区.*之后不知道。$/);
});

test("查天气失败不报错，下次再查；缓存期内不重复查", async () => {
  const store = new SurroundingsStore(migratedSql(SURROUNDINGS_MIGRATIONS));
  store.savePlace({ lat: 35.7, lon: 139.8, city: "千代田区", at: now.toISOString() }, now);
  let calls = 0;
  const failing = (async () => { calls++; return new Response("busy", { status: 503 }); }) as typeof fetch;
  await store.refreshWeather(now, TZ, failing);
  assert.equal(store.weather(), undefined);
  const working = (async () => { calls++; return new Response(JSON.stringify({ properties: { timeseries: [hourly("2026-10-26T04:00:00Z", 18, "fair_day")] } })); }) as typeof fetch;
  await store.refreshWeather(now, TZ, working);
  await store.refreshWeather(new Date(now.getTime() + 3_600_000), TZ, working);
  assert.equal(calls, 2);
});

test("打开 App 的时刻算进作息：只在早上看一眼的日子也知道他几点醒", () => {
  const store = new SurroundingsStore(migratedSql(SURROUNDINGS_MIGRATIONS));
  const at = (iso: string) => new Date(`${iso}+09:00`);
  const spoken: Date[] = [];
  for (let day = 18; day <= 25; day++) {
    spoken.push(at(`2026-10-${day}T21:30:00`));
    store.noteOpen(at(`2026-10-${day}T06:40:00`));
    store.noteOpen(at(`2026-10-${day}T06:45:00`)); // 十分钟内算同一次
  }
  assert.equal(store.opens(new Date("2026-10-01T00:00:00Z")).length, 8);
  const withOpens = rhythmOf(spoken, now, TZ, store.opens(new Date("2026-10-01T00:00:00Z")));
  assert.equal(withOpens.wake, "06:45");
  assert.match(withOpens.summary, /天来过/);
  // 只在晚上说话：起床照常人估，不当成他睡到中午。
  assert.equal(rhythmOf(spoken, now, TZ).wake, "07:30");
});

test("手机日历：计划看两周、回话看两天；过去的不要，三天没交新的就不算数", () => {
  const store = new SurroundingsStore(migratedSql(SURROUNDINGS_MIGRATIONS));
  store.saveContext({
    type: "device_context",
    calendar: parseCalendar([
      { title: "已经过去的会", start: "2026-10-26T00:00:00Z", end: "2026-10-26T01:00:00Z", allDay: false },
      { title: "字节二面", start: "2026-10-27T01:00:00Z", end: "2026-10-27T02:00:00Z", allDay: false, location: "线上" },
      { title: "去大阪", start: "2026-11-03T00:00:00Z", end: "2026-11-04T00:00:00Z", allDay: true },
      { title: 42, start: "x" },
    ]),
  }, now);
  const plan = describeSurroundings(store, now, TZ);
  assert.match(plan, /10-27 10:00–11:00 字节二面（线上）/);
  assert.match(plan, /11-03 全天 去大阪/);
  assert.doesNotMatch(plan, /已经过去/);
  const chat = describeSurroundings(store, now, TZ, { for: "chat" });
  assert.match(chat, /字节二面/);
  assert.doesNotMatch(chat, /大阪/);
  assert.equal(store.calendar(new Date("2026-10-30T03:00:00Z")).length, 0);
  assert.equal(parseCalendar("nope"), undefined);
});
