/**
 * 苹果的字表（.xcstrings）。Xcode 编译时把代码里的中文收进来，这里只往里填译文、改状态，不加不删 key
 * （--prune 时才删 Xcode 标成 stale、代码里已经没有的）。
 *
 * 写回去的格式照 Xcode 自己的写法（两格缩进、"key" : value、对象的键按字母排、空对象中间空一行、
 * 斜杠不转义、末尾一个换行），Xcode 再保存时不会整份重排，diff 只有改了的那几行。
 */
import type { Output } from "./engine.ts";
import { SOURCE_LANG, TARGET_LANGS, type TargetLang } from "./languages.ts";

export interface StringUnit {
  state: string;
  value: string;
}

export interface Localization {
  stringUnit?: StringUnit;
  variations?: { plural?: Record<string, Localization>; device?: Record<string, Localization> };
  substitutions?: Record<string, unknown>;
}

export interface Entry {
  comment?: string;
  extractionState?: string;
  shouldTranslate?: boolean;
  localizations?: Record<string, Localization>;
}

export interface Catalog {
  sourceLanguage: string;
  strings: Record<string, Entry>;
  version: string;
  [key: string]: unknown;
}

export function parseCatalog(text: string): Catalog {
  const catalog = JSON.parse(text) as Catalog;
  if (typeof catalog !== "object" || catalog === null || typeof catalog.strings !== "object") throw new Error("不是字表（没有 strings）");
  return catalog;
}

/** 照 Xcode 的写法输出。 */
export function serializeCatalog(catalog: Catalog): string {
  return `${write(catalog, "", true)}\n`;
}

function write(value: unknown, indent: string, sortKeys: boolean): string {
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  const inner = `${indent}  `;
  if (Array.isArray(value)) {
    if (value.length === 0) return `[\n\n${indent}]`;
    return `[\n${value.map((item) => `${inner}${write(item, inner, true)}`).join(",\n")}\n${indent}]`;
  }
  const object = value as Record<string, unknown>;
  // strings 下面的 key 保持文件里原来的顺序（Xcode 排中文 key 的规则和字母序不一样），别的对象按字母排。
  const keys = Object.keys(object).filter((key) => object[key] !== undefined);
  if (sortKeys) keys.sort(compareKeys);
  if (keys.length === 0) return `{\n\n${indent}}`;
  return `{\n${keys.map((key) => `${inner}${JSON.stringify(key)} : ${write(object[key], inner, key !== "strings")}`).join(",\n")}\n${indent}}`;
}

function compareKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** 这一条的原文：源语言那份写了就用它（key 不是原文的情况，比如权限说明），没写就是 key 本身。 */
export function sourceText(key: string, entry: Entry, sourceLanguage: string): string | null {
  const local = entry.localizations?.[sourceLanguage];
  if (!local) return key;
  if (local.stringUnit) return local.stringUnit.value;
  const plural = local.variations?.plural;
  if (plural) return plural.other?.stringUnit?.value ?? null;
  // 按设备分（iPhone、Mac 不同说法）的先不自动翻。
  return null;
}

export type Status = "translated" | "needs_review" | "missing";

/** 一条在某种语言里的状态。 */
export function statusOf(entry: Entry, lang: TargetLang): Status {
  const local = entry.localizations?.[lang];
  if (!local) return "missing";
  const units: StringUnit[] = [];
  if (local.stringUnit) units.push(local.stringUnit);
  for (const variant of Object.values(local.variations?.plural ?? {})) if (variant.stringUnit) units.push(variant.stringUnit);
  for (const variant of Object.values(local.variations?.device ?? {})) if (variant.stringUnit) units.push(variant.stringUnit);
  if (units.length === 0) return "missing";
  if (units.some((unit) => unit.state === "needs_review" || unit.state === "stale")) return "needs_review";
  if (units.some((unit) => unit.state === "new" || !unit.value)) return "missing";
  return "translated";
}

/** 要不要翻：标了不翻的、Xcode 标成 stale 的（代码里已经没有了）不翻。 */
export function translatable(entry: Entry): boolean {
  return entry.shouldTranslate !== false && entry.extractionState !== "stale";
}

/** 把译文写进字表。ok 为 false 的标成 needs_review。 */
export function applyOutput(catalog: Catalog, key: string, lang: TargetLang, output: Output, ok: boolean): void {
  const entry = catalog.strings[key];
  if (!entry) throw new Error(`字表里没有 ${key}`);
  const state = ok ? "translated" : "needs_review";
  const localization: Localization =
    "text" in output
      ? { stringUnit: { state, value: output.text } }
      : { variations: { plural: { one: { stringUnit: { state, value: output.one } }, other: { stringUnit: { state, value: output.other } } } } };
  entry.localizations = { ...(entry.localizations ?? {}), [lang]: localization };
}

/** 没有字可翻的（只有占位符、数字、符号）或者原文不是中文的（名字、品牌）：各语言照抄原文。 */
export function copyThrough(catalog: Catalog, key: string, lang: TargetLang, text: string): void {
  applyOutput(catalog, key, lang, { text }, true);
}

/** 删掉 Xcode 标成 stale 的条目（代码里已经没有了）。返回删了几条。 */
export function pruneStale(catalog: Catalog): number {
  let removed = 0;
  for (const [key, entry] of Object.entries(catalog.strings)) {
    if (entry.extractionState === "stale") {
      delete catalog.strings[key];
      removed += 1;
    }
  }
  return removed;
}

/** 字表本身的毛病（不联网）：源语言不对、译文里的占位符和原文对不上之类，由 check.ts 统一查。 */
export function catalogLangs(catalog: Catalog): { source: string; targets: readonly TargetLang[] } {
  return { source: catalog.sourceLanguage || SOURCE_LANG, targets: TARGET_LANGS };
}
