import type { Lang } from "@sofy/i18n/lang";
import { simplified } from "../shelf/cards/titles.ts";

/**
 * 搜索词、搜到的结果是哪种文字：以前带年月那遍不管什么语言都加「2026年10月」，英文搜拉面也加，
 * 搜偏到别的街区；结果也不分语言，东京的活动一半是德文、法文页面，简体问题拿到的大半是繁体。
 * 只分文字，不猜语言：英文和西语都是拉丁字母，分不开也不用分。
 */
export type Script = "hans" | "hant" | "ja" | "ko" | "latin";

export function scriptOf(text: string): Script {
  if (/[぀-ヿ]/.test(text)) return "ja";
  if (/[가-힯]/.test(text)) return "ko";
  const han = text.match(/[一-鿿]+/g)?.join("") ?? "";
  if (!han) return "latin";
  return simplified(han) === han ? "hans" : "hant";
}

/** 他说话用的语言对应的文字。 */
export function scriptOfLang(lang: Lang): Script {
  switch (lang) {
    case "zh-Hans":
      return "hans";
    case "zh-Hant":
      return "hant";
    case "ja":
      return "ja";
    case "ko":
      return "ko";
    default:
      return "latin";
  }
}

/**
 * 他读得懂这条结果吗：只把明显不是他那种文字的往后放，不删。
 * 日文用户看到只有汉字的标题分不出中日，算读得懂；繁体用户读得懂简体。
 */
export function readableFor(target: Script, text: string): boolean {
  const script = scriptOf(text);
  switch (target) {
    case "latin":
      return script === "latin";
    case "hans":
      return script === "hans";
    case "hant":
      return script === "hant" || script === "hans";
    case "ja":
      return script !== "latin" && script !== "ko";
    case "ko":
      return script === "ko";
  }
}

/** 年月、月日按哪种写法：拉丁字母的搜索词按他的语言（西语用户写 octubre），汉字的跟着他（只有汉字的日文搜索词也算日文）。 */
function dateLocale(query: string, lang: Lang): string {
  const script = scriptOf(query);
  if (script === "latin") return lang === "es" ? "es" : "en";
  const own = scriptOfLang(lang);
  const chosen = own !== "latin" && (script === "hans" || script === "hant") ? own : script;
  return { hans: "zh-CN", hant: "zh-TW", ja: "ja-JP", ko: "ko-KR", latin: "en" }[chosen];
}

/** 「2026年10月」「October 2026」「2026년 10월」：带年月再搜一遍时加在搜索词后面。 */
export function monthWords(query: string, lang: Lang, at: Date, timezone: string): string {
  return new Intl.DateTimeFormat(dateLocale(query, lang), { year: "numeric", month: "long", timeZone: timezone }).format(at);
}

/** 「10月30日」「October 30」「30 de octubre」：后台查那件事那天的消息时加在搜索词后面。 */
export function dayWords(query: string, lang: Lang, at: Date, timezone: string): string {
  return new Intl.DateTimeFormat(dateLocale(query, lang), { month: "long", day: "numeric", timeZone: timezone }).format(at);
}

const STOP_WORDS = new Set(["the", "and", "for", "with", "near", "best", "what", "how", "who", "vs", "versus", "from", "about", "today", "this", "that", "are", "you", "your", "can", "should", "does", "good"]);

/** 搜索词里拿来找相关段落的词：拉丁字母按词，汉字、假名按两个字一组。 */
export function queryTerms(query: string): string[] {
  const terms = new Set<string>();
  const lower = query.toLowerCase();
  for (const word of lower.match(/[a-z0-9][a-z0-9'+.-]*/g) ?? []) {
    if (word.length >= 2 && !STOP_WORDS.has(word)) terms.add(word);
  }
  for (const run of lower.match(/[぀-ヿ一-鿿가-힯]+/g) ?? []) {
    if (run.length === 1) terms.add(run);
    for (let index = 0; index + 1 < run.length; index++) terms.add(run.slice(index, index + 2));
  }
  return [...terms];
}
