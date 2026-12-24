import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryStorage } from "../../platform/testing.ts";
import { describeHealth, deviceTokenUser, HealthInputError, healthDay, HealthStore, parseIngestBatch, summarizeSleep, HEALTH_MIGRATIONS } from "./health.ts";

const memorySql = (): SqlStorage => memoryStorage(HEALTH_MIGRATIONS);

const tz = "Asia/Shanghai";
const now = new Date("2026-10-25T04:00:00Z"); // 本地 12:00
const userId = "00000001-0000-4000-8000-000000000001";

test("单位换算，不认识的类型和单位单条拒收，不连累整批", () => {
  const { batch, rejected } = parseIngestBatch(
    {
      source: "WearOS",
      device: "Galaxy Watch7",
      samples: [
        { type: "distance", start: "2026-10-25T01:00:00Z", end: "2026-10-25T02:00:00Z", value: 1.5, unit: "km" },
        { type: "spo2", start: "2026-10-25T01:00:00+08:00", value: 0.97 },
        { type: "skin_temperature", start: 1_761_350_400_000, value: 93.2, unit: "F" },
        { type: "ibi", start: "2026-10-25T01:00:00Z", end: "2026-10-25T01:01:00Z", values: [800, 820, 790] },
        { type: "blood_sugar", start: "2026-10-25T01:00:00Z", value: 5 },
        { type: "steps", start: "2026-10-25T01:00:00", value: 10 },
        { type: "heart_rate", start: "2026-10-25T01:00:00Z", value: 300 },
      ],
    },
    now,
  );
  assert.equal(batch.source, "wearos");
  assert.equal(batch.samples.length, 4);
  assert.equal(batch.samples[0]?.value, 1500);
  assert.equal(batch.samples[1]?.value, 97);
  assert.equal(Math.round(batch.samples[2]?.value ?? 0), 34);
  assert.deepEqual(batch.samples[3]?.values, [800, 820, 790]);
  assert.deepEqual(rejected.map((item) => item.index), [4, 5, 6]);
  assert.throws(() => parseIngestBatch({ source: "", samples: [] }, now), HealthInputError);
});

test("睡眠算醒来那天，别的按开始那天", () => {
  assert.equal(healthDay({ type: "sleep_stage", start: "2026-10-24T15:30:00Z" }, tz), "2026-10-25"); // 本地 23:30
  assert.equal(healthDay({ type: "sleep_stage", start: "2026-10-24T18:00:00Z" }, tz), "2026-10-25"); // 本地 02:00
  assert.equal(healthDay({ type: "steps", start: "2026-10-24T15:30:00Z" }, tz), "2026-10-24");
});

test("有分期按分期算睡着多久，在床上按整段算", () => {
  const sleep = summarizeSleep([
    { type: "sleep_session", start: "2026-10-24T15:00:00Z", end: "2026-10-24T23:00:00Z", stage: null },
    { type: "sleep_stage", start: "2026-10-24T15:00:00Z", end: "2026-10-24T17:00:00Z", stage: "light" },
    { type: "sleep_stage", start: "2026-10-24T17:00:00Z", end: "2026-10-24T18:30:00Z", stage: "deep" },
    { type: "sleep_stage", start: "2026-10-24T18:30:00Z", end: "2026-10-24T19:00:00Z", stage: "awake" },
    { type: "sleep_stage", start: "2026-10-24T19:00:00Z", end: "2026-10-24T23:00:00Z", stage: "rem" },
  ]);
  assert.equal(sleep?.asleep, 450);
  assert.equal(sleep?.deep, 90);
  assert.equal(sleep?.awake, 30);
  assert.equal(sleep?.inBed, 480);
});

test("令牌只认对的，作废了就不认", async () => {
  const store = new HealthStore(memorySql());
  const created = await store.createToken(userId, "手表", now);
  assert.ok(created);
  assert.equal(deviceTokenUser(created.token), userId);
  assert.ok(await store.verifyToken(created.token, now));
  assert.equal(await store.verifyToken(`${created.token.slice(0, -1)}x`, now), null);
  assert.ok(store.isLinked());
  assert.ok(store.revokeToken(created.view.id));
  assert.equal(await store.verifyToken(created.token, now), null);
  assert.ok(!store.isLinked());
});

test("手表拿令牌自己断开：只作废自己那块，再断开一次不认", async () => {
  const store = new HealthStore(memorySql());
  const watch = await store.createToken(userId, "手表", now);
  const other = await store.createToken(userId, "另一块", now);
  assert.ok(watch && other);
  assert.ok(await store.revokeByToken(watch.token));
  assert.equal(await store.verifyToken(watch.token, now), null);
  assert.ok(await store.verifyToken(other.token, now));
  assert.equal(await store.revokeByToken(watch.token), false);
});

test("走动过的小时：一个来源一小时加起来过了门槛才算，分钟级的手表数据也按小时加", () => {
  const store = new HealthStore(memorySql());
  const minutes = Array.from({ length: 30 }, (_, index) => ({ type: "steps", start: `2026-10-24T22:${String(index).padStart(2, "0")}:00Z`, end: `2026-10-24T22:${String(index).padStart(2, "0")}:59Z`, value: 4 }));
  const watch = parseIngestBatch({ source: "wearos", samples: minutes }, now);
  store.ingest(watch.batch, watch.rejected, tz, now);
  const phone = parseIngestBatch({ source: "healthkit", samples: [
    { type: "steps", start: "2026-10-24T19:00:00Z", end: "2026-10-24T20:00:00Z", value: 30 },
    { type: "steps", start: "2026-10-24T23:00:00Z", end: "2026-10-25T00:00:00Z", value: 400 },
  ] }, now);
  store.ingest(phone.batch, phone.rejected, tz, now);
  assert.deepEqual(store.activeHours("steps", new Date("2026-10-24T00:00:00Z"), 80).map((hour) => hour.toISOString()), ["2026-10-24T22:00:00.000Z", "2026-10-24T23:00:00.000Z"]);
});

test("同一段推两次只存一份，按天汇总，两个来源不重复算", () => {
  const store = new HealthStore(memorySql());
  const steps = (source: string, value: number) =>
    parseIngestBatch({ source, samples: [
      { type: "steps", start: "2026-10-25T00:00:00Z", end: "2026-10-25T01:00:00Z", value },
      { type: "steps", start: "2026-10-25T01:00:00Z", end: "2026-10-25T02:00:00Z", value: 1000 },
      { type: "resting_heart_rate", start: "2026-10-25T00:00:00Z", value: 58 },
    ] }, now);
  const first = steps("wearos", 500);
  store.ingest(first.batch, first.rejected, tz, now);
  const again = steps("wearos", 700);
  const result = store.ingest(again.batch, again.rejected, tz, now);
  assert.deepEqual(result.days, ["2026-10-25"]);
  assert.equal(store.status().counts.steps, 2);
  const other = steps("healthkit", 100);
  store.ingest(other.batch, other.rejected, tz, now);
  const [row] = store.daily(["steps"], "2026-10-25", "2026-10-25");
  assert.equal(row?.value, 1700);
  assert.equal(row?.source, "wearos");

  const text = describeHealth(store, "overview", "2026-10-25", 7, now, tz);
  assert.match(text, /步数 1700/);
  assert.match(text, /静息心率 58/);
  assert.equal(store.status().sources.length, 2);
});

test("ibi 两周后清掉，汇总不受影响", () => {
  const store = new HealthStore(memorySql());
  const old = new Date("2026-10-01T00:00:00Z");
  const ibi = parseIngestBatch({ source: "wearos", samples: [{ type: "ibi", start: "2026-10-01T00:00:00Z", end: "2026-10-01T00:01:00Z", values: [900, 910] }] }, old);
  store.ingest(ibi.batch, ibi.rejected, tz, old);
  assert.equal(store.status().counts.ibi, 1);
  const later = parseIngestBatch({ source: "wearos", samples: [{ type: "steps", start: "2026-10-25T00:00:00Z", value: 5 }] }, now);
  store.ingest(later.batch, later.rejected, tz, now);
  assert.equal(store.status().counts.ibi, undefined);
});

test("按设备的钟点分天：推送里的时区优先，其次时间里写的偏移，账号时区垫底", () => {
  assert.equal(healthDay({ type: "steps", start: "2026-10-24T17:00:00.000Z", offsetMinutes: 480 }, "UTC"), "2026-10-25");
  assert.equal(healthDay({ type: "steps", start: "2026-10-24T17:00:00.000Z" }, "UTC", "Asia/Tokyo"), "2026-10-25");
  assert.equal(healthDay({ type: "steps", start: "2026-10-24T17:00:00.000Z" }, "UTC"), "2026-10-24");
  const { batch } = parseIngestBatch({ source: "wearos", timezone: "Asia/Shanghai", samples: [{ type: "steps", start: "2026-10-25T01:00:00+08:00", value: 1 }] }, now);
  assert.equal(batch.timezone, "Asia/Shanghai");
  assert.equal(batch.samples[0]?.offsetMinutes, 480);
});

test("一夜的分期跟着整段睡眠算同一天，下午 5 点睡下也不拆开", () => {
  const store = new HealthStore(memorySql());
  // 本地 17:00 睡到 01:00：按单条的规则第一段会算到前一天。
  const night = parseIngestBatch({ source: "wearos", timezone: tz, samples: [
    { type: "sleep_session", start: "2026-10-24T09:00:00Z", end: "2026-10-24T17:00:00Z" },
    { type: "sleep_stage", start: "2026-10-24T09:00:00Z", end: "2026-10-24T12:00:00Z", stage: "light" },
    { type: "sleep_stage", start: "2026-10-24T12:00:00Z", end: "2026-10-24T17:00:00Z", stage: "deep" },
  ] }, now);
  store.ingest(night.batch, night.rejected, "UTC", now);
  const rows = store.daily(["sleep"], "2026-10-20", "2026-10-26");
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.value, 480);
});

test("睡眠均值带小数时进位到整点，不写成 6h60m", () => {
  const store = new HealthStore(memorySql());
  const nights = parseIngestBatch({ source: "wearos", samples: [
    { type: "sleep_session", start: "2026-10-23T15:00:00Z", end: "2026-10-23T21:59:00Z" }, // 6 小时 59 分
    { type: "sleep_session", start: "2026-10-24T15:00:00Z", end: "2026-10-24T22:00:00Z" }, // 7 小时
  ] }, now);
  store.ingest(nights.batch, nights.rejected, tz, now);
  const text = describeHealth(store, "sleep", "2026-10-25", 7, now, tz);
  assert.match(text, /睡眠 7h00m/);
  assert.doesNotMatch(text, /h60m/);
});
