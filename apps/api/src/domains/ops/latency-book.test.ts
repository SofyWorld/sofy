import assert from "node:assert/strict";
import { test } from "node:test";
import { LATENCY_MIGRATIONS, LatencyBook, type LatencySample } from "./latency-book.ts";
import { migratedSql } from "@sofy/sql/testing";

const sample = (over: Partial<LatencySample>): LatencySample => ({ user: "u", trigger: "user", totalMs: 3000, contextMs: 100, rounds: 1, prompt: 12_000, cached: 11_000, reasoning: 50, tools: [], outcome: "spoke", ...over });

test("按天和按版本算首字的中位数，主动开口不算", () => {
  const book = new LatencyBook(migratedSql(LATENCY_MIGRATIONS));
  const day = new Date("2026-10-26T12:00:00Z");
  book.record(sample({ version: "v1", versionAt: "2026-10-26T10:00:00Z", firstTextMs: 1000 }), day);
  book.record(sample({ version: "v1", versionAt: "2026-10-26T10:00:00Z", firstTextMs: 2000 }), day);
  book.record(sample({ version: "v2", versionAt: "2026-10-26T15:00:00Z", firstTextMs: 9000, rounds: 3, tools: ["search_web"] }), new Date("2026-10-26T15:30:00Z"));
  book.record(sample({ version: "v2", trigger: "initiative", firstTextMs: 50_000 }), new Date("2026-10-26T15:30:00Z"));
  const report = book.report(7, new Date("2026-10-26T15:45:00Z"));
  assert.equal(report.days.length, 1);
  assert.equal(report.days[0]!.n, 3);
  assert.equal(report.days[0]!.firstP50, 2000);
  assert.deepEqual(report.versions.map((version) => [version.version, version.n, version.firstP50, version.searchShare]), [["v2", 1, 9000, 1], ["v1", 2, 2000, 0]]);
  assert.equal(report.slowest[0]!.firstTextMs, 9000);
  assert.equal(report.days[0]!.slowShare, 0.33);
});

test("删号时只删这个人的回话耗时", () => {
  const book = new LatencyBook(migratedSql(LATENCY_MIGRATIONS));
  const day = new Date("2026-10-26T12:00:00Z");
  book.record(sample({ user: "a", firstTextMs: 1000 }), day);
  book.record(sample({ user: "b", firstTextMs: 2000 }), day);
  book.forget("a");
  assert.deepEqual(book.report(7, day).slowest.map((row) => row.user), ["b"]);
});

test("最近一段时间（告警用）：只算他说话的那些轮，失败几轮、说出话的首字 90 分位", () => {
  const book = new LatencyBook(migratedSql(LATENCY_MIGRATIONS));
  const at = new Date("2026-11-05T10:00:00Z");
  book.record(sample({ firstTextMs: 2000 }), at);
  book.record(sample({ firstTextMs: 9000 }), at);
  book.record(sample({ outcome: "failed" }), at);
  book.record(sample({ trigger: "initiative", outcome: "failed" }), at);
  book.record(sample({ firstTextMs: 1000 }), new Date("2026-11-05T08:00:00Z"));
  assert.deepEqual(book.window(new Date("2026-11-05T09:00:00Z")), { n: 3, failed: 1, spoke: 2, firstP90: 9000 });
});
