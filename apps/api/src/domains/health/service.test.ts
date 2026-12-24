import assert from "node:assert/strict";
import { test } from "node:test";
import { HEALTH_MIGRATIONS, parseIngestBatch } from "./health.ts";
import { TRACKED_MIGRATIONS } from "./tracked.ts";
import { CUSTOM_METRIC_MIGRATIONS } from "./custom-metrics.ts";
import { memoryStorage } from "../../platform/testing.ts";
import { type AgentEvents, type Clock } from "../kernel/context.ts";
import { EventBus } from "../kernel/events.ts";
import { HealthService } from "./service.ts";

const USER = "00000001-0000-4000-8000-000000000001";
const at = new Date("2026-10-25T04:00:00Z");

function service(clock: Clock = { now: () => at }) {
  const events = new EventBus<AgentEvents>();
  const heard: [keyof AgentEvents, unknown][] = [];
  events.on("health.devices_changed", (payload) => void heard.push(["health.devices_changed", payload]));
  events.on("health.ingested", (payload) => void heard.push(["health.ingested", payload]));
  return { health: new HealthService({ storage: memoryStorage(HEALTH_MIGRATIONS, TRACKED_MIGRATIONS, CUSTOM_METRIC_MIGRATIONS), clock, timezone: () => "Asia/Shanghai", events }), heard };
}

test("令牌发了、作废了都发 health.devices_changed；没作废成的不发", async () => {
  const { health, heard } = service();
  const watch = await health.createToken(USER, "手表");
  const ring = await health.createToken(USER, "戒指");
  assert.ok(watch && ring);
  assert.equal(health.status().tokens.length, 2);
  assert.ok(health.revokeToken(watch.view.id));
  assert.equal(health.revokeToken(watch.view.id), false);
  assert.ok(await health.revokeByToken(ring.token));
  assert.equal(health.revokeAll(), 0);
  assert.deepEqual(heard.map(([name]) => name), ["health.devices_changed", "health.devices_changed", "health.devices_changed", "health.devices_changed"]);
});

test("收一批：令牌不对不收；收下了发 health.ingested（带上有没有睡眠），等听的做完再返回；一条没收下的不发", async () => {
  const { health, heard } = service();
  const created = await health.createToken(USER, "手表");
  assert.ok(created);
  heard.length = 0;
  const sleep = parseIngestBatch({ source: "wearos", samples: [{ type: "sleep_session", start: "2026-10-24T15:30:00Z", end: "2026-10-24T22:40:00Z" }] }, at);
  assert.equal(await health.ingest("sfh_wrong", sleep.batch, sleep.rejected), null);
  const result = await health.ingest(created.token, sleep.batch, sleep.rejected);
  assert.equal(result?.accepted, 1);
  assert.deepEqual(heard, [["health.ingested", { at, sleep: true }]]);
  const nothing = parseIngestBatch({ source: "wearos", samples: [] }, at);
  assert.equal((await health.ingest(created.token, nothing.batch, nothing.rejected))?.accepted, 0);
  assert.equal(heard.length, 1);
});

test("作息的原料一小时算一次，收下新数据就重算", async () => {
  let now = at;
  const { health } = service({ now: () => now });
  const created = await health.createToken(USER, "手表");
  assert.ok(created);
  const first = health.rhythm(now);
  assert.deepEqual(first.nights, []);
  const sleep = parseIngestBatch({ source: "wearos", samples: [{ type: "sleep_session", start: "2026-10-24T15:30:00Z", end: "2026-10-24T22:40:00Z" }] }, at);
  // 没过一小时、也没收新数据：还是上次算的那份。
  assert.equal(health.rhythm(new Date(at.getTime() + 60_000)), first);
  now = new Date(at.getTime() + 120_000);
  await health.ingest(created.token, sleep.batch, sleep.rejected);
  assert.notEqual(health.rhythm(now), first);
  assert.equal(health.rhythm(now).nights?.length, 1);
});
