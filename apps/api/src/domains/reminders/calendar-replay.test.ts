import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeContext } from "../kernel/testing.ts";
import type { DeviceResult } from "../tools/kit.ts";
import { DEVICE_REMOVE_EVENT } from "../tools/calendar.ts";
import { CalendarReplayService } from "./calendar-replay.ts";

const NOW = new Date("2026-11-01T06:00:00Z");

function replay(answer: () => DeviceResult) {
  const fake = fakeContext({ now: NOW });
  const calls: [string, Record<string, unknown>][] = [];
  const service = new CalendarReplayService(fake.context, {
    callDevice: async (tool, input) => (calls.push([tool, input]), answer()),
    shelfCard: () => undefined,
    goal: () => undefined,
    setGoalEvent: () => {},
  });
  return { fake, service, calls };
}

test("日历补写：手机又断了就留着下次再补，做成了就去掉", async () => {
  let result: DeviceResult = { ok: false, error: "offline" };
  const { service, calls } = replay(() => result);
  service.queue.add({ remove: "event-1" }, NOW);
  await service.replay();
  assert.deepEqual(calls, [[DEVICE_REMOVE_EVENT, { eventId: "event-1" }]]);
  assert.equal(service.queue.size, 1);
  result = { ok: true };
  await service.replay();
  assert.equal(service.queue.size, 0);
});

test("日历补写：没有在等的就不找手机；过了期限的删除不再补", async () => {
  const { service, calls, fake } = replay(() => ({ ok: true }));
  await service.replay();
  assert.equal(calls.length, 0);
  service.queue.add({ remove: "event-old" }, new Date("2026-09-01T00:00:00Z"));
  fake.setNow(NOW);
  await service.replay();
  assert.equal(calls.length, 0);
  assert.equal(service.queue.size, 0);
});

test("日历补写：日程卡已经撤了，要写的那条不再写", async () => {
  const { service, calls } = replay(() => ({ ok: true, detail: "event-2" }));
  service.queue.add({ write: { title: "面试", start: "2026-11-02T02:00:00Z", end: "2026-11-02T03:00:00Z" } as never, owner: { kind: "card", key: "interview" } }, NOW);
  await service.replay();
  assert.equal(calls.length, 0);
  assert.equal(service.queue.size, 0);
});
