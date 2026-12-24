/**
 * 后端给人看的固定文案：系统小字、推送、卡片上的字、错误提示、邮件、法务页……
 * 原文只写简体中文，放在 messages/zh-Hans.json，其余五种是译文。
 * 用哪种语言见 SofyAgent 的 textLang（跟着他说的话）和 uiLang（跟着手机）；HTTP 接口的报错看请求头（requestLang）。
 */
import { messageTable, type MessageValues } from "@sofy/i18n/format";
import { langFromLocale, type Lang } from "@sofy/i18n/lang";
import source from "../../messages/zh-Hans.json" with { type: "json" };
import en from "../../messages/en.json" with { type: "json" };
import es from "../../messages/es.json" with { type: "json" };
import ja from "../../messages/ja.json" with { type: "json" };
import ko from "../../messages/ko.json" with { type: "json" };
import zhHant from "../../messages/zh-Hant.json" with { type: "json" };

export type MessageId = keyof typeof source;

export const t = messageTable<MessageId>(source, { en, ja, ko, es, "zh-Hant": zhHant });

/** 中文、日文用全角标点。 */
const fullWidth = (lang: Lang) => lang === "zh-Hans" || lang === "zh-Hant" || lang === "ja";

/** 把几段短语接成一行（明天 15:00，星巴克）：中文用逗号，日文用顿号，其余用英文逗号。 */
export function joinPhrases(lang: Lang, parts: string[]): string {
  return parts.join(lang === "ja" ? "、" : fullWidth(lang) ? "，" : ", ");
}

/** 把几样并列的东西接起来（周一「读第三章」、周三「模考」）：中文、日文用顿号，其余用逗号。 */
export function joinItems(lang: Lang, items: string[]): string {
  return items.join(fullWidth(lang) ? "、" : ", ");
}

/** 名字接一句话（花销：今天超了 14 元；Spending: Over by $14 today）。 */
export function labeled(lang: Lang, label: string, text: string): string {
  return `${label}${fullWidth(lang) ? "：" : ": "}${text}`;
}

/** 句号。 */
export function period(lang: Lang): string {
  return fullWidth(lang) ? "。" : ".";
}

/** 词和词之间的空格：中文、日文不空，其余空一格。 */
export function wordSpace(lang: Lang): string {
  return fullWidth(lang) ? "" : " ";
}

/** 几句话接成一段：中文、日文直接接，其余句子之间空一格。 */
export function joinSentences(lang: Lang, sentences: string[]): string {
  return sentences.join(wordSpace(lang));
}

/**
 * HTTP 请求里他的界面语言：Accept-Language 的第一个（App 和浏览器都会带，App 带的就是它界面用的语言）。
 * 没带的（手表、老客户端、curl）照旧用中文。
 */
export function requestLang(request: Request): Lang {
  const first = request.headers.get("accept-language")?.split(",")[0]?.split(";")[0]?.trim();
  return first && first !== "*" ? langFromLocale(first) : "zh-Hans";
}

/**
 * 要给他看的错误（登录、订阅……）：message 是中文原文，日志里看；交给他时用 forPerson 按他的语言写。
 */
export class PersonError extends Error {
  readonly id: MessageId;
  readonly values: MessageValues;

  constructor(id: MessageId, values: MessageValues = {}) {
    super(t("zh-Hans", id, values));
    this.id = id;
    this.values = values;
  }

  forPerson(lang: Lang): string {
    return t(lang, this.id, this.values);
  }
}
