import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { migratedSql } from "@sofy/sql/testing";
import type { Turn } from "../tools/kit.ts";
import type { GoalToolHost } from "./tools.ts";

// 工具模块之间的导入不带 .ts（Wrangler 打包认），Node 里补上再找（和 reminders.test.ts 一样）。
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (/^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier) && !context.parentURL?.includes("/node_modules/")) return nextResolve(`${specifier}.ts`, context);
    return nextResolve(specifier, context);
  },
});

const { t } = await import("../../platform/messages.ts");
const { GOAL_MIGRATIONS, GoalStore } = await import("./goals.ts");
const { editGoalByUser, trackGoalTool } = await import("./tools.ts");

const NOW = new Date("2026-11-05T08:00:00Z");
const turn = (): Turn => ({ acted: false, offeredChoices: false, invited: false, userSeq: 1 });

function fakeHost() {
  const goals = new GoalStore(migratedSql(GOAL_MIGRATIONS));
  const scheduled: string[] = [];
  const cancelled: string[] = [];
  let changed = 0;
  const host = {
    timezone: "Asia/Shanghai",
    noteLocale: "zh-Hans",
    textLang: "zh-Hans",
    msg: (id: Parameters<typeof t>[1], values?: Parameters<typeof t>[2]) => t("zh-Hans", id, values),
    note() {},
    putCard: () => false,
    shelfCards: () => [],
    scheduleAt: async (at: Date) => {
      scheduled.push(at.toISOString());
      return `s${scheduled.length}`;
    },
    cancelScheduled: async (id: string) => {
      cancelled.push(id);
      return true;
    },
    goals,
    goalsChanged: () => {
      changed += 1;
    },
    knownPerson: () => null,
    callDevice: async () => ({ ok: false, error: "no_device" }),
    calendarLater() {},
    canPush: () => true,
  } as unknown as GoalToolHost;
  return { host, goals, scheduled, cancelled, changed: () => changed };
}

async function seed(host: GoalToolHost): Promise<string> {
  const result = await trackGoalTool.invoke({ title: "录第一期读书会", rhythm: "一周一期", nextAt: "2026-11-07T10:00" }, { host, turn: turn(), now: NOW });
  return /id (\w+)/.exec(result)![1]!;
}

test("他在长期页改：改了的格子记成他定的，约好的下一次换了就重排定时；清空的格子真的清掉，App 收到新列表", async () => {
  const { host, goals, scheduled, cancelled, changed } = fakeHost();
  const id = await seed(host);
  const before = changed();
  const goal = await editGoalByUser({ id, title: "录第一期", nextAt: "2026-11-08T10:00", clear: ["rhythm"] }, { host, turn: turn(), now: NOW });
  assert.equal(goal.title, "录第一期");
  assert.equal(goal.rhythm, null);
  assert.deepEqual(goal.userSet?.sort(), ["nextAt", "rhythm", "title"]);
  assert.equal(goals.get(id)?.nextAt, "2026-11-08T02:00:00.000Z");
  assert.deepEqual(cancelled, ["s1"]);
  assert.equal(scheduled.length, 2);
  assert.equal(changed(), before + 1);
});

test("Sofy 再来改：他定过的格子不动，结果里告诉她；他明说要改（userAsked）才改", async () => {
  const { host, goals } = fakeHost();
  const id = await seed(host);
  await editGoalByUser({ id, title: "录第一期", clear: [] }, { host, turn: turn(), now: NOW });
  const result = await trackGoalTool.invoke({ id, title: "录第一期读书会，二十分钟", level: "选好题了" }, { host, turn: turn(), now: NOW });
  assert.match(result, /title是他自己在长期页定的/);
  assert.equal(goals.get(id)?.title, "录第一期");
  assert.equal(goals.get(id)?.level, "选好题了", "他没定过的格子照改");
  await trackGoalTool.invoke({ id, title: "录第二期", userAsked: true }, { host, turn: turn(), now: NOW });
  assert.equal(goals.get(id)?.title, "录第二期");
});

test("他在长期页结束一件事：定时撤掉，列表里不再有它；约的时间已经过去的不收", async () => {
  const { host, goals, cancelled } = fakeHost();
  const id = await seed(host);
  await assert.rejects(editGoalByUser({ id, nextAt: "2026-11-01T10:00", clear: [] }, { host, turn: turn(), now: NOW }), /已经过去了/);
  await editGoalByUser({ id, clear: [], done: true }, { host, turn: turn(), now: NOW });
  assert.deepEqual(cancelled, ["s1"]);
  assert.equal(goals.active().length, 0);
});
