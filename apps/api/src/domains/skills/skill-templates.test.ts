import assert from "node:assert/strict";
import { test } from "node:test";
import { applyTemplate, SKILL_TEMPLATES, starterViews, templateLines } from "./skill-templates.ts";

test("模板只要参数：做法和默认时间用模板的，模型给了的优先", () => {
  const watch = applyTemplate("watch", { items: "易方达蓝筹精选 005827", rule: "跌超 2%" }, {});
  assert.deepEqual(watch.schedule, { every: "weekday", time: "21:00" });
  assert.match(watch.steps, /易方达蓝筹精选 005827/);
  assert.match(watch.steps, /跌超 2%才告诉他/);
  assert.match(watch.steps, /stay_quiet/);
  const custom = applyTemplate("watch", { items: "金价", rule: "低于 600" }, { schedule: { every: "day", time: "10:00" } });
  assert.deepEqual(custom.schedule, { every: "day", time: "10:00" });
  assert.equal(applyTemplate("log", { subject: "猫", fields: "吃了多少" }, { schedule: null }).schedule, null);
  const extra = applyTemplate("watch", { items: "金价", rule: "低于 600" }, { steps: "按上海金交所 Au99.99 算" });
  assert.match(extra.steps, /stay_quiet[\s\S]*补充：按上海金交所/);
});

test("重复提醒：没给那句话就用「该…了」，没给时间不收；缺参数说清缺哪个", () => {
  const coffee = applyTemplate("reminder", { what: "点咖啡" }, { schedule: { every: "weekday", time: "09:00" } });
  assert.equal(coffee.say, "该点咖啡了");
  assert.throws(() => applyTemplate("reminder", { what: "点咖啡" }, {}), /schedule/);
  assert.throws(() => applyTemplate("watch", { items: "金价" }, {}), /params\.rule/);
  assert.throws(() => applyTemplate("nope", {}, {}), /没有叫 nope/);
});

test("每个模板写给模型的一行都带参数和默认时间", () => {
  const lines = templateLines().split("\n");
  assert.equal(lines.length, SKILL_TEMPLATES.length);
  assert.ok(lines.every((line) => line.includes("参数")));
});

test("记一件事：说了什么情况要提醒就照它提醒，没说就只记", () => {
  assert.match(applyTemplate("log", { subject: "猫", fields: "吃了多少", alert: "连着两天吃不到半碗" }, {}).steps, /\n2\. 记完翻一眼账本，连着两天吃不到半碗就直接提醒他该怎么办。\n/);
  assert.match(applyTemplate("log", { subject: "猫", fields: "吃了多少" }, {}).steps, /\n2\. 记完不用多说，他问再翻账本答。\n/);
});

test("建好的技能用他说话的语言写，工具页上推荐的几类用手机的语言", () => {
  const coffee = applyTemplate("reminder", { what: "order coffee" }, { schedule: { every: "weekday", time: "09:00" } }, "en");
  assert.equal(coffee.say, "Time to order coffee");
  assert.equal(coffee.when, "When it’s time to order coffee");
  const gold = applyTemplate("watch", { items: "gold", rule: "it drops below $2,000" }, { steps: "Use the London fix" }, "en");
  assert.match(gold.steps, /^1\. Use search_web/);
  assert.match(gold.steps, /Only tell them if it drops below \$2,000:/);
  assert.match(gold.steps, /\nAlso: Use the London fix$/);
  assert.equal(applyTemplate("digest", { topic: "AIのニュース" }, {}, "ja").steps.split("\n")[1], "2. いちばん大事な3つを選び、それぞれひとことで：何が起きたか、具体的な数字、本人にどう関係するか。");

  const starters = starterViews(new Set(["reminder"]), "en");
  assert.deepEqual(starters.map((starter) => starter.title), ["Watch a changing number", "Keep a log for you", "A daily briefing"]);
  // 点了写进输入框，他接着打：词间有空格的语言先留一个空格。
  assert.equal(starters[0]?.prompt, "Keep an eye on ");
  assert.equal(starterViews(new Set(), "zh-Hans")[0]?.prompt, "每个工作日早上 9 点提醒我");
});
