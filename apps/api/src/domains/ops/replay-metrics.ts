import { USD_TO_CNY } from "@sofy/memory";
import type { ChatMessage } from "../../platform/llm.ts";
import type { ReplayCall } from "./replay.ts";
import type { ReplyTrace } from "./trace.ts";

/**
 * 回放的指标（不调模型、不花钱）。只吃两样现成的东西：回话仪表（trace.ts 的 ReplyTrace，所有号都有）和回放记录
 * （replay.ts，只有回放名单上的号有）。前者够算首字拆解、开口前调工具、想了多少、查资料；后者再加上前缀稳定长度（预期的缓存命中）和卡参数多长。
 * 在 SofyAgent 里算（replayReport，经 /admin/replay-metrics 只交数字，回放原文不出实例），
 */

export function quantile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
}

export function mean(values: number[]): number {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

/** 查外面资料的工具：「查资料占比」数的是用了它们的轮。 */
const LOOKUP_TOOLS = new Set(["search_web", "read_page"]);

/** 一轮回话的首字拆成几段（毫秒）。没说话的轮 firstTextMs 没有，其余几段照算。 */
export interface TurnBreakdown {
  turn?: string;
  trigger: ReplyTrace["trigger"];
  firstTextMs?: number;
  contextMs: number;
  /** 第几次调用里开的口（从 0 数），没开口是 null。 */
  speakingRound: number | null;
  /** 开口之前那几次调用等模型的时间（整次）。 */
  preRoundsMs: number;
  /** 开口之前跑工具的时间。 */
  preToolsMs: number;
  /** 开口那次调用：发出去到第一段（思考、字或工具参数）。 */
  ttftMs: number;
  /** 开口那次调用：开口前想了多久。新记录用 textMs 算得准；老记录按这次的出字速度估。 */
  thinkMs: number;
  /** 剩下说不清的（网络、估算误差）。 */
  otherMs: number;
  /** 第 0 次调用想了多少 token。 */
  reasoning0: number;
  /** 开口前调过的工具。 */
  toolsBeforeSpeech: string[];
  /** 这一轮查没查外面的资料。 */
  lookedUp: boolean;
  /** 第 0 次调用：输入、命中缓存。 */
  prompt0: number;
  cached0: number;
}

/** 每次调用分到的工具：新记录带 round；老记录没有，按每次调用报的工具名个数依次分。 */
function toolsByRound(trace: ReplyTrace): ReplyTrace["tools"][] {
  if (trace.tools.some((tool) => tool.round !== undefined)) return trace.rounds.map((_, index) => trace.tools.filter((tool) => tool.round === index));
  let cursor = 0;
  return trace.rounds.map((round) => {
    const slice = trace.tools.slice(cursor, cursor + round.tools.length);
    cursor += round.tools.length;
    return slice;
  });
}

/** 一次调用里的工具实际等了多久：只读的一拨一起跑、和有副作用的一拨同时进行，老记录都是挨个跑。 */
export function toolWallMs(tools: ReplyTrace["tools"]): number {
  const parallel = tools.filter((tool) => tool.parallel).map((tool) => tool.ms);
  const sequential = tools.filter((tool) => !tool.parallel).reduce((sum, tool) => sum + tool.ms, 0);
  return Math.max(parallel.length ? Math.max(...parallel) : 0, sequential);
}

/** 把一轮回话的首字拆开：拼上下文 → 开口前的几次调用和工具 → 开口那次的首 token → 开口前的思考 → 其余。 */
export function breakdownTurn(trace: ReplyTrace): TurnBreakdown {
  const perRound = toolsByRound(trace);
  let clock = trace.contextMs;
  let preRoundsMs = 0;
  let preToolsMs = 0;
  const before: string[] = [];
  let speakingRound: number | null = null;
  let ttftMs = 0;
  let thinkMs = 0;
  let otherMs = 0;
  // 新记录每次调用带 textMs，看它就知道在哪次开的口；老记录只有整轮的首字，按时间推算落在哪次调用里。
  const timed = trace.rounds.some((round) => round.textMs !== undefined);
  for (const [index, round] of trace.rounds.entries()) {
    const spokeHere = timed ? round.textMs !== undefined : trace.firstTextMs !== undefined && trace.firstTextMs <= clock + round.ms + 50;
    if (spokeHere && trace.firstTextMs !== undefined) {
      speakingRound = index;
      ttftMs = round.firstMs ?? 0;
      const sinceStart = Math.max(0, trace.firstTextMs - clock);
      if (round.textMs !== undefined) {
        thinkMs = round.reasoning > 0 ? Math.max(0, round.textMs - ttftMs) : 0;
      } else if (round.reasoning > 0) {
        // 老记录没有 textMs：按这次调用的出字速度估开口前想了多久。
        const rate = round.completion / Math.max(1, round.ms - ttftMs);
        thinkMs = Math.min(Math.max(0, sinceStart - ttftMs), round.reasoning / Math.max(rate, 1e-6));
      }
      otherMs = Math.max(0, sinceStart - ttftMs - thinkMs);
      break;
    }
    const ran = perRound[index] ?? [];
    const waited = toolWallMs(ran);
    preRoundsMs += round.ms;
    preToolsMs += waited;
    clock += round.ms + waited;
    before.push(...round.tools);
  }
  return {
    ...(trace.turn ? { turn: trace.turn } : {}),
    trigger: trace.trigger,
    ...(trace.firstTextMs !== undefined ? { firstTextMs: trace.firstTextMs } : {}),
    contextMs: trace.contextMs,
    speakingRound,
    preRoundsMs,
    preToolsMs,
    ttftMs,
    thinkMs,
    otherMs,
    reasoning0: trace.rounds[0]?.reasoning ?? 0,
    toolsBeforeSpeech: speakingRound === null ? [] : before,
    lookedUp: trace.tools.some((tool) => LOOKUP_TOOLS.has(tool.name)),
    prompt0: trace.rounds[0]?.prompt ?? 0,
    cached0: trace.rounds[0]?.cached ?? 0,
  };
}

export interface Distribution {
  n: number;
  mean: number;
  p50: number;
  p90: number;
}

export function distribution(values: number[]): Distribution {
  return { n: values.length, mean: Math.round(mean(values)), p50: Math.round(quantile(values, 0.5)), p90: Math.round(quantile(values, 0.9)) };
}

/** 他发起的回话的总账：首字分布、各段平均、开口前调工具、想了多少、查资料、首轮命中。 */
export interface TurnSummary {
  turns: number;
  spoke: number;
  firstText: Distribution;
  /** 各段的平均（毫秒），加起来约等于首字均值。 */
  parts: { context: number; preRounds: number; preTools: number; ttft: number; think: number; other: number };
  /** 开口前先调了工具的轮占几成，调得最多的几个。 */
  toolsBeforeSpeech: { share: number; top: [string, number][] };
  /** 第 0 次调用想过（reasoning > 0）的轮占几成，想了多少。 */
  thought0: { share: number; tokens: Distribution };
  /** 查了外面资料的轮占几成。 */
  lookedUp: number;
  /** 第 0 次调用的缓存命中（命中 token / 输入 token，按轮平均）。 */
  firstRoundHit: number;
  /** 这句话的向量用上了的轮占几成、从开始拼上下文到用上（或不等了）多久。 */
  vector?: { share: number; ms: Distribution };
}

export function summarizeTurns(traces: ReplyTrace[]): TurnSummary {
  const rows = traces.map(breakdownTurn);
  const spoke = rows.filter((row) => row.firstTextMs !== undefined);
  const counts = new Map<string, number>();
  for (const row of spoke) for (const name of new Set(row.toolsBeforeSpeech)) counts.set(name, (counts.get(name) ?? 0) + 1);
  const share = (count: number, of: number) => (of ? Math.round((count / of) * 100) / 100 : 0);
  return {
    turns: rows.length,
    spoke: spoke.length,
    firstText: distribution(spoke.map((row) => row.firstTextMs!)),
    parts: {
      context: Math.round(mean(spoke.map((row) => row.contextMs))),
      preRounds: Math.round(mean(spoke.map((row) => row.preRoundsMs))),
      preTools: Math.round(mean(spoke.map((row) => row.preToolsMs))),
      ttft: Math.round(mean(spoke.map((row) => row.ttftMs))),
      think: Math.round(mean(spoke.map((row) => row.thinkMs))),
      other: Math.round(mean(spoke.map((row) => row.otherMs))),
    },
    toolsBeforeSpeech: { share: share(spoke.filter((row) => (row.speakingRound ?? 0) > 0).length, spoke.length), top: [...counts].sort((a, b) => b[1] - a[1]).slice(0, 6) },
    thought0: { share: share(rows.filter((row) => row.reasoning0 > 0).length, rows.length), tokens: distribution(rows.filter((row) => row.reasoning0 > 0).map((row) => row.reasoning0)) },
    lookedUp: share(rows.filter((row) => row.lookedUp).length, rows.length),
    firstRoundHit: Math.round(mean(rows.filter((row) => row.prompt0 > 0).map((row) => row.cached0 / row.prompt0)) * 100) / 100,
    ...vectorSummary(traces),
  };
}

function vectorSummary(traces: ReplyTrace[]): { vector?: TurnSummary["vector"] } {
  const timed = traces.flatMap((trace) => (trace.embed ? [trace.embed] : []));
  if (timed.length === 0) return {};
  return { vector: { share: Math.round((timed.filter((entry) => entry.used).length / timed.length) * 100) / 100, ms: distribution(timed.map((entry) => entry.ms)) } };
}

// MARK: 前缀稳定（只有回放记录才算得了）

/**
 * 工具说明在服务商拼出来的提示词里排在哪：
 * - first：所有消息之前；
 * - after-lead-system：开头连着的几条系统消息之后；
 * - hoisted：所有系统消息（不管在哪）都提到最前面合成一段，工具说明跟在后面。
 */
export type ToolsAt = "first" | "after-lead-system" | "hoisted";
export const TOOLS_AT: ToolsAt[] = ["first", "after-lead-system", "hoisted"];

/** 一条消息拼进提示词的样子（只求前后两次比得出哪里开始不一样，不求和服务商一字不差）。思考不算：历史轮的思考不进提示词。 */
export function renderMessage(raw: string): string {
  let message: ChatMessage;
  try {
    message = JSON.parse(raw) as ChatMessage;
  } catch {
    return raw;
  }
  const content = typeof message.content === "string" ? message.content : message.content === null ? "" : JSON.stringify(message.content);
  const calls = message.role === "assistant" && message.tool_calls?.length ? `\n${JSON.stringify(message.tool_calls)}` : "";
  const id = message.role === "tool" ? `[${message.tool_call_id}]` : "";
  return `<${message.role}>${id}${content}${calls}`;
}

/** 一次调用按 toolsAt 拼成先后几段。 */
export function promptPieces(call: Pick<ReplayCall, "messages" | "tools">, blobs: Record<string, string>, toolsAt: ToolsAt): string[] {
  const rendered = call.messages.map((ref) => ({ role: ref.role, text: renderMessage(blobs[ref.hash] ?? `<${ref.role}>#${ref.hash}`) }));
  const tools = call.tools ? [`<tools>${blobs[call.tools.hash] ?? `#${call.tools.hash}`}`] : [];
  if (toolsAt === "first") return [...tools, ...rendered.map((entry) => entry.text)];
  if (toolsAt === "hoisted") return [...rendered.filter((entry) => entry.role === "system").map((entry) => entry.text), ...tools, ...rendered.filter((entry) => entry.role !== "system").map((entry) => entry.text)];
  const lead = rendered.findIndex((entry) => entry.role !== "system");
  const split = lead < 0 ? rendered.length : lead;
  return [...rendered.slice(0, split).map((entry) => entry.text), ...tools, ...rendered.slice(split).map((entry) => entry.text)];
}

/** 两次调用从头开始一样的字数。 */
export function commonPrefixChars(a: string[], b: string[]): number {
  let chars = 0;
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    const left = a[index]!;
    const right = b[index]!;
    if (left === right) {
      chars += left.length;
      continue;
    }
    let same = 0;
    while (same < left.length && same < right.length && left.charCodeAt(same) === right.charCodeAt(same)) same++;
    return chars + same;
  }
  return chars;
}

/** DeepSeek 的缓存按 64 token 一块存，不满一块的不算。 */
const CACHE_BLOCK = 64;

export interface PrefixRow {
  id: number;
  kind: string;
  turn?: string;
  round?: number;
  trigger?: string;
  prompt: number;
  /** 服务商报的命中。 */
  cached: number;
  /** 按前缀算出来的：和留存期内更早的哪次调用开头一样得最多，折成 token、按 64 一块取整。 */
  expected: number;
  /** 最像的那次是什么、隔了多久。 */
  against?: { id: number; kind: string; minutes: number };
}

/**
 * 每次调用预期能命中多少：和这个号留存期（ttlMs）内更早的调用比开头一样的字数，按这次调用自己的「token / 字」折算。
 * 只和同一个号的比（别的号的前缀也许真在服务商的缓存里，比如人设和工具说明，所以实际命中可以比预期高）。
 */
export function expectedHits(calls: ReplayCall[], blobs: Record<string, string>, toolsAt: ToolsAt, ttlMs = 6 * 3_600_000): PrefixRow[] {
  const ordered = [...calls].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.id - b.id);
  const rendered = ordered.map((call) => promptPieces(call, blobs, toolsAt));
  return ordered.map((call, index) => {
    const pieces = rendered[index]!;
    const chars = pieces.reduce((sum, piece) => sum + piece.length, 0);
    const perChar = chars > 0 ? call.usage.prompt / chars : 0;
    let best = 0;
    let against: PrefixRow["against"];
    const started = Date.parse(call.startedAt);
    for (let earlier = index - 1; earlier >= 0; earlier--) {
      const other = ordered[earlier]!;
      const gap = started - Date.parse(other.startedAt);
      if (gap > ttlMs) break;
      const same = commonPrefixChars(pieces, rendered[earlier]!);
      if (same > best) {
        best = same;
        against = { id: other.id, kind: other.kind, minutes: Math.round(gap / 60_000) };
      }
    }
    const expected = Math.min(call.usage.prompt, Math.floor((best * perChar) / CACHE_BLOCK) * CACHE_BLOCK);
    return {
      id: call.id,
      kind: call.kind,
      ...(call.turn ? { turn: call.turn } : {}),
      ...(call.round !== undefined ? { round: call.round } : {}),
      ...(call.trigger ? { trigger: call.trigger } : {}),
      prompt: call.usage.prompt,
      cached: call.usage.cached,
      expected,
      ...(against ? { against } : {}),
    };
  });
}

/** 预期和实际差多少（按输入 token 归一，越小越像服务商真实的拼法）。 */
export function fitError(rows: PrefixRow[]): number {
  const errors = rows.filter((row) => row.prompt > 0).map((row) => Math.abs(row.expected - row.cached) / row.prompt);
  return Math.round(mean(errors) * 1000) / 1000;
}

/** 一组调用合起来的命中率：实际和预期。 */
export function hitRates(rows: PrefixRow[]): { n: number; actual: number; expected: number; prompt: number } {
  const prompt = rows.reduce((sum, row) => sum + row.prompt, 0);
  const ratio = (value: number) => (prompt ? Math.round((value / prompt) * 100) / 100 : 0);
  return { n: rows.length, actual: ratio(rows.reduce((sum, row) => sum + row.cached, 0)), expected: ratio(rows.reduce((sum, row) => sum + row.expected, 0)), prompt: Math.round(prompt / Math.max(rows.length, 1)) };
}

// MARK: 卡参数

/** 一次 show_card 交了多少 token：参数的字数，按这次调用「输出 token / 输出字」折算（思考不算）。 */
export function cardArgumentTokens(calls: ReplayCall[]): number[] {
  return calls.flatMap((call) => {
    const cards = call.output.toolCalls.filter((entry) => entry.name === "show_card");
    if (cards.length === 0) return [];
    const outChars = call.output.text.length + call.output.toolCalls.reduce((sum, entry) => sum + entry.arguments.length, 0);
    const perChar = outChars > 0 ? Math.max(0, call.usage.completion - call.usage.reasoning) / outChars : 0;
    return cards.map((entry) => Math.round(entry.arguments.length * perChar));
  });
}

// MARK: 一份报告（SofyAgent.adminReplayMetrics 调，经 /admin/replay-metrics 交出去：只有数字，不带一个字的原文）

/** 仪表的一行（trace.ts 的 TraceStore.recent）。 */
export interface TraceRow {
  at: string;
  kind: string;
  cost: number;
  ms: number;
  data: unknown;
}

/** 两次调用从哪里开始不一样：第几段（段是什么角色）、这一段的第几个字。只有位置，不带原文。 */
export type Divergence = { piece: number; role: string; char: number } | { same: true } | { samePieces: number };

export interface MissedPrefix {
  id: number;
  /** 按前缀预期能命中、实际没对上的 token。 */
  missing: number;
  against?: PrefixRow["against"];
  divergence?: Divergence;
}

export interface ReplayReport {
  days: number;
  since: string;
  replayEnabled: boolean;
  /** 回放记录有几次调用在算；truncated：太多了，只算了最近的那些。 */
  calls: number;
  truncated?: boolean;
  turns_user: TurnSummary;
  turns_initiative: TurnSummary;
  /** 三种「工具说明排在哪」和服务商报的命中比的误差，越小越像。没有回放记录时没有。 */
  prefixFit?: { toolsAt: ToolsAt; error: number }[];
  prefix?: Record<string, ReturnType<typeof hitRates>>;
  /** 回话首轮没命中最多的几次。 */
  worst?: MissedPrefix[];
  cardTokens?: Distribution;
  traceRows: number;
  spanDays: number;
  spend: Record<string, { count: number; cny: number; cnyPerDay: number; p50Ms: number; p90Ms: number }>;
  backgroundCnyPerDay: number;
  replyCnyPerDay: number;
}

/** 前缀命中按这几组分开看。 */
const PREFIX_GROUPS: [string, (row: PrefixRow) => boolean][] = [
  ["回话首轮（他发起）", (row) => row.kind === "reply" && row.round === 0 && row.trigger === "user"],
  ["回话首轮（主动开口）", (row) => row.kind === "reply" && row.round === 0 && row.trigger !== "user"],
  ["回话后几轮", (row) => row.kind === "reply" && (row.round ?? 0) > 0],
  ["后台", (row) => row.kind !== "reply"],
];

/** 一段拼好的提示词是什么角色（renderMessage 写在开头的 <system>、<tools> 这种），认不出是「?」。 */
function pieceRole(piece: string): string {
  return /^<([a-z_]+)>/.exec(piece)?.[1] ?? "?";
}

/** 两次调用从哪一段、哪个字开始不一样（只给位置）。 */
export function divergenceAt(a: string[], b: string[]): Divergence {
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    if (a[index] === b[index]) continue;
    const left = a[index]!;
    const right = b[index]!;
    let same = 0;
    while (same < left.length && same < right.length && left.charCodeAt(same) === right.charCodeAt(same)) same++;
    return { piece: index, role: pieceRole(left), char: same };
  }
  return a.length === b.length ? { same: true } : { samePieces: Math.min(a.length, b.length) };
}

/**
 * 一个号最近几天的提速指标：首字拆解（他发起的、主动开口的）、开口前调工具、想了多少、查资料、首轮命中、向量；
 * 有回放记录的再加前缀命中（三种拼法各算一遍挑最像的）、首轮没命中最多的几次在哪里开始不一样、show_card 参数多长；
 * 还有每种调用每天花多少。只有数字。
 */
export function replayReport(input: { traces: TraceRow[]; calls: ReplayCall[]; blobs: Record<string, string>; enabled: boolean; truncated?: boolean; days: number; since: number; ttlMs: number; now: number }): ReplayReport {
  const rows = input.traces.filter((row) => Date.parse(row.at) >= input.since);
  const replies = rows.filter((row) => row.kind === "reply").map((row) => row.data as ReplyTrace);
  const calls = input.calls.filter((call) => Date.parse(call.startedAt) >= input.since);
  const report: ReplayReport = {
    days: input.days,
    since: new Date(input.since).toISOString(),
    replayEnabled: input.enabled,
    calls: calls.length,
    ...(input.truncated ? { truncated: true } : {}),
    turns_user: summarizeTurns(replies.filter((trace) => trace.trigger === "user")),
    turns_initiative: summarizeTurns(replies.filter((trace) => trace.trigger === "initiative")),
    traceRows: rows.length,
    spanDays: 0,
    spend: {},
    backgroundCnyPerDay: 0,
    replyCnyPerDay: 0,
  };

  if (calls.length) {
    const fits = TOOLS_AT.map((toolsAt) => ({ toolsAt, rows: expectedHits(calls, input.blobs, toolsAt, input.ttlMs) }));
    const scored = fits.map((fit) => ({ toolsAt: fit.toolsAt, error: fitError(fit.rows) })).sort((a, b) => a.error - b.error);
    const best = fits.find((fit) => fit.toolsAt === scored[0]!.toolsAt)!;
    report.prefixFit = scored;
    const prefix: Record<string, ReturnType<typeof hitRates>> = {};
    for (const [name, match] of PREFIX_GROUPS) {
      const rates = hitRates(best.rows.filter(match));
      if (rates.n) prefix[name] = rates;
    }
    report.prefix = prefix;
    const byId = new Map(calls.map((call) => [call.id, call]));
    report.worst = best.rows
      .filter((row) => row.kind === "reply" && row.round === 0)
      .sort((a, b) => b.prompt - b.expected - (a.prompt - a.expected))
      .slice(0, 5)
      .map((row) => {
        const call = byId.get(row.id)!;
        const other = row.against ? byId.get(row.against.id) : undefined;
        return {
          id: row.id,
          missing: row.prompt - row.expected,
          ...(row.against ? { against: row.against } : {}),
          ...(other ? { divergence: divergenceAt(promptPieces(call, input.blobs, best.toolsAt), promptPieces(other, input.blobs, best.toolsAt)) } : {}),
        };
      });
    const cardTokens = cardArgumentTokens(calls.filter((call) => call.kind === "reply"));
    if (cardTokens.length) report.cardTokens = distribution(cardTokens);
  }

  const byKind = new Map<string, { count: number; cny: number; ms: number[] }>();
  for (const row of rows) {
    const entry = byKind.get(row.kind) ?? { count: 0, cny: 0, ms: [] };
    entry.count += 1;
    entry.cny += row.cost * USD_TO_CNY;
    entry.ms.push(row.ms);
    byKind.set(row.kind, entry);
  }
  const earliest = rows.length ? Math.min(...rows.map((row) => Date.parse(row.at))) : input.now;
  const spanDays = Math.max(1, (input.now - Math.max(input.since, earliest)) / 86_400_000);
  const round4 = (value: number) => Number(value.toFixed(4));
  for (const [kind, entry] of [...byKind].sort((a, b) => b[1].cny - a[1].cny)) {
    const ms = distribution(entry.ms);
    report.spend[kind] = { count: entry.count, cny: round4(entry.cny), cnyPerDay: round4(entry.cny / spanDays), p50Ms: ms.p50, p90Ms: ms.p90 };
  }
  const background = [...byKind].filter(([kind]) => kind !== "reply").reduce((sum, [, entry]) => sum + entry.cny, 0);
  report.spanDays = Number(spanDays.toFixed(2));
  report.backgroundCnyPerDay = round4(background / spanDays);
  report.replyCnyPerDay = round4((byKind.get("reply")?.cny ?? 0) / spanDays);
  return report;
}
