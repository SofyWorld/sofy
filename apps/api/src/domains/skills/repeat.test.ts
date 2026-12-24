import assert from "node:assert/strict";
import { test } from "node:test";
import { describeRepeat, nextOccurrence, parseRepeat } from "./repeat.ts";

const TZ = "Asia/Shanghai";
const bj = (local: string) => new Date(`${local}:00+08:00`);
const local = (date: Date | null) => (date ? new Date(date.getTime() + 8 * 3_600_000).toISOString().slice(0, 16) : null);

test("工作日 9 点：周五 9 点以后下一次是下周一，周六周日不动", () => {
  const repeat = parseRepeat({ every: "weekday", time: "9:00" });
  assert.equal(describeRepeat(repeat), "每个工作日 09:00");
  assert.equal(local(nextOccurrence(repeat, bj("2026-10-30T08:59"), TZ)), "2026-10-30T09:00");
  assert.equal(local(nextOccurrence(repeat, bj("2026-10-30T09:00"), TZ)), "2026-11-02T09:00");
  assert.equal(local(nextOccurrence(repeat, bj("2026-10-31T12:00"), TZ)), "2026-11-02T09:00");
});

test("每周一、三；每月 31 号在小月是月底那天", () => {
  const weekly = parseRepeat({ every: "week", days: [3, 1, 3], time: "20:30" });
  assert.equal(describeRepeat(weekly), "每周一、三 20:30");
  assert.equal(local(nextOccurrence(weekly, bj("2026-10-27T10:00"), TZ)), "2026-10-28T20:30");
  const monthly = parseRepeat({ every: "month", date: 31, time: "10:00" });
  assert.equal(describeRepeat(monthly), "每月 31 号 10:00");
  assert.equal(local(nextOccurrence(monthly, bj("2026-11-01T00:00"), TZ)), "2026-11-30T10:00");
  assert.equal(local(nextOccurrence(monthly, bj("2026-12-31T10:00"), TZ)), "2027-01-31T10:00");
});

test("夏令时开始那天（纽约早上 8 点，已经是 -4）9 点照本地钟点算", () => {
  const daily = parseRepeat({ every: "day", time: "09:00" });
  const next = nextOccurrence(daily, new Date("2026-03-08T12:00:00Z"), "America/New_York");
  assert.equal(next?.toISOString(), "2026-03-08T13:00:00.000Z");
});

test("不对的规则说清楚哪里不对", () => {
  assert.throws(() => parseRepeat({ every: "hourly", time: "09:00" }), /every/);
  assert.throws(() => parseRepeat({ every: "week", time: "09:00" }), /days/);
  assert.throws(() => parseRepeat({ every: "day", time: "25:00" }), /HH:mm/);
});
