import assert from "node:assert/strict";
import { test } from "node:test";
import { parseReport, ReportBook, REPORT_LIMITS, REPORT_MIGRATIONS } from "./reports.ts";
import { migratedSql } from "@sofy/sql/testing";

test("举报：原因要在列表里，前后几句只留最近几条、太长的截断", () => {
  assert.equal(parseReport({ reason: "随便", text: "x" }), null);
  assert.equal(parseReport({ reason: "冒犯", text: "  " }), null);
  const context = Array.from({ length: 10 }, (_, i) => ({ from: i % 2 ? "sofy" : "user", text: "字".repeat(1000) }));
  const report = parseReport({ reason: "冒犯", text: "那条", context: [...context, { from: "bot", text: "不认" }] });
  assert.ok(report);
  assert.equal(report.context.length, REPORT_LIMITS.context);
  assert.equal(report.context[0]!.text.length, REPORT_LIMITS.line);
});

test("删号时只删这个人的举报", () => {
  const book = new ReportBook(migratedSql(REPORT_MIGRATIONS));
  book.record({ user: "a", at: "2026-10-26T06:00:00.000Z", reason: "冒犯", text: "那条", context: [] });
  book.record({ user: "b", at: "2026-10-26T07:00:00.000Z", reason: "冒犯", text: "这条", context: [] });
  book.forget("a");
  assert.deepEqual(book.recent().map((report) => report.user), ["b"]);
});
