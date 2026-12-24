import type { ToolDefinition } from "./llm.ts";

/**
 * 这一轮要不要先想一想，由模型自己判断。
 * 每轮先不开思考地问一次，模型手边多一个 think 工具：它觉得这句话值得想（要出主意、排计划、做取舍、
 * 分析一件事），第一件事就调 think，我们再开着思考重问一次；闲聊、应一声、记一下就直接回，一秒多出字。
 * 只有要想的那一轮多一次往返，其他轮没有额外开销，也不用另外调一次模型做分类。
 */
export const THINK_TOOL_NAME = "think";

export const THINK_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: THINK_TOOL_NAME,
    description:
      "先想一想再回他。他要你出主意、排计划、做取舍、分析一件事、改一段东西，或者这件事你一下子答不好、答浅了会让他白费力气时，第一件事就调用它，不要先说话；你会得到时间仔细想，然后再回他。闲聊、应一声、记一件事、简单的问题，不要调用，直接回。",
    parameters: {
      type: "object",
      properties: {
        depth: {
          type: "string",
          enum: ["light", "deep"],
          description: "想多深：light 是理一理再说（多数情况，比如排个计划、给个建议）；deep 是真的难、要掂量好几面的（比如要不要换城市、怎么谈一份合同）。想得越深他等得越久。",
        },
      },
      required: ["depth"],
      additionalProperties: false,
    },
  },
};

/** think 调用里模型选的深浅，换成请求的 effort。看不懂就按浅的来。 */
export function thinkingEffort(rawArguments: string): "low" | "high" {
  try {
    return (JSON.parse(rawArguments || "{}") as { depth?: string }).depth === "deep" ? "high" : "low";
  } catch {
    return "low";
  }
}
