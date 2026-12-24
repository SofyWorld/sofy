import type { Lang } from "@sofy/i18n/lang";
import type { FindInput } from "../edition/finds.ts";
import { fetchPageMeta, type PageMeta } from "../../platform/page-meta.ts";
import { monthWords, queryTerms, readableFor, scriptOfLang, type Script } from "../conversation/search-words.ts";
import { describeAge, formatLocalISO } from "../../platform/time.ts";
import type { FindLog } from "../edition/finds.ts";
import { defineTool, functionTool, noteLine, optionalText, text, TOOL_FAILED, ToolInputError, type ToolHost } from "./kit.ts";

/** 搜索、读网页的工具要的：通用的那些，加上记查到的东西（finds.ts，写卡时取出来）。 */
export interface WebToolHost extends ToolHost {
  readonly finds: FindLog;
  /** 回话里查资料走的那一份（记账，不走缓存：他问的是现在）。 */
  readonly web: WebAccess;
}
import { log } from "../../platform/log.ts";

/**
 * 查资料：DeepSeek 自己的 Search / Fetch API，和对话模型用同一个 key。
 * 中文结果好（搜书直接带豆瓣评分），一次 0.3 秒左右，每千次 0.75 美元，查不到不收钱。
 * 结果交还模型，由它挑着说、需要时出卡；不带图片。
 *
 * 时间：Search 没有按时间筛的参数，结果新旧混着、有的不带日期。
 * 所以每条都写上发布日期和离今天多久，开头写今天几号，最新的一条也旧了就明说，让模型以最新的为准、拿不准就说是哪天的。
 *
 * 速度：以前结果旧了让模型换个带年月的说法再搜，等于多一整轮模型（3 秒左右，首字拖到 10 秒以上）。
 * 现在搜索词没写年份时，这边同时多搜一遍带今天年月的，原来那遍旧了就换上新的，模型一轮就拿到新消息。
 * 交给模型的条数也从 8 条回到 6 条，新的优先：两次搜索的结果一起进上下文，太长会拖慢后面每一轮。
 *
 * 少扔东西：以前每条只给摘要的前 300 字，开头多半是标题和导航，
 * 和问题最相关的那句在接口给的 snippet 里或摘要后半段，模型看不到。现在先给 snippet，
 * 再从摘要里挑和搜索词最沾边的几行，每条 450 字左右、给 5 条，总量和以前差不多。带年月那遍按搜索词的文字写年月；
 * 他读不懂的文字（简体问题搜到的繁体页、东京活动搜到的德文页）往后放；来源名偶尔是一串十六进制，解开再给。
 */

const API = "https://api.deepseek.com/v1/tools";
/** 一次最多等多久：查资料不能把回话拖住。 */
const TIMEOUT_MS = 5000;
/** 读一个网页能等多久：抓一页常要 5 秒以上。只读这一页，等得起。 */
const PAGE_TIMEOUT_MS = 12_000;
/** 读网页时交给模型的正文上限。 */
const PAGE_CHARS = 4000;
/** 多要几条，给模型挑新的。 */
const SEARCH_COUNT = 10;
/** 交给模型几条。 */
const SHOWN_RESULTS = 5;
/** 每条交给模型多少字。 */
const EXCERPT_CHARS = 450;
/** 带日期的结果里最新的一条也比这旧，就提醒模型这些可能过时了。 */
const STALE_DAYS = 45;

interface SearchResult {
  title: string;
  url: string;
  summary?: string;
  snippet?: string;
  site_name?: string | null;
  /** 来源网站的小图标（DeepSeek 自己的图标服务）。 */
  site_icon?: string | null;
  /** 接口给的权威度，-1 到 4。 */
  authority?: string | number;
  date?: string | null;
  rerank_score?: number;
}

/** 一次真发出去的搜索或读网页（按次收钱）。query 是搜索词或网址。 */
export interface WebUse {
  path: "search" | "fetch";
  query: string;
  /** 搜到几条（读网页是 null）；没回来（超时、断了）也是 null。 */
  results: number | null;
  ms: number;
}

/** 存着的查资料结果（web-cache.ts）：按请求本身存，过期不用。 */
export interface WebCache {
  get(key: string, now: Date): string | undefined;
  put(key: string, value: string, until: Date, now: Date): void;
}

/**
 * 查资料要的东西：key 在 env 里；每次真发出去的请求都在这里记一笔（spent），一处记全，不靠每个调用的地方自己记
 * （以前只有后台盯事和写详情报告记了，找视频、找配图、读原文、回话里的搜索都没记，账上少了一半）。
 * 给了 cache 的，同样的请求几小时内直接用存着的，不再花钱。
 */
export interface WebAccess {
  readonly env: Env;
  spent(use: WebUse): void;
  readonly cache?: WebCache;
  /** 发出去之前问一声（和 llm.ts 的 Meter.held 一样）：交回原因就不查。存着的结果不花钱，照样给。 */
  held?(): string | undefined;
}

/** 存着的搜索结果用多久：重套、重写一轮验收的间隔都在这之内，盯着的比分、行情两小时也不算太旧。 */
const SEARCH_CACHE_MS = 2 * 3_600_000;
/** 存着的网页正文用多久：一篇文章半天里不会变。 */
const FETCH_CACHE_MS = 12 * 3_600_000;
/** 存网页正文时最多存多少字：用到的最多 6000 字。 */
const CACHED_PAGE_CHARS = 8000;

export function cacheKey(path: "search" | "fetch", body: Record<string, unknown>): string {
  return `${path} ${JSON.stringify(body)}`;
}

async function call<T>(web: WebAccess, path: "search" | "fetch", body: Record<string, unknown>, timeout = TIMEOUT_MS): Promise<T> {
  const key = web.env.DEEPSEEK_API_KEY;
  if (!key) throw new Error("DEEPSEEK_API_KEY 没有配置");
  const now = new Date();
  const cached = web.cache?.get(cacheKey(path, body), now);
  if (cached !== undefined) return JSON.parse(cached) as T;
  const held = web.held?.();
  if (held) throw new Error(`${path} held: ${held}`);
  const query = String(body.query ?? body.url ?? "");
  const started = Date.now();
  let response: Response;
  try {
    response = await fetch(`${API}/${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
  } catch (error) {
    // 发出去了没等到回（超时、断了）：服务商那边可能照样收钱，往高估，记一笔。
    spend(web, { path, query, results: null, ms: Date.now() - started });
    throw error;
  }
  // 回了错（4xx、5xx）不收钱，不记。
  if (!response.ok) throw new Error(`${path} ${response.status}`);
  const parsed = (await response.json()) as T;
  const results = path === "search" ? ((parsed as { results?: unknown[] }).results?.length ?? 0) : null;
  spend(web, { path, query, results, ms: Date.now() - started });
  if (web.cache) remember(web.cache, path, body, parsed, results, now);
  return parsed;
}

function spend(web: WebAccess, use: WebUse): void {
  try {
    web.spent(use);
  } catch (error) {
    log.error("web.spend_failed", { path: use.path }, error);
  }
}

/** 有东西的才存：没搜到、读到一个空壳的多半是这会儿的问题，下次照样去查。 */
function remember(cache: WebCache, path: "search" | "fetch", body: Record<string, unknown>, parsed: unknown, results: number | null, now: Date): void {
  const page = parsed as { title?: string; content?: string };
  if (path === "search" ? !results : (page.content ?? "").trim().length < 300) return;
  const value = path === "fetch" ? { ...page, content: (page.content ?? "").slice(0, CACHED_PAGE_CHARS) } : parsed;
  try {
    cache.put(cacheKey(path, body), JSON.stringify(value), new Date(now.getTime() + (path === "search" ? SEARCH_CACHE_MS : FETCH_CACHE_MS)), now);
  } catch (error) {
    log.error("web.cache_failed", { path }, error);
  }
}

/** 一条结果的出处和新旧：「百度百科，2026-07-01，4 个月前」；没日期写「日期不明」。 */
function describeSource(result: SearchResult, now: Date, timezone: string): string {
  const published = result.date ? new Date(result.date) : null;
  const when = published && !Number.isNaN(published.getTime())
    ? `${formatLocalISO(published, timezone).slice(0, 10)}，${describeAge(published, now, timezone)}`
    : "日期不明";
  return [siteName(result), when].filter(Boolean).join("，");
}

/** 来源名：有时是 UTF-8 的十六进制（「57696b697065646961」= Wikipedia），解开；没有就用网址的域名。 */
export function siteName(result: Pick<SearchResult, "site_name" | "url">): string {
  const name = result.site_name?.trim() ?? "";
  if (name.length >= 6 && /^(?:[0-9a-f]{2})+$/i.test(name)) {
    try {
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(Uint8Array.from(name.match(/../g)!.map((pair) => parseInt(pair, 16))));
    } catch {
      // 不是编码过的名字，原样用。
    }
  }
  if (name) return name;
  try {
    return new URL(result.url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** 一条搜索结果记成查到的东西（finds.ts）。 */
function findOf(result: SearchResult, excerpt: string, timezone: string): FindInput {
  const published = result.date ? new Date(result.date) : null;
  const date = published && !Number.isNaN(published.getTime()) ? formatLocalISO(published, timezone).slice(0, 10) : undefined;
  const source = siteName(result);
  return {
    name: result.title,
    url: result.url,
    ...(source ? { source } : {}),
    ...(result.site_icon ? { icon: result.site_icon } : {}),
    ...(date ? { date } : {}),
    ...(excerpt ? { excerpt } : {}),
  };
}

/** 摘要里一行 markdown 去掉标题符号、图片和链接的壳，留下字。 */
function plainLine(line: string): string {
  return line
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * 一条结果交给模型的那段字：先放接口挑好的 snippet（围着搜索词截的），再从摘要里挑最沾边的几行补满，按原文顺序。
 * 摘要的标题行、「...」这种空行不要。都不沾边就按顺序给摘要开头。
 */
export function excerptOf(result: Pick<SearchResult, "summary" | "snippet">, query: string, limit = EXCERPT_CHARS): string {
  const snippet = plainLine(result.snippet ?? "").replace(/^(\.\.\.\s*)+|(\s*\.\.\.)+$/g, "");
  const lines = (result.summary ?? "")
    .split(/\n+/)
    .filter((line) => !/^\s*#/.test(line))
    .map(plainLine)
    .filter((line) => line.length >= 8 && !/^(\.\.\.|…)+$/.test(line));
  const terms = queryTerms(query);
  const scored = lines.map((line, index) => {
    const lower = line.toLowerCase();
    return { line, index, score: terms.filter((term) => lower.includes(term)).length };
  });
  const relevant = scored.some((entry) => entry.score > 0);
  const order = relevant ? [...scored].sort((a, b) => b.score - a.score || a.index - b.index) : scored;
  let room = limit - snippet.length;
  const chosen: typeof scored = [];
  for (const entry of order) {
    if (room <= 20) break;
    if (relevant && entry.score === 0) break;
    if (snippet && snippet.includes(entry.line.slice(0, 24))) continue;
    chosen.push(entry);
    room -= entry.line.length + 3;
  }
  const body = chosen.sort((a, b) => a.index - b.index).map((entry) => entry.line).join(" … ");
  const joined = [snippet, body].filter(Boolean).join(" … ");
  return joined.length > limit ? `${joined.slice(0, limit - 1)}…` : joined;
}

function publishedAt(result: SearchResult): number {
  return result.date ? new Date(result.date).getTime() : NaN;
}

function isStale(result: SearchResult, now: Date): boolean {
  const time = publishedAt(result);
  return !Number.isNaN(time) && now.getTime() - time >= STALE_DAYS * 86_400_000;
}

/** 带日期的结果里最新的一条也旧了：返回一句提醒，否则空字符串。retried：已经带着年月又搜过一遍。 */
function staleWarning(results: SearchResult[], now: Date, timezone: string, retried: boolean): string {
  const dates = results.map(publishedAt).filter((time) => !Number.isNaN(time));
  if (!dates.length) return "这几条都没有日期，说的时候别当成最新消息，要说清楚没查到是哪天的。";
  const newest = new Date(Math.max(...dates));
  if (now.getTime() - newest.getTime() < STALE_DAYS * 86_400_000) return "";
  return `${retried ? "已经带上今天的年月又搜过一遍，" : ""}最新的一条也是${describeAge(newest, now, timezone)}的。照实说查到的是哪天的消息，别当成现在的。`;
}

/** 搜索词里没写年份：同一件事带上今天的年月再搜一遍用的说法，年月按搜索词的文字写。写了年份就不另搜。 */
export function datedQuery(query: string, now: Date, timezone: string, lang: Lang = "zh-Hans"): string | null {
  if (/(19|20)\d{2}/.test(query)) return null;
  return `${query} ${monthWords(query, lang, now, timezone)}`;
}

/** 一组结果里带日期、又不旧的有几条。 */
function freshCount(results: SearchResult[], now: Date): number {
  return results.filter((result) => !Number.isNaN(publishedAt(result)) && !isStale(result, now)).length;
}

/**
 * 原来那遍和带年月那遍合起来挑出交给模型的几条：带年月那遍新消息明显更多才以它为主（带年月的说法有时搜偏），
 * 同一个网址只留一条。
 * 挑的时候新的、没日期的在前，旧的补位；他读不懂的文字往后放（target 是他的文字，不给就不管）。顺序还按相关度。
 */
export function pickResults(plain: SearchResult[], dated: SearchResult[], now: Date, target?: Script): { shown: SearchResult[]; usedDated: boolean } {
  const usedDated = freshCount(dated, now) > freshCount(plain, now);
  const seen = new Set<string>();
  const pool = (usedDated ? [...dated, ...plain] : plain).filter((result) => {
    const key = result.url.replace(/\/$/, "");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const foreign = (result: SearchResult) => Boolean(target) && !(Number(result.authority) >= 4) && !readableFor(target!, `${result.title} ${result.snippet ?? ""}`);
  const rank = (result: SearchResult) => (isStale(result, now) ? 2 : 0) + (foreign(result) ? 1 : 0);
  const kept = new Set(pool.map((result, index) => ({ result, index, rank: rank(result) })).sort((a, b) => a.rank - b.rank || a.index - b.index).slice(0, SHOWN_RESULTS).map((entry) => entry.result));
  return { shown: pool.filter((result) => kept.has(result)), usedDated };
}

/**
 * 后台查一次（Sofy 替他盯着的事，见 proactive.ts）：不出小字，交回几行带日期、新旧和出处的摘要，一条一行。查不到返回空数组。
 * 每行末尾带原文网址，写卡时出处才点得开（近期的消息卡点出处没反应，笔记里根本没留网址）。
 * 摘要从 300 字收到 240，给网址腾地方，笔记里放得下的条数和原来差不多。
 */
export async function searchSummaries(web: WebAccess, query: string, now: Date, timezone: string, lang?: Lang): Promise<string[]> {
  const { results } = await call<{ results: SearchResult[] }>(web, "search", { query, count: SEARCH_COUNT });
  const { shown } = pickResults(results, [], now, lang ? scriptOfLang(lang) : undefined);
  return shown.map((result) => `${result.title}（${describeSource(result, now, timezone)}）：${excerptOf(result, query, 240)} 原文 ${result.url}`);
}

/** 一条查到的原件（写详情报告用，card-report.ts）：标题、网址、来源、日期、和搜索词最沾边的一段。 */
export interface FoundSource {
  title: string;
  url: string;
  site: string;
  date?: string;
  excerpt: string;
}

/** 写报告时查一次：比回话里多给几条、每条多给一些字，报告要的是材料。 */
export async function searchSources(web: WebAccess, query: string, now: Date, timezone: string, lang?: Lang): Promise<FoundSource[]> {
  const { results } = await call<{ results: SearchResult[] }>(web, "search", { query, count: SEARCH_COUNT });
  const { shown } = pickResults(results, [], now, lang ? scriptOfLang(lang) : undefined);
  return shown.map((result) => {
    const published = result.date ? new Date(result.date) : null;
    const date = published && !Number.isNaN(published.getTime()) ? formatLocalISO(published, timezone).slice(0, 10) : undefined;
    return { title: result.title, url: result.url, site: siteName(result), ...(date ? { date } : {}), excerpt: excerptOf(result, query, 700) };
  });
}

/**
 * 找视频页用（shelf/playable）：接口给的十条全要，不按新旧、文字挑前五条。挑过的五条里常常一条视频页都没有
 * 旧的视频页也照样能放。
 */
export async function searchAllResults(web: WebAccess, query: string): Promise<{ title: string; url: string; date?: string }[]> {
  const { results } = await call<{ results: SearchResult[] }>(web, "search", { query, count: SEARCH_COUNT });
  return (results ?? []).map(({ title, url, date }) => ({ title, url, ...(date ? { date } : {}) }));
}

/** 写报告时读一页原文，读不到（前端渲染的壳、超时）返回 null。 */
export async function readPageText(web: WebAccess, url: string, limit = 6000): Promise<{ title: string; content: string } | null> {
  const page = await call<{ title?: string; content?: string }>(web, "fetch", { url }, PAGE_TIMEOUT_MS);
  const content = (page.content ?? "").trim();
  return content.length >= 300 ? { title: page.title ?? url, content: content.slice(0, limit) } : null;
}

export const searchWebTool = defineTool<{ query: string; question?: string }, WebToolHost>({
  name: "search_web",
  runsOn: "server",
  definition: () =>
    functionTool(
      "search_web",
      "上网查资料。他问到你没把握的事实、最近的消息、价格和时间、某样具体的东西（一本书、一部电影、一个地方、一个产品）时先查再说，不要凭印象编。推荐具体的东西时也先查一下，拿到作者、评分、出处这些实在的信息。问的是最新、现在、今年、最近的事，搜索词里带上年份或年月（按今天的日期），比如「2026 NBA 总冠军」，不然容易搜到往年的。结果会交还给你，每条标着发布日期和离今天多久，同一件事以最新的为准；挑有用的说，别把搜索结果一条条念出来。推荐东西就在话里说出两三个名字，每个一句为什么适合他（结合他说过的事），以后还要回来看的再出一张卡。他发来链接就先 read_page 读了再说，先给结论。",
      {
        type: "object",
        properties: {
          query: { type: "string", description: "搜索词，像在搜索框里输的那样，比如\"被讨厌的勇气 豆瓣评分\"。可以用 site:、\"精确短语\"、lang:zh。不超过 100 字。" },
          question: { type: "string", description: "可选，他原来的问题，帮搜索理解意图。" },
        },
        required: ["query"],
        additionalProperties: false,
      },
    ),
  parse: (args) => {
    const question = optionalText(args, "question", 128);
    return { query: text(args, "query", 100), ...(question ? { question } : {}) };
  },
  async run(input, { host, now, turn }) {
    try {
      const search = (query: string) => call<{ results: SearchResult[] }>(host.web, "search", { query, count: SEARCH_COUNT, ...(input.question ? { ori_question: input.question } : {}) });
      const alternative = datedQuery(input.query, now, host.timezone, host.textLang);
      // 两遍一起发，不多等；带年月的那遍失败了不要紧。
      const [{ results }, dated] = await Promise.all([search(input.query), alternative ? search(alternative).then((found) => found.results).catch(() => []) : Promise.resolve([])]);
      host.note("magnifyingglass", host.msg("note.searched", { query: noteLine(input.query) }));
      if (!results.length && !dated.length) return `没查到和「${input.query}」相关的结果。照实说没查到，或者换个说法再查一次。`;
      const { shown, usedDated } = pickResults(results, dated, now, scriptOfLang(host.textLang));
      const lines = shown.map((result) => {
        const excerpt = excerptOf(result, input.query);
        const find = host.finds.record(findOf(result, excerpt, host.timezone), now);
        turn.finds = [...(turn.finds ?? []), find.id];
        return `[${find.id}] ${result.title}（${describeSource(result, now, host.timezone)}）\n   ${excerpt}\n   ${result.url}`;
      });
      const warning = staleWarning(shown, now, host.timezone, Boolean(alternative));
      return `今天是 ${formatLocalISO(now, host.timezone).slice(0, 10)}。${usedDated ? `「${input.query}」搜到的都旧了，下面是带上今天年月（「${alternative}」）搜到的。` : ""}搜索结果按相关度排，方括号里是这条的编号，括号里是发布日期和离今天多久：同一件事以最新的为准，几个月前、去年的说法可能已经变了，别当成现在的说；日期不明的拿不准新旧。挑有用的说，要给他看的东西可以出一张卡，按钮用 open 放链接；用 make_card 时在 ask 里写上用到的那几条的编号，卡上的出处、链接、日期从那几条里取。\n${lines.join("\n")}${warning ? `\n${warning}` : ""}`;
    } catch (error) {
      log.error("search.failed", {}, error);
      return `${TOOL_FAILED}这会儿查不了资料（${error instanceof Error ? error.message : "出错了"}）。照实说，凭你知道的回答时说明没查证。`;
    }
  },
});

export const readPageTool = defineTool<{ url: string }, WebToolHost>({
  name: "read_page",
  runsOn: "server",
  definition: () =>
    functionTool("read_page", "读一个网页的正文。他发来一个链接要你看，或者搜索结果的摘要不够、要看原文时用。", {
      type: "object",
      properties: { url: { type: "string", description: "http 或 https 开头的完整网址。" } },
      required: ["url"],
      additionalProperties: false,
    }),
  parse: (args) => {
    const url = text(args, "url", 2000);
    if (!/^https?:\/\/[^\s/]+/.test(url)) throw new ToolInputError("url 要是 http(s) 开头的完整网址");
    return { url };
  },
  async run(input, { host, now, turn }) {
    const today = `今天是 ${formatLocalISO(now, host.timezone).slice(0, 10)}。`;
    try {
      // 同时自己读一下网页头：配图、发布日期、网页写明的字段（菜谱的用料、活动的时间地点、店的地址评分），见 page-meta.ts。
      const metaPromise = fetchPageMeta(input.url).catch(() => ({}) as PageMeta);
      const page = await call<{ title?: string; content?: string }>(host.web, "fetch", { url: input.url }, PAGE_TIMEOUT_MS);
      const meta = await metaPromise;
      host.note("doc.text", host.msg("note.readPage", { title: noteLine(page.title || input.url) }));
      const content = (page.content ?? "").slice(0, PAGE_CHARS);
      // 前端渲染的网页（少数派之类）直接抓只拿到一个壳：用搜索引擎里存的摘要补上。
      if (content.length < 300) {
        const { results } = await call<{ results: SearchResult[] }>(host.web, "search", { query: input.url, count: 3 }).catch(() => ({ results: [] as SearchResult[] }));
        const match = results.find((result) => result.url.replace(/\/$/, "") === input.url.replace(/\/$/, "")) ?? results[0];
        if (match?.summary) return `${today}网页「${match.title}」直接读不到正文，这是搜索引擎里的摘要（${describeSource(match, now, host.timezone)}）：\n${match.summary}`;
        if (!content) return `${TOOL_FAILED}这个网页读不到正文。照实跟他说，请他把内容粘过来。`;
      }
      const find = host.finds.record({
        name: page.title || input.url,
        url: input.url,
        source: siteName({ url: input.url }),
        excerpt: content.slice(0, 600),
        ...(meta.date ? { date: meta.date } : {}),
        ...(meta.image ? { image: { src: meta.image.url, ratio: meta.image.ratio } } : {}),
        ...(meta.fields ? { fields: meta.fields } : {}),
      }, now);
      turn.finds = [...(turn.finds ?? []), find.id];
      const written = [meta.date ? `发布于 ${meta.date}` : "", ...Object.entries(meta.fields ?? {}).map(([key, value]) => `${key}：${value}`)].filter(Boolean);
      return `${today}网页「${page.title ?? ""}」[${find.id}]${meta.image ? "，有配图" : ""}${written.length ? `。网页自己写明的：${written.join("；")}` : ""}。正文（可能截断）。看一眼正文里写的是哪天的事，旧文章里的价格、版本、规定可能已经变了：\n${content}`;
    } catch (error) {
      log.error("fetch.failed", {}, error);
      return `${TOOL_FAILED}这个网页打不开（${error instanceof Error ? error.message : "出错了"}）。照实跟他说。`;
    }
  },
});
