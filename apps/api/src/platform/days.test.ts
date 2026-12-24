import assert from "node:assert/strict";
import { test } from "node:test";
import { cachedWorkCalendar, comingBreaks, describeComingDays } from "./days.ts";
import { nextOccurrence } from "../domains/skills/repeat.ts";

// 用随包的放假数据（cachedWorkCalendar 不联网），2026 年国务院的通知。
const china = cachedWorkCalendar("CN", [2026]);

test("国庆放假不算工作日，调休上班的周末算", () => {
  assert.equal(china.isWorkday("2026-10-01"), false);
  assert.equal(china.facts("2026-10-01").holiday, "国庆节");
  // 2026 年国庆调休：9 月 20 日（周日）上班。
  const swaps = [...Array(40).keys()].map((offset) => new Date(Date.UTC(2026, 8, 1 + offset)).toISOString().slice(0, 10)).filter((day) => china.facts(day).swapFor === "国庆节");
  assert.ok(swaps.length > 0);
  for (const day of swaps) assert.equal(china.isWorkday(day), true);
});

test("农历和节气", () => {
  const facts = china.facts("2026-11-07");
  assert.equal(facts.term, "立冬");
  assert.equal(facts.lunar, "九月廿九");
  assert.equal(china.facts("2026-09-25").festival, "中秋节");
});

test("每个工作日的技能放假那几天不跑", () => {
  // 9 月 30 日 9 点之后，下一次是假期结束后的第一个工作日。
  const next = nextOccurrence({ every: "weekday", time: "09:00" }, new Date("2026-09-30T02:00:00Z"), "Asia/Shanghai", (day) => china.isWorkday(day));
  assert.ok(next);
  const day = next.toISOString().slice(0, 10);
  assert.ok(day >= "2026-10-08" || day === "2026-10-10", `下一次是 ${day}`);
  assert.equal(china.isWorkday(day), true);
});

test("接下来的假期连上周末，带调休", () => {
  const breaks = comingBreaks(china, "2026-09-15", 30);
  const national = breaks.find((item) => item.name === "国庆节");
  assert.ok(national);
  assert.ok(national.swaps.length > 0);
  assert.match(describeComingDays(china, "2026-09-15", true), /国庆节：10-0\d 到 10-0\d 放假/);
});

test("没有放假数据的地区按周一到周五", () => {
  const nowhere = cachedWorkCalendar(undefined, [2026]);
  assert.equal(nowhere.isWorkday("2026-10-01"), true);
  assert.equal(nowhere.isWorkday("2026-10-03"), false);
});
