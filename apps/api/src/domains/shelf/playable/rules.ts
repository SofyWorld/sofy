/**
 * 卡上能播的东西：视频、播客单集、歌的试听。
 * 只用不要钥匙、不要登录的公开来源：
 * - YouTube、B站：网页搜索拿到视频页的网址，取出视频号，只在官方的嵌入播放器里播。YouTube 再用官方 oEmbed 对一遍（标题、作者、能不能嵌）。
 * - 播客（小宇宙等）：苹果的播客目录找到节目的订阅源，读 RSS 拿每一集的音频；订阅源是小宇宙的，单集带着小宇宙的链接，点了打开小宇宙。
 * - Apple Music：iTunes 目录的 30 秒试听和封面，点了打开 Apple Music。整首播放、读歌单要用户自己在 App 里授权 MusicKit，不走后端。
 * 字段照卡片规格的 media.video、media.audio，多出来的几样（embed、openIn……）都是可选的。
 *
 * 这个文件只放纯函数：认网址、拼播放器地址、读 RSS。去哪取在 sources.ts，按事存在 store.ts。
 */

export interface VideoMedia {
  provider: "youtube" | "bilibili";
  /** YouTube 的 11 位视频号，B站的 BV 号。 */
  id: string;
  /** 视频页（点了在那家的 App 或网页里打开）。 */
  url: string;
  /** 官方嵌入播放器的地址：卡上只在这里面播。 */
  embed: string;
  title: string;
  /** 上传的人、频道、UP 主。 */
  by?: string;
  /** 秒。不要钥匙的路子拿不到时长，没有就不写。 */
  duration?: number;
  /** 封面，相对路径（media/…），App 按后端地址补全。 */
  poster?: string;
  /**
   * 服务器核实不了的 B 站视频（被风控，读不到视频信息，可能已经下架）：另外几条标题也对得上的 BV 号，按先后。
   * App 在手机上一条条试，第一条下架了就换下一条。
   */
  alternates?: string[];
}

export interface AudioMedia {
  provider: "podcast" | "apple_music";
  /** 直接能播的音频：播客是这一集的文件，Apple Music 是 30 秒试听。 */
  url: string;
  /** 这一集、这首歌的名字。 */
  title: string;
  /** 主播、歌手。 */
  by?: string;
  /** 节目名、专辑名。 */
  show?: string;
  /** url 能播多少秒：播客是整集，Apple Music 的试听是 30。 */
  duration?: number;
  /** 只是一段试听（Apple Music）：整首要在 Apple Music 里听。 */
  preview?: boolean;
  /** 整首多长（秒），试听时才有。 */
  fullDuration?: number;
  artwork?: string;
  /** 点「打开」去哪：小宇宙的这一集、苹果播客的节目页、Apple Music 的这首歌。 */
  openUrl?: string;
  openIn?: "xiaoyuzhou" | "apple_podcasts" | "apple_music";
  /** 这一集哪天发的（ISO 时间）。 */
  published?: string;
  /** Apple Music 的曲目号：以后 App 里用 MusicKit 播整首时用。 */
  id?: string;
}

/** 一件事取到的能播的东西。tracks：一张专辑、一份歌单里的几首（歌单卡用）。 */
export interface PlayableMedia {
  video?: VideoMedia;
  audio?: AudioMedia;
  tracks?: AudioMedia[];
  /** App 在手机上试过、已经删了或下架的视频号（B站服务器验不了，只有 App 知道）：以后找视频跳过这些。 */
  gone?: string[];
}

/**
 * 要取什么：一段视频（q 是要搜的话，也可以直接是视频网址）、一档播客（episode 是想听的那一集，不写就是最新一集）、
 * 一首歌、一张专辑。by 是作者、歌手，对名字用。
 */
export type PlayableSubject =
  /**
   * qEn：英文的搜索词（YouTube、英文的官方频道按它找）。cn：看的人在中国大陆，YouTube 打不开，只找 B 站
   */
  | { kind: "video"; q: string; site?: "youtube" | "bilibili"; by?: string; since?: string; qEn?: string; cn?: boolean }
  | { kind: "podcast"; q: string; episode?: string }
  | { kind: "song"; q: string; by?: string }
  | { kind: "album"; q: string; by?: string };

/** 从外面传进来的（管理口、以后挑样子那一步）读成 PlayableSubject，不对就是 undefined。 */
export function playableSubject(value: unknown): PlayableSubject | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { kind, q, site, episode, by } = value as Record<string, unknown>;
  if (typeof q !== "string" || !q.trim() || q.length > 300) return undefined;
  const text = (field: unknown) => (typeof field === "string" && field.trim() ? field.trim().slice(0, 200) : undefined);
  if (kind === "video") return { kind, q: q.trim(), ...(site === "youtube" || site === "bilibili" ? { site } : {}), ...(text(by) ? { by: text(by)! } : {}) };
  if (kind === "podcast") return { kind, q: q.trim(), ...(text(episode) ? { episode: text(episode)! } : {}) };
  if (kind === "song" || kind === "album") return { kind, q: q.trim(), ...(text(by) ? { by: text(by)! } : {}) };
  return undefined;
}

/** 同一件事换了要取的东西，就重新取：按这个比。 */
export function subjectKey(subject: PlayableSubject): string {
  const extra = subject.kind === "video" ? [subject.site, subject.by, subject.cn ? "cn" : ""].filter(Boolean).join("@") : subject.kind === "podcast" ? subject.episode : subject.by;
  return [subject.kind, subject.q.trim(), extra?.trim() ?? ""].join("|");
}

const YOUTUBE_ID = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/|youtube-nocookie\.com\/embed\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/;
const BILIBILI_ID = /(?:bilibili\.com\/video\/|b23\.tv\/|player\.bilibili\.com\/player\.html\?(?:.*&)?bvid=)(BV[0-9A-Za-z]{10})(?![0-9A-Za-z])/;

export function youtubeId(url: string): string | undefined {
  return YOUTUBE_ID.exec(url)?.[1];
}

export function bilibiliId(url: string): string | undefined {
  return BILIBILI_ID.exec(url)?.[1];
}

/** YouTube 官方的嵌入播放器，用不留 Cookie 的那个域名。 */
export function youtubeEmbed(id: string): string {
  return `https://www.youtube-nocookie.com/embed/${id}?playsinline=1&rel=0`;
}

export function youtubeWatch(id: string): string {
  return `https://www.youtube.com/watch?v=${id}`;
}

/** B站官方的外链播放器。不自动播，从头放。 */
export function bilibiliEmbed(bvid: string): string {
  return `https://player.bilibili.com/player.html?bvid=${bvid}&autoplay=0&high_quality=1&danmaku=0`;
}

export function bilibiliPage(bvid: string): string {
  return `https://www.bilibili.com/video/${bvid}/`;
}

/** 搜索结果、网页标题里网站自己加的尾巴：「…_哔哩哔哩_bilibili」「… - YouTube」。 */
export function cleanVideoTitle(title: string): string {
  // 网站名不一定在最后：搜索结果常写成「标题_哔哩哔哩_bilibili - 标题」，从网站名那里截掉后面的。
  const site = title.search(/[_\s-]*哔哩哔哩[_\s]*(?:\(゜-゜\)つロ\s*干杯~)?[-_\s]*bilibili/i);
  let text = (site > 0 ? title.slice(0, site) : title).replace(/\s*[-|–]\s*YouTube\s*$/i, "").trim();
  // 「标题 - 标题」这种重复了一遍的留一份。
  const halves = text.split(/\s+[-|–]\s+/);
  if (halves.length === 2 && halves[0]!.trim() === halves[1]!.trim()) text = halves[0]!.trim();
  return text;
}

/** B站封面地址后面跟着的缩放参数（@100w_100h_1c.png）去掉，换成 https。 */
export function bilibiliCover(url: string): string | undefined {
  const clean = url.replace(/^\/\//, "https://").replace(/^http:/, "https:").replace(/@[^/]*$/, "");
  return /^https:\/\/i\d\.hdslb\.com\//.test(clean) ? clean : undefined;
}

/** RSS 里的时长：「3723」「62:03」「01:02:03」都有。读不懂就不写。 */
export function parseDuration(text: string | undefined): number | undefined {
  const value = text?.trim();
  if (!value) return undefined;
  if (/^\d+(?:\.\d+)?$/.test(value)) return Math.round(Number(value)) || undefined;
  const parts = value.split(":").map(Number);
  if (parts.length < 2 || parts.length > 3 || parts.some((part) => !Number.isFinite(part))) return undefined;
  return parts.reduce((total, part) => total * 60 + part, 0) || undefined;
}

/** RSS 里的一集。 */
export interface FeedEpisode {
  title: string;
  audio: string;
  link?: string;
  published?: string;
  duration?: number;
  image?: string;
}

/** 订阅源前面最多读几集：最新的在前，想听的那一集多半在这里面。 */
const MAX_EPISODES = 60;

/** 读 RSS：每一集的名字、音频、链接、日期、时长、单集封面。没有音频的不要。 */
export function parseFeed(xml: string): FeedEpisode[] {
  const episodes: FeedEpisode[] = [];
  for (const match of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const item = match[1] ?? "";
    const audio = attribute(item, "enclosure", "url");
    const title = tagText(item, "title");
    if (!audio || !title || !/^https?:\/\//i.test(audio)) continue;
    const link = tagText(item, "link");
    const date = tagText(item, "pubDate");
    const published = date && !Number.isNaN(Date.parse(date)) ? new Date(date).toISOString() : undefined;
    const duration = parseDuration(tagText(item, "itunes:duration"));
    const image = attribute(item, "itunes:image", "href");
    episodes.push({
      title,
      audio: audio.replace(/^http:/i, "https:"),
      ...(link && /^https?:\/\//i.test(link) ? { link } : {}),
      ...(published ? { published } : {}),
      ...(duration ? { duration } : {}),
      ...(image && /^https?:\/\//i.test(image) ? { image } : {}),
    });
    if (episodes.length >= MAX_EPISODES) break;
  }
  return episodes;
}

/** 想听的那一集：名字里含着他说的话的那一集（最新的在前）；没说是哪一集，或者对不上，就是最新一集。 */
export function pickEpisode(episodes: FeedEpisode[], hint: string | undefined): { episode: FeedEpisode; matched: boolean } | undefined {
  const want = hint ? squash(hint) : "";
  if (want) {
    const hit = episodes.find((episode) => squash(episode.title).includes(want));
    if (hit) return { episode: hit, matched: true };
    // 「第 120 期」「EP120」：只认期数。
    const number = /(\d{1,4})/.exec(hint ?? "")?.[1];
    const byNumber = number ? episodes.find((episode) => new RegExp(`(?:^|\\D)0*${number}(?:\\D|$)`).test(episode.title)) : undefined;
    if (byNumber) return { episode: byNumber, matched: true };
  }
  const latest = [...episodes].sort((a, b) => (b.published ?? "").localeCompare(a.published ?? ""))[0];
  return latest && { episode: latest, matched: false };
}

/** 小宇宙的单集页：订阅源是小宇宙托管的，每一集的 link 就是它（后面带着 ?utm_source=rss，去掉）。 */
export function xiaoyuzhouEpisode(link: string | undefined): string | undefined {
  return link ? /^https:\/\/www\.xiaoyuzhoufm\.com\/episode\/[0-9a-f]{24}(?![0-9a-z])/i.exec(link)?.[0] : undefined;
}

/**
 * B站视频页头里的分享信息：标题和封面。删了、下架了的视频页还在，电脑版的标题是「视频去哪了呢？」，手机版干脆没有标题，都当作没有；
 * 没封面的视频给的是一张透明图，也当作没有。
 */
export function readBilibiliPage(html: string): { title: string; cover?: string } | undefined {
  const meta = (property: string) => {
    const tag = new RegExp(`<meta\\b[^>]*property=["']${property}["'][^>]*>`, "i").exec(html)?.[0];
    const content = tag && /\bcontent=("([^"]*)"|'([^']*)')/i.exec(tag);
    return content ? decodeEntities(content[2] ?? content[3] ?? "").trim() : undefined;
  };
  const title = cleanVideoTitle(meta("og:title") ?? "");
  if (!title || /^视频去哪了呢/.test(title)) return undefined;
  const image = meta("og:image");
  const cover = image && !/transparent\.png/.test(image) ? bilibiliCover(image) : undefined;
  return { title, ...(cover ? { cover } : {}) };
}

/** 同名的翻唱、现场、伴奏、混音太多：他没说要这种，原版排前面。 */
export function versionPenalty(title: string | undefined, wanted: string): number {
  const marks = /\b(remix|live|instrumental|karaoke|cover|acoustic|sped up|slowed|remaster(?:ed)?|edit|version)\b|伴奏|现场|現場|翻唱|纯音乐|純音樂|混音/gi;
  const asked = new Set((wanted.match(marks) ?? []).map((mark) => mark.toLowerCase()));
  return (title?.match(marks) ?? []).filter((mark) => !asked.has(mark.toLowerCase())).length;
}

/** 苹果目录的图：地址里的尺寸改大就是大图。 */
export function appleArtwork(url: string | undefined, size = "1200x1200bb"): string | undefined {
  return url?.replace(/\/\d+x\d+(bb)?\.(jpg|png)$/, `/${size}.jpg`);
}

/** 苹果目录给的链接后面带着 uo=4（它自己记来源用），去掉。 */
export function cleanAppleLink(url: string | undefined): string | undefined {
  return url?.replace(/[?&]uo=\d+$/, "").replace(/\?uo=\d+&/, "?");
}

function squash(text: string): string {
  return text.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
}

function tagText(xml: string, tag: string): string | undefined {
  const escaped = tag.replace(":", "\\:");
  const match = new RegExp(`<${escaped}\\b[^>]*>([\\s\\S]*?)</${escaped}>`, "i").exec(xml);
  if (!match) return undefined;
  const text = decodeEntities((match[1] ?? "").replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1")).trim();
  return text || undefined;
}

function attribute(xml: string, tag: string, name: string): string | undefined {
  const escaped = tag.replace(":", "\\:");
  const element = new RegExp(`<${escaped}\\b[^>]*>`, "i").exec(xml)?.[0];
  const value = element && new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(element);
  const raw = value ? (value[2] ?? value[3]) : undefined;
  return raw ? decodeEntities(raw).trim() : undefined;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/**
 * 搜出来的那一段和要找的是不是一回事：搜索词里的实词（字母数字的词、汉字两两一组）够多在标题里。
 * 网页搜索总会给点什么，「混元 Hy4 发布」搜出一段别家模型的评测就不能放上去（每张卡都去找视频以后加的）。
 */
export function titleMatches(q: string, title: string): boolean {
  return termsMatch(q, title);
}

/**
 * 官方频道里的一条视频是不是讲这件事：频道已经是那家的了，名字不必再对（中文的卡、英文的频道），
 * 搜索词里带数字的词（版本号、型号）都要在标题里；没有这种词的再照 titleMatches 对。
 */
export function channelTitleMatches(q: string, title: string, by = ""): boolean {
  const text = title.toLowerCase().replace(/\s+/g, "");
  const words = q.toLowerCase().match(/[a-z0-9][a-z0-9.+-]*/g) ?? [];
  const numbered = words.filter((word) => /\d/.test(word) && !/^20\d\d$/.test(word));
  if (numbered.length) return numbered.every((word) => text.includes(word));
  // 没有版本号：频道名以外、三个字母以上的实词（agent、copilot）对上一个就算；英文频道对中文的卡，汉字对不上是常事。
  const owner = by.toLowerCase();
  const topic = words.filter((word) => word.length >= 3 && !/\d/.test(word) && !owner.includes(word));
  return topic.length ? topic.some((word) => text.includes(word)) : titleMatches(q, title);
}

/** 搜索词里有没有能拿来对官方频道视频标题的词：带数字的（版本号）、频道名以外三个字母以上的英文词。 */
export function channelHasTopic(q: string, by = ""): boolean {
  const owner = by.toLowerCase();
  return (q.toLowerCase().match(/[a-z0-9][a-z0-9.+-]*/g) ?? []).some((word) => (/\d/.test(word) && !/^20\d\d$/.test(word)) || (word.length >= 3 && !owner.includes(word)));
}

/** YouTube 频道订阅源（feeds/videos.xml）里的视频：编号、标题、发布时间。 */
export function parseChannelFeed(xml: string): { id: string; title: string; published?: string }[] {
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].flatMap((match) => {
    const entry = match[1]!;
    const id = /<yt:videoId>([A-Za-z0-9_-]{11})<\/yt:videoId>/.exec(entry)?.[1];
    const title = /<title>([\s\S]*?)<\/title>/.exec(entry)?.[1]?.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
    const published = /<published>([^<]+)<\/published>/.exec(entry)?.[1];
    return id && title ? [{ id, title, ...(published ? { published } : {}) }] : [];
  });
}

/**
 * 标题里写着一个精确到月的日子（「9 月 8 日」「2025.10」「2025-」），离现在超过 45 天，搜索词里又没写日子：这是旧的日报、旧的直播回放，
 * 不是这件事眼下的那段。只写年份的不算（老歌、老演讲常带年份）。
 */
export function staleTitle(q: string, title: string, now: Date): boolean {
  const dated = /\d{4}\s*[年.\-/]\s*\d{1,2}|\d{1,2}\s*月\s*\d{1,2}\s*[日号]/;
  if (dated.test(q)) return false;
  const year = now.getUTCFullYear();
  const found: Date[] = [];
  for (const match of title.matchAll(/(20\d\d)\s*[年.\-/]\s*(\d{1,2})(?:\s*[月.\-/]\s*(\d{1,2}))?/g)) {
    const month = Number(match[2]);
    if (month >= 1 && month <= 12) found.push(new Date(Date.UTC(Number(match[1]), month - 1, Number(match[3] ?? 28) || 28)));
  }
  for (const match of title.matchAll(/(?<![\d.])(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/g)) {
    const month = Number(match[1]);
    const day = Number(match[2]);
    if (month < 1 || month > 12 || day < 1 || day > 31) continue;
    const thisYear = new Date(Date.UTC(year, month - 1, day));
    // 没写年份：按今年算，算出来在以后就是去年的。
    found.push(thisYear.getTime() > now.getTime() + 86_400_000 ? new Date(Date.UTC(year - 1, month - 1, day)) : thisYear);
  }
  return found.length > 0 && found.every((date) => now.getTime() - date.getTime() > 45 * 86_400_000);
}

function termsMatch(q: string, title: string): boolean {
  const text = title.toLowerCase().replace(/\s+/g, "");
  const words = (q.toLowerCase().match(/[a-z0-9][a-z0-9.+-]*/g) ?? []).filter((word) => word.length >= 2 && !/^20\d\d$/.test(word));
  const han = (q.match(/\p{Script=Han}+/gu) ?? []).flatMap((run) => (run.length < 2 ? [] : [...run].slice(0, -1).map((char, index) => char + run[index + 1])));
  const terms = [...new Set([...words, ...han])];
  if (!terms.length) return false;
  // 名字（字母数字的词）比汉字组更能说明是不是这件事：有名字时至少一个名字要对上；带数字的（版本号、型号：1.145、Hy4、GPT-5）
  // 一个都不能少。
  if (words.length && !words.some((word) => text.includes(word))) return false;
  if (words.some((word) => /\d/.test(word) && !text.includes(word))) return false;
  // 名字对上了，汉字组对上三分之一就算（「DeepSeek 开源 Agent 底座」对「DeepSeek开源智能体框架」）；没有名字的要对上一半。
  return terms.filter((term) => text.includes(term)).length / terms.length >= (words.length ? 0.34 : 0.5);
}
