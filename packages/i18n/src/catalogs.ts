/**
 * 仓库里所有要翻的字表，统一成一个样子给命令行用：苹果的 .xcstrings（apps/ 下面）和后端、网页的 messages 目录。
 * 新加一份字表不用登记，放进去就会被找到。
 */
import { readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { punctuationIssue } from "./checks.ts";
import { plistContext, shouldSkip } from "./context.ts";
import type { Output } from "./engine.ts";
import type { TargetLang } from "./languages.ts";
import { applyMessage, findMessageDirs, icuText, loadMessages, messageStatus, saveMessages, type MessageCatalog } from "./messages.ts";
import type { PlaceholderStyle } from "./placeholders.ts";
import { applyOutput, parseCatalog, pruneStale, serializeCatalog, sourceText, statusOf, translatable, type Catalog, type Status } from "./xcstrings.ts";

export interface CatalogEntry {
  key: string;
  /** 原文；null 是这一条没法自动翻（比如按设备分的说法）。 */
  source: string | null;
  context?: string;
  maxLength?: number;
  adapt?: boolean;
  /** 不用翻：Xcode 标了不翻、代码里已经没有了。 */
  skip: boolean;
}

export interface CatalogFile {
  kind: "xcstrings" | "messages";
  /** 相对仓库根目录。 */
  rel: string;
  style: PlaceholderStyle;
  entries(): CatalogEntry[];
  status(key: string, lang: TargetLang): Status;
  /** 已经翻好、不分单复数的译文（给别的字表复用）。 */
  plainTranslation(key: string, lang: TargetLang): string | undefined;
  /** 每种语言里各种译法（检查占位符用）。 */
  translations(key: string, lang: TargetLang): string[];
  apply(key: string, lang: TargetLang, output: Output, ok: boolean, countToken: string | null): void;
  /** 删掉代码里已经没有的条目（只有苹果字表有这回事），返回删了几条。 */
  prune(): number;
  save(): void;
  dirty: boolean;
}

/** 苹果字表里离线演示数据（App Store 截图用的对话、卡片、记忆）的 key 前缀：各语言按 voice/<语言>.md 里的人设另写，不直译。 */
export const DEMO_PREFIX = "demo.";

/**
 * 记的是翻好了，译文里却还留着中文的标点：算待复查。以前只有占位符加标点的句子照抄了原文，
 * 英文里就出现了「%@，%@」「《%@》」，这样 todo 会重新列出来，提审前的检查也拦得住。
 */
function reviewed(status: Status, lang: TargetLang, translations: string[]): Status {
  return status === "translated" && translations.some((text) => punctuationIssue(lang, text)) ? "needs_review" : status;
}

function writeAtomic(path: string, text: string) {
  writeFileSync(`${path}.tmp`, text);
  renameSync(`${path}.tmp`, path);
}

class XcstringsFile implements CatalogFile {
  readonly kind = "xcstrings" as const;
  readonly style = "apple" as const;
  readonly rel: string;
  readonly #path: string;
  readonly #catalog: Catalog;
  dirty = false;

  constructor(root: string, path: string) {
    this.#path = path;
    this.rel = relative(root, path);
    this.#catalog = parseCatalog(readFileSync(path, "utf8"));
  }

  get catalog(): Catalog {
    return this.#catalog;
  }

  entries(): CatalogEntry[] {
    const plist = basename(this.#path) === "InfoPlist.xcstrings";
    return Object.entries(this.#catalog.strings).map(([key, entry]) => {
      const context = [entry.comment, plist ? plistContext(key) : undefined].filter(Boolean).join(" ");
      return {
        key,
        source: sourceText(key, entry, this.#catalog.sourceLanguage),
        ...(context ? { context } : {}),
        ...(key.startsWith(DEMO_PREFIX) ? { adapt: true } : {}),
        skip: !translatable(entry),
      };
    });
  }

  status(key: string, lang: TargetLang): Status {
    const entry = this.#catalog.strings[key];
    return entry ? reviewed(statusOf(entry, lang), lang, this.translations(key, lang)) : "missing";
  }

  plainTranslation(key: string, lang: TargetLang): string | undefined {
    const unit = this.#catalog.strings[key]?.localizations?.[lang]?.stringUnit;
    return unit?.state === "translated" && !punctuationIssue(lang, unit.value) ? unit.value : undefined;
  }

  translations(key: string, lang: TargetLang): string[] {
    const local = this.#catalog.strings[key]?.localizations?.[lang];
    if (!local) return [];
    const out: string[] = [];
    if (local.stringUnit) out.push(local.stringUnit.value);
    for (const variant of Object.values(local.variations?.plural ?? {})) if (variant.stringUnit) out.push(variant.stringUnit.value);
    for (const variant of Object.values(local.variations?.device ?? {})) if (variant.stringUnit) out.push(variant.stringUnit.value);
    return out;
  }

  apply(key: string, lang: TargetLang, output: Output, ok: boolean): void {
    applyOutput(this.#catalog, key, lang, output, ok);
    this.dirty = true;
  }

  prune(): number {
    const removed = pruneStale(this.#catalog);
    if (removed > 0) this.dirty = true;
    return removed;
  }

  save(): void {
    if (!this.dirty) return;
    writeAtomic(this.#path, serializeCatalog(this.#catalog));
    this.dirty = false;
  }
}

class MessagesFile implements CatalogFile {
  readonly kind = "messages" as const;
  readonly style = "icu" as const;
  readonly rel: string;
  readonly #catalog: MessageCatalog;
  dirty = false;

  constructor(root: string, dir: string) {
    this.rel = relative(root, dir);
    this.#catalog = loadMessages(dir);
  }

  entries(): CatalogEntry[] {
    return Object.entries(this.#catalog.source).map(([key, source]) => ({
      key,
      source: source.text,
      ...(source.context ? { context: source.context } : {}),
      ...(source.maxLength !== undefined ? { maxLength: source.maxLength } : {}),
      ...(source.adapt ? { adapt: true } : {}),
      skip: false,
    }));
  }

  status(key: string, lang: TargetLang): Status {
    return reviewed(messageStatus(this.#catalog, key, lang), lang, this.translations(key, lang));
  }

  plainTranslation(key: string, lang: TargetLang): string | undefined {
    if (this.status(key, lang) !== "translated") return undefined;
    const text = this.#catalog.targets[lang][key];
    return text && !text.includes(", plural,") ? text : undefined;
  }

  translations(key: string, lang: TargetLang): string[] {
    const text = this.#catalog.targets[lang][key];
    return text === undefined ? [] : [text];
  }

  apply(key: string, lang: TargetLang, output: Output, ok: boolean, countToken: string | null): void {
    applyMessage(this.#catalog, key, lang, icuText(output, countToken), ok);
    this.dirty = true;
  }

  prune(): number {
    return 0;
  }

  save(): void {
    if (!this.dirty) return;
    saveMessages(this.#catalog);
    this.dirty = false;
  }
}

function findXcstrings(dir: string): string[] {
  const found: string[] = [];
  const walk = (current: string) => {
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        if (!shouldSkip(path) && !entry.name.endsWith(".xcodeproj")) walk(path);
      } else if (entry.name.endsWith(".xcstrings")) found.push(path);
    }
  };
  walk(dir);
  return found.sort();
}

/** 找出仓库里所有的字表。only 是路径片段，只要路径里带它的。 */
export function loadCatalogs(root: string, only?: string): CatalogFile[] {
  const files: CatalogFile[] = [
    ...findXcstrings(join(root, "apps")).map((path) => new XcstringsFile(root, path)),
    ...[...findMessageDirs(join(root, "apps"), shouldSkip), ...findMessageDirs(join(root, "packages"), shouldSkip)].map((dir) => new MessagesFile(root, dir)),
  ];
  return only ? files.filter((file) => file.rel.includes(only)) : files;
}
