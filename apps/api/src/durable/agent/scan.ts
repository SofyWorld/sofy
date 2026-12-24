import { langFromLocale } from "@sofy/i18n/lang";
import { buildTurnContext } from "@sofy/memory";
import type { ScanDishInfo, ScanDishLookupRequest, ScanRequest } from "@sofy/protocol";
import {
  buildDishLookupMessages,
  buildTranslationRequestText,
  buildTranslationSystemPrompt,
  completedLines,
  languageFor,
  parseDishInfo,
  parseTranslation,
  ScanResultError,
  SUBMIT_DISH_TOOL,
  SUBMIT_TRANSLATION_TOOL,
  type ScanStreamEvent,
} from "../../domains/conversation/scan.ts";
import { memoryEmbedder } from "../../domains/memory/memory-adapters.ts";
import { ModelRequestError, ModelUnavailableError, requestToolCall } from "../../platform/llm.ts";
import { log } from "../../platform/log.ts";
import { t } from "../../platform/messages.ts";
import type { SofyWiring } from "./wiring.ts";

/** 拍照翻译：流式的译文，点一道菜再认这道菜。 */
export class AgentScan {
  constructor(private readonly wiring: SofyWiring) {}

  /**
   * 拍照识别的流式版（经 POST /scan/stream）：模型写完一行译文就推给手机，一行一个 JSON（NDJSON），
   * 最后一条是完整结果。手机不用干等十来秒，第一行一两秒就能盖上去。
   */
  stream(request: ScanRequest): ReadableStream<Uint8Array> {
    const { env } = this.wiring.host;
    const encoder = new TextEncoder();
    const lineIds = new Set(request.lines.map((line) => line.id));
    return new ReadableStream<Uint8Array>({
      start: async (controller) => {
        const send = (event: ScanStreamEvent) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        const seen = new Set<string>();
        let partial = "";
        try {
          // 这一步只翻译（快）；认菜等他点了再做（lookupDish）。
          const raw = await requestToolCall(env.SOFY_MODEL, env, {
            messages: [
              { role: "system", content: buildTranslationSystemPrompt(languageFor(request.locale)) },
              { role: "user", content: buildTranslationRequestText(request) },
            ],
            tools: [SUBMIT_TRANSLATION_TOOL],
            effort: "low",
            noThinking: true,
            meter: this.wiring.meter.meter("scan"),
            onToolArguments: (delta) => {
              partial += delta;
              for (const line of completedLines(partial, lineIds, seen)) send({ type: "line", line });
            },
          }, SUBMIT_TRANSLATION_TOOL.function.name);
          send({ type: "result", result: parseTranslation(raw, request) });
        } catch (error) {
          if (!(error instanceof ModelUnavailableError || error instanceof ModelRequestError || error instanceof ScanResultError)) throw error;
          log.error("scan.failed", {}, error);
          send({ type: "error", message: t(langFromLocale(request.locale), "error.scanUnclear") });
        }
        controller.close();
      },
    });
  }

  /** 他点了照片上的一道菜（经 POST /scan/dish）：认这道菜的价格、说明、提醒。要他的忌口，所以在这里做。 */
  async lookupDish(request: ScanDishLookupRequest): Promise<ScanDishInfo | null> {
    const { env } = this.wiring.host;
    try {
      const memory = await buildTurnContext(this.wiring.mind, { userText: "饮食 忌口 过敏 不吃 口味", now: new Date(), timezone: this.wiring.profile.timezone, embedder: memoryEmbedder(env), includeTime: false });
      const aboutHim = [memory.portrait, memory.dynamic].filter((block) => block.trim().length > 0).join("\n\n");
      // 模型偶尔交回坏掉的 JSON，再要一次。
      for (let attempt = 0; ; attempt++) {
        const raw = await requestToolCall(env.SOFY_MODEL, env, { messages: buildDishLookupMessages(request, aboutHim), tools: [SUBMIT_DISH_TOOL], effort: "low", noThinking: true, meter: this.wiring.meter.meter("scan") }, SUBMIT_DISH_TOOL.function.name);
        try {
          return parseDishInfo(raw);
        } catch (error) {
          if (!(error instanceof ScanResultError) || attempt === 1) throw error;
        }
      }
    } catch (error) {
      if (!(error instanceof ModelUnavailableError || error instanceof ModelRequestError || error instanceof ScanResultError)) throw error;
      log.error("scan_dish.failed", {}, error);
      return null;
    }
  }
}
