/**
 * Sofy 的六种语言。开发时只写简体中文，其余五种由这里的流程翻。
 * 手机是这六种以外的语言时 App 显示英文，App Store 的主语言也是英文（美国）。
 */

/** 源语言：所有文案先用它写。 */
export const SOURCE_LANG = "zh-Hans";

export const TARGET_LANGS = ["en", "ja", "ko", "es", "zh-Hant"] as const;
export type TargetLang = (typeof TARGET_LANGS)[number];

export interface LanguageInfo {
  /** 给模型看的名字。 */
  name: string;
  /** App Store Connect 的语言代码；第一个是主用的。 */
  store: string[];
  /** 安卓 res 目录的后缀（values-xx）。英文是兜底语言，放在不带后缀的 values/。 */
  android: string;
  /** 要不要分单复数：中文、日文、韩文不分。 */
  plural: boolean;
  /** 这种语言的文字里应该出现哪些字（拿来查是不是翻成了别的语言）。 */
  script: RegExp;
}

export const LANGUAGES: Record<TargetLang, LanguageInfo> = {
  en: { name: "English (US)", store: ["en-US", "en-GB", "en-AU", "en-CA"], android: "", plural: true, script: /\p{Script=Latin}/u },
  ja: { name: "Japanese", store: ["ja"], android: "ja", plural: false, script: /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u },
  ko: { name: "Korean", store: ["ko"], android: "ko", plural: false, script: /\p{Script=Hangul}/u },
  es: { name: "Spanish (Latin America, neutral)", store: ["es-MX"], android: "b+es+419", plural: true, script: /\p{Script=Latin}/u },
  "zh-Hant": { name: "Traditional Chinese (Taiwan)", store: ["zh-Hant"], android: "zh-rTW", plural: false, script: /\p{Script=Han}/u },
};

export function isTargetLang(value: string): value is TargetLang {
  return (TARGET_LANGS as readonly string[]).includes(value);
}

/** 命令行 --lang ja,ko 这种写法；不给就是全部五种。 */
export function parseLangs(raw: string | undefined): TargetLang[] {
  if (!raw) return [...TARGET_LANGS];
  const langs = raw.split(",").map((part) => part.trim()).filter(Boolean);
  for (const lang of langs) if (!isTargetLang(lang)) throw new Error(`不认识的语言 ${lang}，只有 ${TARGET_LANGS.join("、")}`);
  return langs as TargetLang[];
}

/** 汉字、假名、韩文：用来判断一句话里有没有要翻的字。 */
export const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

/** 中文专用的全角标点和括号：英文、西语、韩文里一个都不该有。只有占位符加这些的句子（{type}，{size}、《%@》）也得翻。 */
export const ZH_PUNCT = /[，。！？：；「」『』（）、【】《》]/;
