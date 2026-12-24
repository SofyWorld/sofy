/**
 * 后端和网页的消息（以后安卓的 strings.xml 也从这里导出）：一个目录一套，目录名叫 messages。
 *
 *   zh-Hans.json  原文。值是一句话，或者 { "text", "context", "maxLength", "adapt" }：
 *                 { "paywall.title": "试用额度用完了，订阅以后接着用",
 *                   "goal.daysLeft": { "text": "还有 {count} 天", "context": "目标卡上，离截止还有几天" } }
 *   en.json 等    译文，key 一样，值是一句话；分单复数的写成 "{count, plural, one {…} other {…}}"。
 *                 由翻译流程写，别手改（要改译法就改术语表、说话方式或 context 再 --redo 重翻；非要一字不差的写进 glossary.json 的 fixed）。
 *   _state.json   每种语言每条翻的时候原文的哈希和状态（translated / needs_review），原文一改就知道要重翻。
 *
 * 占位符一律写成 {名字}。数量叫 count 或 xxxCount（days、minutes、total 这种也算数），一句里只有一个数时流程会给英文、西语补单复数。
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Output } from "./engine.ts";
import { SOURCE_LANG, TARGET_LANGS, type TargetLang } from "./languages.ts";
import type { Status } from "./xcstrings.ts";

export interface MessageSource {
  text: string;
  context?: string;
  maxLength?: number;
  adapt?: boolean;
}

export interface MessageState {
  hash: string;
  state: "translated" | "needs_review";
}

export interface MessageCatalog {
  dir: string;
  source: Record<string, MessageSource>;
  targets: Record<TargetLang, Record<string, string>>;
  state: Record<TargetLang, Record<string, MessageState>>;
}

function readJson<T>(path: string, fallback: T): T {
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as T) : fallback;
}

export function loadMessages(dir: string): MessageCatalog {
  const raw = readJson<Record<string, string | MessageSource>>(join(dir, `${SOURCE_LANG}.json`), {});
  const source: Record<string, MessageSource> = {};
  for (const [id, value] of Object.entries(raw)) source[id] = typeof value === "string" ? { text: value } : value;
  const targets = {} as MessageCatalog["targets"];
  for (const lang of TARGET_LANGS) targets[lang] = readJson<Record<string, string>>(join(dir, `${lang}.json`), {});
  const state = readJson<MessageCatalog["state"]>(join(dir, "_state.json"), {} as MessageCatalog["state"]);
  for (const lang of TARGET_LANGS) state[lang] ??= {};
  return { dir, source, targets, state };
}

function writeAtomic(path: string, text: string) {
  writeFileSync(`${path}.tmp`, text);
  renameSync(`${path}.tmp`, path);
}

/** 译文和状态按原文的顺序写，原文里已经没有的删掉。 */
export function saveMessages(catalog: MessageCatalog): void {
  const ids = Object.keys(catalog.source);
  const state: Record<string, Record<string, MessageState>> = {};
  for (const lang of TARGET_LANGS) {
    const ordered: Record<string, string> = {};
    const langState: Record<string, MessageState> = {};
    for (const id of ids) {
      const text = catalog.targets[lang][id];
      if (text !== undefined) ordered[id] = text;
      const entry = catalog.state[lang][id];
      if (entry) langState[id] = entry;
    }
    if (Object.keys(ordered).length > 0 || existsSync(join(catalog.dir, `${lang}.json`))) writeAtomic(join(catalog.dir, `${lang}.json`), `${JSON.stringify(ordered, null, 2)}\n`);
    state[lang] = langState;
  }
  writeAtomic(join(catalog.dir, "_state.json"), `${JSON.stringify(state, null, 2)}\n`);
}

/** 原文和说明的哈希：改了原文或说明就要重翻。 */
export function sourceHash(source: MessageSource): string {
  return createHash("sha256").update(`${source.text}\u0000${source.context ?? ""}`).digest("hex").slice(0, 16);
}

export function messageStatus(catalog: MessageCatalog, id: string, lang: TargetLang): Status {
  const source = catalog.source[id];
  const text = catalog.targets[lang][id];
  const entry = catalog.state[lang][id];
  if (!source || text === undefined || !entry) return "missing";
  if (entry.hash !== sourceHash(source)) return "missing";
  return entry.state === "needs_review" ? "needs_review" : "translated";
}

/** 分单复数的译文写成 ICU 的 plural。 */
export function icuText(output: Output, countToken: string | null): string {
  if ("text" in output) return output.text;
  const name = (countToken ?? "{count}").slice(1, -1);
  return `{${name}, plural, one {${output.one}} other {${output.other}}}`;
}

export function applyMessage(catalog: MessageCatalog, id: string, lang: TargetLang, text: string, ok: boolean): void {
  const source = catalog.source[id];
  if (!source) throw new Error(`${catalog.dir} 里没有 ${id}`);
  catalog.targets[lang][id] = text;
  catalog.state[lang][id] = { hash: sourceHash(source), state: ok ? "translated" : "needs_review" };
}

/** 找出仓库里所有的消息目录（名叫 messages、里面有 zh-Hans.json）。 */
export function findMessageDirs(root: string, skip: (path: string) => boolean): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const path = join(dir, entry.name);
      if (skip(path)) continue;
      if (entry.name === "messages" && existsSync(join(path, `${SOURCE_LANG}.json`))) found.push(path);
      walk(path);
    }
  };
  walk(root);
  return found;
}
