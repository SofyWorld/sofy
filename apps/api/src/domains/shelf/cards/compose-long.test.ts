import assert from "node:assert/strict";
import { test } from "node:test";
import type { TrackedMetricView } from "@sofy/protocol";
import { amountText, answerable, dayLabel, evidence, judgeLong, longInput, modelLayout, numberIssue, ruleLayout, type LongFacts } from "./compose-long.ts";

const days = (values: number[], last = "2026-11-03") => values.map((value, index) => ({ day: new Date(Date.parse(`${last}T12:00:00Z`) - (values.length - 1 - index) * 86_400_000).toISOString().slice(0, 10), value }));

const steps: TrackedMetricView = {
  id: "steps", title: "步数", unit: "steps", kind: "total", tone: "sport", latest: 5656, latestDay: "2026-11-03", usual: 6400,
  days: days([6100, 6500, 6300, 6800, 6200, 6400, 5656]), alert: null, status: "normal",
};
const sleep: TrackedMetricView = {
  id: "sleep", title: "睡眠", unit: "minutes", kind: "session", tone: "rest", latest: 378, latestDay: "2026-11-03", usual: 428,
  days: days([430, 445, 420, 410, 440, 428, 378]), alert: { below: 360 }, status: "normal",
};
const facts: LongFacts = { today: "2026-11-03", hour: 18.5, hours: [{ hour: 8, value: 900 }, { hour: 12, value: 400 }, { hour: 18, value: 1100 }], usualHours: [{ hour: 8, value: 800 }, { hour: 12, value: 700 }, { hour: 18, value: 900 }] };

test("读法：时长、距离、步数、上万的数按单位说成中文；日子写成月/日加星期", () => {
  assert.equal(amountText({ unit: "minutes" }, 380), "6时20分");
  assert.equal(amountText({ unit: "meters" }, 5230), "5.2公里");
  assert.equal(amountText({ unit: "steps" }, 5656), "5,656步");
  assert.equal(amountText({ unit: "custom", unitLabel: "元" }, 18000), "1.8万元");
  assert.equal(dayLabel("2026-11-03"), "11/3 周二");
});

test("问得了什么：没目标不能问 goal；有按钟点的数据才拆得开", () => {
  assert.deepEqual(answerable(steps, facts), { questions: ["now", "change"], splits: ["hours"] });
  assert.deepEqual(answerable(sleep, { today: "2026-11-03", hour: 9 }), { questions: ["now", "change"], splits: [] });
});

test("证据由代码按问题和数据形状算：今天还在累加的问 now 是对照平常这个钟点；睡眠问 now 是区间里一点；拆开是按钟点", () => {
  const pace = evidence(steps, facts, "now", null);
  assert.equal(pace?.type, "pace");
  assert.deepEqual(pace && pace.type === "pace" ? [pace.actual, pace.expected, pace.end] : null, [5656, 1950, 6400]);
  const band = evidence(sleep, facts, "now", null);
  assert.equal(band?.type, "band");
  const hours = evidence(steps, facts, "now", "hours");
  assert.equal(hours?.type, "hours");
  assert.equal(hours && hours.type === "hours" ? hours.today[19] : undefined, null);
  assert.equal(evidence(sleep, facts, "change", null)?.type, "line");
});

test("规则那一份：没人挑时问 now，那一句和平常比", () => {
  const layout = ruleLayout(sleep, facts);
  assert.equal(layout.question, "now");
  assert.equal(layout.answer, "6时18分");
  assert.equal(layout.note, "比平常少50分钟");
  assert.equal(layout.by, "rule");
});

test("规则那一份：记账有名目、才记了一天，主图是分项，不是只剩一个总数", () => {
  const spending: TrackedMetricView = {
    id: "c_spending", title: "记账", unit: "custom", unitLabel: "元", kind: "total", tone: "life", latest: 49.08, latestDay: "2026-11-05", usual: null,
    days: days([49.08], "2026-11-05"), alert: null, status: "normal",
    parts: [{ label: "打车", value: 26.08 }, { label: "吃饭", value: 16.9 }, { label: "奶茶", value: 6.1 }],
  };
  const layout = ruleLayout(spending, { today: "2026-11-05", hour: 12 });
  assert.equal(layout.split, "parts");
  assert.equal(layout.figure?.type, "parts");
  assert.equal(layout.more, null);
  const settled = ruleLayout({ ...steps, parts: [{ label: "上午", value: 3000 }, { label: "下午", value: 2656 }] }, facts);
  assert.equal(settled.figure?.type, "pace");
  assert.equal(settled.more?.type, "parts");
});

test("模型交回的：问题要答得了、字要放得下、数要在交来的信息里；钟点可以说成 12 小时制", () => {
  const input = longInput(steps, facts, null);
  const ok = judgeLong({ key: "steps", question: "now", split: "hours", eyebrow: "今天的步数", answer: "5,656", note: "晚上6点最多" }, steps, facts, input);
  assert.ok("choice" in ok);
  assert.deepEqual("reason" in judgeLong({ question: "goal", eyebrow: "步数", answer: "5,656" }, steps, facts, input) ? "答不了" : "", "答不了");
  assert.ok("reason" in judgeLong({ question: "now", eyebrow: "今天的步数", answer: "5,656", note: "这是一句特别特别特别长的话放不下" }, steps, facts, input));
  assert.equal(numberIssue(["比平常多3000步"], input), "3000：比平常多3000步");
});

test("步数已经超过平常一整天：不再画平常这个钟点的刻度，图上写平常一天，那一句也和平常一天比", () => {
  const busy: TrackedMetricView = { ...steps, latest: 6802, usual: 3100, days: days([3000, 3200, 3100, 2900, 3300, 3100, 6802]) };
  const pace = evidence(busy, facts, "now", null);
  assert.ok(pace && pace.type === "pace");
  assert.equal(pace.expected, null);
  assert.equal(pace.endText, "平常一天3,100步");
  assert.equal(ruleLayout(busy, facts).note, "比平常一天还多3,702步");
  const early = evidence(steps, facts, "now", null);
  assert.equal(early && early.type === "pace" ? early.expectedText : null, "平常这时1,950步");
});

test("一天只有几层楼：按钟点拆不开（三根细柱什么也读不出）", () => {
  const floors: TrackedMetricView = { id: "floors", title: "爬楼", unit: "floors", kind: "total", tone: "sport", latest: 3, latestDay: "2026-11-02", usual: 4, days: days([4, 5, 3, 6, 4, 3], "2026-11-02"), alert: null, status: "normal" };
  const sparse: LongFacts = { today: "2026-11-03", hour: 16, hours: [{ hour: 0, value: 1 }, { hour: 9, value: 2 }, { hour: 23, value: 1 }], usualHours: [{ hour: 9, value: 2 }] };
  assert.deepEqual(answerable(floors, sparse).splits, []);
  assert.equal(evidence(floors, sparse, "now", "hours")?.type, "band");
});

test("睡眠记在今天也不说「今天还没过完」；区间两头单位相同只写一次", () => {
  assert.ok(!longInput(sleep, facts, null).includes("还没过完"));
  assert.ok(longInput(steps, facts, null).includes("还没过完"));
  const heart: TrackedMetricView = { id: "heart_rate", title: "心率", unit: "bpm", kind: "level", tone: "life", latest: 69, latestDay: "2026-11-02", usual: 66, days: days([64, 66, 69, 65, 67, 63, 69], "2026-11-02"), band: { low: 64, high: 69 }, alert: null, status: "normal" };
  const band = evidence(heart, facts, "now", null);
  assert.deepEqual(band && band.type === "band" ? [band.lowText, band.highText] : null, ["64", "69次/分"]);
  const night = evidence(sleep, facts, "now", null);
  assert.ok(night && night.type === "band" && /[时分]/.test(night.lowText) && /[时分]/.test(night.highText));
});

test("拆开看的那张不上方块：方块画回答问题的那张，按钟点的放到 more 给点开的页面；模型没写那一句时补上和平常比的", () => {
  const layout = modelLayout(steps, facts, { question: "now", split: "hours", range: 14, eyebrow: "步数", answer: "2,400步", headline: null, note: "早上8点最多" });
  assert.equal(layout.figure?.type, "pace");
  assert.equal(layout.more?.type, "hours");
  const quiet = modelLayout(sleep, facts, { question: "now", split: null, range: 14, eyebrow: "昨晚的睡眠", answer: "6时18分", headline: null, note: null });
  assert.equal(quiet.more, null);
  assert.ok(quiet.note);
});
