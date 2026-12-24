import assert from "node:assert/strict";
import { test } from "node:test";
import type { LearnedMessage, MemoriesMessage, MemoryView } from "@sofy/protocol";
import { applyLearnedEdit, applyMemoryEdit, groupMemories, learnedEditMessage, memoryEditMessage, saidWhen, searchMemories } from "./memory.ts";

// 当地时间 周三 10:00。
const now = new Date(2026, 9, 28, 10, 0);
const on = (day: number, hour = 9) => new Date(2026, 9, day, hour).toISOString();
const memory = (id: number, text: string, extra: Partial<MemoryView> = {}): MemoryView => ({ id, kind: "fact", text, observedAt: on(20), ...extra });

test("按后端的顺序分类，空的类不要，没分类的算「你这个人」，每类里新的在前", () => {
  const sections = groupMemories({
    items: [
      memory(1, "旧的工作", { section: "work", observedAt: on(1) }),
      memory(2, "养了只猫", { section: "people" }),
      memory(3, "没分类的"),
      memory(4, "新的工作", { section: "work", observedAt: on(27) }),
    ],
    sections: [{ id: "work", summary: "你在做产品。" }, { id: "people" }],
  });
  assert.deepEqual(
    sections.map((section) => section.id),
    ["about", "work", "people"],
  );
  assert.deepEqual(
    sections[1]!.items.map((item) => item.id),
    [4, 1],
  );
  assert.equal(sections[1]!.summary, "你在做产品。");
  assert.equal("summary" in sections[2]!, false);
});

test("搜索不分大小写，空格不算；没字时不在搜", () => {
  const items = [memory(1, "早上跑 5 公里"), memory(2, "喝美式不加糖"), memory(3, "在用 Notion 记笔记")];
  assert.equal(searchMemories(items, "  "), undefined);
  assert.deepEqual(
    searchMemories(items, " notion ")!.map((item) => item.id),
    [3],
  );
  assert.deepEqual(searchMemories(items, "香菜"), []);
});

test("哪天说的：今天、昨天按当地日子算，不按 24 小时", () => {
  assert.equal(saidWhen(on(28, 0), now), "today");
  assert.equal(saidWhen(on(27, 23), now), "yesterday");
  assert.equal(saidWhen(on(26, 23), now), "earlier");
});

test("改记忆：说法没变或空的不发，删掉直接发；本地先改", () => {
  const item = memory(7, "不吃香菜");
  assert.equal(memoryEditMessage(item, { action: "rewrite", text: " 不吃香菜 " }), undefined);
  assert.equal(memoryEditMessage(item, { action: "rewrite", text: "   " }), undefined);
  const rewrite = memoryEditMessage(item, { action: "rewrite", text: "不吃香菜和葱" })!;
  assert.deepEqual(rewrite, { type: "edit_memory", id: 7, action: "rewrite", text: "不吃香菜和葱" });
  assert.equal(memoryEditMessage(item, { action: "rewrite", text: "长".repeat(300) })!.text!.length, 200);

  const message: MemoriesMessage = { type: "memories", items: [item, memory(8, "养猫")] };
  assert.equal(applyMemoryEdit(message, rewrite)!.items[0]!.text, "不吃香菜和葱");
  assert.deepEqual(
    applyMemoryEdit(message, memoryEditMessage(item, { action: "remove" })!)!.items.map((entry) => entry.id),
    [8],
  );
  assert.equal(applyMemoryEdit(undefined, rewrite), undefined);
});

test("改偏好：认下的变成他说的，删的拿掉，改的换说法", () => {
  const message: LearnedMessage = {
    type: "learned",
    paused: false,
    items: [
      { id: "p1", source: "guessed", scope: "chat", text: "回答先给结论" },
      { id: "t1", source: "taste", scope: "card", text: "照这张卡排", strength: 0.6 },
    ],
  };
  assert.equal(applyLearnedEdit(message, learnedEditMessage("p1", "回答先给结论", { action: "confirm" })!)!.items[0]!.source, "said");
  assert.deepEqual(
    applyLearnedEdit(message, learnedEditMessage("t1", "照这张卡排", { action: "remove" })!)!.items.map((item) => item.id),
    ["p1"],
  );
  assert.equal(learnedEditMessage("p1", "回答先给结论", { action: "rewrite", text: "回答先给结论" }), undefined);
  assert.equal(applyLearnedEdit(message, learnedEditMessage("p1", "回答先给结论", { action: "rewrite", text: "先说结论，再说为什么" })!)!.items[0]!.text, "先说结论，再说为什么");
});
