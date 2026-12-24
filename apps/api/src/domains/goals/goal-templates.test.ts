import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL_TEMPLATES, goalFromTemplate, type GoalTemplateId } from "./goal-templates.ts";
import { goalCard } from "./goals.ts";

const now = new Date("2026-11-05T12:00:00Z");
const timezone = "Asia/Shanghai";

test("按模板记下的事：截止按他的本地日子算，先排一周，今天那步就是下一步", () => {
  const goal = goalFromTemplate({ template: "exam", deadline: "month", minutes: 20 }, "g1", now, timezone, "zh-Hans");
  assert.equal(goal.title, "备一场考试");
  assert.equal(goal.deadline, "2026-12-05");
  assert.equal(goal.rhythm, "每天 20 分钟");
  assert.equal(goal.plan?.length, 7);
  assert.equal(goal.plan?.[0]?.day, "2026-11-05");
  assert.equal(goal.plan?.[6]?.day, "2026-11-11");
  assert.equal(goal.nextStep, goal.plan?.[0]?.what);
  assert.equal(goal.nextAt, null);
  assert.equal(goalFromTemplate({ template: "sleep", deadline: "none", minutes: 10 }, "g2", now, timezone, "zh-Hans").deadline, null);
});

test("每个模板每种语言都有标题和五步，卡上带「现在开始」", () => {
  for (const lang of ["zh-Hans", "zh-Hant", "en", "ja", "ko", "es"] as const) {
    for (const template of Object.keys(GOAL_TEMPLATES) as GoalTemplateId[]) {
      const goal = goalFromTemplate({ template, deadline: "quarter", minutes: 30 }, "g", now, timezone, lang);
      assert.ok(goal.title && !goal.title.startsWith("goalTemplate."), `${lang} ${template}`);
      assert.equal(new Set(goal.plan?.slice(0, 5).map((step) => step.what)).size, 5, `${lang} ${template}`);
      const card = goalCard(goal, now, timezone, lang);
      assert.equal(card.actions?.[0]?.id, "start");
    }
  }
});
