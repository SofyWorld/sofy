import { addDays, describeDay, loadWorkCalendar } from "../../platform/days.ts";
import { defineTool, functionTool, ToolInputError } from "./kit.ts";

/**
 * 查一段日子：哪天放假、调休哪天上班、农历几号、哪天是节气。每轮已经带着今天和接下来两个月的假期，
 * 问得更远（明年春节哪天、日本黄金周放几天）或者要逐日排计划时才用它。
 */

/** 一次最多查多少天：排一个学期的计划够了，再长就分开查。 */
const MAX_DAYS = 120;
/** 超过这么多天就只列特殊的日子，普通的上班日只算个数。 */
const LIST_ALL_UNDER = 21;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

interface LookUpDaysInput {
  from: string;
  to: string;
  region: string | undefined;
}

export const lookUpDaysTool = defineTool<LookUpDaysInput>({
  name: "look_up_days",
  runsOn: "server",
  definition: () =>
    functionTool(
      "look_up_days",
      "查一段日子哪天放假、哪天调休上班、农历几号、哪天是节气。每轮开头的「日子」里已经有今天和接下来两个月的假期，那里有的不用查；问得更远（明年春节哪天、中秋是几号、日本黄金周放几天），或者要按天排计划、算还剩几个工作日时用。放假安排按官方通知，不要凭印象说。",
      {
        type: "object",
        properties: {
          from: { type: "string", description: "从哪天起，YYYY-MM-DD。" },
          to: { type: "string", description: `到哪天，YYYY-MM-DD，含这天。最多 ${MAX_DAYS} 天。` },
          region: { type: "string", description: "哪个国家或地区的假期，两个字母（CN、JP、US、HK）。不给就是他所在的地方。" },
        },
        required: ["from", "to"],
        additionalProperties: false,
      },
    ),
  parse: (args) => {
    const from = typeof args.from === "string" ? args.from.trim() : "";
    const to = typeof args.to === "string" ? args.to.trim() : "";
    if (!DAY_PATTERN.test(from) || !DAY_PATTERN.test(to)) throw new ToolInputError("from 和 to 要是 YYYY-MM-DD");
    const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;
    if (!Number.isFinite(days) || days < 1) throw new ToolInputError("to 要在 from 当天或之后");
    if (days > MAX_DAYS) throw new ToolInputError(`一次最多查 ${MAX_DAYS} 天，分开查`);
    const region = typeof args.region === "string" && /^[A-Za-z]{2}$/.test(args.region.trim()) ? args.region.trim().toUpperCase() : undefined;
    return { from, to, region };
  },
  async run(input, { host }) {
    const region = input.region ?? host.region;
    const years = [Number(input.from.slice(0, 4)), Number(input.to.slice(0, 4))];
    const calendar = await loadWorkCalendar(region, years);
    const withLunar = host.textLang.startsWith("zh") || region === "CN" || region === "TW" || region === "HK";
    const lines: string[] = [];
    let workdays = 0;
    let total = 0;
    for (let day = input.from; day <= input.to; day = addDays(day, 1)) {
      const facts = calendar.facts(day);
      total++;
      if (facts.workday) workdays++;
      const special = facts.holiday || facts.swapFor || facts.term || (withLunar && facts.festival);
      if (total <= LIST_ALL_UNDER || special) lines.push(describeDay(facts, withLunar));
    }
    const listedAll = total <= LIST_ALL_UNDER;
    const where = region ? `${region} ` : "";
    const note = region ? "" : "（不知道他在哪个地区，只按周一到周五算上班。）";
    return `${where}${input.from} 到 ${input.to} 共 ${total} 天，上班 ${workdays} 天，休息 ${total - workdays} 天。${note}\n${listedAll ? "" : "只列放假、调休、节气和节日，其余是普通的上班日和周末：\n"}${lines.join("\n")}`;
  },
});
