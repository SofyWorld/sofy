import type { Lang } from "@sofy/i18n/lang";
import { joinPhrases, t } from "../../platform/messages.ts";
import { MAX_PUSH_PER_DAY, normalizeClock, pushText, quietText, type Pace, type QuietWindow } from "../pace/pace.ts";
import { defineTool, functionTool, ToolInputError } from "./kit.ts";

/**
 * 他说想怎么被找：一天最多主动推送几次、哪段时间不推。改的是代码里拦推送的那道闸（pace.ts），
 * 说话长短、语气、卡片样子这些照旧用 remember 记成偏好。
 */

export const setPaceTool = defineTool<Pace & { clearQuiet: boolean }>({
  name: "set_pace",
  runsOn: "server",
  definition: () =>
    functionTool(
      "set_pace",
      "他说了想让你多久主动找他一次、哪段时间别推送打扰他（「别老推送了」「一天一次就够」「晚上十点后别找我」「可以多提醒我点」）时用，改的是系统拦推送的设置，到点真的照做。只给他说到的那一项。他约的提醒照常到点响，不受这个影响。改完用一句话告诉他改成了什么，他在记忆页「你的偏好」里也能看到、能删。",
      {
        type: "object",
        properties: {
          pushPerDay: { type: "integer", minimum: 0, maximum: MAX_PUSH_PER_DAY, description: `一天最多主动推送找他几次，0 到 ${MAX_PUSH_PER_DAY}。0 是不主动推送，要说的放主控台、等他打开 App 再说。默认是 2，「多一点」就是 3，「少一点」就是 1。` },
          quietFrom: { type: "string", description: "从几点起不推送，本地钟点 HH:mm，比如 22:00。和 quietTo 一起给。" },
          quietTo: { type: "string", description: "到几点恢复，本地钟点 HH:mm，比如 08:30。他没说就写 08:00。" },
          clearQuiet: { type: "boolean", description: "他说不用再避开哪段时间了：去掉以前定的不推时段，回到按他的作息估。" },
        },
        additionalProperties: false,
      },
    ),
  parse: (args) => {
    const pushPerDay = args.pushPerDay;
    if (pushPerDay !== undefined && (typeof pushPerDay !== "number" || !Number.isInteger(pushPerDay) || pushPerDay < 0 || pushPerDay > MAX_PUSH_PER_DAY)) {
      throw new ToolInputError(`pushPerDay 是 0 到 ${MAX_PUSH_PER_DAY} 的整数`);
    }
    let quiet: QuietWindow | undefined;
    if (args.quietFrom !== undefined || args.quietTo !== undefined) {
      const from = typeof args.quietFrom === "string" ? normalizeClock(args.quietFrom) : undefined;
      const to = typeof args.quietTo === "string" ? normalizeClock(args.quietTo) : undefined;
      if (!from || !to) throw new ToolInputError("quietFrom 和 quietTo 要一起给，格式 HH:mm");
      if (from === to) throw new ToolInputError("quietFrom 和 quietTo 不能是同一个钟点");
      quiet = { from, to };
    }
    const clearQuiet = args.clearQuiet === true;
    if (pushPerDay === undefined && !quiet && !clearQuiet) throw new ToolInputError("至少给一项：pushPerDay、quietFrom 加 quietTo、或者 clearQuiet");
    return { ...(pushPerDay !== undefined ? { pushPerDay } : {}), ...(quiet ? { quiet } : {}), clearQuiet };
  },
  async run(input, { host, turn, now }) {
    if (input.clearQuiet && !input.quiet) host.clearQuiet(now);
    const pace = input.pushPerDay !== undefined || input.quiet ? host.setPace({ ...(input.pushPerDay !== undefined ? { pushPerDay: input.pushPerDay } : {}), ...(input.quiet ? { quiet: input.quiet } : {}) }, turn.userSeq, now) : undefined;
    // 给他看的那行小字用他说话的语言，回给模型的用中文。
    const changes = (lang: Lang) => [
      input.pushPerDay !== undefined ? pushText(input.pushPerDay, lang) : "",
      input.quiet ? quietText(input.quiet, lang) : input.clearQuiet ? t(lang, "pace.noQuiet") : "",
    ].filter(Boolean);
    host.note("bell.badge", host.msg("note.pace", { change: joinPhrases(host.textLang, changes(host.textLang)) }));
    const changed = changes("zh-Hans");
    turn.acted = true;
    return `改好了：${changed.join("；")}。${pace ? `现在一天最多推送 ${pace.pushPerDay} 次${pace.quiet ? `，${pace.quiet.from} 到 ${pace.quiet.to} 不推` : ""}。` : ""}界面上已经有一行小字。用一句话跟他确认就好：他没说的部分（比如几点恢复）是你定的，顺口说一句可以改；不替他编理由，不另起话题。`;
  },
});
