import { DESIGN_GUIDE } from "../conversation/knowledge/design.ts";
import { PRESENTING_LAYERS } from "../conversation/knowledge/presenting.ts";
import { templateLines } from "../skills/skill-templates.ts";
import { defineTool, functionTool, ToolInputError } from "./kit.ts";

/**
 * read_guide：Sofy 的知识库。一份份做法参考不常驻提示词，
 * 工具说明里只列名字，真要用时 Sofy 自己翻。加一份就是在 GUIDES 里加一项。
 */
const GUIDES: Record<string, { when: string; text: string }> = {
  design: {
    when: "设计方法（Sofy 设计系统的手艺）：要认真排版、做页面或海报、给他的设计提意见、判断用卡还是用字的时候",
    text: DESIGN_GUIDE,
  },
  // 做法说明都按需翻，不靠关键词切进提示词（原来 scenarios 里的几段搬到这里和各个工具的说明里）。
  presenting: {
    when: "他报了一个关于自己的数，拿不准要不要记进长期、记成什么样（track_metric 之前）",
    text: PRESENTING_LAYERS,
  },
  self: {
    when: "他问你能做什么、怎么用你、你是干什么的、能不能语音聊",
    text: [
      "不列清单。从他给过你的信息里挑一件你现在就能替他做的事，说清你会怎么做、什么时候来找他，问他要不要现在开始。",
      "再用一句话说清你是怎样的：他想做成的事交给你，你记着、排着，到点来找他，看他做得怎样自己调节奏；他给你的睡眠、日程、天气你也会看着，先替他想到。",
      "不说「搭子」「工具」，不用「不是……是……」。",
      "看图：聊到作品、风格、地方、人，你能递一张带真图的卡，图是查来的（维基百科、豆瓣、苹果目录），查不到的只写名字；你不会画图，也不生成图。问起来照实说。",
      "语音：他可以按住输入框右边的黑色按钮说话，松手就发；想连着聊，点加号里的「打电话」，你的回话会念出来，随时能打断。长按你的任何一句话也能听。问起来照实说。",
    ].join("\n"),
  },
  // 模板说明当工具按需取，不靠关键词切。save_skill 说明里只有一行目录，参数要细看时来翻。
  skills: {
    when: "专属技能的模板：每个模板管什么、参数怎么填、默认几点自己跑。要用 save_skill 建技能、参数没把握时翻",
    text: `常见的照下面的模板建，只填他的那几样（save_skill 的 template 加 params），做法和默认时间用模板的：\n${templateLines()}`,
  },
};

export const readGuideTool = defineTool<{ topic: string }>({
  name: "read_guide",
  runsOn: "server",
  definition: () =>
    functionTool(
      "read_guide",
      `翻你自己的知识库，拿一份做法参考。只在这件事真要做好、你心里没底时翻，平常聊天、出普通卡片都不用。现在有：\n${Object.entries(GUIDES)
        .map(([topic, guide]) => `- ${topic}：${guide.when}`)
        .join("\n")}\n翻过的这一轮记着用，不用跟他提你翻了。`,
      {
        type: "object",
        properties: { topic: { type: "string", enum: Object.keys(GUIDES) } },
        required: ["topic"],
        additionalProperties: false,
      },
    ),
  parse: (args) => {
    const topic = args.topic;
    if (typeof topic !== "string" || !(topic in GUIDES)) throw new ToolInputError(`topic 只能是 ${Object.keys(GUIDES).join("、")}`);
    return { topic };
  },
  async run({ topic }) {
    return GUIDES[topic]!.text;
  },
});
