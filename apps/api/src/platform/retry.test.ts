import assert from "node:assert/strict";
import { test } from "node:test";
import { retryReset } from "./retry.ts";

test("刚发完版 Durable Object 被重置（retryable）重试一次；负载过高、别的错、第二次还错的照抛", async () => {
  const reset = Object.assign(new Error("Durable Object reset because its code was updated."), { retryable: true });
  let calls = 0;
  assert.equal(await retryReset(async () => (++calls === 1 ? Promise.reject(reset) : "ok"), "/admin/rewrite-card"), "ok");
  assert.equal(calls, 2);
  const overloaded = Object.assign(new Error("overloaded"), { retryable: true, overloaded: true });
  await assert.rejects(retryReset(async () => Promise.reject(overloaded), "/x"), /overloaded/);
  calls = 0;
  await assert.rejects(retryReset(async () => (++calls, Promise.reject(new Error("boom"))), "/x"), /boom/);
  assert.equal(calls, 1);
  await assert.rejects(retryReset(async () => Promise.reject(reset), "/x"), /reset/);
});
