import assert from "node:assert/strict";
import { test } from "node:test";
import type { CardBody, EditionView, FeedItem, ReminderView, TrackedMetricView } from "@sofy/protocol";
import { buildDigest } from "./digest.ts";
import { aheadPage, currentEdition, editionEntries, goalDaysLeft, goalNote, liftBlocks, liftHasMore, planNow, stickerNames, eventFromEntry } from "./now.ts";

// 当地时间 周三 10:00。
const now = new Date(2026, 9, 28, 10, 0);
const at = (day: number, hour: number, minute = 0) => new Date(2026, 9, day, hour, minute).toISOString();
let seq = 0;
const item = (id: string, body: CardBody): FeedItem => ({ id, seq: ++seq, at: now.toISOString(), body });
const card = (title: string, extra: Partial<CardBody> = {}): CardBody => ({ type: "card", title, blocks: [], shelf: "now", ...extra });
const labels = { location: "地点", notes: "备注" };

const feed = [
  item("run", card("夜跑 5 公里", { key: "run", sticker: { kind: "clock", time: "11:00" }, at: at(28, 11) })),
  item("vocab", card("背 50 个单词", { key: "vocab", sticker: { kind: "clock", time: "15:00" }, at: at(28, 15) })),
  item("speak", card("口语练两题", { key: "speak", sticker: { kind: "clock", time: "21:00" }, at: at(28, 21) })),
  item("shoes", card("跑鞋降价了", { key: "shoes", detail: "现在 629", rank: 3 })),
  item("article", card("剑桥 19 口语新题", { key: "article", rank: 1 })),
  item("dentist", card("牙医复诊", { key: "dentist", sticker: { kind: "clock", time: "09:00" }, at: at(30, 9) })),
  item("move", card("搬家", { key: "goal-move", blocks: [{ type: "goal", daysLeft: 2 }] })),
  item("thesis", card("论文初稿", { key: "goal-thesis", blocks: [{ type: "goal", daysLeft: 9, elapsed: 0.6 }] })),
  item("gym", card("力量训练", { key: "goal-gym", blocks: [{ type: "goal", daysLeft: 60 }], remind: { at: at(28, 18, 30), text: "今晚练腿" } })),
];
const reminders: ReminderView[] = [
  { id: "r-vitamin", at: at(28, 13), text: "吃维生素 D" },
  { id: "r-rent", at: at(29, 10), text: "交房租" },
  { id: "r-report", at: at(31, 18), text: "写周报", repeat: "每周五" },
];
const digest = buildDigest(feed, reminders, now);

const sleep: TrackedMetricView = {
  id: "sleep",
  title: "睡眠",
  unit: "minutes",
  latest: 300,
  latestDay: "2026-10-28",
  usual: 420,
  days: [],
  alert: { below: 360 },
  status: "low",
  kind: "session",
  tone: "rest",
};
const steps: TrackedMetricView = { ...sleep, id: "steps", title: "步数", unit: "steps", status: "normal", kind: "total", tone: "sport" };

test("没有一期时：今天到点的事按类型叠成摞，最近的几小时内就到是色场；别的卡一行一件，计划今天的一步、这几天、之后各归各的", () => {
  const plan = planNow(digest, [], [sleep, steps], now);
  assert.equal(plan.edition, undefined);
  assert.deepEqual(
    plan.stacks.map((stack) => [stack.tone, stack.events.map((event) => event.id)]),
    [
      ["sport", ["run"]],
      ["life", ["r-vitamin"]],
      ["study", ["vocab", "speak"]],
    ],
  );
  assert.equal(plan.loudId, "run");
  // 重要的在前，同样重要的新的在前。
  assert.deepEqual(plan.plainCards.map((shelf) => shelf.id), ["article", "shoes"]);
  assert.deepEqual(plan.goalSteps.map((shelf) => shelf.id), ["gym"]);
  assert.deepEqual(plan.soonNear.map((shelf) => shelf.id), ["move"]);
  assert.deepEqual(plan.soonFar.map((shelf) => shelf.id), ["thesis"]);
  assert.deepEqual(plan.metrics.map((metric) => metric.id), ["sleep"]);
  assert.deepEqual(plan.ahead.map((row) => [row.title, row.tomorrow]), [["交房租", true], ["牙医复诊", false], ["写周报", false]]);
  assert.equal(plan.empty, false);
});

test("色场只给几小时内就到的那件：都远的时候没有色场", () => {
  const late = buildDigest([item("far", card("看电影", { key: "far", sticker: { kind: "clock", time: "23:00" }, at: at(28, 23) }))], [], now);
  assert.equal(planNow(late, [], [], now).loudId, undefined);
});

test("什么都没有就是空的；只有明天以后的事也是空的（之后那一行照样在）", () => {
  const plan = planNow(buildDigest([], [{ id: "r", at: at(29, 9), text: "交材料" }], now), [], [], now);
  assert.equal(plan.empty, true);
  assert.equal(plan.ahead.length, 1);
});

const edition = (id: string, hoursAgo: number, items: EditionView["items"]): EditionView => ({
  id,
  day: "2026-10-28",
  slot: "morning",
  lead: "今天先把单词背了。",
  items,
  publishedAt: new Date(now.getTime() - hoursAgo * 3_600_000).toISOString(),
});

test("现在该看的一期不超过 20 小时；有一期时卡由它排，下面只剩提醒和日程，往下翻是之前几期", () => {
  assert.equal(currentEdition([edition("old", 21, [])], now), undefined);
  const current = edition("e2", 2, [
    { key: "article", title: "剑桥 19 口语新题", pick: true },
    { key: "vocab", title: "背 50 个单词" },
    { key: "gone", title: "收掉了的" },
  ]);
  const plan = planNow(digest, [current, edition("e1", 14, [])], [], now);
  assert.equal(plan.edition?.id, "e2");
  assert.deepEqual(plan.plainCards, []);
  assert.deepEqual(plan.stacks.map((stack) => stack.events.map((event) => event.id)), [["r-vitamin"]]);
  assert.deepEqual(plan.entries.map((entry) => [entry.shelf.id, entry.note ?? null, entry.event !== null]), [
    ["article", "picked", false],
    ["vocab", null, true],
  ]);
  assert.deepEqual(plan.past.map((past) => past.id), ["e1"]);
});

test("编好以后新写的排最前写「刚刚」，编好以后又更新过的写「刚更新」；同一类两件以上才并成一组", () => {
  const published = new Date(now.getTime() - 3_600_000).toISOString();
  const fresh = buildDigest(
    [
      item("a", card("护手霜降价了", { key: "a", updatedAt: new Date(now.getTime() - 60_000).toISOString() })),
      item("b", card("口语新题", { key: "b", updatedAt: new Date(now.getTime() - 600_000).toISOString() })),
      item("c", card("单词复习", { key: "c" })),
    ],
    [],
    now,
  );
  const entries = editionEntries({ ...edition("e", 1, [{ key: "b", title: "" }, { key: "c", title: "" }]), publishedAt: published }, fresh, now);
  assert.deepEqual(entries.map((entry) => [entry.shelf.id, entry.note ?? null]), [["a", "justNow"], ["b", "updated"], ["c", null]]);
});

test("贴纸一屏最多三件，卡上配了就用卡上的", () => {
  const events = ["跑步", "背单词", "喝咖啡", "看电影"].map((title, index) => eventFromEntry({ id: String(index), at: now, allDay: false, title }, now));
  assert.deepEqual([...stickerNames(events).values()], ["shoe", "cards", "cup"]);
});

test("拿起来要有新东西：宽的那块写了说明，说明就不算", () => {
  const withDetail = eventFromEntry({ id: "x", at: now, allDay: false, title: "复诊", detail: "带上病历" }, now);
  assert.equal(liftHasMore(withDetail, false), true);
  assert.equal(liftHasMore(withDetail, true), false);
  assert.deepEqual(liftBlocks(withDetail, false, labels), [{ type: "text", text: "带上病历" }]);
});

test("之后的安排那一页：明天的提醒和明天的卡，再往后的一行一件", () => {
  const plan = planNow(digest, [], [], now);
  const page = aheadPage(digest, plan.aheadCards, now);
  assert.deepEqual(page.tomorrow.map((entry) => entry.title), ["交房租"]);
  assert.deepEqual(page.tomorrowCards, []);
  assert.deepEqual(page.later.map((row) => row.title), ["牙医复诊", "写周报"]);
});

test("在追的事的天数和节奏：老的卡从详情里读", () => {
  const old = buildDigest([item("g", card("雅思", { key: "goal-ielts", detail: "3月15日，还有 45 天，一三五晚上半小时" }))], [], now).shelved[0]!.card;
  assert.equal(goalDaysLeft(old), 45);
  assert.equal(goalNote(old), "一三五晚上半小时");
});
