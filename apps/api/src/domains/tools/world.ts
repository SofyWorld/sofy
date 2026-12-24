import type { ToolDefinition } from "../../platform/llm.ts";
import { defineTool, LIMITS, optionalText, text, ToolInputError, type Tool, type Turn } from "./kit.ts";

/** 故事邀请：带他去一个故事世界。题材、他留下来的世界由世界系统给，开门由 SofyAgent 做。 */

export interface InviteInput {
  reason: string;
  purpose: "fun" | "reality";
  genreId?: string;
  presetTitle?: string;
  wish?: string;
  reality?: string;
  worldId?: string;
}

export interface InviteGenre {
  id: string;
  name: string;
  presets: string[];
}

export function inviteTool(genres: InviteGenre[], worlds: { id: string; title: string }[], invite: (input: InviteInput, turn: Turn) => string): Tool {
  return defineTool<InviteInput>({
    name: "invite_to_world",
    runsOn: "server",
    definition: () => inviteDefinition(genres, worlds),
    parse(args) {
      const purpose = args.purpose === "reality" ? "reality" : args.purpose === "fun" ? "fun" : null;
      if (!purpose) throw new ToolInputError("purpose 必须是 fun 或 reality");
      const optional = (key: string, max: number) => optionalText(args, key, max);
      const reality = optional("reality", LIMITS.inviteReality);
      if (purpose === "reality" && !reality) throw new ToolInputError("purpose 为 reality 时要写 reality");
      const genreId = optional("genreId", 40);
      const presetTitle = optional("presetTitle", 60);
      const wish = optional("wish", LIMITS.inviteWish);
      const worldId = optional("worldId", 64);
      return {
        reason: text(args, "reason", LIMITS.inviteReason),
        purpose,
        ...(genreId ? { genreId } : {}),
        ...(presetTitle ? { presetTitle } : {}),
        ...(wish ? { wish } : {}),
        ...(reality ? { reality } : {}),
        ...(worldId ? { worldId } : {}),
      };
    },
    run: async (input, { turn }) => invite(input, turn),
  });
}

/** 邀请工具的题材和预设剧本由调用方传入（来自世界系统），这里只管格式。 */
function inviteDefinition(genres: InviteGenre[], worlds: { id: string; title: string }[]): ToolDefinition {
  const genreList = genres.map((genre) => `${genre.id}（${genre.name}${genre.presets.length ? `，预设剧本：${genre.presets.join("、")}` : ""}）`).join("；");
  const worldList = worlds.length ? worlds.map((world) => `${world.id}（${world.title}）`).join("；") : "还没有";
  return {
    type: "function",
    function: {
      name: "invite_to_world",
      description: `带他去一个故事世界：对话里会出现一张邀请卡，他点"去看看"才会出发；去过之后这张卡就是那个世界的存档。两种情况用：他想玩、想放松、无聊、累了（purpose 填 fun）；或者现实里有件难事，可以先在故事里换个皮练一练（purpose 填 reality，并在 reality 里写清楚是什么事、要练什么）。他只是在抱怨、诉苦时先好好接话，不急着邀请。一轮最多邀请一次，他拒绝了就别再提。故事里经历的事可以聊，但游戏不换现实里的奖励。可选的题材：${genreList}。他留下来的世界：${worldList}。`,
      parameters: {
        type: "object",
        properties: {
          reason: { type: "string", description: `邀请卡上那一两句话：为什么是现在、为什么是那里，用你的口吻，短，不超过 ${LIMITS.inviteReason} 字` },
          purpose: { type: "string", enum: ["fun", "reality"] },
          genreId: { type: "string", description: "题材 id，不填就按 wish 猜" },
          presetTitle: { type: "string", description: "可选，用某个预设剧本" },
          wish: { type: "string", description: "可选，他说过想去什么样的地方、想当谁" },
          reality: { type: "string", description: "purpose 为 reality 时必填：现实里是什么事、他在担心什么、要练什么。只写需要的，不写具体人名" },
          worldId: { type: "string", description: "可选，回到他留下来的某个世界" },
        },
        required: ["reason", "purpose"],
        additionalProperties: false,
      },
    },
  };
}
