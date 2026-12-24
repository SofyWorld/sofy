import assert from "node:assert/strict";
import { test } from "node:test";
import { bilibiliCover, bilibiliId, cleanAppleLink, channelTitleMatches, cleanVideoTitle, parseChannelFeed, parseDuration, staleTitle, parseFeed, pickEpisode, playableSubject, readBilibiliPage, subjectKey, titleMatches, versionPenalty, xiaoyuzhouEpisode, youtubeId } from "./rules.ts";

test("认得 YouTube 和 B站的各种视频网址", () => {
  assert.equal(youtubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10"), "dQw4w9WgXcQ");
  assert.equal(youtubeId("https://youtu.be/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(youtubeId("https://www.youtube.com/shorts/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(youtubeId("https://www.youtube.com/@RickAstleyYT"), undefined);
  assert.equal(bilibiliId("https://www.bilibili.com/video/BV1GJ411x7h7/?spm_id_from=333"), "BV1GJ411x7h7");
  assert.equal(bilibiliId("https://m.bilibili.com/video/BV1GJ411x7h7"), "BV1GJ411x7h7");
  assert.equal(bilibiliId("https://space.bilibili.com/123456"), undefined);
  assert.equal(bilibiliId("https://www.bilibili.com/video/av170001"), undefined);
});

test("去掉网站加在标题后面的尾巴", () => {
  assert.equal(cleanVideoTitle("【官方MV】晴天_哔哩哔哩_bilibili"), "【官方MV】晴天");
  assert.equal(cleanVideoTitle("一口气看完 - YouTube"), "一口气看完");
  assert.equal(cleanVideoTitle("普通标题"), "普通标题");
});

test("B站封面去掉缩放参数，只认 hdslb", () => {
  assert.equal(bilibiliCover("//i0.hdslb.com/bfs/archive/abc.jpg@100w_100h_1c.png"), "https://i0.hdslb.com/bfs/archive/abc.jpg");
  assert.equal(bilibiliCover("https://example.com/a.jpg"), undefined);
});

test("RSS 的时长三种写法都认", () => {
  assert.equal(parseDuration("3723"), 3723);
  assert.equal(parseDuration("62:03"), 3723);
  assert.equal(parseDuration("01:02:03"), 3723);
  assert.equal(parseDuration("一小时"), undefined);
  assert.equal(parseDuration(undefined), undefined);
});

const FEED = `<?xml version="1.0"?><rss xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel><title>随机波动</title>
<item><title><![CDATA[124 当我们谈论松弛感 &amp; 别的]]></title><link>https://www.xiaoyuzhoufm.com/episode/6720a1b2c3d4e5f6a7b8c9d0</link>
<pubDate>Tue, 05 Nov 2026 22:00:00 GMT</pubDate><itunes:duration>01:12:30</itunes:duration>
<enclosure url="https://media.xyzcdn.net/abc/124.m4a" type="audio/mp4" length="1"/><itunes:image href="https://image.xyzcdn.net/124.jpg"/></item>
<item><title>123 没有音频的预告</title></item>
<item><title>122 关于离开</title><link>https://example.com/122</link><pubDate>Tue, 22 Oct 2026 22:00:00 GMT</pubDate>
<enclosure type="audio/mpeg" url='http://cdn.example.com/122.mp3'/><itunes:duration>2400</itunes:duration></item>
</channel></rss>`;

test("读 RSS：没有音频的不要，http 换成 https，实体和 CDATA 解开", () => {
  const episodes = parseFeed(FEED);
  assert.equal(episodes.length, 2);
  assert.deepEqual(episodes[0], {
    title: "124 当我们谈论松弛感 & 别的",
    audio: "https://media.xyzcdn.net/abc/124.m4a",
    link: "https://www.xiaoyuzhoufm.com/episode/6720a1b2c3d4e5f6a7b8c9d0",
    published: "2026-11-05T22:00:00.000Z",
    duration: 4350,
    image: "https://image.xyzcdn.net/124.jpg",
  });
  assert.equal(episodes[1]?.audio, "https://cdn.example.com/122.mp3");
  assert.equal(episodes[1]?.duration, 2400);
});

test("挑那一集：名字对得上的、期数对得上的，都对不上给最新的", () => {
  const episodes = parseFeed(FEED);
  assert.equal(pickEpisode(episodes, "关于离开")?.episode.title, "122 关于离开");
  assert.equal(pickEpisode(episodes, "第122期")?.episode.title, "122 关于离开");
  assert.deepEqual(pickEpisode(episodes, "完全不相干"), { episode: episodes[0], matched: false });
  assert.equal(pickEpisode(episodes, undefined)?.episode.title, "124 当我们谈论松弛感 & 别的");
  assert.equal(pickEpisode([], undefined), undefined);
});

test("小宇宙的单集链接才算小宇宙", () => {
  assert.equal(xiaoyuzhouEpisode("https://www.xiaoyuzhoufm.com/episode/6720a1b2c3d4e5f6a7b8c9d0?utm_source=rss"), "https://www.xiaoyuzhoufm.com/episode/6720a1b2c3d4e5f6a7b8c9d0");
  assert.equal(xiaoyuzhouEpisode("https://www.xiaoyuzhoufm.com/podcast/6720a1b2c3d4e5f6a7b8c9d0"), undefined);
  assert.equal(xiaoyuzhouEpisode(undefined), undefined);
});

test("苹果目录的链接去掉 uo=4", () => {
  assert.equal(cleanAppleLink("https://music.apple.com/hk/album/x/1?i=2&uo=4"), "https://music.apple.com/hk/album/x/1?i=2");
  assert.equal(cleanAppleLink("https://podcasts.apple.com/cn/podcast/x/id1?uo=4"), "https://podcasts.apple.com/cn/podcast/x/id1");
});

test("外面传进来的读成要取的东西，换了东西 key 就不一样", () => {
  assert.deepEqual(playableSubject({ kind: "video", q: " 晴天 MV ", site: "bilibili" }), { kind: "video", q: "晴天 MV", site: "bilibili" });
  assert.deepEqual(playableSubject({ kind: "song", q: "晴天", by: "周杰伦" }), { kind: "song", q: "晴天", by: "周杰伦" });
  assert.equal(playableSubject({ kind: "film", q: "x" }), undefined);
  assert.equal(playableSubject({ kind: "video", q: "" }), undefined);
  assert.notEqual(subjectKey({ kind: "podcast", q: "随机波动" }), subjectKey({ kind: "podcast", q: "随机波动", episode: "122" }));
});

test("B站视频页：读标题和封面，删了的当作没有，透明图不算封面", () => {
  const page = (title: string, image: string) => `<head><meta data-vue-meta="1" property="og:title" content="${title}"><meta data-vue-meta="1" property="og:image" content="${image}"></head>`;
  assert.deepEqual(readBilibiliPage(page("【循环向】Are you OK！_哔哩哔哩_bilibili", "https://i2.hdslb.com/bfs/archive/be.jpg@1200w_630h")), { title: "【循环向】Are you OK！", cover: "https://i2.hdslb.com/bfs/archive/be.jpg" });
  assert.equal(readBilibiliPage(page("视频去哪了呢？_哔哩哔哩_bilibili", "")), undefined);
  assert.equal(readBilibiliPage("<head><title>哔哩哔哩</title></head>"), undefined);
  assert.deepEqual(readBilibiliPage(page("字幕君交流场所_哔哩哔哩_bilibili", "https://i0.hdslb.com/bfs/archive/transparent.png@1200w_630h")), { title: "字幕君交流场所" });
});

test("原版排在混音、现场、翻唱前面，除非他要的就是那种", () => {
  assert.equal(versionPenalty("Blinding Lights", "Blinding Lights The Weeknd"), 0);
  assert.equal(versionPenalty("Blinding Lights (Remix)", "Blinding Lights The Weeknd"), 1);
  assert.equal(versionPenalty("Blinding Lights (Remix)", "Blinding Lights remix"), 0);
  assert.equal(versionPenalty("晴天 (现场)", "晴天"), 1);
});

test("搜出来的视频要和搜索词对得上：名字对上、实词一半以上在标题里", () => {
  assert.ok(titleMatches("混元 Hy4 发布", "腾讯混元Hy4正式发布，5分钟看完"));
  assert.ok(titleMatches("Apple Watch Ultra 3 review", "Apple Watch Ultra 3 Review: Two Weeks Later"));
  assert.ok(!titleMatches("混元 Hy4 发布", "通义千问 3.5 发布会全程"), "名字没对上");
  assert.ok(!titleMatches("英雄联盟 全球总决赛 八强 RED", "RED 新赛季宣传片"), "只对上名字、话题对不上");
  assert.ok(!titleMatches("", "随便"));
  assert.ok(!titleMatches("VS Code 1.145 更新", "VS Code 详细教程（2025.10更新）"), "带数字的词（版本号、型号）一个都不能少");
  assert.ok(titleMatches("VS Code 1.145 更新", "VS Code 1.145 更新了什么"));
});

test("标题里写着旧日子的视频（旧日报、旧回放）不要；只写年份的、搜的就是那天的不算", () => {
  const now = new Date("2026-11-08T07:00:00Z");
  assert.ok(staleTitle("混元 Hy4 发布", "Grok 4.7 疑似今日发布，混元 Hy4 跟进 | 9 月 8 日 AI 日报", now));
  assert.ok(staleTitle("VS Code 更新", "VS Code 详细教程（2025.10更新）", now));
  assert.ok(!staleTitle("混元 Hy4 发布", "混元 Hy4 发布会 | 11 月 6 日", now));
  assert.ok(!staleTitle("周杰伦 晴天 现场", "周杰伦《晴天》2019 嘉年华现场", now), "只写年份");
  assert.ok(!staleTitle("9月8日 AI 日报", "9 月 8 日 AI 日报", now), "搜的就是那天");
  assert.ok(!staleTitle("混元", "12 月 30 日跨年直播预告", new Date("2026-01-05T00:00:00Z")), "没写年份按今年算，在以后就是去年的");
});

test("官方频道的订阅源：读出编号、标题、时间；中文的卡对英文的频道，只要版本号对上", () => {
  const feed = `<feed><entry><yt:videoId>AbCdEfGhIj0</yt:videoId><title>VS Code 1.145 &amp; more</title><published>2026-11-05T17:00:00+00:00</published></entry><entry><yt:videoId>bad</yt:videoId><title>x</title></entry></feed>`;
  assert.deepEqual(parseChannelFeed(feed), [{ id: "AbCdEfGhIj0", title: "VS Code 1.145 & more", published: "2026-11-05T17:00:00+00:00" }]);
  assert.ok(channelTitleMatches("VS Code 1.145 更新", "Visual Studio Code 1.145 release highlights"));
  assert.ok(!channelTitleMatches("VS Code 1.145 更新", "Visual Studio Code 1.144 release highlights"));
  assert.ok(!channelTitleMatches("DeepSeek 开源 Agent 框架", "Cooking with DeepSeek", "DeepSeek"), "没有版本号的要对上频道名以外的实词");
  assert.ok(channelTitleMatches("VS Code AI coding agent 上线", "Agent mode in Visual Studio Code", "Visual Studio Code"));
});

test("网站名在中间、标题重复一遍的也清干净", () => {
  assert.equal(cleanVideoTitle("AI晚报｜腾讯混元 Hy4 预告发布_哔哩哔哩_bilibili - AI晚报｜腾讯混元 Hy4 预告发布"), "AI晚报｜腾讯混元 Hy4 预告发布");
  assert.equal(cleanVideoTitle("Hy4 上手 - Hy4 上手"), "Hy4 上手");
  assert.equal(cleanVideoTitle("A - B"), "A - B");
});
