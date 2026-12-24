import assert from "node:assert/strict";
import { test } from "node:test";
import { DIAGNOSTICS_MIGRATIONS, DiagnosticsBook } from "./diagnostics-book.ts";
import type { DailyMetrics, DiagnosticRecord } from "./diagnostics.ts";
import { migratedSql } from "@sofy/sql/testing";

const record = (over: Partial<DiagnosticRecord>): DiagnosticRecord => ({
  id: crypto.randomUUID(),
  kind: "crash",
  at: "2026-11-05T02:00:00.000Z",
  app: "0.1.0",
  build: "57",
  os: "iPhone OS 26.1",
  device: "iPhone17,1",
  signature: "crash|EXC_BAD_ACCESS（SIGSEGV）|Sofy +0x1a2b3c",
  title: "崩溃 EXC_BAD_ACCESS（SIGSEGV），在 Sofy +0x1a2b3c",
  frames: ["libswiftCore.dylib +0x3c1a8", "Sofy +0x1a2b3c"],
  detail: { signal: 11 },
  ...over,
});

const day = (over: Partial<DailyMetrics>): DailyMetrics => ({ id: crypto.randomUUID(), day: "2026-11-04", app: "0.1.0", build: "57", os: "iPhone OS 26.1", device: "iPhone17,1", launchMs: 800, peakMemoryMB: 200, exitsNormal: 9, exitsAbnormal: 1, exitReasons: { watchdog: 1 }, ...over });
const now = new Date("2026-11-05T03:00:00Z");

test("同一个签名合成一组：几次、几个号、哪几个版本和机型；同一个 id 重交不重记", () => {
  const book = new DiagnosticsBook(migratedSql(DIAGNOSTICS_MIGRATIONS));
  const first = record({ id: "11111111-1111-4111-8111-111111111111" });
  assert.deepEqual(book.record("aaaa", { reports: [first], days: [] }, now), { reports: 1, days: 0 });
  assert.deepEqual(book.record("aaaa", { reports: [first], days: [] }, now), { reports: 0, days: 0 });
  book.record("bbbb", { reports: [record({ build: "58", device: "iPhone16,2", at: "2026-11-05T02:30:00.000Z" }), record({ kind: "hang", signature: "hang||Sofy +0x77", title: "卡顿，在 Sofy +0x77", detail: { durationMs: 3500 } })], days: [] }, now);
  const report = book.report(7, now);
  assert.deepEqual(report.totals, { crash: 2, hang: 1, cpu: 0, disk: 0, launch: 0 });
  const [crash, hang] = report.groups;
  assert.equal(crash!.kind, "crash");
  assert.equal(crash!.count, 2);
  assert.equal(crash!.users, 2);
  assert.deepEqual(crash!.versions, ["0.1.0 (58)", "0.1.0 (57)"]);
  assert.deepEqual(crash!.devices, ["iPhone16,2", "iPhone17,1"]);
  assert.equal(crash!.lastAt, "2026-11-05T02:30:00.000Z");
  assert.deepEqual(crash!.frames, ["libswiftCore.dylib +0x3c1a8", "Sofy +0x1a2b3c"]);
  assert.equal(hang!.detail.durationMs, 3500);
});

test("按版本：崩溃、卡顿几次，每天指标的中位数和退出加起来", () => {
  const book = new DiagnosticsBook(migratedSql(DIAGNOSTICS_MIGRATIONS));
  book.record("aaaa", { reports: [record({})], days: [day({ launchMs: 700 }), day({ launchMs: 900, exitReasons: { watchdog: 2, badAccess: 1 }, exitsAbnormal: 3 })] }, now);
  book.record("bbbb", { reports: [], days: [day({ build: "56", launchMs: 1500, peakMemoryMB: 400 })] }, now);
  const [latest, older] = book.report(7, now).versions;
  assert.equal(latest!.version, "0.1.0 (57)");
  assert.equal(latest!.crashes, 1);
  assert.equal(latest!.deviceDays, 2);
  assert.equal(latest!.launchP50Ms, 900);
  assert.equal(latest!.exitsAbnormal, 4);
  assert.deepEqual(latest!.exitReasons, { watchdog: 3, badAccess: 1 });
  assert.equal(older!.version, "0.1.0 (56)");
  assert.equal(older!.peakMemoryP50MB, 400);
});

test("新签名：推过以后不再算新的；没推（压下了）下次接着算；只看崩溃", () => {
  const book = new DiagnosticsBook(migratedSql(DIAGNOSTICS_MIGRATIONS));
  book.record("aaaa", { reports: [record({}), record({}), record({ kind: "hang", signature: "hang||Sofy +0x77", title: "卡顿" })], days: [] }, now);
  const fresh = book.newSignatures(["crash"]);
  assert.deepEqual(fresh.map((entry) => [entry.title, entry.count, entry.versions]), [["崩溃 EXC_BAD_ACCESS（SIGSEGV），在 Sofy +0x1a2b3c", 2, ["0.1.0 (57)"]]]);
  assert.equal(book.newSignatures(["crash"]).length, 1);
  book.markAlerted(fresh.map((entry) => entry.signature), now);
  assert.equal(book.newSignatures(["crash"]).length, 0);
  // 同一个签名后来又出现：不算新的。
  book.record("bbbb", { reports: [record({})], days: [] }, now);
  assert.equal(book.newSignatures(["crash"]).length, 0);
});

test("删号：这个号交过的诊断和指标都删掉，别人的留着；90 天以前的自己清掉", () => {
  const book = new DiagnosticsBook(migratedSql(DIAGNOSTICS_MIGRATIONS));
  book.record("aaaa", { reports: [record({})], days: [day({})] }, now);
  book.record("bbbb", { reports: [record({})], days: [] }, now);
  book.forget("aaaa");
  const report = book.report(7, now);
  assert.equal(report.groups[0]!.users, 1);
  assert.equal(report.versions[0]!.deviceDays, 0);
  const later = new Date(now.getTime() + 91 * 86_400_000);
  book.record("cccc", { reports: [], days: [] }, later);
  assert.equal(book.report(90, later).totals.crash, 0);
});
