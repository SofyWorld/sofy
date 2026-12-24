import { requestToolCall, streamChat, type ChatMessage, type Usage } from "../../platform/llm.ts";
import { defineMigrations } from "@sofy/sql";
import type { ComposedLayout } from "../shelf/cards/compose.ts";
import { infoFromCard, infoFromFace, type Job } from "../shelf/cards/info.ts";
import { buildPlate, parsePlate, PLATE_GUIDE, plateSources, VIDEO_URL, VENDOR_PAGE } from "../shelf/cards/plate.ts";
import { resolveFinds, type Asset } from "../shelf/cards/resolve.ts";
import type { PlayableSubject, VideoMedia } from "../shelf/playable/rules.ts";
import { changePlate, hasDataPlate, hasSeriesPlate, insertPlate, materialChange } from "./change-plate.ts";
import { checkLeaders, junkVideo, checkPatterns, checkPlateTitle, checkSuperlatives, dropStageDurations, stageOk, dropFailedPlates, dropUnsupportedCites, fixRelativeDays, textFirst, groundedPlate, groundNumbers, groundOwnNumbers, renumberSources, tidyReport, videoFitsCard } from "./report-tidy.ts";
import { REPORT_STYLE } from "./report-style.ts";
import { GENRES, genreLine, genreOf, parsePlan, PLAN_TOOL, planMessages, type Genre, type ReportPlan } from "./report-plan.ts";

import { fetchPageMeta } from "../../platform/page-meta.ts";
import { isGoalCard, type Card } from "../shelf/shelf.ts";
import { storedTemplate } from "../shelf/cards/template/stored.ts";
import { formatLocalISO } from "../../platform/time.ts";
import type { FoundSource } from "../tools/web.ts";
import { cleanTitle, junkSource, offTopicPage, otherWearable } from "./source-filters.ts";
import { log } from "../../platform/log.ts";

/**
 * 卡的详情是一篇报告。
 * 卡面要扫一眼就懂，写卡那一次只管卡面；点开以后要的是深度、数据和出处，挤在同一次写卡里永远只能是卡面的注脚
 * （量过：线上 38 张卡点开中位数 170 字，10 张什么都没有）。所以详情单独写：他点开时才写（钱只花在他想看的东西上），
 * 材料是这张卡、它所属线索的全部笔记（后台查到的摘要和原文网址），不够再查几次、读几页原文；写成 Markdown 边写边推，
 * 正文里用 [1] 标出处，App 在文末列成能点的出处。写好按卡的版本存下来，卡没改过再点开直接看。
 *
 * 详情是卡面的延续，不是另一种东西：
 * - 写不写看这张卡的用途（reportJob）：外面的事、替他挑、留着看的东西才有一篇；到点要做的事、他自己的数，点开是卡面没放下的那几块。
 * - 文章的样子跟着内容是哪一类走（GENRES）：新闻像新闻客户端，比赛像赛况页，视频像观看页的简介，书影店像豆瓣条目。
 * - 正文里讲到看得见的东西插图（cards/plate.ts），图是一张张小卡面，和卡面同一套原子、同一个渲染器。
 */

type SqlValue = string | number | boolean | null;
type Sql = <T = Record<string, SqlValue>>(strings: TemplateStringsArray, ...values: SqlValue[]) => T[];

export interface ReportSource {
  /** 正文里的编号。 */
  n: number;
  title: string;
  url: string;
  site?: string;
  date?: string;
}

export interface CardReport {
  markdown: string;
  sources: ReportSource[];
  /** 正文里的图，按 ```plate 段出现的顺序；排不出来的是 null。 */
  plates?: (ComposedLayout | null)[];
  at: string;
}

/**
 * 有报告的用途：外面发生的事、替他挑、留着看的东西，
 * 还有不卡时间的建议（「这周练习收尾：挑一篇改一版」，点开讲怎么做）和他自己的数（点开讲怎么看）。
 * 到点要做的事（有日程的）点开要的是码、地点、加日历，照旧没有。
 */
const REPORT_JOBS: readonly Job[] = ["know", "decide", "keep", "do", "track"];

/**
 * 这张卡点开有没有一篇报告，有的话是哪种用途。没有 key 的、在追的事（有自己的计划和练习）、
 * 到点要做的事（点开要的是码、地点、加日历，不是背景分析）、他自己的数（走势在长期里）都没有。
 */
export function reportJob(card: Card, timezone: string): Job | undefined {
  if (!card.key || isGoalCard(card) || card.event) return undefined;
  const job = (infoFromFace(card, timezone) ?? infoFromCard(card, timezone))?.job;
  if (job && REPORT_JOBS.includes(job)) return job;
  // 卡面换成了一段视频、一段节目（模板找来的）：点开要讲清这段东西是什么、为什么给你看，按留着看的写。
  return cardMedia(card) ? "keep" : undefined;
}

/**
 * 卡面上放的那段视频或节目（模板找来的，face.template.data 里）：标题用找它时记下的（templateTrail.video），网址是原页。
 * 写详情时它排在出处第一个，开头就放这段，正文讲它是什么。
 */
export function cardMedia(card: Card): FoundSource | undefined {
  const template = storedTemplate(card.face);
  if (!template) return undefined;
  const data = template.data as { media?: { page?: unknown; url?: unknown; provider?: unknown }; audio?: { openUrl?: unknown } };
  const url = [data.media?.page, data.media?.url, data.audio?.openUrl].find((value): value is string => typeof value === "string" && /^https?:\/\//.test(value));
  if (!url) return undefined;
  const trail = (card.face as { templateTrail?: { video?: unknown } } | undefined)?.templateTrail;
  const title = typeof trail?.video === "string" && trail.video.trim() ? trail.video.trim() : card.title;
  const site = typeof data.media?.provider === "string" ? ({ youtube: "YouTube", bilibili: "哔哩哔哩" } as Record<string, string>)[data.media.provider] ?? data.media.provider : data.audio ? "节目" : "视频";
  return { title, url, site, excerpt: "卡面上放的就是这一段" };
}

/** 卡上记一笔点开有没有报告（CardBody.report），App 按它决定卡底下写什么、点开要不要等报告。写卡、重排时都过一遍。 */
export function withReportFlag(card: Card, timezone: string): Card {
  const { report: _old, ...rest } = card;
  return reportJob(card, timezone) ? { ...rest, report: true } : rest;
}

/** 最多存这么多篇（按写的时间留新的）。 */
const MAX_REPORTS = 200;

/** 卡点开以后的详情报告。 */
export const CARD_REPORT_MIGRATIONS = defineMigrations("card_reports", [
  {
    id: 0,
    name: "老表登记（原来在构造函数里建）",
    up(sql) {
      sql`CREATE TABLE IF NOT EXISTS card_reports (key TEXT PRIMARY KEY, version TEXT NOT NULL, at TEXT NOT NULL, data TEXT NOT NULL)`;
    },
  },
]);

export class ReportStore {
  #sql: Sql;

  /** 表由 CARD_REPORT_MIGRATIONS 建。 */
  constructor(sql: Sql) {
    this.#sql = sql;
  }

  /** 这张卡这一版的报告；卡改过（版本对不上）就当没有。 */
  get(key: string, version: string): CardReport | undefined {
    const row = this.#sql<{ data: string }>`SELECT data FROM card_reports WHERE key = ${key} AND version = ${version}`[0];
    return row ? (JSON.parse(row.data) as CardReport) : undefined;
  }

  put(key: string, version: string, report: CardReport): void {
    this.#sql`INSERT OR REPLACE INTO card_reports (key, version, at, data) VALUES (${key}, ${version}, ${report.at}, ${JSON.stringify(report)})`;
    this.#sql`DELETE FROM card_reports WHERE key NOT IN (SELECT key FROM card_reports ORDER BY at DESC LIMIT ${MAX_REPORTS})`;
  }
}

/** 卡的版本：内容改过一次就是新的一版（updatedAt），老卡没有就按标题。 */
/** 一期最多提前写几篇报告：其余的点开时现写（fast，边写边出）。 */
export const PREWRITE_PER_EDITION = 1;

/**
 * 一期里提前写哪几篇。keys 是这一期有报告的卡、按这一期的顺序，
 * chance 是每张「他会点开」的估计（这件事的兴趣后验）。一样的按这一期的顺序。返回按这一期的顺序。
 */
export function prewritePicks(keys: string[], chance: (key: string) => number, limit: number): string[] {
  if (limit <= 0 || keys.length === 0) return [];
  const [head, ...rest] = keys;
  const likely = new Set(
    rest
      .map((key, index) => ({ key, index, chance: chance(key) }))
      .sort((a, b) => b.chance - a.chance || a.index - b.index)
      .slice(0, limit - 1)
      .map((entry) => entry.key),
  );
  return keys.filter((key) => key === head || likely.has(key));
}


export function reportVersion(card: Card): string {
  return `${card.updatedAt ?? `${card.at ?? ""}|${card.title}`}|s${REPORT_STYLE}`;
}

/** 卡上已经写了的：标题、说明、卡面上的数和几样东西、时间、日程、内容块，写成几行字给模型。 */
export function cardMaterial(card: Card, timezone: string): string {
  const lines = [`标题：${card.title}`];
  if (card.detail) lines.push(`说明：${card.detail}`);
  lines.push(...faceLines((card as { face?: unknown }).face));
  const when = card.event?.start ?? card.at;
  if (when) lines.push(`时间：${formatLocalISO(new Date(when), timezone).slice(0, 16).replace("T", " ")}`);
  if (card.event?.location) lines.push(`地点：${card.event.location}`);
  if (card.event?.notes) lines.push(`备注：${card.event.notes}`);
  for (const block of card.blocks ?? []) lines.push(blockText(block));
  return lines.filter(Boolean).join("\n");
}

/**
 * 卡面上画着的东西（一串数、前后变化、比分、几样东西）。以前只给标题和说明，卡面上那串睡眠时长写的那一步看不到，详情里也就画不出图。
 * 取到的图、模板、出处这类不是内容的不给。
 */
export function faceLines(face: unknown): string[] {
  if (!face || typeof face !== "object") return [];
  const f = face as Record<string, unknown>;
  const str = (value: unknown) => (typeof value === "string" || typeof value === "number" ? String(value).trim() : "");
  const rows = (value: unknown) => (Array.isArray(value) ? value.filter((row): row is Record<string, unknown> => !!row && typeof row === "object") : []);
  const lines: string[] = [];
  const number = f.number as Record<string, unknown> | undefined;
  if (number && str(number.value)) lines.push(`数：${str(number.value)}${str(number.label) ? `（${str(number.label)}）` : ""}`);
  const change = f.change as Record<string, unknown> | undefined;
  if (change && (str(change.was) || str(change.now))) lines.push(`变化：${str(change.what) || "前后"}从 ${str(change.was)} 到 ${str(change.now)}`);
  const series = f.series as Record<string, unknown> | undefined;
  const points = rows(series?.items).filter((item) => str(item.label) && str(item.n));
  if (points.length) lines.push(`一串数：${points.map((item) => `${str(item.label)} ${str(item.n)}`).join("，")}`);
  const sides = f.sides as Record<string, Record<string, unknown> | undefined> | undefined;
  if (sides?.a && sides.b) lines.push(`对阵：${str(sides.a.name)} ${str(sides.a.value)} 比 ${str(sides.b.value)} ${str(sides.b.name)}${str(sides.mid) ? `（${str(sides.mid)}）` : ""}`);
  const facts = rows(f.facts).filter((row) => str(row.v));
  if (facts.length) lines.push(`要点：${facts.map((row) => `${str(row.label)} ${str(row.v)}`.trim()).join("；")}`);
  const items = rows((f.items as Record<string, unknown> | undefined)?.list).filter((item) => str(item.label));
  if (items.length) lines.push(`列的几样：${items.map((item) => `${str(item.label)}${str(item.note) ? `（${str(item.note)}）` : ""}`).join("；")}`);
  if (str(f.quote)) lines.push(`原话：「${str(f.quote)}」`);
  if (str(f.place)) lines.push(`地方：${str(f.place)}`);
  return lines;
}

function blockText(block: NonNullable<Card["blocks"]>[number]): string {
  switch (block.type) {
    case "text":
      return block.text;
    case "quote":
      return `「${block.text}」——${block.who}`;
    case "list":
    case "steps":
      return block.items.map((item) => `- ${item.text}${"detail" in item && item.detail ? `：${item.detail}` : ""}`).join("\n");
    case "facts":
      return block.rows.map((row) => `- ${row.label}：${row.value}`).join("\n");
    case "rows":
    case "times":
      return block.rows.map((row) => `- ${row.time} ${row.title}${row.detail ? `：${row.detail}` : ""}`).join("\n");
    case "figure":
      return `${block.value}${block.unit ?? ""}${block.caption ? `（${block.caption}）` : ""}`;
    case "books":
      return block.items.map((book) => `- 《${book.title}》${book.author}${book.note ? `：${book.note}` : ""}`).join("\n");
    default:
      return "";
  }
}

/** 线索笔记里查到的原件：后台查的每条写成「标题（来源，日期）：摘要 原文 网址」（tools/web.ts 的 searchSummaries）。 */
export function sourcesInNotes(notes: string): FoundSource[] {
  const found: FoundSource[] = [];
  for (const line of notes.split("\n")) {
    const match = /^\s*(.+?)（([^，）]*)(?:，([^，）]*))?[^）]*）：(.*?)\s*原文\s+(https?:\/\/\S+)\s*$/.exec(line);
    if (!match) continue;
    const [, title, site, date, excerpt, url] = match;
    found.push({ title: title!.trim(), url: url!, site: site!.trim(), ...(date && /^\d{4}-\d{2}-\d{2}$/.test(date.trim()) ? { date: date.trim() } : {}), excerpt: excerpt!.trim() });
  }
  return found;
}

/** 网址去掉结尾的 /、#…，同一页的几种写法算一个。 */
function sameUrl(url: string): string {
  return url.trim().replace(/#.*$/, "").replace(/\/+$/, "");
}

/** 几份原件合成一份、编上号，同一个网址只留一条（先来的为准，读过原文的那条换成带正文的）。 */
export function numberSources(groups: FoundSource[][], pages: Map<string, string>, devices: readonly string[] = []): (ReportSource & { excerpt: string; content?: string })[] {
  const out: (ReportSource & { excerpt: string; content?: string })[] = [];
  const seen = new Set<string>();
  for (const source of groups.flat()) {
    const key = sameUrl(source.url);
    // 同一篇发在两个站（标题一样）只留第一个；机器人的评论（「與 CLA bot」）不是出处。
    const titled = cleanTitle(source.title).toLowerCase().replace(/\s+/g, "");
    if (seen.has(key) || (titled.length >= 8 && seen.has(titled)) || /\bbot\b/i.test(source.title) || junkSource(source)) continue;
    seen.add(key);
    seen.add(titled);
    const content = pages.get(key);
    if (offTopicPage(source.title, content ?? source.excerpt) || otherWearable(source.title, devices)) continue;
    out.push({ n: out.length + 1, title: cleanTitle(source.title), url: source.url, site: source.site, ...(source.date ? { date: source.date } : {}), excerpt: source.excerpt, ...(content ? { content } : {}) });
  }
  return out;
}

/** 正文里真引用到的出处（[3]、[1][4]、[2,5] 都认），按编号排。 */
export function citedSources(markdown: string, sources: ReportSource[]): ReportSource[] {
  const cited = new Set<number>();
  for (const match of markdown.matchAll(/\[(\d+(?:\s*[,，、]\s*\d+)*)\]/g)) {
    for (const part of match[1]!.split(/[,，、]/)) cited.add(Number(part.trim()));
  }
  return sources.filter((source) => cited.has(source.n)).map(({ n, title, url, site, date }) => ({ n, title, url, ...(site ? { site } : {}), ...(date ? { date } : {}) }));
}

// MARK: 补材料

export interface ReportInput {
  card: string;
  /** 这张卡所属线索：名字、他说过的、全部笔记。 */
  thread?: string;
  now: Date;
  timezone: string;
  /** 报告用他说话的语言写。 */
  language: string;
  /** 这张卡的用途，定文章的样子。 */
  job: Job;
  /** 类型色，图跟着卡用同一个颜色。 */
  kind: string;
  /** 卡面上放的那段视频、节目（cardMedia）：排在出处第一个。 */
  media?: FoundSource;
  /** 这张卡讲到的他自己的数（长期页画的那份，own-numbers.ts）：他自己的数只照它写。 */
  own?: string;
  /** 他自己最近几天的数画成的一块柱子（own-numbers.ts 的 ownSeriesPlate），模型没画数据图时插在第一段后面。 */
  ownPlate?: string;
  /** 他推过健康数据的设备（「Galaxy Watch7」）：出处讲的是别家的手表就不用。 */
  devices?: string[];
}

function today(input: ReportInput): string {
  return `今天是 ${formatLocalISO(input.now, input.timezone).slice(0, 10)}。`;
}

export { cleanTitle, junkSource, offTopicPage, otherWearable } from "./source-filters.ts";
export { dropFailedPlates, groundedPlate, renumberSources, textPlate, tidyReport, videoFitsCard } from "./report-tidy.ts";

// MARK: 写报告

/**
 * 正文里两个数分开写、说法认不出来时，
 * 拿计划里要的那张数据图（「年化收入现在 3600 万美元，年底目标 1 亿美元」）照同样的规矩认一遍，
 * 插在正文里写了这两个数的那段后面；正文没写这两个数就不补。
 */
function planChange(markdown: string, chart: string | undefined, material: string): ReturnType<typeof changePlate> {
  const planned = chart ? changePlate(chart, material) : undefined;
  const change = planned ? parsePlate(planned.raw)?.change : undefined;
  if (!change) return undefined;
  const squash = (text: string) => text.replace(/[\s,]/g, "");
  const at = markdown.split("\n\n").findIndex((paragraph) => !/^(```|#)/.test(paragraph) && squash(paragraph).includes(change.was) && squash(paragraph).includes(change.now));
  return at < 0 ? undefined : insertPlate(markdown, planned!.raw, at);
}

/** 计划没要视频时，这几类照样找一段讲解视频。 */
const VIDEO_GENRES = new Set(["match", "howto", "explain", "entry", "pick"]);

/** 拿卡的标题搜视频：去掉数字和标点后头一句（「Hermes 赢在一行命令，不是更聪明」→「Hermes 赢在一行命令」）。 */
export function videoQuery(title: string): string {
  return (title.split(/[，,。；;：:？?！!|]/)[0] ?? "").replace(/\s+/g, " ").trim().slice(0, 30);
}

/** 看几篇原文有没有配图、每篇最多等多久。 */
const IMAGE_CHECKS = 16;
const IMAGE_CHECK_MS = 2500;

/** 交给写报告那一次的材料上限：线索笔记和每条原件的字数。 */
const THREAD_CHARS = 12_000;
const PAGE_CHARS = 5_000;

/** 出处带不带图：原文有配图的标「有配图」、视频标「视频」，模型只挑这些插照片（plate 的 photo）。 */
type MaterialSource = ReportSource & { excerpt: string; content?: string; image?: boolean };

function mark(source: MaterialSource): string {
  return VIDEO_URL.test(source.url) ? "，视频" : source.image ? "，有配图" : "";
}

/** 规划那一步定下、也找到了的呈现：这一类的样子、找到的讲解视频（出处编号）、要画的数据图。 */
export interface Presentation {
  genre: Genre;
  video?: { n: number; title: string; pic?: string };
  chart?: string;
}

function presentationLines(input: ReportInput, shown: Presentation): string {
  const lines = [`这篇是${genreLine(shown.genre)}这一类，照这个样子排：${GENRES[shown.genre].slice(genreLine(shown.genre).length + 1)}`];
  if (input.media) lines.push(`要讲的是一段${VIDEO_URL.test(input.media.url) ? "视频" : "节目"}，就是出处 [1]。页面顶上已经放着它，正文不放它的图，也不说它放在哪。`);
  if (shown.video) lines.push(`为这篇找到了一段讲解视频「${shown.video.title}」（出处 [${shown.video.n}]）：放在最需要它的那一处，${shown.video.pic ? `写一块 {"pics":["${shown.video.pic}"]}` : `写一块 {"photo":[${shown.video.n}]}`}，前面一句用自己的话说它是谁讲的、讲什么、看了能懂什么，不整句抄标题，不提清晰度、时长、是不是完整回放。它讲的和这件事对不上（另一个话题、另一场比赛、学术讲座讲细节），就不放，也不提它。`);
  if (shown.chart) lines.push(`这篇要一张数据图：${shown.chart}。一个数的前后两个值、现在和目标画 change；三个以上同单位能比的数画 series；数只用材料里的；写上 unit；凑不齐、不是同一个单位就不画，写成短列表。`);
  return lines.join("\n");
}

/**
 * 写报告的两条消息。排法照 DeepSeek 的前缀缓存来（提前写报告的输入只有 7% 用上缓存，一篇约两分钱）：
 * 缓存只认从头开始一样的那段，所以系统提示词里只放每篇都一样的规矩，这篇怎么排（类、视频、数据图）挪到后面；
 * 材料里先放同一条线索的笔记（同一期好几张卡共用，最长 12000 字），再放这张卡自己的东西。
 */
export function reportMessages(input: ReportInput, sources: MaterialSource[], pictures: Asset[] = [], shown: Presentation = { genre: genreOf(input, undefined) }): ChatMessage[] {
  const system = `你是 Sofy，写一篇短文，把【要讲的事】那一句讲清楚。他点开是想知道三件事：到底在说什么，凭什么这么说，他该怎么办。照好的公众号文章那样排：开头就给答案，中间一节一节撑它，最后落到能做的事。读的人称「你」，讲他自己的数据说「你昨晚」「你这周」；除此之外不写他这个人。

先想好一句话：读完他该记住什么。全文只为这一句服务，【之前查到的】是一整条线索的笔记，别的事再有意思也不写。

照这个顺序排：
1. 开头一段两三句，不加小标题：头一句就是那句结论，第二句说它跟你有什么关系。只看这一段也知道答案。
2. 中间两三节，每节用「## 」起一个小标题。小标题是这一节的论点，一句完整的话，不用「背景」「分析」「影响」这种空词，不用加粗。按「凭什么这么说」往下走：最硬的理由和证据放第一节，次要的放后面；每节都在撑开头那句结论，线索里同期的别的事、别家的新闻和它无关就不写。每节头一句就是这节的论点，后面是撑它的事实、数、例子；几个并列的要点、日期、步骤写成短列表，每条一句完整的话。
3. 最后一节讲你可以怎么做，用编号列表写两三步，每步一句具体的话：去哪、做什么、花多少、什么时候。外面发生的事没有能做的，这一节就写接下来值得盯的一两件事和大概什么时候见分晓。
4. 中间那几节里一定挑一句最值得记住的判断（不是数据，不重复开头那句，不超过 30 字），单独一行用「> 」开头，放在讲它的那一节里，全文只有这一句。
【这篇怎么排】说的那一类有自己的讲究（比赛先放比分、做法先列要准备的），照它调整每节写什么，顺序还是先答案、再理由、最后怎么做。

写什么：
- 材料里没有的不写，也不交代没有、以后再补。出处编号一段最多标一个，标在这段最要紧的那个事实后面，如 [2]，只用【出处】里的编号。是推断就在那句里说「可能」「多半」，不用「我猜」「我觉得」「我认为」这种自称。
- 有【你自己的数】时，讲的还是【要讲的事】那件事、那几天，【你自己的数】只用来核对他的数：最新那天、平常、拆开的几块、哪天多少只照它写，一个数全文只有一个写法；【要讲的事】、笔记里的数和它对不上时，那一句就不写，不写两个数对不上这件事，更不让他自己去核对、对账，也不提「记账页」「长期页」；「平常」就是那里的「平常一天」，不自己算平均。【出处】里的数是别人的研究和例子，不当成他的。
- 正文讲到一个数从多少变到多少、现在多少目标多少（收入 3600 万美元，年底要到 1 亿美元），就在那一段后面画一块 change，不只写在字里。
- 【要讲的事】里标着「常见」「一般」「例如」「比如」的数是文章里的例子，不是他的，不写成「你」「你这晚」；他的数只有【你自己的数】里的。
- 不写今天几号、星期几（「今天是 11 月 9 日」），要说时间就说「今天」「这周」。
- 有【你自己的数】时，每一节都落在他的数上：哪天、哪一类、多少、和平常比怎样、哪一笔最大。通用的做法最多两三条，放在最后一节，跟在他的数后面说。
- 讲到他几天的花销、几天的量，写一句这几天的合计，照【你自己的数】里写好的合计抄，不自己加。
- 不替他假设用什么设备、装在哪（「你把它装在 Mac 上」）：材料里没说他用什么，就说「装在电脑上」这种通用的说法。
- 正文不指图（不写「上面这张图」「下图」「图里」「上面这段视频」）：图有可能画不出来，字要单独读得通。
- 不写这些东西是从哪拿到的（「材料里」「笔记里」「这一篇」），读的人看不到。
- 每句话单拿出来都看得懂：讲到一样东西，头一次出现就说清它是什么、和这件事什么关系，不用只有写的人知道的简称和指代。
- 一段两三句，一段一个意思，也别一句一段。400 到 800 字，宁短不注水。结尾停在最后一步能做的事上，不问问题，不另写总结。不复述【要讲的事】的标题，不写「本文」「以下」，文末不列参考资料。

怎么说话：像懂行的朋友在微信上讲，短句，一句一个意思，名字、数字、时间、价格写具体。不要破折号「——」，不要「不是……而是……」这类对举，不要「这意味着」「说明了」「值得注意的是」「真正的……是」「关键在于」「换句话说」「总之」，不要「窗口」「分水岭」「赛道」「护城河」「拐点」「底层逻辑」这类词，不要排比、反问、比喻、感叹、加粗、表情。用${input.language}写。${today(input)}

${PLATE_GUIDE}
全篇最多三块真图，放在讲到它的那一节，图里有的数字里不再念一遍。没有值得画的就一块不放：别拿日期、条数、不同单位的数凑柱子。【要讲的事】或【出处】里有一串数（三个以上）、前后变化、现在和目标（收入现在多少、年底要到多少），【出处】里有三个以上同单位的数（几段的比例、几档价格、几天的时长），就画成一块 series 或 change，数照抄。`;
  const material = [
    input.thread ? `【之前查到的】\n${input.thread.slice(0, THREAD_CHARS)}` : "",
    `【这篇怎么排】\n${presentationLines(input, shown)}`,
    input.own ? `【你自己的数】现在账上、手表里的数，和【要讲的事】对不上时以这份为准\n${input.own}` : "",
    `【要讲的事】\n${input.card}`,
    sources.length
      ? `【出处】\n${sources
          .map((source) => `[${source.n}] ${source.title}（${[source.site, source.date].filter(Boolean).join("，")}${mark(source)}）\n${source.content ? `原文：${source.content.slice(0, PAGE_CHARS)}` : `摘要：${source.excerpt}`}`)
          .join("\n\n")}`
      : "【出处】\n（没有查到的原件，只能根据卡和笔记写，不标编号）",
    pictures.length ? `【配图】已经取到的图，写进图里用 pics（按名字），放在讲到它的那一节；和正文讲的对不上的就不用：\n${pictures.map((asset) => `- ${asset.name}`).join("\n")}` : "",
  ].filter(Boolean);
  return [
    { role: "system", content: system },
    { role: "user", content: material.join("\n\n") },
  ];
}

// MARK: 一篇报告从头到尾

export interface ReportDeps {
  env: Env;
  model: string;
  meter: (usage: Usage) => void;
  /** 查一次（线上要记搜索的花费，评测要记预算，所以由调用方给）。 */
  search: (query: string) => Promise<FoundSource[]>;
  /** 读一页原文，读不到给 null。 */
  readPage: (url: string) => Promise<string | null>;
  /** 写着的时候，到目前为止的全文和已经排好的图。 */
  onText?: (markdown: string, plates: (ComposedLayout | null)[]) => void;
  /** 去视频站找一段讲解视频（线上走 playable 的 fetchPlayable，按他在哪定找 B 站还是 YouTube）。不给就不找。 */
  findVideo?: (subject: Extract<PlayableSubject, { kind: "video" }>) => Promise<VideoMedia | undefined>;
}

export interface ReportStats {
  /** 他在等着看的那种写法（见 writeCardReport 的 fast）。 */
  fast: boolean;
  /** 规划定的这一类，和找到的讲解视频。 */
  genre: Genre;
  video?: string;
  /** 规划要了讲解视频时拿去找的话。 */
  videoAsked?: string;
  queries: string[];
  read: number;
  sources: number;
  /** 先配的图取到了几张。 */
  pictures: number;
  ms: number;
}

/**
 * 材料够就不再补（线索笔记里已经有两篇以上原件），写的那次不开思考。他点开了、在等着看时（fast）网页配图、视频只等一小会儿，
 * 第一段两三秒内出来。后台提前写的原来照旧补材料、开着思考写，一篇要搜四五次、读三四个网页、
 * 想三千多 token，现在和点开现写一样省（只是等图、等视频久一点）。
 */
const FAST_MIN_SOURCES = 2;
/** 找讲解视频最多等多久：他在等着时短一些，等不到就不放。 */
const FAST_VIDEO_MS = 6000;
const VIDEO_MS = 15_000;

/**
 * 找讲解视频：规划给的词常是四五个（「睡眠分期 科普 深睡 REM」），视频标题里凑不齐就一条都对不上；
 * 同时拿前两个词再找一遍，整句找到的优先。
 */
async function findClip(find: NonNullable<ReportDeps["findVideo"]>, video: NonNullable<ReportPlan["video"]>): Promise<VideoMedia | undefined> {
  const subject = (q: string) => ({ kind: "video" as const, q, ...(video.qEn ? { qEn: video.qEn } : {}), ...(video.by ? { by: video.by } : {}) });
  const words = video.q.split(/\s+/).filter(Boolean);
  const short = words.length > 2 ? find(subject(words.slice(0, 2).join(" "))).catch(() => undefined) : Promise.resolve(undefined);
  return (await find(subject(video.q)).catch(() => undefined)) ?? short;
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([work.catch(() => undefined), new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ms))]);
}
const FAST_IMAGE_CHECKS = 8;
const FAST_IMAGE_CHECK_MS = 800;

/** 补材料（模型挑搜索词和要读的原文，并行去查），再流式写成报告。线上（agent/proactive-layer.ts）和评测都走这里。 */
export async function writeCardReport(input: ReportInput, notes: string, deps: ReportDeps, options: { fast?: boolean } = {}): Promise<{ report: CardReport; stats: ReportStats }> {
  const started = Date.now();
  const fast = options.fast === true;
  const known = [...(input.media ? [input.media] : []), ...sourcesInNotes(notes)];
  const allowed = new Set(known.map((source) => sameUrl(source.url)));
  // 先定怎么呈现（他在等着也定：呈现定了才知道要找什么），再按每一样去找。材料够的时候不再搜、不读原文，视频照找。
  const raw = await requestToolCall(deps.model, deps.env, { messages: planMessages(input), tools: [PLAN_TOOL], noThinking: true, meter: deps.meter }, PLAN_TOOL.function.name).catch((error: unknown) => {
    log.error("report.plan", {}, error);
    return "{}";
  });
  const planned = parsePlan(raw, allowed);
  const enough = known.length >= FAST_MIN_SOURCES;
  const plan = enough ? { ...planned, queries: planned.chart?.q ? [planned.chart.q] : [], read: [] } : planned;
  const genre = genreOf(input, plan.genre);
  const cardTitle = /^标题：(.*)$/m.exec(input.card)?.[1] ?? input.card.split("\n")[0] ?? "";
  // 计划有时不要视频：
  // 比赛、做法、讲解、条目、推荐的工具这几类总要找一段，计划没写就拿卡的标题去搜，对不对题照样由 videoFitsCard 把关。
  const clipAsk = plan.video ?? (VIDEO_GENRES.has(genre) ? { q: videoQuery(cardTitle) } : undefined);
  // 图、视频和材料一起去取：写的时候手边就有哪几样取到了。
  // 讲他自己的数（记账、睡眠记录）的不配外面的视频。
  const wantsVideo = input.job !== "track" && clipAsk && clipAsk.q && deps.findVideo && genre !== "video" && !input.media;
  const [searched, read, pictured, found] = await Promise.all([
    Promise.all(plan.queries.map((query) => deps.search(query).catch(() => [] as FoundSource[]))),
    Promise.all(plan.read.map(async (url) => [sameUrl(url), await deps.readPage(url).catch(() => null)] as const)),
    plan.pictures.length ? resolveFinds(plan.pictures).catch(() => [] as Asset[]) : Promise.resolve([] as Asset[]),
    wantsVideo ? withTimeout(findClip(deps.findVideo!, clipAsk!), fast ? FAST_VIDEO_MS : VIDEO_MS) : Promise.resolve(undefined),
  ]);
  const pictures = new Map(pictured.map((asset) => [asset.name, asset]));
  const video = found && videoFitsCard(cardTitle, found.title) && !junkVideo(found.title) ? found : undefined;
  const pages = new Map(read.filter((entry): entry is readonly [string, string] => entry[1] !== null));
  // 找到的讲解视频排进出处（出处里能点开），有封面的直接配成一块图。
  const clip: FoundSource[] = video ? [{ title: video.title, url: video.url, site: video.by ?? (video.provider === "bilibili" ? "哔哩哔哩" : "YouTube"), excerpt: `讲解视频${video.by ? `，${video.by}` : ""}${video.duration ? `，${Math.round(video.duration / 60)} 分钟` : ""}` }] : [];
  // 哪几篇原文有配图（读网页头，几秒内没回的当没有）：报告里插照片只挑这些，不让一块图落空。
  const numbered = numberSources([known, clip, ...searched], pages, input.devices);
  const checks = fast ? FAST_IMAGE_CHECKS : IMAGE_CHECKS;
  const checkMs = fast ? FAST_IMAGE_CHECK_MS : IMAGE_CHECK_MS;
  const imaged = await Promise.all(numbered.map((source, at) => (at < checks && !VIDEO_URL.test(source.url) && !VENDOR_PAGE.test(source.url) ? fetchPageMeta(source.url, checkMs).then((meta) => !!meta.image, () => false) : Promise.resolve(false))));
  const sources: MaterialSource[] = numbered.map((source, at) => (imaged[at] ? { ...source, image: true } : source));
  const urlOf = (n: number) => sources.find((source) => source.n === n && (source.image || VIDEO_URL.test(source.url)))?.url;
  const clipN = video ? sources.find((source) => sameUrl(source.url) === sameUrl(video.url))?.n : undefined;
  // B 站的封面服务器取不到：没封面也配成一块视频，App 按 BV 号自己取封面。
  const playable = video && clipN && (video.poster || video.provider === "bilibili");
  if (playable) pictures.set("讲解视频", { key: `video|${video.url}`, name: "讲解视频", type: "video", kind: "photo", src: video.poster ?? "", ratio: 16 / 9, found: true, from: video.provider, link: video.url });
  const shown: Presentation = { genre, ...(video && clipN ? { video: { n: clipN, title: video.title, ...(playable ? { pic: "讲解视频" } : {}) } } : {}), ...(plan.chart ? { chart: plan.chart.what } : {}) };

  // 图一写完就去取图、排版，不等全文：取到了下一次推送就带上。
  let markdown = "";
  const plates: (ComposedLayout | null)[] = [];
  let finalPlates: ComposedLayout[] = [];
  const building: Promise<void>[] = [];
  const messages = reportMessages(input, sources, [...pictures.values()].filter((asset) => asset.type !== "video"), shown);
  // 根据只算给模型的材料，不算写法说明：说明里那句「这篇要一张数据图：…吃饭 16.8…」是照卡排的计划，抄着卡上的数。
  const written = messages.filter((message) => message.role === "user").map((message) => (typeof message.content === "string" ? message.content : "")).join("\n");
  // 有【你自己的数】时，卡上抄的他的数（写卡那时的，可能旧了、取整了）不算根据：图和正文里他的数要对上账
  // 之前查到的笔记里也抄着写卡那时的数（「账本现在三笔：吃饭 16.8…」），一起不算：他的数只认【你自己的数】。
  // 讲解卡上的数是文章里的事实，照样算根据；只有讲他自己的数的卡（track）卡上抄的才不算。
  const material = input.own && input.job === "track" ? written.replace(`【要讲的事】\n${input.card}`, "").replace(input.thread ? `【之前查到的】\n${input.thread.slice(0, THREAD_CHARS)}` : "\u0000", "") : written;
  const startPlates = () => {
    const written = plateSources(markdown);
    for (let at = building.length; at < written.length; at++) {
      plates[at] = null;
      // 图里有材料里没有的数（凑齐一条占比时自己补的）：不画，dropFailedPlates 连那一段一起去掉。
      if (!groundedPlate(written[at]!, material)) {
        building.push(Promise.resolve());
        continue;
      }
      building.push(buildPlate(checkPlateTitle(written[at]!, material, stageOk(input.own)), input.kind, urlOf, pictures, { versus: input.job === "decide" }).then((layout) => {
        plates[at] = layout;
        deps.onText?.(markdown, plates);
      }));
    }
  };
  // 正文一律不开思考：写出来的一样能用。要什么、怎么排已经在定呈现那一步想好了。
  for await (const event of streamChat(deps.model, deps.env, { messages, noThinking: true, meter: deps.meter })) {
    if (event.type !== "text") continue;
    markdown += event.text;
    startPlates();
    deps.onText?.(markdown, plates);
  }
  markdown = tidyReport(markdown, sources.map((source) => source.n));
  if (!markdown) throw new Error("模型没写出东西");
  startPlates();
  await Promise.all(building);
  // 次数、时长、钱在材料里对不上原样的句子删掉（模型自己数的「最短的三晚」、记错的 2410 万）。
  markdown = checkSuperlatives(dropStageDurations(groundOwnNumbers(groundNumbers(markdown, material), input.own), input.own), input.own, formatLocalISO(input.now, input.timezone).slice(0, 10));
  markdown = checkPatterns(markdown, input.own, formatLocalISO(input.now, input.timezone).slice(0, 10));
  // 后端补一块图，只在模型没画数据图时：讲他自己的数的，最近几天画成柱子（长期页那份数）；
  // 正文讲了前后两个数的，拿这两个原数补一块前后变化，插在那段后面（change-plate.ts，只在有根据时补）。
  // 找到了对题的讲解视频、模型却没放：放在讲到视频、教程的那段后面，没有就放在第一段后面。
  // 视频排在图前面（视频 > 数据图 > 照片），先插视频再看要不要补数据图。
  const shownClip = shown.video;
  const placed = shownClip && plateSources(markdown).some((raw, at) => plates[at] && (raw.includes(`"${shownClip.pic ?? "\u0000"}"`) || new RegExp(`"photo"\\s*:\\s*\\[?\\s*${shownClip.n}\\b`).test(raw)));
  const additions = [
    shownClip && !placed ? () => insertPlate(markdown, JSON.stringify(shownClip.pic ? { pics: [shownClip.pic] } : { photo: [shownClip.n] }), markdown.split("\n\n").findIndex((paragraph) => !/^(```|#)/.test(paragraph) && /视频|教程|演示|讲解|实测/.test(paragraph))) : undefined,
    // 他自己的数（长期页那份）只要带了就画，模型画了别的前后变化、两边对比也画；它自己画过一串数（series）才不补。
    () => (input.ownPlate ? (hasSeriesPlate(markdown, plates) ? undefined : insertPlate(markdown, input.ownPlate)) : hasDataPlate(markdown, plates) ? undefined : (changePlate(markdown, material) ?? planChange(markdown, plan.chart?.what, material) ?? materialChange(markdown, material))),
  ];
  for (const addition of additions) {
    const added = addition?.();
    if (!added) continue;
    const layout = await buildPlate(added.raw, input.kind, urlOf, pictures);
    if (layout) {
      markdown = added.markdown;
      plates.splice(added.index, 0, layout);
    }
  }
  // 排不出来的图连同正文里那一段一起去掉：plates 和 ```plate 段按顺序一一对上，App 不用跳过空的。
  ({ markdown, plates: finalPlates } = dropFailedPlates(markdown, plates, input.job === "decide"));
  markdown = checkLeaders(markdown);
  markdown = fixRelativeDays(textFirst(markdown), formatLocalISO(input.now, input.timezone).slice(0, 10));
  markdown = dropUnsupportedCites(markdown, sources);
  const renumbered = renumberSources(markdown, sources);
  markdown = renumbered.markdown;
  return {
    report: { markdown, sources: citedSources(markdown, renumbered.sources), ...(finalPlates.length ? { plates: finalPlates } : {}), at: new Date().toISOString() },
    stats: { fast, genre, ...(video ? { video: video.title } : {}), ...(wantsVideo ? { videoAsked: clipAsk!.q } : {}), queries: plan.queries, read: pages.size, sources: sources.length, pictures: pictures.size, ms: Date.now() - started },
  };
}
