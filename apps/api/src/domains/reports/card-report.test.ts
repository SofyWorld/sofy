import assert from "node:assert/strict";
import { test } from "node:test";
import { cardMaterial, citedSources, cleanTitle, numberSources, prewritePicks, reportJob, sourcesInNotes, withReportFlag, dropFailedPlates, tidyReport } from "./card-report.ts";
import { parsePlan } from "./report-plan.ts";

const notes = `查了「iG SKY 比分」：
  iG3-1滔搏挺进世界赛四强！（网易，2026-11-04，今天）：最终iG 3-1拿下比赛 原文 https://www.163.com/dy/a.html
  RED以3比1淘汰SKY-重庆日报（重庆日报，2026-11-04，今天）：RED以3比1战胜SKY 原文 https://www.cqrb.cn/b_pc.html
2026-11-04 12:00 查到：八强赛 iG 3-1 淘汰 SKY。`;

test("线索笔记里查到的每条原件认出来：标题、来源、日期、摘要、网址", () => {
  const found = sourcesInNotes(notes);
  assert.equal(found.length, 2);
  assert.deepEqual(found[0], { title: "iG3-1滔搏挺进世界赛四强！", url: "https://www.163.com/dy/a.html", site: "网易", date: "2026-11-04", excerpt: "最终iG 3-1拿下比赛" });
});

test("几份原件编号，同一个网址只留一条，读过原文的带上正文", () => {
  const found = sourcesInNotes(notes);
  const sources = numberSources([found, [{ ...found[0]!, url: "https://www.163.com/dy/a.html/" }]], new Map([["https://www.cqrb.cn/b_pc.html", "正文"]]));
  assert.deepEqual(sources.map((source) => [source.n, source.site, source.content ?? null]), [[1, "网易", null], [2, "重庆日报", "正文"]]);
});

test("只列正文里真引用到的出处，[1]、[2,3]、[1][3] 都认", () => {
  const sources = [1, 2, 3, 4].map((n) => ({ n, title: `t${n}`, url: `https://x/${n}` }));
  assert.deepEqual(citedSources("先说 [2,3]，再说 [1]。", sources).map((source) => source.n), [1, 2, 3]);
  assert.deepEqual(citedSources("没有引用", sources), []);
});

test("要读的原文只认材料里出现过的网址，搜索词最多三个，坏 JSON 当没有", () => {
  const allowed = new Set(["https://a.com/x"]);
  assert.deepEqual(parsePlan(JSON.stringify({ queries: ["a", "b", "c", "d"], read: ["https://a.com/x/", "https://evil.com"] }), allowed), { queries: ["a", "b", "c"], read: ["https://a.com/x/"], pictures: [] });
  assert.deepEqual(parsePlan("not json", allowed), { queries: [], read: [], pictures: [] });
});

test("网页标题去掉站名、打开APP 这种尾巴", () => {
  assert.equal(cleanTitle("优必选交付缩水，特斯拉零交付，智元凭什么先跑通？ - 今日头条 - 打开APP"), "优必选交付缩水，特斯拉零交付，智元凭什么先跑通？");
  assert.equal(cleanTitle("短 - 很长很长的站名标题"), "短 - 很长很长的站名标题");
});

test("点开有没有报告：内容卡都有（不卡时间的建议、他自己的数也有）；有日程的、在追的事、没 key 的没有", () => {
  const card = (job: string, key = "news-1") => ({ type: "card" as const, key, title: "标题", face: { job, kind: "life" } });
  assert.equal(reportJob(card("know"), "Asia/Shanghai"), "know");
  assert.equal(reportJob(card("decide"), "Asia/Shanghai"), "decide");
  assert.equal(reportJob(card("do"), "Asia/Shanghai"), "do");
  assert.equal(reportJob({ ...card("do"), event: { title: "交周报", start: "2026-10-27T01:00:00.000Z", end: "2026-10-27T01:30:00.000Z", allDay: false, timezone: "Asia/Shanghai", added: false } } as never, "Asia/Shanghai"), undefined);
  assert.equal(reportJob(card("track"), "Asia/Shanghai"), "track");
  assert.equal(reportJob(card("know", "goal-run"), "Asia/Shanghai"), undefined);
  assert.equal(reportJob({ type: "card", title: "没 key" }, "Asia/Shanghai"), undefined);
  assert.equal(withReportFlag(card("know"), "Asia/Shanghai").report, true);
  assert.equal("report" in withReportFlag({ ...card("know", "goal-run"), report: true }, "Asia/Shanghai"), false);
});

test("要配的图：只收有自己样子的真东西，图库示意图、原文配图、视频不在这里配", () => {
  const raw = JSON.stringify({ queries: [], read: [], pictures: [{ name: "装配线", find: "image", q: "humanoid robot assembly line" }, { name: "雷军", find: "person", q: "雷军" }, { name: "原文", find: "page", q: "https://a.com/x" }] });
  assert.deepEqual(parsePlan(raw, new Set()).pictures.map((find) => find.find), ["person"]);
});

test("一期提前写哪几篇：头一张总写，其余挑他最可能点开的，一样的按这一期的顺序；试用一篇、不写的零篇", () => {
  const chance = new Map([["a", 0.2], ["b", 0.4], ["c", 0.7], ["d", 0.7]]);
  const of = (key: string) => chance.get(key) ?? 0.5;
  assert.deepEqual(prewritePicks(["a", "b", "c", "d"], of, 2), ["a", "c"]);
  assert.deepEqual(prewritePicks(["a", "b", "c", "d"], of, 3), ["a", "c", "d"]);
  assert.deepEqual(prewritePicks(["a", "b", "c"], of, 1), ["a"]);
  assert.deepEqual(prewritePicks(["a", "b"], of, 0), []);
  assert.deepEqual(prewritePicks([], of, 2), []);
});

test("写完收尾：对不上出处的编号去掉，结尾单独一句问话去掉", async () => {
  const { tidyReport } = await import("./card-report.ts");
  assert.equal(tidyReport("BLU 3-0 [2][24]，Chovy 第一次进决赛 [19,2]。\n\n早上 6 点那场你看了没有？", [1, 2]), "BLU 3-0 [2]，Chovy 第一次进决赛 [2]。");
  assert.equal(tidyReport("第一段。\n\n这一段说完了。最后问一句？", [1]), "第一段。\n\n这一段说完了。");
});

test("先定呈现：类别、讲解视频、数据图都读出来；数据图的搜索词跟着去搜，认不出的类别不要", () => {
  const plan = parsePlan(JSON.stringify({ genre: "explain", video: { q: "深睡 浅睡 REM 讲解", q_en: "sleep stages explained" }, chart: { what: "这周每晚深睡分钟", q: "Apple Watch 深睡 正常范围" }, queries: ["a"], read: [], pictures: [] }), new Set());
  assert.equal(plan.genre, "explain");
  assert.deepEqual(plan.video, { q: "深睡 浅睡 REM 讲解", qEn: "sleep stages explained" });
  assert.deepEqual(plan.queries, ["a", "Apple Watch 深睡 正常范围"]);
  assert.equal(parsePlan(JSON.stringify({ genre: "poem", queries: [], read: [], pictures: [] }), new Set()).genre, undefined);
});

test("结尾的问句去掉：整段问句去掉，段尾的问句只去那一句", async () => {
  const { tidyReport, dropFailedPlates } = await import("./card-report.ts");
  assert.equal(tidyReport("第一段。\n\n这一段说完了。之前说的那层记忆，接上了没有？", [1]), "第一段。\n\n这一段说完了。");
  assert.equal(tidyReport("第一段。\n\n你看了吗？要不要我再找找？", [1]), "第一段。");
  const dropped = dropFailedPlates("a\n\n```plate\n{}\n```\n\nb\n\n```plate\n{\"x\":1}\n```\n\nc", [null, { blocks: [] } as never]);
  assert.equal(dropped.markdown, "a\n\nb\n\n```plate\n{\"x\":1}\n```\n\nc");
  assert.equal(dropped.plates.length, 1);
});

test("cardMaterial 带上卡面上的数：写的那一步才画得出图", () => {
  const card = { title: "这周睡得比上周晚", detail: "七晚里 6h40 到 8h30", face: { job: "track", assets: [{ src: "x" }], change: { was: "23:50", now: "23:20", what: "入睡点" }, series: { kind: "bars", items: [{ label: "11-01", n: 6.7 }, { label: "11-02", n: 8.5 }, { label: "11-03", n: 6.1 }] }, sides: { a: { name: "RED", value: "3" }, b: { name: "SKY", value: "1" }, mid: "八强" } } };
  const text = cardMaterial(card as never, "Asia/Shanghai");
  assert.match(text, /一串数：11-01 6\.7，11-02 8\.5，11-03 6\.1/);
  assert.match(text, /入睡点从 23:50 到 23:20/);
  assert.match(text, /RED 3 比 1 SKY（八强）/);
  assert.doesNotMatch(text, /src|assets/);
});

test("dropFailedPlates：只有字的图改回短列表，真图留着", () => {
  const facts = '```plate\n{"title":"四种卡点","facts":[{"v":"来源","label":"不知道从何而来"},{"v":"进展","label":"不知道到哪一步"}]}\n```';
  const steps = '```plate\n{"title":"顺序","ordered":true,"list":[{"label":"11 月 2 日","note":"公开 Pando"},{"label":"11 月 4 日","note":"VS Code 1.145"}]}\n```';
  const chart = '```plate\n{"series":{"kind":"bars","unit":"次","items":[{"label":"a","n":1},{"label":"b","n":2},{"label":"c","n":3}]}}\n```';
  const layout = { size: "wide" } as never;
  const { markdown, plates } = dropFailedPlates(`一段。\n\n${facts}\n\n${steps}\n\n${chart}`, [layout, layout, layout]);
  assert.equal(plates.length, 1);
  assert.match(markdown, /- 不知道从何而来：来源\n- 不知道到哪一步：进展/);
  assert.match(markdown, /1\. 11 月 2 日：公开 Pando\n2\. 11 月 4 日：VS Code 1\.145/);
  assert.match(markdown, /```plate\n\{"series"/);
});

test("tidyReport：整行加粗改成小标题，别处的加粗去掉", () => {
  assert.equal(tidyReport("开头。\n\n**Codex 的续跑可以带 schema 了**\n\n它**真的**能续跑。", []), "开头。\n\n## Codex 的续跑可以带 schema 了\n\n它真的能续跑。");
});

test("renumberSources：按第一次出现重排，图里的编号不动", async () => {
  const { renumberSources } = await import("./card-report.ts");
  const sources = [1, 4, 7, 8].map((n) => ({ n, title: `t${n}` }));
  const { markdown, sources: out } = renumberSources("甲 [4]，乙 [7,1]。\n\n```plate\n{\"photo\":[8]}\n```\n\n丙 [8]。", sources);
  assert.equal(markdown, "甲 [1]，乙 [2,3]。\n\n```plate\n{\"photo\":[8]}\n```\n\n丙 [4]。");
  assert.deepEqual(out.map((source) => [source.n, source.title]), [[1, "t4"], [2, "t7"], [3, "t1"], [4, "t8"]]);
});

test("videoFitsCard：讲解视频要对得上题", async () => {
  const { videoFitsCard } = await import("./card-report.ts");
  assert.equal(videoFitsCard("手表说的深睡，是估的不是测的", "云端论脑 第58期｜快速眼动睡眠的分期和皮层调控"), false);
  assert.equal(videoFitsCard("Hermes 赢在一行命令，不是更聪明", "Mac 装爱马仕 AI (Hermes Agent) 保姆级教程"), true);
  assert.equal(videoFitsCard("手表测深睡准不准", "智能手表 深睡 数据怎么看"), true);
});

test("tidyReport：加粗起头的一句拆成小标题", () => {
  assert.equal(tidyReport("**装法值得抄。** 一行命令就能装。", []), "## 装法值得抄\n\n一行命令就能装。");
});

test("讲他自己的数的报告带上长期页那份数，名字对得上才带", async () => {
  const { ownMetrics, ownNumbersText } = await import("./own-numbers.ts");
  const spending = { id: "c_spending", title: "记账", unit: "custom", unitLabel: "元", kind: "total", latest: 49.08, latestDay: "2026-11-05", usual: null, days: [{ day: "2026-11-04", value: 38.5 }, { day: "2026-11-05", value: 49.08 }], alert: null, status: "normal", parts: [{ label: "打车", value: 26.08 }] } as unknown as Parameters<typeof ownNumbersText>[0][number];
  assert.deepEqual(ownMetrics("记账：11-05 花了 48.98 元", [spending]).length, 1);
  assert.equal(ownMetrics("Hermes 拿到 B 轮", [spending]).length, 0);
  assert.equal(ownMetrics("三笔合计 48.98，打车 26.08，奶茶 38.5", [spending]).length, 1);
  assert.equal(ownMetrics("3 笔，2 天", [spending]).length, 0);
  const text = ownNumbersText([spending]);
  assert.ok(text.includes("49.08元") && text.includes("打车 26.08元") && !text.includes("平常一天"));
});

test("线索里 Sofy 自己的工作记录不当材料，查到的留下", async () => {
  const { researchNotes } = await import("./research-notes.ts");
  const notes = ["20:00 看了两张比赛的卡，今晚可能会晚睡", "2026-11-09 10:12 他发来一张 38.5 的订单记账", "查了「睡眠分期」：某文（QQ News）原文 https://example.com/a", "11-05 08:30：又多两个可接的记忆方案，MemMachine 3.1k 星", "其他几家也在做"];
  assert.deepEqual(researchNotes(notes), [notes[2], notes[3], notes[4]]);
});

test("图里有材料里没有的数就不画", async () => {
  const { groundedPlate } = await import("./report-tidy.ts");
  const material = "常见一晚（6h30）浅睡 234 分钟，深睡 44 分钟；票价 ¥1,280 降到 ¥860";
  assert.equal(groundedPlate(JSON.stringify({ series: { kind: "share", unit: "分钟", items: [{ label: "浅睡", n: 234 }, { label: "深睡", n: 44 }] } }), material), true);
  assert.equal(groundedPlate(JSON.stringify({ series: { kind: "share", unit: "分钟", items: [{ label: "浅睡", n: 234 }, { label: "深睡", n: 44 }, { label: "REM", n: 64 }] } }), material), false);
  assert.equal(groundedPlate(JSON.stringify({ change: { was: "¥1,280", now: "¥860" } }), material), true);
  assert.equal(groundedPlate(JSON.stringify({ pics: ["讲解视频"] }), material), true);
});

test("图没画出来，前后指着它的句子一起删掉", async () => {
  const { dropFailedPlates } = await import("./report-tidy.ts");
  const md = "深睡占 5%。\n\n```plate\n{\"series\":{\"kind\":\"share\",\"unit\":\"分钟\",\"items\":[{\"label\":\"浅睡\",\"n\":234},{\"label\":\"深睡\",\"n\":44}]}}\n```\n\n上面是按各阶段典型表现画的样子。手表靠心率推估阶段 [1]。\n\n## 下一节\n\n落差就在上面那块柱子里。这一段照留。";
  const { markdown, plates } = dropFailedPlates(md, [null]);
  assert.equal(plates.length, 0);
  assert.equal(markdown, "深睡占 5%。\n\n手表靠心率推估阶段 [1]。\n\n## 下一节\n\n这一段照留。");
});

test("编号开头的条目、云存储里的文件不当出处", async () => {
  const { junkSource } = await import("./card-report.ts");
  assert.equal(junkSource({ title: "[0088] 系统根据采集的数据判断", url: "https://storage.googleapis.com/x/y.pdf" }), true);
  assert.equal(junkSource({ title: "那些用手表监测睡眠的人", url: "https://news.qq.com/rain/a/1" }), false);
  assert.equal(junkSource({ title: "飞书个人记账(含面板app) - 飞书云端记账 | Skill下载_CocoLoop商店", url: "https://hub.cocoloop.cn/skills/46945", site: "ai-meeting-room - 多角色攻防商业决策推演 | Skill下载_CocoLoop商店" }), true);
});

test("正文讲了前后两个数、没画图，用原数补一块前后变化；没根据不补", async () => {
  const { changePlate } = await import("./change-plate.ts");
  const material = "9 月中旬年化收入约 3600 万美元，公司预计年底前超过 1 亿美元。2400 万次 clone。";
  const md = "Hermes 值得用。\n\n## 钱\n\n到 9 月中旬，年化收入约 3600 万美元，公司自己预计年底前超过 1 亿美元 [2]。\n\n最后一段。";
  const added = changePlate(md, material)!;
  assert.deepEqual(JSON.parse(added.raw), { change: { what: "年化收入", was: "3600万美元", now: "1亿美元", goal: true } });
  assert.equal(added.index, 0);
  assert.ok(added.markdown.includes("[2]。\n\n```plate\n"));
  // 材料里没有的数（模型自己算的差额）、单位不同、没有说前后的词、已经有数据图：都不补。
  assert.equal(changePlate("收入 3600 万美元，目标还差 6400 万美元。", material), undefined);
  assert.equal(changePlate("预计 2400 万次 clone，收入 3600 万美元。", material), undefined);
  assert.equal(changePlate("年化收入约 3600 万美元，1 亿美元。", material), undefined);
  assert.equal(changePlate("```plate\n{\"change\":{\"was\":\"1\",\"now\":\"2\"}}\n```\n\n" + md, material), undefined);
});

test("次数、时长、钱对不上材料的句子删掉，对得上的留下", async () => {
  const { groundNumbers } = await import("./report-tidy.ts");
  const material = "11/7 周六 6时12分；平常一天 7时10分；Hermes 2400 万次 clone；打车 26.08 元";
  const md = "最短的三晚只有 6 时 12 分。昨晚 6 时 12 分，比平常 7 时 10 分少。每周练三次就行。\n\n## 小标题 9 次\n\n- 打车 26.08 元\n- 两天 7 笔全归买东西。\n\nclone 有 2410 万次。";
  assert.equal(groundNumbers(md, material), "昨晚 6 时 12 分，比平常 7 时 10 分少。每周练三次就行。\n\n- 打车 26.08 元");
});

test("他自己最近几天的数画成柱子：睡眠按小时，三天以上有起伏才画", async () => {
  const { ownSeriesPlate } = await import("./own-numbers.ts");
  const sleep = { id: "sleep", title: "睡眠", unit: "minutes", latest: 372, days: [{ day: "2026-11-05", value: 420 }, { day: "2026-11-06", value: 390 }, { day: "2026-11-07", value: 372 }] } as unknown as Parameters<typeof ownSeriesPlate>[0][number];
  assert.deepEqual(JSON.parse(ownSeriesPlate([sleep])!), { series: { kind: "bars", unit: "小时", items: [{ label: "11/5", n: 7 }, { label: "11/6", n: 6.5 }, { label: "11/7", n: 6.2 }] } });
  assert.equal(ownSeriesPlate([{ ...sleep, days: sleep.days.slice(0, 2) }]), undefined);
});

test("占比几块不是全部（和材料写的百分比对不上）不画；讲怎么画图的句子删掉；目标前的时间词不当名字", async () => {
  const { groundedPlate, dropFailedPlates } = await import("./report-tidy.ts");
  const { changePlate } = await import("./change-plate.ts");
  const material = "常见一晚（6h30）浅睡 60% · 深睡 5%（44 分钟），浅睡 234 分钟";
  assert.equal(groundedPlate(JSON.stringify({ series: { kind: "share", unit: "分钟", items: [{ label: "浅睡", n: 234 }, { label: "深睡", n: 44 }] } }), material), false);
  assert.equal(dropFailedPlates("开头。还是只画最新的数吧，一段就说清。后面。", []).markdown, "开头。后面。");
  const added = changePlate("2026 年 9 月中年化收入约 3600 万美元，公司想年底前冲过 1 亿美元。", "年化收入约 3600 万美元，年底 1 亿美元")!;
  assert.equal(JSON.parse(added.raw).change.what, "年化收入");
});

test("冒号引出的东西没了，那句删掉；正文不写今天几号", async () => {
  const { dropFailedPlates } = await import("./report-tidy.ts");
  const md = "深睡是估的。一晚的睡眠是几段拼起来的，各占多少：\n\n```plate\n{\"series\":{\"kind\":\"share\",\"unit\":\"%\",\"items\":[{\"label\":\"浅睡\",\"n\":60},{\"label\":\"深睡\",\"n\":5}]}}\n```\n\n今天是 11 月 9 日，先装上试试。照 README 装。\n\n要准备的：\n\n- 一台电脑";
  assert.equal(dropFailedPlates(md, [null]).markdown, "深睡是估的。\n\n照 README 装。\n\n要准备的：\n\n- 一台电脑");
});

test("记账：每天按名目合起来，原值不取整；卡讲的那天画成横条", async () => {
  const { dayParts, ownNumbersText, ownSeriesPlate } = await import("./own-numbers.ts");
  const entries = [{ day: "2026-11-05", value: 26.08, label: "打车" }, { day: "2026-11-05", value: 16.9, label: "吃饭" }, { day: "2026-11-05", value: 6.1, label: "奶茶" }, { day: "2026-11-09", value: 20, label: "买东西" }, { day: "2026-11-09", value: 18.5, label: "买东西" }];
  const metric = { id: "c_spending", title: "记账", unit: "custom", unitLabel: "元", kind: "total", latest: 38.5, latestDay: "2026-11-09", usual: null, days: [{ day: "2026-11-05", value: 49.08 }, { day: "2026-11-09", value: 38.5 }], parts: [{ label: "买东西", value: 38.5 }], dayParts: dayParts(entries) } as unknown as Parameters<typeof ownNumbersText>[0][number];
  const text = ownNumbersText([metric]);
  assert.ok(text.includes("49.08元") && text.includes("吃饭 16.9元") && text.includes("买东西 38.5元") && text.includes("这2天合计 87.58元"), text);
  const plate = JSON.parse(ownSeriesPlate([metric], "三笔合计 48.98，打车 26.08，吃饭 16.8，奶茶 6.1")!);
  assert.deepEqual(plate.series.items.map((item: { n: number }) => item.n), [26.08, 16.9, 6.1]);
  assert.equal(plate.series.kind, "share");
});

test("抓回来的原文和标题不是一回事的出处不用", async () => {
  const { offTopicPage } = await import("./card-report.ts");
  const meeting = "ai-meeting-room 是一个会议室预订工具，CocoLoop 商店上架了插件。".repeat(20);
  assert.equal(offTopicPage("飞书个人记账模板，分类统计每天花销", meeting), true);
  assert.equal(offTopicPage("飞书个人记账模板，分类统计每天花销", `这份飞书个人记账模板按分类统计每天的花销。${meeting}`), false);
  assert.equal(offTopicPage("飞书个人记账模板，分类统计每天花销", "太短"), false);
});

test("前后变化只画同一个量：名字残缺、后面跟着别的名词不补", async () => {
  const { changePlate } = await import("./change-plate.ts");
  const material = "9000 万美元融资，年化收入约 3600 万美元，年底目标 1 亿美元";
  assert.equal(changePlate("Hermes 带来了人气和这次 9000 万美元融资，年化收入约 3600 万美元，目标是年底 1 亿美元。", material), undefined);
  assert.equal(changePlate("融资 9000 万美元，年化收入 3600 万美元，计划年底更高。", material), undefined);
  assert.equal(JSON.parse(changePlate("年化收入 3600 万美元，年底目标 1 亿美元，接下来两个月要再长 3 倍。", material)!.raw).change.what, "年化收入");
  const added = changePlate("年化收入约 3600 万美元，目标年底达到 1 亿美元。", material)!;
  assert.deepEqual(JSON.parse(added.raw).change, { what: "年化收入", was: "3600万美元", now: "1亿美元", goal: true });
});

test("百分比占比加起来不到一整条不画", async () => {
  const { groundedPlate } = await import("./report-tidy.ts");
  const material = "浅睡 60% · 深睡 5%；打车 55% 吃饭 31% 奶茶 14%";
  assert.equal(groundedPlate(JSON.stringify({ series: { kind: "share", unit: "%", items: [{ label: "浅睡", n: 60 }, { label: "深睡", n: 5 }] } }), material), false);
  assert.equal(groundedPlate(JSON.stringify({ series: { kind: "share", unit: "%", items: [{ label: "打车", n: 55 }, { label: "吃饭", n: 31 }, { label: "奶茶", n: 14 }] } }), material), true);
});

test("出处撑不住引它的那句就去掉编号；别家手表的出处不用", async () => {
  const { dropUnsupportedCites } = await import("./report-tidy.ts");
  const { otherWearable } = await import("./card-report.ts");
  const sources = [
    { n: 1, title: "飞书个人记账", url: "https://a.com/1", excerpt: "ai-meeting-room CocoLoop 商店 插件 飞书个人记账" },
    { n: 2, title: "记账怎么分类", url: "https://b.com/2", excerpt: "按名目分类记账，月底看分类合计和占比，哪一项花得最多一眼就知道" },
  ];
  const md = "按名目分类记账，分类合计和占比一眼就看出来 [1]。月底看哪一项花得最多 [2]。\n\n```plate\n{\"photo\":[1]}\n```";
  assert.equal(dropUnsupportedCites(md, sources), "按名目分类记账，分类合计和占比一眼就看出来。月底看哪一项花得最多 [2]。\n\n```plate\n{\"photo\":[1]}\n```");
  assert.equal(otherWearable("Garmin Sleep Tracking 怎么看", ["Galaxy Watch7", "iPhone"]), true);
  assert.equal(otherWearable("三星 Galaxy Watch 睡眠分期", ["Galaxy Watch7"]), false);
  assert.equal(otherWearable("Garmin、华为、三星手表睡眠横评", ["Galaxy Watch7"]), false);
  assert.equal(otherWearable("手表测睡眠准吗", ["Galaxy Watch7"]), false);
  assert.equal(otherWearable("Garmin Sleep Tracking", []), false);
});

test("讲解卡标题讲的是他的数才带上他的那份", async () => {
  const { titledMetrics } = await import("./own-numbers.ts");
  const metrics = [{ id: "sleep", title: "睡眠", latest: 372 }, { id: "heart_rate", title: "心率", latest: 54 }] as unknown as Parameters<typeof titledMetrics>[1];
  assert.deepEqual(titledMetrics("深睡 44 分钟不算少，四段看趋势", metrics).map((metric) => metric.id), ["sleep"]);
  assert.deepEqual(titledMetrics("Hermes 的护城河", metrics), []);
});

test("开头是图就挪到第一段字后面；图标题计数对不上就不要标题", async () => {
  const { textFirst, checkPlateTitle } = await import("./report-tidy.ts");
  assert.equal(textFirst("```plate\n{}\n```\n\n你两天花了 87.58 元。\n\n## 小标题\n\n后面。"), "你两天花了 87.58 元。\n\n```plate\n{}\n```\n\n## 小标题\n\n后面。");
  assert.equal(textFirst("开头。\n\n```plate\n{}\n```"), "开头。\n\n```plate\n{}\n```");
  const items = [{ label: "打车", n: 26.08 }, { label: "吃饭", n: 31.8 }, { label: "奶茶", n: 6.1 }, { label: "买东西", n: 38.5 }];
  const material = "这2天合计 87.58元，11/5 打车 26.08元，共 7 笔";
  assert.equal(JSON.parse(checkPlateTitle(JSON.stringify({ title: "两天四笔支出按分类拆开", series: { kind: "share", items } }), material)).title, undefined);
  assert.equal(JSON.parse(checkPlateTitle(JSON.stringify({ title: "两天 7 笔分成四类", series: { kind: "share", items } }), material)).title, "两天 7 笔分成四类");
  assert.equal(JSON.parse(checkPlateTitle(JSON.stringify({ title: "分成三类", series: { kind: "share", items } }), material)).title, undefined);
});

test("这周、上周、昨天和同一句写的日子对不上就去掉这个词", async () => {
  const { fixRelativeDays } = await import("./report-tidy.ts");
  // 是星期一。
  assert.equal(fixRelativeDays("这周最长的 10/31 周六睡了 9 小时。", "2026-11-09"), "最长的 10/31 周六睡了 9 小时。");
  assert.equal(fixRelativeDays("上周最长的 10/31 周六睡了 9 小时。", "2026-11-09"), "上周最长的 10/31 周六睡了 9 小时。");
  assert.equal(fixRelativeDays("昨晚（11 月 8 日）睡了 6 小时。这周你睡得少。", "2026-11-09"), "昨晚（11 月 8 日）睡了 6 小时。这周你睡得少。");
  assert.equal(fixRelativeDays("昨天 11/5 花了 49.08 元。", "2026-11-09"), "11/5 花了 49.08 元。");
});

test("计划没要视频时拿卡的标题去搜", async () => {
  const { videoQuery } = await import("./card-report.ts");
  assert.equal(videoQuery("Hermes 赢在一行命令，不是更聪明"), "Hermes 赢在一行命令");
});

test("讲他自己记录的句子只认他自己的数；不用「我猜」；前后变化认更多说法", async () => {
  const { groundOwnNumbers, tidyReport } = await import("./report-tidy.ts");
  const { changePlate } = await import("./change-plate.ts");
  const own = "睡眠：11/7 6时12分\n平常一天 7时10分";
  assert.equal(groundOwnNumbers("报告里「深睡 48 分钟」这种数是估的。深睡一般占 20%。你昨晚睡了 6 时 12 分。", own), "深睡一般占 20%。你昨晚睡了 6 时 12 分。");
  assert.equal(groundOwnNumbers("报告里「深睡 48 分钟」这种数是估的。", undefined), "报告里「深睡 48 分钟」这种数是估的。");
  assert.equal(tidyReport("我猜头部电极那一侧更准。", []), "可能头部电极那一侧更准。");
  const material = "年化收入约 3600 万美元，年底 1 亿美元";
  assert.equal(JSON.parse(changePlate("年化收入约 3600 万美元，年底冲刺 1 亿美元。", material)!.raw).change.what, "年化收入");
  assert.equal(JSON.parse(changePlate("年化收入约 3600 万美元，离年底 1 亿美元的目标还远。", material)!.raw).change.what, "年化收入");
});

test("时间词连着后面的字删；最长最短按他的数核对；两方写回正文；变化图标题要讲那个量", async () => {
  const { fixRelativeDays, checkSuperlatives, textPlate, checkPlateTitle } = await import("./report-tidy.ts");
  assert.equal(fixRelativeDays("这一周多里最长的一晚是 10/31。", "2026-11-09"), "最长的一晚是 10/31。");
  assert.equal(fixRelativeDays("- 这周里 11/1 周日睡得最长。", "2026-11-09"), "- 11/1 周日睡得最长。");
  const own = "睡眠：11/7 周六 6时12分\n每天：10/31 周六 9时13分，11/1 周日 6时52分，11/2 周一 9时10分，11/3 周二 6时20分，11/7 周六 6时12分";
  assert.equal(checkSuperlatives("最短的是 11/3，6 时 20 分。11/7 6 时 12 分最低。10/31 睡得最长。", own, "2026-11-09"), "11/7 6 时 12 分最低。10/31 睡得最长。");
  assert.equal(checkSuperlatives("11/1 周日是那周最短的一晚。", own, "2026-11-09"), "11/1 周日是那周最短的一晚。");
  assert.equal(textPlate(JSON.stringify({ sides: { a: { name: "手表推算", value: "靠心率和动作" }, b: { name: "脑电实测", value: "贴电极看脑波" } } }), false), "- 手表推算：靠心率和动作\n- 脑电实测：贴电极看脑波");
  assert.equal(textPlate(JSON.stringify({ sides: { a: { name: "A", value: "1" }, b: { name: "B", value: "2" } } })), undefined);
  assert.equal(JSON.parse(checkPlateTitle(JSON.stringify({ title: "clone 量已经很大，钱才刚起步", change: { what: "年化收入", was: "3600万美元", now: "1亿美元" } }), "")).title, undefined);
  assert.equal(JSON.parse(checkPlateTitle(JSON.stringify({ title: "收入离年底目标还差两倍多", change: { what: "年化收入", was: "3600万美元", now: "1亿美元" } }), "")).title, "收入离年底目标还差两倍多");
});

test("量的名字和数中间夹着时间也认得出", async () => {
  const { changePlate } = await import("./change-plate.ts");
  const added = changePlate("Hermes 累计被 clone 超过 2400 万次，年化收入在 9 月中旬约 3600 万美元，公司自己预计年底前突破 1 亿美元。", "年化收入约 3600 万美元，年底 1 亿美元，2400 万次")!;
  assert.deepEqual(JSON.parse(added.raw).change, { what: "年化收入", was: "3600万美元", now: "1亿美元", goal: true });
});

test("正文认不出时从材料里抽现在和目标补变化图", async () => {
  const { materialChange } = await import("./change-plate.ts");
  const material = "个人市场已经证明渗透能力，但 3600 万美元年化收入说明变现仍在早期。年底 1 亿美元的目标，本质是一场考试。2400 万次 clone。";
  const md = "Hermes 值得装。\n\n它现在一年能收 3600 万美元，离企业化还远。\n\n最后。";
  const added = materialChange(md, material)!;
  assert.deepEqual(JSON.parse(added.raw).change, { what: "年化收入", was: "3600万美元", now: "1亿美元", goal: true });
  assert.ok(added.markdown.includes("还远。\n\n```plate"));
  assert.equal(materialChange("Hermes 值得装。\n\n讲别的。", material), undefined);
  assert.equal(materialChange(md, "这次 9000 万美元融资，年化收入 3600 万美元。"), undefined);
});

test("带着她的睡眠数时，账上没有的分期时长一律删；占位句删", async () => {
  const { dropStageDurations } = await import("./report-tidy.ts");
  const own = "睡眠：11/7 周六 6时12分\n平常一天 7时10分";
  assert.equal(dropStageDurations("手表显示深睡 44 分钟。深睡一般占 20%。昨晚 6 时 12 分。", own), "深睡一般占 20%。昨晚 6 时 12 分。");
  assert.equal(dropStageDurations("总时长是几分几秒，手表给出的分期比例，是估算出来的数。后面。", undefined), "后面。");
  assert.equal(dropStageDurations("手表显示深睡 44 分钟。", undefined), "手表显示深睡 44 分钟。");
});

test("小标题也核对分期时长；周末工作日的规律按她的数核对；占比从大到小", async () => {
  const { dropStageDurations, checkPatterns, checkPlateTitle, stageOk } = await import("./report-tidy.ts");
  const own = "睡眠：11/7 周六 6时12分\n每天：10/31 周六 9时13分，11/2 周一 9时10分，11/3 周二 6时20分，11/4 周三 7时50分，11/7 周六 6时12分，11/8 周日 6时30分";
  assert.equal(dropStageDurations("## 深睡 44 分钟这类数字，是算出来的\n\n后面。", own), "后面。");
  assert.equal(JSON.parse(checkPlateTitle(JSON.stringify({ title: "深睡 44 分钟", series: { kind: "bars", items: [] } }), "", stageOk(own))).title, undefined);
  // 周末平均 7时20分，工作日 7时47分：周末并不更长。
  assert.equal(checkPatterns("周末补得回来，工作日容易短。周末也按时起床。每到周一就睡得少。昨晚短。", own, "2026-11-09"), "周末也按时起床。昨晚短。");
  assert.equal(checkPatterns("工作日反而睡得多一点。", own, "2026-11-09"), "工作日反而睡得多一点。");
  const { buildPlate } = await import("../shelf/cards/plate.ts");
  const layout = await buildPlate(JSON.stringify({ series: { kind: "share", unit: "元", items: [{ label: "打车", n: 26.08 }, { label: "奶茶", n: 6.1 }, { label: "买东西", n: 38.5 }] } }), "life");
  const shares = layout!.blocks.find((block) => (block as { type: string }).type === "shares") as { items: { label: string }[] };
  assert.deepEqual(shares.items.map((item) => item.label), ["买东西", "打车", "奶茶"]);
});

test("说谁占大头要和图对得上；对不上的标题去掉、亮最大那块；营销号视频不要", async () => {
  const { leadersOk, checkLeaders, checkPlateTitle, junkVideo } = await import("./report-tidy.ts");
  const items = [{ label: "打车", n: 26.08 }, { label: "吃饭", n: 16.9 }, { label: "奶茶", n: 6.1 }, { label: "买东西", n: 38.5 }];
  assert.equal(leadersOk("两天各分类花销，吃饭打车占大头", items), false);
  assert.equal(leadersOk("买东西和打车占大头", items), true);
  assert.equal(leadersOk("奶茶花得最少", items), true);
  assert.equal(leadersOk("打车花得最多，奶茶最少", items), false);
  const raw = JSON.stringify({ title: "两天各分类花销，吃饭打车占大头", series: { kind: "share", unit: "元", items } });
  const fixed = checkPlateTitle(raw, "");
  assert.equal(JSON.parse(fixed).title, undefined);
  const { buildPlate } = await import("../shelf/cards/plate.ts");
  const shares = (await buildPlate(fixed, "life"))!.blocks.find((block) => (block as { type: string }).type === "shares") as { lead: number; items: { label: string }[] };
  assert.equal(shares.items[shares.lead]!.label, "买东西");
  const md = "吃饭是花得最多的一类。\n\n```plate\n" + raw + "\n```\n\n买东西最多。";
  assert.equal(checkLeaders(md), "```plate\n" + raw + "\n```\n\n买东西最多。");
  assert.equal(junkVideo("飞书记账 分类管理 功能【熊猫头】"), true);
  assert.equal(junkVideo("副业月入过万！！记账也能赚钱"), true);
  assert.equal(junkVideo("Mac 装爱马仕 AI (Hermes Agent) 保姆级教程｜一行命令，3 分钟跑起来"), false);
});
