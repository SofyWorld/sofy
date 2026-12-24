import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { articleImages, readPageMeta } from "../../../../platform/page-meta.ts";
import { catalogForm, catalogForms, imageSlots, menuText, needsImage, validateData } from "./catalog.ts";
import { balanceTitle, byValue, chronological, repeats, unjoin, completeTemplate, type FillDeps, fillMessages, fillTemplate, numbersGrounded, parseFill, seriesMeaningful, type TemplateRequest, wholeWithParts } from "./fill.ts";
import { materialShape, missedForData, missedLine, pickedForms, pickedNumbersQuery, pickedPlay, pickTemplateMessages } from "./pick.ts";
import { storedTemplate } from "./stored.ts";
import { looksGeneric, mergeSpecs, parseSlotSpec, scoreCandidate, shapeOf, type SlotPick, upstreamOf } from "./slots.ts";
import { keepInBucket, type MediaBucket, settle, storedResponse } from "./store.ts";

const here = import.meta.dirname;

test("目录只收第一、二档、没并掉、不靠实时来源的样子；视频、音频卡也给模型挑；套了一层的清单、小结构也收", () => {
  const forms = JSON.parse(readFileSync(`${here}/../../../../../../../packages/client/src/things/form-specs.json`, "utf8")) as { id: string; tier?: number; mergedInto?: string }[];
  for (const form of catalogForms()) {
    const source = forms.find((entry) => entry.id === form.id);
    assert.ok(source && (source.tier === 1 || source.tier === 2) && !source.mergedInto, form.id);
  }
  assert.ok(catalogForm("3.1.1") && catalogForm("6.1.9") && catalogForm("2.2.1"));
  assert.equal(catalogForm("2.3.1"), undefined, "并进 3.3.2 的纯文字步骤不在目录里");
  assert.equal(catalogForm("6.2.6"), undefined, "实时比分没有来源，不出");
  for (const form of catalogForms()) assert.match(menuText(), new RegExp(`(?:：|；)${form.id.replace(/\./g, "\\.")} `), `${form.id} 在短目录里`);
  assert.ok(menuText().length < 2500, "短目录只放编号、名字和半句，规格挑中了再给");
  assert.equal(catalogForm("4.1.2")?.playable, "video");
  assert.equal(catalogForm("5.1.2")?.playable, "audio");
  assert.match(menuText(), /^视频：4\.1\.2 /m, "先定呈现方式：视频卡由模型挑，挑了才按它找视频");
  for (const id of ["1.7.1", "1.5.5", "1.3.8", "1.1.10"]) assert.ok(catalogForm(id), `${id} 套了一层也收`);
  assert.equal(catalogForm("1.7.6"), undefined, "要地图坐标的还填不了");
  assert.match(menuText(), /^照片是主角：3\.1\.1 铺满做底（/m);
});

test("图格：顶层的、清单里每一条的，连着要不要必填", () => {
  assert.deepEqual(imageSlots(catalogForm("6.1.9")!), [{ key: "photo", type: "image", required: true, note: "来源自带的配图" }]);
  assert.deepEqual(imageSlots(catalogForm("3.2.1")!).map(({ note: _note, ...slot }) => slot), [{ key: "items", itemKey: "image", type: "image", required: true }]);
  assert.match(imageSlots(catalogForm("3.2.2")!)[0]?.note ?? "", /48×70/, "格子画多大跟着走，量图的门槛照它");
  assert.ok(needsImage(catalogForm("3.1.1")!));
  assert.ok(!needsImage(catalogForm("2.2.1")!));
});

test("校验照 forms.json：必填、字数、清单几条、去掉模板里没有的字段", () => {
  const form = catalogForm("2.2.1")!;
  const ok = validateData(form, { items: [{ text: "任务规划", detail: "拆出来的一层" }, { text: "工具调用" }], extra: 1 });
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.data, { items: [{ text: "任务规划", detail: "拆出来的一层" }, { text: "工具调用" }] });
  assert.ok(validateData(form, { items: [{ text: "只有一条" }] }).errors.some((error) => error.includes("至少 2 条")));
  assert.ok(validateData(form, { items: [{ text: "这一条写得实在是太长了放不下" }, { text: "二" }] }).errors.some((error) => error.includes("最多 10 个字")));
  assert.ok(validateData(catalogForm("6.1.9")!, { source: "36氪", ago: "2 小时前", headline: "标题", summary: "三句话" }).errors.includes("photo 是必填的"));
});

test("highlight 超出清单的不要（从 0 数，5 项写了 5）", () => {
  const form = catalogForm("2.2.1")!;
  const items = [{ text: "任务规划" }, { text: "工具调用" }];
  assert.equal(validateData(form, { items, highlight: 1 }).data.highlight, 1);
  assert.equal(validateData(form, { items, highlight: 2 }).data.highlight, undefined);
  assert.equal(validateData(form, { items, highlight: -1 }).data.highlight, undefined);
});

test("图格里写的找法：真东西、英文描述、原文的图；乱写的不认", () => {
  assert.deepEqual(parseSlotSpec({ find: "org", q: "DeepSeek", about: ["server room", "中文不要"], page: true }), { find: "org", q: "DeepSeek", about: ["server room"], page: true });
  assert.deepEqual(parseSlotSpec({ find: "image", q: "podcast microphone" }), { about: ["podcast microphone"] });
  assert.deepEqual(parseSlotSpec({ find: "page", q: "https://x.com/a" }), { page: true });
  assert.equal(parseSlotSpec("https://a.jpg"), undefined);
  assert.equal(parseSlotSpec({ about: ["中文"] }), undefined);
});

test("候选打分：打不开的、照片格里的标志、太扁的、太小的不要；清楚、比例对、对得上的分高", () => {
  const photo = shapeOf({ key: "image", type: "image" }, true);
  // 门槛按格子在卡上画多大：新闻卡的一块配图 640×360 够了，整张卡的底不够；卡片库写了 48×70 的小封面 100 宽就行。
  const newsPhoto = shapeOf({ key: "photo", type: "image" }, false);
  assert.ok(scoreCandidate({ src: "a", kind: "photo", from: "x", prior: 2.6, size: { width: 640, height: 360 } }, newsPhoto) !== undefined);
  assert.equal(scoreCandidate({ src: "a", kind: "photo", from: "x", prior: 2.6, size: { width: 640, height: 300 } }, photo), undefined);
  assert.deepEqual(shapeOf({ key: "items", itemKey: "image", type: "image", note: "竖的封面（48×70）" }, false), { ratio: 48 / 70, minShort: 96, photo: true });
  assert.equal(scoreCandidate({ src: "a", kind: "photo", from: "x", prior: 3, reachable: false }, photo), undefined);
  assert.equal(scoreCandidate({ src: "a", kind: "logo", from: "维基", prior: 3, ratio: 3.5 }, photo), undefined);
  assert.equal(scoreCandidate({ src: "a", kind: "photo", from: "x", prior: 2.6, size: { width: 1200, height: 300 } }, photo), undefined);
  assert.equal(scoreCandidate({ src: "a", kind: "photo", from: "x", prior: 2.6, size: { width: 400, height: 300 } }, photo), undefined);
  const article = scoreCandidate({ src: "a", kind: "photo", from: "36kr", prior: 2.6, size: { width: 1200, height: 800 } }, photo)!;
  const banner = scoreCandidate({ src: "b", kind: "photo", from: "36kr", prior: 2.2, size: { width: 1200, height: 630 }, generic: true }, photo)!;
  const stock = scoreCandidate({ src: "c", kind: "photo", from: "flickr", prior: 1.7, size: { width: 2000, height: 1500 } }, photo)!;
  assert.ok(article > stock && stock > banner, `${article} ${stock} ${banner}`);
  // 头像格收标志（机构的号就是它的标志）。
  assert.ok(scoreCandidate({ src: "a", kind: "logo", from: "GitHub", prior: 3, ratio: 1, size: { width: 240, height: 240 } }, shapeOf({ key: "avatar", type: "avatar" }, false))! > 0);
});

test("像网站统一的那张分享图", () => {
  assert.ok(looksGeneric("https://img21.ishopex.cn/2026/11/cover.png"));
  assert.ok(looksGeneric("https://static.36kr.com/og_default.jpg"));
  assert.ok(!looksGeneric("https://img.36kr.com/p/v2/2026/11/03/a8f9c2.jpg"));
});

test("media/ 地址解回原图地址；存好的（s-）没有原图", () => {
  const encoded = btoa("https://upload.wikimedia.org/a.jpg").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  assert.equal(upstreamOf(`media/${encoded}`), "https://upload.wikimedia.org/a.jpg");
  assert.equal(upstreamOf(`media/${encoded}.0123456789abcdef01234567`), "https://upload.wikimedia.org/a.jpg");
  assert.equal(upstreamOf("media/s-0123456789abcdef0123456789abcdef"), undefined);
  assert.equal(upstreamOf("covers/p1.jpg"), undefined);
});

test("正文里的图：懒加载的 data-src 也认，图标、二维码、写明了很小的不要", () => {
  const html = `<head><meta property="og:image" content="https://a.com/cover.png"></head><body>
    <img src="https://a.com/logo.png"><img data-src="https://mmbiz.qpic.cn/x/640?wx_fmt=jpeg" src="data:image/gif;base64,AA">
    <img src="/p/2026/11/shot.jpg" width="1080" height="720"><img src="https://a.com/tiny.jpg" width="40"><img src="https://a.com/qrcode.jpg"></body>`;
  assert.deepEqual(articleImages(html, "https://a.com/news/1"), ["https://mmbiz.qpic.cn/x/640?wx_fmt=jpeg", "https://a.com/p/2026/11/shot.jpg"]);
});

test("正文里的图：只看最长的 <article>；包在链接里去别的网页的是相关阅读的缩略图，不要", () => {
  const html = `<body><article><p>正文</p><img src="https://a.com/p/main.jpg"><p>${"字".repeat(200)}</p></article>
    <aside><article><a href="/news/2"><img src="https://a.com/p/other.jpg"></a></article></aside></body>`;
  assert.deepEqual(articleImages(html, "https://a.com/news/1"), ["https://a.com/p/main.jpg"]);
  const sidebar = `<body><div class="content"><img src="https://a.com/p/main.jpg"></div><div class="jiaodian"><a class="item" href="https://topic.a.com/x" target="_blank"> <img src="https://a.com/p/oil.jpg" alt=""></a></div></body>`;
  assert.deepEqual(articleImages(sidebar, "https://a.com/news/1"), ["https://a.com/p/main.jpg"]);
});

test("压了字的现做分享图（imgix 的 txt、mark 参数）当字卡，不配", () => {
  assert.equal(readPageMeta(`<meta property="og:image" content="https://qiita-user-contents.imgix.net/x?ixlib=rb-4.0.0&w=1200&mark64=aHR0&blend64=aHR0&txt=hi">`, "https://qiita.com/a/items/1").image, undefined);
});

test("每张卡都是左上角大标题：模型写了别的样式也照大标题读；没写多久会旧按三天", () => {
  const filled = parseFill(JSON.stringify({ title: { style: "hidden", text: "腾讯混元\nHy4 发布" }, data: { source: "腾讯云" } }))!;
  assert.deepEqual(filled.title, { style: "big", text: "腾讯混元\nHy4 发布" });
  assert.equal(filled.freshness, "days");
  assert.equal(parseFill("不是 JSON"), undefined);
});

const now = new Date("2026-11-08T09:00:00Z");

function pick(src: string, from = "36kr.com"): SlotPick {
  return { src, upstream: `https://img.example.com/${src}.jpg`, kind: "photo", from, prior: 2.6, score: 3 };
}

function deps(answers: Record<string, unknown>[], found: (spec: unknown) => SlotPick | undefined): FillDeps & { asked: number } {
  const state = {
    asked: 0,
    ask: async () => JSON.stringify(answers[state.asked++] ?? {}),
    find: async (spec: unknown) => found(spec),
    settle: async (chosen: SlotPick) => ({ src: `media/s-${chosen.src}`, fetchedAt: now.toISOString(), validUntil: "2026-12-08T09:00:00.000Z", stored: true }),
    now,
  };
  return state;
}

const request: TemplateRequest = {
  forms: ["6.1.9", "2.2.1"],
  input: { draft: { title: "DeepSeek 开源 Agent 底座，拆成三块" }, material: "DeepSeek 开源 Agent 底座 原文：https://news.example.com/a" },
  pageUrl: "https://news.example.com/a",
  job: "know",
  kind: "study",
  timed: false,
};

const news = { title: { text: "DeepSeek\n开源 Agent" }, label: "AI 行业这周", data: { photo: { page: true, about: ["open source code on screen"] }, source: "商派", ago: "1 天前", headline: "DeepSeek 开源 Agent 底座", summary: "规划、工具、记忆三块拆开开源。" }, freshness: "days" };
const points = { title: { style: "big", text: "DeepSeek 开源三块" }, data: { items: [{ text: "任务规划" }, { text: "工具调用" }, { text: "记忆管理" }], image: { about: ["server room"] } }, freshness: "week" };

test("先定模板再找图：第一个模板的图找到了，就是它；图存进 R2，内容几天后算旧", async () => {
  const fake = deps([news], () => pick("hero"));
  const { template, tried } = await fillTemplate(request, fake);
  assert.deepEqual(tried, []);
  assert.equal(template?.form, "6.1.9");
  assert.equal(template?.rank, 0);
  assert.equal(template?.background, "white");
  assert.equal(template?.data.photo, "media/s-hero");
  assert.deepEqual(template?.media, [{ slot: "photo", from: "36kr.com", stored: true, validUntil: "2026-12-08T09:00:00.000Z" }]);
  assert.equal(template?.validUntil, "2026-11-11T09:00:00.000Z");
  assert.equal(fake.asked, 1);
});

test("必填的图找不到，降到下一个模板；下一个能配照片的找到了照片就拿照片做底", async () => {
  const fake = deps([news, points], (spec) => ((spec as { about?: string[] }).about?.[0] === "server room" ? pick("room", "flickr") : undefined));
  const { template, tried } = await fillTemplate(request, fake);
  assert.deepEqual(tried, [{ form: "6.1.9", reason: "no_image:-" }]);
  assert.equal(template?.form, "2.2.1");
  assert.equal(template?.rank, 1);
  assert.equal(template?.background, "photo");
  assert.equal(template?.data.image, "media/s-room");
  assert.equal(template?.validUntil, "2026-11-15T09:00:00.000Z");
});

test("图都找不到、能用的模板也填不成，交回原来的排法（undefined）", async () => {
  const fake = deps([news, { title: { style: "big", text: "三块" }, data: { items: [{ text: "只有一条" }] }, freshness: "days" }], () => undefined);
  const { template, tried } = await fillTemplate(request, fake);
  assert.equal(template, undefined);
  assert.deepEqual(tried.map((entry) => entry.reason), ["no_image:-", "invalid:items 至少 2 条，只有 1"]);
});

test("清单里一格一张图，同一张不用两次；少了就校验不过", async () => {
  const form = catalogForm("3.2.1")!;
  const items = ["a", "b", "c", "d"].map((name) => ({ image: { find: "music", q: name }, note: `第 ${name} 张` }));
  const filled = parseFill(JSON.stringify({ title: { style: "big", text: "这周新出四张" }, data: { items }, freshness: "week" }))!;
  const full = await completeTemplate(form, filled, { ...request, forms: ["3.2.1"] }, deps([], (spec) => pick((spec as { q: string }).q)));
  assert.ok(!("reason" in full));
  assert.deepEqual((full as unknown as { data: { items: { image: string }[] } }).data.items.map((item) => item.image), ["media/s-a", "media/s-b", "media/s-c", "media/s-d"]);
  const short = await completeTemplate(form, filled, { ...request, forms: ["3.2.1"] }, deps([], (spec) => ((spec as { q: string }).q === "d" ? undefined : pick((spec as { q: string }).q))));
  assert.equal((short as { reason: string }).reason, "invalid:items 至少 4 条，只有 3");
  assert.match((short as { fix?: string }).fix ?? "", /items/, "说清楚哪里不合格，重填时交给模型");
});

test("没写标题的不出，让模型补上左上角大标题", async () => {
  const form = catalogForm("3.1.1")!;
  const filled = parseFill(JSON.stringify({ data: { image: { page: true } }, freshness: "days" }))!;
  const outcome = await completeTemplate(form, filled, request, deps([], () => pick("x")));
  assert.equal((outcome as { reason: string }).reason, "no_title");
  assert.match((outcome as { fix?: string }).fix ?? "", /大标题必写/);
});

test("存在卡上的模板读得回来，样子不在目录里的不认", () => {
  const template = { form: "3.1.1", background: "photo", title: { style: "big", text: "八坂塔" }, corner: { type: "none" }, data: { image: "media/s-x" }, fetchedAt: "", validUntil: "", rank: 0, media: [] };
  assert.equal(storedTemplate({ template })?.form, "3.1.1");
  assert.equal(storedTemplate({ template: { ...template, form: "9.9.9" } }), undefined);
  assert.equal(storedTemplate({}), undefined);
  // 以前存下的小标题、不要标题的不认：排卡面用兜底样子，后台重新套。
  assert.equal(storedTemplate({ template: { ...template, title: { style: "hidden", text: "" } } }), undefined);
  assert.equal(storedTemplate({ template: { ...template, title: { style: "small", text: "八坂塔" } } }), undefined);
});

function bucket(): MediaBucket & { objects: Map<string, { bytes: Uint8Array; type?: string; meta?: Record<string, string> }> } {
  const objects = new Map<string, { bytes: Uint8Array; type?: string; meta?: Record<string, string> }>();
  return {
    objects,
    head: async (key: string) => (objects.has(key) ? ({ customMetadata: objects.get(key)!.meta } as unknown as R2Object) : null),
    get: async (key: string) => (objects.has(key) ? ({ body: new Blob([objects.get(key)!.bytes]).stream(), httpMetadata: { contentType: objects.get(key)!.type } } as unknown as R2ObjectBody) : null),
    put: async (key: string, value: unknown, options?: R2PutOptions) => {
      objects.set(key, { bytes: value as Uint8Array, type: (options?.httpMetadata as { contentType?: string } | undefined)?.contentType, meta: options?.customMetadata as Record<string, string> });
      return null as unknown as R2Object;
    },
  } as MediaBucket & { objects: typeof objects };
}

test("选中的图取回来存进 R2，同一张只存一次；/media/s-… 从桶里取", async (t) => {
  let fetched = 0;
  t.mock.method(globalThis, "fetch", async () => {
    fetched += 1;
    return new Response(new Uint8Array([0xff, 0xd8, 0xff]), { headers: { "content-type": "image/jpeg" } });
  });
  const store = bucket();
  const first = await keepInBucket(store, "https://img.example.com/a.jpg", now);
  const again = await keepInBucket(store, "https://img.example.com/a.jpg", new Date(now.getTime() + 86_400_000));
  assert.ok(first && first !== "broken");
  assert.match(first.path, /^media\/s-[0-9a-f]{32}$/);
  assert.deepEqual(again, first);
  assert.equal(fetched, 1);
  const served = await storedResponse(store, first.path.slice("media/s-".length));
  assert.equal(served.headers.get("content-type"), "image/jpeg");
  assert.equal((await storedResponse(store, "0".repeat(32))).status, 404);
});

test("原网站回了 200 却是空的：这张图坏了，不存也不转发", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(new Uint8Array(0), { headers: { "content-type": "image/png" } }));
  const og = { src: "media/og", upstream: "https://www.notion.com/og.png", kind: "photo", from: "notion.com", prior: 2, score: 2 };
  assert.equal(await settle(og, bucket(), now), undefined);
});

test("原网站这会儿不给图，就不存，用原来的转发地址", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("拦了", { status: 403 }));
  const wiki = { src: "media/abc", upstream: "https://upload.wikimedia.org/a.jpg", kind: "photo", from: "维基", prior: 2, score: 2 };
  const settled = await settle(wiki, bucket(), now);
  assert.deepEqual(settled, { src: "media/abc", fetchedAt: now.toISOString(), validUntil: "2026-12-08T09:00:00.000Z", stored: false });
});

test("标题按卡片库的格子量：2 行每行 7 字放得下的才算", async () => {
  const { titleFits } = await import("./fill.ts");
  const form = { title: { allowed: ["big"], default: "big", note: "title.text 2 行、每行最多 7 字（「会议\\n三个结论」）。" } } as never;
  assert.equal(titleFits(form, "会议\n三个结论"), true);
  assert.equal(titleFits(form, "睡眠分期别当真规律比时长更值得看"), false);
  assert.equal(titleFits(form, "Pando 给并行\nagent 配了 Git 新后端"), false);
  assert.equal(titleFits({ title: { allowed: ["big"], default: "big", note: "" } } as never, "随便多长都行随便多长都行随便多长"), false, "没写的也按两行、每行 7 字量");
  assert.equal(titleFits({ title: { allowed: ["big"], default: "big", note: "两行：说这一摞是什么" } } as never, "这周练习收尾 挑一个照着改一版"), false, "大标题没写每行几个字按两行、每行 7 字");
  assert.equal(titleFits({ title: { allowed: ["big"], default: "big", note: "两行" } } as never, "这周练习\n挑一个照着改"), true);
});

test("说明性的照片只认标题里每个词都对得上的", async () => {
  const { everyWordIn } = await import("./slots.ts");
  assert.equal(everyWordIn("esports arena crowd", "Arena football cheerleaders and crowd"), false);
  assert.equal(everyWordIn("podcast microphone", "Podcast microphones on a desk"), true);
  assert.equal(everyWordIn("smartwatch on wrist", "Smartwatch on a wrist, sleep tracking"), true);
});

const video = { provider: "bilibili" as const, id: "BV1xx411c7mD", url: "https://www.bilibili.com/video/BV1xx411c7mD/", embed: "https://player.bilibili.com/player.html?bvid=BV1xx411c7mD", title: "腾讯混元 Hy4 发布会 5 分钟看完", poster: "media/aHR0cHM6Ly9pMC5oZHNsYi5jb20vYmZzL2EuanBn" };

test("找到了这件事的视频：一段短片排第一，封面做底、只在官方播放器里播；模型只写标题", async () => {
  let seen: unknown;
  const fake = deps([{ title: { style: "big", text: "混元 Hy4\n五分钟看完" }, data: {}, freshness: "days" }], (spec) => {
    seen = spec;
    return { ...(spec as { given: SlotPick[] }).given[0]!, score: 4 };
  });
  const { template, tried } = await fillTemplate({ ...request, forms: ["4.1.2", "6.1.9", "2.2.1"], playable: { video } }, fake);
  assert.deepEqual(tried, []);
  assert.equal(template?.form, "4.1.2");
  assert.equal(template?.background, "photo");
  assert.deepEqual(template?.data.media, { url: video.embed, page: video.url, provider: "bilibili", bvid: video.id });
  assert.equal(template?.data.poster, `media/s-${video.poster}`);
  assert.equal((seen as { given: SlotPick[] }).given[0]?.upstream, "https://i0.hdslb.com/bfs/a.jpg");
  const prompt = fillMessages(catalogForm("4.1.2")!, { ...request.input, playing: video.title })[1]!.content as string;
  assert.match(prompt, /腾讯混元 Hy4 发布会 5 分钟看完/);
  assert.doesNotMatch(prompt, /- media|- poster/, "视频和封面系统填，不给模型看");
});

test("没找到能播的，能播的样子跳过，不问模型；模型挑的两个照样试", async () => {
  const fake = deps([news], () => pick("hero"));
  const { template, tried } = await fillTemplate({ ...request, forms: ["4.1.2", "6.1.9", "2.2.1"] }, fake);
  assert.deepEqual(tried, [{ form: "4.1.2", reason: "no_media:no_video" }]);
  assert.equal(template?.form, "6.1.9");
  assert.equal(fake.asked, 1);
});

test("一段节目：音频照找到的那一集，http 换成 https；没有上次听到哪就写「听」", async () => {
  const audio = { provider: "podcast" as const, url: "http://cdn.example.com/ep88.mp3", title: "降息以后", show: "知行小酒馆", duration: 1920, openUrl: "https://www.xiaoyuzhoufm.com/episode/abc", openIn: "xiaoyuzhou" as const };
  const fake = deps([{ title: { style: "big", text: "降息以后\n钱放哪" }, data: {}, freshness: "week" }], () => undefined);
  const { template } = await fillTemplate({ ...request, forms: ["5.1.2", "2.2.1"], playable: { audio } }, fake);
  assert.equal(template?.form, "5.1.2");
  assert.deepEqual(template?.data.audio, { url: "https://cdn.example.com/ep88.mp3", durationSec: 1920, openUrl: audio.openUrl });
  assert.deepEqual(template?.corner, { type: "button", action: "play", text: "听" });
});

test("图格的找法加上这张卡本来就有的：原文的图、点名的真东西；模型没写也用", () => {
  const defaults = { page: true, also: [{ find: "product", q: "Apple Watch Ultra 3" }] };
  assert.deepEqual(mergeSpecs(undefined, defaults), defaults);
  assert.deepEqual(mergeSpecs({ about: ["smartwatch on wrist"] }, defaults), { about: ["smartwatch on wrist"], page: true, also: defaults.also });
  assert.deepEqual(mergeSpecs({ find: "product", q: "Apple Watch Ultra 3" }, defaults), { find: "product", q: "Apple Watch Ultra 3", page: true });
  assert.deepEqual(mergeSpecs({ about: ["x y"] }, undefined), { about: ["x y"] });
});

test("能配照片的模板，模型没写照片也去原文和点名的东西里找", async () => {
  const fake = deps([{ title: { style: "big", text: "DeepSeek 开源三块" }, data: { items: [{ text: "任务规划" }, { text: "工具调用" }] }, freshness: "week" }], (spec) => ((spec as { page?: boolean }).page ? pick("body", "news.example.com") : undefined));
  const { template } = await fillTemplate({ ...request, forms: ["2.2.1"], defaults: { page: true } }, fake);
  assert.equal(template?.background, "photo");
  assert.equal(template?.data.image, "media/s-body");
});

test("图表的数要是材料里写着的，补出来的不算：降到下一个模板", async () => {
  assert.ok(numbersGrounded({ items: [{ label: "一月", value: 1200 }, { label: "二月", value: 980.5 }], highlight: 1 }, "一月卖了 1,200 台，二月 980.5 台"));
  assert.ok(!numbersGrounded({ items: [{ label: "一月", value: 1200 }, { label: "二月", value: 1500 }, { label: "三月", value: 1800 }] }, "一月卖了 1200 台"));
  assert.ok(numbersGrounded({ highlight: 2, current: 3 }, "没有数"), "十以内的序号不算");
  const bars = { title: { style: "big", text: "四家里它最快" }, data: { items: [{ label: "甲", value: 320 }, { label: "乙", value: 410 }, { label: "丙", value: 275 }], format: "integer", highlight: 1 }, freshness: "week" };
  const fake = deps([bars, points], () => pick("room"));
  const { template, tried } = await fillTemplate({ ...request, forms: ["1.2.1", "2.2.1"] }, fake);
  assert.deepEqual(tried, [{ form: "1.2.1", reason: "ungrounded" }]);
  assert.equal(template?.form, "2.2.1");
  const grounded = await fillTemplate({ ...request, forms: ["1.2.1"], input: { ...request.input, material: "跑分：甲 320，乙 410，丙 275" } }, deps([bars], () => undefined));
  assert.equal(grounded.template?.form, "1.2.1");
  // 他自己的数写在卡面原料里（睡眠、步数这类）：也算有出处。
  const own = await fillTemplate({ ...request, forms: ["1.2.1"], input: { ...request.input, draft: { ...request.input.draft, face: { stats: [{ name: "甲", value: 320 }, { name: "乙", value: 410 }, { name: "丙", value: 275 }] } } } }, deps([bars], () => undefined));
  assert.equal(own.template?.form, "1.2.1");
});

test("视频没读到它自己的封面就不排视频卡：别的图（原文、公司 logo）不拿来冒充封面", async () => {
  const { poster: _poster, ...bare } = video;
  const fake = deps([news], (spec) => ((spec as { page?: boolean }).page ? pick("article") : pick("hero")));
  const youtube = { ...bare, provider: "youtube" as const, id: "dQw4w9WgXcQ", duration: 3600 };
  const { template, tried } = await fillTemplate({ ...request, forms: ["4.1.2", "6.1.9"], playable: { video: youtube }, defaults: { page: true } }, fake);
  assert.deepEqual(tried, [{ form: "4.1.2", reason: "no_media:no_poster" }]);
  assert.equal(template?.form, "6.1.9");
});

test("B站视频服务器读不到封面（被风控）：照样出视频卡，带上 bvid 让 App 自己取封面，封面格不拿别的图顶替", async () => {
  const { poster: _poster, ...bare } = video;
  const fake = deps([{ title: { style: "big", text: "混元 Hy4\n五分钟看完" }, data: {}, freshness: "days" }], () => pick("article"));
  const { template, tried } = await fillTemplate({ ...request, forms: ["4.1.2", "6.1.9"], playable: { video: bare }, defaults: { page: true } }, fake);
  assert.deepEqual(tried, []);
  assert.equal(template?.form, "4.1.2");
  assert.equal(template?.data.poster, undefined);
  assert.equal((template?.data.media as { bvid?: string }).bvid, "BV1xx411c7mD");
});

test("图表那组数要在说事：全一样的、数条目数出来的个位数拦下", () => {
  assert.ok(!seriesMeaningful({ items: [{ label: "规划", value: 1 }, { label: "调用", value: 1 }, { label: "记忆", value: 1 }] }, "规划 1 调用 1 记忆 1"), "全一样");
  assert.ok(!seriesMeaningful({ items: [{ label: "规划", value: 3 }, { label: "调用", value: 2 }] }, "DeepSeek 开源了三块：规划、调用、记忆。"), "个位数找不到出处");
  assert.ok(seriesMeaningful({ items: [{ label: "规划", value: 3 }, { label: "调用", value: 2 }] }, "规划拆成 3 步，调用有 2 种"));
  assert.ok(seriesMeaningful({ items: [{ label: "甲", value: 320 }, { label: "乙", value: 410 }] }, ""), "大数交给 numbersGrounded");
  assert.ok(seriesMeaningful({ current: 3 }, ""), "没有一组数的不管");
});

test("大标题折行不留单字：两行匀开，写了换行的照它", () => {
  assert.equal(balanceTitle("挑一个照着改一版", 7), "挑一个照\n着改一版");
  assert.equal(balanceTitle("飞书记账，跟着做", 7), "飞书记账，\n跟着做", "能断在标点就断在标点");
  assert.equal(balanceTitle("短标题", 7), "短标题");
  assert.equal(balanceTitle("已经\n写了换行的标题", 7), "已经\n写了换行的标题");
  assert.equal(balanceTitle("十个字刚好放进两行里", 7), "十个字刚好放进两行里", "最后一行不止一个字的不动");
});

test("找不到图时记下每格的经过：候选几张、几张打得开、几张合格", async () => {
  const trace: string[] = [];
  const { tried } = await fillTemplate({ ...request, forms: ["6.1.9"], trace }, deps([news], () => undefined));
  assert.match(tried[0]!.reason, /^no_image:/);
  assert.equal(trace.length, 1);
});

test("图表清单里每一条的数是必填的：1.2.1 没有 value 不过校验", () => {
  const form = catalogForm("1.2.1")!;
  const missing = validateData(form, { items: [{ label: "旧版" }, { label: "新版" }], format: "1dp", highlight: 1 });
  assert.ok(missing.errors.some((error) => error.includes("value 是必填的")));
});

test("卡上有几条要点的，不挑只放得下标题的样子，降到下一个", async () => {
  const words = { title: { style: "big", text: "挑一个照着改" }, data: {}, freshness: "week" };
  const list = { title: { style: "big", text: "三位设计师\n挑一个改" }, data: { items: [{ text: "原研哉" }, { text: "深泽直人" }, { text: "佐藤卓" }] }, freshness: "week" };
  const face = { items: { ordered: false, list: [{ label: "原研哉" }, { label: "深泽直人" }, { label: "佐藤卓" }] } };
  const { template, tried } = await fillTemplate({ ...request, forms: ["2.1.1", "2.2.1"], input: { ...request.input, draft: { title: "挑一个照着改", face } } }, deps([words, list], () => undefined));
  assert.deepEqual(tried, [{ form: "2.1.1", reason: "drops_content" }]);
  assert.equal(template?.form, "2.2.1");
});

test("标题不用符号拼两段，换成换行；左下角重复标题的那句不要", () => {
  assert.equal(unjoin("两个记账模板｜自动出分类明细"), "两个记账模板\n自动出分类明细");
  assert.equal(unjoin("A·B·C"), "A·B·C", "拼了三段的不动");
  assert.equal(unjoin("已经\n换行｜了"), "已经\n换行｜了");
  assert.ok(repeats("Agent 底座刚开源", "Agent 底座开源 拆解三大模块"));
  assert.ok(!repeats("周五前看完", "Agent 底座开源 拆解三大模块"));
});

test("清单里一条找不到图被去掉时，它的那句话跟着去掉，别的图和话不错位", async () => {
  const fake = deps([{ title: { style: "big", text: "挑一个\n照着改" }, data: { items: [{ image: { about: ["none"] }, note: "里德" }, { image: { about: ["b"] }, note: "布罗迪" }, { image: { about: ["c"] }, note: "卡森" }] }, freshness: "week" }], (spec) => {
    const about = (spec as { about?: string[] }).about?.[0];
    return about === "b" ? pick("b") : about === "c" ? pick("c") : undefined;
  });
  const { template } = await fillTemplate({ ...request, forms: ["3.2.2"] }, fake);
  assert.deepEqual(template?.data.items, [{ image: "media/s-b", note: "布罗迪" }, { image: "media/s-c", note: "卡森" }]);
});

test("标题太长、字段不合格时告诉模型哪里不对，让它重填一次", async () => {
  const asked: string[] = [];
  const answers = [{ title: { style: "big", text: "这是一个特别特别长的标题放不下" }, data: {}, freshness: "days" }, { title: { style: "big", text: "混元 Hy4\n五分钟看完" }, data: {}, freshness: "days" }];
  const fake: FillDeps = { ask: async (messages) => (asked.push(String(messages.at(-1)?.content)), JSON.stringify(answers[asked.length - 1] ?? {})), find: async (spec) => ({ ...(spec as { given: SlotPick[] }).given[0]!, score: 4 }), settle: async (chosen) => ({ src: `media/s-${chosen.src}`, fetchedAt: now.toISOString(), validUntil: "2026-12-08T09:00:00.000Z", stored: true }), now };
  const { template, tried } = await fillTemplate({ ...request, forms: ["4.1.2"], playable: { video } }, fake);
  assert.equal(template?.form, "4.1.2");
  assert.deepEqual(tried, []);
  assert.match(asked[1]!, /上一次填的不合格：标题/);
});

test("挑模板时告诉模型主控台上别的卡用了哪些样子，没有就不提", () => {
  const withShelf = pickTemplateMessages({ title: "t" }, new Map([["4.1.2", 2]])).at(-1)!.content as string;
  assert.match(withShelf, /4\.1\.2 .*×2/);
  assert.doesNotMatch(pickTemplateMessages({ title: "t" }).at(-1)!.content as string, /主控台/);
});

test("套了一层的字段照样校验：表格每行的格子、树状图的根节点", () => {
  const table = catalogForm("1.7.1")!;
  const row = { cells: [{ glyph: "化", detail: "化学 8:00" }, { glyph: "休", detail: "这节空着" }, { glyph: "数", detail: "数学" }] };
  const good = validateData(table, { columns: ["一", "二", "三"], rows: [row, row], highlightColumn: 0 });
  assert.deepEqual(good.errors, []);
  assert.equal((good.data.rows as { cells: unknown[] }[])[0]!.cells.length, 3);
  // 空格子照目录写空串，不算缺。
  const blank = { cells: [{ glyph: "化" }, { glyph: "", detail: "这节空着" }, { glyph: "数" }] };
  assert.deepEqual(validateData(table, { columns: ["一", "二", "三"], rows: [blank, row], highlightColumn: 0 }).errors, []);
  const tree = catalogForm("1.5.5")!;
  const bad = validateData(tree, { root: { label: "Lisa" }, children: [{ label: "设计", detail: "设计组" }, { label: "研发", detail: "研发组" }] });
  assert.ok(bad.errors.some((error) => error.startsWith("root.detail")), bad.errors.join("；"));
});

test("卡片库的例子自己都过得了校验（钱可以带币种，网址可以是打开 App 的地址；图格不算）", () => {
  for (const form of catalogForms()) {
    const fields = form.fields.filter((field) => !["image", "avatar", "media"].includes(field.type) && !(field.item === "image" || field.item === "avatar") && !(Array.isArray(field.item) && field.item.some((sub) => sub.type === "image" || sub.type === "avatar")));
    const data = Object.fromEntries(fields.filter((field) => field.example !== undefined).map((field) => [field.key, field.example]));
    const errors = validateData({ ...form, fields }, data).errors.filter((error) => !error.endsWith("是必填的"));
    assert.deepEqual(errors, [], form.id);
  }
});

test("挑的模板只认编号：照抄目录那一行、几个写在一个字符串里都认得出", () => {
  assert.deepEqual(pickedForms({ forms: ["3.1.1 照片铺满", "【要图】6.1.10", "2.2.1"] }), ["3.1.1", "6.1.10", "2.2.1"]);
  assert.deepEqual(pickedForms({ forms: "3.1.1、2.1.4" }), ["3.1.1", "2.1.4"]);
  assert.deepEqual(pickedForms({}), []);
});

test("挑模板时说的去哪找视频、找数：没写 kind 当视频，空的不要", () => {
  assert.deepEqual(pickedPlay({ play: { kind: "podcast", q: "知行小酒馆" } }), { kind: "podcast", q: "知行小酒馆" });
  assert.deepEqual(pickedPlay({ play: { q: "混元 Hy4 发布" } }), { kind: "video", q: "混元 Hy4 发布" });
  assert.equal(pickedPlay({ play: { kind: "video", q: " " } }), undefined);
  assert.equal(pickedPlay({}), undefined);
  assert.equal(pickedNumbersQuery({ numbers_q: "2026 年 1 到 10 月 新能源车 月销量" }), "2026 年 1 到 10 月 新能源车 月销量");
  assert.equal(pickedNumbersQuery({ numbers_q: "" }), undefined);
});

test("照片做底只收干净的照片：分享图、截图、封面这类自带字的不压卡上的字", () => {
  const ground = shapeOf({ key: "image", type: "image" }, true);
  const share = { src: "https://a.com/og.jpg", kind: "photo", from: "a.com", prior: 2.2, busy: true };
  const photo = { src: "https://a.com/p.jpg", kind: "photo", from: "a.com", prior: 2.2 };
  assert.equal(scoreCandidate(share, ground), undefined);
  assert.notEqual(scoreCandidate(photo, ground), undefined);
  assert.notEqual(scoreCandidate(share, shapeOf({ key: "photo", type: "image" }, false)), undefined, "单独一块配图（新闻卡）照收");
});

test("挑模板只看短目录；填的时候不给场景举例，只给写法有讲究的格式", () => {
  const form = catalogForm("2.1.1")!;
  const [, user] = fillMessages(form, { draft: { title: "t" }, material: "m" });
  assert.doesNotMatch(String(user!.content), /例：|比如：/);
});

test("短目录表现力强的大类在前：视频第一，字最后", () => {
  const families = menuText().split("\n").map((line) => line.split("：")[0]);
  assert.equal(families[0], "视频");
  assert.equal(families.at(-1), "字是主角");
});

test("一条字写成只有一句话的小结构也认（{text: …}）", () => {
  const form = catalogForm("2.5.3")!;
  const { data, errors } = validateData(form, { pros: [{ text: "涨薪" }, "能带人"], cons: ["通勤长"] });
  assert.deepEqual(errors, []);
  assert.deepEqual(data.pros, ["涨薪", "能带人"]);
});


test("清单的一条里套着的一串数是必填的：堆叠柱每天都要有 values", () => {
  const form = catalogForm("1.3.13")!;
  const day = (label: string, values?: number[]) => ({ label, ...(values ? { values } : {}) });
  const data = { categories: ["深睡", "浅睡", "醒"], days: [day("一"), day("二"), day("三"), day("四"), day("五", [0.7, 3.9, 1.9])], unit: "hours", highlight: 4 };
  assert.ok(validateData(form, data).errors.some((error) => /days\[0\]\.values 是必填的/.test(error)));
});

test("挑图表对着原料里实际有的数：目录里图表带半句它要的形状，挑的时候告诉模型原料里的数是什么形状", () => {
  assert.match(menuText(), /1\.3\.13 堆叠柱（每天的总量分成几类叠起来）/);
  assert.match(menuText(), /1\.5\.2 堆叠条（一段时间按先后分成几种状态/);
  const night = { stages: [{ name: "深睡", minutes: 82 }, { name: "浅睡", minutes: 214 }, { name: "REM", minutes: 96 }, { name: "清醒", minutes: 18 }, { name: "浅睡", minutes: 40 }], day: "2026-11-08" };
  assert.equal(materialShape(night), "卡面原料里有 5 个数，最长的一组 5 条，涉及 1 天。");
  assert.match(pickTemplateMessages({ title: "昨晚睡了 7 小时", face: night }).at(-1)!.content as string, /最长的一组 5 条，涉及 1 天/);
  assert.equal(materialShape({ quote: "一句" }), undefined, "没有数不说");
  assert.equal(materialShape({ number: 8420 }), "卡面原料里有 1 个数，没有成组的。");
});

test("图表因为数不对没画成才重挑：原料里没这些数、比不出高低、条数不够算；找不到图、标题太长不算", () => {
  assert.ok(missedForData("ungrounded"));
  assert.ok(missedForData("flat_numbers"));
  assert.ok(missedForData("invalid:days 至少 5 条，只有 1"));
  assert.ok(!missedForData("no_image:x"));
  assert.ok(!missedForData("title_too_long"));
  assert.match(missedLine(["1.3.13", "1.1.1"]), /1\.3\.13 堆叠柱、1\.1\.1 大数加迷你走势 都没画成/);
  assert.match(pickTemplateMessages({ title: "t" }, undefined, missedLine(["1.3.13"])).at(-1)!.content as string, /别再挑这几个/);
});

test("照片做底的格子不收截图、表格（无损格式）和糊图；别的格子照收", () => {
  const ground = shapeOf({ key: "image", type: "image" }, true);
  const inline = shapeOf({ key: "image", type: "image" }, false);
  const photo = { src: "a", kind: "photo", from: "x", prior: 2.6, size: { width: 1200, height: 900, bytes: 200_000, format: "jpeg" as const, lossless: false } };
  const table = { ...photo, size: { width: 1200, height: 900, bytes: 200_000, format: "png" as const, lossless: true } };
  assert.ok(scoreCandidate(photo, ground) !== undefined);
  assert.equal(scoreCandidate(table, ground), undefined);
  assert.ok(scoreCandidate(table, inline) !== undefined);
  assert.equal(scoreCandidate({ ...photo, size: { ...photo.size, bytes: 15_000 } }, ground), undefined, "糊成一片");
  assert.equal(scoreCandidate({ src: "https://x/a.png", upstream: "https://x/a.png", kind: "photo", from: "x", prior: 2.6 }, ground), undefined, "还没量也看得出是 PNG");
});

test("图表一组数里混着合计和分项（一个数等于别的加起来）：不是同一个口径，不画", () => {
  assert.ok(wholeWithParts([36, 51, 87]));
  assert.ok(wholeWithParts([36.4, 51, 87]), "四舍五入差一点也算");
  assert.ok(!wholeWithParts([36, 51, 60]));
  assert.ok(!wholeWithParts([10, 10]), "两个数不判");
  assert.ok(!seriesMeaningful({ items: [{ label: "买东西", value: 36 }, { label: "三笔", value: 51 }, { label: "两天", value: 87 }] }, "36 51 87"));
});

test("从零起的瀑布图只是把几笔加成合计，不画；有真起点的照画", () => {
  const steps = [{ label: "今天", value: 36.48 }, { label: "旧单", value: 51 }];
  assert.ok(!seriesMeaningful({ start: { label: "起点", value: 0 }, steps, endLabel: "合计", format: "money" }, "36.48 51"));
  assert.ok(seriesMeaningful({ start: { label: "月初", value: 2100 }, steps: [{ label: "工资", value: 12000 }, { label: "房租", value: -4500 }], endLabel: "月底", format: "money" }, "2100 12000 4500"));
});

test("照片做底不用图库按描述搜来的照片", () => {
  const ground = shapeOf({ key: "image", type: "image" }, true);
  const stock = { src: "a", kind: "photo", from: "openverse", prior: 1.9, stock: true, size: { width: 1200, height: 900, bytes: 200_000, format: "jpeg" as const, lossless: false } };
  assert.equal(scoreCandidate(stock, ground), undefined);
  assert.ok(scoreCandidate(stock, shapeOf({ key: "image", type: "image" }, false)) !== undefined);
});

test("按日子排的图从早到晚，highlight 跟着那一条走；不是日子的不动", () => {
  const columns = catalogForm("1.2.1")!;
  const data: Record<string, unknown> = { items: [{ label: "11/9", value: 38.5 }, { label: "11/5", value: 49.08 }], highlight: 0 };
  chronological(columns, data);
  assert.deepEqual((data.items as { label: string }[]).map((item) => item.label), ["11/5", "11/9"]);
  assert.equal(data.highlight, 1);
  const wrap: Record<string, unknown> = { items: [{ label: "1月2日", value: 1 }, { label: "12月30日", value: 2 }] };
  chronological(columns, wrap);
  assert.deepEqual((wrap.items as { label: string }[]).map((item) => item.label), ["12月30日", "1月2日"]);
  const named: Record<string, unknown> = { items: [{ label: "打车", value: 28 }, { label: "吃饭", value: 15 }] };
  chronological(columns, named);
  assert.deepEqual((named.items as { label: string }[]).map((item) => item.label), ["打车", "吃饭"]);
});

test("横条排行最多三行；行首的小图找不到这一行照留不带图，不拿图库照片凑", async () => {
  const ranking = { title: { text: "两天 87.58 元\n打车最多" }, data: { items: [
    { icon: { about: ["taxi"] }, label: "打车", value: 26.08, valueText: "¥26.08", detail: "打车 26.08 元" },
    { icon: { about: ["shopping"] }, label: "买东西", value: 38.5, valueText: "¥38.5", detail: "买东西 38.5 元" },
    { icon: { about: ["noodles"] }, label: "吃饭", value: 16.9, valueText: "¥16.9", detail: "吃饭 16.9 元" },
  ] }, freshness: "days" };
  const fake = deps([ranking], () => undefined);
  const { template, tried } = await fillTemplate({ ...request, forms: ["1.4.1"], input: { draft: { title: "两天 87.58 元，打车最多", detail: "打车 26.08 元，买东西 38.5 元，吃饭 16.9 元" }, material: "" } }, fake);
  assert.deepEqual(tried, []);
  const items = template?.data.items as Record<string, unknown>[];
  assert.equal(items.length, 3);
  assert.ok(items.every((item) => item.icon === undefined));
  const icon = shapeOf({ key: "items", itemKey: "icon", type: "image", note: "22pt 方图认这一项" }, false);
  assert.equal(scoreCandidate({ src: "a", kind: "photo", from: "flickr", prior: 2.6, size: { width: 400, height: 400 }, stock: true }, icon), undefined, "图库照片不当行首图标");
  assert.ok(scoreCandidate({ src: "a", kind: "icon", from: "App Store", prior: 3, size: { width: 400, height: 400 } }, icon) !== undefined, "这一项本身的图标照收");
  const four = validateData(catalogForm("1.4.1")!, { items: [...items, items[0]!].map((item) => ({ ...item })) });
  assert.ok(four.errors.some((error) => error.includes("最多 3 条")));
});

test("各类的数从大到小排：卡片库写明的一律排，别的只在每条都是他账上的类别时排；日子不按大小排", () => {
  const columns = catalogForm("1.2.1")!;
  const spend: Record<string, unknown> = { items: [{ label: "打车", value: 26.08 }, { label: "吃饭", value: 16.9 }, { label: "奶茶", value: 6.1 }, { label: "买东西", value: 38.5 }], highlight: 0 };
  byValue(columns, spend, ["打车", "吃饭", "奶茶", "买东西"]);
  assert.deepEqual((spend.items as { label: string }[]).map((item) => item.label), ["买东西", "打车", "吃饭", "奶茶"]);
  assert.equal(spend.highlight, 1, "highlight 跟着打车走");
  const classes: Record<string, unknown> = { items: [{ label: "第一节", value: 1 }, { label: "第二节", value: 3 }] };
  byValue(columns, classes, []);
  assert.deepEqual((classes.items as { label: string }[]).map((item) => item.label), ["第一节", "第二节"]);
  const ranking: Record<string, unknown> = { items: [{ label: "吃饭", value: 16.9 }, { label: "打车", value: 26.08 }] };
  byValue(catalogForm("1.4.1")!, ranking);
  assert.deepEqual((ranking.items as { label: string }[]).map((item) => item.label), ["打车", "吃饭"]);
});
