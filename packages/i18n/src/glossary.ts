/**
 * 术语表（../glossary.json）和每种语言的说话方式（../voice/<语言>.md）。两样都直接拼进提示词，
 * 术语表里 check 为 true 的词还会在自动检查里硬查。
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { TargetLang } from "./languages.ts";

export interface Term {
  zh: string;
  /** 译文里必须出现给定译法（否则只是告诉模型）。 */
  check: boolean;
  note: string;
  /** 所有语言都一样（名字）。 */
  all?: string;
  en?: string | string[];
  ja?: string | string[];
  ko?: string | string[];
  es?: string | string[];
  "zh-Hant"?: string | string[];
}

const PACKAGE_DIR = fileURLToPath(new URL("..", import.meta.url));

export function loadGlossary(path = `${PACKAGE_DIR}glossary.json`): Term[] {
  const parsed = JSON.parse(readFileSync(path, "utf8")) as { terms: Term[] };
  return parsed.terms;
}

/**
 * 固定译法：整句正好是这句就用这里的，不调模型。系统通用的按钮（模型会把「保存」翻成「完了」），
 * 还有人工定过的句子：译文不在字表里直接改，改了下次重翻会被盖掉。
 */
export type Fixed = Map<string, Partial<Record<TargetLang, string>>>;

export function loadFixed(path = `${PACKAGE_DIR}glossary.json`): Fixed {
  const parsed = JSON.parse(readFileSync(path, "utf8")) as { fixed?: ({ zh: string } & Partial<Record<TargetLang, string>>)[] };
  return new Map((parsed.fixed ?? []).map(({ zh, ...rest }) => [zh, rest]));
}

/**
 * 句子里提到按钮（「请先点“管理订阅”」）要和按钮本身叫法一样：固定译法里两个字以上、术语表没有的，
 * 也当术语交给模型，只提示不硬查。一个字的（好）太常见，不算。
 */
export function fixedTerms(fixed: Fixed, terms: Term[]): Term[] {
  const known = new Set(terms.map((term) => term.zh));
  return [...fixed]
    .filter(([zh]) => zh.length >= 2 && !known.has(zh))
    .map(([zh, byLang]) => ({ zh, check: false, note: "App 里的按钮或页面名。句子里提到它时用同样的叫法。", ...byLang }));
}

export function loadVoice(lang: TargetLang, dir = `${PACKAGE_DIR}voice`): string {
  return readFileSync(`${dir}/${lang}.md`, "utf8").trim();
}

/** 这个词在这种语言里能接受的写法，第一个是首选。没给就是空。 */
export function renderings(term: Term, lang: TargetLang): string[] {
  const value = term.all ?? term[lang];
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

/**
 * 原文里出现了哪些术语。长的先匹配，「Sofy Plus」算一个，不再单独算「Sofy」。
 */
export function termsIn(text: string, terms: Term[]): Term[] {
  const sorted = [...terms].sort((a, b) => b.zh.length - a.zh.length);
  let rest = text;
  const found: Term[] = [];
  for (const term of sorted) {
    if (!rest.includes(term.zh)) continue;
    found.push(term);
    rest = rest.split(term.zh).join(" ");
  }
  return found;
}

/** 拼进提示词的那一段：只列这一批原文里出现过的词。 */
export function glossaryLines(terms: Term[], lang: TargetLang): string {
  const lines = terms
    .map((term) => {
      const forms = renderings(term, lang);
      if (forms.length === 0) return null;
      return `- ${term.zh} → ${forms[0]}${term.check ? " (always)" : " (when used in this sense)"}: ${term.note}`;
    })
    .filter((line): line is string => line !== null);
  return lines.length > 0 ? lines.join("\n") : "(no glossary terms in this batch)";
}

/** 译文里有没有用对术语（只查 check 为 true 的）。返回没用上的那些。 */
export function missingTerms(source: string, translated: string, terms: Term[], lang: TargetLang): { term: Term; want: string }[] {
  const lower = translated.toLowerCase();
  return termsIn(source, terms)
    .filter((term) => term.check)
    .map((term) => ({ term, forms: renderings(term, lang) }))
    .filter(({ forms }) => forms.length > 0 && !forms.some((form) => lower.includes(form.toLowerCase())))
    .map(({ term, forms }) => ({ term, want: forms[0]! }));
}
