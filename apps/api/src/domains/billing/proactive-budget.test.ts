import assert from "node:assert/strict";
import { test } from "node:test";
import { budgetAllows, budgetNeed, estimateCny, BUDGET_RULES } from "./proactive-budget.ts";

const base = { planCny: 0.08, editionCny: 0.1, insightCny: 0.04, editionAhead: true };

test("免检号不限，到顶了什么都不做", () => {
  assert.equal(budgetAllows("plan", { ...base, left: null }), true);
  for (const use of ["edition", "insight", "plan", "glance", "search", "speak"] as const) assert.equal(budgetAllows(use, { ...base, left: 0.004 }), false, use);
});

test("一天 ¥0.3：早上那期之后还能为聊完的事想一次，晚上那期留着", () => {
  let left = 0.3;
  assert.equal(budgetAllows("edition", { ...base, left }), true);
  left -= 0.1;
  assert.equal(budgetAllows("glance", { ...base, left }), true, "还剩 ¥0.2，给晚上那期留 ¥0.1 后够想一次");
  assert.equal(budgetAllows("plan", { ...base, left }), true);
  left -= 0.083;
  assert.equal(budgetAllows("glance", { ...base, left }), false, "再想就编不了晚上那期");
  assert.equal(budgetAllows("plan", { ...base, left }), false);
  assert.equal(budgetAllows("search", { ...base, left }), true, "查资料便宜，照查");
  assert.equal(budgetAllows("edition", { ...base, left }), true, "晚上那期照编");
  assert.equal(budgetAllows("plan", { ...base, left, editionAhead: false }), true, "两期都编完了，剩下的都能用来想");
});

test("试用一天 ¥0.1：早上想兴趣、编一期，晚上那期不再编，超也只超小半期", () => {
  let left = 0.1;
  assert.equal(budgetAllows("insight", { ...base, left }), true, "想完还剩得下半期");
  left -= 0.04;
  assert.equal(budgetAllows("edition", { ...base, left }), true);
  assert.equal(budgetAllows("plan", { ...base, left }), false);
  left -= 0.1;
  assert.equal(budgetAllows("edition", { ...base, left }), false, "晚上那期不编了（以前还剩 ¥0.005 就编）");
  assert.equal(budgetAllows("insight", { ...base, left: 0.08 }), false, "想完剩不下半期就不想");
  assert.equal(budgetAllows("edition", { ...base, left: 0.08 }), true);
});

test("估单次花费：取中位数，夹在范围里，没记录用默认", () => {
  assert.equal(estimateCny([], 0.08), 0.08);
  assert.equal(estimateCny([0.05, 0.07, 0.3], 0.08), 0.07);
  assert.equal(estimateCny([0.001, 0.002], 0.08), BUDGET_RULES.minEstimateCny);
  assert.equal(estimateCny([1, 2], 0.08), BUDGET_RULES.maxEstimateCny);
});

test("提前写报告：一篇的钱加上给下一期留的，留不出就不写（他点开时再现写）", () => {
  const costs = { planCny: 0.08, editionCny: 0.1, insightCny: 0.04, reportCny: 0.045 };
  assert.ok(Math.abs(budgetNeed("report", { ...costs, editionAhead: true }) - 0.145) < 1e-9);
  assert.equal(budgetNeed("report", { ...costs, editionAhead: false }), 0.045);
  assert.equal(budgetAllows("report", { ...costs, left: 0.12, editionAhead: true }), false);
  assert.equal(budgetAllows("report", { ...costs, left: 0.12, editionAhead: false }), true);
  // 没估过就按默认的一篇算。
  assert.equal(budgetNeed("report", { planCny: 0.08, editionCny: 0.1, insightCny: 0.04, editionAhead: false }), BUDGET_RULES.defaultReportCny);
});
