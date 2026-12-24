import assert from "node:assert/strict";
import { test } from "node:test";
import { PLAN_VERSION } from "./proactive.ts";
import { fakeContext } from "../kernel/testing.ts";
import { PlannerService } from "./planner.ts";
import { interestPosterior } from "../edition/interest-score.ts";
import { fakeNeighbours } from "./testing.ts";

const NOW = new Date("2026-10-26T06:00:00Z");

test("排计划：一条队里一次想一件，排着还没开始的那次把后来的并进去；想完做到点的、定下一期", async () => {
  const fake = fakeContext({ now: NOW });
  const { neighbours, calls } = fakeNeighbours(fake);
  const planner = new PlannerService(fake.context, neighbours);
  // 一句话都没说过的新号：想那一步直接跳过，到点的照做、一期照定。
  const first = planner.enqueuePlan("open");
  const second = planner.enqueuePlan("chat");
  assert.equal(first, second);
  await second;
  assert.deepEqual(calls, ["execute", "publish"]);
});

test("过一会儿跳一次心跳：同一时间只排一个，再排换成这次的", async () => {
  const fake = fakeContext({ now: NOW });
  const { neighbours } = fakeNeighbours(fake);
  const planner = new PlannerService(fake.context, neighbours);
  await planner.schedulePlan("chat", 20 * 60_000);
  await planner.schedulePlan("prep", 60_000);
  assert.deepEqual(fake.tasks.filter((task) => task.callback === "planAgenda").map((task) => task.payload), [{ trigger: "prep" }]);
});

test("他打开 App：从没想过就深想一遍；想过了、没变化、也没有等着当面说的，就看看要不要先开口一句", async () => {
  const fake = fakeContext({ now: NOW });
  const { neighbours, calls } = fakeNeighbours(fake);
  const planner = new PlannerService(fake.context, neighbours);
  planner.onOpen(false);
  await planner.enqueueExecute();
  assert.deepEqual(calls, ["execute", "publish", "execute"]);
  calls.length = 0;
  fake.context.profile.set("planned_at", NOW.toISOString());
  fake.context.profile.set("plan_version", String(PLAN_VERSION));
  planner.onOpen(false);
  assert.deepEqual(calls, ["open line"]);
});

test("看出来的兴趣反馈一直不好就收掉、记成划掉；他说过的留着", () => {
  const fake = fakeContext({ now: NOW });
  const { neighbours, stores } = fakeNeighbours(fake);
  const planner = new PlannerService(fake.context, neighbours);
  stores.proactive.applyThreads([
    { id: "city-walk", kind: "interest", title: "城市漫步", query: "城市漫步", origin: "seen" },
    { id: "ielts", kind: "interest", title: "雅思", query: "雅思", origin: "said" },
  ], NOW);
  const bad = interestPosterior({ silent: [], opened: [], chattedAfter: [], dismissed: [NOW.toISOString(), NOW.toISOString()], glanced: [] }, NOW, 2);
  planner.retireStale(new Map([["city-walk", bad], ["ielts", bad]]), NOW);
  assert.deepEqual(stores.proactive.threads().map((thread) => thread.id), ["ielts"]);
  assert.ok(stores.proactive.dismissals(1, NOW).some((entry) => entry.title.includes("城市漫步")));
});

test("停推三天还没点开的事收掉，他说过的也收；两周没动静的心事收掉；约了下一次的、他自己写过格子的留着", () => {
  const fake = fakeContext({ now: NOW });
  const { neighbours, stores } = fakeNeighbours(fake);
  const old = new Date(NOW.getTime() - 15 * 86_400_000);
  stores.proactive.applyThreads([
    { id: "ai-news", kind: "interest", title: "AI 新动静", query: "AI 新闻", origin: "said" },
    { id: "sleep", kind: "interest", title: "作息", query: "作息", origin: "said" },
  ], NOW);
  stores.proactive.applyThreads([
    { id: "anxiety", kind: "loop", title: "要不要搬家" },
    { id: "booked", kind: "loop", title: "约好的", nextAt: new Date(NOW.getTime() + 86_400_000).toISOString() },
    { id: "mine", kind: "loop", title: "他自己的" },
  ], old);
  stores.proactive.saveThread({ ...stores.proactive.thread("mine")!, mine: { rhythm: "每周", fields: ["rhythm"] } });
  const eightDaysAgo = new Date(NOW.getTime() - 4 * 86_400_000).toISOString();
  const twoDaysAgo = new Date(NOW.getTime() - 1 * 86_400_000).toISOString();
  const planner = new PlannerService(fake.context, {
    ...neighbours,
    thingStanding: () => ({ paused: new Set(["ai-news", "sleep"]), postedToday: new Map(), streaks: new Map([["ai-news", 2], ["sleep", 2]]), lastShown: new Map([["ai-news", eightDaysAgo], ["sleep", twoDaysAgo]]) }),
  });
  planner.retireStale(new Map(), NOW);
  assert.deepEqual(stores.proactive.threads().map((thread) => thread.id).sort(), ["booked", "mine", "sleep"]);
  assert.match(stores.proactive.thread("ai-news")!.notes[0]!.text, /停推 3 天/);
});
