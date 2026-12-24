import { looksGeneric, type SlotCandidate, type SlotSpec } from "./slots.ts";
import { type PlayableMedia, type PlayableSubject, staleTitle, titleMatches } from "../../playable/rules.ts";
import { readPageText, searchSources, type WebAccess } from "../../../tools/web.ts";
import { fetchPageMeta, isAutoCard } from "../../../../platform/page-meta.ts";

/**
 * 照模板填一张卡之前，按模板的空位去找的素材：
 * - 能播的那一段：挑了能播的模板（4.1.2、5.1.2）才找；
 * - 原文正文：模板的字段照它填，正文里写着的图也进图格的候选，不只看一行标题（以前填模板的模型只拿到标题和网址，图表的数、要点都写不出来，只能降到字卡）；
 * - 挑了图表模板：按图上的空位搜一次那几个真数。数对不上材料的图表在 fill.ts 里降档（numbersGrounded），不编。
 */

/** 能播的那一段最多等多久。 */
const PLAYABLE_WAIT_MS = 15_000;
/** 读原文网页（图、分享图）最多等多久：慢的站（人人都是产品经理）要七八秒。 */
const PAGE_META_MS = 9000;
/** 原文正文给填模板的模型看多少字。 */
const SOURCE_CHARS = 3000;
/** 搜数时留前几条的摘录。 */
const NUMBER_RESULTS = 4;
/** 每个图格都一起找的真东西：写卡时点名的这几类有官方的图（产品图、App 截图、人像、地方的照片、作品封面）。 */
const OFFICIAL_FINDS = new Set(["product", "app", "org", "person", "place", "book", "film", "series", "game", "music", "podcast", "dish", "art"]);

export interface TemplateInputDeps {
  /** 查资料（记账、走缓存）。 */
  web: WebAccess;
  timezone: string;
  playable(key: string, subject: PlayableSubject, options?: { retry?: boolean }): Promise<PlayableMedia & { tried?: string[] }>;
}

export interface TemplateInputs {
  /** media：对得上的能播的东西；mismatch：搜到了视频但标题对不上时那段视频的标题（记在卡上排查用）。 */
  playable?: { media?: PlayableMedia; mismatch?: string; tried?: string[] };
  page: string;
  /**
   * 原文的图：网页正文里的（按先后）、分享图，加读正文的服务给的正文里写着的。读一次，每个图格都当候选
   */
  pageImages: { url: string; og: boolean }[];
  numbers: string;
  /** 原文没图时读了几篇别家的报道、从中拿到几张（排查用，记在卡的 templateTrail 上）。 */
  coverage?: { pages: number; images: number };
}

export async function templateInputs(deps: TemplateInputDeps, input: { key: string; play: PlayableSubject | undefined; url: string | undefined; numbersQuery: string | undefined; now: Date; retry?: boolean; topic?: string }): Promise<TemplateInputs> {
  const [playable, page, numbers, meta] = await Promise.all([
    input.play ? findPlayable(deps, input.key, input.play, !!input.retry, input.now) : Promise.resolve(undefined),
    input.url ? readPageText(deps.web, input.url, SOURCE_CHARS).then((found) => found?.content ?? "").catch(() => "") : Promise.resolve(""),
    input.numbersQuery ? searchNumbers(deps, input.numbersQuery, input.now) : Promise.resolve(""),
    input.url && !isAutoCard("", input.url) ? fetchPageMeta(input.url, PAGE_META_MS).catch(() => undefined) : Promise.resolve(undefined),
  ]);
  const body = [...(meta?.images ?? []), ...imagesIn(page)];
  const pageImages = [...new Set(body)].map((url) => ({ url, og: false }));
  if (meta?.image && !body.includes(meta.image.url)) pageImages.push({ url: meta.image.url, og: true });
  // 别家报道按卡的标题搜；有找视频的英文搜索词（产品名加版本号）也搜一次，那家自己的网站排在前面：
  // 原文常是转载，一手的发布说明页里才有截图。
  const topics = [input.topic, input.play?.q].filter((topic): topic is string => !!topic && !/^https?:/.test(topic));
  const owner = input.play?.kind === "video" ? input.play.by : undefined;
  const coverage = !pageImages.length && topics.length ? await coverageImages(deps, topics, input.url, input.now, owner) : undefined;
  if (coverage) pageImages.push(...coverage.images);
  return { ...(playable ? { playable } : {}), page, pageImages: pageImages.slice(0, 8), numbers, ...(coverage ? { coverage: { pages: coverage.pages, images: coverage.images.length } } : {}) };
}

/** 别家报道最多读几篇。 */
const COVERAGE_PAGES = 3;

/**
 * 原文自己没有图：
 * 拿这张卡的标题搜一次，读前几篇别家报道同一件事的文章，用它们正文里的图和分享图。讲的是同一件事，比图库照片对题。
 * 分比原文自己的图低（og 记成 true，按分享图的分算），像网站统一的那张照样扣分。
 */
async function coverageImages(deps: TemplateInputDeps, topics: string[], url: string | undefined, now: Date, owner?: string): Promise<{ pages: number; images: TemplateInputs["pageImages"] }> {
  const own = url ? new URL(url).hostname.replace(/^www\./, "") : undefined;
  const results = (await Promise.all(topics.map((topic) => searchSources(deps.web, topic, now, deps.timezone).catch(() => [])))).flat();
  const seen = new Set<string>();
  const ownerWords = (owner ?? "").toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
  const official = (link: string) => ownerWords.some((word) => new URL(link).hostname.includes(word));
  const pages = results
    .filter((result) => result.url !== url && new URL(result.url).hostname.replace(/^www\./, "") !== own && !isAutoCard("", result.url) && !seen.has(result.url) && seen.add(result.url))
    .sort((a, b) => Number(official(b.url)) - Number(official(a.url)))
    .slice(0, COVERAGE_PAGES);
  const metas = await Promise.all(pages.map((page) => fetchPageMeta(page.url, PAGE_META_MS).catch(() => undefined)));
  const images = metas.flatMap((meta) => [...(meta?.images ?? []).slice(0, 2), ...(meta?.image ? [meta.image.url] : [])]);
  return { pages: metas.filter(Boolean).length, images: [...new Set(images)].slice(0, 6).map((image) => ({ url: image, og: true })) };
}

/** 正文里的图：Markdown 的 ![](…)、裸写的图片网址。图标、头像、二维码这类小东西不要。最多六张。 */
export function imagesIn(text: string): string[] {
  const found = [...text.matchAll(/!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s)"'<>]+\.(?:jpe?g|png|webp)(?:\?[^\s)"'<>]*)?)/gi)].map((match) => (match[1] ?? match[2])!.replace(/^http:/, "https:"));
  return [...new Set(found)].filter((url) => !/icon|logo|avatar|qrcode|qr_code|emoji|sprite|1x1|pixel/i.test(url)).slice(0, 6);
}

/**
 * 能播的那一段：视频要标题对得上搜索词（titleMatches，网页搜索总会给点什么），播客、歌在目录里按名字对过了。
 * 最多等 15 秒，取不到就是没有，照写卡时挑的模板。
 */
async function findPlayable(deps: TemplateInputDeps, key: string, subject: PlayableSubject, retry: boolean, now: Date): Promise<TemplateInputs["playable"]> {
  const timeout = new Promise<undefined>((done) => setTimeout(() => done(undefined), PLAYABLE_WAIT_MS));
  const media = await Promise.race([deps.playable(key, subject, retry ? { retry } : undefined).catch(() => undefined), timeout]);
  if (!media) return undefined;
  const video = media.video && titleMatches(subject.q, media.video.title) && !staleTitle(subject.q, media.video.title, now) ? media.video : undefined;
  const audio = subject.kind !== "video" ? media.audio : undefined;
  return { ...(video || audio ? { media: { ...(video ? { video } : {}), ...(audio ? { audio } : {}) } } : {}), ...(media.video && !video ? { mismatch: media.video.title } : {}), ...(media.tried?.length ? { tried: media.tried } : {}) };
}

/** 画图表要的那几个真数：搜一次，前几条的摘录。 */
async function searchNumbers(deps: TemplateInputDeps, query: string, now: Date): Promise<string> {
  const results = await searchSources(deps.web, query, now, deps.timezone).catch(() => []);
  return results
    .slice(0, NUMBER_RESULTS)
    .map((result) => `- ${result.title}（${result.site}${result.date ? `，${result.date}` : ""}）：${result.excerpt}`)
    .join("\n");
}

/**
 * 每个图格都一起找的（slots.ts 的 mergeSpecs）：原文的图，加写卡时点名的真东西的官方图。模型在格子里只写了一组图库词、
 * 或者什么都没写，这些也在候选里一起打分。
 */
export function slotDefaults(finds: { find?: string; q?: string; name?: string }[] | undefined, url: string | undefined, images: TemplateInputs["pageImages"] = [], apps: string[] = []): SlotSpec | undefined {
  const named = (finds ?? []).filter((find): find is { find: string; q: string; name?: string } => typeof find.find === "string" && typeof find.q === "string" && OFFICIAL_FINDS.has(find.find));
  const official = named.slice(0, 2).map((find) => ({ find: find.find, q: find.q, ...(find.name ? { name: find.name } : {}) }));
  // 讲一个 App、一家公司的新功能、新版本时，官方的界面截图（苹果目录里那家的 App 截图，名字对上才取）比标志、比文字都能说明事
  //标志进不了照片格。
  const screens = [...new Set([...apps, ...named.filter((find) => find.find === "app" || find.find === "org").map((find) => find.q)])].slice(0, 2).map((q) => ({ find: "screen", q }));
  const also = [...official, ...screens];
  const host = url ? new URL(url).hostname.replace(/^www\./, "") : "page";
  // 分和 slots.ts 的 pageCandidates 一样：正文的图 2.6 起越往后越低，分享图 2.2，像网站统一的那张扣分。
  // 读到了就不再让每个图格各读一遍（page 不写）；没读到（被拦、超时）才让图格自己再试。
  const given: SlotCandidate[] = images.map((image, index) => ({ upstream: image.url, src: image.url, kind: "photo", from: host, prior: image.og ? 2.2 : 2.6 - index * 0.1, generic: looksGeneric(image.url), ...(image.og ? { busy: true } : {}) }));
  if (!url && !also.length && !given.length) return undefined;
  return { ...(url && !given.length ? { page: true } : {}), ...(also.length ? { also } : {}), ...(given.length ? { given } : {}) };
}
