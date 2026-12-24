import assert from "node:assert/strict";
import { test } from "node:test";
import { SKILL_LIMITS, SkillStore, skillLine, skillView, SKILL_MIGRATIONS } from "./skills.ts";
import { WISH_MIGRATIONS, WishBook } from "../ops/wishes.ts";
import { migratedSql } from "@sofy/sql/testing";

const now = new Date("2026-10-26T06:00:00Z");
const weekday9 = { every: "weekday" as const, time: "09:00" };

test("工具页只改三格时，到点的规则和那句话留着；给 null 才去掉", () => {
  const store = new SkillStore(migratedSql(SKILL_MIGRATIONS));
  const coffee = store.save({ name: "点咖啡", when: "工作日早上", steps: "提醒他点咖啡", schedule: weekday9, say: "九点了，点杯咖啡？" }, now);
  store.save({ id: coffee.id, name: "点咖啡", when: "工作日早上九点", steps: "提醒他点咖啡" }, now);
  assert.deepEqual(store.get(coffee.id)?.schedule, weekday9);
  assert.equal(store.get(coffee.id)?.say, "九点了，点杯咖啡？");
  assert.equal(skillLine(store.get(coffee.id)!), "- 点咖啡：工作日早上九点（每个工作日 09:00 自己跑，原样说「九点了，点杯咖啡？」）");
  store.save({ id: coffee.id, name: "点咖啡", when: "工作日早上九点", steps: "提醒他点咖啡", schedule: null, say: null }, now);
  assert.equal(store.get(coffee.id)?.schedule, undefined);
  assert.throws(() => store.save({ name: "吃药", when: "每天", steps: "提醒吃药", say: "吃药" }, now), /schedule/);
});

test("到点自己跑的最多开着 5 个；先不用的不占名额", () => {
  const store = new SkillStore(migratedSql(SKILL_MIGRATIONS));
  for (let index = 0; index < SKILL_LIMITS.scheduled; index++) store.save({ name: `技能${index}`, when: "每天", steps: "做", schedule: weekday9 }, now);
  assert.throws(() => store.save({ name: "第六个", when: "每天", steps: "做", schedule: weekday9 }, now), /最多开着/);
  store.save({ name: "第六个", when: "每天", steps: "做", schedule: weekday9, enabled: false }, now);
  const first = store.list().find((skill) => skill.name === "技能0")!;
  store.setEnabled(first.id, false, now);
  store.setEnabled(store.list().find((skill) => skill.name === "第六个")!.id, true, now);
  assert.throws(() => store.setEnabled(first.id, true, now), /最多开着/);
  // 已经在跑的改做法不受名额拦。
  store.save({ name: "技能1", when: "每天", steps: "换个做法", schedule: weekday9 }, now);
});

test("账本：新的在前，带上数据，删一笔，删技能连账本一起删；跑的结果只数调了模型的", () => {
  const store = new SkillStore(migratedSql(SKILL_MIGRATIONS));
  const cat = store.save({ name: "猫", when: "说起猫的时候", steps: "记吃了多少、吐没吐" }, now);
  const first = store.addNote(cat.id, "吃了半碗", { food: 0.5 }, now);
  store.addNote(cat.id, "吐了一次", { vomit: 1 }, new Date(now.getTime() + 60_000));
  assert.deepEqual(store.notes(cat.id, 10).map((note) => note.text), ["吐了一次", "吃了半碗"]);
  assert.deepEqual(store.notes(cat.id, 10)[1]?.data, { food: 0.5 });
  assert.throws(() => store.addNote(cat.id, "x", { blob: "y".repeat(500) }, now), /太大/);
  store.removeNote(cat.id, first.id);
  assert.equal(store.notes(cat.id, 10).length, 1);
  store.recordRun(cat.id, "said", "原样说了一句", false, now);
  store.recordRun(cat.id, "quiet", "看过了", true, now);
  assert.equal(store.modelRunsSince(new Date(now.getTime() - 1000)), 1);
  assert.equal(skillView(store.get(cat.id)!, store, undefined, "zh-CN").lastRun?.outcome, "quiet");
  store.remove(cat.id);
  assert.equal(store.notes(cat.id, 10).length, 0);
});

test("想要：同一个人一天里缺同一样只记一次，按缺的本事合起来、人多的在前", () => {
  const book = new WishBook(migratedSql(WISH_MIGRATIONS));
  const at = "2026-10-26T06:00:00.000Z";
  const nextDay = "2026-10-27T06:00:00.000Z";
  book.record({ user: "a", at, want: "闲鱼上低于 800 块的 X100", missing: "读闲鱼" });
  book.record({ user: "a", at, want: "闲鱼上低于 800 元的 X100", missing: "读闲鱼" });
  book.record({ user: "b", at, want: "闲鱼上的二手 iPad", missing: "读闲鱼" });
  book.record({ user: "a", at, want: "帮我给餐厅打电话订位", missing: "打电话" });
  book.record({ user: "a", at: nextDay, want: "帮我给房东打电话", missing: "打电话" });
  const report = book.report(30, new Date("2026-10-28T00:00:00Z"));
  assert.deepEqual(report.byMissing.map((group) => [group.missing, group.users, group.count]), [["读闲鱼", 2, 2], ["打电话", 1, 2]]);
  assert.equal(report.recent.length, 4);
});

test("删号时只删这个人的「想要」", () => {
  const book = new WishBook(migratedSql(WISH_MIGRATIONS));
  const at = "2026-10-26T06:00:00.000Z";
  book.record({ user: "a", at, want: "闲鱼上低于 800 块的 X100", missing: "读闲鱼" });
  book.record({ user: "b", at, want: "闲鱼上的二手 iPad", missing: "读闲鱼" });
  book.forget("a");
  assert.deepEqual(book.report(30, new Date("2026-10-27T00:00:00Z")).recent.map((wish) => wish.user), ["b"]);
});
