import type { Lang } from "@sofy/i18n/lang";
import { t, wordSpace, type MessageId } from "../../platform/messages.ts";
import { describeRepeat, parseRepeat, type Repeat } from "./repeat.ts";
import { ToolInputError } from "../tools/kit.ts";

/**
 * 常见的几类专属技能把做法、到点的时间、账本记什么都先写好，Sofy 认出是这一类只填他的那几个参数，不用每次现编做法：
 * 回得更稳，到点照做法办时也少走弯路，省钱。长尾的照旧从头拼，拼的时候也拿最像的模板当起点。
 * 已经是正式功能的不做成模板：在追的事（track_goal）、长期里看的数（track_metric）、一次性的提醒（set_reminder）。
 * 哪些该升成模板、再升成正式功能，看后台的技能和「想要」按次数排（见 wishes.ts）。
 *
 * 给他看的字在字表里（skillTemplate.*）：工具页上摆的那几行跟着手机的语言，建好的技能（什么时候用、怎么做、到点那句话）
 * 跟着他说话的语言，他在技能页上看得懂、能改。给模型看的说明（label、hint）照旧是中文。
 */

export interface TemplateParam {
  key: string;
  /** 给模型看的说明，带一个例子。 */
  hint: string;
  optional?: boolean;
}

/** 工具页上摆出来的样子：一句大白话、一行灰字、一件黏土物件，点了把 prompt 写进输入框的开头，他接着说完。 */
export interface SkillStarter {
  title: string;
  detail: string;
  prompt: string;
  /** 黏土物件名（App 的 ClayObject）。 */
  object: string;
}

export interface SkillTemplate {
  id: string;
  /** 工具页上的那一行：字是字表里的 id。 */
  starter: { title: MessageId; detail: MessageId; prompt: MessageId; object: string };
  /** 一行，写进 save_skill 的说明：这类需求长什么样。 */
  label: string;
  params: TemplateParam[];
  /** 没给 schedule 时用的默认时间；null 是默认不自己跑。 */
  schedule: Repeat | null;
  /** 按参数写出「什么时候用」和「怎么做」，到点只说一句的写 say。可不给的参数没给时不在 params 里。 */
  build(params: Record<string, string>, lang: Lang): { when: string; steps: string; say?: string };
}

const weekday = (time: string): Repeat => ({ every: "weekday", time });
const daily = (time: string): Repeat => ({ every: "day", time });

export const SKILL_TEMPLATES: SkillTemplate[] = [
  {
    id: "reminder",
    starter: { title: "skillTemplate.reminder.title", detail: "skillTemplate.reminder.detail", prompt: "skillTemplate.reminder.prompt", object: "clock" },
    label: "重复的提醒：每天、每个工作日、每周几到点提醒一件事（点咖啡、吃药、交房租、给爸妈打电话）。schedule 必给",
    params: [
      { key: "what", hint: "提醒什么，几个字，比如「点咖啡」「吃维生素」" },
      { key: "say", hint: "到点发给他的那句话，你的口吻，比如「九点了，咖啡点了吗？」；不给就用「该{what}了」", optional: true },
    ],
    schedule: null,
    build: ({ what = "", say = "" }, lang) => ({
      when: t(lang, "skillTemplate.reminder.when", { what }),
      steps: t(lang, "skillTemplate.reminder.steps", { what }),
      say: say || t(lang, "skillTemplate.reminder.say", { what }),
    }),
  },
  {
    id: "watch",
    starter: { title: "skillTemplate.watch.title", detail: "skillTemplate.watch.detail", prompt: "skillTemplate.watch.prompt", object: "coins" },
    label: "盯着一样会变的东西：基金、股票、金价、汇率、机票、某个商品的价格，到点查一次，过了他说的线才告诉他",
    params: [
      { key: "items", hint: "盯哪几样，写全名，有代码带代码，比如「易方达蓝筹精选 005827、招商中证白酒 161725」" },
      { key: "rule", hint: "什么情况告诉他，用他的话，比如「任何一只跌超 2%」「低于 1500 元」「比上次变了就说」" },
    ],
    schedule: weekday("21:00"),
    build: ({ items = "", rule = "" }, lang) => ({
      when: t(lang, "skillTemplate.whenAsked", { thing: items }),
      steps: t(lang, "skillTemplate.watch.steps", { items, rule }),
    }),
  },
  {
    id: "log",
    starter: { title: "skillTemplate.log.title", detail: "skillTemplate.log.detail", prompt: "skillTemplate.log.prompt", object: "checklist" },
    label: "记一件事的流水：宠物吃喝、面种喂养、身体症状、植物浇水、花销以外的生活记录，他说起就记，定期回看",
    params: [
      { key: "subject", hint: "记什么，比如「猫」「酸面种」「过敏」" },
      { key: "fields", hint: "每次记哪些，比如「吃了多少、吐没吐、精神怎么样」" },
      { key: "alert", hint: "什么情况要提醒他，比如「连着两天吃不到半碗」；没有就不给", optional: true },
    ],
    schedule: { every: "week", days: [7], time: "21:00" },
    build: ({ subject = "", fields = "", alert = "" }, lang) => ({
      when: t(lang, "skillTemplate.whenMentioned", { thing: subject }),
      steps: alert ? t(lang, "skillTemplate.log.steps", { subject, fields, alert }) : t(lang, "skillTemplate.log.stepsQuiet", { subject, fields }),
    }),
  },
  {
    id: "digest",
    starter: { title: "skillTemplate.digest.title", detail: "skillTemplate.digest.detail", prompt: "skillTemplate.digest.prompt", object: "globe" },
    label: "每天一份简报：某个领域的新消息、今天的天气和穿什么、某个比赛或发布的进展，到点查好说给他",
    params: [
      { key: "topic", hint: "要什么，比如「AI 圈昨天的大新闻」「上海今天的天气和穿什么」" },
      { key: "size", hint: "要多少，比如「三条」「一句话」", optional: true },
    ],
    schedule: daily("08:00"),
    build: ({ topic = "", size = "" }, lang) => ({
      when: t(lang, "skillTemplate.whenAsked", { thing: topic }),
      steps: t(lang, "skillTemplate.digest.steps", { topic, size: size || t(lang, "skillTemplate.digest.size") }),
    }),
  },
  {
    id: "checkin",
    starter: { title: "skillTemplate.checkin.title", detail: "skillTemplate.checkin.detail", prompt: "skillTemplate.checkin.prompt", object: "cards" },
    label: "打卡：每天到点问一句他做没做（背单词、运动、冥想、早睡），记下来，连着断了提醒",
    params: [
      { key: "habit", hint: "打什么卡，比如「背单词」「跑步」" },
    ],
    schedule: daily("21:00"),
    build: ({ habit = "" }, lang) => ({
      when: t(lang, "skillTemplate.whenMentioned", { thing: habit }),
      steps: t(lang, "skillTemplate.checkin.steps", { habit }),
    }),
  },
];

/** 写进 save_skill 说明的那几行。 */
export function templateLines(): string {
  return SKILL_TEMPLATES.map((template) => `- ${template.id}：${template.label}。参数 ${template.params.map((param) => `${param.key}（${param.hint}${param.optional ? "，可不给" : ""}）`).join("；")}。${template.schedule ? `默认${describeRepeat(template.schedule)} 自己跑` : "默认不自己跑"}`).join("\n");
}

/**
 * 写进 save_skill 说明里的短目录：模板名、管什么、参数名。整段说明（templateLines）每轮都带会让提示词长一千多 token、
 * 首字慢小半秒，所以整段放进知识库（read_guide 的 skills），要建技能、参数没把握时模型自己翻，平时只留这一行。
 */
export function templateIndex(): string {
  return SKILL_TEMPLATES.map((template) => `${template.id}（${template.label.split("：")[0]}，参数 ${template.params.map((param) => param.key).join("、")}）`).join("；");
}

/**
 * 按模板把一个技能补全：模型给了的（when、steps、schedule、say）优先，没给的用模板的，写成 lang（他说话的语言）。
 * 参数缺了说清缺哪个（给模型看，中文）。
 */
export function applyTemplate(
  id: string,
  raw: unknown,
  given: { when?: string; steps?: string; schedule?: Repeat | null; say?: string | null },
  lang: Lang = "zh-Hans",
): { when: string; steps: string; schedule: Repeat | null; say?: string } {
  const template = SKILL_TEMPLATES.find((candidate) => candidate.id === id);
  if (!template) throw new ToolInputError(`没有叫 ${id} 的模板，可用的是 ${SKILL_TEMPLATES.map((candidate) => candidate.id).join("、")}`);
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const params: Record<string, string> = {};
  for (const param of template.params) {
    const value = source[param.key];
    if (typeof value === "string" && value.trim()) params[param.key] = value.trim();
    else if (!param.optional) throw new ToolInputError(`模板 ${id} 要给 params.${param.key}：${param.hint}`);
  }
  const built = template.build(params, lang);
  const schedule = given.schedule === undefined ? template.schedule : given.schedule;
  if (id === "reminder" && !schedule) throw new ToolInputError("重复的提醒要给 schedule：什么时候提醒");
  const say = given.say === undefined ? built.say : (given.say ?? undefined);
  return {
    when: given.when?.trim() || built.when,
    // 做法以模板为准（这就是模板的意义：稳、省）；模型另外写的当补充接在后面，太长就截掉。
    steps: given.steps?.trim() ? `${built.steps}\n${t(lang, "skillTemplate.extra", { text: [...given.steps.trim()].slice(0, Math.max(0, 760 - [...built.steps].length)).join("") })}` : built.steps,
    schedule: schedule ? parseRepeat(schedule) : null,
    ...(say ? { say } : {}),
  };
}

/**
 * 工具页上摆的：他还没用过的那几类，最多 limit 个，按模板的顺序，用手机的语言。
 * 开头那句点了写进输入框让他接着打，英文这类词间有空格的语言后面先留一个空格。
 */
export function starterViews(used: Set<string>, lang: Lang, limit = 3): (SkillStarter & { id: string })[] {
  return SKILL_TEMPLATES.filter((template) => !used.has(template.id))
    .slice(0, limit)
    .map(({ id, starter }) => ({ id, title: t(lang, starter.title), detail: t(lang, starter.detail), prompt: `${t(lang, starter.prompt)}${wordSpace(lang)}`, object: starter.object }));
}
