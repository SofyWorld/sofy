import assert from "node:assert/strict";
import { test } from "node:test";
import { segmentCloseAt, SEGMENT_IDLE_MS } from "@sofy/memory";
import type { FeedItem } from "@sofy/protocol";
import { TasteStore } from "../shelf/cards/taste.ts";
import { effectivePace } from "../pace/pace.ts";
import { fakeContext } from "../kernel/testing.ts";
import { SECTIONS_RETRY_MS } from "./rules.ts";
import { MemoryService } from "./service.ts";

function memoryService(fake = fakeContext()) {
  const paceSet: unknown[] = [];
  const memory = new MemoryService(fake.context, {
    describeEvent: (event) => `日程：${event.title}`,
    pace: { current: () => effectivePace({}, undefined), set: (change) => (paceSet.push(change), effectivePace({}, undefined)) },
    taste: () => new TasteStore(fake.context.sql),
  });
  return { memory, fake, paceSet };
}

const item = (seq: number, body: FeedItem["body"], at = "2026-10-26T06:00:00.000Z"): FeedItem => ({ id: `i${seq}`, seq, at, body }) as FeedItem;

test("对话原文：他说的、Sofy 说的、小字和日程卡都按顺序写成一行；只有他说的算证据", () => {
  const { memory, fake } = memoryService();
  fake.feedItems.push(
    item(1, { type: "user", text: "周五去看牙", clientId: "c1" }),
    item(2, { type: "sofy", blocks: [{ type: "paragraph", text: "好，记下了。" }] }),
    item(3, { type: "note", symbol: "bell", text: "设了提醒" }),
    item(4, { type: "event", title: "看牙", start: "2026-10-30T02:00:00.000Z", end: "2026-10-30T03:00:00.000Z", allDay: false, added: false } as FeedItem["body"]),
  );
  assert.deepEqual(memory.transcriptSince(0).map((line) => [line.role, line.text]), [
    ["user", "周五去看牙"],
    ["sofy", "好，记下了。"],
    ["note", "设了提醒"],
    ["note", "你给他列了一个日程：日程：看牙"],
  ]);
  assert.deepEqual(memory.transcriptSince(2).map((line) => line.seq), [3, 4]);
});

test("他说了一句：记一份副本，把这段对话的收尾排到空闲以后（同一时间只排一个）", async () => {
  const { memory, fake } = memoryService();
  const said = item(1, { type: "user", text: "在吗", clientId: "c1" });
  memory.heard(said, "在吗", false);
  memory.heard(item(2, { type: "user", text: "明天见", clientId: "c2" }, "2026-10-26T06:05:00.000Z"), "明天见", false);
  await new Promise((resolve) => setTimeout(resolve, 0));
  const closes = fake.tasks.filter((task) => task.callback === "closeSegment");
  assert.equal(closes.length, 1);
  assert.equal(closes[0]!.time * 1000, segmentCloseAt(new Date("2026-10-26T06:05:00.000Z"), "Asia/Shanghai", SEGMENT_IDLE_MS).getTime());
});

test("凌晨整理：没排就排上，只排一个；整理出错也排好下一次", async () => {
  const { memory, fake } = memoryService();
  await memory.ensureNightly();
  await memory.ensureNightly();
  assert.equal(fake.tasks.filter((task) => task.callback === "nightly").length, 1);
  fake.feedItems.push(item(1, { type: "user", text: "今天好累", clientId: "c1" }));
  memory.memory.segments.indexUtterance(1, "2026-10-26T06:00:00.000Z", "今天好累", false);
  // 剧本里没有回答：提取会失败，凌晨整理出错，不发 memory.nightly，但下一次照样排上。
  memory.nightly();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(fake.tasks.filter((task) => task.callback === "nightly").length, 2);
  assert.deepEqual(fake.record.events.filter(([name]) => name === "memory.nightly"), []);
});

test("概述重写：今天花到软上限就先不写，下次排到退避以后", async () => {
  const fake = fakeContext({ overSoftCap: true });
  const { memory } = memoryService(fake);
  memory.refreshSections();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await memory.scheduleSectionsRefresh(3_000);
  const refresh = fake.tasks.find((task) => task.callback === "refreshMemorySections");
  assert.ok(refresh);
  assert.ok(refresh.time * 1000 >= fake.context.clock.now().getTime() + SECTIONS_RETRY_MS - 1000);
});

test("偏好页：删掉看出来的节奏，记成默认的次数；改不了的不报错", () => {
  const { memory, paceSet } = memoryService();
  memory.editLearned("p999", "confirm", undefined);
  assert.deepEqual(paceSet, []);
  assert.equal(memory.learnedMessage().type, "learned");
});
