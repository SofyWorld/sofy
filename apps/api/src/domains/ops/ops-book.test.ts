import assert from "node:assert/strict";
import { test } from "node:test";
import { ModelRequestError, ModelUnavailableError } from "../../platform/llm.ts";
import { checkOps, MODEL_ERROR_MIGRATIONS, ModelErrorBook, modelErrorReason, OPS_THRESHOLDS, type OpsInput } from "./ops-book.ts";
import { SPEND_MIGRATIONS, SpendBook } from "../billing/spend-book.ts";
import { migratedSql } from "@sofy/sql/testing";

test("模型出错按原因分：超时、忙、服务商错、余额、密钥、内容不对、联系不上", () => {
  assert.equal(modelErrorReason(new ModelRequestError(504, "")), "timeout");
  assert.equal(modelErrorReason(new ModelRequestError(429, "")), "busy");
  assert.equal(modelErrorReason(new ModelRequestError(503, "")), "busy");
  assert.equal(modelErrorReason(new ModelRequestError(500, "")), "server");
  assert.equal(modelErrorReason(new ModelRequestError(200, "")), "bad_output");
  assert.equal(modelErrorReason(new ModelRequestError(0, "连不上")), "network");
  assert.equal(modelErrorReason(new ModelRequestError(418, "")), "http_418");
  assert.equal(modelErrorReason(new ModelUnavailableError("没配")), "unavailable");
  assert.equal(modelErrorReason(new TypeError("x")), "other");
});

test("模型出错的账：按小时、种类、原因合一行；since 从整点算；看板按原因、种类、小时", () => {
  const book = new ModelErrorBook(migratedSql(MODEL_ERROR_MIGRATIONS));
  const at = new Date("2026-11-05T10:20:00Z");
  book.record("reply", "timeout", at);
  book.record("reply", "timeout", at);
  book.record("plan", "server", new Date("2026-11-05T09:50:00Z"));
  assert.deepEqual(book.since(new Date("2026-11-05T10:05:00Z")), { total: 2, byReason: { timeout: 2 } });
  assert.deepEqual(book.since(new Date("2026-11-05T09:30:00Z")), { total: 3, byReason: { timeout: 2, server: 1 } });
  const report = book.report(1, at);
  assert.equal(report.total, 3);
  assert.deepEqual(report.byReason, [{ reason: "timeout", count: 2 }, { reason: "server", count: 1 }]);
  assert.deepEqual(report.byKind, [{ kind: "reply", count: 2 }, { kind: "plan", count: 1 }]);
});

const quiet: OpsInput = { replies: { n: 20, failed: 0, spoke: 20, firstP90: 4000 }, model: { calls: 200, errors: 0, byReason: {} }, newCrashes: [] };

test("都正常：不推", () => {
  assert.deepEqual(checkOps(quiet), []);
});

test("回话失败、首字太慢、模型错误率高、新崩溃：各推一条；人少、错得少的不推", () => {
  const alerts = checkOps({
    replies: { n: 10, failed: 3, spoke: 7, firstP90: 21_000 },
    model: { calls: 40, errors: 10, byReason: { timeout: 7, server: 3 } },
    newCrashes: [{ title: "崩溃 EXC_BAD_ACCESS（SIGSEGV），在 Sofy +0x1a2b3c", count: 2, versions: ["0.1.0 (57)"] }],
  });
  assert.deepEqual(
    alerts.map((alert) => alert.key),
    ["ops:reply-failed", "ops:first-p90", "ops:model-errors", "ops:new-crash"],
  );
  assert.match(alerts[0]!.message, /3\/10 轮（30%）/);
  assert.match(alerts[1]!.message, /21\.0 秒/);
  assert.match(alerts[2]!.message, /10 次，占 20%，最多的是超时（7 次）/);
  assert.match(alerts[3]!.message, /新的崩溃：崩溃 EXC_BAD_ACCESS（SIGSEGV），在 Sofy \+0x1a2b3c（0\.1\.0 \(57\)，2 次）/);
  assert.deepEqual(checkOps({ ...quiet, replies: { n: 3, failed: 3, spoke: 3, firstP90: 60_000 } }), [], "人少的时候一两轮不算事");
  assert.deepEqual(checkOps({ ...quiet, model: { calls: 1000, errors: OPS_THRESHOLDS.minModelErrors + 1, byReason: {} } }), [], "错误率不到一成");
});

test("几种新崩溃合成一条", () => {
  const [alert] = checkOps({ ...quiet, newCrashes: [{ title: "a", count: 1, versions: [] }, { title: "b", count: 5, versions: [] }] });
  assert.equal(alert!.message, "2 种新的崩溃，最多的是：b（5 次），去看 /admin/spend");
});

test("同一件事一小时只推一次，过了一小时再推；记在提醒表里", () => {
  const book = new SpendBook(migratedSql(SPEND_MIGRATIONS));
  const at = new Date("2026-11-05T10:00:00Z");
  assert.equal(book.raiseEvery("ops:reply-failed", "第一次", 3_600_000, at), true);
  assert.equal(book.raiseEvery("ops:reply-failed", "半小时后", 3_600_000, new Date(at.getTime() + 1_800_000)), false);
  assert.equal(book.raiseEvery("ops:first-p90", "别的事", 3_600_000, new Date(at.getTime() + 1_800_000)), true);
  assert.equal(book.raiseEvery("ops:reply-failed", "一小时后", 3_600_000, new Date(at.getTime() + 3_600_000)), true);
});
