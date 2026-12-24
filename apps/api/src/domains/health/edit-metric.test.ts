import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryStorage } from "../../platform/testing.ts";
import { CUSTOM_METRIC_MIGRATIONS } from "./custom-metrics.ts";
import { editMetric } from "./edit-metric.ts";
import { HealthStore, HEALTH_MIGRATIONS } from "./health.ts";
import { TrackedStore, TRACKED_MIGRATIONS } from "./tracked.ts";

const now = new Date("2026-11-05T04:00:00Z");
const today = "2026-11-05";

function stores() {
  const sql = memoryStorage(HEALTH_MIGRATIONS, TRACKED_MIGRATIONS, CUSTOM_METRIC_MIGRATIONS);
  const health = new HealthStore(sql);
  const tracked = new TrackedStore(sql);
  tracked.custom.put({ id: "c_spending", name: "记账", unit: "元", kind: "total", better: "down", target: null, split: true, tone: "life", object: null, createdAt: "2026-11-05T00:00:00Z" });
  tracked.add(health, today, "c_spending");
  return { health, tracked };
}

const shown = (s: ReturnType<typeof stores>): string[] => s.tracked.message(s.health, now, "Asia/Shanghai", "zh-Hans").metrics.map((metric) => `${metric.id}:${metric.title}`);

test("长期页上改数：他报的数能改名；手表的数改不了名，不认识的 id 不收", () => {
  const s = stores();
  assert.equal(editMetric(s.tracked, s.health, today, { id: "c_spending", action: "rename", name: "花销" }), null);
  assert.ok(shown(s).includes("c_spending:花销"));
  assert.equal(editMetric(s.tracked, s.health, today, { id: "sleep", action: "rename", name: "觉" }), "not_custom");
  assert.equal(editMetric(s.tracked, s.health, today, { id: "c_nothing", action: "remove" }), "unknown_metric");
});

test("长期页上改数：换个看法记下他的话，不看了就从长期里拿掉", () => {
  const s = stores();
  assert.equal(editMetric(s.tracked, s.health, today, { id: "c_spending", action: "style", request: "按名目看" }), null);
  assert.equal(editMetric(s.tracked, s.health, today, { id: "c_spending", action: "remove" }), null);
  assert.ok(!shown(s).some((entry) => entry.startsWith("c_spending")));
  assert.equal(editMetric(s.tracked, s.health, today, { id: "c_spending", action: "remove" }), "not_tracked");
});
