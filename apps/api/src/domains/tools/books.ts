import type { CardBlock } from "@sofy/protocol";
import { likeness, sameCreator } from "../shelf/cards/titles.ts";
import { log } from "../../platform/log.ts";

/**
 * 书卡上的实在信息：模型只给书名、作者和推荐理由，封面、评分、页数由这里去豆瓣查，
 * 不让模型凭印象编。先用书名搜到条目，再取条目详情。查不到、超时就只留模型给的，卡片照样出。
 *
 * 豆瓣的封面图校验 Referer，App 直接拿会被拒（418），所以封面走自己的 /covers/ 转一道，见 coverResponse。
 */

export type BookItem = Extract<CardBlock, { type: "books" }>["items"][number];

export const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
/** 查一本书最多等多久：出卡不能被它拖住。 */
const TIMEOUT_MS = 3500;
/** 估读完的时间：中文书一页大约一分半。 */
const MINUTES_PER_PAGE = 1.5;

interface Suggestion {
  id: string;
  title: string;
  author_name?: string;
  type?: string;
}

interface DoubanBook {
  title: string;
  author?: string[];
  pages?: string[];
  pubdate?: string[];
  rating?: { value?: number; count?: number } | null;
  pic?: { large?: string; normal?: string };
  url?: string;
}

async function getJSON<T>(url: string, referer?: string): Promise<T> {
  const response = await fetch(url, {
    headers: { "user-agent": UA, ...(referer ? { referer } : {}) },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`${new URL(url).hostname} ${response.status}`);
  return (await response.json()) as T;
}

/**
 * 搜出来的几条里挑一条：书名最像的（cards/titles.ts，第几部对不上的不算：要《三体》不给《三体Ⅱ》），一样像的作者对得上的在前；
 * 都对不上就不要，免得贴错封面。
 */
function pickSuggestion(suggestions: Suggestion[], title: string, author?: string): Suggestion | undefined {
  let best: { suggestion: Suggestion; score: number } | undefined;
  for (const candidate of suggestions) {
    if (candidate.type !== undefined && candidate.type !== "b") continue;
    const tier = likeness(title, candidate.title);
    if (!tier) continue;
    const score = tier * 2 + (author && candidate.author_name && sameCreator(author, candidate.author_name) ? 1 : 0);
    if (!best || score > best.score) best = { suggestion: candidate, score };
  }
  return best?.suggestion;
}

/** 豆瓣封面地址 → 自己的转发路径，App 按后端地址拼出完整链接。 */
export function coverPath(url: string | undefined): string | undefined {
  const name = url && /\/view\/subject\/[lms]\/public\/(s\d+\.(?:jpg|webp))$/.exec(url)?.[1];
  return name ? `covers/${name}` : undefined;
}

/** 补全一本书。查不到就原样返回。 */
export async function enrichBook(book: BookItem): Promise<BookItem> {
  try {
    const query = book.author ? `${book.title} ${book.author}` : book.title;
    let suggestions = await getJSON<Suggestion[]>(`https://book.douban.com/j/subject_suggest?q=${encodeURIComponent(query)}`);
    // 带作者搜不到时（译名写法不一样）再只用书名搜一次。
    if (!pickSuggestion(suggestions, book.title, book.author) && book.author) {
      suggestions = await getJSON<Suggestion[]>(`https://book.douban.com/j/subject_suggest?q=${encodeURIComponent(book.title)}`);
    }
    const match = pickSuggestion(suggestions, book.title, book.author);
    if (!match || !/^\d+$/.test(match.id)) return book;
    const detail = await getJSON<DoubanBook>(`https://m.douban.com/rexxar/api/v2/book/${match.id}`, "https://m.douban.com/");
    const pages = Number.parseInt(detail.pages?.[0] ?? "", 10);
    const rating = detail.rating?.value;
    const cover = coverPath(detail.pic?.large ?? detail.pic?.normal);
    const author = book.author ?? detail.author?.[0];
    const year = detail.pubdate?.[0]?.slice(0, 4);
    return {
      ...book,
      ...(author ? { author } : {}),
      ...(cover ? { cover } : {}),
      ...(rating ? { rating } : {}),
      ...(rating && detail.rating?.count ? { ratingCount: detail.rating.count } : {}),
      ...(Number.isFinite(pages) && pages > 0 ? { pages, minutes: Math.round((pages * MINUTES_PER_PAGE) / 10) * 10 } : {}),
      ...(year && /^\d{4}$/.test(year) ? { year } : {}),
      url: `https://book.douban.com/subject/${match.id}/`,
    };
  } catch (error) {
    log.warn("books.lookup_failed", { nameChars: book.title.length }, error);
    return book;
  }
}

/** 卡片上所有的书一起查。 */
export async function enrichBookBlocks(blocks: CardBlock[] | undefined): Promise<CardBlock[] | undefined> {
  if (!blocks?.some((block) => block.type === "books")) return blocks;
  return Promise.all(blocks.map(async (block) => (block.type === "books" ? { ...block, items: await Promise.all(block.items.map(enrichBook)) } : block)));
}

/**
 * GET /covers/<文件名>：转发豆瓣的封面图，带上它要的 Referer。封面不会变，边缘缓存一年。
 * s 开头的是书的封面，p 开头的是电影海报（片的海报也从豆瓣取），两种图放在不同的地方、要不同的 Referer。
 */
export async function coverResponse(name: string, ctx: ExecutionContext): Promise<Response> {
  const cacheKey = new Request(`https://covers.sofy.internal/${name}`);
  const cache = caches.default;
  const cached = await cache.match(cacheKey);
  if (cached) return cached;
  const poster = name.startsWith("p");
  const path = poster ? `view/photo/l_ratio_poster/public/${name}` : `view/subject/l/public/${name}`;
  // 豆瓣的几台图片服务器放的是同一份图，一台连不上（偶尔会断开连接）就换一台。
  let upstream: Response | undefined;
  for (const host of ["img1", "img3"]) {
    upstream = await fetch(`https://${host}.doubanio.com/${path}`, {
      headers: { "user-agent": UA, referer: poster ? "https://movie.douban.com/" : "https://book.douban.com/" },
      signal: AbortSignal.timeout(8000),
    }).catch(() => undefined);
    if (upstream?.ok || upstream?.status === 404) break;
  }
  if (!upstream?.ok) return new Response("没有这张封面", { status: upstream?.status === 404 ? 404 : 502 });
  const response = new Response(upstream.body, {
    headers: {
      "content-type": upstream.headers.get("content-type") ?? "image/jpeg",
      "cache-control": "public, max-age=31536000, immutable",
    },
  });
  ctx.waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}
