import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { resting } from "../cards/resolve-core.ts";
import { fetchPlayable } from "./sources.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  resting.clear();
});

/** 假的网：按网址前缀给 JSON 或文字，没写的回 404。返回问过的地址。 */
function web(routes: Record<string, unknown>): string[] {
  const asked: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    asked.push(url);
    const hit = Object.entries(routes).find(([prefix]) => url.startsWith(prefix))?.[1];
    if (hit === undefined) return new Response("", { status: 404 });
    if (typeof hit === "number") return new Response("", { status: hit });
    if (typeof hit === "string") return new Response(hit, { headers: { "content-type": hit.startsWith("<!") ? "text/html" : "application/rss+xml" } });
    return Response.json(hit);
  }) as typeof fetch;
  return asked;
}

const noSearch = async () => [];

test("中文的视频先找 B站：搜到视频页拿 BV 号，删了的跳过，用官方外链播放器，封面走 /media/", async () => {
  web({
    "https://www.bilibili.com/video/BV1GJ411x7h7/": `<!doctype html><html><head><meta property="og:title" content="周杰伦《晴天》现场版_哔哩哔哩_bilibili"><meta property="og:image" content="https://i0.hdslb.com/bfs/archive/cover.jpg@1200w_630h"></head></html>`,
    "https://www.bilibili.com/video/BV1uT4y1P7CX/": `<!doctype html><html><head><meta property="og:title" content="视频去哪了呢？_哔哩哔哩_bilibili"></head></html>`,
  });
  const queries: string[] = [];
  const { media } = await fetchPlayable({ kind: "video", q: "周杰伦 晴天 现场" }, async (query) => {
    queries.push(query);
    return [
      { title: "周杰伦的空间", url: "https://space.bilibili.com/1" },
      { title: "删了的", url: "https://www.bilibili.com/video/BV1uT4y1P7CX" },
      { title: "周杰伦《晴天》现场版_哔哩哔哩_bilibili", url: "https://www.bilibili.com/video/BV1GJ411x7h7/?spm=1" },
    ];
  });
  assert.deepEqual(queries, ["周杰伦 晴天 现场 site:bilibili.com"]);
  assert.equal(media.video?.provider, "bilibili");
  assert.equal(media.video?.title, "周杰伦《晴天》现场版");
  assert.equal(media.video?.embed, "https://player.bilibili.com/player.html?bvid=BV1GJ411x7h7&autoplay=0&high_quality=1&danmaku=0");
  assert.match(media.video?.poster ?? "", /^media\//);
});

test("B站视频先读公开的视频信息：标题、封面、时长、UP 主都从这里来，和搜索词对不上的不要", async () => {
  web({
    "https://api.bilibili.com/x/web-interface/view?bvid=BV1ZKxF6bEaE": { code: 0, data: { title: "腾讯混元 Hy4 发布会全程", pic: "http://i1.hdslb.com/bfs/archive/hy4.jpg", duration: 312, owner: { name: "腾讯混元" } } },
    "https://api.bilibili.com/x/web-interface/view?bvid=BV1AAAAAAAAA": { code: 0, data: { title: "通义千问 3.5 发布会", pic: "http://i1.hdslb.com/bfs/archive/qw.jpg" } },
  });
  const { media } = await fetchPlayable({ kind: "video", q: "混元 Hy4 发布" }, async () => [
    { title: "混元 Hy4 发布", url: "https://www.bilibili.com/video/BV1AAAAAAAAA" },
    { title: "腾讯混元 Hy4 发布会", url: "https://www.bilibili.com/video/BV1ZKxF6bEaE" },
  ]);
  assert.equal(media.video?.id, "BV1ZKxF6bEaE");
  assert.equal(media.video?.title, "腾讯混元 Hy4 发布会全程");
  assert.equal(media.video?.by, "腾讯混元");
  assert.equal(media.video?.duration, 312);
  assert.match(media.video?.poster ?? "", /^media\//);
});

test("英文的视频先找 YouTube：oEmbed 不让嵌的跳过，下一条", async () => {
  web({
    "https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DAAAAAAAAAAA": 401,
    "https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ": { title: "Never Gonna Give You Up", author_name: "Rick Astley" },
  });
  const { media } = await fetchPlayable({ kind: "video", q: "rick astley never gonna give you up" }, async () => [
    { title: "Blocked", url: "https://www.youtube.com/watch?v=AAAAAAAAAAA" },
    { title: "Rick Astley - Never Gonna Give You Up - YouTube", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
  ]);
  assert.deepEqual(media.video, {
    provider: "youtube",
    id: "dQw4w9WgXcQ",
    url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    embed: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?playsinline=1&rel=0",
    title: "Never Gonna Give You Up",
    by: "Rick Astley",
    poster: media.video?.poster,
  });
});

test("给的就是视频网址：不用搜", async () => {
  web({ "https://www.youtube.com/oembed": { title: "T", author_name: "A" } });
  let searched = false;
  const { media } = await fetchPlayable({ kind: "video", q: "https://youtu.be/dQw4w9WgXcQ" }, async () => {
    searched = true;
    return [];
  });
  assert.equal(searched, false);
  assert.equal(media.video?.id, "dQw4w9WgXcQ");
});

test("搜不到视频就什么都不给，说了原因", async () => {
  web({});
  const { media, reasons } = await fetchPlayable({ kind: "video", q: "没有的东西" }, noSearch);
  assert.deepEqual(media, {});
  assert.ok(reasons.some((note) => note.endsWith("not_found")));
});

test("按网站搜不到视频页，带上网站的名字再搜一遍", async () => {
  web({ "https://www.youtube.com/oembed": { title: "lofi hip hop radio" } });
  const queries: string[] = [];
  const { media } = await fetchPlayable({ kind: "video", q: "lofi", site: "youtube" }, async (query) => {
    queries.push(query);
    return queries.length === 1 ? [{ title: "频道", url: "https://www.youtube.com/@lofi" }] : [{ title: "lofi", url: "https://www.youtube.com/watch?v=jfKfPfyJRdk" }];
  });
  assert.deepEqual(queries, ["lofi site:youtube.com", "lofi YouTube"]);
  assert.equal(media.video?.id, "jfKfPfyJRdk");
});

const FEED = `<rss><channel><item><title>124 当我们谈论松弛感</title><link>https://www.xiaoyuzhoufm.com/episode/6720a1b2c3d4e5f6a7b8c9d0</link>
<pubDate>Tue, 05 Nov 2026 22:00:00 GMT</pubDate><itunes:duration>4350</itunes:duration><enclosure url="https://media.xyzcdn.net/124.m4a"/></item></channel></rss>`;

test("播客：苹果目录找节目，读订阅源拿最新一集，带小宇宙的链接", async () => {
  web({
    "https://itunes.apple.com/search?term=%E9%9A%8F%E6%9C%BA%E6%B3%A2%E5%8A%A8&entity=podcast": {
      results: [{ collectionName: "随机波动StochasticVolatility", artistName: "随机波动", feedUrl: "https://feed.xyzfm.space/abc", artworkUrl600: "https://is1.mzstatic.com/a/600x600bb.jpg", collectionViewUrl: "https://podcasts.apple.com/cn/podcast/id1?uo=4" }],
    },
    "https://feed.xyzfm.space/abc": FEED,
  });
  const { media } = await fetchPlayable({ kind: "podcast", q: "随机波动" }, noSearch);
  assert.deepEqual(media.audio, {
    provider: "podcast",
    url: "https://media.xyzcdn.net/124.m4a",
    title: "124 当我们谈论松弛感",
    by: "随机波动",
    show: "随机波动StochasticVolatility",
    duration: 4350,
    artwork: "https://is1.mzstatic.com/a/1200x1200bb.jpg",
    openUrl: "https://www.xiaoyuzhoufm.com/episode/6720a1b2c3d4e5f6a7b8c9d0",
    openIn: "xiaoyuzhou",
    published: "2026-11-05T22:00:00.000Z",
  });
});

test("Apple Music：中文歌查港区，给 30 秒试听和 Apple Music 的链接", async () => {
  const asked = web({
    "https://itunes.apple.com/search?term=%E6%99%B4%E5%A4%A9%20%E5%91%A8%E6%9D%B0%E4%BC%A6&entity=song&limit=10&country=hk": {
      results: [
        { trackId: 2, trackName: "晴天", artistName: "某翻唱", previewUrl: "https://audio-ssl.itunes.apple.com/cover.m4a" },
        { trackId: 1721464906, trackName: "晴天", artistName: "周杰倫", collectionName: "葉惠美", previewUrl: "https://audio-ssl.itunes.apple.com/p.m4a", artworkUrl100: "https://is1-ssl.mzstatic.com/x/100x100bb.jpg", trackViewUrl: "https://music.apple.com/hk/album/x/1?i=1721464906&uo=4", trackTimeMillis: 269000 },
      ],
    },
  });
  const { media } = await fetchPlayable({ kind: "song", q: "晴天", by: "周杰伦" }, noSearch);
  assert.equal(asked.length, 1);
  assert.deepEqual(media.audio, {
    provider: "apple_music",
    url: "https://audio-ssl.itunes.apple.com/p.m4a",
    title: "晴天",
    by: "周杰倫",
    show: "葉惠美",
    duration: 30,
    preview: true,
    fullDuration: 269,
    artwork: "https://is1-ssl.mzstatic.com/x/1200x1200bb.jpg",
    openUrl: "https://music.apple.com/hk/album/x/1?i=1721464906",
    openIn: "apple_music",
    id: "1721464906",
  });
});

test("专辑：找到专辑再列每首的试听，第一首也放在 audio", async () => {
  web({
    "https://itunes.apple.com/search?term=Blonde%20Frank%20Ocean&entity=album": { results: [{ collectionId: 9, collectionName: "Blonde", artistName: "Frank Ocean" }] },
    "https://itunes.apple.com/lookup?id=9&entity=song&country=us": {
      results: [
        { wrapperType: "collection", collectionName: "Blonde" },
        { wrapperType: "track", trackId: 1, trackName: "Nikes", artistName: "Frank Ocean", previewUrl: "https://a/1.m4a" },
        { wrapperType: "track", trackId: 2, trackName: "Ivy", artistName: "Frank Ocean", previewUrl: "https://a/2.m4a" },
      ],
    },
  });
  const { media } = await fetchPlayable({ kind: "album", q: "Blonde", by: "Frank Ocean" }, noSearch);
  assert.deepEqual(media.tracks?.map((track) => track.title), ["Nikes", "Ivy"]);
  assert.equal(media.audio?.title, "Nikes");
});

test("说了是谁发的：先去维基数据登记的官方 YouTube 频道找，订阅源里挑对得上的，不用网页搜索", async () => {
  web({
    "https://www.wikidata.org/w/api.php?action=wbsearchentities": { search: [{ id: "Q19841877", label: "Visual Studio Code" }] },
    "https://www.wikidata.org/w/api.php?action=wbgetclaims&format=json&entity=Q19841877&property=P2397": { claims: { P2397: [{ mainsnak: { datavalue: { value: "UCs5Y5_7XK8HLDX0SLNwkd3w" } } }] } },
    "https://www.youtube.com/feeds/videos.xml?channel_id=UCs5Y5_7XK8HLDX0SLNwkd3w": `<feed><entry><yt:videoId>OLDOLDOLD00</yt:videoId><title>VS Code 1.144 highlights</title><published>2026-11-01T00:00:00Z</published></entry><entry><yt:videoId>NEWNEWNEW00</yt:videoId><title>VS Code 1.145 highlights</title><published>2026-11-06T00:00:00Z</published></entry></feed>`,
    "https://www.youtube.com/oembed": { title: "VS Code 1.145 highlights", author_name: "Visual Studio Code" },
  });
  let searched = false;
  const { media } = await fetchPlayable({ kind: "video", q: "VS Code 1.145 更新", site: "youtube", by: "Visual Studio Code" }, async () => {
    searched = true;
    return [];
  }, new Date("2026-11-08T00:00:00Z"));
  assert.equal(searched, false);
  assert.equal(media.video?.id, "NEWNEWNEW00");
  assert.equal(media.video?.by, "Visual Studio Code");
});

test("B站被风控、核实不了：照样给对得上的第一条，另外几条做备选，App 一条下架就换下一条", async () => {
  web({ "https://api.bilibili.com/": 412, "https://www.bilibili.com/video/": 412 });
  const { media } = await fetchPlayable({ kind: "video", q: "飞书 记账模板" }, async () => [
    { title: "飞书记账模板教程", url: "https://www.bilibili.com/video/BV1u6w9eAEGA" },
    { title: "飞书多维表格做记账模板", url: "https://www.bilibili.com/video/BV1r9dwBJEak" },
  ]);
  assert.equal(media.video?.id, "BV1u6w9eAEGA");
  assert.equal(media.video?.poster, undefined);
  assert.deepEqual(media.video?.alternates, ["BV1r9dwBJEak"]);
});

test("官方频道：中文的搜索词对不上英文标题时，拿两周内最新的一条", async () => {
  web({
    "https://www.wikidata.org/w/api.php?action=wbsearchentities": { search: [{ id: "Q19841877" }] },
    "https://www.wikidata.org/w/api.php?action=wbgetclaims&format=json&entity=Q19841877&property=P2397": { claims: { P2397: [{ mainsnak: { datavalue: { value: "UCs5Y5_7XK8HLDX0SLNwkd3w" } } }] } },
    "https://www.youtube.com/feeds/videos.xml?channel_id=UCs5Y5_7XK8HLDX0SLNwkd3w": `<feed><entry><yt:videoId>LATESTLATE0</yt:videoId><title>Agent mode deep dive</title><published>2026-11-06T00:00:00Z</published></entry></feed>`,
    "https://www.youtube.com/oembed": { title: "Agent mode deep dive", author_name: "Visual Studio Code" },
  });
  const { media } = await fetchPlayable({ kind: "video", q: "VS Code 编程助手上线", site: "youtube", by: "Visual Studio Code" }, async () => [], new Date("2026-11-08T00:00:00Z"));
  assert.equal(media.video?.id, "LATESTLATE0");
});

test("官方频道：版本号对不上时，标题里有频道名以外的英文实词也算（发布视频常不写版本号）", async () => {
  web({
    "https://www.wikidata.org/w/api.php?action=wbsearchentities": { search: [{ id: "Q19841877" }] },
    "https://www.wikidata.org/w/api.php?action=wbgetclaims&format=json&entity=Q19841877&property=P2397": { claims: { P2397: [{ mainsnak: { datavalue: { value: "UCs5Y5_7XK8HLDX0SLNwkd3w" } } }] } },
    "https://www.youtube.com/feeds/videos.xml?channel_id=UCs5Y5_7XK8HLDX0SLNwkd3w": `<feed><entry><yt:videoId>COOKINGCOOK</yt:videoId><title>Live stream Q&amp;A</title><published>2026-11-07T00:00:00Z</published></entry><entry><yt:videoId>RELEASEVID0</yt:videoId><title>October release highlights: agent mode</title><published>2026-11-05T00:00:00Z</published></entry></feed>`,
    "https://www.youtube.com/oembed": { title: "October release highlights: agent mode", author_name: "Visual Studio Code" },
  });
  const { media } = await fetchPlayable({ kind: "video", q: "VS Code 1.145 release notes agent", site: "youtube", by: "Visual Studio Code" }, async () => [], new Date("2026-11-08T00:00:00Z"));
  assert.equal(media.video?.id, "RELEASEVID0");
});

test("早于这件事的视频（事前预告）排到后面", async () => {
  web({ "https://api.bilibili.com/": 412, "https://www.bilibili.com/video/": 412 });
  const { media } = await fetchPlayable({ kind: "video", q: "腾讯混元 Hy4 发布", since: "2026-11-04T00:00:00Z" }, async () => [
    { title: "AI晚报｜腾讯混元 Hy4 预告发布", url: "https://www.bilibili.com/video/BV1AAAAAAAAA", date: "2026-10-29" },
    { title: "腾讯混元 Hy4 发布 上手评测", url: "https://www.bilibili.com/video/BV1BBBBBBBBB", date: "2026-11-06" },
  ]);
  assert.equal(media.video?.id, "BV1BBBBBBBBB");
});

test("中国大陆的人只找 B 站，YouTube 一次都不去（打不开）；海外的英文词先找 YouTube，按英文搜索词", async () => {
  const asked = web({ "https://api.bilibili.com/x/web-interface/view": 412, "https://www.youtube.com/oembed": { title: "VS Code 1.145 agent mode" } });
  const queries: string[] = [];
  const search = async (query: string) => {
    queries.push(query);
    return query.includes("bilibili")
      ? [{ title: "VS Code 1.145 智能体模式 上手", url: "https://www.bilibili.com/video/BV1u6w9eAEGA" }]
      : [{ title: "VS Code 1.145 agent mode", url: "https://www.youtube.com/watch?v=NEWNEWNEW00" }];
  };
  const now = new Date("2026-11-08T00:00:00Z");
  const cn = await fetchPlayable({ kind: "video", q: "VS Code 1.145 智能体模式", qEn: "VS Code 1.145 agent mode", cn: true }, search, now);
  assert.equal(cn.media.video?.provider, "bilibili");
  assert.ok(!asked.some((url) => url.includes("youtube")) && !queries.some((query) => query.includes("youtube")), "不碰 YouTube");
  queries.length = 0;
  const abroad = await fetchPlayable({ kind: "video", q: "VS Code 1.145 智能体模式", qEn: "VS Code 1.145 agent mode", site: "youtube" }, search, now);
  assert.equal(abroad.media.video?.id, "NEWNEWNEW00");
  assert.ok(queries.every((query) => query.startsWith("VS Code 1.145 agent mode")), "YouTube 按英文词搜");
});
