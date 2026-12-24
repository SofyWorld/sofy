import { likeness, sameCreator } from "../shelf/cards/titles.ts";
import { enrichBook } from "./books.ts";
import { defineTool, functionTool, ToolInputError } from "./kit.ts";

/**
 * 书影音资料库：作品的实在信息从公开的资料库查，不靠模型凭印象说，也不花一次联网搜索。
 * 番剧、游戏、漫画、日剧：Bangumi 番组计划（中文条目，放送表一集一集都有）；书：中文书豆瓣，外文书 Open Library；
 * 专辑：MusicBrainz。都是免费公开的接口，只把作品名发出去。查不到就照实说，Sofy 再决定要不要上网搜。
 */

const SOFY_UA = "Sofy/1.0 (https://example.com; hello@example.com)";
const TIMEOUT_MS = 5000;
/** 一集一集的放送表最多列几集：看下一集哪天出够了。 */
const EPISODES_SHOWN = 4;
const SUMMARY_CHARS = 160;

export const TITLE_KINDS = ["anime", "game", "manga", "drama", "book", "album"] as const;
type TitleKind = (typeof TITLE_KINDS)[number];

/** Bangumi 的条目类型：1 书（漫画、轻小说），2 动画，4 游戏，6 三次元（日剧、特摄）。 */
const BANGUMI_TYPE: Partial<Record<TitleKind, number>> = { manga: 1, anime: 2, game: 4, drama: 6 };

interface LookUpTitleInput {
  title: string;
  kind: TitleKind;
  by: string | undefined;
}

export const lookUpTitleTool = defineTool<LookUpTitleInput>({
  name: "look_up_title",
  runsOn: "server",
  definition: () =>
    functionTool(
      "look_up_title",
      "查一部作品的实在信息：番剧和日剧哪天开播、一共几集、下一集哪天更新，游戏哪年出、什么平台，书和专辑的作者、年份、评分、简介。说到作品的这些事实（尤其是更新时间、评分、集数）先用它查，不凭印象说；它查不到的再 search_web。只查一部，名字写原名或通行的中文名。",
      {
        type: "object",
        properties: {
          title: { type: "string", description: "作品名，比如「葬送的芙莉莲」「艾尔登法环」「OK Computer」。" },
          kind: { type: "string", enum: [...TITLE_KINDS], description: "anime 动画番剧；game 游戏；manga 漫画、轻小说；drama 日剧、特摄；book 书；album 专辑。电影和国产剧、美剧不在这里，用 search_web。" },
          by: { type: "string", description: "可选：作者、歌手、开发商，同名的作品多时用来对。" },
        },
        required: ["title", "kind"],
        additionalProperties: false,
      },
    ),
  parse: (args) => {
    const title = typeof args.title === "string" ? args.title.trim() : "";
    if (!title) throw new ToolInputError("title 不能是空的");
    const kind = args.kind;
    if (typeof kind !== "string" || !(TITLE_KINDS as readonly string[]).includes(kind)) throw new ToolInputError(`kind 要是 ${TITLE_KINDS.join("、")} 之一`);
    const by = typeof args.by === "string" && args.by.trim() ? args.by.trim() : undefined;
    return { title, kind: kind as TitleKind, by };
  },
  async run(input, { now }) {
    try {
      const found = BANGUMI_TYPE[input.kind] ? await bangumi(input, now) : input.kind === "book" ? await book(input) : await album(input);
      return found ?? `没查到「${input.title}」。名字换个写法（原名、通行的中文名）再查一次，还查不到就用 search_web，别凭印象说。`;
    } catch (error) {
      return `资料库这会儿没连上（${error instanceof Error ? error.message : String(error)}），要用的话 search_web 查。`;
    }
  },
});

async function getJSON<T>(url: string, init: RequestInit = {}): Promise<T | undefined> {
  const response = await fetch(url, {
    ...init,
    headers: { "user-agent": SOFY_UA, accept: "application/json", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`${new URL(url).hostname} ${response.status}`);
  return (await response.json()) as T;
}

/** 搜出来的几条里挑名字最像的（第几部对不上的不要），一样像的作者对得上的在前；都对不上就不要。 */
function pick<T>(candidates: { item: T; titles: (string | undefined)[]; by?: string | undefined }[], title: string, by: string | undefined): T | undefined {
  let best: { item: T; score: number } | undefined;
  for (const candidate of candidates) {
    const tier = Math.max(0, ...candidate.titles.filter((name): name is string => Boolean(name)).map((name) => likeness(title, name)));
    if (!tier) continue;
    const score = tier * 2 + (by && candidate.by && sameCreator(by, candidate.by) ? 1 : 0);
    if (!best || score > best.score) best = { item: candidate.item, score };
  }
  return best?.item;
}

const shorten = (text: string | undefined) => {
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  return clean.length > SUMMARY_CHARS ? `${clean.slice(0, SUMMARY_CHARS)}…` : clean;
};

// MARK: Bangumi

interface BangumiSubject {
  id: number;
  name?: string;
  name_cn?: string;
  date?: string;
  platform?: string;
  summary?: string;
  eps?: number;
  total_episodes?: number;
  volumes?: number;
  rating?: { score?: number; rank?: number; total?: number };
  tags?: { name?: string }[];
  infobox?: { key?: string; value?: unknown }[];
}

interface BangumiEpisode {
  sort?: number;
  name?: string;
  name_cn?: string;
  airdate?: string;
}

const INFO_KEYS = ["放送星期", "播放电视台", "动画制作", "原作", "导演", "开发", "发行", "平台", "作者", "出版社", "游戏类型"];

function infoValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map((item) => (item && typeof item === "object" && "v" in item ? String((item as { v: unknown }).v) : "")).filter(Boolean).slice(0, 4).join("、");
  return "";
}

async function bangumi(input: LookUpTitleInput, now: Date): Promise<string | undefined> {
  const type = BANGUMI_TYPE[input.kind]!;
  const search = await getJSON<{ data?: BangumiSubject[] }>("https://api.bgm.tv/v0/search/subjects?limit=8", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ keyword: input.title, filter: { type: [type], nsfw: false } }),
  });
  const hits = search?.data ?? [];
  const hit = pick(hits.map((item) => ({ item, titles: [item.name_cn, item.name] })), input.title, input.by);
  if (!hit) return undefined;
  const lines = [`Bangumi 上的「${hit.name_cn || hit.name}」${hit.name_cn && hit.name && hit.name !== hit.name_cn ? `（${hit.name}）` : ""}，https://bgm.tv/subject/${hit.id}`];
  const facts: string[] = [];
  if (hit.platform) facts.push(hit.platform);
  if (hit.date) facts.push(`${input.kind === "game" ? "发售" : input.kind === "manga" ? "出版" : "开播"} ${hit.date}`);
  const episodes = hit.total_episodes || hit.eps;
  if (episodes) facts.push(`共 ${episodes} 集`);
  if (hit.volumes) facts.push(`${hit.volumes} 卷`);
  if (hit.rating?.score) facts.push(`评分 ${hit.rating.score}${hit.rating.total ? `（${hit.rating.total} 人）` : ""}${hit.rating.rank ? `，排第 ${hit.rating.rank}` : ""}`);
  lines.push(facts.join("，"));
  const info = (hit.infobox ?? []).filter((entry) => entry.key && INFO_KEYS.includes(entry.key)).map((entry) => `${entry.key}：${infoValue(entry.value)}`).filter((line) => !line.endsWith("："));
  if (info.length) lines.push(info.join("；"));
  const tags = (hit.tags ?? []).map((tag) => tag.name).filter(Boolean).slice(0, 6);
  if (tags.length) lines.push(`标签：${tags.join("、")}`);
  if (hit.summary) lines.push(`简介：${shorten(hit.summary)}`);
  if (input.kind === "anime" || input.kind === "drama") {
    const schedule = await airing(hit.id, now);
    if (schedule) lines.push(schedule);
  }
  return lines.filter(Boolean).join("\n");
}

/** 放送表：已经播到第几集、接下来几集哪天出。播完了、没登记放送日的不写。 */
async function airing(subjectId: number, now: Date): Promise<string | undefined> {
  const list = await getJSON<{ data?: BangumiEpisode[] }>(`https://api.bgm.tv/v0/episodes?subject_id=${subjectId}&type=0&limit=100`).catch(() => undefined);
  const episodes = (list?.data ?? []).filter((episode) => episode.airdate && /^\d{4}-\d{2}-\d{2}$/.test(episode.airdate));
  if (!episodes.length) return undefined;
  const today = now.toISOString().slice(0, 10);
  const aired = episodes.filter((episode) => episode.airdate! <= today);
  const coming = episodes.filter((episode) => episode.airdate! > today).slice(0, EPISODES_SHOWN);
  if (!coming.length) return aired.length ? `已经播完，最后一集 ${aired.at(-1)!.airdate}。` : undefined;
  const last = aired.at(-1);
  const next = coming.map((episode) => `第 ${episode.sort} 集 ${episode.airdate}${episode.name_cn || episode.name ? `「${episode.name_cn || episode.name}」` : ""}`).join("；");
  return `${last ? `已经播到第 ${last.sort} 集（${last.airdate}）。` : "还没开播。"}接下来：${next}。日期是日本的首播日，国内平台可能晚一点。`;
}

// MARK: 书

interface OpenLibraryDoc {
  key?: string;
  title?: string;
  author_name?: string[];
  first_publish_year?: number;
  number_of_pages_median?: number;
  subject?: string[];
  ratings_average?: number;
  ratings_count?: number;
}

async function book(input: LookUpTitleInput): Promise<string | undefined> {
  // 名字里有汉字、假名的先查豆瓣：中文书和日文书的译本在那里最全。
  if (/[\u3040-\u30ff\u3400-\u9fff]/.test(input.title)) {
    const douban = await enrichBook({ title: input.title, ...(input.by ? { author: input.by } : {}) } as Parameters<typeof enrichBook>[0]);
    if (douban.url) {
      const facts = [douban.author, douban.year ? `${douban.year} 年出版` : "", douban.pages ? `${douban.pages} 页` : "", douban.rating ? `豆瓣 ${douban.rating}${douban.ratingCount ? `（${douban.ratingCount} 人评）` : ""}` : ""].filter(Boolean);
      return `豆瓣读书上的《${douban.title}》，${douban.url}\n${facts.join("，")}`;
    }
  }
  const query = new URLSearchParams({ title: input.title, limit: "8", fields: "key,title,author_name,first_publish_year,number_of_pages_median,subject,ratings_average,ratings_count" });
  if (input.by) query.set("author", input.by);
  const search = await getJSON<{ docs?: OpenLibraryDoc[] }>(`https://openlibrary.org/search.json?${query}`);
  const hit = pick((search?.docs ?? []).map((item) => ({ item, titles: [item.title], by: item.author_name?.[0] })), input.title, input.by);
  if (!hit) return undefined;
  const facts = [hit.author_name?.slice(0, 2).join("、"), hit.first_publish_year ? `${hit.first_publish_year} 年首次出版` : "", hit.number_of_pages_median ? `约 ${hit.number_of_pages_median} 页` : "", hit.ratings_average && hit.ratings_count ? `Open Library 评分 ${hit.ratings_average.toFixed(1)}（${hit.ratings_count} 人）` : ""].filter(Boolean);
  const subjects = (hit.subject ?? []).slice(0, 6);
  return [`Open Library 上的《${hit.title}》，https://openlibrary.org${hit.key ?? ""}`, facts.join("，"), subjects.length ? `主题：${subjects.join("、")}` : ""].filter(Boolean).join("\n");
}

// MARK: 专辑

interface ReleaseGroup {
  id?: string;
  title?: string;
  "first-release-date"?: string;
  "primary-type"?: string;
  "secondary-types"?: string[];
  "artist-credit"?: { name?: string }[];
  tags?: { name?: string; count?: number }[];
}

/** MusicBrainz 要求带联系方式的 User-Agent，每秒最多一次；查一张专辑只问一次。 */
async function album(input: LookUpTitleInput): Promise<string | undefined> {
  const quoted = (text: string) => `"${text.replace(/["\\]/g, " ")}"`;
  const query = `releasegroup:${quoted(input.title)}${input.by ? ` AND artist:${quoted(input.by)}` : ""}`;
  const search = await getJSON<{ "release-groups"?: ReleaseGroup[] }>(`https://musicbrainz.org/ws/2/release-group/?query=${encodeURIComponent(query)}&fmt=json&limit=8`);
  const groups = search?.["release-groups"] ?? [];
  const hit = pick(groups.map((item) => ({ item, titles: [item.title], by: item["artist-credit"]?.[0]?.name })), input.title, input.by);
  if (!hit) return undefined;
  const artist = (hit["artist-credit"] ?? []).map((credit) => credit.name).filter(Boolean).join("、");
  const type = [hit["primary-type"], ...(hit["secondary-types"] ?? [])].filter(Boolean).join(" / ");
  const tags = (hit.tags ?? []).sort((a, b) => (b.count ?? 0) - (a.count ?? 0)).map((tag) => tag.name).filter(Boolean).slice(0, 5);
  const facts = [artist, type, hit["first-release-date"] ? `${hit["first-release-date"]} 发行` : ""].filter(Boolean);
  return [`MusicBrainz 上的《${hit.title}》，https://musicbrainz.org/release-group/${hit.id}`, facts.join("，"), tags.length ? `风格：${tags.join("、")}` : ""].filter(Boolean).join("\n");
}
