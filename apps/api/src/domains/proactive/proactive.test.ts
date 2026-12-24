import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedSql } from "@sofy/sql/testing";
import type { ShowCardInput } from "../tools/cards.ts";
import { fillPlan, gateMessage, inQuietHours, nextTidy, nextWake, parsePlan, planGapMessages, PROACTIVE_RULES, ProactiveStore, rhythmOf, slotTime, submitPlanTool, type AgendaItem, type Thread, PROACTIVE_MIGRATIONS } from "./proactive.ts";
import { regionOf, regionRhythm } from "./rhythm.ts";

const TZ = "Asia/Shanghai";
/** 卡的校验在 tools/cards.ts（线上传 parseCard），这里只要 key 和标题。 */
const readCard = (args: Record<string, unknown>): ShowCardInput => ({ title: String(args.title), ...(typeof args.key === "string" ? { key: args.key } : {}) });
/** 北京时间 → Date。 */
const bj = (local: string) => new Date(`${local}:00+08:00`);

test("说话不到五天按常人作息；够五天只拿来说明他醒着：晚的那几天推迟睡觉，起床不跟着他第一句话", () => {
  const now = bj("2026-10-26T12:00");
  // 只有三天，最后一句有早有晚，不能拿来推算睡觉时间。
  const owner = rhythmOf([bj("2026-10-24T10:20"), bj("2026-10-25T09:40"), bj("2026-10-25T22:10"), bj("2026-10-26T00:15"), bj("2026-10-26T11:05"), bj("2026-10-26T12:40")], now, TZ);
  assert.equal(owner.learned, false);
  assert.equal(owner.sleep, "23:30");
  // 五天都是 10 点左右开始、凌晨 0 点多说完最后一句：凌晨那句算前一天。
  const times = ["2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23", "2026-10-24"].flatMap((day) => {
    const next = new Date(bj(`${day}T00:00`).getTime() + 86_400_000).toISOString().slice(0, 10);
    return [bj(`${day}T10:00`), bj(`${day}T15:00`), bj(`${next}T00:15`)];
  });
  const rhythm = rhythmOf(times, now, TZ);
  assert.equal(rhythm.learned, true);
  // 10 点才开口不说明他 10 点才起：起床还按常人估。
  assert.equal(rhythm.wake, "07:30");
  assert.equal(rhythm.sleep, "00:45");
  assert.equal(rhythm.morning, "08:15");
  assert.equal(rhythm.evening, "22:45");
  assert.ok(inQuietHours(bj("2026-10-26T03:00"), rhythm, TZ));
  assert.ok(!inQuietHours(bj("2026-10-26T23:30"), rhythm, TZ));
  // 有几天只在白天说话，也不会把下午当成他睡觉的时候。
  const daytime = ["2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23", "2026-10-24"].map((day) => bj(`${day}T12:30`));
  assert.equal(rhythmOf(daytime, now, TZ).sleep, "23:30");
});

test("没有他自己的数据时按他所在地区的作息：东京、纽约、马德里各不一样", () => {
  assert.equal(regionOf("Asia/Tokyo", "en-US"), "JP");
  assert.equal(regionOf("America/New_York", "en-US"), "US");
  assert.equal(regionOf("America/Mexico_City", "es-MX"), "MX");
  assert.equal(regionOf("Europe/Paris", "zh-Hans"), "CN");
  assert.equal(regionOf("UTC", undefined), undefined);
  const monday = new Date("2026-10-26T03:00:00Z");
  const tokyo = rhythmOf([], monday, "Asia/Tokyo", [], { region: "JP" });
  assert.deepEqual([tokyo.wake, tokyo.sleep, tokyo.morning, tokyo.evening, tokyo.learned], ["06:45", "23:45", "07:30", "21:45", false]);
  const newYork = rhythmOf([], monday, "America/New_York", [], { region: "US" });
  assert.deepEqual([newYork.wake, newYork.sleep, newYork.evening], ["06:45", "23:00", "21:00"]);
  const madrid = rhythmOf([], monday, "Europe/Madrid", [], { region: "ES" });
  assert.deepEqual([madrid.wake, madrid.sleep, madrid.evening], ["07:30", "00:00", "22:00"]);
  // 不在表里的地区按大洲，什么都不知道按以前的默认。
  assert.deepEqual(regionRhythm("FR", "Europe/Paris"), { wake: "07:00", sleep: "23:00" });
  assert.deepEqual(regionRhythm(undefined, "UTC"), { wake: "07:30", sleep: "23:30" });
  assert.match(tokyo.summary, /按当地常见的 06:45 起/);
});

test("第一天就有健康里两周的睡眠：几点睡几点醒按真的来，周末晚起的那几天早上跟着晚", () => {
  const now = bj("2026-10-30T12:00"); // 周五
  // 工作日 0 点睡、07:00 醒；周末睡到 09:00。
  const nights = Array.from({ length: 14 }, (_, index) => {
    const wakeDay = new Date(bj("2026-10-17T12:00").getTime() + index * 86_400_000).toISOString().slice(0, 10);
    const weekend = [0, 6].includes(new Date(`${wakeDay}T12:00:00Z`).getUTCDay());
    const wake = bj(`${wakeDay}T${weekend ? "09:00" : "07:00"}`);
    return { bedtime: new Date(wake.getTime() - (weekend ? 9 : 7) * 3_600_000), wake };
  });
  // 一次午睡不算。
  nights.push({ bedtime: bj("2026-10-29T13:00"), wake: bj("2026-10-29T13:40") });
  const rhythm = rhythmOf([], now, TZ, [], { region: "CN", nights });
  assert.equal(rhythm.learned, true);
  assert.equal(rhythm.wake, "07:00");
  assert.equal(rhythm.sleep, "23:30");
  assert.equal(rhythm.morning, "07:15");
  assert.match(rhythm.summary, /最近 14 晚的睡眠/);
  assert.match(rhythm.summary, /周末晚 2 小时起/);
  // 周六早上 8 点他还睡着，那天的早上那期 09:15。
  assert.deepEqual(rhythm.days?.["2026-10-31"], { wake: "09:00", morning: "09:15" });
  assert.ok(inQuietHours(bj("2026-10-31T08:00"), rhythm, TZ));
  assert.ok(!inQuietHours(bj("2026-10-30T08:00"), rhythm, TZ));
  assert.deepEqual(nextWake(bj("2026-10-31T01:00"), rhythm, TZ), bj("2026-10-31T09:00"));
  assert.deepEqual(nextTidy(bj("2026-10-30T22:00"), rhythm, TZ), { at: bj("2026-10-31T09:15"), slot: "morning" });
});

test("没有睡眠记录也有步数：早上第一次走动算起床，夜里起来那几步不算；没有周末的数据估周末多睡一小时", () => {
  const now = bj("2026-10-28T12:00"); // 周三
  const hours: Date[] = [];
  for (const day of ["2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23", "2026-10-26", "2026-10-27"]) {
    hours.push(bj(`${day}T03:30`), bj(`${day}T06:30`), bj(`${day}T09:30`), bj(`${day}T18:30`));
  }
  const rhythm = rhythmOf([], now, TZ, [], { region: "CN", activeHours: hours });
  assert.equal(rhythm.wake, "06:30");
  assert.equal(rhythm.sleep, "23:30");
  assert.equal(rhythm.morning, "06:45");
  assert.match(rhythm.summary, /最近 6 天早上开始走动的时间/);
  // 周六不在接下来三天里；周五照常。
  assert.equal(rhythm.days, undefined);
  const friday = rhythmOf([], bj("2026-10-30T12:00"), TZ, [], { region: "CN", activeHours: hours });
  assert.deepEqual(friday.days?.["2026-10-31"], { wake: "07:30", morning: "07:45" });
  assert.match(friday.summary, /周末估计晚 1 小时起/);
});

test("说话、打开 App 只说明他醒着：比估的起得早就提早，比估的睡得晚就推迟", () => {
  const now = bj("2026-10-28T12:00");
  const opens = ["2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23", "2026-10-26", "2026-10-27"].flatMap((day) => [bj(`${day}T06:10`), bj(`${day}T23:50`)]);
  const rhythm = rhythmOf([], now, TZ, opens, { region: "CN" });
  assert.equal(rhythm.wake, "06:15");
  assert.equal(rhythm.sleep, "00:15");
  assert.equal(rhythm.morning, "06:30");
  assert.match(rhythm.summary, /他平时早上 06:15 就来过，夜里 23:45 还来过/);
});

test("手机日历里一早有安排：那天早上那期提前到开始前一小时，夜里三点的球赛不算", () => {
  const now = bj("2026-10-27T22:00"); // 周二晚上，晚上那期理过了
  const calendar = [
    { title: "去机场", start: bj("2026-10-28T07:30"), allDay: false },
    { title: "全天：出差", start: bj("2026-10-29T00:00"), allDay: true },
    { title: "湖人比赛", start: bj("2026-10-29T03:00"), allDay: false },
    { title: "下午开会", start: bj("2026-10-29T15:00"), allDay: false },
  ];
  const rhythm = rhythmOf([], now, TZ, [], { region: "CN", calendar });
  assert.deepEqual(rhythm.days, { "2026-10-28": { wake: "06:30", morning: "06:30" } });
  assert.equal(slotTime(rhythm, "2026-10-28", "morning"), "06:30");
  assert.equal(slotTime(rhythm, "2026-10-29", "morning"), "08:15");
  assert.deepEqual(nextTidy(now, rhythm, TZ), { at: bj("2026-10-28T06:30"), slot: "morning" });
  assert.ok(!inQuietHours(bj("2026-10-28T06:45"), rhythm, TZ));
  assert.match(rhythm.summary, /10-28 07:30 有「去机场」，那天早上提前到 06:30/);
});

test("下一次理主控台取最近的早上或晚上", () => {
  const rhythm = rhythmOf([], bj("2026-10-26T12:00"), TZ);
  assert.deepEqual(nextTidy(bj("2026-10-26T12:00"), rhythm, TZ), { at: bj("2026-10-26T21:30"), slot: "evening" });
  assert.deepEqual(nextTidy(bj("2026-10-26T22:00"), rhythm, TZ), { at: bj("2026-10-27T08:15"), slot: "morning" });
});

const item = (at: string, until: string, channel: "push" | "open" = "push"): AgendaItem => ({
  id: "a", at: bj(at).toISOString(), until: bj(until).toISOString(), kind: "message", channel, why: "x", status: "pending", createdAt: bj(at).toISOString(),
});

test("到点的消息：睡着挪到醒来，正在聊往后挪，够数了不说", () => {
  const rhythm = rhythmOf([], bj("2026-10-26T12:00"), TZ);
  const base = { timezone: TZ, rhythm, sentToday: 0, pushPerDay: 2 };
  assert.deepEqual(gateMessage(item("2026-10-26T20:00", "2026-10-26T22:00"), { ...base, now: bj("2026-10-26T20:00") }), { go: true });
  const night = gateMessage(item("2026-10-27T01:00", "2026-10-27T12:00"), { ...base, now: bj("2026-10-27T01:00") });
  assert.equal(night.go, false);
  assert.deepEqual(!night.go && night.later, bj("2026-10-27T07:30"));
  const chatting = gateMessage(item("2026-10-26T20:00", "2026-10-26T22:00"), { ...base, now: bj("2026-10-26T20:00"), lastUserAt: bj("2026-10-26T19:55") });
  assert.deepEqual(!chatting.go && chatting.later, bj("2026-10-26T20:30"));
  assert.equal(gateMessage(item("2026-10-26T20:00", "2026-10-26T22:00"), { ...base, now: bj("2026-10-26T20:00"), sentToday: 1, pushPerDay: 1 }).go, false);
  assert.equal(gateMessage(item("2026-10-26T20:00", "2026-10-26T22:00"), { ...base, now: bj("2026-10-26T20:00"), sentToday: 2 }).go, false);
  // 等他打开 App 才说的，不管他睡没睡。
  assert.equal(gateMessage(item("2026-10-27T01:00", "2026-10-27T12:00", "open"), { ...base, now: bj("2026-10-27T01:00") }).go, true);
});

test("计划交回的条目校验：过去的、太远的、缺字段的丢掉，刚过去几分钟的算现在", () => {
  const now = bj("2026-10-26T20:00");
  const plan = parsePlan(JSON.stringify({
    threads: [{ id: "sleep-early", kind: "habit", title: "早睡", targetTime: "23:00" }, { id: "Bad Id!" }],
    agenda: [
      { at: "2026-10-26T22:30", kind: "card", why: "睡前", card: { key: "bedtime", title: "差不多该收了", detail: "23:00 躺下", at: "2026-10-26T22:30", rank: 1 } },
      { at: "2026-10-26 19:55", kind: "message", channel: "open", why: "刚过去五分钟" },
      { at: "2026-10-26T08:00", kind: "message", why: "已经过去了" },
      { at: "2026-12-30T08:00", kind: "message", why: "太远" },
      { at: "2026-10-27T08:00", kind: "prep", why: "查结果" },
      { at: "2026-10-27T08:00", kind: "retire", why: "收掉", key: "bad-1026" },
    ],
  }), now, TZ, readCard);
  assert.deepEqual(plan.threads.map((thread) => thread.id), ["sleep-early"]);
  assert.deepEqual(plan.agenda.map((entry) => entry.kind), ["message", "card", "retire"]);
  assert.equal(plan.agenda[0]!.at, now.toISOString());
  assert.equal(plan.agenda[0]!.channel, "open");
  assert.equal(plan.agenda[1]!.card?.key, "bedtime");
  assert.equal(plan.dropped.length, 4);
});

test("待办整张换掉、做过的留着；划掉的卡当天不再出现；一天想的次数有上限", () => {
  const store = new ProactiveStore(migratedSql(PROACTIVE_MIGRATIONS));
  const now = bj("2026-10-26T20:00");
  const first = parsePlan(JSON.stringify({ agenda: [{ at: "2026-10-26T21:00", kind: "message", why: "a" }, { at: "2026-10-26T22:00", kind: "message", why: "b" }] }), now, TZ, readCard).agenda;
  store.replacePending(first);
  store.finish(store.pending()[0]!, "done", "说了", bj("2026-10-26T21:00"));
  assert.equal(store.sentToday("push", bj("2026-10-26T21:05"), TZ), 1);
  store.replacePending(parsePlan(JSON.stringify({ agenda: [{ at: "2026-10-27T08:00", kind: "card", why: "c", card: { key: "morning", title: "早" } }] }), now, TZ, readCard).agenda);
  assert.deepEqual(store.pending().map((entry) => entry.why), ["c"]);
  assert.equal(store.recent(5).length, 1);
  assert.equal(store.nextAlarm(now, { watch: true })?.toISOString(), bj("2026-10-27T08:00").toISOString());

  store.dismiss("bedtime", "差不多该收了", bj("2026-10-26T22:40"));
  assert.ok(store.dismissedToday("bedtime", bj("2026-10-26T23:00"), TZ));
  assert.ok(!store.dismissedToday("bedtime", bj("2026-10-27T22:00"), TZ));

  store.applyThreads([{ id: "bad", kind: "ritual", title: "世界赛", question: "支持哪队" }], now);
  store.applyThreads([{ id: "bad", asked: true, note: "他说支持 T1" }], bj("2026-10-26T21:00"));
  const thread = store.thread("bad")!;
  assert.equal(thread.title, "世界赛");
  assert.ok(thread.askedAt);
  assert.equal(thread.notes[0]?.text, "他说支持 T1");

  let claimed = 0;
  while (store.claimPlan(now, TZ)) claimed++;
  assert.equal(claimed, PROACTIVE_RULES.plansPerDay);
  assert.ok(store.claimPlan(bj("2026-10-27T09:00"), TZ));
});

test("对话里只放和他刚说的有关的线头", async () => {
  const { describeThreadsForChat } = await import("./proactive.ts");
  const threads = [
    { id: "sleep-early", kind: "habit" as const, title: "早睡", detail: "定了 23:00 躺", detailV: 6, notes: [], status: "open" as const, updatedAt: "" },
    { id: "bad", kind: "ritual" as const, title: "羽毛球世锦赛", detail: "都看第二天的回放", detailV: 6, notes: [], status: "open" as const, updatedAt: "" },
  ];
  assert.equal(describeThreadsForChat(threads, "周末想找部电影看，有推荐吗"), "");
  const mention = describeThreadsForChat(threads, "好累，想先看会儿回放放松一下");
  assert.ok(mention.includes("世锦赛") && !mention.includes("早睡"));
  // 分清他说的和猜的以前写的说明不给对话看：里面混着推出来的喜好。
  const old = describeThreadsForChat([{ ...threads[1]!, detail: "看回放，不要剧透", detailV: undefined }], "世锦赛今天打谁");
  assert.ok(old.includes("世锦赛") && !old.includes("剧透"));
  // 她自己猜的兴趣：一个「工作」对上不算；带上最近查到的一条。
  const interest = { id: "ai-work", kind: "interest" as const, title: "AI 在工作里怎么用", notes: [{ at: "2026-10-29T00:00:00Z", text: "查了「AI 设计 工作流」：\n  Figma 出了 AI 原型（Figma 博客，昨天）：一句话生成原型 原文 https://figma.com/blog/x" }], status: "open" as const, updatedAt: "" };
  assert.equal(describeThreadsForChat([interest], "今天工作好累"), "");
  const ai = describeThreadsForChat([interest], "AI 工作流你怎么看");
  assert.ok(ai.includes("2026-10-29 记下的") && ai.includes("Figma 博客") && !ai.includes("https://"));
});

test("有新东西深想，确认时浅想；上次想过以后没变化就不用重想", async () => {
  const { needsRethink, planDepth } = await import("./proactive.ts");
  assert.deepEqual(planDepth("chat"), { effort: "medium" });
  assert.deepEqual(planDepth("prep"), { effort: "medium" });
  assert.deepEqual(planDepth("due"), { effort: "low" });
  assert.deepEqual(planDepth("health"), { effort: "low" });
  const planned = bj("2026-10-26T20:00");
  assert.equal(needsRethink(undefined, bj("2026-10-26T20:10"), {}), true);
  assert.equal(needsRethink(planned, bj("2026-10-26T22:40"), { lastUserAt: bj("2026-10-26T19:50") }), false);
  assert.equal(needsRethink(planned, bj("2026-10-26T22:40"), { lastUserAt: bj("2026-10-26T22:10") }), true);
  assert.equal(needsRethink(planned, bj("2026-10-27T07:30"), { lastHealthAt: bj("2026-10-27T07:00") }), true);
  assert.equal(needsRethink(planned, bj("2026-10-27T09:00"), {}), true);
});

test("他安静下来以后：三天内算还在用，之后按他平时的节奏越找越稀，三周后停", async () => {
  const { isActive, quietCheckDays, quietCheckDue, rhythmOf } = await import("./proactive.ts");
  const now = bj("2026-11-05T09:00");
  assert.ok(isActive(bj("2026-11-03T10:00"), now));
  assert.ok(!isActive(bj("2026-11-02T08:00"), now));
  assert.ok(!isActive(undefined, now));
  // 天天来的人：第 3、6、12 天各想一次，之后不再找；两三天来一次的人：第 6、12 天。
  assert.deepEqual(quietCheckDays(1), [3, 6, 12]);
  assert.deepEqual(quietCheckDays(3), [6, 12]);
  assert.equal(quietCheckDue(3, 1, 0), true);
  assert.equal(quietCheckDue(5, 1, 1), false);
  assert.equal(quietCheckDue(30, 1, 3), false);
  // 平时多久来一次按他最后出现之前的两周算：天天来、然后消失了十天，还是「天天来」。
  const daily = Array.from({ length: 10 }, (_, index) => new Date(bj("2026-10-17T21:00").getTime() + index * 86_400_000));
  assert.equal(rhythmOf(daily, bj("2026-11-05T09:00"), TZ).usualGapDays, 1.4);
});

test("待办：原有的不写也保留，cancel 才撤；写了同一件事算改写", async () => {
  const { mergeAgenda } = await import("./proactive.ts");
  const now = bj("2026-10-26T13:00");
  const pending = parsePlan(JSON.stringify({ agenda: [
    { at: "2026-10-26T22:45", kind: "message", thread: "sleep-early", why: "睡前一句" },
    { at: "2026-10-27T20:00", kind: "prep", thread: "bad", query: "RED 第四轮" },
    { at: "2026-10-28T20:00", kind: "message", channel: "open", thread: "watch", why: "三晚到了" },
  ] }), now, TZ, readCard).agenda;
  const plan = parsePlan(JSON.stringify({
    agenda: [{ at: "2026-10-26T22:50", kind: "message", thread: "sleep-early", why: "改写的睡前一句" }, { at: "2026-10-26T13:00", kind: "prep", thread: "bad", query: "RED OWL 结果" }],
    cancel: [`#${pending[2]!.id.slice(0, 6)}`],
  }), now, TZ, readCard);
  const merged = mergeAgenda(pending, plan);
  assert.deepEqual(merged.map((item) => item.why), ["RED OWL 结果", "改写的睡前一句", "RED 第四轮"]);
});

test("只给了日子的待办不丢：今天的就是现在", () => {
  const now = bj("2026-10-26T12:40");
  const plan = parsePlan(JSON.stringify({ agenda: [{ at: "2026-10-26", kind: "card", card: { key: "watch-night-2", title: "今晚第二晚戴表" } }] }), now, TZ, readCard);
  assert.equal(plan.dropped.length, 0);
  assert.equal(plan.agenda[0]?.at, now.toISOString());
});

test("替他盯着的事：下一个时刻过了、之后没查过的才去查；查过以后闹钟不再为它响", async () => {
  const { fetchQuery, threadsToFetch } = await import("./proactive.ts");
  const store = new ProactiveStore(migratedSql(PROACTIVE_MIGRATIONS));
  const now = bj("2026-10-26T14:00");
  store.applyThreads([
    { id: "red", kind: "ritual", title: "RED 的比赛", query: "RED 英雄联盟 世界赛 赛果", nextAt: bj("2026-10-26T03:00").toISOString() },
    { id: "moutai", kind: "watch", title: "茅台三季报", query: "贵州茅台 三季报", nextAt: bj("2026-10-29T18:00").toISOString() },
    { id: "sleep", kind: "habit", title: "早睡", nextAt: bj("2026-10-26T13:00").toISOString() },
  ], bj("2026-10-25T12:00"));
  // 刚开始盯的两件（没查过）都马上看一眼最近的消息；没有 query 的（早睡）不查。
  const due = threadsToFetch(store.threads(), now);
  assert.deepEqual(due.map((thread) => thread.id).sort(), ["moutai", "red"]);
  assert.equal(fetchQuery(due.find((thread) => thread.id === "red")!, TZ, now), "RED 英雄联盟 世界赛 赛果 10月26日");
  assert.equal(fetchQuery(due.find((thread) => thread.id === "moutai")!, TZ, now), "贵州茅台 三季报 10月26日");
  // 英文的搜索词带英文日子，不再加「10月26日」。
  assert.equal(fetchQuery({ ...due.find((thread) => thread.id === "red")!, query: "Dodgers game result" }, TZ, now, "en"), "Dodgers game result October 26");
  store.markChecked("moutai", undefined, now);
  // 还没查过的马上查，闹钟排在一分钟以后（不排在过去，免得连着响）；他这几天没来，盯着的事不算闹钟。
  assert.equal(store.nextAlarm(now, { watch: true })?.getTime(), now.getTime() + 60_000);
  assert.equal(store.nextAlarm(now, { watch: false }), null);
  // 查过一次以后，下一个时刻到了才再查。
  store.markChecked("red", "查了：RED 1:0 OWL", now);
  assert.equal(threadsToFetch(store.threads(), now).length, 0);
  assert.equal(threadsToFetch(store.threads(), bj("2026-10-29T18:05")).map((thread) => thread.id).join(), "moutai");
  assert.equal(store.thread("red")?.notes[0]?.text, "查了：RED 1:0 OWL");
  assert.equal(store.nextAlarm(now, { watch: true })?.toISOString(), bj("2026-10-29T18:00").toISOString());
  // 过了 nextAt 他又不在用：不为它叫醒（以前闹钟排在过去，一秒响几十次）。
  assert.equal(store.nextAlarm(bj("2026-10-30T09:00"), { watch: false }), null);
});

test("排着的计划并成一次：说法取更要紧的，深想和编一期的时段都留着", async () => {
  const { mergePlanRequests } = await import("./proactive.ts");
  assert.deepEqual(mergePlanRequests({ trigger: "open", deep: false }, { trigger: "open", deep: false }), { trigger: "open", deep: false });
  assert.deepEqual(mergePlanRequests({ trigger: "open", deep: true }, { trigger: "prep", deep: false }), { trigger: "prep", deep: true });
  assert.deepEqual(mergePlanRequests({ trigger: "tidy", slot: "morning", deep: false }, { trigger: "chat", deep: false }), { trigger: "tidy", slot: "morning", deep: false });
  assert.deepEqual(mergePlanRequests({ trigger: "due", deep: false }, { trigger: "tidy", slot: "evening", deep: false }), { trigger: "tidy", slot: "evening", deep: false });
});

test("查回来的标题笔记里都有就不算新消息，日期后缀变了也一样", async () => {
  const { hasNewFindings } = await import("./proactive.ts");
  const thread = { notes: [{ at: "2026-10-26T12:00:00Z", text: "查了「世锦赛 RED」：\n  RED 2:1 胜 OWL（2 天前）：瑞士轮第三轮……\n  第四轮抽签出炉（1 天前）：RED 对阵 T1" }] };
  assert.equal(hasNewFindings(thread, ["RED 2:1 胜 OWL（3 天前）：瑞士轮第三轮……", "第四轮抽签出炉（2 天前）：RED 对阵 T1"]), false);
  assert.equal(hasNewFindings(thread, ["RED 2:1 胜 OWL（3 天前）：……", "RED 晋级八强（今天）：……"]), true);
  assert.equal(hasNewFindings({ notes: [] }, ["随便一条（今天）：……"]), true);
  assert.equal(hasNewFindings(undefined, ["随便一条（今天）：……"]), true);
  assert.equal(hasNewFindings(thread, []), false);
  // 有原文网址就按网址比：同一个赛事的每日战报标题开头一样，网址不一样就是新的。
  const linked = { notes: [{ at: "2026-10-26T00:00:00Z", text: "查了「RED」：\n  RED 战报（今天）：…… 原文 https://a.com/1" }] };
  assert.equal(hasNewFindings(linked, ["RED 战报（1 天前）：…… 原文 https://a.com/1"]), false);
  assert.equal(hasNewFindings(linked, ["RED 战报（今天）：…… 原文 https://a.com/2"]), true);
});

// 查到的每条后面带原文网址，笔记从中间截断会截出半个网址，写卡时照抄成打不开的链接。
test("查到的写进笔记一条一条整着放，放不下的整条不要，有没有新消息只比放进去的", async () => {
  const { hasNewFindings, searchNote } = await import("./proactive.ts");
  const line = (n: number) => `第 ${n} 条消息（DoNews 专栏，2026-10-26，2 天前）：${"摘要".repeat(110)} 原文 https://www.donews.com/news/detail/4/${n}.html`;
  const lines = [1, 2, 3, 4, 5, 6].map(line);
  const note = searchNote("Anthropic 公开课", lines);
  assert.ok(note.text.length <= 1600);
  assert.ok(note.kept.length >= 3 && note.kept.length < 6, String(note.kept.length));
  assert.ok(note.text.endsWith(".html"));
  assert.deepEqual(note.text.split("\n").slice(1).map((row) => row.trim()), note.kept);
  // 放不下的那条下次查回来不算新的，不为它再想一遍。
  const thread = { notes: [{ at: "2026-10-28T00:00:00Z", text: note.text }] };
  assert.equal(hasNewFindings(thread, searchNote("Anthropic 公开课", lines).kept), false);
});

test("心跳：他说了话、他托付的事查到了新东西就直接认真想，Sofy 猜的兴趣和别的动静交给看一眼", async () => {
  const { mustThink } = await import("./proactive.ts");
  const thread = (id: string, kind: "watch" | "interest") => ({ id, kind, title: id, notes: [], status: "open" as const, updatedAt: "2026-10-27T00:00:00Z" });
  const threads = [thread("moutai", "watch"), thread("ai-news", "interest")];
  assert.deepEqual(mustThink([{ kind: "found", thread: "ai-news", text: "查到了新东西" }, { kind: "other", text: "他划掉了卡" }], threads), []);
  assert.deepEqual(mustThink([{ kind: "found", thread: "moutai", text: "查到了：营收 1312 亿" }], threads).map((entry) => entry.about), ["moutai"]);
  // 查到的内容不抄进理由。
  assert.ok(!mustThink([{ kind: "found", thread: "moutai", text: "查到了：营收 1312 亿" }], threads)[0]!.why.includes("1312"));
  assert.deepEqual(mustThink([{ kind: "said", text: "他说了几句" }, { kind: "found", thread: "moutai", text: "查到了" }], threads).map((entry) => entry.about), ["chat", "moutai"]);
});

test("看一眼只认已有的线头和 chat，最多两件", async () => {
  const { parseGlance } = await import("./proactive.ts");
  const threads = [{ id: "sleep-early", kind: "habit" as const, title: "早睡", notes: [], status: "open" as const, updatedAt: "2026-10-27T00:00:00Z" }];
  assert.deepEqual(parseGlance(JSON.stringify({ focus: [{ about: "[sleep-early]", why: "手表" }, { about: "nope", why: "-" }, { about: "chat", why: "-" }, { about: "sleep-early", why: "重复" }] }), threads).map((entry) => entry.about), ["sleep-early", "chat"]);
  assert.deepEqual(parseGlance(JSON.stringify({ focus: [] }), threads), []);
});

test("认真想一件事只给那件事的线头和待办，想刚才的对话时给全", async () => {
  const { focusInput } = await import("./proactive.ts");
  const thread = (id: string) => ({ id, kind: "watch" as const, title: id, notes: [], status: "open" as const, updatedAt: "2026-10-27T00:00:00Z" });
  const item = (id: string, thread?: string) => ({ id, at: "2026-10-27T10:00:00Z", until: "2026-10-27T12:00:00Z", kind: "message" as const, why: "-", status: "pending" as const, createdAt: "2026-10-27T00:00:00Z", ...(thread ? { thread } : {}) });
  const input = { threads: [thread("a"), thread("b")], pending: [item("1", "a"), item("2", "b"), item("3")], unreported: ["a", "b"] } as unknown as Parameters<typeof focusInput>[0];
  const one = focusInput(input, [{ about: "a", why: "查到了" }]);
  assert.deepEqual(one.threads.map((entry) => entry.id), ["a"]);
  assert.deepEqual(one.pending.map((entry) => entry.id), ["1"]);
  assert.deepEqual(one.unreported, ["a"]);
  assert.match(one.otherThreads ?? "", /\[b\]/);
  const chat = focusInput(input, [{ about: "chat", why: "他说了话" }]);
  assert.equal(chat.threads.length, 2);
  assert.equal(chat.pending.length, 3);
});

test("午间心跳在早晚两次理主控台的正中间", async () => {
  const { nextMidday } = await import("./proactive.ts");
  const rhythm = { wake: "08:00", sleep: "23:30", morning: "08:30", evening: "21:30", learned: true, usualGapDays: 1, summary: "" };
  assert.equal(nextMidday(bj("2026-10-27T09:00"), rhythm, TZ).toISOString(), bj("2026-10-27T15:00").toISOString());
  assert.equal(nextMidday(bj("2026-10-27T16:00"), rhythm, TZ).toISOString(), bj("2026-10-28T15:00").toISOString());
});

test("排着的心跳和全盘想并在一起时全盘想", async () => {
  const { mergePlanRequests } = await import("./proactive.ts");
  assert.deepEqual(mergePlanRequests({ trigger: "chat", deep: false, beat: true }, { trigger: "prep", deep: false, beat: true }), { trigger: "prep", deep: false, beat: true });
  assert.deepEqual(mergePlanRequests({ trigger: "chat", deep: false, beat: true }, { trigger: "tidy", slot: "evening", deep: false }), { trigger: "tidy", slot: "evening", deep: false });
});

test("计划缺了一块只补那一块：第一次交的原样放回对话里（带上思考），工具结果说清缺什么、别的不用重交", () => {
  const thread = { id: "red-final", title: "RED 世界赛" } as Thread;
  const [assistant, tool] = planGapMessages({ id: "call_7", arguments: '{"agenda":[]}', reasoning: "想过了" }, [thread], true);
  assert.equal(assistant?.role, "assistant");
  assert.ok(assistant?.role === "assistant" && assistant.tool_calls?.[0]?.id === "call_7" && assistant.tool_calls[0].function.arguments === '{"agenda":[]}');
  assert.ok(assistant?.role === "assistant" && assistant.reasoning_content === "想过了");
  assert.ok(tool?.role === "tool" && tool.tool_call_id === "call_7");
  const nudge = String(tool?.content);
  assert.ok(nudge.includes("「RED 世界赛」") && nudge.includes("edition") && nudge.includes("别的不用重交"));
  assert.ok(!nudge.includes("整个 submit_plan"));
});

test("补交的并进第一次交的：同一个 key 的卡以补交的为准，别的照旧，一期用补交的；补交里多交的话和线头不收", () => {
  const now = bj("2026-11-05T08:00");
  const first = parsePlan(JSON.stringify({
    agenda: [
      { at: "2026-11-05T08:00", kind: "card", card: { key: "weather", title: "今天有雨" } },
      { at: "2026-11-05T09:00", kind: "message", channel: "open", why: "问一句面试" },
    ],
    summary: "早上理了一遍",
  }), now, TZ, readCard);
  const patch = parsePlan(JSON.stringify({
    agenda: [
      { at: "2026-11-05T08:00", kind: "card", card: { key: "red-final", title: "RED 3-1 进四强" } },
      { at: "2026-11-05T08:00", kind: "card", card: { key: "weather", title: "今天下午有雨" } },
      { at: "2026-11-05T09:00", kind: "message", channel: "open", why: "问一句面试" },
    ],
    threads: [{ id: "red-final", note: "3-1" }],
    edition: { lead: "RED 进四强了", keys: ["red-final", "weather"] },
  }), now, TZ, readCard);
  const merged = fillPlan(first, patch);
  assert.deepEqual(merged.agenda.map((item) => item.card?.title ?? item.why), ["RED 3-1 进四强", "今天下午有雨", "问一句面试"]);
  assert.equal(merged.threads.length, 0);
  assert.equal(merged.edition?.lead, "RED 进四强了");
  assert.equal(merged.summary, "早上理了一遍");
  assert.ok(merged.dropped.some((entry) => entry.includes("多交的 2 样")));
});

test("计划里的卡：blocks 只给点开没有报告的 do、track 写，know、decide、keep 的详情由 card-report 在他点开时写", () => {
  const tool = submitPlanTool({ properties: { key: {}, title: {}, face: {}, finds: {}, blocks: {}, job: {}, kind: {} } });
  const agenda = (tool.function.parameters.properties as Record<string, { items: { properties: Record<string, { properties: Record<string, unknown> }> } }>).agenda!;
  const card = agenda.items.properties.card!.properties;
  assert.ok("face" in card && "finds" in card && "blocks" in card);
});

test("他在长期页自己约的下一次，钟点过去以前计划那一步不改", () => {
  const store = new ProactiveStore(migratedSql(PROACTIVE_MIGRATIONS));
  const now = bj("2026-11-08T20:00");
  store.applyThreads([{ id: "show", kind: "interest", title: "做节目" }], now);
  store.saveThread({ ...store.thread("show")!, nextAt: bj("2026-11-10T20:00").toISOString(), mine: { fields: ["nextAt"] } });
  store.applyThreads([{ id: "show", nextAt: bj("2026-11-09T09:00").toISOString() }], now);
  assert.equal(store.thread("show")?.nextAt, bj("2026-11-10T20:00").toISOString());
  store.applyThreads([{ id: "show", nextAt: bj("2026-11-12T09:00").toISOString() }], bj("2026-11-11T08:00"));
  assert.equal(store.thread("show")?.nextAt, bj("2026-11-12T09:00").toISOString(), "过了那个钟点照计划改");
});
