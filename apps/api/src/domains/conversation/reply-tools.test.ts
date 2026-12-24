import assert from "node:assert/strict";
import { test } from "node:test";
import { claimsDone, conditionalTool, contextWindow, promisesLookup, replyTools } from "./reply-tools.ts";
import type { Tool } from "../tools/kit.ts";

test("原文窗口没满时要多少给多少，满了以后开头一档一档地挪", () => {
  assert.equal(contextWindow(12), 12);
  assert.equal(contextWindow(60), 60);
  // 开头的位置 = 总条数 - 窗口，在一档里不动。
  const starts = [60, 61, 70, 79].map((wanted) => wanted - contextWindow(wanted));
  assert.deepEqual(new Set(starts).size, 1);
  assert.equal(contextWindow(61), 61);
  assert.equal(contextWindow(79), 79);
  assert.equal(contextWindow(80), 60);
  assert.equal(contextWindow(81), 61);
});

test("认得出嘴上说办了的话", () => {
  assert.ok(claimsDone("好，放进日历了"));
  assert.ok(claimsDone("记住了，不吃香菜"));
  assert.ok(!claimsDone("你打算几点去？"));
});

const fake = (name: string): Tool => ({ name, runsOn: "server", definition: () => ({ type: "function", function: { name, description: name, parameters: { type: "object" } } }), invoke: async () => "" }) as unknown as Tool;

test("工具排法：谁都有的在前，记忆工具，只有他有的在最后（前面那一截是所有人共用的前缀）", () => {
  const order = replyTools([fake("show_card"), fake("search_web")], [fake("remember").definition()], [fake("plan_goal"), fake("use_skill")]).map((tool) => tool.function.name);
  assert.deepEqual(order, ["show_card", "search_web", "remember", "plan_goal", "use_skill"]);
  assert.ok(conditionalTool("plan_goal") && conditionalTool("read_health") && conditionalTool("screen_result") && !conditionalTool("show_card"));
});

test("认得出说了要去查的话（说了却没查就停，要补一次）", () => {
  assert.ok(promisesLookup("我先查一下原诗，免得记错字。"));
  assert.ok(promisesLookup("等我翻翻"));
  assert.ok(promisesLookup("我去搜一下今天的比分"));
  assert.ok(!promisesLookup("查到了。《相思》："));
  assert.ok(!promisesLookup("你可以查一下官网"));
});
