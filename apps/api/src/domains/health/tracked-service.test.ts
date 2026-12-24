import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeContext } from "../kernel/testing.ts";
import { HealthStore } from "./health.ts";
import { TrackedService } from "./tracked-service.ts";

const NOW = new Date("2026-10-26T06:00:00Z");

function tracked() {
  // 到了软上限：重排方块那一步不调模型，只看发了什么。
  const fake = fakeContext({ now: NOW, overSoftCap: true });
  const health = new HealthStore(fake.context.storage);
  return { fake, service: new TrackedService(fake.context, () => health) };
}

test("长期页：改不了的如实交回原因，不发新的一页", () => {
  const { fake, service } = tracked();
  assert.equal(service.edit({ type: "edit_metric", id: "no_such_metric", action: "remove" }), "unknown_metric");
  assert.equal(service.edit({ type: "edit_metric", id: "steps", action: "rename", name: "走路" }), "not_custom");
  assert.equal(fake.record.broadcasts.length, 0);
});

test("长期页：改成了就把新的一页发给开着的 App，重排放到后台", async () => {
  const { fake, service } = tracked();
  assert.equal(service.edit({ type: "edit_metric", id: "steps", action: "alert", below: 3000 }), null);
  assert.equal(fake.record.broadcasts.length, 1);
  assert.equal(fake.record.broadcasts[0]?.type, service.message().type);
  assert.equal(fake.record.background.length, 1);
  await Promise.all(fake.record.background);
});
