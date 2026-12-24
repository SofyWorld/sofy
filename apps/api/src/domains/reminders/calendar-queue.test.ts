import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedSql } from "@sofy/sql/testing";
import { CalendarQueue, stillInTime, CALENDAR_QUEUE_MIGRATIONS } from "./calendar-queue.ts";

const timezone = "Asia/Shanghai";
const now = new Date("2026-10-28T06:00:00Z"); // 本地 14:00
const event = (start: string, end: string, allDay = false) => ({ title: "字节二面", start, end, allDay, timezone, added: false });
const interview = event("2026-10-30T07:00:00Z", "2026-10-30T08:00:00Z");

test("手机不在时记下的日历：先记的先补，同一处只留最新的一条，删的按那条日程各记一条", () => {
  const queue = new CalendarQueue(migratedSql(CALENDAR_QUEUE_MIGRATIONS));
  queue.add({ write: interview, owner: { kind: "goal", id: "g1", field: "deadlineEventId" } }, now);
  queue.add({ remove: "EK-1" }, now);
  queue.add({ write: event("2026-10-31T07:00:00Z", "2026-10-31T08:00:00Z"), owner: { kind: "goal", id: "g1", field: "deadlineEventId" } }, now);
  queue.add({ write: interview, owner: { kind: "goal", id: "g1", field: "sessionEventId" } }, now);
  queue.add({ remove: "EK-1" }, now);
  const pending = queue.list();
  assert.equal(queue.size, 3);
  assert.deepEqual(pending.map((entry) => ("remove" in entry.change ? entry.change.remove : `${entry.change.owner.kind}:${entry.change.write.start}`)), [
    "goal:2026-10-31T07:00:00Z",
    "goal:2026-10-30T07:00:00Z",
    "EK-1",
  ]);
  queue.drop(pending[0]!.id);
  assert.equal(queue.size, 2);
});

test("一直没回音的试三次就不再试", () => {
  const queue = new CalendarQueue(migratedSql(CALENDAR_QUEUE_MIGRATIONS));
  queue.add({ write: interview, owner: { kind: "card", key: "event-1" } }, now);
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const [entry] = queue.list();
    assert.ok(entry);
    assert.equal(entry.tries, attempt - 1);
    queue.failed(entry);
  }
  assert.equal(queue.size, 0);
});

test("补之前看时间：有时刻的开始了就不补，全天的那天过完才不补，删的留三十天", () => {
  const entry = (change: Parameters<CalendarQueue["add"]>[0], at = now) => ({ id: 1, change, tries: 0, at: at.toISOString() });
  const owner = { kind: "card" as const, key: "event-1" };
  assert.equal(stillInTime(entry({ write: interview, owner }), now, timezone), true);
  assert.equal(stillInTime(entry({ write: event("2026-10-28T05:30:00Z", "2026-10-28T06:30:00Z"), owner }), now, timezone), false);
  // 今天的全天日程：零点是 10-27T16:00Z，下午照样补。
  assert.equal(stillInTime(entry({ write: event("2026-10-27T16:00:00Z", "2026-10-27T16:00:00Z", true), owner }), now, timezone), true);
  assert.equal(stillInTime(entry({ write: event("2026-10-26T16:00:00Z", "2026-10-26T16:00:00Z", true), owner }), now, timezone), false);
  assert.equal(stillInTime(entry({ remove: "EK-1" }, new Date("2026-10-01T00:00:00Z")), now, timezone), true);
  assert.equal(stillInTime(entry({ remove: "EK-1" }, new Date("2026-09-20T00:00:00Z")), now, timezone), false);
});

test("日程卡并进在追的事：在等的那条改挂到这件事上，排的先后不变；那张卡没在等就什么都不动", () => {
  const queue = new CalendarQueue(migratedSql(CALENDAR_QUEUE_MIGRATIONS));
  const card = { kind: "card" as const, key: "event-1" };
  const goal = { kind: "goal" as const, id: "g1", field: "deadlineEventId" as const };
  queue.add({ write: interview, owner: card }, now);
  queue.add({ remove: "EK-1" }, now);
  queue.add({ write: event("2026-10-29T07:00:00Z", "2026-10-29T08:00:00Z"), owner: goal }, now);
  assert.equal(queue.move(card, goal), true);
  assert.deepEqual(queue.list().map((entry) => ("remove" in entry.change ? entry.change.remove : `${entry.change.owner.kind}:${entry.change.write.start}`)), ["goal:2026-10-30T07:00:00Z", "EK-1"]);
  assert.equal(queue.move(card, goal), false);
  assert.equal(queue.move({ kind: "card", key: "event-2" }, goal), false);
  assert.equal(queue.size, 2);
});
