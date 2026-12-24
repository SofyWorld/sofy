import assert from "node:assert/strict";
import { test } from "node:test";
import type { LedgerEntry } from "../health/tracked.ts";
import { bareDays, carriesLedger, citedRefs, ledgerText, ledgerProblems, refsChanged, scopeProblems, ownNumberProblems, unledgered, unownedNumbers, unownedProblem, wrongCategories } from "./ledger-refs.ts";

const spend = (food: number, days: [string, number][] = [["2026-11-05", 49.08]]): LedgerEntry => ({
  id: "c_spend",
  title: "记账",
  exact: true,
  days: days.map(([day, value], index) => ({
    day,
    value,
    text: `${value}元`,
    ...(index === 0 ? { parts: [{ label: "买东西", value: 37.18, text: "37.18元" }, { label: "吃饭", value: food, text: `${food}元` }] } : { parts: [{ label: "买东西", value, text: `${value}元` }] }),
  })),
  line: "- 记账：…",
});
const sleep: LedgerEntry = { id: "sleep", title: "睡眠", exact: false, days: [{ day: "2026-11-07", value: 380, text: "6时20分" }], line: "- 睡眠：…" };

test("卡上提到账上哪一块（名字、类别名、某天的值）才记下引用，记的是当时每天的值和每天的分项", () => {
  const refs = citedRefs("今天的单子：吃饭 16.8 元、买东西 37.18 元", [spend(16.9), sleep]);
  assert.deepEqual(refs.map((ref) => ref.id), ["c_spend"]);
  assert.deepEqual(refs[0]!.parts, { "2026-11-05": { 吃饭: 16.9, 买东西: 37.18 } });
  assert.deepEqual(citedRefs("A 公司发布新手表", [spend(16.9), sleep]), []);
});

test("引用的那几天、哪天的分项真变了才算变；后来新记的日子不算；老卡只记了最近一天的分项也认", () => {
  const refs = citedRefs("吃饭 16.8", [spend(16.8)]);
  assert.ok(!refsChanged(refs, [spend(16.8)]));
  assert.ok(refsChanged(refs, [spend(16.9)]), "分项改了");
  assert.ok(refsChanged(refs, [spend(16.8, [["2026-11-05", 48.98]])]), "那天的总数改了");
  assert.ok(!refsChanged(refs, [spend(16.8, [["2026-11-05", 49.08], ["2026-11-06", 20]])]), "新记了一天");
  assert.ok(refsChanged(refs, [sleep]), "这一块不看了");
  const old = [{ id: "c_spend", days: { "2026-11-05": 49.08 }, parts: { day: "2026-11-05", values: { 吃饭: 16.8, 买东西: 37.18 } } }];
  assert.ok(!refsChanged(old, [spend(16.8)]));
  assert.ok(refsChanged(old, [spend(16.9)]));
});

test("讲他自己的数的卡：账上没有的数挑出来，他记的数只认原值（显示取整的、拿取整值加出来的都不算）", () => {
  const ledger = [spend(16.9, [["2026-11-05", 49.08], ["2026-11-09", 38.5]])];
  assert.deepEqual(unledgered("11-06 三笔 48.98 元，吃饭 16.8 元", ledger), ["48.98", "16.8"]);
  assert.deepEqual(unledgered("两天合计 87.58 元：11/5 49.08 元，吃饭 16.9 元，买东西两天 75.68 元", ledger), []);
  assert.deepEqual(unledgered("两天的账 87.6 元，11/5 49.1 元，全归买东西", ledger), ["87.6", "49.1"]);
  assert.deepEqual(unledgered("A 公司新表 1999 元", ledger), [], "没讲到账上的哪一块不查");
  assert.deepEqual(unledgered("昨晚睡了 6.3 小时", [{ ...sleep, days: [{ day: "2026-11-07", value: 380 / 60, text: "6时20分" }] }]), [], "目录里的数按一位小数也认");
});

test("讲分类的话要和讲到的那几天的分项对得上：整张卡讲两天就不能说全在一类，只讲那一天的可以", () => {
  const refs = [{ id: "c_spend", days: { "2026-11-05": 49.08, "2026-11-09": 38.5 }, parts: { "2026-11-05": { 打车: 26.08, 吃饭: 16.9, 奶茶: 6.1 }, "2026-11-09": { 买东西: 38.5 } } }];
  const wrong = wrongCategories("两天账\n全在『买东西』\n11/5 49.08 元，11/9 38.5 元", refs);
  assert.equal(wrong.length, 1);
  assert.match(wrong[0]!, /11\/5记的是打车、吃饭、奶茶/);
  assert.deepEqual(wrongCategories("四笔 38.5 元全进『买东西』", refs), [], "句子里写着 11/9 的总数：只讲那一天");
  assert.deepEqual(wrongCategories("11/9 都是买东西；11/5 打车最多", refs), []);
  assert.deepEqual(wrongCategories("这两天打车 26.08 元最多", refs), [], "没说全是哪一类");
  assert.deepEqual(ledgerProblems("两天 87.58 元，11/5 打车 26.08 元", refs), []);
  assert.deepEqual(ledgerProblems("两天 87.6 元", refs), ["账上没有的数：87.6"]);
});

test("标题讲的范围要和卡上别处一样：只讲一天的标题配两天的卡打回，没提日子的不管", () => {
  const refs = [{ id: "c_spend", days: { "2026-11-05": 49.08, "2026-11-09": 38.5 } }];
  const rest = "两天合计 87.58 元：11/5 49.08 元，11/9 38.5 元";
  assert.match(scopeProblems("11/9 的 38.5 元四笔全归买东西", rest, refs)[0]!, /标题只讲了11\/9，卡上讲的是11\/5、11\/9/);
  assert.deepEqual(scopeProblems("11/5 到 11/9 两天 87.58 元", rest, refs), []);
  assert.deepEqual(scopeProblems("两天 87.58 元，打车最多", rest, refs), []);
  assert.deepEqual(scopeProblems("11/9 买了四样", "11/9 38.5 元", refs), [], "卡上也只讲那一天");
});

test("讲他自己的数，提到哪天要带那天多少；图上只写日子的标签不算", () => {
  const refs = [{ id: "c_spend", days: { "2026-11-05": 49.08, "2026-11-09": 38.5 }, parts: { "2026-11-05": { 打车: 26.08, 吃饭: 16.9, 奶茶: 6.1 }, "2026-11-09": { 买东西: 38.5 } } }];
  assert.match(bareDays("11/9 记四笔", refs)[0]!, /提到 11\/9 没写那天多少/);
  assert.deepEqual(bareDays("11/9 记四笔 38.5 元", refs), []);
  assert.deepEqual(bareDays("11/5 打车 26.08 元最多", refs), [], "那天某一类的数也算");
  assert.deepEqual(bareDays(JSON.stringify({ items: [{ label: "11/5 周三", value: 49.08 }, { label: "11/9", value: 38.5 }] }), refs), []);
  assert.deepEqual(bareDays("11/9 记四笔", [{ id: "sleep", days: { "2026-11-09": 380 } }]), [], "目录里的数不管");
});

test("账写成给模板看的几行：每天、各类、几天合计；图上有没有账上的数", () => {
  const refs = [{ id: "c_spend", days: { "2026-11-09": 38.5, "2026-11-05": 49.08 }, parts: { "2026-11-05": { 吃饭: 16.9, 打车: 26.08, 奶茶: 6.1 }, "2026-11-09": { 买东西: 38.5 } } }];
  assert.equal(ledgerText(refs), "11/5 49.08（打车 26.08、吃饭 16.9、奶茶 6.1）\n11/9 38.5（买东西 38.5）\n2 天合计 87.58（买东西 38.5、打车 26.08、吃饭 16.9、奶茶 6.1）");
  assert.ok(carriesLedger(JSON.stringify({ items: [{ label: "买东西", value: 38.5 }, { label: "打车", value: 26.08 }] }), refs));
  assert.ok(!carriesLedger(JSON.stringify({ columns: ["打", "吃", "奶", "买"], rows: [{ cells: [{ glyph: "1" }, { glyph: "1" }, { glyph: "1" }, { glyph: "4" }] }] }), refs), "笔数的格子表");
});

test("讲成他的数要在他账上找得到：原文举的例子安到他头上的打回，写明是原文的、账上有的不管", () => {
  const entries = [spend(16.9), sleep];
  assert.deepEqual(unownedNumbers("深睡 44 分钟不用慌，这数是估的", entries), ["44 分钟"], "账上没有睡眠分期");
  assert.deepEqual(unownedNumbers("你昨晚深睡只有 44 分钟", [spend(16.9)]), ["44 分钟"], "账上压根没睡眠");
  assert.deepEqual(unownedNumbers("文章举的例子：深睡 44 分钟", entries), [], "写明是原文的");
  assert.deepEqual(unownedNumbers("成年人一般每晚睡 7 到 9 小时", entries), [], "讲一般人的");
  assert.deepEqual(unownedNumbers("昨晚睡了 6 小时 20 分", entries), [], "账上的 380 分钟");
  assert.deepEqual(unownedNumbers("昨晚睡了 380 分钟", [{ ...sleep, days: [{ day: "2026-11-07", value: 380 / 60, text: "6时20分" }] }]), [], "按小时记的也认");
  assert.deepEqual(unownedNumbers("11/5 花了 49.08 元，吃饭 16.9 元", entries), []);
  assert.deepEqual(unownedNumbers("11/5 花了 49.1 元", entries), [], "一位小数也认");
  assert.deepEqual(unownedNumbers("11/5 花了 60 元", entries), ["60 元"]);
  assert.deepEqual(unownedNumbers("A 公司新手表卖 1999 元", entries), [], "不是讲他的");
});

test("标题不能建在账上没有的个人数上，写明原文也不行；原文的数正文里只提一次", () => {
  const entries = [spend(16.9), sleep];
  const titled = ownNumberProblems({ title: "原文：深睡 44 分钟不算少，看四段趋势", detail: "文章举的例子是深睡 44 分钟。" }, entries);
  assert.ok(titled.some((line) => line.startsWith("标题、大字里有他账上没有的数：44 分钟")));
  assert.ok(titled.some((line) => line.includes("「原文：」")));
  const big = ownNumberProblems({ title: "睡眠四个阶段怎么看", face: { number: { value: "44 分钟", label: "深睡" } } }, entries);
  assert.ok(big.some((line) => line.startsWith("标题、大字里")), "卡上的大字算标题");
  const twice = unownedProblem("文章举的例子是深睡 44 分钟。原文说深睡 44 分钟不算少。", entries, "睡眠四个阶段怎么看");
  assert.deepEqual(twice, ["原文的数在正文里只提一次、写明是原文举的例子：44 分钟"]);
  assert.deepEqual(unownedProblem("文章举的例子是深睡 44 分钟，四段要看趋势。", entries, "手表分不清浅睡和静坐清醒"), []);
  assert.deepEqual(unownedProblem("看四段趋势", entries, "昨晚睡了 6 小时 20 分"), [], "账上有的数可以当标题");
});
