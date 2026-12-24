import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryStorage } from "../../platform/testing.ts";
import { CUSTOM_METRIC_MIGRATIONS } from "./custom-metrics.ts";
import { HealthStore, parseIngestBatch, HEALTH_MIGRATIONS } from "./health.ts";
import { TrackedStore, defaultScore, TRACKED_MIGRATIONS } from "./tracked.ts";

const memorySql = (): SqlStorage => memoryStorage(HEALTH_MIGRATIONS, TRACKED_MIGRATIONS, CUSTOM_METRIC_MIGRATIONS);

const tz = "Asia/Shanghai";
const now = new Date("2026-10-25T04:00:00Z"); // 本地 12:00

/** 一晚睡眠：从 date 前一晚 hours 小时前睡到当天早上 7 点（本地）。 */
function night(date: string, hours: number) {
  const wake = new Date(`${date}T07:00:00+08:00`);
  return { type: "sleep_session", start: new Date(wake.getTime() - hours * 3_600_000).toISOString(), end: wake.toISOString() };
}

function seeded() {
  const sql = memorySql();
  const health = new HealthStore(sql);
  const nights = [["2026-10-20", 7], ["2026-10-21", 7.5], ["2026-10-22", 6.5], ["2026-10-23", 7], ["2026-10-24", 7], ["2026-10-25", 5]] as const;
  const samples = [
    ...nights.map(([day, hours]) => night(day, hours)),
    { type: "heart_rate", start: "2026-10-25T01:00:00Z", end: "2026-10-25T01:01:00Z", value: 72 },
    { type: "steps", start: "2026-10-25T01:00:00Z", end: "2026-10-25T02:00:00Z", value: 3200 },
  ];
  const { batch, rejected } = parseIngestBatch({ source: "WearOS", samples }, now);
  health.ingest(batch, rejected, tz, now);
  return { health, tracked: new TrackedStore(sql) };
}

test("没说过要看什么：睡眠、步数，没有静息心率时换成平均心率；昨晚睡少了算不对劲", () => {
  const { health, tracked } = seeded();
  const message = tracked.message(health, now, tz, "zh-Hans");
  assert.deepEqual(message.metrics.map((metric) => metric.id), ["sleep", "steps", "heart_rate"]);
  const sleep = message.metrics[0]!;
  assert.equal(sleep.latest, 300);
  assert.equal(sleep.latestDay, "2026-10-25");
  assert.equal(sleep.usual, 420);
  assert.equal(sleep.status, "low");
  assert.deepEqual(sleep.alert, { below: 360 });
  assert.equal(message.metrics[1]!.status, "normal");
});

test("加、删、改提醒：改过一次以后只按他说的来", () => {
  const { health, tracked } = seeded();
  assert.equal(tracked.remove(health, "2026-10-25", "steps"), true);
  assert.equal(tracked.add(health, "2026-10-25", "weight"), true);
  assert.equal(tracked.setAlert(health, "2026-10-25", "sleep", null, null), true);
  const message = tracked.message(health, now, tz, "zh-Hans");
  assert.deepEqual(message.metrics.map((metric) => metric.id), ["sleep", "heart_rate", "weight"]);
  assert.equal(message.metrics[0]!.alert, null);
  assert.equal(message.metrics[0]!.status, "normal");
  assert.equal(message.metrics[2]!.latest, null);
});

test("今天越过线推一次，同一天不再推", () => {
  const { health, tracked } = seeded();
  const first = tracked.newAlerts(health, now, tz, "zh-Hans");
  assert.deepEqual(first, [{ id: "sleep", text: "昨晚只睡了 5 小时，比平常少 2 小时。" }]);
  assert.deepEqual(tracked.newAlerts(health, now, tz, "zh-Hans"), []);
});

test("名字和推送跟着他说话的语言；和平常比只在同一个方向时才说", () => {
  const english = seeded();
  assert.deepEqual(english.tracked.message(english.health, now, tz, "en").metrics.map((metric) => metric.title), ["Sleep", "Steps", "Heart Rate"]);
  assert.deepEqual(english.tracked.newAlerts(english.health, now, tz, "en"), [{ id: "sleep", text: "You only slept 5 hr last night, 2 hr less than usual." }]);
  const japanese = seeded();
  assert.deepEqual(japanese.tracked.newAlerts(japanese.health, now, tz, "ja"), [{ id: "sleep", text: "昨夜は5時間しか寝てないね。いつもより2時間短い。" }]);
  // 设了睡太久也提醒：高于线，但比平常还少，不说"比平常多"。
  const long = seeded();
  long.tracked.setAlert(long.health, "2026-10-25", "sleep", null, 240);
  assert.deepEqual(long.tracked.newAlerts(long.health, now, tz, "zh-Hans"), [{ id: "sleep", text: "昨晚睡了 5 小时，超过你定的线。" }]);
});

test("他自己记的数越过线：推送是名字接方块上那句话", () => {
  const { health, tracked } = seeded();
  tracked.custom.put({ id: "c_food", name: "Food", unit: "$", kind: "total", better: "down", target: { value: 30, per: "day" }, split: false, tone: "life", object: null, createdAt: "2026-10-20T00:00:00Z" });
  assert.equal(tracked.add(health, "2026-10-25", "c_food"), true);
  tracked.custom.log("c_food", "2026-10-25", 42, null, now);
  assert.deepEqual(tracked.newAlerts(health, now, tz, "en").find((alert) => alert.id === "c_food"), { id: "c_food", text: "Food: Over by $12 today." });
});

test("默认按手上有的数据挑：有体重、运动就摆出来，没数据的不占位置，最多四块", () => {
  const sql = memorySql();
  const health = new HealthStore(sql);
  const samples = [
    night("2026-10-24", 7),
    night("2026-10-25", 7),
    { type: "weight", start: "2026-10-24T00:00:00Z", end: "2026-10-24T00:00:00Z", value: 64.2 },
    { type: "workout", start: "2026-10-24T10:00:00Z", end: "2026-10-24T10:40:00Z", value: 320, activity: "running" },
    { type: "resting_heart_rate", start: "2026-10-24T00:00:00Z", end: "2026-10-24T00:00:00Z", value: 58 },
    { type: "hrv", start: "2026-10-24T00:00:00Z", end: "2026-10-24T00:00:00Z", value: 45 },
  ];
  const { batch, rejected } = parseIngestBatch({ source: "healthkit", samples }, now);
  health.ingest(batch, rejected, tz, now);
  const ids = new TrackedStore(sql).message(health, now, tz, "zh-Hans").metrics.map((metric) => metric.id);
  assert.deepEqual(ids, ["sleep", "workout", "resting_heart_rate", "weight"]);
});

test("长期的样子：没排过的要排，排过的信息没变不再排；他提了要求马上重排，要求跟着这一块发给 App；没排的也有规则那一份", () => {
  const { health, tracked } = seeded();
  const jobs = tracked.layoutJobs(health, now, tz, "zh-Hans");
  assert.deepEqual(jobs.map((job) => job.view.id), ["sleep", "steps", "heart_rate"]);
  const steps = jobs.find((job) => job.view.id === "steps")!;
  assert.match(steps.input, /"hours":\["9时 3,200步"\]/);
  const choice = { question: "now" as const, split: null, range: 14 as const, eyebrow: "今天的步数", answer: "3,200", headline: null, note: null };
  for (const job of jobs) tracked.saveLayout(job.view.id, job.view.id === "steps" ? choice : null, job.basis, now);
  assert.deepEqual(tracked.layoutJobs(health, now, tz, "zh-Hans"), []);
  const message = tracked.message(health, now, tz, "zh-Hans");
  const stepsLayout = message.metrics.find((metric) => metric.id === "steps")?.compose?.layout as Record<string, unknown> | undefined;
  assert.equal(stepsLayout?.by, "model");
  assert.equal(stepsLayout?.eyebrow, "今天的步数");
  const sleepLayout = message.metrics.find((metric) => metric.id === "sleep")?.compose?.layout as Record<string, unknown> | undefined;
  assert.equal(sleepLayout?.by, "rule");
  // 睡少了（越线）的那块是这一屏唯一的宽块。
  assert.deepEqual(message.metrics.map((metric) => (metric.compose?.layout as Record<string, unknown> | undefined)?.size), ["wide", "square", "square"]);

  tracked.setRequest("steps", "看今天几点走得多");
  const again = tracked.layoutJobs(health, now, tz, "zh-Hans");
  assert.deepEqual(again.map((job) => job.view.id), ["steps"]);
  assert.match(again[0]!.input, /"request":"看今天几点走得多"/);
  assert.equal(tracked.message(health, now, tz, "zh-Hans").metrics.find((metric) => metric.id === "steps")?.request, "看今天几点走得多");
});

test("平均类的数今天还没过完，看到昨天为止：早上几个小时的心率不拿去和平常一整天比", () => {
  const sql = memorySql();
  const health = new HealthStore(sql);
  const samples = [
    { type: "heart_rate", start: "2026-10-24T05:00:00Z", end: "2026-10-24T05:01:00Z", value: 68 },
    { type: "heart_rate", start: "2026-10-25T01:00:00Z", end: "2026-10-25T01:01:00Z", value: 58 },
  ];
  const { batch, rejected } = parseIngestBatch({ source: "WearOS", samples }, now);
  health.ingest(batch, rejected, tz, now);
  const heart = new TrackedStore(sql).message(health, now, tz, "zh-Hans").metrics.find((metric) => metric.id === "heart_rate")!;
  assert.equal(heart.latestDay, "2026-10-24");
  assert.equal(heart.latest, 68);
});

test("默认只挑大多数人会回来看的那几样：爬楼天天有数、昨天还翻了一倍，也不默认摆出来", () => {
  const floors = ["10-25", "10-26", "10-27", "10-28", "10-29", "10-30", "10-31", "11-01", "11-02"].map((day) => ({ day: `2026-${day}`, value: 2 }));
  floors.push({ day: "2026-11-03", value: 4 });
  assert.equal(defaultScore("floors", floors, "2026-11-04"), 0);
  assert.ok(defaultScore("sleep", [{ day: "2026-11-03", value: 420 }], "2026-11-04") > 0);
});

test("账上的数给写卡用：每天多少照原值、每天各类各多少，按账上现在的记录", () => {
  const { health, tracked } = seeded();
  tracked.custom.put({ id: "c_spend", name: "记账", unit: "元", kind: "total", better: "down", target: null, split: true, tone: "life", object: null, createdAt: "2026-10-20T00:00:00Z" });
  tracked.add(health, "2026-10-25", "c_spend");
  tracked.custom.log("c_spend", "2026-10-24", 26.08, "打车", now);
  tracked.custom.log("c_spend", "2026-10-24", 16.9, "吃饭", now);
  tracked.custom.log("c_spend", "2026-10-24", 6.1, "奶茶", now);
  tracked.custom.log("c_spend", "2026-10-25", 9.8, "买东西", now);
  tracked.custom.log("c_spend", "2026-10-25", 28.7, "买东西", now);
  const ledger = tracked.ledger(health, "2026-10-25");
  assert.match(ledger, /- 记账：10\/24 周.? ?49\.08元（打车 26\.08元、吃饭 16\.9元、奶茶 6\.1元）、10\/25 周.? ?38\.5元（买东西 38\.5元）/);
  assert.match(ledger, /- 睡眠：/);
  const spend = tracked.ledgerEntries(health, "2026-10-25").find((entry) => entry.id === "c_spend")!;
  assert.equal(spend.exact, true);
  assert.deepEqual(spend.days[0]!.parts?.map((part) => part.label), ["打车", "吃饭", "奶茶"]);
});
