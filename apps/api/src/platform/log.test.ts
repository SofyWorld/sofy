import assert from "node:assert/strict";
import { test } from "node:test";
import { errorFields, logEntry, userHash } from "./log.ts";
import { ModelRequestError } from "./llm.ts";

test("账号 id 的哈希：同一个人每次一样，换了钥匙就不一样，看不出原来的 id", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  assert.equal(userHash(id, "k1"), userHash(id, "k1"));
  assert.notEqual(userHash(id, "k1"), userHash(id, "k2"));
  assert.notEqual(userHash(id, "k1"), userHash("another", "k1"));
  assert.match(userHash(id, "k1"), /^[0-9a-f]{16}$/);
  assert.ok(!userHash(id, "k1").includes(id.slice(0, 8)));
});

test("一条日志：带事件名和级别，user 换成哈希，长字截短，没给的字段不出现，数组最多 12 个", () => {
  const entry = logEntry("info", "turn", { user: "u-1", ms: 3200, outcome: "spoke", note: "很".repeat(300), skipped: undefined, tools: Array.from({ length: 20 }, (_, index) => `tool${index}`) });
  assert.equal(entry.event, "turn");
  assert.equal(entry.level, "info");
  assert.equal(entry.user, userHash("u-1"));
  assert.equal(entry.ms, 3200);
  assert.equal((entry.note as string).length, 160);
  assert.ok(!("skipped" in entry));
  assert.equal((entry.tools as string[]).length, 12);
});

test("错误只留类名、截短的说明、状态码和栈的前几行", () => {
  const fields = errorFields(new ModelRequestError(503, "Service Unavailable"));
  assert.equal(fields.error, "ModelRequestError");
  assert.equal(fields.status, 503);
  assert.match(String(fields.message), /模型请求失败（503）/);
  assert.ok(String(fields.stack).length <= 400);
  assert.deepEqual(errorFields("坏了"), { error: "string", message: "坏了" });
  const entry = logEntry("error", "reply.failed", { user: "u-2", stage: "reply" }, new TypeError("x is undefined"));
  assert.equal(entry.error, "TypeError");
  assert.equal(entry.stage, "reply");
});
