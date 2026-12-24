/**
 * 翻译一批句子：英文、日文、韩文、西语先翻、再让模型当母语编辑改一遍；繁中先用 OpenCC 转、再让模型修。
 * 之后做自动检查，没过的回去修一次，还不过就交回去标成待复查。每一批翻完马上回调，调用方当场存盘，
 * 中途停下（比如超了预算）已经花钱翻好的不会丢。
 */
import { checkDraft, hasErrors, tidy, type Draft, type Issue } from "./checks.ts";
import { glossaryLines, termsIn, type Term } from "./glossary.ts";
import { toTaiwan } from "./hant.ts";
import { LANGUAGES, type TargetLang } from "./languages.ts";
import type { JsonModel } from "./model.ts";
import { isCount, neutralize, pluralToken, restore, type Neutral, type PlaceholderStyle } from "./placeholders.ts";
import { editPrompt, hantPrompt, repairPrompt, translatePrompt, type PromptItem } from "./prompts.ts";

/** 要翻的一句。 */
export interface Unit {
  /** 全局唯一，比如「字表路径#key」。 */
  id: string;
  /** 原文，平台自己的写法（苹果 %@，消息 {when}）。 */
  source: string;
  style: PlaceholderStyle;
  /** 谁说的、出现在哪。 */
  context?: string;
  /** 用到这句的代码。 */
  code?: string;
  maxLength?: number;
  adapt?: boolean;
}

/** 译文，平台自己的写法。 */
export type Output = { text: string } | { one: string; other: string };

export interface UnitResult {
  unit: Unit;
  lang: TargetLang;
  output: Output;
  /** 过了检查；没过的写回去标成待复查。 */
  ok: boolean;
  issues: Issue[];
  /** 母语编辑改了的话，改的理由。 */
  edited?: string;
  /** 回去修过一次。 */
  repaired?: boolean;
}

export interface EngineOptions {
  model: JsonModel;
  terms: Term[];
  voice: (lang: TargetLang) => string;
  /** 一批最多几句。 */
  batchSize?: number;
  /** 同时几个请求。 */
  concurrency?: number;
  /** 每翻完一批调一次，用来存盘。 */
  onResults?: (results: UnitResult[]) => void;
  log?: (line: string) => void;
}

interface Prepared {
  unit: Unit;
  neutral: Neutral;
  plural: string | null;
  terms: Term[];
}

/** 一批的大小：句数和字数都不超。 */
const BATCH_CHARS = 7000;

/** 每种语言要翻的句子不一样（有的已经翻过），所以按语言分开交。 */
export interface Job {
  lang: TargetLang;
  units: Unit[];
}

export function translateUnits(units: Unit[], langs: TargetLang[], options: EngineOptions): Promise<UnitResult[]> {
  return translateJobs(
    langs.map((lang) => ({ lang, units })),
    options,
  );
}

export async function translateJobs(jobs: Job[], options: EngineOptions): Promise<UnitResult[]> {
  const prepare = (unit: Unit): Prepared => {
    const neutral = neutralize(unit.source, unit.style);
    return { unit, neutral, plural: pluralToken(neutral), terms: termsIn(neutral.text, options.terms) };
  };
  const tasks: (() => Promise<UnitResult[]>)[] = [];
  for (const job of jobs) for (const batch of batches(job.units.map(prepare), options.batchSize ?? 20)) tasks.push(() => runBatch(job.lang, batch, options));
  const results: UnitResult[] = [];
  let done = 0;
  await pool(tasks, options.concurrency ?? 4, (batchResults) => {
    results.push(...batchResults);
    options.onResults?.(batchResults);
    done += 1;
    options.log?.(`[翻译] ${done}/${tasks.length} 批`);
  });
  return results;
}

function batches(items: Prepared[], size: number): Prepared[][] {
  const out: Prepared[][] = [];
  let current: Prepared[] = [];
  let chars = 0;
  for (const item of items) {
    const length = item.neutral.text.length + (item.unit.context?.length ?? 0) + (item.unit.code?.length ?? 0) + 40;
    if (current.length > 0 && (current.length >= size || chars + length > BATCH_CHARS)) {
      out.push(current);
      current = [];
      chars = 0;
    }
    current.push(item);
    chars += length;
  }
  if (current.length > 0) out.push(current);
  return out;
}

async function pool<T>(tasks: (() => Promise<T>)[], concurrency: number, onDone: (value: T) => void): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const task = tasks[next++]!;
      onDone(await task());
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, worker));
}

function promptItem(prepared: Prepared, id: string, lang: TargetLang): PromptItem {
  const { unit, neutral } = prepared;
  const numbers = neutral.placeholders.filter((placeholder) => isCount(neutral, placeholder) && placeholder.token !== prepared.plural).map((placeholder) => placeholder.token);
  return {
    id,
    zh: neutral.text,
    ...(unit.context ? { context: unit.context } : {}),
    ...(unit.code ? { code: unit.code } : {}),
    ...(unit.maxLength !== undefined ? { maxLength: unit.maxLength } : {}),
    ...(unit.adapt ? { adapt: true } : {}),
    ...(LANGUAGES[lang].plural && prepared.plural ? { plural: prepared.plural } : {}),
    ...(LANGUAGES[lang].plural && numbers.length > 0 ? { numbers } : {}),
  };
}

interface Reply {
  draft: Draft;
  changed?: boolean;
  why?: string;
}

/** 读模型交回来的 items。缺的、格式不对的用 fallback 里的（没有就是空，后面检查会拦）。 */
function readReply(reply: unknown, ids: string[], fallback?: Map<string, Draft>): Map<string, Reply> {
  const out = new Map<string, Reply>();
  const items = typeof reply === "object" && reply !== null && Array.isArray((reply as { items?: unknown }).items) ? ((reply as { items: unknown[] }).items) : [];
  for (const raw of items) {
    if (typeof raw !== "object" || raw === null) continue;
    const item = raw as Record<string, unknown>;
    const id = String(item.id ?? "");
    if (!ids.includes(id)) continue;
    let draft: Draft | null = null;
    if (typeof item.one === "string" && typeof item.other === "string") draft = { one: item.one, other: item.other };
    else if (typeof item.text === "string") draft = { text: item.text };
    if (!draft) continue;
    out.set(id, { draft, ...(typeof item.changed === "boolean" ? { changed: item.changed } : {}), ...(typeof item.why === "string" && item.why ? { why: item.why } : {}) });
  }
  for (const id of ids) if (!out.has(id)) out.set(id, { draft: fallback?.get(id) ?? { text: "" } });
  return out;
}

function tidyDraft(draft: Draft, lang: TargetLang, source: string): Draft {
  return "text" in draft ? { text: tidy(draft.text, lang, source) } : { one: tidy(draft.one, lang, source), other: tidy(draft.other, lang, source) };
}

async function runBatch(lang: TargetLang, batch: Prepared[], options: EngineOptions): Promise<UnitResult[]> {
  const ids = batch.map((_, index) => String(index + 1));
  const items = batch.map((prepared, index) => promptItem(prepared, ids[index]!, lang));
  const terms = [...new Set(batch.flatMap((prepared) => prepared.terms))];
  const glossary = glossaryLines(terms, lang);
  const voice = options.voice(lang);

  let replies: Map<string, Reply>;
  if (lang === "zh-Hant") {
    const base = new Map(items.map((item) => [item.id, { text: toTaiwan(item.zh) } as Draft]));
    const reply = await options.model.json(hantPrompt(voice, glossary), JSON.stringify({ items: items.map((item) => ({ ...item, draft: (base.get(item.id) as { text: string }).text })) }));
    replies = readReply(reply, ids, base);
  } else {
    const first = readReply(await options.model.json(translatePrompt(lang, voice, glossary), JSON.stringify({ items })), ids);
    const drafts = new Map([...first].map(([id, reply]) => [id, reply.draft]));
    const reviewed = await options.model.json(editPrompt(lang, voice, glossary), JSON.stringify({ items: items.map((item) => ({ ...item, draft: draftJson(drafts.get(item.id)!) })) }));
    replies = readReply(reviewed, ids, drafts);
  }

  const results = batch.map((prepared, index): UnitResult & { draft: Draft } => {
    const reply = replies.get(ids[index]!)!;
    const draft = tidyDraft(reply.draft, lang, prepared.neutral.text);
    const issues = checkDraft({ lang, source: prepared.neutral, draft, terms: prepared.terms, ...(prepared.unit.maxLength !== undefined ? { maxLength: prepared.unit.maxLength } : {}), pluralToken: prepared.plural });
    return { unit: prepared.unit, lang, draft, output: { text: "" }, ok: !hasErrors(issues), issues, ...(reply.changed && reply.why ? { edited: reply.why } : {}) };
  });

  // 没过检查的回去修一次。
  const failing = results.map((result, index) => ({ result, index })).filter(({ result }) => !result.ok);
  if (failing.length > 0) {
    const repairIds = failing.map(({ index }) => ids[index]!);
    const reply = await options.model.json(
      repairPrompt(lang, voice, glossary),
      JSON.stringify({ items: failing.map(({ result, index }) => ({ ...items[index]!, current: draftJson(result.draft), problems: result.issues.filter((issue) => issue.level === "error").map((issue) => issue.message) })) }),
    );
    const fixed = readReply(reply, repairIds, new Map(failing.map(({ result, index }) => [ids[index]!, result.draft])));
    for (const { result, index } of failing) {
      const prepared = batch[index]!;
      const draft = tidyDraft(fixed.get(ids[index]!)!.draft, lang, prepared.neutral.text);
      const issues = checkDraft({ lang, source: prepared.neutral, draft, terms: prepared.terms, ...(prepared.unit.maxLength !== undefined ? { maxLength: prepared.unit.maxLength } : {}), pluralToken: prepared.plural });
      result.draft = draft;
      result.issues = issues;
      result.ok = !hasErrors(issues);
      result.repaired = true;
    }
  }

  return results.map(({ draft, ...result }, index) => {
    const neutral = batch[index]!.neutral;
    const style = batch[index]!.unit.style;
    const output: Output = "text" in draft ? { text: restore(draft.text, neutral, style) } : { one: restore(draft.one, neutral, style), other: restore(draft.other, neutral, style) };
    return { ...result, output };
  });
}

function draftJson(draft: Draft): string | { one: string; other: string } {
  return "text" in draft ? draft.text : { one: draft.one, other: draft.other };
}
