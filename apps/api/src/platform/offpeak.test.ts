import assert from "node:assert/strict";
import { test } from "node:test";
import { BEAT_OFFPEAK, EDITION_OFFPEAK, NIGHTLY_OFFPEAK, offPeakStart, peakOverlap } from "./offpeak.ts";

const MIN = 60_000;
// 是周五，北京时间 = UTC + 8。
const beijing = (clock: string, day = "2026-10-30") => new Date(`${day}T${clock}:00+08:00`);
const early = new Date("2026-10-29T00:00:00Z");

test("北京工作日 9–12、14–18 是高峰，午休、傍晚以后、周末不是", () => {
  assert.ok(peakOverlap(beijing("10:00"), MIN));
  assert.ok(peakOverlap(beijing("08:50"), 20 * MIN), "跑进 9 点也算碰到");
  assert.equal(peakOverlap(beijing("08:16"), 20 * MIN), undefined);
  assert.equal(peakOverlap(beijing("12:30"), 60 * MIN), undefined);
  assert.equal(peakOverlap(beijing("18:00"), 60 * MIN), undefined);
  assert.equal(peakOverlap(beijing("10:00", "2026-10-31"), MIN), undefined, "周六");
});

test("早上那期落在高峰：提前到 9 点前刚好编完，太远就不挪", () => {
  const options = { ...EDITION_OFFPEAK.morning, runMs: EDITION_OFFPEAK.runMs, notBefore: early };
  assert.deepEqual(offPeakStart(beijing("08:15"), options), beijing("08:15"), "默认 08:15 本来就是半价");
  assert.deepEqual(offPeakStart(beijing("10:30"), options), beijing("08:40"));
  assert.deepEqual(offPeakStart(beijing("08:50"), options), beijing("08:40"));
  // 欧洲早上 08:15（北京 15:15）：提前到北京 13:40。
  assert.deepEqual(offPeakStart(beijing("15:15"), options), beijing("13:40"));
  // 提前的那一刻已经过了：照原时间。
  assert.deepEqual(offPeakStart(beijing("10:30"), { ...options, notBefore: beijing("09:00") }), beijing("10:30"));
});

test("晚上那期：挑近的那头，挪不过去就照原时间", () => {
  const options = { ...EDITION_OFFPEAK.evening, runMs: EDITION_OFFPEAK.runMs, notBefore: early };
  // 美东晚上 21:30（北京次日 09:30）：提前到北京 08:40。
  assert.deepEqual(offPeakStart(beijing("09:30"), options), beijing("08:40"));
  // 日本傍晚 18:30（北京 17:30）：推后到北京 18:00。
  assert.deepEqual(offPeakStart(beijing("17:30"), options), beijing("18:00"));
  // 北京 15:00 的晚上那期：前后都太远，照原时间。
  assert.deepEqual(offPeakStart(beijing("15:00"), options), beijing("15:00"));
});

test("午间心跳挪到午休，夜里整理记忆只往后挪", () => {
  assert.deepEqual(offPeakStart(beijing("14:52"), { ...BEAT_OFFPEAK, notBefore: early }), beijing("13:50"));
  assert.deepEqual(offPeakStart(beijing("11:05"), { ...NIGHTLY_OFFPEAK, notBefore: early }), beijing("12:00"));
  assert.deepEqual(offPeakStart(beijing("17:05"), { ...NIGHTLY_OFFPEAK, notBefore: early }), beijing("18:00"));
});
