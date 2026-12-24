import assert from "node:assert/strict";
import { test } from "node:test";
import { articleImages, duration, isAutoCard, readPageMeta, signMedia } from "./page-meta.ts";

test("新闻页：分享配图、尺寸、发布日期", () => {
  const html = `<html><head><meta property="og:image" content="/img/a.jpg?w=1200&amp;h=630"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="800">
    <meta property="article:published_time" content="2026-10-28T09:00:00+09:00"></head><body></body></html>`;
  const meta = readPageMeta(html, "https://news.example.jp/a/1");
  assert.deepEqual(meta.image, { url: "https://news.example.jp/img/a.jpg?w=1200&h=630", ratio: 1.5 });
  assert.equal(meta.date, "2026-10-28");
});

test("菜谱页：JSON-LD 里的用时、用料、步骤、评分，@graph 里也找得到", () => {
  const recipe = { "@type": "Recipe", name: "肉じゃが", totalTime: "PT30M", recipeYield: ["2人分"], recipeIngredient: ["じゃがいも 2個", "牛肉 150g", "玉ねぎ 1個"], recipeInstructions: [{ text: "切る" }, { text: "煮る" }], aggregateRating: { ratingValue: 4.37, ratingCount: 395 }, image: ["https://k.example/r.jpg"] };
  const html = `<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebPage"},${JSON.stringify(recipe)}]}</script>`;
  const meta = readPageMeta(html, "https://k.example/recipes/1");
  assert.equal(meta.image?.url, "https://k.example/r.jpg");
  assert.deepEqual(meta.fields, { 用时: "30 分钟", 份量: "2人分", 用料: "じゃがいも 2個、牛肉 150g、玉ねぎ 1個", 步骤: "2 步", 评分: "4.37（395 人）" });
});

test("活动、店：时间地点票价、地址电话营业时间", () => {
  const event = { "@type": "Event", startDate: "2026-10-31", endDate: "2026-11-03", location: { "@type": "Place", name: "代々木公園", address: { streetAddress: "代々木神園町", addressLocality: "渋谷区" } }, offers: { price: "0", priceCurrency: "JPY" } };
  assert.deepEqual(readPageMeta(`<script type="application/ld+json">${JSON.stringify(event)}</script>`, "https://e.example/").fields, { 开始: "2026-10-31", 结束: "2026-11-03", 地点: "代々木公園，代々木神園町 渋谷区", 票价: "0 JPY" });
  const shop = { "@type": ["Restaurant"], address: { streetAddress: "65 4th Ave", addressLocality: "New York" }, telephone: "+1 212-388-0088", openingHours: ["Mo-Su 11:00-23:00"], priceRange: "$$" };
  assert.deepEqual(readPageMeta(`<script type="application/ld+json">${JSON.stringify(shop)}</script>`, "https://s.example/").fields, { 地址: "65 4th Ave New York", 电话: "+1 212-388-0088", 营业时间: "Mo-Su 11:00-23:00", 价位: "$$" });
});

test("站标、矢量图不当配图；写坏的 JSON-LD 跳过", () => {
  const meta = readPageMeta(`<meta property="og:image" content="https://a.example/logo.svg"><script type="application/ld+json">{bad json</script>`, "https://a.example/");
  assert.deepEqual(meta, {});
  assert.equal(duration("PT1H15M"), "1 小时 15 分钟");
  assert.equal(duration("P1D"), "24 小时");
});

test("网页配图的签名：同一张图同一个签名，换图、换钥匙都对不上", async () => {
  const a = await signMedia("https://a.example/x.jpg", "k1");
  assert.match(a, /^[0-9a-f]{24}$/);
  assert.equal(await signMedia("https://a.example/x.jpg", "k1"), a);
  assert.notEqual(await signMedia("https://a.example/y.jpg", "k1"), a);
  assert.notEqual(await signMedia("https://a.example/x.jpg", "k2"), a);
});

test("代码站自动生成的分享卡不算配图：GitHub 仓库、npm 包、生成器出的字卡；新闻站的照片照旧", () => {
  const og = (image: string) => `<meta property="og:image" content="${image}">`;
  assert.equal(readPageMeta(og("https://opengraph.githubassets.com/abc/openai/whisper"), "https://github.com/openai/whisper").image, undefined);
  assert.equal(readPageMeta(og("https://avatars.githubusercontent.com/u/14957082"), "https://github.com/openai").image, undefined);
  assert.equal(readPageMeta(og("https://static.npmjs.com/338e4905a2684ca96e08c7780fc68412.png"), "https://www.npmjs.com/package/react").image, undefined);
  assert.equal(readPageMeta(og("https://cdn-thumbnails.huggingface.co/social-thumbnails/models/x.png"), "https://huggingface.co/x").image, undefined);
  assert.equal(readPageMeta(og("https://example.com/api/og?title=Hello"), "https://example.com/blog/hello").image, undefined);
  assert.ok(readPageMeta(og("https://img.36krcdn.com/photo/2026/11/05/abc.jpg"), "https://36kr.com/p/123").image);
  assert.equal(isAutoCard("https://img.36krcdn.com/a.jpg", "https://36kr.com/p/1"), false);
});

test("方的站点图标：apple-touch-icon 优先（不写尺寸算 180），其次写明够大的 icon；ICO、SVG、没写尺寸的 favicon 不要", () => {
  const base = "https://news.example.com/a/story.html";
  const icon = (links: string) => readPageMeta(`<head>${links}</head>`, base).icon?.url;
  assert.equal(icon('<link rel="icon" href="/favicon.ico"><link rel="apple-touch-icon" href="/touch.png">'), "https://news.example.com/touch.png");
  assert.equal(icon('<link rel="icon" type="image/png" sizes="32x32" href="/32.png"><link rel="icon" type="image/png" sizes="192x192" href="/192.png">'), "https://news.example.com/192.png");
  assert.equal(icon('<link rel="apple-touch-icon-precomposed" sizes="152x152" href="//cdn.example.com/t.png"><link rel="icon" sizes="512x512" href="/512.png">'), "https://cdn.example.com/t.png");
  assert.equal(icon('<link rel="shortcut icon" href="/assets/favicon.jpg" type="image/x-icon">'), undefined);
  assert.equal(icon('<link rel="icon" href="/favicon.png">'), undefined);
  assert.equal(icon('<link rel="icon" type="image/svg+xml" sizes="any" href="/icon.svg">'), undefined);
  assert.equal(icon('<link rel="mask-icon" href="/mask.svg"><link rel="stylesheet" href="/a.css">'), undefined);
});

test("正文里点了看大图的截图、界面演示的动图也算原文的图", () => {
  const html = `<body><article><p>新功能</p><a href="images/1_106/agent.png"><img src="images/1_106/agent.png" width="800"></a><img src="images/1_106/demo.gif"><a href="/blog/other"><img src="other.jpg"></a></article></body>`;
  assert.deepEqual(articleImages(html, "https://code.visualstudio.com/updates/v1_106"), ["https://code.visualstudio.com/updates/images/1_106/agent.png", "https://code.visualstudio.com/updates/images/1_106/demo.gif"]);
});
