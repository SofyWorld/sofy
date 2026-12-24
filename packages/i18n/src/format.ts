/**
 * 后端和网页显示消息用的格式化：只认 {name} 和单复数 {count, plural, one {…} other {…}}，
 * 分支里可以再写 {name}，# 代表那个数。不依赖 Node，Worker 和浏览器里都能用。
 */

import { intlLocale, type Lang } from "./lang.ts";
import type { TargetLang } from "./languages.ts";

export type MessageValues = Record<string, string | number>;

/**
 * 一套消息（messages 目录）的取字函数：t(lang, id, values)。原文是 zh-Hans.json 读进来的样子（值是一句话或带说明的对象），
 * 译文是各语言的 json。还没翻的先用英文，英文也没有就用中文原文，不会显示出 id。
 */
export function messageTable<Id extends string>(
  source: Record<Id, string | { text: string }>,
  translations: Record<TargetLang, Partial<Record<Id, string>>>,
): (lang: Lang, id: Id, values?: MessageValues) => string {
  const original = Object.fromEntries(Object.entries<string | { text: string }>(source).map(([id, value]) => [id, typeof value === "string" ? value : value.text])) as Record<Id, string>;
  return (lang, id, values = {}) => {
    const template = lang === "zh-Hans" ? original[id] : (translations[lang][id] ?? translations.en[id] ?? original[id]);
    return formatMessage(template, values, intlLocale(lang));
  };
}

export function formatMessage(template: string, values: MessageValues, locale: string): string {
  let out = "";
  let index = 0;
  while (index < template.length) {
    const open = template.indexOf("{", index);
    if (open < 0) {
      out += template.slice(index);
      break;
    }
    out += template.slice(index, open);
    const close = matchingBrace(template, open);
    if (close < 0) {
      out += template.slice(open);
      break;
    }
    out += formatArgument(template.slice(open + 1, close), values, locale);
    index = close + 1;
  }
  return out;
}

function matchingBrace(text: string, open: number): number {
  let depth = 0;
  for (let index = open; index < text.length; index++) {
    if (text[index] === "{") depth += 1;
    else if (text[index] === "}") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function formatArgument(body: string, values: MessageValues, locale: string): string {
  const comma = body.indexOf(",");
  const name = (comma < 0 ? body : body.slice(0, comma)).trim();
  const value = values[name];
  if (comma < 0) return value === undefined ? `{${name}}` : formatValue(value, locale);
  const rest = body.slice(comma + 1);
  const second = rest.indexOf(",");
  const type = (second < 0 ? rest : rest.slice(0, second)).trim();
  if (type !== "plural" || second < 0) return value === undefined ? `{${name}}` : formatValue(value, locale);
  const count = typeof value === "number" ? value : Number(value);
  const branches = parseBranches(rest.slice(second + 1));
  const category = new Intl.PluralRules(locale).select(count);
  const branch = branches.get(`=${count}`) ?? branches.get(category) ?? branches.get("other") ?? "";
  const number = Number.isFinite(count) ? new Intl.NumberFormat(locale).format(count) : String(value ?? "");
  return formatMessage(branch, values, locale).replace(/#/g, number);
}

function parseBranches(text: string): Map<string, string> {
  const branches = new Map<string, string>();
  let index = 0;
  while (index < text.length) {
    const open = text.indexOf("{", index);
    if (open < 0) break;
    const key = text.slice(index, open).trim();
    const close = matchingBrace(text, open);
    if (close < 0) break;
    if (key) branches.set(key, text.slice(open + 1, close));
    index = close + 1;
  }
  return branches;
}

function formatValue(value: string | number, locale: string): string {
  return typeof value === "number" ? new Intl.NumberFormat(locale).format(value) : value;
}
