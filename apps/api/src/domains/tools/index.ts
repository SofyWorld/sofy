import { addEventTool, DEVICE_ADD_EVENT, DEVICE_REMOVE_EVENT, type CalendarToolHost } from "./calendar.ts";
import { lookUpDaysTool } from "./days.ts";
import { lookUpTitleTool } from "./library.ts";
import { examWordsTool, lookUpPoemTool, lookUpWordTool } from "./dictionary.ts";
import { offerChoicesTool, removeCardTool, showCardTool } from "./cards.ts";
import { readFileTool, writeDocumentTool } from "./files.ts";
import { readGuideTool } from "./guides.ts";
import { setPaceTool } from "./pace.ts";
import { logPracticeTool, planGoalTool, trackGoalTool, type GoalToolHost } from "../goals/tools.ts";
import { readHealthTool, trackMetricTool, type HealthToolHost } from "../health/tools.ts";
import { parseArguments, type Tool as KitTool, type ToolContext } from "./kit.ts";
import { DEVICE_LOCATE, getLocationTool, type LocationToolHost } from "../proactive/location-tool.ts";
import { cancelReminderTool, setReminderTool } from "./reminders.ts";
import { readPageTool, searchWebTool, type WebToolHost } from "./web.ts";
import { screenResultTool } from "./screen.ts";
import { noteWishTool } from "../ops/wishes.ts";

/**
 * 工具注册表：Sofy 在现实这一半能用的工具，一个模块一行。
 * 记忆工具在 @sofy/memory，故事邀请要世界系统的数据，都由 SofyAgent 在这一轮现拼进来。
 */
/** SofyAgent 给工具的完整 host：通用的那些，加上各个领域的工具自己声明要的存储。 */
export type ToolHost = GoalToolHost & HealthToolHost & LocationToolHost & WebToolHost & CalendarToolHost;

/** 注册表里的工具，按完整的 host 调。 */
export type Tool = KitTool<ToolHost>;

export const REALITY_TOOLS: Tool[] = [trackGoalTool, planGoalTool, logPracticeTool, addEventTool, setReminderTool, cancelReminderTool, showCardTool, removeCardTool, offerChoicesTool, searchWebTool, readPageTool, readFileTool, writeDocumentTool, readGuideTool, readHealthTool, trackMetricTool, getLocationTool, setPaceTool, noteWishTool, lookUpDaysTool, lookUpTitleTool, lookUpWordTool, examWordsTool, lookUpPoemTool, screenResultTool];

/** 手机上能执行的工具，手机在 hello 里报自己会哪些。 */
export const DEVICE_TOOLS = [DEVICE_ADD_EVENT, DEVICE_REMOVE_EVENT, DEVICE_LOCATE] as const;

/** 按名字找到工具并执行。找不到返回 undefined，交给调用方处理（比如记忆工具）。 */
export function findTool(tools: Tool[], name: string): Tool | undefined {
  return tools.find((tool) => tool.name === name);
}

export function invokeTool(tool: Tool, rawArguments: string, context: ToolContext<ToolHost>): Promise<string> {
  return tool.invoke(parseArguments(rawArguments), context);
}

export { inviteTool, type InviteInput } from "./world.ts";
export { TOOL_FAILED, ToolInputError, type DeviceResult, type Turn } from "./kit.ts";
