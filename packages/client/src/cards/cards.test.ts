import assert from "node:assert/strict";
import { test } from "node:test";
import type { CardBody } from "@sofy/protocol";
import { barsOf, cardAnatomy, leadingNumber, type AnatomyLabels } from "./anatomy.ts";
import { jacketIndex, peopleCount, ratingText, starFills } from "./books.ts";
import { eventCore, guessObject, guessTone, isCompletion, streakOf } from "./event.ts";
import { continuationParts, extraBlocks, foldScale, hasMore, isInteractive, showsFoldHint, tapOf, textFolds } from "./fold.ts";
import { charCount, firstChar, readCard, searchBlocks } from "./model.ts";
import { countdownUntil, dayWord, daysFromToday, firstDayOfWeek, isoDay, updatedAt, weekOf } from "./time.ts";

const card = (body: Omit<CardBody, "type">) => readCard({ type: "card", ...body });

const labels: AnatomyLabels = {
  daysUnit: "天",
  until: (deadline) => `到 ${deadline}`,
  today: "就是今天",
  elapsed: (percent) => `时间过了 ${percent}%`,
  recorded: "记下那天",
};

const words = { today: "今天", tonight: "今晚", tomorrow: "明天", tomorrowNight: "明晚", dayAfter: "后天" };

test("读卡：subtitle 当详情，times 当时间行，步骤的 when 当详情，认不出的块、按钮、贴纸跳过", () => {
  const read = readCard({
    type: "card",
    title: "周末",
    subtitle: "旧字段",
    sticker: { kind: "wobble" } as never,
    blocks: [
      { type: "times", rows: [{ time: "09:00", title: "早饭" }] },
      { type: "steps", items: [{ text: "订票", when: "今晚", done: true }, { text: "收拾" }] },
      { type: "chart", nodes: [] } as never,
      { type: "rows", rows: [{ time: "10:00" }] } as never,
    ],
    actions: [
      { id: "a", title: "好", style: "primary", do: "reply" },
      { id: "b", title: "飞", style: "secondary", do: "teleport" } as never,
    ],
    object: { name: "Moon!" },
  });
  assert.equal(read.detail, "旧字段");
  assert.equal(read.sticker, undefined);
  assert.equal(read.object, undefined);
  assert.deepEqual(read.blocks, [
    { type: "rows", rows: [{ time: "09:00", title: "早饭" }] },
    { type: "steps", items: [{ text: "订票", detail: "今晚", done: true }, { text: "收拾", done: false }] },
  ]);
  assert.deepEqual(read.actions.map((action) => [action.id, action.primary, action.verb]), [["a", true, "reply"]]);
});

test("读卡：日程、提醒、更新时间读成 Date，读不出来的当没有", () => {
  const read = card({
    title: "牙医",
    event: { title: "牙医", start: "2026-10-28T06:00:00.000Z", end: "2026-10-28T07:00:00Z", allDay: false, timezone: "Asia/Shanghai", added: false },
    remind: { at: "昨天", text: "去" },
    updatedAt: "2026-10-28T05:00:00Z",
  });
  assert.equal(read.event?.start.toISOString(), "2026-10-28T06:00:00.000Z");
  assert.equal(read.remind, undefined);
  assert.equal(read.updatedAt?.toISOString(), "2026-10-28T05:00:00.000Z");
});

test("字数按看到的字数，表情算一个", () => {
  assert.equal(charCount("周三👨‍👩‍👧好"), 4);
  assert.equal(firstChar("👨‍👩‍👧家"), "👨‍👩‍👧");
  assert.equal(firstChar("设计"), "设");
});

test("值以数字开头才算数，柱子取最大的那根，一样大取前一根", () => {
  assert.equal(leadingNumber(" 6,800 元"), 6800);
  assert.equal(leadingNumber("6.8k"), 6.8);
  assert.equal(leadingNumber("约 7 小时"), null);
  assert.equal(leadingNumber("."), null);
  const bars = barsOf([
    { label: "周一", value: "7" },
    { label: "周二", value: "7" },
    { label: "周三", value: "4.1" },
  ]);
  assert.equal(bars?.kind === "bars" ? bars.focus : -1, 0);
  assert.equal(barsOf([{ label: "只有", value: "1" }]), null);
});

test("读卡：步骤画成步骤图，主角是第一个没做完的；全是数的事实画成柱子，有关键数字时主角是那根", () => {
  const plan = cardAnatomy(card({ title: "交稿", blocks: [{ type: "steps", items: [{ text: "定方向", done: true }, { text: "出稿" }] }] }), labels);
  assert.equal(plan.eyebrow, "chart.flow");
  assert.deepEqual(plan.chart?.kind === "flow" ? plan.chart.focus : undefined, 1);
  assert.deepEqual(plan.textBlocks, []);

  const sleep = cardAnatomy(
    card({
      title: "周三为什么睡得最少？",
      blocks: [
        { type: "figure", value: "4.1", unit: "小时", caption: "比其他天少 2.3" },
        { type: "facts", rows: [{ label: "周一", value: "6.8" }, { label: "周二", value: "7.1" }, { label: "周三", value: "4.1" }] },
      ],
    }),
    labels,
  );
  assert.deepEqual(sleep.key, { value: "4.1", unit: "小时", note: "比其他天少 2.3" });
  assert.equal(sleep.chart?.kind === "bars" ? sleep.chart.focus : -1, 2);
  assert.equal(sleep.eyebrow, "chart.bars");
});

test("读卡：在追的事，还剩几天是关键数字，长线的事画进度，眉是倒计时；两周内不画进度", () => {
  const goal = cardAnatomy(card({ key: "goal-ielts", title: "雅思", blocks: [{ type: "goal", daysLeft: 44, deadline: "12月6日 周六", elapsed: 0.38 }] }), labels);
  assert.deepEqual(goal.key, { value: "44", unit: "天", note: "到 12月6日 周六" });
  assert.deepEqual(goal.chart, { kind: "track", progress: 0.38, lead: "时间过了 38%", start: "记下那天", end: "12月6日 周六" });
  assert.equal(goal.eyebrow, "countdown");
  assert.equal(goal.textBlocks.length, 1);

  const soon = cardAnatomy(card({ title: "面试", blocks: [{ type: "goal", daysLeft: 3, elapsed: 0.9 }] }), labels);
  assert.equal(soon.chart, null);
  const plan = cardAnatomy(card({ title: "游泳", blocks: [{ type: "goal", next: { when: "周二" } }] }), labels);
  assert.equal(plan.eyebrow, "plan");
  assert.equal(plan.key, null);
});

test("读卡：上周小结的步骤图没有主角，眉写上周小结；只有详情的卡眉是备忘", () => {
  const week = cardAnatomy(card({ key: "week-ielts", title: "上周", blocks: [{ type: "steps", items: [{ text: "a" }, { text: "b" }] }] }), labels);
  assert.equal(week.eyebrow, "weekly");
  assert.equal(week.chart?.kind === "flow" ? week.chart.focus : 0, null);
  assert.equal(cardAnatomy(card({ title: "记一下", detail: "就一句" })).eyebrow, "text");
  assert.equal(cardAnatomy(card({ title: "空的" })).eyebrow, null);
});

test("折叠：卡面之外有东西才能点；只有一个去那儿的按钮时点卡就是按它", () => {
  const short = card({ title: "去大阪", blocks: [{ type: "list", items: [{ text: "护照" }, { text: "插头" }] }] });
  assert.equal(hasMore(short), false);
  assert.equal(isInteractive(short), false);

  const long = card({ title: "去大阪", blocks: [{ type: "list", items: Array.from({ length: 7 }, (_, index) => ({ text: `第 ${index} 样` })) }] });
  assert.equal(tapOf(long).kind, "more");
  assert.equal(showsFoldHint(long), true);

  const facts = card({ title: "房子", blocks: [{ type: "facts", rows: Array.from({ length: 6 }, (_, index) => ({ label: `第${index}`, value: "一样" })) }] });
  assert.equal(hasMore(facts), true);
  assert.equal(showsFoldHint(facts), false);

  const link = card({ title: "原文", actions: [{ id: "o", title: "看原文", style: "primary", do: "open", value: "https://example.com" }] });
  const tap = tapOf(link);
  assert.equal(tap.kind === "perform" ? tap.action.id : "", "o");
});

test("折叠：只露名字的方块，有按钮、有内容、详情长才能点", () => {
  assert.equal(hasMore(card({ size: "tile", title: "快递到了", detail: "东门丰巢 4208" }), "summary"), false);
  assert.equal(hasMore(card({ size: "tile", title: "睡眠", blocks: [{ type: "figure", value: "6.4" }] }), "summary"), true);
  assert.equal(hasMore(card({ size: "tile", title: "周会", actions: [{ id: "a", title: "好", style: "primary", do: "reply" }] }), "summary"), true);
  assert.equal(hasMore(card({ size: "tile", title: "提醒", detail: "这句详情很长很长很长很长很长很长很长很长很长很长" }), "summary"), true);
});

test("事卡：卡面之外是别的块和地点备注，连续天数不算；收着那一行列出还有什么", () => {
  const dentist = card({
    title: "牙医复查",
    remind: { at: "2026-10-28T06:00:00Z", text: "去" },
    event: { title: "牙医复查", start: "2026-10-28T06:00:00Z", end: "2026-10-28T07:00:00Z", allDay: false, timezone: "Asia/Shanghai", added: false, location: "仁爱医院" },
    blocks: [
      { type: "facts", rows: [{ label: "连续", value: "6 天" }] },
      { type: "rows", rows: [{ time: "13:30", title: "出门" }, { time: "14:00", title: "到" }] },
      { type: "text", text: "带片子" },
    ],
  });
  const extra = extraBlocks(dentist, "card", { location: "地点", notes: "备注" });
  assert.deepEqual(extra.map((block) => block.type), ["rows", "text", "facts"]);
  assert.deepEqual(continuationParts(extra, "地点"), [{ kind: "rows", count: 2 }, { kind: "text" }, { kind: "location" }]);
  assert.equal(streakOf(dentist), 6);
});

test("事卡：钟、日历、取件码贴纸，日程，提醒才是事卡；在追的事、一段日子不是", () => {
  assert.equal(eventCore(card({ title: "记一下" })), null);
  assert.equal(eventCore(card({ title: "雅思", key: "goal-x", sticker: { kind: "clock", time: "20:00" } })), null);
  const ticket = eventCore(card({ title: "快递到了", sticker: { kind: "ticket", code: "4208" } }));
  assert.deepEqual(ticket?.time, { kind: "text", text: "4208" });
  assert.equal(ticket?.isTicket, true);
  assert.equal(ticket?.tone, "life");
  const day = eventCore(card({ title: "周会", sticker: { kind: "calendar", date: "2026-10-30" } }));
  assert.equal(day?.allDay, true);
  assert.equal(day?.time.kind, "day");
  const series = eventCore(card({ title: "世界赛", at: new Date(2026, 9, 24).toISOString(), sticker: { kind: "calendar", date: "2026-11-15" } }));
  assert.equal(series, null);
  const event = eventCore(card({ title: "游泳", event: { title: "游泳", start: "2026-10-28T12:00:00Z", end: "2026-10-28T13:00:00Z", allDay: false, timezone: "Asia/Shanghai", added: false } }));
  assert.equal(event?.zone, "Asia/Shanghai");
  assert.equal(event?.tone, "sport");
});

test("任务色、物件按名字猜，越具体的词越先", () => {
  assert.equal(guessTone("睡前读《被讨厌的勇气》"), "study");
  assert.equal(guessTone("早上跑 5 公里"), "sport");
  assert.equal(guessTone("Bedtime"), "rest");
  assert.equal(guessTone("交房租"), "life");
  assert.equal(guessObject("字节二面"), "document");
  assert.equal(guessObject("快递到了"), "gift");
  assert.equal(guessObject("给妈妈打电话"), "phone");
  // 补了 house：房租有物件了。
  assert.equal(guessObject("交房租"), "house");
  assert.equal(guessObject("练吉他"), "guitar");
  assert.equal(guessObject("毕业论文答辩"), "gradcap");
  assert.equal(guessObject("早起打卡"), "clock");
  assert.equal(guessObject("周末去寺里看看"), "plane");
  assert.equal(guessObject("存钱"), "coins");
  assert.equal(guessObject("做瑜伽"), "dumbbell");
  assert.equal(guessObject("聊天"), null);
  assert.equal(isCompletion("读完了"), true);
  assert.equal(isCompletion("Mark done"), true);
  assert.equal(isCompletion("晚点再说"), false);
});

test("还有多久：一小时以内数分钟，一天以内几小时几分（不到 5 分不写），过了一小时就不说了", () => {
  const now = new Date("2026-10-28T08:00:00Z");
  const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
  assert.deepEqual(countdownUntil(at(0.5), now), { kind: "minutes", minutes: 1 });
  assert.deepEqual(countdownUntil(at(42), now), { kind: "minutes", minutes: 42 });
  assert.deepEqual(countdownUntil(at(200), now), { kind: "hours", hours: 3, minutes: 20 });
  assert.deepEqual(countdownUntil(at(183), now), { kind: "hours", hours: 3, minutes: 0 });
  assert.deepEqual(countdownUntil(at(3 * 24 * 60 + 5), now), { kind: "days", days: 3 });
  assert.deepEqual(countdownUntil(at(-30), now), { kind: "started" });
  assert.equal(countdownUntil(at(-61), now), null);
});

test("哪天：按日程的时区算今晚、明天、周几、几月几号", () => {
  const now = new Date("2026-10-28T08:00:00Z"); // 上海 16:00，周三
  const zone = "Asia/Shanghai";
  assert.equal(dayWord(new Date("2026-10-28T13:30:00Z"), zone, now, "zh-CN", words), "今晚");
  assert.equal(dayWord(new Date("2026-10-28T09:00:00Z"), zone, now, "zh-CN", words), "今天");
  assert.equal(dayWord(new Date("2026-10-29T12:00:00Z"), zone, now, "zh-CN", words), "明晚");
  assert.equal(dayWord(new Date("2026-10-30T01:00:00Z"), zone, now, "zh-CN", words), "后天");
  assert.equal(dayWord(new Date("2026-10-31T01:00:00Z"), zone, now, "zh-CN", words), "周六");
  assert.equal(dayWord(new Date("2026-10-31T01:00:00Z"), zone, now, "en-US", words), "Saturday");
  assert.equal(dayWord(new Date("2026-11-06T01:00:00Z"), zone, now, "zh-CN", words), "11月6日");
  assert.equal(daysFromToday(new Date("2026-10-28T17:00:00Z"), zone, now), 1);
  assert.equal(daysFromToday(new Date("2026-10-28T17:00:00Z"), "UTC", now), 0);
});

test("更新时间：刚改的、今天几点、昨天几点、哪天", () => {
  const now = new Date(2026, 9, 28, 16, 0);
  assert.deepEqual(updatedAt(new Date(2026, 9, 28, 15, 59, 30), now, "zh-CN"), { kind: "justNow" });
  assert.deepEqual(updatedAt(new Date(2026, 9, 28, 9, 5), now, "zh-CN"), { kind: "today", time: "09:05" });
  assert.deepEqual(updatedAt(new Date(2026, 9, 27, 21, 0), now, "en-US"), { kind: "yesterday", time: "9:00 PM" });
  assert.deepEqual(updatedAt(new Date(2026, 9, 20, 9, 0), now, "zh-CN"), { kind: "day", day: "10月20日" });
});

test("一周从这个地区的第一天排起，排的是这件事所在的那一周", () => {
  assert.equal(firstDayOfWeek("zh-CN"), 1);
  assert.equal(firstDayOfWeek("en-US"), 7);
  const now = new Date(2026, 9, 25, 10); // 周日
  const week = weekOf(new Date(2026, 9, 26, 9), now, 1); // 周一的面试：下一周
  assert.equal(week[0]?.date.getDate(), 26);
  assert.equal(week.findIndex((day) => day.isEvent), 0);
  assert.equal(week.some((day) => day.isToday), false);
  const sunday = weekOf(undefined, now, 7);
  assert.equal(sunday[0]?.date.getDate(), 25);
  assert.equal(sunday[0]?.isToday, true);
  assert.equal(isoDay("2026-10-30")?.getDate(), 30);
  assert.equal(isoDay("10/30"), null);
});

test("书：书皮按书名挑，星按半颗填，人数中文按万", () => {
  assert.equal(jacketIndex("被讨厌的勇气"), jacketIndex("被讨厌的勇气"));
  assert.ok(jacketIndex("也许你该找个人聊聊") >= 0 && jacketIndex("也许你该找个人聊聊") < 5);
  assert.deepEqual(starFills(8.5), ["full", "full", "full", "full", "half"]);
  assert.deepEqual(starFills(9.6), ["full", "full", "full", "full", "full"]);
  assert.deepEqual(starFills(4), ["full", "full", "empty", "empty", "empty"]);
  assert.equal(peopleCount(148445, "zh-CN"), "14.8 万");
  assert.equal(peopleCount(5234, "zh-CN"), "5234 ");
  assert.equal(peopleCount(148445, "zh-TW"), "14.8 萬");
  assert.equal(peopleCount(148445, "en-US"), "148.4K");
  assert.equal(peopleCount(5234, "ja-JP"), "5234");
  assert.equal(peopleCount(148445, "ja-JP"), "14.8万");
  assert.equal(peopleCount(850, "ko-KR"), "850");
  assert.equal(ratingText(9, "zh-CN"), "9.0");
});

test("详情页搜索：只筛清单，按正文和灰字找，不分大小写；空的不筛", () => {
  const blocks = card({
    title: "家里要补的东西",
    blocks: [
      { type: "text", text: "周末一次买齐" },
      { type: "list", items: [{ text: "鸡蛋", detail: "一盒 30 个" }, { text: "Coffee 豆" }, { text: "生抽", detail: "快见底了" }] },
    ],
  }).blocks;
  const found = searchBlocks(blocks, " coffee ", "zh-CN");
  assert.equal(found[0], blocks[0]);
  assert.deepEqual(found[1], { type: "list", items: [{ text: "Coffee 豆" }] });
  assert.deepEqual(searchBlocks(blocks, "见底", "zh-CN")[1], { type: "list", items: [{ text: "生抽", detail: "快见底了" }] });
  assert.equal(searchBlocks(blocks, "  "), blocks);
});

test("卡比手机上宽时，一段话按宽度多放：353 宽照 iPhone 的 80 字，700 宽放到一百六十多字", () => {
  assert.equal(foldScale(353), 1);
  assert.equal(foldScale(320), 1);
  assert.ok(Math.abs(foldScale(700) - 660 / 313) < 1e-9);
  const long = "一".repeat(120);
  assert.equal(textFolds(long), true);
  assert.equal(textFolds(long, foldScale(700)), false);
  const read = card({ title: "合同第 7 条", blocks: [{ type: "text", text: long }] });
  assert.equal(hasMore(read), true);
  assert.equal(showsFoldHint(read), true);
  assert.equal(hasMore(read, "card", foldScale(700)), false);
  assert.equal(tapOf(read, "card", foldScale(700)).kind, "none");
  assert.equal(showsFoldHint(read, foldScale(700)), false);
});
