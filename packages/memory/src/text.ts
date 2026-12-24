/**
 * 文本处理：全文检索的切分、查询构造、token 估算。
 *
 * 中文没有空格，FTS5 的 unicode61 分词会把一整句当成一个词。这里在写入索引前把每个汉字（以及假名、韩文）
 * 用空格隔开，查询时按相邻两字组成短语去匹配。不依赖 trigram 分词器，所以在任何带 FTS5 的 SQLite 上都能用。
 */

import { promptLangName, spokenLang, type Lang } from "@sofy/i18n/lang";

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const CJK_GLOBAL = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;

/** 单独出现时没有检索价值的字。 */
const CJK_STOP = new Set("的了是我你他她它们吗呢吧啊呀哦嗯在和就也都很还要会能这那有个一不没".split(""));
const LATIN_STOP = new Set([
  "the", "a", "an", "and", "or", "to", "of", "in", "on", "at", "is", "are", "was", "were", "be", "it", "i", "you",
  "he", "she", "we", "they", "my", "your", "me", "do", "did", "does", "that", "this", "for", "with", "about", "what",
]);

export function hasCjk(text: string): boolean {
  return CJK.test(text);
}

/** 写入全文索引前的切分。 */
export function segmentForIndex(text: string): string {
  return text.toLowerCase().replace(CJK_GLOBAL, (char) => ` ${char} `).replace(/\s+/g, " ").trim();
}

function quote(phrase: string): string {
  return `"${phrase.replace(/"/g, '""')}"`;
}

/**
 * 把一句话变成 FTS5 的 MATCH 表达式：汉字按相邻两字组成短语，英文按词，全部 OR 起来，
 * 命中越多 bm25 越靠前。没有可检索的内容时返回 null。
 */
export function buildMatchQuery(text: string, maxTerms = 24): string | null {
  const terms = new Set<string>();
  const lowered = text.toLowerCase();
  for (const run of lowered.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+/gu) ?? []) {
    const chars = [...run];
    if (chars.length === 1) {
      const [only] = chars;
      if (only && !CJK_STOP.has(only)) terms.add(quote(only));
      continue;
    }
    for (let index = 0; index + 1 < chars.length; index++) {
      const first = chars[index];
      const second = chars[index + 1];
      if (!first || !second || (CJK_STOP.has(first) && CJK_STOP.has(second))) continue;
      terms.add(quote(`${first} ${second}`));
    }
  }
  for (const word of lowered.match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) ?? []) {
    if (hasCjk(word) || word.length < 2 || LATIN_STOP.has(word)) continue;
    terms.add(quote(word));
  }
  if (terms.size === 0) return null;
  return [...terms].slice(0, maxTerms).join(" OR ");
}

/** 粗估 token：汉字约一字一个，其余约四个字符一个。只用于预算，不求精确。 */
export function estimateTokens(text: string): number {
  const cjk = text.match(CJK_GLOBAL)?.length ?? 0;
  const rest = text.length - cjk;
  return cjk + Math.ceil(rest / 4);
}

/** 写入时记下语言，渲染和翻译时用。只区分中文和其他。 */
export function detectLang(text: string): "zh" | "en" {
  return /\p{Script=Han}/u.test(text) ? "zh" : "en";
}

/**
 * 提示词里那一句：新记的东西用他的语言写（日语、英语用户的记忆全被写成了中文，记忆页上给他看的也是中文）。
 * 哪种语言由 @sofy/i18n 看他说的话来认（引号里引别人的话不算）；一句都认不出来（「ok」「哈哈」）就用 fallback，SofyAgent 传界面语言。
 */
export function languageLine(text: string, fallback: Lang = "zh-Hans"): string {
  const spoken = spokenLang(text.split("\n"), fallback);
  if (spoken === "zh-Hans") return "他说话用中文：新记和改写的条目都用中文写。";
  const heard = spoken === "other" ? "他说话用的不是中文" : `他说话用${promptLangName(spoken)}`;
  return `${heard}：新记和改写的每一条（text、detail，这段对话的 title 和 summary，给他看的 note）都用${promptLangName(spoken)}写，不要翻成中文；人名、地名照他的写法。这些会原样显示在他的记忆页上。`;
}

/**
 * 这句话里有没有提到这个称呼。英文按词边界匹配，避免 "Al" 命中 "also"；中文直接包含。
 */
export function mentions(text: string, alias: string): boolean {
  const needle = alias.trim().toLowerCase();
  if (needle.length === 0) return false;
  const haystack = text.toLowerCase();
  if (hasCjk(needle)) return haystack.includes(needle);
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, "u").test(haystack);
}

export function truncate(text: string, max: number): string {
  const chars = [...text];
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join("")}…`;
}

export function charLength(text: string): number {
  return [...text].length;
}
