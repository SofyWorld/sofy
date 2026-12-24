import { describeSurroundings, parsePlace, type SurroundingsStore } from "./surroundings.ts";
import { defineTool, functionTool, TOOL_FAILED, type ToolHost } from "../tools/kit.ts";

/** 问位置的工具要的：通用的那些，加上他身边的情况（大致位置、天气、时区变化）。 */
export interface LocationToolHost extends ToolHost {
  readonly surroundings: SurroundingsStore;
}

/**
 * 他大概在哪：用手机的模糊定位（只到城市），顺带查那里今明两天的天气。
 * 定位权限不在第一次打开时要，而是在他问天气、附近、出门这类事、Sofy 第一次调这个工具时由手机弹出来：
 * 他正想要答案，这时候要最自然。给过以后，App 每次回到前台自己交一份位置，不用再调。
 */

/** 手机上执行时用的名字，手机在 hello 里报上自己会不会。 */
export const DEVICE_LOCATE = "location.here";

function describeLocateFailure(error: string): string {
  switch (error) {
    case "permission_denied":
      return "他没给定位权限（或者在设置里关了）。这一轮和以后都别再调这个工具：要知道他在哪个城市就直接问一句，他不想说就按不知道来";
    case "unsupported":
    case "offline":
      return "他的手机现在没连着（或者 App 版本太旧），拿不到位置。要知道他在哪个城市就直接问一句";
    case "on_computer":
      return "他现在是在电脑上用你，这台电脑没给位置。要知道他在哪个城市就直接问一句";
    case "timeout":
      return "手机那边一直没回音（可能权限弹窗他还没点）。先按不知道他在哪回答，或者问他一句在哪个城市";
    default:
      return `手机没拿到位置（${error}）。要知道他在哪个城市就直接问一句`;
  }
}

export const getLocationTool = defineTool<Record<string, never>, LocationToolHost>({
  name: "get_location",
  runsOn: "device",
  definition: () =>
    functionTool(
      "get_location",
      "看他现在大概在哪个城市，顺带拿到那里今天、明天的天气。用的是手机的模糊定位，只到城市。他问天气、要不要带伞、穿什么、附近有什么、当地的事，而系统说明里还没有「他在哪」时调用；系统说明里已经有、而且是最近的，就直接用，不用调。第一次调用时手机会弹定位权限，他拒绝了就照实说、改成问他在哪个城市，别再调。",
      { type: "object", properties: {}, additionalProperties: false },
    ),
  parse: () => ({}),
  async run(_input, { host, now }) {
    const result = await host.callDevice(DEVICE_LOCATE, {});
    if (!result.ok) return `${TOOL_FAILED}${describeLocateFailure(result.error)}。`;
    let raw: unknown;
    try {
      raw = JSON.parse(result.detail ?? "");
    } catch {
      return `${TOOL_FAILED}手机交回来的位置看不懂。要知道他在哪个城市就直接问一句。`;
    }
    const place = parsePlace(raw);
    if (!place) return `${TOOL_FAILED}手机交回来的位置看不懂。要知道他在哪个城市就直接问一句。`;
    host.surroundings.savePlace(place, now);
    await host.surroundings.refreshWeather(now, host.timezone);
    host.note("location", host.msg("note.readLocation"));
    const facts = describeSurroundings(host.surroundings, now, host.timezone, { for: "chat" });
    return `${facts}\n只到城市，说不出他在哪条街；天气是预报，照实说，别编没给的数。`;
  },
});
