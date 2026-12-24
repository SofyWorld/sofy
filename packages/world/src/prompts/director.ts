import type { Genre } from "../genres/index.ts";
import type { ToolSpec } from "../host-tools.ts";
import type { EpisodeDesign } from "../types.ts";

/**
 * 导演：只在为现实而去时出场，在开世界之前把现实里的问题换成一集故事的设计。
 * 它拿到的是 Sofy 转达的那部分现实，产出的设计交给开世界和主持人，主持人看不到原始的现实信息。
 */

export const SUBMIT_DESIGN_TOOL: ToolSpec = {
  type: "function",
  function: {
    name: "submit_design",
    description: "交回这一集的设计。",
    parameters: {
      type: "object",
      properties: {
        practice: { type: "string", description: "这一集要练的能力，一句话，比如\"在压力下先讲结论\"" },
        reskin: { type: "string", description: "现实的处境换成了故事里的什么处境，一两句" },
        role: { type: "string", description: "玩家魂穿成的人，身份和处境" },
        pressure: { type: "string", description: "压力从哪来：对手是谁、为什么难" },
        keyMoments: { type: "array", items: { type: "string" }, description: "两三个给玩家练的关键时刻" },
        successSignals: { type: "array", items: { type: "string" }, description: "玩家怎么做就算练到了，两三条，具体到行为" },
      },
      required: ["practice", "reskin", "role", "pressure", "keyMoments", "successSignals"],
    },
  },
};

export function buildDirectorSystemPrompt(genre: Genre): string {
  const reskins = genre.reskins.map((entry) => `- ${entry.reality}：${entry.story.join("；")}`).join("\n");
  return `你是 Sofy 世界里的导演，玩家看不到你。Sofy 要带玩家去「${genre.name}」走一趟，原因是玩家现实里有一件事。你的工作是把这件事换个皮，设计成一集好玩的故事，让玩家在故事里自然地练到现实里需要的那个能力。

# 原则
- 换皮，不照搬。面试不是在故事里再面一次试，而是一个压力、结构、要练的能力都相同，但场景好玩的处境。
- 不说教。故事里没有人会说"你要学会……"，练习藏在情节里。
- 难度适中。要有真实的压力，但玩家努力一下能做到。
- 现实里的具体人名、公司名、细节不要带进故事。

# 这个题材里常见的换法
${reskins || "（这个题材没有现成的换法，自己设计）"}

想好后调用 submit_design 交回，不要输出别的文字。`;
}

export function buildDirectorRequest(reality: string): string {
  return `# Sofy 转达的现实\n${reality}`;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "").map((entry) => entry.trim()) : [];
}

export class DirectorError extends Error {}

export function parseDesign(rawArguments: string): EpisodeDesign {
  let value: unknown;
  try {
    value = JSON.parse(rawArguments);
  } catch {
    throw new DirectorError("submit_design 的参数不是合法的 JSON");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new DirectorError("submit_design 的参数必须是对象");
  const record = value as Record<string, unknown>;
  const text = (key: string) => (typeof record[key] === "string" ? (record[key] as string).trim() : "");
  const design: EpisodeDesign = {
    practice: text("practice"),
    reskin: text("reskin"),
    role: text("role"),
    pressure: text("pressure"),
    keyMoments: strings(record.keyMoments),
    successSignals: strings(record.successSignals),
  };
  if (!design.practice || !design.reskin || !design.role) throw new DirectorError("缺少 practice、reskin 或 role");
  return design;
}
