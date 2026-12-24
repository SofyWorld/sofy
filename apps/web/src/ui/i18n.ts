/**
 * 网页版给人看的字：原文只写简体中文（messages/zh-Hans.json），其余五种由写这句的线程在会话里翻好写进同一个目录
 * 界面语言跟着浏览器，六种以外的一律英文。
 */
import { messageTable, type MessageValues } from "@sofy/i18n/format";
import { intlLocale, langFromLocale, type Lang } from "@sofy/i18n/lang";
import source from "../../messages/zh-Hans.json" with { type: "json" };
import en from "../../messages/en.json" with { type: "json" };
import es from "../../messages/es.json" with { type: "json" };
import ja from "../../messages/ja.json" with { type: "json" };
import ko from "../../messages/ko.json" with { type: "json" };
import zhHant from "../../messages/zh-Hant.json" with { type: "json" };

export type MessageId = keyof typeof source;

const table = messageTable<MessageId>(source, { en, ja, ko, es, "zh-Hant": zhHant });

/** 浏览器的语言设置（地址里带 ?lang=en 可以临时换，截图、自查用）。 */
function deviceLocale(): string {
  const forced = typeof location === "undefined" ? null : new URLSearchParams(location.search).get("lang");
  if (forced) return forced;
  if (typeof navigator === "undefined") return "zh-Hans";
  return navigator.languages?.[0] ?? navigator.language ?? "zh-Hans";
}

const device = deviceLocale();

/** 界面语言：六种之一。 */
export const lang: Lang = langFromLocale(device);

/** 格式化日期、数字用的地区：浏览器正好是这种语言就照浏览器的（英国用户看 28 Oct）。 */
export const locale: string = intlLocale(lang, device);

export function t(id: MessageId, values?: MessageValues): string {
  return table(lang, id, values);
}

/** 中文、日文用全角标点。 */
export const fullWidth = lang === "zh-Hans" || lang === "zh-Hant" || lang === "ja";

/** 名字接一句话（花销：今天超了 14 元；Spending: Over by $14 today）。 */
export function labeled(label: string, text: string): string {
  return `${label}${fullWidth ? "：" : ": "}${text}`;
}
