import assert from "node:assert/strict";
import { test } from "node:test";
import { FLAG_SNAPSHOT_TTL_MS, type FlagSnapshot } from "../../platform/flags.ts";
import { fakeContext } from "../kernel/testing.ts";
import { FlagService } from "./flags.ts";

const NOW = new Date("2026-10-26T06:00:00Z");

test("开关：同时要刷新只取一次；取到以前和取不到时照旧用手上的", async () => {
  const fake = fakeContext({ now: NOW });
  let fetches = 0;
  let snapshot: FlagSnapshot | Error = { rules: [], overrides: { proactive: false } };
  const flags = new FlagService(fake.context, async () => {
    fetches += 1;
    if (snapshot instanceof Error) throw snapshot;
    return snapshot;
  });
  await Promise.all([flags.refresh(), flags.refresh()]);
  assert.equal(fetches, 1);
  assert.equal(flags.on("proactive"), false);
  snapshot = new Error("ledger down");
  await flags.refresh();
  assert.equal(flags.on("proactive"), false);
});

test("开关：快照过了一分钟，用的时候在后台再取一次", async () => {
  const fake = fakeContext({ now: NOW });
  let fetches = 0;
  const flags = new FlagService(fake.context, async () => (fetches += 1, { rules: [], overrides: {} }));
  await flags.refresh();
  flags.on("proactive");
  assert.equal(fake.record.background.length, 0);
  fake.setNow(new Date(NOW.getTime() + FLAG_SNAPSHOT_TTL_MS + 1));
  flags.on("proactive");
  assert.equal(fake.record.background.length, 1);
  await Promise.all(fake.record.background);
  assert.equal(fetches, 2);
});
