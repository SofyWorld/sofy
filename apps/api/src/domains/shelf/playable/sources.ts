import { UA as BROWSER_UA } from "../../tools/books.ts";
import { Lookup } from "../cards/lookup.ts";
import { mediaPath, youtubePoster } from "../cards/media.ts";
import { type Script, scriptOf } from "../cards/resolve-core.ts";
import {
  type AudioMedia,
  type PlayableMedia,
  type PlayableSubject,
  type VideoMedia,
  appleArtwork,
  bilibiliCover,
  bilibiliEmbed,
  bilibiliId,
  bilibiliPage,
  cleanAppleLink,
  cleanVideoTitle,
  parseFeed,
  pickEpisode,
  readBilibiliPage,
  channelHasTopic,
  channelTitleMatches,
  parseChannelFeed,
  staleTitle,
  titleMatches,
  versionPenalty,
  xiaoyuzhouEpisode,
  youtubeEmbed,
  youtubeId,
  youtubeWatch,
} from "./rules.ts";

/** 去哪取能播的东西（规矩见 rules.ts 开头）。都是后台取，等得起（patient）。 */

/** 网页搜索：Sofy 平时查资料用的那个（tools/web.ts 的 searchSources），只要标题和网址。 */
export type WebSearch = (query: string) => Promise<{ title: string; url: string; date?: string }[]>;

/** 一个视频网站最多试几条搜出来的结果。 */
const VIDEO_TRIES = 5;
/** 订阅源最多读多少字节：小宇宙的源把几百集的节目介绍都放在里面，最新的几十集在最前面。 */
const FEED_BYTES = 3_000_000;
/** B站视频页读前面多少字节：分享信息在头里。 */
const PAGE_BYTES = 200_000;
/** 一张专辑最多带几首。 */
const MAX_TRACKS = 12;

export async function fetchPlayable(subject: PlayableSubject, search: WebSearch, now: Date = new Date()): Promise<{ media: PlayableMedia; reasons: string[] }> {
  const look = new Lookup({ find: subject.kind, q: subject.kind === "song" || subject.kind === "album" ? [subject.q, subject.by].filter(Boolean).join(" ") : subject.q, name: subject.q }, undefined, { patient: true });
  const media: PlayableMedia = {};
  if (subject.kind === "video") {
    const video = await findVideo(look, subject, search, now);
    if (video) media.video = video;
  } else if (subject.kind === "podcast") {
    const audio = await podcastEpisode(look, subject.episode);
    if (audio) media.audio = audio;
  } else if (subject.kind === "song") {
    const audio = await appleSong(look);
    if (audio) media.audio = audio;
  } else {
    const tracks = await appleAlbum(look);
    if (tracks.length) {
      media.tracks = tracks;
      media.audio = tracks[0];
    }
  }
  return { media, reasons: look.reasons };
}

/** 中文、日文先找 B站，别的先找 YouTube（YouTube 在国内打不开）。说了哪家就只找那一家。 */
async function findVideo(look: Lookup, subject: Extract<PlayableSubject, { kind: "video" }>, search: WebSearch, now: Date): Promise<VideoMedia | undefined> {
  const { q, site, by, since, qEn, cn } = subject;
  // 中国大陆的人不给 YouTube，只找 B 站。
  const order: ("youtube" | "bilibili")[] = cn ? ["bilibili"] : site ? [site] : look.script === "han" || look.script === "kana" ? ["bilibili", "youtube"] : ["youtube", "bilibili"];
  // 卡上的视频要有封面（4.1.2 封面铺满整张卡）：B站的视频页从 Worker 去读常被拦，读不到封面就再找下一家，都没有封面才用没封面的那条。
  let coverless: VideoMedia | undefined;
  for (const provider of order) {
    const video = provider === "youtube" ? await youtubeVideo(look, qEn ?? q, search, now, by, since) : await bilibiliVideo(look, q, search, now, since);
    if (video?.poster) return video;
    coverless ??= video;
  }
  return coverless;
}

/** 搜出来的视频页：q 本身就是视频网址时不用搜。 */
async function candidates(look: Lookup, q: string, site: string, idOf: (url: string) => string | undefined, search: WebSearch, now: Date, since?: string): Promise<{ id: string; title: string }[]> {
  const direct = idOf(q);
  if (direct) return [{ id: direct, title: "" }];
  // 先按网站搜；搜索不认 site: 的写法、搜出来没有视频页，再带上网站的名字搜一遍。
  for (const query of [`${q} site:${site}`, `${q} ${SITE_WORDS[site] ?? site}`]) {
    let results: { title: string; url: string; date?: string }[];
    try {
      results = await search(query);
    } catch (error) {
      look.note(site, `搜索出错：${error instanceof Error ? error.message : String(error)}`, "search_error");
      return [];
    }
    const seen = new Set<string>();
    // 早于这件事的视频（事前的预告、上一期的晚报）排到后面：搜索结果写着发布日期、又早于 since 的（混元那张挑了发布前一周的「AI晚报｜Hy4 预告」）。
    const before = (result: { date?: string }) => !!since && !!result.date && Date.parse(result.date) < Date.parse(since);
    results = [...results.filter((result) => !before(result)), ...results.filter(before)];
    const found = results.flatMap((result) => {
      const id = idOf(result.url);
      if (!id || seen.has(id)) return [];
      // 搜出来的标题对不上要找的就不试（网页搜索总会给点什么：搜「混元 Hy4 发布」给一段别家模型的评测）。往下几条里常有对得上的。
      if (result.title && !videoFits(q, cleanVideoTitle(result.title), now)) return [];
      seen.add(id);
      return [{ id, title: cleanVideoTitle(result.title) }];
    });
    if (found.length) return found.slice(0, VIDEO_TRIES);
    look.note(site, results.length ? "搜到的不是视频页" : "没搜到", "not_found");
  }
  return [];
}

/** 视频标题对得上要找的：名字和话题对上（titleMatches），也不是标题里写着旧日子的那种（staleTitle）。 */
function videoFits(q: string, title: string, now: Date): boolean {
  return titleMatches(q, title) && !staleTitle(q, title, now);
}

const SITE_WORDS: Record<string, string> = { "bilibili.com": "B站 视频", "youtube.com": "YouTube" };

/**
 * YouTube：先看这件事的官方频道（by：发这段视频的公司、产品），再用网页搜索找。官方 oEmbed 给标题和频道；
 * 不许嵌入、删了、私密的，oEmbed 回 401、404，换下一条。
 */
async function youtubeVideo(look: Lookup, q: string, search: WebSearch, now: Date, by?: string, since?: string): Promise<VideoMedia | undefined> {
  type OEmbed = { title?: string; author_name?: string };
  const official = by && !youtubeId(q) ? await channelVideos(look, q, by, now) : [];
  const searched = official.length ? [] : await candidates(look, q, "youtube.com", youtubeId, search, now, since);
  for (const { id, title } of [...official, ...searched]) {
    const info = await look.json<OEmbed>("YouTube", `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(youtubeWatch(id))}`);
    if (!info) continue;
    const shown = info.title ?? title;
    const fits = official.some((video) => video.id === id) ? !staleTitle(q, shown, now) : videoFits(q, shown, now);
    if (!youtubeId(q) && info.title && !fits) {
      look.note("YouTube", `${id} 标题对不上`, "mismatch");
      continue;
    }
    look.note("YouTube", "取到了", "found");
    return {
      provider: "youtube",
      id,
      url: youtubeWatch(id),
      embed: youtubeEmbed(id),
      title: info.title?.trim() || title || q,
      ...(info.author_name ? { by: info.author_name } : {}),
      poster: mediaPath((await youtubePoster(look, id)).url),
    };
  }
  return undefined;
}

/** 频道里最新的视频最多看几条。 */
const CHANNEL_TRIES = 15;

/**
 * 官方频道里讲这件事的视频（网页搜索几乎搜不到 YouTube 的视频页）：维基数据登记的 YouTube 频道（P2397），
 * 读 YouTube 公开的频道订阅源，挑标题对得上的、45 天以内的。都是公开的，不要钥匙。
 */
async function channelVideos(look: Lookup, q: string, by: string, now: Date): Promise<{ id: string; title: string }[]> {
  type Search = { search?: { id?: string; label?: string }[] };
  type Claims = { claims?: { P2397?: { mainsnak?: { datavalue?: { value?: unknown } } }[] } };
  const language = scriptOf(by) === "han" ? "zh" : scriptOf(by) === "kana" ? "ja" : scriptOf(by) === "hangul" ? "ko" : "en";
  const found = await look.json<Search>("维基数据", `https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&type=item&limit=3&language=${language}&uselang=${language}&search=${encodeURIComponent(by)}`);
  for (const entity of (found?.search ?? []).slice(0, 3)) {
    if (!entity.id) continue;
    const claims = await look.json<Claims>("维基数据", `https://www.wikidata.org/w/api.php?action=wbgetclaims&format=json&entity=${entity.id}&property=P2397`);
    const channel = claims?.claims?.P2397?.map((claim) => claim.mainsnak?.datavalue?.value).find((value): value is string => typeof value === "string" && /^UC[A-Za-z0-9_-]{22}$/.test(value));
    if (!channel) continue;
    const response = await look.get("YouTube 频道", `https://www.youtube.com/feeds/videos.xml?channel_id=${channel}`);
    if (!response) return [];
    const recent = parseChannelFeed(await readCapped(response, PAGE_BYTES))
      .slice(0, CHANNEL_TRIES)
      .filter((video) => !video.published || now.getTime() - Date.parse(video.published) <= 45 * 86_400_000);
    // 版本号对上的排前面；版本号对不上的，对上一个频道名以外的英文实词也算（发布视频的标题常不写版本号）。
    const numbered = (q.toLowerCase().match(/[a-z0-9][a-z0-9.+-]*/g) ?? []).filter((word) => /\d/.test(word) && !/^20\d\d$/.test(word));
    const exact = recent.filter((video) => numbered.length > 0 && numbered.every((word) => video.title.toLowerCase().replace(/\s+/g, "").includes(word)));
    let fresh = [...exact, ...recent.filter((video) => !exact.includes(video) && channelTitleMatches(q.replace(/[a-z]*\d[\w.+-]*/gi, " "), video.title, by))];
    // 搜索词是中文、没有能对英文标题的词：
    // 官方频道两周内的最新一条多半就是讲这次的，拿它。
    if (!fresh.length && !channelHasTopic(q, by)) fresh = recent.filter((video) => video.published && now.getTime() - Date.parse(video.published) <= 14 * 86_400_000).slice(0, 1);
    look.note("YouTube 频道", fresh.length ? `找到 ${fresh.length} 条` : "频道里没有对得上的", fresh.length ? "channel" : "channel_none");
    return fresh.slice(0, VIDEO_TRIES).map(({ id, title }) => ({ id, title }));
  }
  look.note("YouTube 频道", "维基数据没登记频道", "no_channel");
  return [];
}

/**
 * B站：先问 B 站公开的视频信息接口（不要钥匙、不要登录：标题、封面、时长），问不到再读视频页头里的分享信息。
 * 视频页从 Worker 去读常被拦，读不到封面的视频卡出不来。只在官方的外链播放器里播。
 * 删了的跳过；标题和要找的对不上的跳过（搜索结果的标题有时和视频真标题不一样）。
 */
async function bilibiliVideo(look: Lookup, q: string, search: WebSearch, now: Date, since?: string): Promise<VideoMedia | undefined> {
  type View = { code?: number; data?: { title?: string; pic?: string; duration?: number; owner?: { name?: string } } };
  let coverless: VideoMedia | undefined;
  const unchecked: string[] = [];
  for (const { id, title } of await candidates(look, q, "bilibili.com", bilibiliId, search, now, since)) {
    const info = await look.json<View>("B站", `https://api.bilibili.com/x/web-interface/view?bvid=${id}`);
    const viewed = info?.code === 0 && info.data?.title ? { title: info.data.title, cover: info.data.pic ? bilibiliCover(info.data.pic) : undefined, duration: info.data.duration, by: info.data.owner?.name } : undefined;
    const read = viewed ?? (await bilibiliPageInfo(look, id));
    const page = read ?? (info?.code !== undefined && info.code !== 0 ? undefined : { title });
    if (!page) {
      look.note("B站", `${id} 删了或下架了`, "gone");
      continue;
    }
    const name = page.title || title;
    if (!name || (!bilibiliId(q) && !videoFits(q, cleanVideoTitle(name), now))) {
      look.note("B站", `${id} 标题对不上`, "mismatch");
      continue;
    }
    const extra = page as { duration?: number; by?: string };
    const video: VideoMedia = { provider: "bilibili", id, url: bilibiliPage(id), embed: bilibiliEmbed(id), title: cleanVideoTitle(name), ...(extra.by ? { by: extra.by } : {}), ...(extra.duration ? { duration: extra.duration } : {}), ...(page.cover ? { poster: mediaPath(page.cover) } : {}) };
    if (!page.cover) {
      look.note("B站", `${id} 没读到封面`, "no_cover");
      // 读到了视频信息（没删）的排在只凭搜索结果标题的前面；只凭搜索结果的都留着做备选，App 一条条试。
      if (read && (!coverless || unchecked.includes(coverless.id))) coverless = video;
      else coverless ??= video;
      if (!read) unchecked.push(id);
      continue;
    }
    look.note("B站", "取到了", "found");
    return video;
  }
  if (!coverless) return undefined;
  const alternates = unchecked.filter((id) => id !== coverless!.id).slice(0, 3);
  return alternates.length ? { ...coverless, alternates } : coverless;
}

/** B站视频页头里的分享信息（标题、封面）。读不到页是 undefined。 */
async function bilibiliPageInfo(look: Lookup, id: string): Promise<{ title: string; cover?: string } | undefined> {
  const response = await look.get("B站", bilibiliPage(id), { "user-agent": BROWSER_UA, accept: "text/html" });
  return response ? readBilibiliPage(await readCapped(response, PAGE_BYTES)) : undefined;
}

/** 按文字先查哪几个区：中文播客在国区、台区，中文歌在港区（国区没有音乐）。 */
const PODCAST_REGIONS: Record<Script, string[]> = { han: ["cn", "tw"], kana: ["jp"], hangul: ["kr"], latin: ["us"] };
const MUSIC_REGIONS: Record<Script, string[]> = { han: ["hk", "tw", "jp"], kana: ["jp"], hangul: ["kr"], latin: ["us"] };

/** 播客：苹果的播客目录找到节目和它的订阅源，读 RSS 拿这一集的音频。小宇宙托管的节目，单集带小宇宙的链接。 */
async function podcastEpisode(look: Lookup, hint: string | undefined): Promise<AudioMedia | undefined> {
  type Show = { collectionName?: string; artistName?: string; feedUrl?: string; artworkUrl600?: string; artworkUrl100?: string; collectionViewUrl?: string };
  for (const country of PODCAST_REGIONS[look.script]) {
    const source = `苹果播客${country}区`;
    const data = await look.json<{ results?: Show[] }>(source, `https://itunes.apple.com/search?term=${encodeURIComponent(look.q)}&entity=podcast&limit=10&country=${country}`);
    if (!data) continue;
    // 播客的名字常带一截外文副标题（「随机波动StochasticVolatility」），包含着他说的名字也算。
    const show = look.best(source, (data.results ?? []).filter((item) => item.feedUrl).map((item) => ({ item, titles: [item.collectionName], by: item.artistName })), { loose: true });
    if (!show?.feedUrl) continue;
    const response = await look.get("订阅源", show.feedUrl);
    if (!response) return undefined;
    const picked = pickEpisode(parseFeed(await readCapped(response, FEED_BYTES)), hint);
    if (!picked) {
      look.note("订阅源", "里面没有带音频的单集", "no_episode");
      return undefined;
    }
    if (hint && !picked.matched) look.note("订阅源", "没对上那一集，给最新一集", "latest_instead");
    const { episode } = picked;
    const xyz = xiaoyuzhouEpisode(episode.link);
    const showLink = cleanAppleLink(show.collectionViewUrl);
    const artwork = episode.image ?? appleArtwork(show.artworkUrl600 ?? show.artworkUrl100);
    look.note("订阅源", "取到了", "found");
    return {
      provider: "podcast",
      url: episode.audio,
      title: episode.title,
      ...(show.artistName ? { by: show.artistName } : {}),
      ...(show.collectionName ? { show: show.collectionName } : {}),
      ...(episode.duration ? { duration: episode.duration } : {}),
      ...(artwork ? { artwork } : {}),
      ...(xyz ? { openUrl: xyz, openIn: "xiaoyuzhou" as const } : showLink ? { openUrl: showLink, openIn: "apple_podcasts" as const } : {}),
      ...(episode.published ? { published: episode.published } : {}),
    };
  }
  return undefined;
}

type Track = { wrapperType?: string; kind?: string; trackId?: number; trackName?: string; artistName?: string; collectionName?: string; collectionId?: number; previewUrl?: string; artworkUrl100?: string; trackViewUrl?: string; collectionViewUrl?: string; trackTimeMillis?: number };

/** 一首歌：iTunes 目录里的 30 秒试听、封面和 Apple Music 的链接，不要登录。 */
async function appleSong(look: Lookup): Promise<AudioMedia | undefined> {
  for (const country of MUSIC_REGIONS[look.script]) {
    const source = `Apple Music ${country}区`;
    for (const term of look.terms("q")) {
      const data = await look.json<{ results?: Track[] }>(source, `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=10&country=${country}`);
      if (!data) break;
      // 一样像的按先后挑：原版放在翻唱、现场、混音前面。
      const tracks = (data.results ?? []).filter((item) => item.previewUrl).sort((a, b) => versionPenalty(a.trackName, look.q) - versionPenalty(b.trackName, look.q));
      const hit = look.best(source, tracks.map((item) => ({ item, titles: [item.trackName], by: item.artistName })));
      if (hit) {
        look.note(source, "取到了", "found");
        return trackAudio(hit);
      }
    }
  }
  return undefined;
}

/** 一张专辑：先在目录里找到专辑，再按专辑号列出里面每首的试听。 */
async function appleAlbum(look: Lookup): Promise<AudioMedia[]> {
  type Album = { collectionId?: number; collectionName?: string; artistName?: string };
  for (const country of MUSIC_REGIONS[look.script]) {
    const source = `Apple Music ${country}区`;
    const data = await look.json<{ results?: Album[] }>(source, `https://itunes.apple.com/search?term=${encodeURIComponent(look.q)}&entity=album&limit=10&country=${country}`);
    if (!data) continue;
    const album = look.best(source, (data.results ?? []).filter((item) => item.collectionId).map((item) => ({ item, titles: [item.collectionName], by: item.artistName })));
    if (!album?.collectionId) continue;
    const listing = await look.json<{ results?: Track[] }>(source, `https://itunes.apple.com/lookup?id=${album.collectionId}&entity=song&country=${country}`);
    const tracks = (listing?.results ?? []).filter((item) => item.wrapperType === "track" && item.previewUrl).slice(0, MAX_TRACKS).map(trackAudio);
    if (tracks.length) {
      look.note(source, `取到了 ${tracks.length} 首`, "found");
      return tracks;
    }
    look.note(source, "专辑里没有能试听的歌", "no_preview");
  }
  return [];
}

function trackAudio(track: Track): AudioMedia {
  const artwork = appleArtwork(track.artworkUrl100);
  const link = cleanAppleLink(track.trackViewUrl ?? track.collectionViewUrl);
  return {
    provider: "apple_music",
    url: track.previewUrl!,
    title: track.trackName ?? "",
    ...(track.artistName ? { by: track.artistName } : {}),
    ...(track.collectionName ? { show: track.collectionName } : {}),
    duration: 30,
    preview: true,
    ...(track.trackTimeMillis ? { fullDuration: Math.round(track.trackTimeMillis / 1000) } : {}),
    ...(artwork ? { artwork } : {}),
    ...(link ? { openUrl: link, openIn: "apple_music" as const } : {}),
    ...(track.trackId ? { id: String(track.trackId) } : {}),
  };
}

/** 读到 limit 字节就停，后面的不要（老的单集）。 */
async function readCapped(response: Response, limit: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  while (bytes < limit) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    text += decoder.decode(value, { stream: true });
  }
  void reader.cancel().catch(() => undefined);
  return text;
}

