import type { ToolDefinition } from "../../platform/llm.ts";
import type { Tool } from "../tools/index.ts";

/**
 * 这一轮回话给模型哪些工具。
 *
 * 排法：谁都有的在前，记忆工具，最后才是只有部分人、部分时候有的（在追的事才给的、连了健康才给的、他的技能、他连的账号）。
 * DeepSeek 把工具说明整段插在人设后面，前面那一截所有人一样，就是所有人共用的一段前缀缓存；他自己的那几样变了，只影响最后一截往后。
 * 同一个号一轮里、轮与轮之间工具数组都不要增减：数组一变，从变的地方往后一万多 token 全不命中（最后一轮也不去掉工具，见 reply-layer）。
 */
/** 只在他有在追的事时才给的工具：排计划、记练习、考错题和单词。 */
export const GOAL_ONLY_TOOLS = new Set(["plan_goal", "log_practice", "exam_words"]);

/** 只有部分人、部分时候才给的工具（在追的事才给的、连了手表或手机健康才给的）：排在工具说明的最后一截。 */
export function conditionalTool(name: string): boolean {
  return GOAL_ONLY_TOOLS.has(name) || name === "read_health" || name === "screen_result";
}

/** 工具用够了、这一次只说话时加的那句。工具数组照样带着：一去掉，前缀从人设后面就断了。 */
export const LAST_ROUND_NOTE = "（这一轮不再调用工具，直接把要说的话说完。）";

export function replyTools(shared: Tool[], memoryTools: ToolDefinition[], personal: Tool[] = []): ToolDefinition[] {
  return [...shared.map((tool) => tool.definition()), ...memoryTools, ...personal.map((tool) => tool.definition())];
}

/** 回话里说自己已经办了某件事（放进日历、记上、设好提醒）。这一轮却没调工具时，SofyAgent 让它补上真的去做。 */
export function claimsDone(text: string): boolean {
  return /(放进|记进|加进|写进|加到|放到).{0,6}日历|记上了|记下了|记住了|记好了|设好了|提醒你/.test(text);
}

/** 回话里说要去查、去翻（「我先查一下原诗」），这一轮却没调工具就停了：他得催一句才有下文。 */
export function promisesLookup(text: string): boolean {
  return /我(先|去|再|马上|这就)?(查|翻|搜|找|看)一?下|我(先|去|再)(查|翻|搜|找)|等我(查|翻|搜|找)/.test(text);
}

/** 说了要查却没查时那条系统说明。 */
export function lookupNudge(said: string): string {
  return `你刚才说了「${said.trim()}」，但这一轮没有调用任何工具就停了，他得再问一遍才有下文。现在就调用对应的工具去查，查完把结果直接说给他；查不了就一句话照实说。`;
}

/** 补做时那条系统说明。 */
export function claimNudge(said: string): string {
  return `你刚才说了「${said.trim()}」，但这一轮没有调用任何工具，他的手机上什么都没有。现在调用对应的工具把这件事真的办了（日历 add_event，在追的事 track_goal，提醒 set_reminder，记住一件事 remember），办完不用再说话；办不了就用一句话照实更正。`;
}

/** 当前这段对话至少带这么多条原文（够的话），和以前一样。 */
const CONTEXT_ITEMS = 60;
/**
 * 原文满了以后，窗口的开头每多 CONTEXT_STEP 条才往后挪一次：窗口在 60 到 79 条之间，一档里每多一条窗口就长一条，
 * 从不比以前少。
 * 以前每多一条就挪一条，提示词的开头每轮都变，前缀缓存只剩系统提示那一段。
 */
const CONTEXT_STEP = 20;

/** 这一轮带多少条原文：想带 wanted 条，满了一档一档地挪，开头不每轮都变。 */
export function contextWindow(wanted: number): number {
  if (wanted <= CONTEXT_ITEMS) return wanted;
  return CONTEXT_ITEMS + ((wanted - CONTEXT_ITEMS) % CONTEXT_STEP);
}
