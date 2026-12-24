import assert from "node:assert/strict";
import { test } from "node:test";
import { contextDayKey, contextDayStart, parseAnchor } from "./context-day.ts";

const SH = "Asia/Shanghai";
const bj = (local: string) => new Date(`${local}:00+08:00`);

test("一天从他那里凌晨 4 点算起：4 点以前还算前一天", () => {
  assert.equal(contextDayStart(bj("2026-11-05T09:30"), SH).toISOString(), bj("2026-11-05T04:00").toISOString());
  assert.equal(contextDayStart(bj("2026-11-05T04:00"), SH).toISOString(), bj("2026-11-05T04:00").toISOString());
  assert.equal(contextDayStart(bj("2026-11-05T01:30"), SH).toISOString(), bj("2026-11-04T04:00").toISOString());
  assert.equal(contextDayKey(bj("2026-11-05T01:30"), SH), "2026-11-04");
  assert.equal(contextDayKey(bj("2026-11-05T23:59"), SH), "2026-11-05");
});

test("别的时区按他那里的钟点算", () => {
  const ny = "America/New_York";
  // 纽约 11-05 03:00（北京 16:00）还算 11-04。
  assert.equal(contextDayKey(new Date("2026-11-05T08:00:00Z"), ny), "2026-11-04");
  assert.equal(contextDayKey(new Date("2026-11-05T10:00:00Z"), ny), "2026-11-05");
});

test("存的起点读不懂就当没有", () => {
  assert.deepEqual(parseAnchor(JSON.stringify({ day: "2026-11-05", seq: 120 })), { day: "2026-11-05", seq: 120 });
  assert.equal(parseAnchor(undefined), undefined);
  assert.equal(parseAnchor("{"), undefined);
  assert.equal(parseAnchor(JSON.stringify({ day: "2026-11-05" })), undefined);
});
