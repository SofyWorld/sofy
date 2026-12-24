import assert from "node:assert/strict";
import { test } from "node:test";
import { CardTemplater, faceContent, forViewer, keepPlay, byRichness, keepRicher, playOf, splitCharts, stillHolds, richness, videoFitsCard, withKnownAlternates } from "./templater.ts";
import type { Card } from "./shelf.ts";

const card = (over: Partial<Card>): Card => ({ type: "card", key: "k", title: "周五去看牙", shelf: "now", ...over }) as Card;

test("哪些卡要套模板：放上主控台、有 key 的内容卡，没套过的；在追的事、记忆、套过没成的不套", () => {
  assert.ok(CardTemplater.wants(card({})));
  assert.ok(!CardTemplater.wants(card({ key: undefined })));
  assert.ok(!CardTemplater.wants(card({ shelf: "memory" })));
  assert.ok(!CardTemplater.wants(card({ key: "goal-1" })), "在追的事按自己的数出样子（long-envelope.ts）");
  assert.ok(!CardTemplater.wants(card({ face: { job: "do", kind: "life", templateTrail: { tried: [] } } } as Partial<Card>)), "这份内容套过没成，等内容变了再套");
  const template = { form: "3.1.1", background: "photo", title: { style: "big", text: "看牙" }, corner: { type: "none" }, data: {}, fetchedAt: "", validUntil: "", rank: 0, media: [] };
  assert.ok(!CardTemplater.wants(card({ face: { job: "do", kind: "life", template } } as Partial<Card>)));
});

test("给模型看的卡面原料不带找图的单子、取到的图、上次套的模板和经过", () => {
  assert.deepEqual(faceContent({ job: "know", kind: "life", finds: [1], assets: [2], template: {}, templateTrail: {}, quote: "一句" }), { job: "know", kind: "life", quote: "一句" });
});

test("重套出来的比原来瘦就留着原来的（视频、配图不退成字），原来的过期了不留", () => {
  const now = new Date("2026-11-08T12:00:00Z");
  const tpl = (form: string, media: number, validUntil = "2026-11-20T00:00:00Z") => ({ form, background: "photo", title: { style: "big", text: "t" }, corner: { type: "none" }, data: { media: { url: "https://x" } }, fetchedAt: now.toISOString(), validUntil, media: Array.from({ length: media }, () => ({ slot: "poster", from: "x", stored: true, validUntil })), rank: 0 });
  const video = card({ face: { template: tpl("4.1.2", 0) } as never });
  const text = card({ face: { template: { ...tpl("2.2.1", 0), background: "white", data: { items: [{ text: "a" }, { text: "b" }] } }, templateTrail: { tried: ["4.1.2:no_media"] } } as never });
  const kept = keepRicher(video, text, now);
  assert.equal((kept.face as unknown as { template: { form: string } }).template.form, "4.1.2");
  assert.equal((kept.face as unknown as { templateTrail: { kept?: string } }).templateTrail.kept, "4.1.2");
  const expired = card({ face: { template: tpl("4.1.2", 0, "2026-11-01T00:00:00Z") } as never });
  assert.equal((keepRicher(expired, text, now).face as unknown as { template: { form: string } }).template.form, "2.2.1");
  const image = card({ face: { template: tpl("6.1.9", 1) } as never });
  assert.equal(keepRicher(text, image, now), image, "更满的照用新的");
});

test("重套时上次找到了视频就沿用上次的搜索词，没找到的让模型换词", () => {
  const asked = { forms: ["4.1.2"], play: { kind: "video", q: "new words" } };
  const found = { templateTrail: { play: { kind: "video", q: "old words" }, video: "t" } };
  assert.deepEqual(keepPlay(asked, found).play, { kind: "video", q: "old words" });
  assert.deepEqual(keepPlay(asked, { templateTrail: { play: { kind: "video", q: "old words" } } }).play, asked.play);
  assert.deepEqual(keepPlay(asked, undefined), asked);
  assert.deepEqual(keepPlay(asked, found, true), asked, "地区换了（上次找的是 YouTube 的英文词）不沿用");
  const cnFound = { templateTrail: { play: { kind: "video", q: "旧词", cn: true }, video: "t" } };
  assert.deepEqual(keepPlay(asked, cnFound, true).play, { kind: "video", q: "旧词", cn: true });
});

test("B站视频还是上次那个、这次没带备选：接上上次卡上的备选，App 主视频放不了还能一条条试", () => {
  const face = { template: { form: "4.1.2", background: "photo", title: { style: "big", text: "t" }, corner: { type: "none" }, data: { media: { bvid: "BV1u6w9eAEGA", bvids: ["BV1u6w9eAEGA", "BV1uC411p7Uz"] } }, fetchedAt: "x", validUntil: "y", media: [], rank: 0 } };
  const video = { provider: "bilibili" as const, id: "BV1u6w9eAEGA", url: "u", embed: "e", title: "t" };
  assert.deepEqual(withKnownAlternates({ video }, face).video?.alternates, ["BV1uC411p7Uz"]);
  assert.equal(withKnownAlternates({ video: { ...video, id: "BV1other" } }, face).video?.alternates, undefined, "换了视频不接旧的");
  assert.equal(withKnownAlternates({ video: { ...video, poster: "media/x" } }, face).video?.alternates, undefined, "有封面的不用备选");
});

test("时区在中国大陆的找视频标上 cn（只找 B 站），别的时区不标，播客、歌不管", () => {
  assert.deepEqual(forViewer({ kind: "video", q: "x" }, "Asia/Shanghai"), { kind: "video", q: "x", cn: true });
  assert.deepEqual(forViewer({ kind: "video", q: "x" }, "Asia/Hong_Kong"), { kind: "video", q: "x" });
  assert.deepEqual(forViewer({ kind: "video", q: "x" }, "America/Los_Angeles"), { kind: "video", q: "x" });
  assert.deepEqual(forViewer({ kind: "podcast", q: "x" }, "Asia/Shanghai"), { kind: "podcast", q: "x" });
});

test("重套不退档：原来是视频卡，新的只是配图卡就留着视频卡；新的不瘦就用新的", () => {
  const now = new Date("2026-11-08T12:00:00Z");
  const tpl = (form: string, media: number) => ({ form, background: "photo", title: { style: "big", text: "t" }, corner: { type: "none" }, data: {}, fetchedAt: now.toISOString(), validUntil: "2026-11-20T00:00:00Z", media: Array.from({ length: media }, () => ({ slot: "photo", from: "x", stored: true, validUntil: "2026-11-20T00:00:00Z" })), rank: 0 });
  const video = card({ face: { template: tpl("4.1.2", 0) } as never });
  const image = card({ face: { template: tpl("6.1.9", 1) } as never });
  assert.equal((keepRicher(video, image, now).face as unknown as { template: { form: string } }).template.form, "4.1.2");
  assert.equal(keepRicher(image, video, now), video);
});

test("中国大陆的人：原来是 YouTube 的视频卡重套时不留（打不开），海外的照留", () => {
  const now = new Date("2026-11-08T12:00:00Z");
  const tpl = (form: string, data: Record<string, unknown>) => ({ form, background: "photo", title: { style: "big", text: "t" }, corner: { type: "none" }, data, fetchedAt: now.toISOString(), validUntil: "2026-11-20T00:00:00Z", media: [], rank: 0 });
  const youtube = card({ face: { template: tpl("4.1.2", { media: { url: "https://x", provider: "youtube" } }) } as never });
  const text = card({ face: { template: { ...tpl("2.2.1", { items: [{ text: "a" }] }), background: "white" } } as never });
  assert.equal(keepRicher(youtube, text, now, true), text);
  assert.equal((keepRicher(youtube, text, now).face as unknown as { template: { form: string } }).template.form, "4.1.2");
});

test("对话里递的卡（没有 shelf）也套模板；记忆、套过的不套", () => {
  assert.equal(CardTemplater.wants(card({ shelf: undefined })), true);
  assert.equal(CardTemplater.wants(card({ shelf: "memory" })), false);
});

test("只在挑了能播的模板时找视频、节目；挑了没写搜什么就按标题找", () => {
  assert.equal(playOf({ play: { kind: "video", q: "x" } }, ["6.1.9", "2.2.1"], "t"), undefined);
  assert.deepEqual(playOf({ play: { kind: "video", q: "x" } }, ["4.1.2"], "t"), { kind: "video", q: "x" });
  assert.deepEqual(playOf({}, ["4.1.2"], "标题"), { kind: "video", q: "标题" });
  assert.deepEqual(playOf({ play: { kind: "podcast", q: "节目" } }, ["5.1.2"], "t"), { kind: "podcast", q: "节目" });
});

test("满不满：视频 > 图表 > 配图的卡 > 照片做底的字卡 > 只有字", () => {
  const tpl = (form: string, media: number) => ({ form, background: "photo", title: { style: "big", text: "t" }, corner: { type: "none" }, data: {}, fetchedAt: "", validUntil: "", media: Array.from({ length: media }, () => ({ slot: "image", from: "x", stored: true, validUntil: "" })), rank: 0 }) as never;
  const order = [tpl("4.1.2", 0), tpl("1.3.13", 0), tpl("6.1.9", 1), tpl("2.1.2", 1), tpl("2.2.1", 0)].map(richness);
  assert.deepEqual([...order].sort((a, b) => b - a), order);
  assert.ok(new Set(order).size === order.length);
});

test("挑出来的照满不满的先后试：视频 > 图表 > 要图的 > 字，同一档照模型的先后", () => {
  assert.deepEqual(byRichness(["6.1.10", "4.1.2", "2.2.1"]), ["4.1.2", "6.1.10", "2.2.1"]);
  assert.deepEqual(byRichness(["2.2.1", "1.3.13", "3.1.1"]), ["1.3.13", "3.1.1", "2.2.1"]);
  assert.deepEqual(byRichness(["2.4.1", "2.2.1"]), ["2.4.1", "2.2.1"]);
});

test("存着的视频要和卡的文案对得上才复用：讲这件事的留，一期快讯合辑不要", () => {
  const now = new Date("2026-11-08T12:00:00Z");
  const card = { title: "腾讯混元 Hy4 发布：推理速度翻倍" };
  assert.ok(videoFitsCard("腾讯混元Hy4实测：推理到底快了多少", card, now));
  assert.ok(!videoFitsCard("AI快讯 11月5日早报", card, now));
});

test("重套留旧模板前按现在的规矩再验一遍：视频这次被判不合适、字段不合格的不留", () => {
  const now = new Date("2026-11-08T12:00:00Z");
  const tpl = (form: string, data: Record<string, unknown>) => ({ form, background: "photo", title: { style: "big", text: "t" }, corner: { type: "none" }, data, fetchedAt: now.toISOString(), validUntil: "2026-11-20T00:00:00Z", media: [], rank: 0 });
  const video = tpl("4.1.2", { media: { url: "https://www.bilibili.com/video/BV14j4e6CERL", bvid: "BV14j4e6CERL" } });
  const fresh = (stored: string) => card({ face: { template: { ...tpl("2.2.1", { items: [{ text: "a" }] }), background: "white" }, templateTrail: { tried: [], stored } } as never });
  assert.ok(stillHolds(video as never, fresh("bilibili:reused")));
  assert.ok(stillHolds(video as never, fresh("bilibili")));
  assert.ok(!stillHolds(video as never, fresh("bilibili:skipped")), "存着的视频这次被判和卡不搭");
  assert.ok(!stillHolds(video as never, fresh("empty:gone1")));
  assert.ok(!stillHolds(video as never, fresh("none")));
  const old = card({ face: { template: video } as never });
  const next = fresh("bilibili:skipped");
  assert.equal(keepRicher(old, next, now, false, (o) => stillHolds(o, next)), next);
  const badChart = tpl("1.3.13", { categories: ["深睡", "浅睡"], days: [{ label: "一" }, { label: "二" }, { label: "三" }, { label: "四" }, { label: "五" }], unit: "hours", highlight: 0 });
  assert.ok(!stillHolds(badChart as never, fresh("none")), "每天缺 values 的堆叠柱");
  assert.ok(!stillHolds(tpl("9.9.9", {}) as never, fresh("none")), "目录里已经没有的样子");
});

test("重套全被拒时旧模板也要过现在的规矩：从零起的瀑布图、图库照片做底的都不留", () => {
  const tpl = (form: string, background: string, data: Record<string, unknown>, media: { slot: string; from: string; stored: boolean; validUntil: string; stock?: boolean }[] = []) => ({ form, background, title: { style: "big", text: "t" }, corner: { type: "none" }, data, fetchedAt: "", validUntil: "2026-11-20T00:00:00Z", media, rank: 0 });
  const fresh = card({ title: "两天合计", face: { job: "track", kind: "life", templateTrail: { tried: ["1.3.6:flat_numbers"], stored: "none" } } } as never);
  const waterfall = tpl("1.3.6", "white", { start: { label: "起点", value: 0 }, steps: [{ label: "今天", value: 36.48 }, { label: "旧单", value: 51 }], endLabel: "合计", format: "money" });
  assert.ok(!stillHolds(waterfall as never, fresh));
  const quote = (from: string, stock?: boolean) => tpl("2.2.1", "photo", { items: [{ text: "深睡 1 小时" }, { text: "浅睡 5 小时" }], image: "media/x" }, [{ slot: "image", from, stored: true, validUntil: "", ...(stock ? { stock } : {}) }]);
  assert.ok(!stillHolds(quote("维基共享资源") as never, fresh));
  assert.ok(!stillHolds(quote("flickr") as never, fresh));
  assert.ok(!stillHolds(quote("x", true) as never, fresh));
  assert.ok(stillHolds(quote("sspai.com") as never, fresh), "原文里的图照留");
});

test("讲他自己数据的卡（引用了账上的数）：旧的照片底模板不留", () => {
  const photo = { form: "2.2.1", background: "photo", title: { style: "big", text: "t" }, corner: { type: "none" }, data: { items: [{ text: "深睡 1 小时" }, { text: "浅睡 5 小时" }], image: "media/x" }, fetchedAt: "", validUntil: "2026-11-20T00:00:00Z", media: [{ slot: "image", from: "维基百科", stored: true, validUntil: "" }], rank: 0 };
  const own = card({ face: { job: "track", kind: "rest", ledgerRefs: [{ id: "sleep", days: { "2026-11-07": 380 } }], templateTrail: { tried: [] } } } as never);
  const news = card({ face: { job: "know", kind: "life", templateTrail: { tried: [] } } } as never);
  assert.ok(!stillHolds(photo as never, own));
  assert.ok(stillHolds(photo as never, news));
});

test("讲他账上几类各多少的卡先试图表：两三类柱和横条，四类柱和环图，再多环图；不到两类不加", () => {
  assert.deepEqual(splitCharts(3), ["1.2.1", "1.4.1"]);
  assert.deepEqual(splitCharts(4), ["1.2.1", "1.5.1"]);
  assert.deepEqual(splitCharts(6), ["1.5.1", "1.5.4"]);
  assert.deepEqual(splitCharts(1), []);
});
