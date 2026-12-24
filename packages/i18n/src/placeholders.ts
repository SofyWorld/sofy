/**
 * 占位符：苹果字表里是 %@、%lld、%1$@ 这种，后端和网页的消息里是 {when} 这种。
 * 给模型看之前统一换成 {1}、{when} 这样的记号，翻完再换回去：模型只需要原样保留花括号里的东西，
 * 苹果那边语序变了（日文常把后一个参数提前）就自动改成带序号的 %2$@。
 */

export type PlaceholderStyle = "apple" | "icu";

export interface Placeholder {
  /** 给模型看的记号：苹果按参数序号 {1}、{2}，ICU 用原名 {when}。 */
  token: string;
  /** 数字可以分单复数，文字不行。 */
  kind: "number" | "text";
  /** 苹果：去掉 % 和序号以后剩下的部分（lld、@、.1f），换回去时用。ICU 为空。 */
  spec: string;
}

export interface Neutral {
  style: PlaceholderStyle;
  /** 占位符换成记号以后的文本。 */
  text: string;
  /** 按记号去重，序号或名字从小到大。 */
  placeholders: Placeholder[];
  /** 苹果：原文里有没有写成带序号的 %1$@。 */
  positional: boolean;
  /** 苹果：原文里有 %%，换回去时把单个 % 写回 %%。 */
  escapedPercent: boolean;
}

const APPLE_SPEC = /%(?:(\d+)\$)?([-+ #0']*(?:\d+|\*)?(?:\.(?:\d+|\*))?(?:hh|h|ll|l|q|L|z|t|j)?[@dDiuUxXoOfFeEgGcCsSpaA]|#@[A-Za-z_]\w*@|%)/g;
const NUMBER_CONVERSION = /[dDiuUxXoOfFeEgGaA]$/;
const ICU_ARG = /\{\s*([A-Za-z_][\w.]*)\s*(?:,\s*(number|date|time)\s*(?:,[^{}]*)?)?\}/g;
const ICU_COMPLEX = /\{\s*[A-Za-z_][\w.]*\s*,\s*(plural|select|selectordinal)\s*,/;
const NUMBER_NAME = /(^n$|^num|count$|^count|^days?$|^hours?$|^minutes?$|^times$|^total$|^left$|^amount$)/i;

export function neutralize(text: string, style: PlaceholderStyle): Neutral {
  return style === "apple" ? neutralizeApple(text) : neutralizeIcu(text);
}

function neutralizeApple(text: string): Neutral {
  const found = new Map<number, Placeholder>();
  let next = 1;
  let positional = false;
  let escapedPercent = false;
  const out = text.replace(APPLE_SPEC, (_match, index: string | undefined, body: string) => {
    if (body === "%") {
      escapedPercent = true;
      return "%";
    }
    let arg: number;
    if (index) {
      positional = true;
      arg = Number(index);
    } else {
      arg = next;
      next += 1;
    }
    const token = `{${arg}}`;
    if (!found.has(arg)) found.set(arg, { token, kind: body.startsWith("#@") || !NUMBER_CONVERSION.test(body) ? "text" : "number", spec: body });
    return token;
  });
  const placeholders = [...found.entries()].sort((a, b) => a[0] - b[0]).map(([, value]) => value);
  return { style: "apple", text: out, placeholders, positional, escapedPercent };
}

function neutralizeIcu(text: string): Neutral {
  if (ICU_COMPLEX.test(text)) throw new Error(`源文本里别写 plural、select，直接用 {count}，单复数由翻译流程补：${text}`);
  const found = new Map<string, Placeholder>();
  const out = text.replace(ICU_ARG, (_match, name: string, type: string | undefined) => {
    const token = `{${name}}`;
    if (!found.has(name)) found.set(name, { token, kind: type === "number" || NUMBER_NAME.test(name) ? "number" : "text", spec: "" });
    return token;
  });
  const placeholders = [...found.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, value]) => value);
  return { style: "icu", text: out, placeholders, positional: false, escapedPercent: false };
}

/** 模型交回来的文本里出现的记号（按出现顺序，重复的也算）。 */
export function tokensIn(text: string): string[] {
  return text.match(/\{[A-Za-z0-9_.]+\}/g) ?? [];
}

/** 把记号换回原来的占位符。 */
export function restore(text: string, neutral: Neutral, style: PlaceholderStyle): string {
  if (style === "icu") return text;
  const byToken = new Map(neutral.placeholders.map((placeholder) => [placeholder.token, placeholder]));
  const order = tokensIn(text).filter((token) => byToken.has(token)).map((token) => Number(token.slice(1, -1)));
  const positional = neutral.positional || !order.every((arg, index) => arg === index + 1);
  let out = neutral.escapedPercent ? text.replace(/%/g, "%%") : text;
  out = out.replace(/\{(\d+)\}/g, (match, digits: string) => {
    const placeholder = byToken.get(match);
    if (!placeholder) return match;
    return positional ? `%${digits}$${placeholder.spec}` : `%${placeholder.spec}`;
  });
  return out;
}

/** 两段文本的占位符是不是一一对上（个数和种类都一样）。 */
export function samePlaceholders(source: Neutral, translated: string): { ok: boolean; missing: string[]; extra: string[] } {
  const want = source.placeholders.map((placeholder) => placeholder.token);
  const sourceCounts = countTokens(tokensIn(source.text));
  const gotCounts = countTokens(tokensIn(translated));
  const missing: string[] = [];
  const extra: string[] = [];
  for (const token of want) {
    const expected = sourceCounts.get(token) ?? 1;
    const got = gotCounts.get(token) ?? 0;
    if (got < expected) missing.push(token);
    if (got > expected) extra.push(token);
  }
  for (const token of gotCounts.keys()) if (!want.includes(token)) extra.push(token);
  return { ok: missing.length === 0 && extra.length === 0, missing, extra };
}

function countTokens(tokens: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
  return counts;
}

/** 是个数（可以是 1 也可以是别的）：整数，后面不跟百分号。小数和百分比不分单复数。 */
export function isCount(neutral: Neutral, placeholder: Placeholder): boolean {
  if (placeholder.kind !== "number") return false;
  if (placeholder.spec && !/[dDiuU]$/.test(placeholder.spec)) return false;
  return !neutral.text.includes(`${placeholder.token}%`);
}

/**
 * 能分单复数的那个数。消息：一句里正好一个数。苹果：整句只有这一个参数，因为字表顶层的单复数按唯一的参数选；
 * 两个参数以上要一个个参数分（substitutions），这里不做，交给措辞（「{1} of {2}」）。
 */
export function pluralToken(neutral: Neutral): string | null {
  const counts = neutral.placeholders.filter((placeholder) => isCount(neutral, placeholder));
  if (counts.length !== 1) return null;
  if (neutral.style === "apple" && neutral.placeholders.length !== 1) return null;
  return counts[0]!.token;
}
