import type { Lang } from "@sofy/i18n/lang";
import type { Memory } from "./memory.ts";
import { applyChanges, isRecord, parseChanges, validateChanges, type ApplyResult, type Rejection } from "./ops.ts";
import {
  buildExtractionPrompt,
  buildNightlyPrompt,
  EXTRACTION_SCHEMA,
  EXTRACTION_SYSTEM,
  NIGHTLY_SCHEMA,
  NIGHTLY_SYSTEM,
} from "./prompts.ts";
import { getMeta, setMeta } from "./schema.ts";
import { detectLang, truncate } from "./text.ts";
import { DAY_MS, addMs } from "./time.ts";
import type { Segment, TranscriptLine } from "./types.ts";
import type { Embedder } from "./vectors.ts";

/**
 * 让模型交回一个 JSON 对象。SofyAgent 用强制调用一个名为 name 的工具来实现，参数格式就是 schema。
 * 记忆包不关心是哪家模型。
 */
export interface JsonModel {
  readonly name: string;
  generate(request: { name: string; description: string; system: string; user: string; schema: Record<string, unknown> }): Promise<{
    value: unknown;
    tokensIn?: number;
    tokensOut?: number;
  }>;
}

/** 推断出的候选放多久还没被印证就过期。 */
export const CANDIDATE_TTL_MS = 14 * DAY_MS;

const META_LAST_EXTRACTED = "last_extracted_seq";
const META_LAST_NIGHTLY = "last_nightly_at";

function describe(result: ApplyResult, lang: "zh" | "en"): string {
  const added = result.added.length - result.superseded.length;
  const changed = result.updated.length + result.superseded.length + result.closed.length + result.promoted.length;
  if (lang === "en") {
    const parts = [added > 0 ? `noted ${added} new thing${added === 1 ? "" : "s"}` : "", changed > 0 ? `updated ${changed}` : ""].filter(Boolean);
    return parts.length > 0 ? `Memory tidied: ${parts.join(", ")}.` : "Memory tidied, nothing new.";
  }
  const parts = [added > 0 ? `新记了 ${added} 件` : "", changed > 0 ? `更新了 ${changed} 件` : ""].filter(Boolean);
  return parts.length > 0 ? `整理了记忆：${parts.join("，")}。` : "整理了记忆，没有新内容。";
}

function lastExtracted(memory: Memory): number {
  return Number(getMeta(memory.sql, META_LAST_EXTRACTED) ?? "0");
}

/** 他说过、还没被提取过的话有几句。超过 INCREMENTAL_EXTRACTION_TURNS 时 SofyAgent 先做一次增量提取。 */
export function pendingUtteranceCount(memory: Memory): number {
  return memory.segments.utteranceSeqsSince(lastExtracted(memory)).length;
}

const META_NO_MEMORY = "no_memory_open";

/** 他说"这段别记"：当前这段对话收尾时不提取，只留占位。由 pause_memory 工具调用。 */
export function pauseCurrentSegment(memory: Memory): void {
  setMeta(memory.sql, META_NO_MEMORY, "1");
}

export function isCurrentSegmentPaused(memory: Memory): boolean {
  return getMeta(memory.sql, META_NO_MEMORY) === "1";
}

export interface ExtractionOutcome {
  runId: number;
  /** final 时才有。 */
  segment: Segment | null;
  result: ApplyResult | null;
  rejected: Rejection[];
}

/**
 * 一段对话收尾（final），或长对话中途的增量提取（final = false）。
 *
 * transcript 是这一整段对话（从上一段结束之后开始），SofyAgent 从 feed 里读出来。
 * 之前增量提取过的部分只作上下文，不再当证据。模型调用失败时抛错，段落不会落地，SofyAgent 稍后重试，
 * 下一次的 transcript 会覆盖这一段。
 */
export async function extractSegment(
  memory: Memory,
  model: JsonModel,
  input: { transcript: TranscriptLine[]; now: Date; timezone: string; final: boolean; noMemory?: boolean; embedder?: Embedder | null; lang?: Lang },
): Promise<ExtractionOutcome | null> {
  const transcript = [...input.transcript].sort((a, b) => a.seq - b.seq);
  const first = transcript[0];
  const last = transcript[transcript.length - 1];
  if (!first || !last) return null;

  for (const line of transcript) if (line.role === "user") memory.segments.indexUtterance(line.seq, line.at, line.text, line.fromChoice ?? false);
  const evidenceAfter = lastExtracted(memory);
  const fresh = transcript.filter((line) => line.role === "user" && line.seq > evidenceAfter);

  // 他说了"这段别记"：只留时间和占位标题，不调模型。
  if (input.noMemory ?? isCurrentSegmentPaused(memory)) {
    if (!input.final) return null;
    setMeta(memory.sql, META_NO_MEMORY, "0");
    const runId = memory.runs.begin("segment", input.now);
    const segment = memory.segments.create(runId, {
      seqFrom: first.seq,
      seqTo: last.seq,
      startedAt: first.at,
      endedAt: last.at,
      title: "（他让你别记这段）",
      summary: "",
      noMemory: true,
    });
    setMeta(memory.sql, META_LAST_EXTRACTED, String(last.seq));
    memory.runs.finish(runId, { status: "applied", summary: null }, input.now);
    return { runId, segment, result: null, rejected: [] };
  }

  if (!input.final && fresh.length === 0) return null;

  const runId = memory.runs.begin("segment", input.now, model.name);
  let response: Awaited<ReturnType<JsonModel["generate"]>>;
  try {
    response = await model.generate({
      name: "submit_changes",
      description: "交回这段对话的摘要和记忆改动",
      system: EXTRACTION_SYSTEM,
      user: buildExtractionPrompt(memory, { transcript, now: input.now, timezone: input.timezone, evidenceAfter, ...(input.lang ? { lang: input.lang } : {}) }),
      schema: EXTRACTION_SCHEMA,
    });
  } catch (error) {
    memory.runs.finish(runId, { status: "failed", summary: error instanceof Error ? error.message.slice(0, 200) : "模型调用失败" }, input.now);
    throw error;
  }

  const parsed = parseChanges(response.value);
  const evidence = new Set(fresh.map((line) => line.seq));
  const validated = validateChanges(memory, parsed, { mode: "segment", evidence, now: input.now, timezone: input.timezone });
  const result = applyChanges(memory, validated, { runId, now: input.now, timezone: input.timezone, origin: "user", inferredAs: "candidate" });

  let segment: Segment | null = null;
  if (input.final) {
    const raw = isRecord(response.value) && isRecord(response.value.segment) ? response.value.segment : {};
    const title = typeof raw.title === "string" && raw.title.trim() ? raw.title : truncate(fresh[0]?.text ?? first.text, 30);
    const summary = typeof raw.summary === "string" ? raw.summary : "";
    segment = memory.segments.create(runId, { seqFrom: first.seq, seqTo: last.seq, startedAt: first.at, endedAt: last.at, title, summary });
  }
  setMeta(memory.sql, META_LAST_EXTRACTED, String(last.seq));
  // 一段收尾不换画像快照：快照一天换一次，保住前缀缓存；这段记下的东西在原文里还看得到，相关的走动态段。

  const rejected = [...parsed.rejected, ...validated.rejected];
  const lang = detectLang(fresh.map((line) => line.text).join(" "));
  memory.runs.finish(
    runId,
    {
      status: rejected.length > 0 || result.errors.length > 0 ? "partial" : "applied",
      summary: describe(result, lang),
      tokensIn: response.tokensIn ?? null,
      tokensOut: response.tokensOut ?? null,
    },
    input.now,
  );
  if (input.embedder) await memory.refreshVectors(input.embedder);
  return { runId, segment, result, rejected };
}

export interface NightlyOutcome {
  runId: number;
  /** 第二天早上在对话里出的那行小字。什么都没改时是 null，不打扰他。 */
  note: string | null;
  result: ApplyResult;
  rejected: Rejection[];
  fellBackToAppendOnly: boolean;
}

/**
 * 夜间整理：合并、取代、转正、整理近况、生成意图、提炼做法。距上次整理没有新段落就跳过（返回 null）。
 * 应该在本地凌晨 4 点左右、一段对话收尾之后跑。
 */
export async function runNightly(
  memory: Memory,
  model: JsonModel,
  input: { now: Date; timezone: string; embedder?: Embedder | null; lang?: Lang },
): Promise<NightlyOutcome | null> {
  const since = getMeta(memory.sql, META_LAST_NIGHTLY) ?? addMs(input.now, -DAY_MS).toISOString();
  const segments = memory.segments.between({ from: since }).filter((segment) => !segment.noMemory && segment.endedAt >= since);

  // 候选放太久还没被印证，过期。这一步不需要模型。
  const housekeeping = memory.runs.begin("nightly", input.now);
  const staleBefore = addMs(input.now, -CANDIDATE_TTL_MS).toISOString();
  let expired = 0;
  for (const item of memory.items.list({ statuses: ["candidate"] })) {
    if (item.observedAt < staleBefore) {
      memory.items.update(housekeeping, item.id, { status: "expired" }, input.now);
      expired++;
    }
  }
  memory.intents.tick(input.now);
  memory.runs.finish(housekeeping, { status: "applied", summary: expired > 0 ? `过期了 ${expired} 条候选` : null }, input.now);

  if (segments.length === 0) {
    setMeta(memory.sql, META_LAST_NIGHTLY, input.now.toISOString());
    return null;
  }

  const utterances: TranscriptLine[] = segments.flatMap((segment) =>
    memory.segments.utterances(segment.seqFrom, segment.seqTo).map((utterance) => ({
      seq: utterance.seq,
      at: utterance.at,
      role: "user" as const,
      text: utterance.text,
      fromChoice: utterance.fromChoice,
    })),
  );

  const runId = memory.runs.begin("nightly", input.now, model.name);
  let response: Awaited<ReturnType<JsonModel["generate"]>>;
  try {
    response = await model.generate({
      name: "submit_changes",
      description: "交回整理后的记忆改动和给他看的一句话",
      system: NIGHTLY_SYSTEM,
      user: buildNightlyPrompt(memory, { segments, utterances, now: input.now, timezone: input.timezone, ...(input.lang ? { lang: input.lang } : {}) }),
      schema: NIGHTLY_SCHEMA,
    });
  } catch (error) {
    memory.runs.finish(runId, { status: "failed", summary: error instanceof Error ? error.message.slice(0, 200) : "模型调用失败" }, input.now);
    throw error;
  }

  const parsed = parseChanges(response.value);
  const validated = validateChanges(memory, parsed, {
    mode: "nightly",
    evidence: new Set(utterances.map((line) => line.seq)),
    now: input.now,
    timezone: input.timezone,
  });
  const result = applyChanges(memory, validated, { runId, now: input.now, timezone: input.timezone, origin: "user", inferredAs: "candidate" });
  const lang = detectLang(utterances.map((line) => line.text).join(" "));
  const modelNote = isRecord(response.value) && typeof response.value.note === "string" ? response.value.note.trim() : "";
  const changed =
    result.added.length + result.updated.length + result.superseded.length + result.closed.length + result.expired.length + result.promoted.length + result.intents.length >
    0;
  const note = !changed ? null : modelNote.length > 0 && !validated.fellBackToAppendOnly ? truncate(modelNote, 80) : describe(result, lang);
  const rejected = [...parsed.rejected, ...validated.rejected];
  memory.runs.finish(
    runId,
    {
      status: validated.fellBackToAppendOnly || rejected.length > 0 || result.errors.length > 0 ? "partial" : "applied",
      summary: note ?? describe(result, lang),
      tokensIn: response.tokensIn ?? null,
      tokensOut: response.tokensOut ?? null,
    },
    input.now,
  );
  setMeta(memory.sql, META_LAST_NIGHTLY, input.now.toISOString());
  // 不马上换画像快照：第二天第一轮按 dayStart 换（见 context.ts snapshotFor）。
  if (input.embedder) await memory.refreshVectors(input.embedder);
  return { runId, note, result, rejected, fellBackToAppendOnly: validated.fellBackToAppendOnly };
}
