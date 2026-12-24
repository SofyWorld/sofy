import assert from "node:assert/strict";
import { test } from "node:test";
import type { CardBody, PersonView, TrackedMetricView } from "@sofy/protocol";
import { readCard } from "../cards/model.ts";
import type { Shelved } from "./digest.ts";
import { groupPeople, lastDays, longSections, metricCrossing, metricFacets, metricFigure, metricLead, metricObject, niceTicks, personKey, sleepNight, trendFigure, weekCount } from "./long.ts";

// 当地时间 周三 10:00。
const now = new Date(2026, 9, 28, 10, 0);
const shelf = (id: string, order: number, body: Omit<CardBody, "type">): Shelved => ({ id, order, rank: 2, card: readCard({ type: "card", ...body } as CardBody) });
const goal = (id: string, order: number, title: string, goalBlock: Record<string, unknown> = {}) =>
  shelf(id, order, { key: `goal-${id}`, title, blocks: [{ type: "goal", ...goalBlock }] as CardBody["blocks"] });

test("长期分两组：他自己的计划一组，替别人追的按人一组；两周内结束的不算，替别人追的不管几天都算在人身上", () => {
  const people: PersonView[] = [
    { id: 1, name: "小雨", aliases: ["女儿"], relation: "女儿", circle: "家人" },
    { id: 2, name: "妈妈", relation: "妈妈", circle: "家人" },
  ];
  const shelved = [
    goal("ielts", 10, "雅思口语 6.5", { daysLeft: 45 }),
    goal("interview", 11, "二面", { daysLeft: 5 }),
    goal("math", 20, "期中数学", { daysLeft: 6, who: "女儿" }),
    goal("piano", 12, "每天练琴", { who: "小雨" }),
    goal("walk", 8, "饭后散步", { who: "妈妈" }),
    shelf("w", 21, { key: "week-math", title: "上周数学练了 3 次", blocks: [{ type: "facts", rows: [{ label: "这周", value: "练了 3 次，一共 60 分钟" }] }] }),
  ];
  const sections = longSections(shelved, people);
  assert.equal(sections.length, 2);
  assert.equal(sections[0]!.kind, "people", "人那一组最新的一行更新，排前面");
  const peopleSection = sections[0]!;
  assert.ok(peopleSection.kind === "people");
  assert.equal(peopleSection.circle, "家人");
  assert.deepEqual(peopleSection.people.map((group) => group.name), ["小雨", "妈妈"]);
  assert.deepEqual(peopleSection.people[0]!.goals.map((item) => item.id), ["math", "piano"], "别名对上同一个人");
  assert.deepEqual(peopleSection.people[0]!.weeks.map((item) => item.id), ["w"]);
  assert.equal(personKey(peopleSection.people[0]!), "person-1");
  const plans = sections[1]!;
  assert.ok(plans.kind === "plans");
  assert.deepEqual(plans.goals.map((item) => item.id), ["ielts"]);
  assert.equal(weekCount(shelved[5]!.card), "练了 3 次");
});

test("记忆还没取回来按 who 的字面分；人的类混着就不写类", () => {
  const groups = groupPeople([goal("a", 1, "背单词", { who: "Alex" }), goal("b", 2, "练字", { who: "alex " })], []);
  assert.equal(groups.length, 1);
  assert.equal(personKey(groups[0]!), "who-Alex");
  const mixed = longSections([goal("a", 1, "背单词", { who: "小雨" }), goal("b", 2, "带新人", { who: "阿杰" })], [{ id: 3, name: "阿杰", circle: "同事" }]);
  assert.ok(mixed[0]!.kind === "people" && mixed[0]!.circle === undefined);
});

const metric = (patch: Partial<TrackedMetricView>): TrackedMetricView => ({
  id: "steps",
  title: "步数",
  unit: "steps",
  latest: 4200,
  latestDay: "2026-10-28",
  usual: 7800,
  days: [],
  alert: null,
  status: "normal",
  kind: "total",
  tone: "sport",
  ...patch,
});

test("一串日子排到最新那天，没数的天是空的", () => {
  const points = lastDays(metric({ latestDay: "2026-10-27", days: [{ day: "2026-10-27", value: 5 }, { day: "2026-10-25", value: 3 }] }), 4, now);
  assert.deepEqual(points.map((point) => point.day), ["2026-10-24", "2026-10-25", "2026-10-26", "2026-10-27"]);
  assert.deepEqual(points.map((point) => point.value), [null, 3, null, 5]);
});

test("形状跟着数据走：今天还在涨的累加数是进度，有区间的平均数是范围，稀的读数是线，做没做是一周", () => {
  assert.equal(metricFigure(metric({}), now), "progress");
  assert.equal(metricFigure(metric({ latestDay: "2026-10-27" }), now), "bars");
  assert.equal(metricFigure(metric({ id: "rhr", kind: "level", band: { low: 58, high: 66 } }), now), "band");
  assert.equal(metricFigure(metric({ id: "weight", kind: "reading" }), now), "line");
  assert.equal(metricFigure(metric({ id: "c_run", unit: "custom", kind: "activity" }), now), "week");
  assert.equal(metricFigure(metric({ id: "sleep", kind: "session", parts: [{ label: "深睡", value: 80 }, { label: "浅睡", value: 200 }] }), now), "parts");
  const saving = metric({ id: "c_save", unit: "custom", kind: "reading", target: { value: 30000, per: "once", current: 12000, share: 0.4 } });
  assert.equal(metricFigure(saving, now), "progress");
  assert.equal(trendFigure(saving, now), "line", "存款的走势画成线");
  assert.equal(metricLead(saving), 12000);
  assert.equal(metricLead(metric({ unit: "custom", kind: "activity", streak: 12 })), 12);
});

test("越线：预算超了是「超了」；越过线的最近一天才算；越多越好的终点会长大", () => {
  const budget = metric({ id: "c_spend", unit: "custom", status: "high", better: "down", usual: null, target: { value: 3000, per: "month", current: 3200, share: 1.07 } });
  assert.equal(metricCrossing(budget), "over");
  assert.ok(metricFacets(budget, now).crossedLine);
  assert.equal(metricFacets(budget, now).growth, undefined, "越少越好的不长大");
  assert.ok(!metricFacets(metric({ status: "low", latestDay: "2026-10-20" }), now).crossedLine);
  assert.equal(metricFacets(metric({ unit: "custom", better: "up", target: { value: 8, per: "day", current: 6, share: 0.75 } }), now).growth, 0.75);
});

test("睡眠的一夜从 detail 里读；刻度好读；贴纸先用后端挑的", () => {
  const night = sleepNight(metric({ id: "sleep", detail: { deep: 70, light: 210, rem: 80, awake: 12, bedtime: "2026-10-27T15:40:00Z", wake: "2026-10-27T22:20:00Z" } }));
  assert.equal(night?.deep, 70);
  assert.ok(night?.bedtime instanceof Date);
  assert.equal(sleepNight(metric({ detail: { deep: 1 } })), undefined);
  assert.deepEqual(niceTicks(0, 9.2), [0, 5, 10]);
  assert.deepEqual(niceTicks(58, 72), [50, 60, 70, 80]);
  assert.equal(metricObject(metric({ object: "cup" }), () => "shoe"), "cup");
  assert.equal(metricObject(metric({ object: "Not An Object" }), () => "shoe"), "shoe");
});
