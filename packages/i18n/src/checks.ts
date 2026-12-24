/**
 * 译文的自动检查。error 会让这一句回去重修，修完还不过就标成待复查（提审前必须清掉）；
 * warn 只记在报告里（主要是长度，留给排版检查那一步看截图）。
 * 检查之前先做一遍不改意思的排版整理：英文和西语的直引号换成弯引号、... 换成 …、首尾空白跟原文一致。
 */
import { missingTerms, type Term } from "./glossary.ts";
import { CJK, ZH_PUNCT, type TargetLang } from "./languages.ts";
import { tokensIn, type Neutral } from "./placeholders.ts";

export interface Issue {
  level: "error" | "warn";
  message: string;
}

/** 一句译文：不分单复数时只有 text；分的时候是 one 和 other（都是带记号的中间形式）。 */
export type Draft = { text: string } | { one: string; other: string };

export function draftForms(draft: Draft): string[] {
  return "text" in draft ? [draft.text] : [draft.one, draft.other];
}

const HAN = /\p{Script=Han}/u;
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const HANGUL = /\p{Script=Hangul}/u;
const EMOJI = /\p{Extended_Pictographic}/u;

const BANNED: Partial<Record<TargetLang, RegExp[]>> = {
  en: [/\bunlock(s|ed|ing)?\b/i, /\bjourneys?\b/i, /\bempower/i, /\belevat(e|es|ed|ing)\b/i, /\bseamless(ly)?\b/i, /\bembark/i, /\bdelv(e|es|ing)\b/i, /\bdive in\b/i, /\boops\b/i],
  es: [/desbloque/i, /empodera/i, /\bpotencia (tu|tus)\b/i, /\btu viaje\b/i],
};

/** 译文里不该有的中文标点。占位符的名字都是英文字母，整句拿来查就行。 */
export function punctuationIssue(lang: TargetLang, text: string): string | null {
  if ((lang === "en" || lang === "es" || lang === "ko") && ZH_PUNCT.test(text)) return "用了中文的全角标点";
  if (lang === "ja" && /[，；]/.test(text)) return "日文里用了中文的逗号或分号";
  return null;
}

/** 不改意思的排版整理。 */
export function tidy(text: string, lang: TargetLang, source: string): string {
  let out = text.trim();
  const lead = /^\s*/.exec(source)?.[0] ?? "";
  // 中文的全角标点自带间距：原文以「，」「：」结尾的分隔符，译成 ", " 时后面那个空格是标点的一部分，留着。
  const spaced = /[，、；：]$/.test(source) && /[,;:] $/.test(text);
  const trail = spaced ? " " : (/\s*$/.exec(source)?.[0] ?? "");
  out = out.replace(/\.\.\./g, "…");
  if (lang === "en" || lang === "es") {
    out = out.replace(/(\p{L})'(\p{L})/gu, "$1’$2").replace(/(\p{L})'(\s|$|[.,!?])/gu, "$1’$2");
    out = out.replace(/"([^"]*)"/g, "“$1”");
  }
  return `${lead}${out}${trail}`;
}

/** 显示宽度：汉字、假名、韩文算 2，其余算 1。 */
function width(text: string): number {
  let total = 0;
  for (const char of text) total += CJK.test(char) ? 2 : 1;
  return total;
}

function graphemes(text: string): number {
  return [...new Intl.Segmenter().segment(text)].length;
}

export interface CheckInput {
  lang: TargetLang;
  /** 原文（带记号的中间形式）。 */
  source: Neutral;
  draft: Draft;
  terms: Term[];
  maxLength?: number;
  /** 分单复数时代表数量的那个记号：one 那一句可以不写它。 */
  pluralToken?: string | null;
}

export function checkDraft(input: CheckInput): Issue[] {
  const { lang, source, draft } = input;
  const issues: Issue[] = [];
  const error = (message: string) => issues.push({ level: "error", message });
  const warn = (message: string) => issues.push({ level: "warn", message });
  const forms = "text" in draft ? [{ name: "text", text: draft.text }] : [{ name: "one", text: draft.one }, { name: "other", text: draft.other }];
  const sourceHasWords = CJK.test(source.text.replace(/\{[^}]*\}/g, ""));
  const sourceTokens = tokensIn(source.text);

  for (const form of forms) {
    const label = forms.length > 1 ? `（${form.name}）` : "";
    const text = form.text;
    if (!text.trim()) {
      error(`译文是空的${label}`);
      continue;
    }
    // 占位符：个数一样、不多不少。分单复数时 one 那句可以不写数量。
    const got = tokensIn(text);
    const need = form.name === "one" && input.pluralToken ? sourceTokens.filter((token) => token !== input.pluralToken) : sourceTokens;
    for (const token of new Set(need)) {
      const want = need.filter((item) => item === token).length;
      const have = got.filter((item) => item === token).length;
      if (have < want) error(`少了占位符 ${token}${label}`);
      if (have > want) error(`占位符 ${token} 多写了${label}`);
    }
    for (const token of new Set(got)) if (!sourceTokens.includes(token) && !(form.name === "one" && token === input.pluralToken)) error(`多了原文没有的占位符 ${token}${label}`);

    const words = text.replace(/\{[^}]*\}/g, "");
    if (sourceHasWords) {
      if ((lang === "en" || lang === "es") && CJK.test(words)) error(`译文里还有中日韩文字${label}`);
      if (lang === "ja" && (!/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(words) || HANGUL.test(words))) error(`不像日文${label}`);
      if (lang === "ko" && (!HANGUL.test(words) || KANA.test(words) || HAN.test(words))) error(`不像韩文（要有韩文字母，不要汉字、假名）${label}`);
      if (lang === "zh-Hant" && (!HAN.test(words) || KANA.test(words) || HANGUL.test(words))) error(`不像中文${label}`);
      // 日文的单位和量词常常就是同一个汉字（分、件、月），几个字以内只用汉字的不算没翻。
      const sharedKanji = lang === "ja" && /^[\p{Script=Han}\s]{1,4}$/u.test(words.trim());
      if (lang !== "zh-Hant" && !sharedKanji && words.trim() === source.text.replace(/\{[^}]*\}/g, "").trim()) error(`没翻，和原文一样${label}`);
    }
    const punctuation = punctuationIssue(lang, words);
    if (punctuation) error(`${punctuation}${label}`);
    for (const pattern of BANNED[lang] ?? []) if (pattern.test(words)) error(`用了不许用的词 ${pattern.source}${label}`);
    if (EMOJI.test(words) && !EMOJI.test(source.text)) error(`加了原文没有的表情${label}`);
    for (const { want } of missingTerms(source.text, text, input.terms, lang)) error(`术语没按术语表写，应该用「${want}」${label}`);

    if (input.maxLength !== undefined) {
      const length = graphemes(text.replace(/\{[^}]*\}/g, "0000"));
      if (length > input.maxLength) error(`超过 ${input.maxLength} 个字符（现在 ${length}）${label}`);
    }
    const sourceLines = source.text.split("\n").length;
    if (text.split("\n").length !== sourceLines) warn(`换行和原文不一样（原文 ${sourceLines} 行）${label}`);
    const sourceWidth = width(source.text);
    const ratio = lang === "en" || lang === "es" ? 2.5 : 1.8;
    if (width(text) > sourceWidth * ratio + 6) warn(`比原文长很多（宽 ${width(text)}，原文 ${sourceWidth}），排版时留意${label}`);
  }
  return issues;
}

export function hasErrors(issues: Issue[]): boolean {
  return issues.some((issue) => issue.level === "error");
}
