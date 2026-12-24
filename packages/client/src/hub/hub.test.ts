import assert from "node:assert/strict";
import { test } from "node:test";
import type { CardBody, FeedItem, TrackedMetricView } from "@sofy/protocol";
import { readCard } from "../cards/model.ts";
import { buildDigest, cardDay, daysBetween, endsSoon, isAhead, laterEntries, todayEntries, tomorrowEntries } from "./digest.ts";
import { cardFacets, infoFigure, infoVolume } from "./info.ts";
import { isMetricNews, metricDate } from "./metrics.ts";

// 当地时间 周三 10:00。
const now = new Date(2026, 9, 28, 10, 0);
const at = (day: number, hour: number, minute = 0) => new Date(2026, 9, day, hour, minute).toISOString();
let seq = 0;
const item = (id: string, body: CardBody): FeedItem => ({ id, seq: ++seq, at: now.toISOString(), body });
const card = (title: string, extra: Partial<CardBody> = {}): CardBody => ({ type: "card", title, blocks: [], ...extra });

test("同一个 key 只留最新的一张，过了 keepUntil 的不摆；日程并进有钟点的事，资料单独一组", () => {
  const digest = buildDigest(
    [
      item("a", card("旧的计划", { key: "goal-x", shelf: "now" })),
      item("b", card("过期的", { shelf: "now", keepUntil: at(27, 9) })),
      item("c", card("二面", { shelf: "now", event: { title: "二面", start: at(28, 15), end: at(28, 16), allDay: false, timezone: "Asia/Shanghai", added: false, location: "望京" } })),
      item("d", card("昨天的会", { shelf: "now", event: { title: "昨天的会", start: at(27, 15), end: at(27, 16), allDay: false, timezone: "Asia/Shanghai", added: false } })),
      item("e", card("整理好的笔记", { shelf: "tools" })),
      item("f", card("新的计划", { key: "goal-x", shelf: "now", remind: { at: at(28, 20), text: "练口语" } })),
      item("g", card("只在对话里")),
    ],
    [
      { id: "r1", at: at(28, 20), text: "和卡上同一分钟，不再单独摆" },
      { id: "r2", at: at(29, 9), text: "交材料" },
      { id: "r3", at: at(28, 8), text: "已经过了" },
    ],
    now,
  );
  assert.deepEqual(digest.shelved.map((shelf) => shelf.card.title), ["新的计划"]);
  assert.deepEqual(digest.made.map((shelf) => shelf.card.title), ["整理好的笔记"]);
  assert.deepEqual(digest.upcoming.map((entry) => entry.title), ["二面", "交材料"]);
  assert.equal(digest.upcoming[0]!.detail, "望京");
  assert.deepEqual(todayEntries(digest, now).map((entry) => entry.id), ["c"]);
  assert.deepEqual(tomorrowEntries(digest, now).map((entry) => entry.id), ["r2"]);
  assert.deepEqual(laterEntries(digest, now), []);
  assert.ok(digest.shelved[0]!.order > digest.made[0]!.order, "越新 order 越大");
});

test("全天的日程当天一直在；日子按这台设备的日历算", () => {
  const digest = buildDigest([item("a", card("纪念日", { shelf: "now", event: { title: "纪念日", start: new Date(2026, 9, 28).toISOString(), end: new Date(2026, 9, 28, 1).toISOString(), allDay: true, timezone: "Asia/Shanghai", added: false } }))], [], now);
  assert.equal(digest.upcoming.length, 1);
  assert.equal(daysBetween(now, new Date(2026, 9, 29, 0, 30)), 1);
  assert.equal(daysBetween(now, new Date(2026, 10, 2)), 5);
});

test("卡落在哪天：事卡按大字那天，别的按 at；两周内结束的计划不算长期", () => {
  const reminder = readCard(card("练口语", { remind: { at: at(30, 20), text: "该练了" } }));
  assert.equal(cardDay(reminder)?.getDate(), 30);
  assert.ok(isAhead(reminder, now));
  assert.ok(!isAhead(readCard(card("今天的", { at: at(28, 18) })), now));
  assert.ok(endsSoon(readCard(card("面试", { key: "goal-a", blocks: [{ type: "goal", daysLeft: 5 }] }))));
  assert.ok(!endsSoon(readCard(card("雅思", { key: "goal-b", blocks: [{ type: "goal", daysLeft: 60 }] }))));
});

test("形态跟着信息走：越线最大声，三天内的计划长成方块，六小时内到点的是色场，只有字的是行", () => {
  assert.equal(infoVolume({ tone: "life", crossedLine: true }, now), "loud");
  assert.equal(infoVolume({ tone: "study", daysLeft: 2, hasNumber: true }, now), "tile");
  assert.equal(infoVolume({ tone: "study", daysLeft: 9, hasNumber: true }, now), "row");
  assert.equal(infoVolume({ tone: "life", at: new Date(2026, 9, 28, 14) }, now), "loud");
  assert.equal(infoVolume({ tone: "life", at: new Date(2026, 9, 28, 19) }, now), "tile");
  assert.equal(infoVolume({ tone: "life" }, now), "row");
  const goal = cardFacets(readCard(card("跑完半马", { key: "goal-c", blocks: [{ type: "goal", elapsed: 1.4 }] })));
  assert.equal(goal.progress, 1);
  assert.equal(infoFigure(goal), "track");
  assert.equal(infoFigure({ tone: "rest", series: "level", hasBand: true }), "band");
  assert.equal(infoFigure({ tone: "rest", series: "total", runningToday: true }), "progress");
  assert.equal(infoFigure({ tone: "rest", series: "session", sparse: true }), "line");
});

test("近期冒一行的数：今天或昨晚越线的，今天刚走到终点的", () => {
  const base: TrackedMetricView = { id: "sleep", title: "睡眠", unit: "minutes", latest: 300, latestDay: "2026-10-28", usual: 420, days: [], alert: { below: 360 }, status: "low", kind: "session", tone: "rest" };
  assert.ok(isMetricNews(base, now));
  assert.ok(!isMetricNews({ ...base, latestDay: "2026-10-25" }, now), "几天前的不算");
  assert.ok(!isMetricNews({ ...base, status: "normal" }, now));
  const cups: TrackedMetricView = { ...base, id: "c_water", unit: "custom", status: "normal", better: "up", target: { value: 8, per: "day", current: 8, share: 1 } };
  assert.ok(isMetricNews(cups, now));
  assert.equal(metricDate("2026-10-28")?.getDate(), 28);
  assert.equal(metricDate("昨天"), null);
});
