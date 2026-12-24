import type { MessageValues } from "@sofy/i18n/format";
import type { ScreenResult } from "./screen.ts";
import type { Lang } from "@sofy/i18n/lang";
import type { FeedBody, FileRef } from "@sofy/protocol";
import type { CalendarChange, CalendarOwner } from "../reminders/calendar-queue.ts";
import type { ToolDefinition } from "../../platform/llm.ts";
import type { MessageId } from "../../platform/messages.ts";
import type { EffectivePace, Pace } from "../pace/pace.ts";

/**
 * 工具模块的骨架。
 * 一个工具 = 给模型看的定义 + 参数校验 + 执行。形状和 MCP 的 tool 一样；执行要用的存储、界面、手机，
 * 都从 ToolHost 拿，不碰 SofyAgent 的内部。
 */

/** 工具没做成时交还给模型的结果开头。Sofy 看到它会再走一轮，把实情告诉他。 */
export const TOOL_FAILED = "没做成：";

/**
 * 参数不对时抛这个，消息原样作为工具结果交还给模型，让它自己改。同样的校验也挡着 App 直接发来的请求（工具页改技能），
 * 那时给他看的是 forPerson：按他的语言写的同一个意思；没给就原样显示 message。
 */
export class ToolInputError extends Error {
  readonly forPerson: ((lang: Lang) => string) | undefined;

  constructor(message: string, forPerson?: (lang: Lang) => string) {
    super(message);
    this.forPerson = forPerson;
  }
}

/** 这一轮里已经做过的事，防止一轮里刷出好几张卡、好几组选项。 */
export interface Turn {
  acted: boolean;
  offeredChoices: boolean;
  shownCard?: boolean;
  /** 这一轮 show_card 出了几张、这一组的标识（CardBody.group）。 */
  cardsShown?: number;
  cardGroup?: string;
  /** 这一轮写过一份资料了（write_document）。 */
  wroteDocument?: boolean;
  invited: boolean;
  /** 他这一轮那句话的序号，记忆的出处。 */
  userSeq: number;
  /** 他最近说的几句话（最新的在最后）：自查新上屏的东西时对照它。 */
  said?: string;
  /** 这一轮搜索、读网页查到的那几条的编号（见 finds.ts），排卡时交给写卡的那次。 */
  finds?: string[];
  /** 他这一轮是点了哪张卡上的按钮说的话（那张卡的 key）。这一轮出的卡默认就是更新那张。 */
  fromCard?: string;
  /** 技能自己跑的那一轮，照做法这次不用打扰他（stay_quiet）：为什么，记进技能的「上次」。 */
  quiet?: string;
  /** 这一轮递出去、点开以后的内容还要另写的卡（对话流里那一条的 id，见 card-body.ts）。 */
  cardBodies?: string[];
  /** 这一轮递出去、点开有报告的卡（key）：后台提前写好报告（proactive-layer 的 prewriteCards）。 */
  reportCards?: string[];
}

/** 手机执行一个工具的结果。error 是给模型看的原因，比如 permission_denied、offline、timeout。 */
export type DeviceResult = { ok: true; detail?: string } | { ok: false; error: string };

export type CardFeedBody = Extract<FeedBody, { type: "card" }>;

/**
 * 工具执行时都能用的东西。SofyAgent 实现它。某个领域自己的存储不放这里：那个领域的工具在自己的目录里写，
 * 声明一个加上自己存储的 host（看 goals/tools.ts 的 GoalToolHost），tools/index.ts 把它们拼成完整的 ToolHost。
 */
export interface ToolHost {
  readonly env: Env;
  readonly timezone: string;
  /** 他在哪个国家或地区（两个字母，CN、JP），按时区和手机地区猜的；猜不出是 undefined。 */
  readonly region: string | undefined;
  /** 系统小字、卡片上的字用的语言（跟着他说的话），和里面日期、时刻的格式。 */
  readonly textLang: Lang;
  readonly noteLocale: string;
  /** messages/zh-Hans.json 里的一条，按 textLang 取。 */
  msg(id: MessageId, values?: MessageValues): string;
  /** 对话里一行小字，说明 Sofy 做了什么。 */
  note(symbol: string, text: string): void;
  /**
   * 发一张卡；带 key 且发过的就原地更新，返回 true。放上主控台的卡没给 key、或者和一张开着的卡是同一件事，
   * 也是更新那张（见 shelf.ts）。fromCard 见 Turn。
   */
  putCard(card: CardFeedBody, fromCard?: string): boolean;
  /** 和 putCard 一样放一张卡，另外交回放进去的那一条：哪条（id）、最后放成了什么样（report 这些是放的时候才定的）。 */
  placeCard(card: CardFeedBody, fromCard?: string): { updated: boolean; itemId: string; card: CardFeedBody };
  /** 现在还摆在他主控台上的卡（同一个 key 只算最新那张，过期和撤掉的不算）。 */
  shelfCards(): CardFeedBody[];
  /** 卡上、按钮上认得的网址：查到过的、他自己发来的。 */
  knownUrls(): string[];
  /** 往对话里追加一条（选项、草稿这类不是卡片的条目）。 */
  post(body: FeedBody): void;
  scheduleAt(at: Date, callback: "remind" | "checkin", payload: Record<string, string>): Promise<string>;
  cancelScheduled(id: string): Promise<boolean>;
  upcomingReminders(): Promise<{ id: string; at: string; text: string; eventId?: string }[]>;
  /** 记忆里记得的他身边的一个人（按名字或别名找），没有返回 null。替别人追的事用它对上那个人。 */
  knownPerson(name: string): { name: string; relation: string | null } | null;
  /** 交给他正在用的那台手机执行。手机没报这个工具、不在线、超时，都返回 ok: false。 */
  callDevice(tool: string, input: Record<string, unknown>): Promise<DeviceResult>;
  /** 他有没有一台能收推送的设备（iPhone、Mac、安卓，或者开了通知的浏览器）。没有的话，到点只能等他自己打开 Sofy 才看得到。 */
  canPush(): boolean;
  /** 手机没连着，日历这会儿改不了：记下，手机上的 Sofy 连上时补上（见 calendar-queue.ts）。 */
  calendarLater(change: CalendarChange): void;
  /** 在等着补写的那条改挂到另一处（见 CalendarQueue.move）。 */
  calendarMove(from: CalendarOwner, to: CalendarOwner): boolean;
  /** 一个文件里抽出来的文字，从第 from 个字起最多 limit 个字。没有这个文件返回 undefined。 */
  readFile(id: string, from: number, limit: number): { name: string; text: string; chars: number; storedChars: number } | undefined;
  /** 他说了想怎么被找（set_pace）：写进记忆里的偏好，返回改完以后的节奏。 */
  setPace(change: Pace, userSeq: number | null, now: Date): EffectivePace;
  /** 去掉他以前定的不推时段。 */
  clearQuiet(now: Date): EffectivePace;
  /** 把 Sofy 写好的一份资料存成文件，返回对话里用的信息。 */
  saveDocument(name: string, markdown: string): Promise<FileRef>;
  /** 拼不出来的事记一笔「想要」，进全局那本（见 wishes.ts）。发出去不等。 */
  recordWish(want: string, missing: string): void;
  /** 这一轮是他用操作按钮交过来的一屏：把办完的结果写成灵动岛上的一块（screen.ts）。不是这种轮返回 false。 */
  screenResult(result: ScreenResult): boolean;
}

export interface ToolContext<Host extends ToolHost = ToolHost> {
  host: Host;
  turn: Turn;
  now: Date;
  /** 不是模型调的，是他在页面上直接改的（长期页）：改过的格子记成他定的。 */
  by?: "user";
}

/** 一个工具模块。Input 是校验后的参数。 */
export interface ToolSpec<Input, Host extends ToolHost = ToolHost> {
  name: string;
  /** server：在后端执行；device：要用到他的手机（日历这类），结果从手机回来。 */
  runsOn: "server" | "device";
  definition(): ToolDefinition;
  parse(args: Record<string, unknown>): Input;
  run(input: Input, context: ToolContext<Host>): Promise<string>;
}

/** 注册表里的工具：参数类型擦掉，统一按原始参数调用。 */
export interface Tool<Host extends ToolHost = ToolHost> {
  name: string;
  runsOn: "server" | "device";
  definition(): ToolDefinition;
  invoke(args: Record<string, unknown>, context: ToolContext<Host>): Promise<string>;
}

export function defineTool<Input, Host extends ToolHost = ToolHost>(spec: ToolSpec<Input, Host>): Tool<Host> {
  return {
    name: spec.name,
    runsOn: spec.runsOn,
    definition: () => spec.definition(),
    invoke: (args, context) => spec.run(spec.parse(args), context),
  };
}

/** 一个函数工具的定义。 */
export function functionTool(name: string, description: string, parameters: Record<string, unknown>): ToolDefinition {
  return { type: "function", function: { name, description, parameters } };
}

// MARK: 参数校验

export const LIMITS = {
  reminderText: 30,
  /** 同时挂着的提醒上限，防止模型失控刷出几百个定时任务。 */
  activeReminders: 50,
  /** 最远能提前多久设提醒。 */
  reminderHorizonDays: 366,
  choiceTitle: 24,
  /** 票根上那句方案说明。 */
  choiceDetail: 40,
  choices: 3,
  inviteReason: 80,
  inviteWish: 300,
  inviteReality: 600,
  eventTitle: 20,
  eventLocation: 120,
  eventNotes: 500,
  /** 日程最远能排到多久以后。 */
  eventHorizonDays: 366,
  /** 一个日程最长几天（全天的跨天日程，比如出差）。 */
  eventMaxDays: 31,
  /** 卡片标题的硬上限；对话里的卡建议 16 字以内。Sofy 在主控台写的卡标题要是一句单拿出来也看得懂的话，会长一些。 */
  cardTitleMax: 32,
  cardDetail: 60,
  cardBlocks: 3,
  cardText: 300,
  /** 一块里最多几项。卡片上会折叠，点开详情页看全部。 */
  cardItems: 20,
  /** 一张书卡最多几本：再多就不是推荐了。 */
  cardBooks: 4,
  cardFacts: 5,
  cardShort: 24,
  cardItemText: 60,
  cardActions: 2,
  cardKey: 40,
  goalTitle: 24,
  goalShort: 40,
  goalNudge: 50,
  stickerText: 4,
  stickerCode: 8,
} as const;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 模型给的原始参数（JSON 字符串）解析成对象。 */
export function parseArguments(rawArguments: string): Record<string, unknown> {
  let args: unknown;
  try {
    args = JSON.parse(rawArguments || "{}");
  } catch {
    throw new ToolInputError("参数不是合法的 JSON");
  }
  if (!isRecord(args)) throw new ToolInputError("参数必须是一个对象");
  return args;
}

/**
 * 一段字在卡上占多宽：汉字、假名、全角符号算 1，字母、数字、半角符号算半个
 */
/**
 * 一行小字里带的内容（记住的那句、提醒的事、搜的词、卡的标题）：并成一行，长了截掉，后面加「…」。
 * 小字只说做了什么，内容 Sofy 的话里有，不在小字里再念一遍。width 按 displayWidth 算。
 */
export function noteLine(value: string, width = 20): string {
  const line = value.replace(/\s+/g, " ").trim();
  if (displayWidth(line) <= width) return line;
  let kept = "";
  for (const char of line) {
    if (displayWidth(kept + char) > width - 0.5) break;
    kept += char;
  }
  return `${kept.trimEnd()}…`;
}

export function displayWidth(value: string): number {
  let width = 0;
  for (const char of value) width += /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uffef]/u.test(char) ? 1 : 0.5;
  return width;
}

export function text(args: Record<string, unknown>, key: string, max: number): string {
  const value = args[key];
  if (typeof value !== "string" || value.trim().length === 0) throw new ToolInputError(`${key} 必须是非空字符串`);
  const trimmed = value.trim();
  if (displayWidth(trimmed) > max) throw new ToolInputError(`${key} 太长了，不超过 ${max} 字（英文按两个字母算一个字）`);
  return trimmed;
}

/** 可选的字符串参数：没给或是空串当没给，给了就按 text 的规则校验。 */
export function optionalText(args: Record<string, unknown>, key: string, max: number): string | undefined {
  const value = args[key];
  return typeof value === "string" && value.trim() ? text(args, key, max) : undefined;
}

/** 对象数组参数：数量在范围内、每一项都是对象。 */
export function list(args: Record<string, unknown>, key: string, min: number, max: number): Record<string, unknown>[] {
  const value = args[key];
  if (!Array.isArray(value) || value.length < min || value.length > max) throw new ToolInputError(`${key} 要有 ${min} 到 ${max} 项`);
  return value.map((item: unknown) => {
    if (!isRecord(item)) throw new ToolInputError(`${key} 的每一项都必须是对象`);
    return item;
  });
}
