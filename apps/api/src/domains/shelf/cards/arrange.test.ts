import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Card } from "../shelf.ts";
import { arrange, balanceEdition, lintLayout, tokens } from "./arrange.ts";
import { composeCard, type ComposedLayout } from "./compose.ts";
import { clippedFields, cut, infoFromCard, parseFace, parseInfo, type CardInfo } from "./info.ts";

const fixtures = `${import.meta.dirname}/../../../../../apple/fixtures/`;
const read = <T>(name: string) => JSON.parse(readFileSync(`${fixtures}${name}`, "utf8")) as T;
const types = (layout: ComposedLayout) => layout.blocks.map((block) => block.type);

test("世界样本 150 条：模型没交回时按卡上的字段拆，每张都排得出、有主体、过信息检查", () => {
  const samples = read<{ card: Card }[]>("world-samples.json");
  for (const { card } of samples) {
    const layout = composeCard(card, "Asia/Shanghai");
    assert.ok(layout, `${card.key} 排不出来`);
    assert.deepEqual(lintLayout(layout, infoFromCard(card, "Asia/Shanghai")), [], `${card.key} ${card.title}`);
  }
});

const base: CardInfo = { job: "know", kind: "move" };

test("每个数只写一处：标题复述了大字里的数就不要标题，事实行里写过的不再写，字里写了日子就不贴票根", () => {
  const bill = arrange({ ...base, job: "know", kind: "life", context: "招商银行", number: { value: "¥4,820" }, headline: "账单 ¥4,820 后天到期", note: "自动还款没开" }, { images: [] });
  assert.ok(!types(bill).includes("title"));
  // 横卡上没有那一行字时才放事实：写过的那条不再写。
  const match = arrange({ ...base, sides: { a: { name: "RED", value: "3" }, b: { name: "SKY", value: "1" }, result: true }, headline: "RED 进四强，11 月 8 日打 BLU", facts: [{ v: "11月8日", label: "下一场" }, { v: "26 分钟", label: "第四局" }] }, { images: [] });
  assert.deepEqual((match.blocks.find((block) => block.type === "facts")!.items as { v: string }[]).map((fact) => fact.v), ["26 分钟"]);
  const passport = arrange({ ...base, job: "do", headline: "护照 12 月 20 日到期", date: { day: "12月20日" } }, { images: [] });
  assert.equal(passport.stickers, undefined);
  // 不同的日子不算重复：票根写 11月4日，说明里的 11 月 8 日 照样留着。
  const preview = arrange({ ...base, sides: { a: { name: "RED" }, b: { name: "SKY" } }, time: "06:00", date: { day: "11月4日" }, headline: "同国内战", note: "赢了，11 月 8 日打半决赛。" }, { images: [] });
  assert.ok(types(preview).includes("body"));
  assert.deepEqual(tokens("11月4日 和 11 月 8 日，¥4,820，6:35"), ["11/4", "11/8", "4820", "6:35"]);
  assert.deepEqual(tokens("周五 18 点截止，九点半"), ["18:00"]);
});

test("属于一方的数跟着那一方；比分出来了是比分板，钟点夹在两方中间不再单写", () => {
  const images = [{ key: "org|Roborock", name: "石头" }, { key: "org|Dreame Technology", name: "追觅" }];
  const versus = arrange({ ...base, job: "decide", sides: { a: { name: "石头", value: "¥2,999" }, b: { name: "追觅", value: "¥3,299" } }, headline: "选石头" }, { images });
  const faceoff = versus.blocks.find((block) => block.type === "faceoff") as { a: { num?: string; image?: number }; b: { num?: string; image?: number }; mid?: string };
  assert.deepEqual([faceoff.a.num, faceoff.a.image, faceoff.b.num, faceoff.b.image, faceoff.mid], ["¥2,999", 0, "¥3,299", 1, "vs"]);
  const preview = arrange({ ...base, sides: { a: { name: "RED" }, b: { name: "SKY" } }, time: "06:00" }, { images: [] });
  assert.equal((preview.blocks.find((block) => block.type === "faceoff") as { mid?: string }).mid, "06:00");
  assert.ok(!types(preview).includes("display"));
  const result = arrange({ ...base, sides: { a: { name: "RED", value: "3" }, b: { name: "SKY", value: "1" }, result: true }, stamp: "赢了" }, { images: [] });
  assert.ok(types(result).includes("score"));
  assert.deepEqual(result.stickers, [{ type: "stamp", text: "赢了" }]);
  // 两样说法比（没有标志、名字长）：并排两栏写全名，不进圆章；卡角不贴物件，免得压住右边那栏。
  const states = arrange({ ...base, job: "know", kind: "rest", object: "moon", sides: { a: { name: "静坐清醒" }, b: { name: "深睡 / REM" }, mid: "手表常分不清" }, headline: "手表分不清浅睡和静坐清醒" }, { images: [] });
  const split = states.blocks.find((block) => block.type === "split") as { a: { name: string }; b: { name: string } };
  assert.deepEqual([split.a.name, split.b.name], ["静坐清醒", "深睡 / REM"]);
  assert.ok(!types(states).includes("faceoff"));
  assert.ok(types(states).includes("body"));
  assert.ok(!(states.stickers ?? []).some((sticker) => sticker.type === "clay"));
  const teams = arrange({ ...base, object: "moon", sides: { a: { name: "RED" }, b: { name: "SKY" } }, headline: "同国内战" }, { images: [] });
  assert.ok(types(teams).includes("faceoff"), "短名字照旧是对阵");
  assert.ok(!(teams.stickers ?? []).some((sticker) => sticker.type === "clay"));
});

test("顺序跟着用途：到点要做的事，要做的那一下紧跟主体；他自己的数有了顶上一行就不再写标题", () => {
  const delay = arrange({ ...base, job: "do", context: "东航", headline: "MU5101 延误", change: { what: "起飞", was: "8:05", now: "10:20" }, action: "晚一小时出门", facts: [{ v: "C32", label: "登机口" }] }, { images: [] });
  // 横卡的容量：主体、标题、一行字；要做的那一下占了那一行，事实留在详情里。
  assert.deepEqual(types(delay), ["eyebrow", "title", "change", "act"]);
  const sleep = arrange({ ...base, job: "track", kind: "rest", context: "昨晚", headline: "昨晚的睡眠", number: { value: "5 小时 24 分" }, note: "两点半才躺下。", series: { kind: "bars", items: [{ label: "29", n: 403 }, { label: "30", n: 485 }, { label: "31", n: 324 }] } }, { images: [] });
  assert.deepEqual(types(sleep), ["eyebrow", "display", "bars", "body"]);
});

test("主体：配了物件才放物件，不硬塞；只有标题就是一张排字的卡；只有一句要记住的话（没有事实），那句话是引语", () => {
  assert.deepEqual(arrange({ ...base, kind: "rest", headline: "今晚早点睡", object: "moon" }, { images: [] }).blocks.at(-1), { type: "object", text: "moon" });
  const bare = arrange({ ...base, kind: "life", headline: "门锁电量 8%，这周要换电池" }, { images: [] });
  assert.deepEqual(types(bare), ["title"]);
  assert.deepEqual(lintLayout(bare), []);
  assert.ok(!types(arrange({ ...base, job: "keep", headline: "登山鞋补货了", facts: [{ v: "42 码", label: "有货" }] }, { images: [] })).includes("quote"));
  const advice = arrange({ ...base, job: "keep", kind: "study", headline: "少用形容词，多讲一件真事" }, { images: [] });
  assert.deepEqual(types(advice), ["quote"]);
});

test("图按类型放：机构标志贴在顶上一行，App 游戏是图标，剧的封面在左边配黑卡，菜和地方的照片占上半张", () => {
  assert.deepEqual(arrange({ ...base, context: "东航", headline: "航班" }, { images: [{ key: "org|China Eastern Airlines" }] }).blocks[0], { type: "image", image: 0, role: "logo" });
  assert.equal(arrange({ ...base, context: "原神", number: { value: "5.2" } }, { images: [{ key: "game|Genshin Impact" }] }).blocks[0]!.role, "icon");
  const series = arrange({ ...base, kind: "life", headline: "三体更新" }, { images: [{ key: "series|三体" }] });
  assert.deepEqual([series.blocks[0]!.role, series.paper], ["thumb", "ink"]);
  assert.equal(arrange({ ...base, kind: "life", headline: "拉面" }, { images: [{ key: "dish|Tonkotsu ramen" }] }).blocks[0]!.role, "hero");
});

test("整期：头一张是主角（实心色，生活类用黑卡，只有它的大字最大）；深色每行最多一张、四行最多三张、同色不接连；结构一样的挨着换个样子；小方卡成对；马克笔一期最多两处、隔四张", () => {
  const card = (paper: string, kind = "move", size = "wide", blocks: ComposedLayout["blocks"] = []): ComposedLayout => ({ size, kind, paper, blocks });
  // 每行最多一张深色、四行里最多三张，同色不接连：红、蓝、紫可以；四行里的第四张不行；两张绿挨着，后一张白纸。
  const colours = (...kinds: string[]) => kinds.map((kind) => card("field", kind));
  const papers = balanceEdition([card("white"), ...colours("study", "rest", "life", "done", "done")]);
  assert.deepEqual(papers.map((layout) => layout?.paper), ["field", "field", "field", "white", "field", "white"]);
  // 并排的两张方块卡不同时上色。
  const pair = balanceEdition([card("white", "study"), card("field", "rest", "square", [{ type: "display", text: "7" }]), card("field", "done", "square", [{ type: "display", text: "3" }])]);
  assert.deepEqual(pair.map((layout) => layout?.paper), ["field", "field", "white"]);
  assert.deepEqual(papers.map((layout) => layout?.lead ?? false), [true, false, false, false, false, false]);
  assert.equal(balanceEdition([card("white", "life")])[0]!.paper, "ink");
  const number = [{ type: "display", text: "¥4,820" }, { type: "title", text: "账单" }];
  // 挨着两张结构一样，后一张做方的；方的单数时和后面能做方的配对。
  const repeated = balanceEdition([card("white", "move", "wide", [{ type: "map", text: "x" }]), card("white", "life", "wide", number), card("white", "move", "wide", number), card("white", "study", "wide", number)]);
  assert.deepEqual(repeated.map((layout) => layout?.size), ["wide", "wide", "square", "square"]);
  // 同一类（类型色一样、主体同一种）的横卡叠成一摞：比赛和比赛叠，出行的步骤不跟比赛叠。
  const match = (kind: string) => card("white", kind, "wide", [{ type: "score", a: { name: "A", num: "1" }, b: { name: "B", num: "0" } }]);
  const stacked = balanceEdition([card("white", "study", "wide", [{ type: "map", text: "x" }]), match("move"), card("white", "move", "wide", [{ type: "steps", items: [{ label: "a" }, { label: "b" }] }]), match("move")]);
  assert.deepEqual(stacked.map((layout) => layout?.stack), [undefined, "move:match", undefined, "move:match"]);
  const titled = (mark: string, kind: string) => card("white", kind, "wide", [{ type: "title", text: `一句话里有${mark}`, mark }, { type: "map", text: "x" }]);
  const marks = balanceEdition([titled("一", "move"), titled("二", "study"), titled("三", "rest"), titled("四", "done"), titled("五", "life")]).map((layout) => layout?.blocks.find((block) => block.type === "title")?.mark);
  // 一期最多两处、隔四张以上。
  assert.deepEqual(marks, ["一", undefined, undefined, undefined, "五"]);
  assert.deepEqual(balanceEdition([card("ink"), card("white", "move", "square", [{ type: "display", text: "8" }]), card("white", "move", "square", [{ type: "display", text: "9" }]), card("white", "move", "square", [{ type: "display", text: "7" }]), card("white", "move", "wide", [{ type: "map", text: "x" }])]).map((layout) => layout?.size), ["wide", "square", "square", "wide", "wide"]);
});

test("格子先定、内容按容量放：方块卡一个主体加一行字；没有主体的是简讯；一张卡一个主体；列表最多三条、只留名字，短的做方块卡", () => {
  const sleep = arrange({ ...base, job: "track", kind: "rest", context: "昨晚", number: { value: "5 小时 24 分" }, note: "两点半才躺下。", headline: "睡得太晚", facts: [{ v: "29", label: "号" }] }, { images: [] });
  assert.equal(sleep.size, "square");
  assert.deepEqual(types(sleep), ["eyebrow", "display", "body"]);
  const notice = arrange({ ...base, kind: "life", context: "物业", headline: "小区今晚停水", note: "十点到早六点", source: "物业群" }, { images: [] });
  assert.equal(notice.size, "brief");
  assert.deepEqual(types(notice), ["title", "body"]);
  const steps = arrange({ ...base, job: "do", headline: "四个动作", items: { ordered: true, list: [{ label: "静蹲", note: "45 秒" }, { label: "俯卧撑", note: "推墙，每组十二个慢慢来" }, { label: "天使", note: "10 个" }, { label: "单腿站", note: "30 秒" }] } }, { images: [] });
  const list = steps.blocks.find((block) => block.type === "steps")!.items as { label: string; note?: string }[];
  // 卡面上一条只留名字（说明在详情里），三条都短就是方块卡。
  assert.deepEqual(list, [{ label: "静蹲" }, { label: "俯卧撑" }, { label: "天使" }]);
  assert.equal(steps.size, "square");
  // 已经有清单这样的主体，就不再加一个大字。
  assert.ok(!types(arrange({ ...base, job: "keep", number: { value: "30 秒" }, headline: "录一段", items: { ordered: true, list: [{ label: "先说结论" }, { label: "说原因" }] } }, { images: [] })).includes("display"));
  // 方块卡放不下票根：日子写进顶上那行。
  const bill = arrange({ ...base, job: "do", kind: "life", context: "招商银行", number: { value: "¥4,820" }, date: { day: "11月5日" }, action: "今晚还款" }, { images: [] });
  assert.equal(bill.size, "square");
  assert.equal(bill.stickers, undefined);
  assert.equal(bill.blocks.find((block) => block.type === "eyebrow")?.text, "11月5日　招商银行");
});

test("截短在自然的断处截，不把英文名、日子截成半截", () => {
  assert.equal(cut("Hamel Husain 博客 · 10月25日", 18), "Hamel Husain 博客");
  assert.equal(cut("打开 Visit Japan Web 登记", 12), "打开");
  // 不在日子、数中间截，也不留个加号挂在后面。
  assert.equal(cut("11/5 + 11/9 合计八十多块钱", 10), "11/5");
  assert.equal(cut("开 Visit Japan Web 登记", 16), "开 Visit Japan Web 登记");
  // 只稍长一点、没断处的整句留着，不截成半个意思。
  assert.equal(cut("先补记忆回滚和花费上限两条", 10), "先补记忆回滚和花费上限两条");
  assert.equal(cut("记忆层有现成能接的：memhub 和 Letta", 16), "记忆层有现成能接的：memhub 和 Letta");
  assert.equal(cut("memhub 11 月 2 日发布：Hook 存对话，MCP 注入记忆。", 22), "memhub 11 月 2 日发布");
  assert.equal(cut("Claude Code 和 Codex 都能在桌面端跑了", 16), "Claude Code");
  assert.equal(cut("我押 RED。多数人猜打满五局，拖长了对 SKY 不利。", 22), "我押 RED。多数人猜打满五局");
  // 整句英文按占的宽量（英文字母算半个字），放不下也只留整词。
  assert.equal(cut("Notion Finance Tracker", 12), "Notion Finance Tracker");
  assert.equal(cut("Notion Finance Tracker Template For Students", 12), "Notion Finance Tracker");
});

test("信息块：只留认得的、类型对的，什么能画的都没有就不要", () => {
  assert.equal(parseInfo({ job: "do", kind: "move" }), undefined);
  const info = parseInfo({ job: "nope", kind: "space", headline: "  一句话  ", sides: { a: { name: "RED" } }, progress: 3, object: "spaceship", series: { kind: "bars", items: [{ n: 1 }] } })!;
  assert.deepEqual(info, { job: "know", kind: "life", headline: "一句话", progress: 1 });
});

test("写卡交回的字被截短了的挑出来（让它换短说法），没截的不算", () => {
  const raw = { number: { value: "87.58", label: "11/5 + 11/9 合计八十多块钱" }, facts: [{ v: "49.08", label: "11/5" }, { v: "26.08", label: "11/5 三笔：打车 26.08、吃饭 16.9、奶茶 6.1" }] };
  const clipped = clippedFields(raw, parseFace({ face: raw, job: "know", kind: "life" }));
  assert.deepEqual(clipped.map((line) => line.split("「")[0]), ["face.number.label", "face.facts[1].label"]);
});
