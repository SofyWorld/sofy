import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPlate, parsePlate, pickEpisode, plateLayout, plateSources, seriesLead, seriesValue } from "./plate.ts";
import { imageMatches, type Asset } from "./resolve.ts";

const asset = (name: string, type: string): Asset => ({ key: `${type}|${name}`, name, type, kind: "photo", src: `/media/${name}.jpg`, ratio: 1, found: true, from: "test" });

test("正文里写完的图按顺序认出来，没写完的不算", () => {
  const markdown = "开头\n\n```plate\n{\"place\":\"上海 武康大楼\"}\n```\n\n中间\n\n```plate\n{\"number\":{\"value\":\"3\"}}\n```\n\n```plate\n{\"quote\":";
  assert.deepEqual(plateSources(markdown), ['{"place":"上海 武康大楼"}', '{"number":{"value":"3"}}']);
});

test("坏 JSON、没有主体的图不要", () => {
  assert.equal(parsePlate("{not json"), undefined);
  assert.equal(parsePlate(JSON.stringify({ title: "只有标题" })), undefined);
});

test("两方对比排成卡面的对阵，每方的图按名字对上", () => {
  const plate = parsePlate(JSON.stringify({ title: "选石头", sides: { a: { name: "石头", value: "¥2,999" }, b: { name: "追觅", value: "¥3,299" } }, note: "便宜三百，吸力一样" }))!;
  const layout = plateLayout(plate, "life", [asset("追觅", "product"), asset("石头", "product")])!;
  assert.deepEqual(layout.blocks.map((block) => block.type), ["title", "faceoff", "body"]);
  const faceoff = layout.blocks[1] as { a: { image?: number; num?: string }; b: { image?: number } };
  assert.deepEqual([faceoff.a.num, faceoff.a.image, faceoff.b.image], ["¥2,999", 1, 0]);
  assert.equal(layout.paper, "white");
  assert.equal((layout.assets as unknown[]).length, 2);
});

test("几样东西全列出来，不像卡面那样截成三条，每条配图", () => {
  const list = ["a", "b", "c", "d", "e"].map((label) => ({ label, note: `${label} 的一句`, image: label }));
  const layout = plateLayout(parsePlate(JSON.stringify({ items: { ordered: false, list } }))!, "study", [asset("c", "book")])!;
  const items = layout.blocks[0]!.items as { label: string; image?: number }[];
  assert.equal(items.length, 5);
  assert.deepEqual(items.map((item) => item.image), [undefined, undefined, 0, undefined, undefined]);
});

test("几个关键数排成一格一个，只有一个就是一个大数加一句", () => {
  const facts = (n: number) => Array.from({ length: n }, (_, at) => ({ v: `${at + 10}`, label: `第${at}` }));
  assert.equal(plateLayout(parsePlate(JSON.stringify({ facts: facts(4) }))!, "life", [])!.blocks[0]!.type, "figures");
  assert.deepEqual(plateLayout(parsePlate(JSON.stringify({ facts: facts(1) }))!, "life", [])!.blocks.map((block) => [block.type, block.text]), [["display", "10"], ["body", "第0"]]);
});

test("有先后、名字都是日子的是时间线；有一条不是日子就还是步骤", () => {
  const steps = (labels: string[]) => plateLayout(parsePlate(JSON.stringify({ items: { ordered: true, list: labels.map((label) => ({ label, note: "一件事" })) } }))!, "life", [])!.blocks[0]!;
  assert.equal(steps(["2026-03", "2026-07-16", "2026 年中", "11 月 3 日"]).face, "time");
  assert.equal(steps(["Q3", "下半年"]).face, "time");
  assert.equal(steps(["约号", "11 月 3 日"]).face, undefined);
});

test("只给要配图的东西是一组照片：菜、地方叠成一手牌，取不到图就不画", () => {
  const plate = parsePlate(JSON.stringify({ finds: [{ find: "dish", q: "生煎", name: "生煎" }, { find: "dish", q: "小笼", name: "小笼" }] }))!;
  const fan = plateLayout(plate, "life", [asset("生煎", "dish"), asset("小笼", "dish")])!;
  assert.deepEqual(fan.blocks[0], { type: "images", list: [0, 1], face: "fan" });
  assert.equal(plateLayout(plate, "life", []), undefined);
});

test("原话带上是谁说的", () => {
  const layout = plateLayout(parsePlate(JSON.stringify({ quote: { text: "今年先不涨", who: "王姐" } }))!, "life", [])!;
  assert.deepEqual(layout.blocks.map((block) => block.text), ["今年先不涨", "—— 王姐"]);
});

test("模型少写一层也认：items 直接是一串、原话只写了一句字", () => {
  const items = parsePlate(JSON.stringify({ items: [{ label: "3 月", note: "首次进厂" }, { label: "11 月", note: "整班 8 小时" }] }))!;
  assert.deepEqual(items.items, { ordered: false, list: [{ label: "3 月", note: "首次进厂" }, { label: "11 月", note: "整班 8 小时" }] });
  assert.deepEqual(parsePlate(JSON.stringify({ quote: "今年先不涨" }))!.quote, { text: "今年先不涨" });
});

test("photo 插原文的配图：只有一张时是这块图的主角，有别的主体时铺在顶上", () => {
  const page = (n: number): Asset => ({ key: `page|https://a.com/${n}`, name: `s${n}`, type: "page", kind: "photo", src: `/media/${n}`, ratio: 1.5, found: true, from: "a.com" });
  const alone = plateLayout(parsePlate(JSON.stringify({ photo: 2, note: "总装车间里的两台" }))!, "life", [page(2)])!;
  assert.deepEqual(alone.blocks.map((block) => [block.type, block.role]), [["image", "hero"], ["body", undefined]]);
  const withFacts = plateLayout(parsePlate(JSON.stringify({ photo: [2], facts: [{ v: "8 小时", label: "整班" }, { v: "98%", label: "成功率" }] }))!, "life", [page(2)])!;
  assert.deepEqual(withFacts.blocks.map((block) => block.type), ["image", "figures"]);
});

test("视频画成能点开看的封面，网址跟着这一块", () => {
  const video: Asset = { key: "video|https://www.bilibili.com/video/BV1x", name: "s3", type: "video", kind: "photo", src: "/media/v", ratio: 1.78, found: true, from: "bilibili.com" };
  const layout = plateLayout(parsePlate(JSON.stringify({ photo: [3], title: "现场视频" }))!, "life", [video])!;
  assert.deepEqual(layout.blocks[1], { type: "media", image: 0, face: "video", url: "https://www.bilibili.com/video/BV1x" });
});

test("photo 只认这篇报告的出处编号，编出来的网址取不到", async () => {
  const layout = await buildPlate(JSON.stringify({ photo: [9] }), "life", () => undefined);
  assert.equal(layout, null);
});

test("模型写成 type 加平铺字段也认", () => {
  assert.deepEqual(parsePlate(JSON.stringify({ type: "photo", source: 2 }))!.photo, [2]);
  assert.deepEqual(parsePlate(JSON.stringify({ type: "change", what: "单价", was: "六七十万", now: "25 万" }))!.change, { what: "单价", was: "六七十万", now: "25 万" });
  assert.equal(parsePlate(JSON.stringify({ type: "place", name: "小米汽车工厂", city: "北京" }))!.place, "小米汽车工厂 北京");
  assert.equal(parsePlate(JSON.stringify({ type: "facts", facts: [{ v: "80 亿", label: "参数" }] }))!.facts!.length, 1);
});

test("讲到一个地方：取到照片时铺在地图上面", () => {
  const place: Asset = { key: "place|清水寺 京都", name: "清水寺 京都", type: "place", kind: "photo", src: "/media/p", ratio: 1.5, found: true, from: "维基百科" };
  const layout = plateLayout(parsePlate(JSON.stringify({ title: "清晨 6 点开门", place: "清水寺 京都" }))!, "life", [place])!;
  assert.deepEqual(layout.blocks.map((block) => [block.type, block.role]), [["image", "hero"], ["title", undefined], ["map", undefined]]);
});

test("10/30、11/1–3 这样的也是日子；图里的字去掉出处编号", () => {
  const plate = parsePlate(JSON.stringify({ items: { ordered: true, list: [{ label: "10/30", note: "红叶日历上线 [8]" }, { label: "11/1–3", note: "永观堂秋期公开 [1,2]" }] } }))!;
  assert.equal(plateLayout(plate, "life", [])!.blocks[0]!.face, "time");
  assert.deepEqual(plate.items!.list.map((item) => item.note), ["红叶日历上线", "永观堂秋期公开"]);
});

test("pics 用先配好的图：只有一张时是主角", async () => {
  const pic: Asset = { key: "image|assembly line", name: "装配线", type: "image", kind: "photo", src: "/media/a", ratio: 1.5, found: true, from: "维基共享资源" };
  const layout = await buildPlate(JSON.stringify({ pics: ["装配线"], note: "机器人在总装车间" }), "life", () => undefined, new Map([["装配线", pic]]));
  assert.deepEqual(layout!.blocks.map((block) => [block.type, block.role]), [["image", "hero"], ["body", undefined]]);
});

test("播客的某一集：订阅源里按标题找到音频；找不到就点了去播客 App", () => {
  const xml = `<rss><channel><item><title><![CDATA[第 120 期：我们为什么焦虑]]></title><enclosure url="https://cdn.x/120.mp3" type="audio/mpeg"/></item><item><title>第 119 期</title><enclosure url="https://cdn.x/119.mp3"/></item></channel></rss>`;
  assert.deepEqual(pickEpisode(xml, "为什么焦虑"), { url: "https://cdn.x/120.mp3", title: "第 120 期：我们为什么焦虑" });
  assert.equal(pickEpisode(xml, "不存在的一期"), undefined);
  const podcast: Asset = { key: "podcast|随机波动", name: "随机波动", type: "podcast", kind: "art", src: "https://a/b.jpg", ratio: 1, found: true, from: "Apple 目录", link: "https://podcasts.apple.com/x" };
  const listen = plateLayout(parsePlate(JSON.stringify({ finds: [{ find: "podcast", q: "随机波动" }], episode: "为什么焦虑" }))!, "life", [podcast], { url: "https://cdn.x/120.mp3", title: "第 120 期" })!;
  assert.deepEqual(listen.blocks[0], { type: "media", face: "audio", url: "https://cdn.x/120.mp3", image: 0, text: "第 120 期" });
  const show = plateLayout(parsePlate(JSON.stringify({ finds: [{ find: "podcast", q: "随机波动" }] }))!, "life", [podcast])!;
  assert.equal(show.blocks[0]!.url, "https://podcasts.apple.com/x");
});

test("少了一层的几样东西、一串数也认；pics 名字带着来源括号也对得上", async () => {
  assert.equal(parsePlate(JSON.stringify({ ordered: true, list: [{ label: "椅子坐起" }, { label: "靠墙静蹲" }] }))!.items!.ordered, true);
  assert.equal(parsePlate(JSON.stringify({ kind: "bars", unit: "次", items: [{ label: "a", n: 1 }, { label: "b", n: 2 }, { label: "c", n: 3 }] }))!.series!.kind, "bars");
  const pic: Asset = { key: "image|wall sit", name: "靠墙静蹲", type: "image", kind: "photo", src: "/media/w", ratio: 1, found: true, from: "维基共享资源" };
  const layout = await buildPlate(JSON.stringify({ pics: ["靠墙静蹲（维基共享资源）"] }), "life", () => undefined, new Map([["靠墙静蹲", pic]]));
  assert.ok(layout);
});

test("清单里每一条按名字配上先配好的图", async () => {
  const pic = (name: string): Asset => ({ key: `image|${name}`, name, type: "image", kind: "photo", src: `/media/${name}`, ratio: 1, found: true, from: "维基共享资源" });
  const pictures = new Map([["靠墙静蹲", pic("靠墙静蹲")], ["推墙俯卧撑", pic("推墙俯卧撑")]]);
  const layout = await buildPlate(JSON.stringify({ items: { list: [{ label: "椅子坐站" }, { label: "靠墙静蹲", image: "靠墙静蹲" }, { label: "推墙俯卧撑" }] } }), "life", () => undefined, pictures);
  assert.deepEqual((layout!.blocks[0]!.items as { image?: number }[]).map((item) => item.image), [undefined, 0, 1]);
});

test("只有一张照片时铺在顶上，书、片的封面照旧排成一排", () => {
  const robot: Asset = { key: "product|CyberOne", name: "CyberOne", type: "product", kind: "photo", src: "/media/r", ratio: 1.3, found: true, from: "维基百科" };
  assert.deepEqual(plateLayout(parsePlate(JSON.stringify({ finds: [{ find: "product", q: "CyberOne" }] }))!, "life", [robot])!.blocks[0], { type: "image", image: 0, role: "hero" });
});

test("共享资源的图要对得上描述：多数实词在文件名、说明、分类里", () => {
  assert.equal(imageMatches("senior doing chair squat", "File:Ash Wednesday at St Mary's.jpg Children receive ashes"), false);
  assert.equal(imageMatches("senior doing chair squat", "File:Elderly woman chair squats exercise.jpg"), true);
  assert.equal(imageMatches("Kiyomizu-dera autumn leaves", "File:Kiyomizu-dera, Kyoto, November 2016 -01.jpg Autumn leaves around the temple"), true);
  assert.equal(imageMatches("heat pump diagram", "Schematic of an absorption chiller"), false);
  // 按词头比：management、memorial、player 不算碰上 agent、memory、layer。
  assert.equal(imageMatches("agent memory layer", "File:Knowing somebody was waiting.jpg Estate management memorial player"), false);
  assert.equal(imageMatches("agent memory layer", "AI agents with a shared memory layer"), true);
});

test("详情里的图只配有样子的真东西：图库示意图、界面截图丢掉", () => {
  const plate = parsePlate(JSON.stringify({ title: "记忆层", finds: [{ find: "image", q: "agent memory layer", name: "记忆层" }, { find: "person", q: "雷军", name: "雷军" }] }));
  assert.deepEqual(plate?.finds?.map((find) => find.find), ["person"]);
  assert.equal(parsePlate(JSON.stringify({ finds: [{ find: "image", q: "humanoid robot", name: "机器人" }] })), undefined);
});

test("不是替他挑的报告不画 xx vs xx：两方改成并排两条，打完的比分照旧", async () => {
  const concept = JSON.stringify({ title: "手表和睡眠监测量的不是一回事", sides: { a: { name: "手表", value: "心率推算" }, b: { name: "多导睡眠监测", value: "量脑波" } } });
  const plain = await buildPlate(concept, "rest", () => undefined, new Map(), { versus: false });
  assert.ok(plain && !JSON.stringify(plain).includes("faceoff"));
  assert.ok(JSON.stringify(plain).includes("多导睡眠监测"));
  const score = JSON.stringify({ sides: { a: { name: "BLU", value: "3" }, b: { name: "RED", value: "0" }, result: true } });
  assert.ok(JSON.stringify(await buildPlate(score, "life", () => undefined, new Map(), { versus: false })).includes("score"));
  assert.ok(JSON.stringify(await buildPlate(concept, "rest", () => undefined, new Map(), { versus: true })).includes("faceoff"));
});

test("一串数没起伏不画柱子：至少三个不同的数", () => {
  assert.equal(parsePlate(JSON.stringify({ series: { kind: "bars", items: [{ label: "a", n: 1 }, { label: "b", n: 2 }, { label: "c", n: 1 }, { label: "d", n: 2 }] } })), undefined);
  assert.ok(parsePlate(JSON.stringify({ series: { kind: "bars", unit: "分", items: [{ label: "a", n: 1 }, { label: "b", n: 3 }, { label: "c", n: 2 }] } }))?.series);
  // 没写单位、拿日期当数的不画（几家的发布日 2、5、31 号画成柱子）。
  assert.equal(parsePlate(JSON.stringify({ series: { kind: "bars", items: [{ label: "a", n: 1 }, { label: "b", n: 3 }, { label: "c", n: 2 }] } }))?.series, undefined);
  assert.equal(parsePlate(JSON.stringify({ series: { kind: "bars", unit: "日", items: [{ label: "商汤", n: 2 }, { label: "DeepSeek", n: 31 }, { label: "阿里云", n: 5 }] } }))?.series, undefined);
});

test("柱子亮标题点到的那根，没点到的：日子亮最后一根，几样东西亮最大的", () => {
  const stages = [{ label: "浅睡", n: 4 }, { label: "深睡", n: 1.2 }, { label: "REM 等", n: 1.5 }];
  assert.equal(seriesLead(stages, "深睡只占一成多"), 1);
  assert.equal(seriesLead(stages, "这晚睡得怎么样"), 0);
  assert.equal(seriesLead([{ label: "11/3", n: 3 }, { label: "11/4", n: 9 }, { label: "11/5", n: 4 }]), 2);
  assert.equal(seriesValue(7.25, "小时"), "7.25小时");
  assert.equal(seriesValue(36000, "万美元"), "36,000万美元");
  assert.equal(seriesValue(12.34, "个百分点"), "12.3");
});

test("几块合起来是一个整体画成 100% 横条，带百分比；图下面不写单位和出处", () => {
  const spend = JSON.stringify({ title: "打车占了一半多", series: { kind: "share", unit: "元", items: [{ label: "打车", n: 26.08 }, { label: "吃饭", n: 16.9 }, { label: "奶茶", n: 6.1 }] }, source: "记账" });
  const layout = plateLayout(parsePlate(spend)!, "life", [])!;
  const shares = layout.blocks.find((block) => block.type === "shares")!;
  assert.equal(shares.lead, 0);
  assert.deepEqual((shares.items as { v?: string }[]).map((item) => item.v), ["53%", "34%", "12%"]);
  assert.ok(!layout.blocks.some((block) => block.type === "source" || /单位/.test(String(block.text ?? ""))));
  const percent = parsePlate(JSON.stringify({ series: { kind: "bars", unit: "%", items: [{ label: "浅睡", n: 55 }, { label: "深睡", n: 20 }, { label: "REM", n: 25 }] } }));
  assert.equal(percent!.series!.kind, "share");
});

test("百分比的横条照写的数标，不按几块的和重算，整条按 100", () => {
  const layout = plateLayout(parsePlate(JSON.stringify({ series: { kind: "share", unit: "%", items: [{ label: "浅睡", n: 60 }, { label: "深睡", n: 5 }] } }))!, "rest", [])!;
  const shares = layout.blocks.find((block) => block.type === "shares")!;
  assert.equal(shares.total, 100);
  assert.deepEqual((shares.items as { v?: string }[]).map((item) => item.v), ["60%", "5%"]);
});

test("柱子标题说最短亮最短的那根，月-日也算日子", () => {
  const nights = [{ label: "10-31", n: 9.2 }, { label: "11-03", n: 6.3 }, { label: "11-06", n: 7.3 }];
  assert.equal(seriesLead(nights, "七晚睡眠时长，最短 6.3 小时"), 1);
  assert.equal(seriesLead(nights, "七晚睡眠时长"), 2);
});
