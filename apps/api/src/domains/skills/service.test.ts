import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeContext } from "../kernel/testing.ts";
import { SkillsService } from "./service.ts";

const weekday9 = { every: "weekday" as const, time: "09:00" };

test("到点原样说一句的技能：先排好下一次，说出来、推一次、记一笔，工具页重发", async () => {
  const fake = fakeContext({ now: new Date("2026-10-26T01:00:30Z") }); // 周一北京 9:00:30
  const skills = new SkillsService(fake.context);
  const coffee = skills.store.save({ name: "点咖啡", when: "工作日早上", steps: "提醒他点咖啡", schedule: weekday9, say: "九点了，点杯咖啡？" }, fake.context.clock.now());
  await skills.run({ skillId: coffee.id, rule: JSON.stringify(weekday9) });
  assert.deepEqual(fake.tasks.map((task) => [task.callback, new Date(task.time * 1000).toISOString()]), [["runSkill", "2026-10-27T01:00:00.000Z"]]);
  assert.deepEqual(fake.record.posts.map((item) => item.body), [{ type: "sofy", blocks: [{ type: "paragraph", text: "九点了，点杯咖啡？" }] }]);
  assert.deepEqual(fake.record.pushes, [{ text: "九点了，点杯咖啡？" }]);
  assert.deepEqual(fake.record.outreach, [{ kind: "reminder", pushed: true }]);
  assert.equal(fake.record.broadcasts.at(-1)?.type, "skills");
  assert.equal(skills.store.lastRun(coffee.id)?.outcome, "said");
  assert.deepEqual(fake.record.initiatives, []);
});

test("照做法办的技能交给回话那一轮；今天花到软上限就跳过，留一行小字", async () => {
  const fake = fakeContext({ now: new Date("2026-10-26T01:00:30Z") });
  const skills = new SkillsService(fake.context);
  const news = skills.store.save({ name: "早报", when: "工作日早上", steps: "查一下今天的新闻", schedule: weekday9 }, fake.context.clock.now());
  await skills.run({ skillId: news.id, rule: JSON.stringify(weekday9) });
  assert.equal(fake.record.initiatives.length, 1);
  assert.deepEqual({ ...fake.record.initiatives[0], reason: "…" }, { kind: "reminder", push: true, skill: { id: news.id, name: "早报" }, reason: "…" });

  fake.setOverSoftCap(true);
  fake.setNow(new Date("2026-10-27T01:00:30Z"));
  await skills.run({ skillId: news.id, rule: JSON.stringify(weekday9) });
  assert.equal(fake.record.initiatives.length, 1);
  assert.equal(skills.store.lastRun(news.id)?.outcome, "skipped");
  assert.deepEqual(fake.record.notes, [{ symbol: "exclamationmark.circle", text: `note.skillOverBudget {"name":"早报"}` }]);
});

test("改了技能：重排、工具页重发、发 skills.changed；关掉的撤掉定时任务；不合格的交回给他看的那句", async () => {
  const fake = fakeContext();
  const skills = new SkillsService(fake.context);
  const coffee = skills.store.save({ name: "点咖啡", when: "工作日早上", steps: "提醒他点咖啡", schedule: weekday9, say: "九点了" }, fake.context.clock.now());
  await skills.changed(coffee.id);
  assert.equal(fake.tasks.length, 1);
  assert.deepEqual(fake.record.events, [["skills.changed", { id: coffee.id }]]);
  assert.deepEqual((await skills.repeatingReminders()).map((entry) => [entry.id, entry.text]), [[`skill-${coffee.id}`, "点咖啡"]]);

  assert.equal(skills.edit({ type: "set_skill", id: coffee.id, enabled: false }), null);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(fake.tasks.length, 0);
  assert.equal(fake.record.events.length, 2);
  assert.equal(typeof skills.edit({ type: "set_skill", name: "", when: "每天", steps: "做" }), "string");
});
