import assert from "node:assert/strict";
import { test } from "node:test";
import { guessSection, Memory, refreshSections, sectionItems, sectionsView } from "./index.ts";
import { createMemorySql, ScriptedModel } from "./testing.ts";

const NOW = new Date("2026-10-26T04:00:00Z");

function seeded() {
  const memory = new Memory(createMemorySql());
  const run = memory.runs.begin("turn", NOW);
  const add = (kind: "fact" | "situation" | "event" | "commitment" | "preference", text: string, extra: { topic?: string; validTo?: string; situationId?: number; subjectId?: number } = {}) =>
    memory.items.add(run, { kind, text, confidence: "stated", origin: "user", sources: [1], ...extra }, NOW);
  const interview = add("situation", "下周有一场面试", { topic: "work.job_search", validTo: "2026-10-25T00:00:00Z" });
  add("event", "过一遍自我介绍", { situationId: interview.id });
  add("situation", "最近在看英雄联盟世界赛", { topic: "leisure.lol_worlds" });
  add("situation", "最近在调整作息，努力早睡", { topic: "health.sleep" });
  add("fact", "有智能手表，但最近没戴", { topic: "health.wearable" });
  add("commitment", "连着三天戴手表睡觉");
  add("preference", "回答先给结论");
  memory.runs.finish(run, { status: "applied", summary: null }, NOW);
  return memory;
}

test("记忆页只放关于他的事实和还在进行的事，结束了的、具体的事、偏好不放", () => {
  const memory = seeded();
  assert.deepEqual(
    sectionItems(memory, NOW).map((item) => item.text),
    ["最近在看英雄联盟世界赛", "最近在调整作息，努力早睡", "有智能手表，但最近没戴"],
  );
});

test("还没写过概述时按 topic 分类、没有概述、标成该重写", () => {
  const view = sectionsView(seeded(), NOW);
  assert.equal(view.stale, true);
  assert.deepEqual(view.sections, [{ id: "life" }, { id: "interests" }]);
  assert.equal(guessSection({ topic: null, subjectId: 3 }), "people");
  assert.equal(guessSection({ topic: "something.else", subjectId: null }), "about");
});

test("重写概述：按模型分类，乱给的 id 和类不收，漏分的按 topic 补上；条目没变不再调模型", async () => {
  const memory = seeded();
  const [games, sleep, watch] = sectionItems(memory, NOW);
  assert.ok(games && sleep && watch);
  const model = new ScriptedModel([
    {
      sections: [
        { id: "life", itemIds: [sleep.id, 999], summary: "你最近在调整作息，想早点睡。" },
        { id: "interests", itemIds: [games.id, sleep.id], summary: "你最近在看英雄联盟世界赛。" },
        { id: "nonsense", itemIds: [watch.id], summary: "不该收" },
      ],
    },
  ]);
  assert.equal(await refreshSections(memory, model, NOW), true);
  assert.match(model.prompts[0]?.user ?? "", /中文/);
  const view = sectionsView(memory, NOW);
  assert.equal(view.stale, false);
  assert.deepEqual(view.sections, [
    { id: "life", summary: "你最近在调整作息，想早点睡。" },
    { id: "interests", summary: "你最近在看英雄联盟世界赛。" },
  ]);
  assert.equal(view.items.find((entry) => entry.item.id === sleep.id)?.section, "life");
  assert.equal(view.items.find((entry) => entry.item.id === watch.id)?.section, "life");
  assert.equal(await refreshSections(memory, model, NOW), false);
});

test("改了一条，概述标成该重写；删光了就清空", async () => {
  const memory = seeded();
  const model = new ScriptedModel([{ sections: [] }]);
  await refreshSections(memory, model, NOW);
  const [first] = sectionItems(memory, NOW);
  assert.ok(first);
  memory.rewriteItem(first.id, "最近在看 羽毛球世锦赛的回放", new Date(NOW.getTime() + 1000));
  assert.equal(sectionsView(memory, NOW).stale, true);
  for (const item of sectionItems(memory, NOW)) memory.forgetItem(item.id, NOW);
  assert.equal(await refreshSections(memory, model, NOW), true);
  assert.deepEqual(sectionsView(memory, NOW), { items: [], sections: [], stale: false });
});

test("偏好、事件不能在记忆页当成事实改", () => {
  const memory = seeded();
  const preference = memory.items.list({ kinds: ["preference"] })[0];
  assert.ok(preference);
  assert.throws(() => memory.rewriteItem(preference.id, "随便", NOW));
});
