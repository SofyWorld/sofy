import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { signMedia } from "../../../platform/page-meta.ts";
import { type Attempt, mediaPath, mediaResponse, resolveFinds, resting, useMediaKeys, useMediaSecret } from "./resolve.ts";

const realFetch = globalThis.fetch;
const realCaches = (globalThis as { caches?: unknown }).caches;
afterEach(() => {
  globalThis.fetch = realFetch;
  (globalThis as { caches?: unknown }).caches = realCaches;
  resting.clear();
});

/** 维基条目：简介或第一句、主图的文件名、是不是消歧义页、重定向到哪个条目、维基数据里的编号。 */
interface WikiEntry {
  description?: string;
  extract?: string;
  image?: string;
  disambiguation?: true;
  redirect?: string;
  id?: string;
}

/**
 * 假的网。每个来源按它的搜法给结果；没写的一律搜不到，写成数字的是那个 HTTP 错误。返回问过的地址。
 * sites：维基数据里登记的官网；icons：谷歌的网站图标服务按域名给的图标有多宽，没写的回 404。
 */
function web(world: {
  wiki?: Record<string, WikiEntry>;
  search?: Record<string, string[]>;
  douban?: Record<string, object[]>;
  apple?: Record<string, object[] | number>;
  deezer?: Record<string, object[]>;
  sites?: Record<string, string[]>;
  icons?: Record<string, number>;
}): string[] {
  const asked: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const host = url.hostname;
    asked.push(`${host}${url.pathname}?${decodeURIComponent(url.search.slice(1))}`);
    if (host.endsWith(".wikipedia.org")) {
      const lang = host.split(".")[0];
      const page = (title: string, index?: number) => {
        const entry = world.wiki?.[`${lang}:${title}`];
        if (!entry) return { ns: 0, title, missing: true };
        return {
          ns: 0,
          title,
          ...(index !== undefined ? { index } : {}),
          ...(entry.description ? { description: entry.description } : {}),
          ...(entry.extract ? { extract: entry.extract } : {}),
          ...(entry.disambiguation || entry.id ? { pageprops: { ...(entry.disambiguation ? { disambiguation: "" } : {}), ...(entry.id ? { wikibase_item: entry.id } : {}) } } : {}),
          ...(entry.image ? { thumbnail: thumb(entry.image), pageimage: entry.image } : {}),
        };
      };
      const search = url.searchParams.get("gsrsearch");
      if (search !== null) {
        const titles = world.search?.[`${lang}:${search}`] ?? [];
        return Response.json({ query: titles.length ? { pages: titles.map((title, index) => page(title, index + 1)) } : undefined });
      }
      const asked = (url.searchParams.get("titles") ?? "").split("|");
      const redirects = asked.flatMap((title) => (world.wiki?.[`${lang}:${title}`]?.redirect ? [{ from: title, to: world.wiki[`${lang}:${title}`]!.redirect! }] : []));
      const titles = asked.map((title) => redirects.find((step) => step.from === title)?.to ?? title);
      return Response.json({ query: { ...(redirects.length ? { redirects } : {}), pages: [...new Set(titles)].map((title) => page(title)) } });
    }
    if (host === "movie.douban.com" || host === "book.douban.com") {
      return Response.json(world.douban?.[`${host.split(".")[0]}:${url.searchParams.get("q")}`] ?? []);
    }
    if (host === "itunes.apple.com") {
      const found = world.apple?.[`${url.searchParams.get("country")}:${url.searchParams.get("entity")}:${url.searchParams.get("term")}`];
      if (typeof found === "number") return new Response("", { status: found });
      return Response.json({ resultCount: found?.length ?? 0, results: found ?? [] });
    }
    if (host === "api.deezer.com") return Response.json({ data: world.deezer?.[url.searchParams.get("q") ?? ""] ?? [] });
    if (host === "www.wikidata.org") {
      const sites = world.sites?.[url.searchParams.get("entity") ?? ""] ?? [];
      return Response.json({ claims: { P856: sites.map((site) => ({ rank: "normal", mainsnak: { datavalue: { value: site } } })) } });
    }
    if (host === "www.google.com" && url.pathname === "/s2/favicons") {
      const width = world.icons?.[url.searchParams.get("domain") ?? ""];
      return width ? new Response(png(width), { headers: { "content-type": "image/png" } }) : new Response(png(16), { status: 404 });
    }
    return new Response("没有这个地址", { status: 404 });
  }) as typeof fetch;
  return asked;
}

/** 一张这么宽的方形 PNG 的开头：文件头和 IHDR。 */
function png(width: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, width);
  return bytes;
}

function favicon(host: string): string {
  return mediaPath(`https://www.google.com/s2/favicons?domain=${host}&sz=256`);
}

/** 维基现在给的缩略图：在 thumb.wikimedia.org 上，后面跟着记来源的参数。 */
function thumb(file: string) {
  return { source: `https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/${file}/960px-${file}?utm_source=zh.wikipedia.org&utm_campaign=api&utm_content=thumbnail`, width: 960, height: 1440 };
}

function wikiImage(file: string) {
  return mediaPath(`https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/${file}/960px-${file}`);
}

test("沙丘2 取的是第二部的海报：豆瓣的片名和原名都比，第一部对不上", async () => {
  web({
    douban: {
      "movie:沙丘2": [
        { title: "沙丘", sub_title: "Dune", year: "2021", type: "movie", img: "https://img9.doubanio.com/view/photo/s_ratio_poster/public/p2687443734.jpg" },
        { title: "沙丘2", sub_title: "Dune: Part Two", year: "2024", type: "movie", img: "https://img3.doubanio.com/view/photo/s_ratio_poster/public/p2897429728.jpg" },
      ],
    },
  });
  const [asset] = await resolveFinds([{ find: "film", q: "沙丘2 丹尼斯·维伦纽瓦", name: "沙丘2" }]);
  assert.equal(asset?.src, "covers/p2897429728.jpg");
  assert.equal(asset?.kind, "cover");
  assert.equal(asset?.from, "豆瓣");
});

test("豆瓣只有第一部时不拿它充数，到维基里找第二部的条目", async () => {
  const trace: Attempt[] = [];
  web({
    douban: { "movie:沙丘2": [{ title: "沙丘", sub_title: "Dune", year: "2021", type: "movie", img: "https://img9.doubanio.com/view/photo/s_ratio_poster/public/p2687443734.jpg" }] },
    wiki: {
      "zh:沙丘2": { description: "1992年电子游戏", image: "Dune_II.jpg" },
      "zh:沙丘 (2021年电影)": { description: "2021年美国电影", image: "Dune_2021.jpg" },
      "zh:沙丘：第二部": { description: "2024年美国电影", image: "Dune_Part_Two.jpg" },
    },
    search: { "zh:沙丘2": ["沙丘 (2021年电影)", "沙丘2", "沙丘：第二部"] },
  });
  const [asset] = await resolveFinds([{ find: "film", q: "沙丘2", name: "沙丘2" }], trace);
  assert.equal(asset?.src, wikiImage("Dune_Part_Two.jpg"));
  assert.ok(trace.some((step) => step.source === "豆瓣电影" && step.result.startsWith("对不上")));
  assert.ok(trace.some((step) => step.source === "维基百科zh" && step.result.includes("不是一部片")));
});

test("电影按名字只查到同名的游戏，就不给图，每一步为什么没取到都记下来", async () => {
  const trace: Attempt[] = [];
  web({ wiki: { "zh:沙丘2": { description: "1992年电子游戏", image: "Dune_II.jpg" } }, search: { "zh:沙丘2": ["沙丘2"] } });
  assert.deepEqual(await resolveFinds([{ find: "film", q: "沙丘2", name: "沙丘2" }], trace), []);
  assert.deepEqual(
    trace.map((step) => step.source),
    ["豆瓣电影", "维基百科zh", "维基百科zh", "维基百科ja", "维基百科ja", "维基百科en"],
  );
});

test("名字被原著小说占了，就找带「电影」后缀的条目，和名字一起一次问", async () => {
  const asked = web({
    wiki: {
      "zh:活着": { description: "余华创作的长篇小说", image: "Novel.jpg" },
      "zh:活着 (电影)": { description: "1994年张艺谋执导的电影", image: "Film.jpg" },
    },
  });
  const [asset] = await resolveFinds([{ find: "film", q: "活着", name: "活着" }]);
  assert.equal(asset?.src, wikiImage("Film.jpg"));
  assert.equal(asked.filter((url) => url.startsWith("zh.wikipedia.org")).length, 1);
});

test("条目没有一句话简介，就看第一段的第一句；剧、动画也算一部片；消歧义页不算", async () => {
  web({
    wiki: {
      "zh:千与千寻": { extract: "《千与千寻》（日语：千と千尋の神隠し）是一部2001年上映的日本动画电影，由宫崎骏执导。", image: "Spirited.jpg" },
      "en:Severance": { description: "American television series", image: "Severance.jpg" },
      "ja:葬送のフリーレン": { description: "日本のテレビアニメ", image: "Frieren.jpg" },
      "en:Perfect Days": { disambiguation: true, image: "Perfect.jpg" },
      "en:Perfect Days (film)": { description: "2023 film by Wim Wenders", image: "Perfect_Days.jpg" },
    },
  });
  const assets = await resolveFinds([
    { find: "film", q: "千与千寻", name: "千与千寻" },
    { find: "film", q: "Severance", name: "Severance" },
    { find: "film", q: "葬送のフリーレン", name: "葬送のフリーレン" },
    { find: "film", q: "Perfect Days", name: "Perfect Days" },
  ]);
  assert.deepEqual(
    assets.map((asset) => asset.src),
    [wikiImage("Spirited.jpg"), wikiImage("Severance.jpg"), wikiImage("Frieren.jpg"), wikiImage("Perfect_Days.jpg")],
  );
});

test("地方、人跟着重定向走，图要 960px 的那张", async () => {
  const asked = web({
    wiki: {
      "zh:京都": { redirect: "京都市" },
      "zh:京都市": { description: "日本京都府的城市", image: "Kyoto.jpg" },
      "zh:Faker": { redirect: "李相赫" },
      "zh:李相赫": { description: "韩国电子竞技选手", image: "Faker.jpg" },
    },
  });
  const assets = await resolveFinds([
    { find: "place", q: "京都", name: "京都" },
    { find: "person", q: "Faker 李相赫", name: "Faker" },
  ]);
  assert.deepEqual(assets.map((asset) => [asset.kind, asset.src]), [
    ["photo", wikiImage("Kyoto.jpg")],
    ["avatar", wikiImage("Faker.jpg")],
  ]);
  assert.ok(asked.every((url) => !url.includes("wikipedia") || url.includes("pithumbsize=960")));
});

test("拉丁字母的人名去英文维基：名字是消歧义页就搜，条目名去掉括号里的说明后一样的最先", async () => {
  web({
    wiki: {
      "en:Faker": { disambiguation: true },
      "en:Faker (song)": { description: "song by Cold War Kids", image: "Song.jpg" },
      "en:Faker (gamer)": { description: "South Korean esports player", image: "Faker.jpg" },
    },
    search: { "en:Faker": ["Faker", "Faker (gamer)", "Faker (song)"] },
  });
  const [asset] = await resolveFinds([{ find: "person", q: "Faker", name: "Faker" }]);
  assert.equal(asset?.src, wikiImage("Faker.jpg"));
});

test("中文歌查苹果的港区，繁体的专辑名、歌手化成简体再比，同名的翻唱不要", async () => {
  const asked = web({
    apple: {
      "hk:song:范特西 周杰伦": [
        { trackName: "范特西", collectionName: "范特西", artistName: "子喬慢慢", artworkUrl100: "https://is1-ssl.mzstatic.com/image/thumb/Cover/100x100bb.jpg" },
        { trackName: "開不了口", collectionName: "范特西", artistName: "周杰倫", artworkUrl100: "https://is1-ssl.mzstatic.com/image/thumb/Fantasy/100x100bb.jpg" },
      ],
    },
  });
  const [asset] = await resolveFinds([{ find: "music", q: "范特西 周杰伦", name: "范特西" }]);
  assert.equal(asset?.src, "https://is1-ssl.mzstatic.com/image/thumb/Fantasy/1200x1200bb.jpg");
  assert.equal(asset?.kind, "art");
  assert.ok(!asked.some((url) => url.includes("country=cn")));
});

test("苹果目录出错就换 Deezer，Deezer 上歌手对不上的同名专辑不要，再退到维基的专辑条目", async () => {
  const trace: Attempt[] = [];
  web({
    apple: { "hk:song:范特西 周杰伦": 403, "jp:song:范特西 周杰伦": 403 },
    deezer: {
      "范特西 周杰伦": [
        { title: "范特西", artist: { name: "子乔慢慢" }, album: { title: "范特西", cover_xl: "https://cdn-images.dzcdn.net/images/cover/aaa/1000x1000.jpg" } },
        { title: "Fantasy", artist: { name: "Jay Chou" }, album: { title: "Fantasy", cover_xl: "https://cdn-images.dzcdn.net/images/cover/bbb/1000x1000.jpg" } },
      ],
    },
    wiki: { "zh:范特西": { description: "周杰伦第二张录音室专辑", image: "Fantasy.jpg" } },
  });
  const [asset] = await resolveFinds([{ find: "music", q: "范特西 周杰伦", name: "范特西" }], trace);
  assert.equal(asset?.src, wikiImage("Fantasy.jpg"));
  // 苹果目录按出口限频，港区被拒了，日区也不用再问。
  assert.deepEqual(trace.slice(0, 2).map((step) => step.result), ["HTTP 403", "刚被限流，歇着"]);
});

test("英文歌在 Deezer 上按歌手对上就用，图走 /media/ 转", async () => {
  web({
    apple: { "us:song:Abbey Road The Beatles": 403 },
    deezer: { "Abbey Road The Beatles": [{ title: "Come Together", artist: { name: "The Beatles" }, album: { title: "Abbey Road (Remastered)", cover_xl: "https://cdn-images.dzcdn.net/images/cover/abbey/1000x1000.jpg" } }] },
  });
  const [asset] = await resolveFinds([{ find: "music", q: "Abbey Road The Beatles", name: "Abbey Road" }]);
  assert.equal(asset?.src, mediaPath("https://cdn-images.dzcdn.net/images/cover/abbey/1000x1000.jpg"));
});

test("App 名字后面跟着一段的也算（Claude by Anthropic），只是有点像的（ChatCL）不算", async () => {
  web({
    apple: {
      "us:software:Claude": [
        { trackName: "Claude by Anthropic", sellerName: "Anthropic PBC", artworkUrl512: "https://is1-ssl.mzstatic.com/image/thumb/Claude/512x512bb.jpg" },
        { trackName: "ChatGPT", sellerName: "OpenAI", artworkUrl512: "https://is1-ssl.mzstatic.com/image/thumb/ChatGPT/512x512bb.jpg" },
      ],
      "cn:software:Claude": [{ trackName: "ChatCL", artworkUrl512: "https://is1-ssl.mzstatic.com/image/thumb/ChatCL/512x512bb.jpg" }],
    },
  });
  const [asset] = await resolveFinds([{ find: "app", q: "Claude", name: "Claude" }]);
  assert.equal(asset?.src, "https://is1-ssl.mzstatic.com/image/thumb/Claude/600x600bb.jpg");
  assert.equal(asset?.kind, "icon");
});

test("苹果目录限流时 App 退到维基：同名的歌手不要，找到 App 的条目用官网的图标（2026-10-28 线上 Claude 配过荷兰歌手的照片）", async () => {
  const trace: Attempt[] = [];
  const asked = web({
    apple: { "us:software:Claude": 429 },
    wiki: {
      "en:Claude": { disambiguation: true },
      "en:Claude (singer)": { description: "Congolese-born Dutch singer (born 2003)", image: "Claude_at_ESC2025.jpg" },
      "en:Claude (AI)": { description: "Large language model and AI chatbot by Anthropic", id: "Q118876059" },
      "en:Claude Monet": { description: "French painter (1840–1926)", image: "Monet.jpg" },
    },
    search: { "en:Claude": ["Claude", "Claude (singer)", "Claude (AI)", "Claude Monet"] },
    sites: { Q118876059: ["https://claude.ai", "https://www.anthropic.com/claude"] },
    icons: { "claude.ai": 248 },
  });
  const [asset] = await resolveFinds([{ find: "app", q: "Claude", name: "Claude" }], trace);
  assert.equal(asset?.src, favicon("claude.ai"));
  assert.equal(asset?.kind, "icon");
  assert.equal(asked.filter((url) => url.startsWith("itunes.apple.com")).length, 1);
  assert.ok(trace.some((step) => step.source === "苹果目录cn区" && step.result === "刚被限流，歇着"));
});

test("官网图标太小就用条目里的标志；条目的主图是办公楼、截图的不要", async () => {
  web({
    apple: { "cn:software:微信": 403 },
    wiki: {
      "zh:微信": { description: "即时通讯软件", image: "WeChat_logo.svg", id: "Q283233" },
      "en:Spotify": { description: "Swedish audio streaming service", image: "Spotify_HK_Stockholm.jpg", id: "Q689141" },
    },
    sites: { Q283233: ["https://weixin.qq.com"] },
    icons: { "weixin.qq.com": 32 },
  });
  const assets = await resolveFinds([
    { find: "app", q: "微信", name: "微信" },
    { find: "app", q: "Spotify", name: "Spotify" },
  ]);
  assert.deepEqual(assets.map((asset) => [asset.name, asset.kind, asset.src]), [["微信", "logo", wikiImage("WeChat_logo.svg")]]);
});

test("维基的条目得是要的那一类：要地方不给歌手，要人不给专辑，日文的简介也认得出是人", async () => {
  web({
    wiki: {
      "en:Adele": { description: "English singer-songwriter (born 1988)", image: "Adele.jpg" },
      "en:Thriller": { disambiguation: true },
      "en:Thriller (album)": { description: "1982 studio album by Michael Jackson", image: "Thriller.jpg" },
      "ja:米津玄師": { description: "日本のシンガーソングライター", image: "Yonezu.jpg" },
    },
    search: { "en:Thriller": ["Thriller", "Thriller (album)"] },
  });
  const assets = await resolveFinds([
    { find: "place", q: "Adele", name: "Adele" },
    { find: "person", q: "Thriller", name: "Thriller" },
    { find: "person", q: "米津玄師", name: "米津玄師" },
  ]);
  assert.deepEqual(assets.map((asset) => [asset.name, asset.kind]), [["米津玄師", "avatar"]]);
});

test("风格取条目的主图，原样画（不调色、按原比例）；作品得对上是那一件，同名的人、片不要（2026-10-29）", async () => {
  const trace: Attempt[] = [];
  web({
    wiki: {
      "en:International Typographic Style": { description: "20th-century European graphic design style", image: "Gewerbemuseum_Basel_1959.jpg" },
      "en:Isotype": { disambiguation: true },
      "en:Isotype (picture language)": { description: "Method of pictorial representation", image: "Basic_by_Isotype.jpg" },
      "en:Art Nouveau": { extract: "Art Nouveau (1890–1910) is an international style of art, architecture, and applied art.", image: "Mucha.jpg" },
      "en:Der Film": { description: "1960 German documentary film", image: "Der_Film_still.jpg" },
      "en:Massimo Vignelli": { description: "Italian designer (1931–2014)", image: "Massimo_Vignelli.jpg" },
      "ja:神奈川沖浪裏": { description: "葛飾北斎の浮世絵", image: "Great_Wave.jpg" },
      "en:The Starry Night": { description: "Painting by Vincent van Gogh", image: "Starry_Night.jpg" },
    },
    search: { "en:Isotype": ["Isotype", "Isotype (picture language)"] },
  });
  const assets = await resolveFinds(
    [
      { find: "style", q: "International Typographic Style", name: "瑞士国际主义" },
      { find: "style", q: "Isotype", name: "Isotype" },
      { find: "style", q: "Art Nouveau", name: "新艺术运动" },
      { find: "art", q: "Der Film", name: "Der Film 海报" },
      { find: "art", q: "Massimo Vignelli", name: "Vignelli 的地铁图" },
      { find: "art", q: "神奈川沖浪裏", name: "神奈川冲浪里" },
    ],
    trace,
  );
  // 显示的名字是中文、真名是英文：去英文维基找真名；日文维基里找原文的「神奈川沖浪裏」，不找简体的显示名。
  assert.deepEqual(assets.map((asset) => asset.name), ["瑞士国际主义", "Isotype", "新艺术运动", "神奈川冲浪里"]);
  assert.equal((await resolveFinds([{ find: "art", q: "The Starry Night", name: "星夜" }]))[0]?.src, wikiImage("Starry_Night.jpg"));
  assert.ok(assets.every((asset) => asset.kind === "art"));
  assert.equal(assets[0]?.ratio, 0.667);
  assert.ok(trace.some((step) => step.key === "art|Der Film" && step.result.includes("不是一件作品")));
  assert.ok(trace.some((step) => step.key === "art|Massimo Vignelli" && step.result.includes("不是一件作品")));
});

test("苹果目录限流后先歇着：下一张卡不再问，歇够了再问", async () => {
  const asked = web({ apple: { "us:software:Notion": 429, "us:software:Figma": 429 } });
  await resolveFinds([{ find: "app", q: "Notion", name: "Notion" }]);
  await resolveFinds([{ find: "app", q: "Figma", name: "Figma" }]);
  assert.deepEqual(asked.filter((url) => url.startsWith("itunes.apple.com")).length, 1);
  resting.clear();
  await resolveFinds([{ find: "app", q: "Figma", name: "Figma" }]);
  assert.deepEqual(asked.filter((url) => url.startsWith("itunes.apple.com")).length, 2);
});

test("取到的图留在缓存里：第一个来源的留 30 天，退而求其次的留一天；排查时不用缓存", async () => {
  const kept = new Map<string, Response>();
  (globalThis as { caches?: unknown }).caches = {
    default: {
      match: async (key: string) => kept.get(key)?.clone(),
      put: async (key: string, response: Response) => void kept.set(key, response),
    },
  };
  const asked = web({
    apple: { "us:software:Claude": [{ trackName: "Claude by Anthropic", sellerName: "Anthropic PBC", artworkUrl512: "https://is1-ssl.mzstatic.com/image/thumb/Claude/512x512bb.jpg" }] },
    wiki: { "en:Kyoto": { description: "City in Japan", image: "Kyoto.jpg" }, "en:Notion": { description: "Productivity web application", id: "Q60747998" } },
    sites: { Q60747998: ["https://www.notion.so"] },
    icons: { "www.notion.so": 256 },
  });
  const finds = [
    { find: "app", q: "Claude", name: "Claude" },
    { find: "place", q: "Kyoto", name: "Kyoto" },
    { find: "app", q: "Notion", name: "Notion" },
  ];
  const first = await resolveFinds(finds);
  assert.equal(first.length, 3);
  const ages = [...kept].map(([key, response]) => [decodeURIComponent(key.split("/")[4] ?? ""), response.headers.get("cache-control")]);
  assert.deepEqual(ages.sort(), [
    ["app|Claude", "public, max-age=2592000"],
    ["app|Notion", "public, max-age=86400"],
    ["place|Kyoto", "public, max-age=2592000"],
  ]);
  const fetched = asked.length;
  assert.deepEqual(await resolveFinds(finds), first);
  assert.equal(asked.length, fetched);
  await resolveFinds(finds.slice(0, 1), []);
  assert.equal(asked.length, fetched + 1);
});

test("书按书名和作者在豆瓣对，要《三体》不给《三体Ⅱ》", async () => {
  web({
    douban: {
      "book:三体 刘慈欣": [
        { title: "三体Ⅱ", author_name: "刘慈欣", type: "b", pic: "https://img1.doubanio.com/view/subject/s/public/s3078482.jpg" },
        { title: "三体", author_name: "刘慈欣", type: "b", pic: "https://img3.doubanio.com/view/subject/s/public/s2768378.jpg" },
      ],
    },
  });
  const [asset] = await resolveFinds([{ find: "book", q: "三体 刘慈欣", name: "三体" }]);
  assert.equal(asset?.src, "covers/s2768378.jpg");
});

test("没写显示的名字时，「书名 作者」按空格拆开", async () => {
  web({ douban: { "book:三体 刘慈欣": [{ title: "三体", author_name: "刘慈欣", type: "b", pic: "https://img3.doubanio.com/view/subject/s/public/s2768378.jpg" }] } });
  const [asset] = await resolveFinds([{ find: "book", q: "三体 刘慈欣", name: "三体 刘慈欣" }]);
  assert.equal(asset?.src, "covers/s2768378.jpg");
  assert.equal(asset?.name, "三体 刘慈欣");
});

test("/media/ 只转发维基、Deezer 的图和谷歌的网站图标", async () => {
  globalThis.fetch = (async () => new Response("image", { headers: { "content-type": "image/png" } })) as typeof fetch;
  (globalThis as { caches?: unknown }).caches = { default: { match: async () => undefined, put: async () => undefined } };
  const ctx = { waitUntil: () => undefined } as unknown as ExecutionContext;
  const status = async (url: string) => (await mediaResponse(mediaPath(url).slice("media/".length), ctx)).status;
  assert.equal(await status("https://www.google.com/s2/favicons?domain=claude.ai&sz=256"), 200);
  assert.equal(await status("https://www.google.com/search?q=claude"), 403);
  assert.equal(await status("https://example.com/s2/favicons?domain=claude.ai"), 403);
});

test("之前卡上存的 800px 维基图：换成 thumb 上 960px 的去取，没有就用原图", async () => {
  const fetched: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    fetched.push(url);
    return url.includes("/960px-") ? new Response("too big", { status: 400 }) : new Response("image", { headers: { "content-type": "image/jpeg" } });
  }) as typeof fetch;
  (globalThis as { caches?: unknown }).caches = { default: { match: async () => undefined, put: async () => undefined } };
  const old = mediaPath("https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Kyoto.jpg/800px-Kyoto.jpg").slice("media/".length);
  const response = await mediaResponse(old, { waitUntil: () => undefined } as unknown as ExecutionContext);
  assert.equal(response.status, 200);
  assert.deepEqual(fetched, [
    "https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Kyoto.jpg/960px-Kyoto.jpg",
    "https://upload.wikimedia.org/wikipedia/commons/a/ab/Kyoto.jpg",
  ]);
});

test("网页配图的签名：签用 MEDIA_SIGNING_KEY，验签时上一把（没配就是以前的 ADMIN_TOKEN）也认，别的钥匙签的不转", async () => {
  globalThis.fetch = (async () => new Response("image", { headers: { "content-type": "image/jpeg" } })) as typeof fetch;
  (globalThis as { caches?: unknown }).caches = { default: { match: async () => undefined, put: async () => undefined } };
  const ctx = { waitUntil: () => undefined } as unknown as ExecutionContext;
  const url = "https://news.example.com/cover.jpg";
  const status = async (key: string) => (await mediaResponse(mediaPath(url).slice("media/".length), ctx, await signMedia(url, key))).status;
  try {
    useMediaKeys({ MEDIA_SIGNING_KEY: "media-key-2", ADMIN_TOKEN: "admin-token-1" });
    assert.deepEqual([await status("media-key-2"), await status("admin-token-1"), await status("someone-else")], [200, 200, 403]);

    // 再换一次钥匙：上一把配成 media-key-2，以前用口令签的就不认了。
    useMediaKeys({ MEDIA_SIGNING_KEY: "media-key-3", MEDIA_SIGNING_KEY_PREVIOUS: "media-key-2", ADMIN_TOKEN: "admin-token-1" });
    assert.deepEqual([await status("media-key-3"), await status("media-key-2"), await status("admin-token-1")], [200, 200, 403]);

    // 没配新钥匙：照旧用口令签、用口令验。
    useMediaKeys({ ADMIN_TOKEN: "admin-token-1" });
    assert.deepEqual([await status("admin-token-1"), await status("media-key-2")], [200, 403]);
  } finally {
    useMediaSecret(undefined);
  }
});

test("网页配图用 MEDIA_SIGNING_KEY 签，不再用 ADMIN_TOKEN", async () => {
  const page = "https://news.example.com/story";
  const image = "https://news.example.com/cover.jpg";
  globalThis.fetch = (async (input: string | URL | Request) => {
    const asked = String(input instanceof Request ? input.url : input);
    if (asked === page) return new Response(`<html><head><meta property="og:image" content="${image}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"></head></html>`, { headers: { "content-type": "text/html" } });
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  try {
    useMediaKeys({ MEDIA_SIGNING_KEY: "media-key-2", ADMIN_TOKEN: "admin-token-1" });
    const [asset] = await resolveFinds([{ find: "page", q: page, name: "一篇报道" }], []);
    assert.equal(asset?.src, `${mediaPath(image)}.${await signMedia(image, "media-key-2")}`);
  } finally {
    useMediaSecret(undefined);
  }
});

/** 一个网页：og 图、可选的 link 标签。别的地址交给 fallback（谷歌的网站图标、GitHub 的头像……）。 */
function pageWeb(pages: Record<string, string>, fallback: (url: URL) => Response = () => new Response("not found", { status: 404 })) {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const head = pages[url.href];
    if (head !== undefined) return new Response(`<html><head>${head}</head><body></body></html>`, { headers: { "content-type": "text/html" } });
    return fallback(url);
  }) as typeof fetch;
}

const OG = (image: string) => `<meta property="og:image" content="${image}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">`;

test("网页的图带上方的站点图标：网页写明的 apple-touch-icon 优先（签名转发），没写就问谷歌的网站图标，太小的不要", async () => {
  const touch = "https://news.example.com/story";
  const plain = "https://plain.example.com/story";
  const tiny = "https://tiny.example.com/story";
  pageWeb(
    {
      [touch]: `${OG("https://news.example.com/cover.jpg")}<link rel="icon" href="/favicon.ico"><link rel="apple-touch-icon" href="/apple-touch-icon.png">`,
      [plain]: OG("https://plain.example.com/cover.jpg"),
      [tiny]: `${OG("https://tiny.example.com/cover.jpg")}<link rel="shortcut icon" href="/favicon.jpg" type="image/x-icon">`,
    },
    (url) => {
      if (url.hostname === "www.google.com" && url.pathname === "/s2/favicons") {
        const width = { "plain.example.com": 180, "tiny.example.com": 32 }[url.searchParams.get("domain") ?? ""];
        return width ? new Response(png(width), { headers: { "content-type": "image/png" } }) : new Response("", { status: 404 });
      }
      return new Response("not found", { status: 404 });
    },
  );
  useMediaSecret("media-key");
  try {
    const assets = await resolveFinds([
      { find: "page", q: touch, name: "一篇" },
      { find: "page", q: plain, name: "两篇" },
      { find: "page", q: tiny, name: "三篇" },
    ]);
    const byPage = new Map(assets.map((asset) => [asset.key.slice("page|".length), asset]));
    const touchIcon = "https://news.example.com/apple-touch-icon.png";
    assert.equal(byPage.get(touch)?.icon, `${mediaPath(touchIcon)}.${await signMedia(touchIcon, "media-key")}`);
    assert.equal(byPage.get(plain)?.icon, favicon("plain.example.com"));
    // 只有 32px 的：不给 icon，封面照旧。
    assert.equal(byPage.get(tiny)?.icon, undefined);
    assert.ok(byPage.get(tiny)?.src.startsWith(mediaPath("https://tiny.example.com/cover.jpg")));
  } finally {
    useMediaSecret(undefined);
  }
});

test("开源项目写成「账号/仓库」的 org：用那个账号在 GitHub 上的头像当标志，维基不用问", async () => {
  const avatar = "https://avatars.githubusercontent.com/u/1234567?s=240&v=4";
  const asked: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    asked.push(url.hostname);
    if (url.href === "https://github.com/example-org/hermes-agent-orange-book") return new Response("<html></html>", { headers: { "content-type": "text/html" } });
    if (url.href === "https://github.com/example-org.png?size=240") {
      const response = new Response(png(240), { headers: { "content-type": "image/png" } });
      Object.defineProperty(response, "url", { value: avatar });
      return response;
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  const [asset] = await resolveFinds([{ find: "org", q: "example-org/hermes-agent-orange-book", name: "Hermes 橙皮书" }]);
  assert.equal(asset?.kind, "logo");
  assert.equal(asset?.src, mediaPath(avatar));
  assert.deepEqual(asked, ["github.com", "github.com"]);
  // 名字里本来就有斜杠的（AC/DC）：GitHub 上没这个仓库，不拿谁的头像，照旧去维基。
  asked.length = 0;
  assert.deepEqual(await resolveFinds([{ find: "org", q: "AC/DC", name: "AC/DC" }]), []);
  assert.equal(asked[0], "github.com");
  assert.ok(asked.slice(1).every((host) => host.endsWith("wikipedia.org")));
});

test("取不到图时日志里记每个来源卡在哪一步（短码，不写名字和网址），原话用 /admin/resolve 看", async (t) => {
  const warned: Record<string, unknown>[] = [];
  t.mock.method(console, "warn", (entry: Record<string, unknown>) => void warned.push(entry));
  web({ search: { "en:SenseNova": ["SenseTime"] }, wiki: { "en:SenseTime": { description: "Chinese artificial intelligence company", id: "Q1" } } });
  assert.deepEqual(await resolveFinds([{ find: "org", q: "SenseNova", name: "商汤日日新" }]), []);
  globalThis.fetch = (async () => {
    throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
  }) as typeof fetch;
  useMediaSecret("media-key");
  try {
    assert.deepEqual(await resolveFinds([{ find: "page", q: "https://nw.example.cn/a/b.html", name: "一篇" }]), []);
  } finally {
    useMediaSecret(undefined);
  }
  assert.deepEqual(
    warned.map((entry) => [entry.event, entry.find, entry.host, entry.tried]),
    [
      ["cards.asset_missing", "org", undefined, ["维基百科en:no_entry", "维基百科en:mismatch"]],
      ["cards.asset_missing", "page", "nw.example.cn", ["网页:timeout"]],
    ],
  );
  assert.ok(!JSON.stringify(warned).includes("SenseNova"));
});
