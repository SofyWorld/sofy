import type Anthropic from "@anthropic-ai/sdk";
import { globallyOff } from "./flags.ts";
import { log } from "./log.ts";
import { DSML_MARKER, dsmlPrefixLength, parseDsmlCalls } from "./dsml.ts";

/**
 * 模型调用。模型用"服务商:模型名"指定（比如 deepseek:deepseek-flash），走 OpenAI 兼容的 /chat/completions 流式接口。
 * Sofy 只用 deepseek-flash，别的 DeepSeek 模型这里直接拒。Claude 的接口只在评测进程里接（现在评测不用它），
 * 线上包里没有它：线上把模型配成 anthropic: 也走不通。
 * 以后接 AI Gateway，只是把这里的 baseURL 换成网关地址。
 */

/** Env 里值是字符串的那些名字：密钥和地址只能从这些里读。 */
type StringVar = { [Name in keyof Env]-?: Env[Name] extends string | undefined ? Name : never }[keyof Env];

interface Provider {
  api: "openai" | "anthropic";
  baseURL: string;
  /** 可以用这个环境变量改地址。 */
  baseURLVar?: StringVar;
  /** 存密钥的环境变量名（本地在 .dev.vars，线上用 wrangler secret）。不需要密钥的服务不填。 */
  keyVar?: StringVar;
  /** 关掉模型思考时要加进请求体的参数。不支持的服务商不填，关不掉就照常思考。 */
  thinkingOff?: Record<string, unknown>;
  /** 开着思考时认 reasoning_effort（想浅还是想深）。 */
  reasoningEffort?: boolean;
  /** 让模型自己决定这一轮想不想、想多少（一次请求里），要加进请求体的参数。 */
  thinkingAdaptive?: Record<string, unknown>;
}

const PROVIDERS: Record<string, Provider> = {
  anthropic: { api: "anthropic", baseURL: "https://api.anthropic.com", keyVar: "ANTHROPIC_API_KEY" },
  deepseek: { api: "openai", baseURL: "https://api.deepseek.com", keyVar: "DEEPSEEK_API_KEY", thinkingOff: { thinking: { type: "disabled" } }, thinkingAdaptive: { thinking: { type: "adaptive" } }, reasoningEffort: true },
  // 本机的 OpenAI 兼容服务，开发时不花钱：默认是 Ollama，LM Studio 之类用 LOCAL_LLM_BASE_URL 改地址。
  local: { api: "openai", baseURL: "http://127.0.0.1:11434/v1", baseURLVar: "LOCAL_LLM_BASE_URL" },
};

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

/** 他发来的一段话里的一块：文字，或者一张照片（data: URL）。 */
export type UserContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };

export type ChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string | UserContentPart[] }
  | {
      role: "assistant";
      content: string | null;
      tool_calls?: ToolCall[];
      /** 带思考的模型在同一轮工具调用里要原样传回它的思考，否则会报错。 */
      reasoning_content?: string;
      /** Claude 这一轮的原始内容（含思考块），同一轮工具调用里原样传回。只在内部用，不发给 OpenAI 兼容接口。 */
      native?: Anthropic.Beta.Messages.BetaContentBlockParam[];
    }
  | { role: "tool"; tool_call_id: string; content: string };

/** OpenAI 格式的工具定义。 */
export interface ToolDefinition {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

/** 一次模型调用的用量。cached 是命中前缀缓存的输入 token。 */
export interface Usage {
  model: string;
  prompt: number;
  cached: number;
  completion: number;
  reasoning: number;
  /** 从发请求到流结束。 */
  ms: number;
  /** 从发请求到第一段（思考、文字或工具参数）。 */
  firstMs?: number;
  /** 从发请求到第一个正文字（不算空白）。想了再说的一轮，它减 firstMs 约等于开口前想了多久。 */
  textMs?: number;
  /** 从发请求到第一段工具参数。 */
  toolMs?: number;
  /** 从发请求到最后一段思考。 */
  thinkEndMs?: number;
}

/**
 * 一次调用原样的输入和输出，交给 Meter.record（回放名单上的号才挂，见 replay.ts）。
 * messages 是真正发出去的那份（去掉了只给 Claude 的 native），params 是请求体里除了消息和工具的部分。
 */
export interface CallRecord {
  messages: ChatMessage[];
  tools?: ToolDefinition[];
  params: Record<string, unknown>;
  output: { text: string; reasoning: string; toolCalls: { name: string; arguments: string }[]; finish?: string; error?: string };
  usage: Usage;
  /** 发请求的时刻。 */
  startedAt: string;
}

/**
 * 用量回调。挂着 record 的（回放名单上的号）还要这次调用原样的输入和输出；
 * 挂着 failed 的，这次调用重试完还是失败（ModelRequestError、ModelUnavailableError）时报一声：记模型出错的账、打日志（见 spend.ts 的 noteModelFailure）。
 */
/**
 * held：发出去之前问一声，交回原因就不调（钱包的硬上限、免费用户踩了刹车，见 domains/billing/budget.ts 的 blocked），当联系不上，不记成模型出错。
 */
export type Meter = ((usage: Usage) => void) & { record?: (call: CallRecord) => void; failed?: (error: Error) => void; held?: () => string | undefined };

/**
 * 报 failed：只报服务商那边的失败。调用方自己取消的（他点了停止、新的一句顶掉了这次、调用方的限时到了）不算，
 * 不管取消的原因是什么类型。报的时候出错不能盖住原来的错。
 */
function reportFailure(request: ChatRequest, error: unknown) {
  const meter = request.meter;
  if (!meter?.failed || request.signal?.aborted || !(error instanceof ModelRequestError || error instanceof ModelUnavailableError)) return;
  try {
    meter.failed(error);
  } catch (hookError) {
    log.error("llm.failed_hook", {}, hookError);
  }
}

export type StreamEvent =
  | { type: "text"; text: string }
  /** 模型开始想了（只在请求带 reportThinking 时发，一轮最多一条）。 */
  | { type: "thinking" }
  /** 流结束时恰好一条：这一轮要调用的工具（可能为空），模型的思考，以及 Claude 的原始内容。 */
  | { type: "end"; toolCalls: ToolCall[]; reasoning: string; native?: Anthropic.Beta.Messages.BetaContentBlockParam[] };

/** 没配密钥、模型名写错这类配置问题，用户侧看到的是"Sofy 暂时联系不上"。 */
export class ModelUnavailableError extends Error {}

/** 服务商返回了错误状态码，或者返回的内容不对。 */
export class ModelRequestError extends Error {
  readonly status: number;
  /** 模型该调工具却说了话时，它说的（不进 message：错误会进日志，日志里不写和他有关的内容）。 */
  readonly said?: string;
  constructor(status: number, detail: string, said?: string) {
    super(`模型请求失败（${status}）：${detail.slice(0, 300)}`);
    this.status = status;
    if (said !== undefined) this.said = said;
  }
}

interface ResolvedModel {
  api: Provider["api"];
  thinkingOff?: Record<string, unknown>;
  thinkingAdaptive?: Record<string, unknown>;
  reasoningEffort?: boolean;
  baseURL: string;
  model: string;
  apiKey?: string;
}

function resolve(spec: string, env: Env): ResolvedModel {
  const separator = spec.indexOf(":");
  if (separator <= 0) throw new ModelUnavailableError(`模型配置应为"服务商:模型名"，现在是"${spec}"`);
  const providerName = spec.slice(0, separator);
  const model = spec.slice(separator + 1);
  const provider = PROVIDERS[providerName];
  if (!provider) throw new ModelUnavailableError(`没有登记的服务商"${providerName}"`);
  if (providerName === "deepseek" && model !== "deepseek-flash") throw new ModelUnavailableError(`只用 deepseek-flash，不用 ${model}`);
  const baseURL = (provider.baseURLVar && env[provider.baseURLVar]) || provider.baseURL;
  const thinking = {
    ...(provider.thinkingOff ? { thinkingOff: provider.thinkingOff } : {}),
    ...(provider.reasoningEffort ? { reasoningEffort: true } : {}),
    ...(provider.thinkingAdaptive ? { thinkingAdaptive: provider.thinkingAdaptive } : {}),
  };
  if (!provider.keyVar) return { api: provider.api, baseURL, model, ...thinking };
  const apiKey = env[provider.keyVar];
  if (!apiKey) {
    throw new ModelUnavailableError(`${provider.keyVar} 没有配置`);
  }
  return { api: provider.api, baseURL, model, apiKey, ...thinking };
}

interface ToolCallDelta {
  index?: number;
  id?: string;
  function?: { name?: string; arguments?: string };
}

interface StreamChunk {
  usage?: {
    prompt_tokens?: number;
    prompt_cache_hit_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number };
    completion_tokens?: number;
    completion_tokens_details?: { reasoning_tokens?: number };
  };
  choices?: {
    delta?: { content?: string | null; reasoning_content?: string | null; tool_calls?: ToolCallDelta[] };
    finish_reason?: string | null;
  }[];
}

export interface ChatRequest {
  messages: ChatMessage[];
  /** 思考的深浅：DeepSeek 开着思考时传成 reasoning_effort，Claude 传成 effort，别的服务商不认。聊天和生成骨架用 low 就够，省时间。 */
  effort?: "low" | "medium" | "high";
  /**
   * 不要思考。填结构化内容（世界骨架、导演的设计）时用：DeepSeek 默认会先想四十秒再动笔，
   * 关掉后同样的内容十几秒写完。Claude Opus 5.5 关不掉思考，靠 effort 压低。
   */
  noThinking?: boolean;
  /** 让模型自己决定想不想、想多少（服务商支持时；不支持就照常）。noThinking 优先。 */
  adaptiveThinking?: boolean;
  /** 模型开始想的时候发一条 thinking 事件，好让界面显示"在想"。 */
  reportThinking?: boolean;
  /** 工具参数每到一段就调一次（只有 OpenAI 兼容接口会调）。拍照识别靠它边生成边把译文推给手机。 */
  onToolArguments?: (delta: string) => void;
  /** 流结束时报一次用量（服务商给了才有），用来记花费和耗时（见 trace.ts）；挂着 record 的再交一份原样的输入输出。 */
  meter?: Meter;
  /** 不给就是这一轮不允许调用工具，模型只能说话。 */
  tools?: ToolDefinition[];
  signal?: AbortSignal;
}

/**
 * 让模型调用指定的工具交回结构化结果（开世界、导演都用这个），返回工具参数的原始 JSON 字符串。
 * 不用强制工具调用（有的模型不支持），而是在提示词里要求；模型没调用时报错，由调用方决定是否重试。
 */
export async function requestToolCall(spec: string, env: Env, request: ChatRequest & { tools: ToolDefinition[] }, toolName: string): Promise<string> {
  return (await requestToolCallTurn(spec, env, request, toolName)).call.function.arguments;
}

/**
 * 和 requestToolCall 一样，另外交回那次调用本身和这一轮的思考：要把它原样放回对话里接着问的时候用
 * （思考模式下带工具调用的那条要把 reasoning_content 交回去，不然 400）。
 */
export async function requestToolCallTurn(spec: string, env: Env, request: ChatRequest & { tools: ToolDefinition[] }, toolName: string): Promise<{ call: ToolCall; reasoning: string }> {
  let text = "";
  for await (const event of streamChat(spec, env, request)) {
    if (event.type === "text") {
      text += event.text;
    } else if (event.type === "end") {
      const call = event.toolCalls.find((candidate) => candidate.function.name === toolName);
      if (call) return { call, reasoning: event.reasoning };
    }
  }
  const error = new ModelRequestError(200, `模型没有调用 ${toolName}，说了 ${text.length} 个字`, text.slice(0, 200));
  reportFailure(request, error);
  throw error;
}

type ClaudeStream = (model: string, auth: { apiKey: string; baseURL: string; workspaceId?: string }, request: ChatRequest) => AsyncGenerator<StreamEvent>;
let claude: ClaudeStream | undefined;

/** 评测进程把 Claude 接进来。线上代码从不调用它。 */
export function connectClaude(stream: ClaudeStream): void {
  claude = stream;
}

/** 逐段产出模型回复的文字，最后产出一条 end，带上要调用的工具。失败了先报给 meter.failed 再抛。 */
export async function* streamChat(spec: string, env: Env, request: ChatRequest): AsyncGenerator<StreamEvent> {
  // 熔断（运行时开关 models，见 flags.ts）：全站的模型调用关着，直接当联系不上。是有意关的，不记成模型出错。
  if (globallyOff("models", env)) throw new ModelUnavailableError("全站的模型调用关着（运行时开关 models）");
  const held = request.meter?.held?.();
  if (held) throw new ModelUnavailableError(`这个号现在不调模型（${held}）`);
  try {
    yield* streamOnce(spec, env, request);
  } catch (error) {
    reportFailure(request, error);
    throw error;
  }
}

async function* streamOnce(spec: string, env: Env, request: ChatRequest): AsyncGenerator<StreamEvent> {
  const { api, baseURL, model, apiKey, thinkingOff, thinkingAdaptive, reasoningEffort } = resolve(spec, env);
  if (api === "anthropic") {
    if (!claude) throw new ModelUnavailableError("Claude 只在评测里接，线上用不了");
    if (!apiKey) throw new ModelUnavailableError("Claude 需要 API key");
    yield* claude(model, { apiKey, baseURL, workspaceId: env.ANTHROPIC_WORKSPACE_ID || undefined }, request);
    return;
  }
  // native 是给 Claude 的，OpenAI 兼容接口不认识，发之前去掉。
  const messages = request.messages.map((message) => {
    if (message.role !== "assistant" || !message.native) return message;
    const { native: _native, ...rest } = message;
    return rest;
  });
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;
  const started = Date.now();
  const params = { model, ...thinkingParams(request, { thinkingOff, thinkingAdaptive, reasoningEffort }) };
  // include_usage：最后一个片段带上用量（含命中缓存的 token），记花费用。
  const body = JSON.stringify({ ...params, messages, tools: request.tools, stream: true, stream_options: { include_usage: true } });
  const { response, release, sentAt } = await openStream(spec, `${baseURL}/chat/completions`, { method: "POST", headers, body }, request.signal);

  // 工具调用是分片来的：同一个 index 先给 id 和名字，参数分多次拼。
  const calls: ToolCall[] = [];
  let reasoning = "";
  let stopped: string | undefined;
  let firstMs: number | undefined;
  let textMs: number | undefined;
  let toolMs: number | undefined;
  let thinkEndMs: number | undefined;
  /** 交出去的全部正文（回放记输出用）。 */
  let spoken = "";
  let usage: StreamChunk["usage"];
  // 正文里还没交出去的字（结尾可能是 DSML 标记的开头）；出现标记以后的整段收在 dsml 里，结束时当工具调用解析。
  let pending = "";
  let dsml: string | undefined;
  let dsmlError: string | undefined;
  /** 这一轮算不算完整：不完整的那句话（给调用方的错），完整就是 undefined。 */
  const incomplete = (toolCalls: ToolCall[]): string | undefined => {
    if (dsmlError) return dsmlError;
    // 被打断（服务商资源不够）或被过滤的回话、写到一半被截断的工具调用：都不是完整的一轮，当失败处理。只是话说长了被截断照常收下。
    if (stopped === "content_filter") return "回答被服务商过滤了";
    if (stopped === "insufficient_system_resource") return "服务商资源不够，回答被打断了";
    if (stopped === "length" && toolCalls.length > 0) return "输出被截断，工具参数不完整";
    if (toolCalls.some((call) => !call.id || !call.function.name)) return "工具调用缺少 id 或名字";
    return undefined;
  };
  const finish = (): StreamEvent => {
    const toolCalls = calls.filter(Boolean);
    const error = incomplete(toolCalls);
    if (request.meter && usage) {
      const metered: Usage = {
        model: spec,
        prompt: usage.prompt_tokens ?? 0,
        cached: usage.prompt_cache_hit_tokens ?? usage.prompt_tokens_details?.cached_tokens ?? 0,
        completion: usage.completion_tokens ?? 0,
        reasoning: usage.completion_tokens_details?.reasoning_tokens ?? 0,
        ms: Date.now() - started,
        ...(firstMs !== undefined ? { firstMs } : {}),
        ...(textMs !== undefined ? { textMs } : {}),
        ...(toolMs !== undefined ? { toolMs } : {}),
        ...(thinkEndMs !== undefined ? { thinkEndMs } : {}),
      };
      request.meter(metered);
      // 回放：记账出错不能耽误这一轮。
      try {
        request.meter.record?.({
          messages,
          ...(request.tools ? { tools: request.tools } : {}),
          params,
          output: { text: spoken, reasoning, toolCalls: toolCalls.map((call) => ({ name: call.function.name, arguments: call.function.arguments })), ...(stopped ? { finish: stopped } : {}), ...(error ? { error } : {}) },
          usage: metered,
          startedAt: new Date(started).toISOString(),
        });
      } catch (recordError) {
        log.error("replay.record", {}, recordError);
      }
    }
    if (error) throw new ModelRequestError(200, error);
    return { type: "end", toolCalls, reasoning };
  };
  /** 流结束：写进正文的工具调用转成正常的，剩下的字交出去，再出 end。 */
  function* drain(): Generator<StreamEvent> {
    if (dsml !== undefined) {
      const parsed = parseDsmlCalls(dsml);
      if (parsed.calls.length === 0) dsmlError = "模型把工具调用写进了正文，没写完整";
      else if (!request.tools?.length) dsmlError = "这一轮没给工具，模型却写了工具调用";
      else calls.push(...parsed.calls.map((call, index) => ({ id: `dsml_${calls.length + index}`, type: "function" as const, function: call })));
      pending += parsed.after;
      dsml = undefined;
    }
    if (pending && !dsmlError) {
      spoken += pending;
      yield { type: "text", text: pending };
    }
    pending = "";
    yield finish();
  }

  // SSE：一行一个 "data: {...}"，以 "data: [DONE]" 结束；可能有空行和 ": keep-alive" 注释行。
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  // 最近一次收到 data 行的时间。服务商排队时只发「: keep-alive」，那不算有进展。
  let lastData: number | undefined;
  try {
    for (;;) {
      const deadline = lastData === undefined ? sentAt + transport.firstDataMs : lastData + transport.stallMs;
      const { value, done } = await readBefore(reader, deadline, () =>
        lastData === undefined
          ? new ModelRequestError(504, `${Math.round(transport.firstDataMs / 1000)} 秒还没开始生成（服务商在排队）`)
          : new ModelRequestError(504, `生成到一半停了 ${Math.round(transport.stallMs / 1000)} 秒`),
      );
      if (done) break;
      buffer += value;
      let newline: number;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line.startsWith("data:")) continue;
        lastData = Date.now();
        const data = line.slice(5).trim();
        if (data === "[DONE]") {
          yield* drain();
          return;
        }
        let chunk: StreamChunk;
        try {
          chunk = JSON.parse(data) as StreamChunk;
        } catch {
          throw new ModelRequestError(200, `看不懂的流式片段：${data}`);
        }
        if (typeof chunk !== "object" || chunk === null) throw new ModelRequestError(200, `看不懂的流式片段：${data}`);
        if (chunk.usage) usage = chunk.usage;
        const choice = chunk.choices?.[0];
        if (choice?.finish_reason) stopped = choice.finish_reason;
        const delta = choice?.delta;
        if (!delta) continue;
        if (firstMs === undefined && (delta.reasoning_content || delta.content || delta.tool_calls)) firstMs = Date.now() - started;
        if (textMs === undefined && delta.content?.trim()) textMs = Date.now() - started;
        if (toolMs === undefined && delta.tool_calls?.length) toolMs = Date.now() - started;
        if (delta.reasoning_content) {
          if (request.reportThinking && reasoning.length === 0) yield { type: "thinking" };
          reasoning += delta.reasoning_content;
          thinkEndMs = Date.now() - started;
        }
        if (delta.content) {
          if (dsml !== undefined) {
            dsml += delta.content;
          } else {
            pending += delta.content;
            const marker = DSML_MARKER.exec(pending);
            if (marker) {
              dsml = pending.slice(marker.index);
              pending = pending.slice(0, marker.index);
            }
            // 结尾可能是标记的开头，先留着，等下一段再定。
            const keep = marker ? 0 : dsmlPrefixLength(pending);
            const ready = pending.slice(0, pending.length - keep);
            pending = pending.slice(ready.length);
            if (ready) {
              spoken += ready;
              yield { type: "text", text: ready };
            }
          }
        }
        for (const piece of delta.tool_calls ?? []) {
          // 没带序号的分片：带 id 的是新的一个调用，不带的接在上一个后面。
          const index = piece.index ?? (piece.id || calls.length === 0 ? calls.length : calls.length - 1);
          const call = (calls[index] ??= { id: "", type: "function", function: { name: "", arguments: "" } });
          if (piece.id) call.id = piece.id;
          if (piece.function?.name) call.function.name += piece.function.name;
          if (piece.function?.arguments) {
            call.function.arguments += piece.function.arguments;
            request.onToolArguments?.(piece.function.arguments);
          }
        }
      }
    }
    // 有的服务商不发 [DONE]，直接关流。
    yield* drain();
  } finally {
    // 调用方不往下读了（他点了停止、新的一句顶掉了这次回复）、或者卡住超时了，也把连接断掉，不然服务商还会接着生成、接着计费，用量却没人记。
    // 正常读完时这一步什么都不做。
    reader.cancel().catch(() => {});
    release();
  }
}

/**
 * 连服务商的限时和重来。拿到能读的流以前出的错可以放心重来：服务商还没开始生成，不会重复说话、重复计费。
 * 开始读流以后不再重来，排队排太久、生成到一半卡住都按 504 报出去，交给调用方（回话那边显示没回成、能重试）。
 * 原来一次 502、一次排队就是一句「没回成」，卡住时要等到 App 那边放弃。测试里把等待改短。
 */
export const transport = {
  /** 一次最多发几回，含第一回。 */
  attempts: 3,
  /** 第 n 回失败后等多久再发（毫秒），再加最多三成的随机抖动，免得一起重来。 */
  backoffMs: [400, 1200],
  /** 服务商的 Retry-After 最多听多久；要等更久就不等了，直接报错。 */
  maxRetryAfterMs: 4_000,
  /** 从第一回发出算起超过这么久，不再重来：他在等回话，再试也晚了。 */
  retryWindowMs: 15_000,
  /** 发出去多久还没拿到响应头，这一回就算没回应。 */
  headersMs: 25_000,
  /** 拿到流以后多久还没有第一个 data 行。DeepSeek 忙的时候只发 keep-alive，能一直排到 10 分钟。 */
  firstDataMs: 45_000,
  /** 两个 data 行之间最多隔多久（开着思考时思考也是一行一行来的）。 */
  stallMs: 60_000,
};

/** 这些状态码重来也没用，和没配密钥一样算「联系不上」：密钥失效、余额不够、没权限、模型名写错。 */
const UNAVAILABLE_STATUSES = new Set([401, 402, 403, 404]);
/** 服务商忙、网关出错、超时：等一下重来多半就好。0 是根本没连上（网络错误）。 */
const RETRYABLE_STATUSES = new Set([0, 408, 409, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524]);

type StreamingResponse = Response & { body: ReadableStream<Uint8Array> };
type Opened = { ok: true; response: StreamingResponse; release: () => void; sentAt: number };
type Failed = { ok: false; status: number; detail: string; retryAfter: string | null };

/** 发一回：调用方的 signal 转给这一回自己的 signal，响应头超时也从这里断开。 */
async function sendOnce(url: string, init: RequestInit, callerSignal: AbortSignal | undefined): Promise<Opened | Failed> {
  const controller = new AbortController();
  const forward = () => controller.abort(callerSignal?.reason);
  callerSignal?.addEventListener("abort", forward, { once: true });
  const release = () => callerSignal?.removeEventListener("abort", forward);
  const sentAt = Date.now();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException("no response headers", "TimeoutError"));
  }, transport.headersMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    if (response.ok && response.body) return { ok: true, response: response as StreamingResponse, release, sentAt };
    const detail = await response.text().catch(() => "");
    release();
    return { ok: false, status: response.status, detail, retryAfter: response.headers.get("retry-after") };
  } catch (error) {
    release();
    if (callerSignal?.aborted) throw callerSignal.reason;
    const detail = timedOut ? `${Math.round(transport.headersMs / 1000)} 秒没有回应` : `连不上服务商：${error instanceof Error ? error.message : String(error)}`;
    return { ok: false, status: timedOut ? 504 : 0, detail, retryAfter: null };
  } finally {
    clearTimeout(timer);
  }
}

/** 发请求，直到拿到能读的流；该重来的按 transport 重来，不该的直接报错。 */
async function openStream(spec: string, url: string, init: RequestInit, callerSignal: AbortSignal | undefined): Promise<Opened> {
  const firstSent = Date.now();
  for (let attempt = 1; ; attempt++) {
    callerSignal?.throwIfAborted();
    const result = await sendOnce(url, init, callerSignal);
    if (result.ok) return result;
    if (UNAVAILABLE_STATUSES.has(result.status)) throw new ModelUnavailableError(`${spec} 用不了（${result.status}）：${result.detail.slice(0, 300)}`);
    const error = new ModelRequestError(result.status, result.detail);
    const wait = retryDelay(attempt, result.retryAfter);
    if (!RETRYABLE_STATUSES.has(result.status) || attempt >= transport.attempts || wait === undefined || Date.now() + wait - firstSent > transport.retryWindowMs) throw error;
    log.warn("llm.retry", { model: spec, attempt, status: result.status, waitMs: Math.round(wait) });
    await sleep(wait, callerSignal);
  }
}

/** 第 attempt 回失败以后等多久。服务商说了 Retry-After 就至少等那么久，要等太久就是 undefined（不重来了）。 */
export function retryDelay(attempt: number, retryAfter: string | null, random = Math.random()): number | undefined {
  const backoff = (transport.backoffMs[attempt - 1] ?? transport.backoffMs.at(-1) ?? 0) * (1 + 0.3 * random);
  if (!retryAfter) return backoff;
  const seconds = Number(retryAfter);
  const asked = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now();
  if (!Number.isFinite(asked)) return backoff;
  if (asked > transport.maxRetryAfterMs) return undefined;
  return Math.max(backoff, asked);
}

function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    const stop = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    signal?.addEventListener("abort", stop, { once: true });
  });
}

/** 读下一段，deadline（毫秒时间戳）以前没来就报 timeout 给的错。超时以后流由调用方的 finally 断开。 */
async function readBefore<Chunk>(reader: ReadableStreamDefaultReader<Chunk>, deadline: number, timeout: () => Error): Promise<ReadableStreamReadResult<Chunk>> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw timeout();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      reader.read(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(timeout()), remaining);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** 请求体里和思考有关的参数：关掉、交给模型自己定、或者照常开着；开着时带上想多深。 */
function thinkingParams(
  request: ChatRequest,
  provider: { thinkingOff?: Record<string, unknown>; thinkingAdaptive?: Record<string, unknown>; reasoningEffort?: boolean },
): Record<string, unknown> {
  if (request.noThinking) return provider.thinkingOff ?? {};
  return {
    ...(request.adaptiveThinking ? provider.thinkingAdaptive ?? {} : {}),
    ...(provider.reasoningEffort && request.effort ? { reasoning_effort: request.effort } : {}),
  };
}
