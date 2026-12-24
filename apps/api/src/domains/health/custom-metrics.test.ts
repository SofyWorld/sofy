import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, customFigures, dailyValues, formatAmount, formatQuantity, streakOf, type CustomDef, type CustomEntry } from "./custom-metrics.ts";

const today = "2026-10-25";

function def(fields: Partial<CustomDef>): CustomDef {
  return { id: "c_x", name: "x", unit: "页", kind: "total", better: "up", target: null, split: false, tone: "study", object: null, createdAt: "2026-10-20T00:00:00Z", ...fields };
}

test("一天的几笔按种类汇成一个值", () => {
  const entries: CustomEntry[] = [
    { day: "2026-10-25", value: 46, label: "午饭" },
    { day: "2026-10-25", value: 28, label: "打车" },
  ];
  assert.deepEqual(dailyValues(def({ kind: "total" }), entries), [{ day: "2026-10-25", value: 74 }]);
  assert.deepEqual(dailyValues(def({ kind: "level" }), entries), [{ day: "2026-10-25", value: 37 }]);
  assert.deepEqual(dailyValues(def({ kind: "reading" }), entries), [{ day: "2026-10-25", value: 28 }]);
});

test("连续打卡接上他第一次说的天数", () => {
  const duolingo = def({ kind: "activity", unit: "天", seed: { streak: 41, day: "2026-10-23" } });
  const days = [{ day: "2026-10-23", value: 1 }, { day: "2026-10-24", value: 1 }, { day: "2026-10-25", value: 1 }];
  assert.equal(streakOf(duolingo, days, today), 43);
  // 今天还没做不算断。
  assert.equal(streakOf(duolingo, days.slice(0, 2), today), 42);
  // 中间断了一天，从断的那天之后重新数。
  assert.equal(streakOf(duolingo, [days[0]!, days[2]!], today), 1);
});

test("存钱的进度看存了多少，不看过了几天", () => {
  const savings = def({ name: "存钱", unit: "元", kind: "reading", target: { value: 30000, per: "once", by: "2026-12-31" } });
  const figures = customFigures(savings, [{ day: today, value: 12000 }], [], today, "zh-Hans");
  assert.equal(figures.target?.share, 0.4);
  assert.equal(figures.line, "还差 1.8 万，剩 67 天");
});

test("越少越好的预算超了算越线，分项按这一期汇总", () => {
  const spending = def({ name: "花钱", unit: "元", better: "down", split: true, target: { value: 100, per: "day" } });
  const entries: CustomEntry[] = [
    { day: today, value: 46, label: "午饭" },
    { day: today, value: 28, label: "打车" },
    { day: today, value: 40, label: "午饭" },
  ];
  const figures = customFigures(spending, dailyValues(spending, entries), entries, today, "zh-Hans");
  assert.equal(figures.over, true);
  assert.deepEqual(figures.parts, [{ label: "午饭", value: 86 }, { label: "打车", value: 28 }]);
  assert.equal(figures.line, "今天超了 14 元");
});

test("那句话按他的语言写，钱的符号、单位照各地习惯放", () => {
  const savings = def({ name: "Savings", unit: "$", kind: "reading", target: { value: 30000, per: "once", by: "2026-12-31" } });
  assert.equal(customFigures(savings, [{ day: today, value: 12000 }], [], today, "en").line, "18,000 to go, 67 days left");
  assert.equal(customFigures(savings, [{ day: today, value: 12000 }], [], "2026-12-30", "en").line, "18,000 to go, 1 day left");
  const spending = def({ name: "食費", unit: "円", better: "down", target: { value: 1000, per: "day" } });
  assert.equal(customFigures(spending, [{ day: today, value: 1200 }], [], today, "ja").line, "今日200円オーバー");
  assert.equal(customFigures(spending, [{ day: today, value: 400 }], [], today, "ja").line, "今日あと600円使える");
  const water = def({ name: "Water", unit: "cups", target: { value: 8, per: "day" } });
  assert.equal(customFigures(water, [{ day: today, value: 8 }], [], today, "en").line, "Reached 8 cups today");
  // 一次性的目标没有「今天」那一截，空出来的空格收掉。
  const books = def({ name: "Books", unit: "books", better: "down", target: { value: 5, per: "once" } });
  assert.equal(customFigures(books, [{ day: today, value: 2 }], [], today, "en").line, "3 books left");
  const streak = def({ kind: "activity", unit: "días" });
  assert.equal(customFigures(streak, [{ day: "2026-10-23", value: 1 }, { day: "2026-10-24", value: 1 }], [], today, "es").line, "2 días seguidos, hoy aún no");
  assert.equal(customFigures(def({}), [], [], today, "ko").line, "말해 주면 기록할게요");
  assert.equal(formatQuantity(46, "元", "zh-Hans"), "46 元");
  assert.equal(formatQuantity(18000, "元", "zh-Hans"), "1.8 万元");
  assert.equal(formatQuantity(46, "円", "ja"), "46円");
  assert.equal(formatQuantity(3, "잔", "ko"), "3잔");
  assert.equal(formatQuantity(12, "$", "en"), "$12");
  assert.equal(formatQuantity(12, "€", "es"), "12 €");
  assert.equal(formatQuantity(1234.5, "km", "en"), "1,234.5 km");
});

test("没有目标的分项按最近七天汇总：最新那天只记了一类也照样分；数照原值写", () => {
  const spending = def({ name: "记账", unit: "元", better: "down", split: true });
  const before = addDays(today, -4);
  const entries: CustomEntry[] = [
    { day: before, value: 26.08, label: "打车" },
    { day: before, value: 16.9, label: "吃饭" },
    { day: before, value: 6.1, label: "奶茶" },
    { day: today, value: 9.8, label: "买东西" },
    { day: today, value: 26.7, label: "买东西" },
    { day: addDays(today, -10), value: 99, label: "很久以前" },
  ];
  const figures = customFigures(spending, dailyValues(spending, entries), entries, today, "zh-Hans");
  assert.deepEqual(figures.parts?.map((part) => part.label), ["买东西", "打车", "吃饭", "奶茶"]);
  assert.equal(formatAmount(49.08, "元", "zh-Hans"), "49.08");
});
