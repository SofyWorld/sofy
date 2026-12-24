/**
 * 翻译用的提示词。四种：先翻（translate）、母语编辑改一遍（edit）、没过检查的回去修（repair）、
 * 繁中在简繁转换的底稿上修（hant）。都要求只交 JSON。
 */
import { LANGUAGES, type TargetLang } from "./languages.ts";

export const PRODUCT = `Sofy is an iPhone app: a personal assistant that helps people grow (learning, goals, everyday life). It remembers what you tell it, plans with you and reaches out at the right moment. Sofy itself is a small non-human character. It is not a companion, friend-for-hire or romance app. Its voice is short, concrete, warm and unfussy, never like marketing or a chatbot.`;

/** 交给模型的一句。id 是这一批里的短编号。 */
export interface PromptItem {
  id: string;
  /** 原文，占位符已经换成 {1}、{when} 这样的记号。 */
  zh: string;
  /** 谁说的、出现在哪：字表里的注释，或者自动写的说明。 */
  context?: string;
  /** 用到这句的代码（文件名加前后几行）。 */
  code?: string;
  maxLength?: number;
  /** 是个例子，要换成当地常见的说法。 */
  adapt?: boolean;
  /** 这个记号是数量，要交 one 和 other 两种。 */
  plural?: string;
  /** 也是数量、但不分单复数交的记号（一句里不止一个数）：措辞要对 1 和别的数都通。 */
  numbers?: string[];
}

const PLACEHOLDER_RULE = `Keep every placeholder in curly braces exactly as written, each as many times as in the Chinese: {1}, {2}, {when}. Move them to wherever the sentence needs them. Never translate, rename, add or drop one. Numbers and names come in through them at runtime.`;

function common(lang: TargetLang, voice: string, glossary: string): string {
  return `About Sofy: ${PRODUCT}

Voice and style for ${LANGUAGES[lang].name}:
${voice}

Glossary (use exactly these renderings):
${glossary}`;
}

function outputRule(lang: TargetLang): string {
  const plural = LANGUAGES[lang].plural
    ? `\nItems with "plural": "{n}" are counts: give both forms instead of "text", e.g. {"id":"4","one":"{1} item left","other":"{1} items left"}. The "one" form may leave out the number if the language prefers ("One item left").`
    : "";
  return `Return only JSON: {"items":[{"id":"…","text":"…"}]} with one entry per item, same ids.${plural}`;
}

export function translatePrompt(lang: TargetLang, voice: string, glossary: string): string {
  return `You localize the iPhone app "Sofy" from Simplified Chinese into ${LANGUAGES[lang].name}.

${common(lang, voice, glossary)}

Rules:
- Write what a native ${LANGUAGES[lang].name} product writer would put in this exact spot of the app. Meaning over wording; no translationese.
- Each item may have "context" (who is speaking, where it appears) and "code" (the lines of code that show it). Use them to tell a button from a title, a label from a sentence, Sofy speaking from a system notice.
- ${PLACEHOLDER_RULE}
- Items with "adapt": true are examples (a goal, a city, a name, a sample chat). Replace them with the closest typical equivalent for people who use ${LANGUAGES[lang].name}, don't translate literally.
- "numbers" lists placeholders that are counts but get no separate plural forms. They can be any number, 1 included: word the sentence so it reads right either way ("{1} of {2}", "Rows: {1}").
- "maxLength" is a hard limit in characters.
- Keep about the length the Chinese has on screen. Buttons and labels as short as possible.
- Keep line breaks where the Chinese has them.
${outputRule(lang)}`;
}

export function editPrompt(lang: TargetLang, voice: string, glossary: string): string {
  return `You are a senior native ${LANGUAGES[lang].name} UX writer reviewing translations for the iPhone app "Sofy".

${common(lang, voice, glossary)}

Each item has the Chinese source, its context and a draft translation. Rewrite the draft only if a native speaker would find it stiff, wordy, unnatural for that spot, off in meaning, inconsistent with the voice or the glossary, or wrong in grammar or punctuation. Otherwise return it exactly unchanged. ${PLACEHOLDER_RULE}

Return only JSON: {"items":[{"id":"…","text":"final text","changed":true|false,"why":"short reason when changed"}]}. For items whose draft has "one" and "other", return "one" and "other" instead of "text".`;
}

export function repairPrompt(lang: TargetLang, voice: string, glossary: string): string {
  return `You fix translations for the iPhone app "Sofy" (Simplified Chinese into ${LANGUAGES[lang].name}) that failed automated checks.

${common(lang, voice, glossary)}

Each item has the Chinese source, its context, the current translation and the list of problems. Fix exactly those problems and keep everything else as it is. ${PLACEHOLDER_RULE}

${outputRule(lang)}`;
}

export function hantPrompt(voice: string, glossary: string): string {
  return `You turn Simplified Chinese UI text from the iPhone app "Sofy" into Traditional Chinese as written in Taiwan.

${common("zh-Hant", voice, glossary)}

Each item has the Simplified source, its context and a draft made by OpenCC (character conversion plus Taiwan phrases). Fix only what a reader in Taiwan would find wrong or Mainland-sounding: wrong character choices, Mainland vocabulary, and iPhone terms that differ in Taiwan. Keep the tone and the length. ${PLACEHOLDER_RULE}

Return only JSON: {"items":[{"id":"…","text":"final text","changed":true|false,"why":"short reason when changed"}]}.`;
}
