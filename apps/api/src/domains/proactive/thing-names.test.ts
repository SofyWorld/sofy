import assert from "node:assert/strict";
import { test } from "node:test";
import { applyNaming, needsNaming, parseNaming, type NamingInput } from "./thing-names.ts";
import type { Thread } from "./threads.ts";
import { threadThings } from "./threads.ts";

const now = new Date("2026-11-08T12:00:00Z");
const thread = (id: string, kind: Thread["kind"], title: string, extra: Partial<Thread> = {}): Thread =>
  ({ id, kind, title, notes: [], status: "open", updatedAt: "2026-11-08T00:00:00Z", ...extra });

const threads = [
  thread("badminton", "watch", "羽毛球世锦赛：RED 四强 0-3 输给 BLU，止步四强"),
  thread("sleep-early", "habit", "早睡"),
  thread("sleep-schedule", "interest", "把作息调规律、看懂睡眠记录", { origin: "said" }),
  thread("expense-tracking", "interest", "记账记细：每笔带名目日期备注", { origin: "said" }),
];
const input: NamingInput = { threads, goals: [], metrics: [{ id: "c_expense", title: "记账" }] };

test("交回的名字、话题、同一件事写回线头，长期页照它摆", () => {
  const raw = JSON.stringify({ things: [
    { id: "badminton", name: "羽毛球世锦赛", topic: "interest" },
    { id: "sleep-early", name: "早睡", topic: "health", same: "sleep-schedule" },
    { id: "sleep-schedule", name: "调作息", topic: "health" },
    { id: "expense-tracking", name: "记账", topic: "money", same: "metric:c_expense" },
    { id: "unknown", name: "不认识", topic: "other" },
  ] });
  const named = applyNaming(threads, parseNaming(raw, input), "zh-Hans");
  assert.equal(needsNaming(named, "zh-Hans"), false);
  assert.equal(needsNaming(named, "en"), true, "换了语言要重起名");
  const things = threadThings(named, now, new Set(["metric:c_expense"]));
  assert.deepEqual(things.map((thing) => [thing.title, thing.topic]), [["羽毛球世锦赛", "interest"], ["调作息", "health"]]);
});

test("title 改了就重起，名字先退回 title", () => {
  const [named] = applyNaming([threads[0]!], parseNaming(JSON.stringify({ things: [{ id: "badminton", name: "羽毛球世锦赛", topic: "interest" }] }), input), "zh-Hans");
  const changed = { ...named!, title: "羽毛球世锦赛：决赛 BLU 对 OWL" };
  assert.equal(needsNaming([changed], "zh-Hans"), true);
  assert.equal(threadThings([changed], now)[0]?.title, changed.title);
});

test("不收不认识的话题、指向自己或不存在的 same", () => {
  const raw = JSON.stringify({ things: [
    { id: "badminton", name: "羽毛球世锦赛", topic: "sports" },
    { id: "sleep-early", name: "早睡", topic: "health", same: "sleep-early" },
    { id: "sleep-schedule", name: "调作息", topic: "health", same: "goal:nope" },
  ] });
  const namings = parseNaming(raw, input);
  assert.deepEqual(namings.map((naming) => naming.id), ["sleep-early", "sleep-schedule"]);
  assert.ok(namings.every((naming) => !naming.sameAs));
});
