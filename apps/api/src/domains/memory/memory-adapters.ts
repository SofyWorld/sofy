import type { Embedder, JsonModel } from "@sofy/memory";
import { ModelRequestError, requestToolCall, type ChatMessage, type Meter, type ToolDefinition } from "../../platform/llm.ts";
import { log } from "../../platform/log.ts";

/**
 * 记忆包（packages/memory）要的两样东西：交回 JSON 的模型、算向量的嵌入模型。记忆包不关心是哪家，这里接上。
 */

/** Workers AI 的多语言嵌入模型，中英混合都能用。换模型时记忆包会把旧向量当成缺失重算。 */
const EMBEDDING_MODEL = "@cf/baai/bge-m3";
/** 默认一次最多等多久（回话那一轮另有更短的等法，见 tools-layer 的 buildContext）。 */
const EMBED_BUDGET_MS = 600;
/**
 * 后台补向量（一段收尾、夜里整理、引导页、他在记忆页改了一条）一批最多等多久。以前也是 600 毫秒：一批几十条常常超时，
 * 返回空、什么都没存，下次还是这么多没补，向量检索那一路一直缺东西。
 */
const BACKGROUND_EMBED_BUDGET_MS = 15_000;

/**
 * 提取和夜间整理用的模型，配置在 MEMORY_MODEL。
 * 有的模型不支持强制调用工具（Opus 5.5、DeepSeek 的思考模式），所以和开世界一样靠提示词要求，没调用就再催一次。
 */
export function memoryModel(env: Env, meter?: Meter, options: { think?: boolean } = {}): JsonModel {
  // 提取、夜间整理要想清楚（effort high）；记忆页的概述这类照着现成的条目写一段话的，不用想。
  const thinking = options.think === false ? { noThinking: true } : { effort: "high" as const };
  const spec = env.MEMORY_MODEL;
  return {
    name: spec,
    async generate(request) {
      const tool: ToolDefinition = { type: "function", function: { name: request.name, description: request.description, parameters: request.schema } };
      const messages: ChatMessage[] = [
        { role: "system", content: request.system },
        { role: "user", content: request.user },
      ];
      let raw: string;
      try {
        raw = await requestToolCall(spec, env, { messages, tools: [tool], ...thinking, ...(meter ? { meter } : {}) }, request.name);
      } catch (error) {
        if (!(error instanceof ModelRequestError) || error.status !== 200) throw error;
        messages.push({ role: "user", content: `请调用 ${request.name} 交回结果。` });
        raw = await requestToolCall(spec, env, { messages, tools: [tool], ...thinking, ...(meter ? { meter } : {}) }, request.name);
      }
      try {
        return { value: JSON.parse(raw) as unknown };
      } catch {
        throw new ModelRequestError(200, `${request.name} 的参数不是合法的 JSON：${raw.slice(0, 200)}`);
      }
    },
  };
}

/**
 * 嵌入出错时返回空结果，记忆包就只走全文和人名两条检索道。记忆出问题不能卡住回话。budgetMs：最多等多久，等不到当没算出来。
 */
export function memoryEmbedder(env: Env, budgetMs = EMBED_BUDGET_MS): Embedder {
  return {
    model: EMBEDDING_MODEL,
    async embed(texts) {
      if (texts.length === 0) return [];
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        // 慢了就不等：超时只走全文检索，别让一句"在吗"卡在算向量上。
        const output = await Promise.race([
          env.AI.run(EMBEDDING_MODEL, { text: texts }),
          new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), budgetMs);
          }),
        ]);
        if (!output) return [];
        return "data" in output && Array.isArray(output.data) ? output.data : [];
      } catch (error) {
        log.error("memory.embedding_failed", {}, error);
        return [];
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/** 后台补向量用的：不挡任何人说话，一批等得久一点，补得上。 */
export function backgroundEmbedder(env: Env): Embedder {
  return memoryEmbedder(env, BACKGROUND_EMBED_BUDGET_MS);
}
