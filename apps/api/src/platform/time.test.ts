import assert from "node:assert/strict";
import { test } from "node:test";
import { capitalizeFirst, describeAge, formatDay, formatWhen, zonedDateToDate, zonedLocalToDate } from "./time.ts";

test("消息离今天多久，按他那边的日子算", () => {
  const now = new Date("2026-10-26T15:00:00Z"); // 东京 10-27 00:00
  assert.equal(describeAge(new Date("2026-10-26T14:30:00Z"), now, "Asia/Tokyo"), "昨天");
  assert.equal(describeAge(new Date("2026-10-26T14:30:00Z"), now, "UTC"), "今天");
  assert.equal(describeAge(new Date("2026-10-25T10:00:00Z"), now, "Asia/Tokyo"), "2 天前");
  assert.equal(describeAge(new Date("2026-10-20T10:00:00Z"), now, "Asia/Tokyo"), "7 天前");
  assert.equal(describeAge(new Date("2026-09-20T10:00:00Z"), now, "Asia/Tokyo"), "5 周前");
  assert.equal(describeAge(new Date("2026-07-01T16:00:00Z"), now, "Asia/Tokyo"), "4 个月前");
  assert.equal(describeAge(new Date("2025-10-10T00:00:00Z"), now, "Asia/Tokyo"), "1 年前");
  assert.equal(describeAge(new Date("2024-06-16T00:00:00Z"), now, "Asia/Tokyo"), "2 年多前");
  assert.equal(describeAge(new Date("2026-11-02T00:00:00Z"), now, "Asia/Tokyo"), "日期在今天之后");
});

test("不存在的日子返回 null，不顺延到下个月", () => {
  const tz = "Asia/Shanghai";
  assert.equal(zonedLocalToDate("2026-02-30T09:00", tz), null);
  assert.equal(zonedLocalToDate("2026-04-31T08:00", tz), null);
  assert.equal(zonedLocalToDate("2026-02-29T09:00", tz), null);
  assert.equal(zonedDateToDate("2026-02-31", tz), null);
  assert.equal(zonedLocalToDate("2028-02-29T09:00", tz)?.toISOString(), "2028-02-29T01:00:00.000Z");
  assert.equal(zonedLocalToDate("2026-10-29T14:00:30", tz)?.toISOString(), "2026-10-29T06:00:30.000Z");
  assert.equal(zonedDateToDate("2026-10-29", tz)?.toISOString(), "2026-10-28T16:00:00.000Z");
});

test("给人看的时间：简体中文照原来的说法，别的语言照字表和当地的格式；英文、西语小写开头，单独放时句首大写", () => {
  const tz = "Asia/Shanghai";
  const now = zonedLocalToDate("2026-10-28T10:00", tz)!; // 周三
  const at = (local: string) => zonedLocalToDate(local, tz)!;
  assert.equal(formatWhen(at("2026-10-28T20:00"), now, tz, "zh-CN"), "今晚 20:00");
  assert.equal(formatWhen(at("2026-10-29T09:05"), now, tz, "zh-CN"), "明天 09:05");
  assert.equal(formatWhen(at("2026-10-30T09:00"), now, tz, "zh-CN"), "后天 09:00");
  assert.equal(formatWhen(at("2026-11-01T09:00"), now, tz, "zh-CN"), "周日 09:00");
  assert.equal(formatWhen(at("2026-11-07T09:00"), now, tz, "zh-CN"), "11月7日 09:00");
  assert.equal(formatWhen(at("2026-10-30T09:00"), now, tz, "zh-TW"), "後天 上午9:00");
  assert.equal(formatWhen(at("2026-10-29T09:05"), now, tz, "en-US"), "tomorrow at 9:05 AM");
  // 英文的后天写星期几；日文、韩文的星期几用全称（简写只有一个字）。
  assert.equal(formatWhen(at("2026-10-30T09:00"), now, tz, "en-US"), "Friday at 9:00 AM");
  assert.equal(formatWhen(at("2026-11-01T09:00"), now, tz, "ja-JP"), "日曜日9:00");
  assert.equal(formatWhen(at("2026-11-01T21:00"), now, tz, "ko-KR"), "일요일 오후 9:00");
  assert.equal(formatWhen(at("2026-10-29T09:05"), now, tz, "ja-JP"), "明日9:05");
  assert.equal(capitalizeFirst(formatWhen(at("2026-10-28T13:00"), now, tz, "es-419"), "es-419"), "Hoy, 1:00 p.m.");
  assert.equal(formatDay(at("2026-10-28T00:00"), at("2026-10-28T00:00"), now, tz, "zh-CN"), "今天全天");
  assert.equal(formatDay(at("2026-10-29T00:00"), at("2026-10-29T00:00"), now, tz, "es-419"), "mañana, todo el día");
  assert.equal(formatDay(at("2026-10-30T00:00"), at("2026-10-30T00:00"), now, tz, "zh-TW"), "後天整天");
});
