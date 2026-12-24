import assert from "node:assert/strict";
import { test } from "node:test";
import { parseInsight } from "./interests.ts";
import type { Thread } from "./proactive.ts";

const thread = (id: string, status: Thread["status"]): Thread => ({ id, kind: "interest", title: id, notes: [], status, updatedAt: "2026-11-01T00:00:00Z", query: id });

test("收掉过的兴趣同一个 id 不再加回来，开着的照常改", () => {
  const raw = JSON.stringify({ interests: [{ id: "badminton", strength: 4 }, { id: "city-walk", title: "城市漫步", query: "城市漫步", strength: 3 }, { id: "sleep", strength: 2 }] });
  const result = parseInsight(raw, [thread("badminton", "closed"), thread("sleep", "open")]);
  assert.deepEqual(result.patches.map((patch) => patch.id), ["city-walk", "sleep"]);
  assert.ok(result.dropped.some((line) => line.includes("badminton")));
});

test("他亲口说的兴趣，想兴趣那一步不收、不改成看出来的", async () => {
  const said = { ...thread("book-club", "open"), origin: "said" as const };
  const result = parseInsight(JSON.stringify({ interests: [{ id: "book-club", close: true }, { id: "book-club", strength: 3, origin: "seen" }] }), [said]);
  assert.equal(result.patches.length, 1);
  assert.equal(result.patches[0]?.close, undefined);
  assert.equal(result.patches[0]?.origin, undefined);
  assert.equal(result.patches[0]?.strength, 3);
});

test("计划那一步碰到兴趣只记东西，不改种类、不收", async () => {
  const { sparingInterests } = await import("./plan-parse.ts");
  const patches = sparingInterests([{ id: "book-club", kind: "loop", close: true, note: "查了" }, { id: "bad", close: true }], [{ id: "book-club", kind: "interest" }, { id: "bad", kind: "watch" }]);
  assert.deepEqual(patches, [{ id: "book-club", note: "查了" }, { id: "bad", close: true }]);
});
