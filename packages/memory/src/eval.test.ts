import assert from "node:assert/strict";
import { test } from "node:test";
import { runScenario, type LifeScenario } from "./eval.ts";
import { Memory } from "./memory.ts";
import { JOB_HUNT } from "./scenarios/job-hunt.ts";
import { LIFE_SCENARIOS } from "./scenarios/life.ts";
import { createMemorySql, ScriptedModel } from "./testing.ts";

test("每个剧本的时间都是递增的，而且都有检查", () => {
  for (const scenario of [JOB_HUNT, ...Object.values(LIFE_SCENARIOS)]) {
    const times = scenario.steps.map((step) => Date.parse(step.at));
    for (let index = 1; index < times.length; index++) assert.ok((times[index] ?? 0) >= (times[index - 1] ?? 0), `${scenario.name} 第 ${index} 步时间倒退了`);
    assert.ok(scenario.steps.some((step) => step.type === "probe"), `${scenario.name} 没有检查`);
  }
});

test("评测框架：按剧本喂对话、整理、遗忘，再按类别统计", async () => {
  const scenario: LifeScenario = {
    name: "小剧本",
    timezone: "Asia/Shanghai",
    steps: [
      {
        type: "chat",
        at: "2026-10-05T12:00:00Z",
        lines: [
          { who: "user", text: "我下周三下午两点 A 公司面试，面试官叫 Sarah" },
          { who: "sofy", text: "好" },
        ],
      },
      { type: "probe", at: "2026-10-06T12:00:00Z", category: "single_mention", ask: "Sarah 是谁来着", expect: ["面试官"] },
      { type: "probe", at: "2026-10-06T12:05:00Z", category: "proactive", ask: "今天好累", expectIntent: false },
      { type: "forget_person", at: "2026-10-07T12:00:00Z", name: "Sarah" },
      { type: "probe", at: "2026-10-07T12:05:00Z", category: "forget", ask: "Sarah 是谁来着", forbid: ["Sarah"] },
    ],
  };
  const extraction = new ScriptedModel([
    {
      segment: { title: "聊 A 公司面试", summary: "他下周三面试，面试官叫 Sarah" },
      ops: [
        { op: "add", kind: "event", text: "A 公司面试", when: "2026-10-08T14:00", confidence: "stated", sources: [1] },
        { op: "add", kind: "fact", text: "Sarah 是 A 公司的面试官", about: "Sarah", relation: "面试官", confidence: "stated", sources: [1] },
      ],
      intents: [{ kind: "follow_up", action: "check_in", text: "问问面试怎么样", at: "2026-10-08T20:00" }],
    },
  ]);
  const report = await runScenario(new Memory(createMemorySql()), scenario, { extraction, nightly: new ScriptedModel([]) });
  assert.deepEqual(report.byCategory, {
    single_mention: { passed: 1, total: 1 },
    proactive: { passed: 1, total: 1 },
    forget: { passed: 1, total: 1 },
  });
  assert.ok(report.averageContextTokens > 0);
});
