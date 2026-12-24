import type { ChatMessage, ToolDefinition } from "../../platform/llm.ts";
import type { Find } from "../edition/finds.ts";

/**
 * 卡分两步：回话里 show_card 只交卡面的要点（标题、用途、卡面原料、要取图的真东西，三百 token 上下），
 * 卡先以要点的卡面出现；点开以后看的内容（blocks）在这里另起一次小调用写（低思考、小提示词，只给这张卡、他那句话和这一轮查到的），
 * 写好补到卡上（App 收到这张卡的更新照常重画）。以前回话那一轮在开口前后要先写完一两千 token 的卡，出卡那几轮首字 16 到 27 秒。
 * 点开时另写报告的卡（card-report.ts：带 key、know/decide/keep）不用写这一截，他自己的数（track）也不用。
 */

export const CARD_BODY_TOOL_NAME = "write_card_body";

/** 写正文的工具：只有 blocks 一个字段，写法和 show_card、计划里的 blocks 一样（tools/cards.ts 的 CARD_BLOCKS_SCHEMA）。 */
export function cardBodyTool(blocksSchema: Record<string, unknown>): ToolDefinition {
  return {
    type: "function",
    function: {
      name: CARD_BODY_TOOL_NAME,
      description: "交回这张卡点开以后看的内容。",
      parameters: { type: "object", properties: { blocks: blocksSchema }, required: ["blocks"], additionalProperties: false },
    },
  };
}

/** 要不要另写正文：点开没有另写的报告、不是他自己的数、在追的事，也还没有内容的卡。 */
export function needsBody(card: { key?: string; report?: boolean; blocks?: unknown[]; face?: { job?: string } }): boolean {
  if (card.report || card.blocks?.length) return false;
  if (card.key?.startsWith("goal-")) return false;
  return card.face?.job !== "track";
}

export interface CardBodyInput {
  /** 这张卡现在的样子（要点）。 */
  card: { title: string; detail?: string; face?: Record<string, unknown> };
  /** 他最近说的几句（最新的在后）。 */
  said?: string;
  /** 这一轮查到的原件（finds.ts）。 */
  finds: Find[];
  /** 写给他看的语言（「简体中文」这种）。 */
  language: string;
  /** 他那里现在几点（本地时间的一句）。 */
  nowText: string;
}

const SYSTEM = `你替 Sofy 给她刚递给他的一张卡写点开以后看的内容。卡面已经排好了（标题、说明、卡面上的东西），这里写点开才看的：
- 照这张卡的用途写：几样东西，每样一条写清是什么、为什么合他、在哪；要做的事，写清那几步；按时间的事，一行一个时间；查到的消息，写清发生了什么、具体的数、接下来是什么，带上出处。
- 材料里有的照材料写，名字、数、时间、地方要具体；材料里没有、你确实知道的可以写，拿不准的不写，不编网址和数字。
- 卡面上已经有的不再念一遍。短句，不写客套，不写「希望对你有帮助」。
交给 write_card_body。`;

/** 一条查到的原件给模型看的样子：名字、出处、日期、字段、摘录、网址。 */
function describeFind(find: Find): string {
  const fields = find.fields ? Object.entries(find.fields).map(([key, value]) => `${key}：${value}`).join("；") : "";
  return [`- ${find.name}${find.source ? `（${find.source}${find.date ? `，${find.date}` : ""}）` : find.date ? `（${find.date}）` : ""}`, fields ? `  ${fields}` : "", find.excerpt ? `  ${find.excerpt}` : "", find.url ? `  ${find.url}` : ""].filter(Boolean).join("\n");
}

/** 材料最多放多少字：小提示词，写得快。 */
const MATERIAL_CHARS = 6_000;

export function cardBodyMessages(input: CardBodyInput): ChatMessage[] {
  let materials = "";
  for (const find of input.finds) {
    const line = describeFind(find);
    if (materials.length + line.length > MATERIAL_CHARS) break;
    materials += `${line}\n`;
  }
  const card = JSON.stringify({ title: input.card.title, ...(input.card.detail ? { detail: input.card.detail } : {}), ...(input.card.face ? { face: input.card.face } : {}) });
  return [
    { role: "system", content: `${SYSTEM}\n用${input.language}写。现在是他那里 ${input.nowText}。` },
    { role: "user", content: `${input.said ? `他刚说：${input.said}\n\n` : ""}这张卡：${card}\n\n这一轮查到的：\n${materials.trim() || "（这一轮没查资料，凭你确实知道的写）"}` },
  ];
}

/** 卡面原料里给写正文的那次看的部分：去掉取到的图（只有网址，没有内容）。 */
export function faceForBody(face: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!face) return undefined;
  const { assets: _assets, playable: _playable, ...rest } = face;
  return rest;
}
