import assert from "node:assert/strict";
import { test } from "node:test";
import type { AgendaItem } from "../proactive/proactive.ts";
import type { KeyedReactions } from "./interest-score.ts";
import { ignoredStreak, paused, postedToday, shownByThing, worthPosting } from "./worth.ts";

const now = new Date("2026-11-08T02:00:00Z");
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();
const none = (): KeyedReactions => ({ opened: new Map(), chattedAfter: new Set(), dismissed: new Map(), glanced: new Set() });
const card = (thread: string, key: string, at: string): AgendaItem =>
  ({ id: key, at, until: at, kind: "card", why: "编一期", thread, card: { key, title: key }, status: "done", doneAt: at, createdAt: at }) as unknown as AgendaItem;

test("看到了没点才算：卡出来以后打开过 App、过了半天还没点", () => {
  const shown = [{ key: "a", at: hoursAgo(60) }, { key: "b", at: hoursAgo(36) }, { key: "c", at: hoursAgo(20) }];
  assert.equal(ignoredStreak(shown, none(), [new Date(hoursAgo(1))], now), 3);
  // 这几天一次都没打开 App：没看到，不算他不要。
  assert.equal(ignoredStreak(shown, none(), [], now), 0);
  // 刚出来几个小时的卡还在给他的时间里，不算。
  assert.equal(ignoredStreak([{ key: "d", at: hoursAgo(3) }], none(), [new Date(hoursAgo(1))], now), 0);
});

test("点开过一张就从头数；划掉算一张没点；小组件上点过也算点开", () => {
  const shown = [{ key: "a", at: hoursAgo(60) }, { key: "b", at: hoursAgo(36) }, { key: "c", at: hoursAgo(20) }];
  const opens = [new Date(hoursAgo(1))];
  assert.equal(ignoredStreak(shown, { ...none(), opened: new Map([["b", [hoursAgo(30)]]]) }, opens, now), 1);
  assert.equal(ignoredStreak(shown, { ...none(), glanced: new Set(["c"]) }, opens, now), 0);
  assert.equal(ignoredStreak([{ key: "e", at: hoursAgo(2) }], { ...none(), dismissed: new Map([["s-e", hoursAgo(1)]]) }, [], now), 1);
});

test("连着两张没点就停推，Sofy 猜的、他说过的、托付的都一样", () => {
  assert.ok(paused({ kind: "interest", origin: "seen" }, 2));
  assert.ok(paused({ kind: "interest", origin: "said" }, 2));
  assert.ok(!paused({ kind: "interest", origin: "said" }, 1));
  assert.ok(paused({ kind: "watch" }, 2));
});

test("一件事一天一张：同一张更新可以，新的一张不行；停推的什么都不放；不属于哪件事的不管", () => {
  const shown = shownByThing([card("ai-news", "n-1", hoursAgo(1)), card("ai-news", "n-2", hoursAgo(30)), card("bad", "n-3", hoursAgo(1))]);
  assert.deepEqual(shown.get("ai-news")?.map((entry) => entry.key), ["n-1", "n-2"]);
  const standing = { paused: new Set(["talk-show"]), postedToday: postedToday(shown, now, "Asia/Shanghai") };
  assert.deepEqual([...standing.postedToday.keys()].sort(), ["ai-news", "bad"]);
  assert.ok(!worthPosting(standing, "ai-news", "n-9").ok);
  assert.ok(worthPosting(standing, "ai-news", "n-1").ok);
  assert.ok(!worthPosting(standing, "talk-show", "n-5").ok);
  assert.ok(worthPosting(standing, "sleep", "n-6").ok);
  assert.ok(worthPosting(standing, undefined, "rain").ok);
});
