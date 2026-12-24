import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedSql } from "@sofy/sql/testing";
import { checkinHint, checkOff, dayLabel, describePractice, grade, hasWeek, lastMissed, mondayOf, practiceBlocks, replan, sayDay, settlePlan, weekBlocks, weekTitle, type PlanStep, type ReviewItem } from "./goal-practice.ts";
import { describeGoals, goalCard, GoalStore, type Goal, GOAL_MIGRATIONS } from "./goals.ts";

const tz = "Asia/Shanghai";
// 本地 周三 12:00
const now = new Date("2026-10-28T04:00:00Z");
const today = "2026-10-28";

function goal(plan?: PlanStep[]): Goal {
  return {
    id: "n1",
    title: "12 月考过 N1",
    deadline: "2026-12-06",
    rhythm: "每天 20 分钟",
    level: null,
    sticking: null,
    nextStep: null,
    nextAt: null,
    nudge: null,
    status: "active",
    outcome: null,
    scheduleId: null,
    createdAt: "2026-10-20T00:00:00Z",
    ...(plan ? { plan } : {}),
    updatedAt: now.toISOString(),
  };
}

test("周一、说哪天：今天明天昨天，一周内说周几，远了说日子", () => {
  assert.equal(mondayOf(today), "2026-10-26");
  assert.equal(mondayOf("2026-11-01"), "2026-10-26");
  assert.equal(mondayOf("2026-10-26"), "2026-10-26");
  assert.equal(sayDay(today, today), "今天");
  assert.equal(sayDay("2026-10-29", today), "明天");
  assert.equal(sayDay("2026-10-27", today), "昨天");
  assert.equal(sayDay("2026-10-31", today), "周六");
  assert.equal(sayDay("2026-11-10", today), "11月10日");
});

test("过了那天没做的算没做成；重排只换今天以后没做的，做过的、没做成的都留着", () => {
  const plan: PlanStep[] = [
    { day: "2026-10-26", what: "五十音复习", status: "done" },
    { day: "2026-10-27", what: "语法 5 个句型", status: "todo" },
    { day: today, what: "读解一篇", status: "todo" },
    { day: "2026-10-29", what: "听力一套", status: "todo" },
  ];
  const settled = settlePlan(plan, today);
  assert.equal(settled[1]!.status, "missed");
  assert.equal(settlePlan(settled, today), settled, "没变就原样返回");
  const next = replan(plan, [{ day: "2026-10-25", what: "过去的不排" }, { day: today, what: "语法 3 个句型" }, { day: "2026-10-30", what: "读解一篇" }], today);
  assert.deepEqual(next.map((step) => `${step.day} ${step.what} ${step.status}`), [
    "2026-10-26 五十音复习 done",
    "2026-10-27 语法 5 个句型 missed",
    "2026-10-28 语法 3 个句型 todo",
    "2026-10-30 读解一篇 todo",
  ]);
  assert.equal(lastMissed(plan, today)?.what, "语法 5 个句型");
});

test("练了一次：那天那一步打勾；那天没排就补一步做过的；之后练过就不算掉在没做成那儿", () => {
  const plan: PlanStep[] = [
    { day: "2026-10-27", what: "语法 5 个句型", status: "todo" },
    { day: today, what: "读解一篇", status: "todo" },
  ];
  const checked = checkOff(plan, today, "读解一篇，对了 3 题");
  assert.equal(checked[1]!.status, "done");
  assert.equal(lastMissed(checked, today), undefined);
  const extra = checkOff(checked, today, "又做了一套听力");
  assert.equal(extra.length, 3);
  assert.equal(extra[2]!.what, "又做了一套听力");
  assert.equal(extra[2]!.status, "done");
});

test("错题隔 1、3、7、14、30 天再考，最后一格答对算掌握，答错回到明天", () => {
  let item: ReviewItem = { id: "r1", goalId: "n1", question: "q", answer: "a", why: null, box: 0, due: "2026-10-29", mastered: false, misses: 0, createdAt: now.toISOString(), lastAt: null };
  item = grade(item, true, "2026-10-29", now);
  assert.equal(item.box, 1);
  assert.equal(item.due, "2026-11-01");
  item = grade(item, false, "2026-11-01", now);
  assert.equal(item.box, 0);
  assert.equal(item.due, "2026-11-02");
  assert.equal(item.misses, 1);
  for (let round = 0; round < 4; round++) item = grade(item, true, item.due, now);
  assert.equal(item.mastered, false);
  item = grade(item, true, item.due, now);
  assert.equal(item.mastered, true);
});

test("错题本：同一道题又错了不重复记；考别的事的题不算；今天到期的才列出来", () => {
  const store = new GoalStore(migratedSql(GOAL_MIGRATIONS));
  store.put(goal());
  const [first] = store.addMistakes("n1", [{ question: "「〜ものの」的意思？", answer: "虽然……但是", why: "和〜ながら混了" }, { question: "「〜わけがない」", answer: "不可能" }], "2026-10-27", now);
  assert.equal(store.practice("n1", "2026-10-27").due.length, 0, "当天记下的明天才考");
  assert.equal(store.practice("n1", today).due.length, 2);
  const [again] = store.addMistakes("n1", [{ question: "「〜ものの」的意思？", answer: "虽然……但是" }], today, now);
  assert.equal(again!.id, first!.id);
  assert.equal(again!.misses, 1);
  assert.equal(again!.why, "和〜ながら混了", "没给新的错因就留着旧的");
  assert.equal(store.gradeReview("other", first!.id, true, today, now), undefined);
  const view = store.practice("n1", today);
  assert.equal(view.open, 2);
  assert.equal(view.due.length, 1, "又错的那道明天再考");
});

test("给模型看的：计划做得怎样、接下来做什么、今天该考哪几道（带 id 和答案）", () => {
  const store = new GoalStore(migratedSql(GOAL_MIGRATIONS));
  const plan: PlanStep[] = [
    { day: "2026-10-26", what: "五十音复习", status: "done" },
    { day: "2026-10-27", what: "语法 5 个句型", status: "todo" },
    { day: "2026-10-29", what: "听力一套", status: "todo" },
  ];
  store.put(goal(plan));
  store.addSession({ goalId: "n1", day: "2026-10-26", at: "2026-10-26T12:00:00Z", did: "五十音复习", minutes: 20, how: "片假名还慢" });
  const [item] = store.addMistakes("n1", [{ question: "「〜ものの」的意思？", answer: "虽然……但是" }], "2026-10-26", now);
  const lines = describePractice(plan, store.practice("n1", today), today);
  assert.deepEqual(lines, [
    "最近一周排了 2 次，做了 1 次，没做成：昨天「语法 5 个句型」",
    "接下来：明天「听力一套」",
    "上次练：10月26日，五十音复习，20 分钟，片假名还慢",
    `错题本里今天该考 1 道：[r ${item!.id}] 「〜ものの」的意思？（答案：虽然……但是）`,
  ]);
  const hint = checkinHint(plan, store.practice("n1", today), today);
  assert.match(hint, /「语法 5 个句型」（昨天）没做成：先轻轻问一句/);
  assert.match(hint, /错题本里有 1 道今天该考/);
  const prompt = describeGoals([store.get("n1")!], now, tz, store);
  assert.match(prompt, /\[goal n1\] 12 月考过 N1/);
  assert.match(prompt, /\n  接下来：明天「听力一套」/);
  assert.match(describeGoals([goal()], now, tz, store), /还没排每天做什么/);
});

test("卡上：goal 块下面是这几天的几步（打勾；没做成的不进步骤图，免得被画成现在这一步），再是这周、没做成的和错题", () => {
  const store = new GoalStore(migratedSql(GOAL_MIGRATIONS));
  const plan: PlanStep[] = [
    { day: "2026-10-27", what: "语法 5 个句型", status: "todo" },
    { day: today, what: "读解一篇", status: "done" },
    { day: "2026-10-29", what: "听力一套", status: "todo" },
  ];
  store.put(goal(plan));
  store.addSession({ goalId: "n1", day: today, at: now.toISOString(), did: "读解一篇", minutes: 25, how: null });
  const blocks = practiceBlocks(plan, store.practice("n1", today), today, "zh-Hans");
  assert.deepEqual(blocks, [
    { type: "steps", items: [{ text: "读解一篇", detail: "今天", done: true }, { text: "听力一套", detail: "明天" }] },
    { type: "facts", rows: [{ label: "这周", value: "练了 1 次，一共 25 分钟" }, { label: "没做成", value: "昨天「语法 5 个句型」" }] },
  ]);
  const card = goalCard(store.get("n1")!, now, tz, "zh-Hans", store.practice("n1", today));
  assert.equal(card.blocks?.length, 3);
  assert.equal(card.blocks?.[0]?.type, "goal");
  assert.equal(goalCard(store.get("n1")!, now, tz, "zh-Hans").blocks?.length, 1, "没给练习情况就和以前一样");
});

test("每周小结：上周排的、练的、错题；什么都没发生不写", () => {
  const store = new GoalStore(migratedSql(GOAL_MIGRATIONS));
  const plan: PlanStep[] = [
    { day: "2026-10-20", what: "语法", status: "done" },
    { day: "2026-10-22", what: "听力", status: "todo" },
    { day: "2026-10-27", what: "读解", status: "todo" },
  ];
  const g = goal(plan);
  store.put(g);
  store.addSession({ goalId: "n1", day: "2026-10-20", at: "2026-10-20T12:00:00Z", did: "语法", minutes: 30, how: null });
  const review = store.week(g, "2026-10-19");
  assert.equal(review.steps.length, 2);
  assert.equal(review.steps[1]!.status, "missed");
  assert.equal(weekTitle(g.title, review, "zh-Hans"), "12 月考过 N1，上周练了 1 次");
  assert.deepEqual(weekBlocks(review, "zh-Hans")[1], { type: "facts", rows: [{ label: "计划", value: "排了 2 次，做了 1 次" }, { label: "练习", value: "练了 1 次，一共 30 分钟" }] });
  assert.equal(hasWeek(store.week(g, "2026-10-12")), false);
});

test("替别人追的事：goal 块带上是谁的；错题今天有到期的，卡上多一个开考的按钮，题是出给那个人的", () => {
  const store = new GoalStore(migratedSql(GOAL_MIGRATIONS));
  const kid: Goal = { ...goal(), id: "k1", title: "小雨：算数测验应用题不再错", who: "小雨", nextStep: "先乘后减的题 3 道" };
  store.put(kid);
  store.addMistakes("k1", [{ question: "500円 はらうと、おつりは？", answer: "140 円" }], "2026-10-27", now);
  const card = goalCard(store.get("k1")!, now, tz, "zh-Hans", store.practice("k1", today));
  const block = card.blocks?.[0];
  assert.equal(block?.type === "goal" ? block.who : undefined, "小雨");
  assert.deepEqual(card.actions?.map((action) => `${action.title} ${action.style} ${action.value}`), [
    "现在就开始 primary 现在就开始：先乘后减的题 3 道",
    "考小雨这 1 道 secondary 考考小雨今天该复习的错题",
  ]);
  const mine = goalCard({ ...goal(), id: "m1" }, now, tz, "zh-Hans", { ...store.practice("k1", today) });
  assert.equal(mine.blocks?.[0]?.type === "goal" && "who" in mine.blocks[0] ? mine.blocks[0].who : undefined, undefined);
  assert.deepEqual(mine.actions?.map((action) => `${action.title} ${action.style}`), ["复习这 1 道错题 primary"]);
});

test("卡上的字按他的语言：哪天、几次、错题、按钮和截止日期", () => {
  assert.deepEqual([today, "2026-10-29", "2026-10-27", "2026-10-31", "2026-11-10"].map((day) => dayLabel(day, today, "en-US")), ["today", "tomorrow", "yesterday", "Saturday", "Nov 10"]);
  assert.deepEqual([today, "2026-10-31", "2026-11-10"].map((day) => dayLabel(day, today, "ja-JP")), ["今日", "土曜日", "11月10日"]);
  const store = new GoalStore(migratedSql(GOAL_MIGRATIONS));
  const plan: PlanStep[] = [
    { day: "2026-10-27", what: "Grammar drills", status: "todo" },
    { day: today, what: "Read one passage", status: "done" },
    { day: "2026-10-29", what: "Listening set", status: "todo" },
  ];
  store.put({ ...goal(plan), title: "Pass N1 in December", deadline: "2026-12-06T09:00", nextStep: "Listening set" });
  store.addSession({ goalId: "n1", day: today, at: now.toISOString(), did: "Read one passage", minutes: 25, how: null });
  store.addMistakes("n1", [{ question: "q1", answer: "a1" }, { question: "q2", answer: "a2" }], "2026-10-27", now);
  assert.deepEqual(practiceBlocks(plan, store.practice("n1", today), today, "en-US"), [
    { type: "steps", items: [{ text: "Read one passage", detail: "Today", done: true }, { text: "Listening set", detail: "Tomorrow" }] },
    {
      type: "facts",
      rows: [
        { label: "This Week", value: "Practiced once, 25 min total" },
        { label: "Missed", value: "Grammar drills (yesterday)" },
        { label: "Mistakes", value: "2 to review today" },
      ],
    },
  ]);
  const ja = practiceBlocks(plan, store.practice("n1", today), today, "ja-JP")[1];
  assert.deepEqual(ja, { type: "facts", rows: [{ label: "今週", value: "1回練習、合計25分" }, { label: "できなかった", value: "昨日「Grammar drills」" }, { label: "間違いノート", value: "今日の復習は2問" }] });
  const card = goalCard(store.get("n1")!, now, tz, "en-US", store.practice("n1", today));
  const block = card.blocks?.[0];
  assert.equal(block?.type === "goal" ? block.deadline : undefined, "Sun, Dec 6, 9:00 AM");
  assert.deepEqual(card.actions?.map((action) => `${action.title} / ${action.value}`), ["Start Now / Let’s start now: Listening set", "Review 2 Mistakes / Quiz me on today’s review questions"]);
  const jaCard = goalCard(store.get("n1")!, now, tz, "ja-JP", store.practice("n1", today));
  assert.equal(jaCard.blocks?.[0]?.type === "goal" ? jaCard.blocks[0].deadline : undefined, "12月6日(日) 9:00");
  const zhCard = goalCard(store.get("n1")!, now, tz, "zh-Hans");
  assert.equal(zhCard.blocks?.[0]?.type === "goal" ? zhCard.blocks[0].deadline : undefined, "12月6日 周日 09:00");
  const review = store.week(store.get("n1")!, "2026-10-19");
  assert.equal(weekTitle("Pass N1", review, "en"), "Pass N1: no practice last week");
});

test("每周小结按他的语言：周几、没做成、几次", () => {
  const store = new GoalStore(migratedSql(GOAL_MIGRATIONS));
  const plan: PlanStep[] = [
    { day: "2026-10-20", what: "Grammar", status: "done" },
    { day: "2026-10-22", what: "Listening", status: "todo" },
  ];
  const g = goal(plan);
  store.put(g);
  store.addSession({ goalId: "n1", day: "2026-10-20", at: "2026-10-20T12:00:00Z", did: "Grammar", minutes: 30, how: null });
  const review = store.week(g, "2026-10-19");
  assert.equal(weekTitle("Pass N1", review, "en"), "Pass N1: practiced once last week");
  assert.deepEqual(weekBlocks(review, "en-US"), [
    { type: "steps", items: [{ text: "Grammar", detail: "Tuesday", done: true }, { text: "Listening", detail: "Thursday, missed" }] },
    { type: "facts", rows: [{ label: "Plan", value: "1 of 2 done" }, { label: "Practice", value: "Practiced once, 30 min total" }] },
  ]);
  assert.equal(weekTitle("N1", review, "es"), "N1: una práctica la semana pasada");
  assert.deepEqual(weekBlocks(review, "ko-KR")[0], { type: "steps", items: [{ text: "Grammar", detail: "화요일", done: true }, { text: "Listening", detail: "목요일, 못 함" }] });
});
