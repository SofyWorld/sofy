import { coverPath, UA as BROWSER_UA } from "../../tools/books.ts";
import type { Asset } from "./resolve-core.ts";
import { Lookup } from "./lookup.ts";
import { mediaPath } from "./media.ts";

/** 按类找图的来源：豆瓣、苹果目录、Deezer、Bangumi、Open Library、MusicBrainz 封面库（从 resolve.ts 拆出来）。 */

/** 豆瓣读书的搜索提示：书名、作者、封面。中文书最全；只要封面，一次请求就够（书卡要的页数、评分在 tools/books.ts 另查）。 */
export async function doubanBook(look: Lookup): Promise<Asset | undefined> {
  type Hit = { title?: string; pic?: string; author_name?: string; year?: string; type?: string };
  for (const term of look.terms("q")) {
    const hits = await look.json<Hit[]>("豆瓣读书", `https://book.douban.com/j/subject_suggest?q=${encodeURIComponent(term)}`, { "user-agent": BROWSER_UA });
    if (!Array.isArray(hits)) return undefined;
    const books = hits.filter((hit) => hit.type === undefined || hit.type === "b");
    const hit = look.best("豆瓣读书", books.map((item) => ({ item, titles: [item.title], by: item.author_name })));
    const cover = coverPath(hit?.pic);
    if (hit && cover) return look.found("豆瓣读书", [hit.title, hit.author_name].filter(Boolean).join(" / "), { kind: "cover", src: cover, ratio: 0.7, from: "豆瓣" });
  }
  return undefined;
}

/** 豆瓣电影的搜索提示：片名、原名、年份、海报。中文片名最全，外国片也能按原名对上。 */
export async function doubanFilm(look: Lookup): Promise<Asset | undefined> {
  type Hit = { title?: string; sub_title?: string; year?: string; img?: string; type?: string };
  for (const term of look.terms("title")) {
    const hits = await look.json<Hit[]>("豆瓣电影", `https://movie.douban.com/j/subject_suggest?q=${encodeURIComponent(term)}`, {
      "user-agent": BROWSER_UA,
      referer: "https://movie.douban.com/",
    });
    if (!Array.isArray(hits)) return undefined;
    const films = hits.filter((hit) => hit.type === undefined || hit.type === "movie" || hit.type === "tv");
    const hit = look.best("豆瓣电影", films.map((item) => ({ item, titles: [item.title, item.sub_title] })));
    // 搜索提示里是海报的小图，换成大图走自己的 /covers/（豆瓣的图要带 Referer）。没有海报（默认图）的不要。
    const poster = hit?.img && /\/(p\d+\.(?:jpg|webp))$/.exec(hit.img)?.[1];
    if (hit && poster) return look.found("豆瓣电影", `${hit.title}${hit.year ? `（${hit.year}）` : ""}`, { kind: "cover", src: `covers/${poster}`, ratio: 0.675, from: "豆瓣" });
  }
  return undefined;
}

type AppleEntity = "ebook" | "movie" | "song" | "software" | "tvSeason" | "podcast";

const APPLE_LOOK: Record<AppleEntity, { kind: Asset["kind"]; ratio: number; size: string }> = {
  ebook: { kind: "cover", ratio: 0.7, size: "1000x1000bb" },
  movie: { kind: "cover", ratio: 0.675, size: "1000x1000bb" },
  // 封面要 1200 的（600 的铺满卡在三倍屏上发虚）；目录里原图没这么大时给的是原图。
  song: { kind: "art", ratio: 1, size: "1200x1200bb" },
  software: { kind: "icon", ratio: 1, size: "600x600bb" },
  tvSeason: { kind: "cover", ratio: 1, size: "1200x1200bb" },
  podcast: { kind: "art", ratio: 1, size: "1200x1200bb" },
};

/** 苹果的目录（iTunes Search），按区依次搜；一个区出错（限流、超时）就换下一个区。 */
export async function apple(look: Lookup, entity: AppleEntity, countries: string[]): Promise<Asset | undefined> {
  type Hit = { trackName?: string; collectionName?: string; artistName?: string; sellerName?: string; artworkUrl100?: string; artworkUrl512?: string; trackViewUrl?: string; collectionViewUrl?: string; feedUrl?: string };
  const { kind, ratio, size } = APPLE_LOOK[entity];
  for (const country of countries) {
    const source = `苹果目录${country}区`;
    for (const term of look.terms("q")) {
      const data = await look.json<{ results?: Hit[] }>(source, `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=${entity}&limit=10&country=${country}`);
      if (!data) break;
      // 播客的名字常带一截外文副标题（「随机波动StochasticVolatility」），包含着他说的名字也算。
      const hit = look.best(source, (data.results ?? []).map((item) => ({ item, titles: [item.trackName, item.collectionName], by: item.artistName ?? item.sellerName })), { loose: entity === "podcast" });
      const art = hit?.artworkUrl512 ?? hit?.artworkUrl100;
      // 目录给的是 100px 的图，地址里的尺寸改大就是大图（bb 是按原比例缩进这个框，海报不会被裁成方的）。
      if (hit && art) {
        const found = look.found(source, [hit.trackName ?? hit.collectionName, hit.artistName].filter(Boolean).join(" / "), { kind, src: art.replace(/\/\d+x\d+(bb)?\.(jpg|png)$/, `/${size}.jpg`), ratio, from: "Apple 目录" });
        const link = hit.collectionViewUrl ?? hit.trackViewUrl;
        return { ...found, ...(link ? { link } : {}), ...(entity === "podcast" && hit.feedUrl ? { feed: hit.feedUrl } : {}) };
      }
    }
  }
  return undefined;
}

/** Deezer 的曲库：苹果目录取不到时用。同名的翻唱、伴奏太多，只在知道是谁唱的、而且对得上时才用。 */
export async function deezer(look: Lookup): Promise<Asset | undefined> {
  if (!look.by) {
    look.note("Deezer", "不知道是谁唱的，不按名字硬配");
    return undefined;
  }
  type Track = { title?: string; artist?: { name?: string }; album?: { title?: string; cover_xl?: string } };
  const data = await look.json<{ data?: Track[]; error?: { message?: string } }>("Deezer", `https://api.deezer.com/search?q=${encodeURIComponent(look.q)}&limit=10`);
  if (!data) return undefined;
  if (data.error) {
    look.note("Deezer", `出错：${data.error.message ?? "没说原因"}`);
    return undefined;
  }
  const hit = look.best("Deezer", (data.data ?? []).map((item) => ({ item, titles: [item.title, item.album?.title], by: item.artist?.name })), { needBy: true });
  const cover = hit?.album?.cover_xl;
  return hit && cover ? look.found("Deezer", [hit.album?.title, hit.artist?.name].filter(Boolean).join(" / "), { kind: "art", src: mediaPath(cover), ratio: 1, from: "Deezer" }) : undefined;
}

/** Bangumi 番组计划的搜索：动画（2）、游戏（4）的中文名、原名和封面。图在国内能打开，走 /media/ 是为了统一缓存。 */
export async function bangumi(look: Lookup, type: 2 | 4): Promise<Asset | undefined> {
  type Hit = { name?: string; name_cn?: string; images?: { large?: string; common?: string } | null };
  for (const term of look.terms("title")) {
    const data = await look.json<{ list?: Hit[] }>("Bangumi", `https://api.bgm.tv/search/subject/${encodeURIComponent(term)}?type=${type}&responseGroup=small&max_results=10`);
    if (!data) return undefined;
    const hit = look.best("Bangumi", (data.list ?? []).map((item) => ({ item, titles: [item.name_cn, item.name] })));
    const cover = hit?.images?.large ?? hit?.images?.common;
    if (hit && cover) return look.found("Bangumi", [hit.name_cn, hit.name].filter(Boolean).join(" / "), { kind: "cover", src: mediaPath(cover.replace(/^http:/, "https:")), ratio: type === 4 ? 0.75 : 0.7, from: "Bangumi" });
  }
  return undefined;
}

/** Open Library：外文书的封面（中文书豆瓣全）。按书名和作者搜，有封面编号才算。 */
export async function openLibrary(look: Lookup): Promise<Asset | undefined> {
  if (look.script !== "latin") return undefined;
  type Doc = { title?: string; author_name?: string[]; cover_i?: number };
  const query = new URLSearchParams({ title: look.title, limit: "10", fields: "title,author_name,cover_i" });
  if (look.by) query.set("author", look.by);
  const data = await look.json<{ docs?: Doc[] }>("Open Library", `https://openlibrary.org/search.json?${query}`);
  if (!data) return undefined;
  const hit = look.best("Open Library", (data.docs ?? []).filter((doc) => doc.cover_i).map((item) => ({ item, titles: [item.title], by: item.author_name?.[0] })));
  return hit?.cover_i ? look.found("Open Library", [hit.title, hit.author_name?.[0]].filter(Boolean).join(" / "), { kind: "cover", src: mediaPath(`https://covers.openlibrary.org/b/id/${hit.cover_i}-L.jpg`), ratio: 0.66, from: "Open Library" }) : undefined;
}

/** MusicBrainz 的专辑加 Cover Art Archive 的封面：苹果目录和 Deezer 都没有时用。同名的太多，知道是谁的才配。 */
export async function coverArt(look: Lookup): Promise<Asset | undefined> {
  if (!look.by) {
    look.note("MusicBrainz", "不知道是谁的，不按名字硬配");
    return undefined;
  }
  type Group = { id?: string; title?: string; "artist-credit"?: { name?: string }[] };
  const quoted = (text: string) => `"${text.replace(/["\\]/g, " ")}"`;
  const query = `releasegroup:${quoted(look.title)} AND artist:${quoted(look.by)}`;
  const data = await look.json<{ "release-groups"?: Group[] }>("MusicBrainz", `https://musicbrainz.org/ws/2/release-group/?query=${encodeURIComponent(query)}&fmt=json&limit=8`);
  if (!data) return undefined;
  const hit = look.best("MusicBrainz", (data["release-groups"] ?? []).map((item) => ({ item, titles: [item.title], by: item["artist-credit"]?.[0]?.name })), { needBy: true });
  return hit?.id ? look.found("MusicBrainz", [hit.title, hit["artist-credit"]?.[0]?.name].filter(Boolean).join(" / "), { kind: "art", src: mediaPath(`https://coverartarchive.org/release-group/${hit.id}/front-500`), ratio: 1, from: "Cover Art Archive" }) : undefined;
}
