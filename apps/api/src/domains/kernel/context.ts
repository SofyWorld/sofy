import type { SpendCategory } from "../billing/spend-book.ts";
import type { Lang } from "@sofy/i18n/lang";
import type { Embedder, JsonModel } from "@sofy/memory";
import type { Sql } from "@sofy/sql";
import type { Meter } from "../../platform/llm.ts";
import type { BudgetUse } from "../billing/proactive-budget.ts";
import type { TraceKind, WebSource } from "../ops/trace.ts";
import type { WebAccess } from "../tools/web.ts";
import type { FeedBody, FeedItem, ServerMessage } from "@sofy/protocol";
import type { Initiative, ProfileKey } from "./types.ts";
import type { FeedLog } from "../conversation/feed.ts";
import type { WorkCalendar } from "../../platform/days.ts";
import type { MessageValues } from "@sofy/i18n/format";
import type { MessageId } from "../../platform/messages.ts";
import type { EventBus } from "./events.ts";

/**
 * 领域服务从实例拿的端口。SofyAgent 造一份交给各个服务（agent/base.ts 的 context）；服务只声明自己要的那几样
 * （Pick<AgentContext, …>），测试里给假的就能单测。搬过来一个领域，就按它要的往这里加一样，不加用不到的。
 */
export interface AgentContext {
  /** 这个实例是谁的（账号 id）。 */
  readonly userId: string;
  /** Worker 的配置和绑定（只读）。 */
  readonly env: Env;
  /** 实例自己的 SQLite（ctx.storage.sql）。 */
  readonly storage: SqlStorage;
  /** 现在几点。测试里换成固定的。 */
  readonly clock: Clock;
  /** 他现在的时区（设备报的；没报是默认的）。 */
  timezone(): string;
  /** 领域之间的事（events.ts）。 */
  readonly events: EventBus<AgentEvents>;
  /** 实例的 SQLite，模板字符串的写法（this.sql）。新的 store 用这个。 */
  readonly sql: Sql;
  /** 定时任务（Agents SDK 的 schedule）：到点按名字调 SofyAgent 上的同名方法。 */
  readonly scheduler: Scheduler;
  /** 对话流：发一条进去、推给他所有设备。 */
  readonly feed: FeedPort;
  /**
   * 对话流本身（feed.ts）：大家共用的一本，卡、小字、他和 Sofy 说的话都在里面。主控台那边按 key 找卡、原地改、挪到最后时用；
   * 只是发一条、改一条的用上面的 feed。
   */
  readonly feedLog: FeedLog;
  /** 他的资料和几个一次性的标记（profile 表）。 */
  readonly profile: ProfilePort;
  /** 推到他手机上。推出去了返回 true。 */
  push(text: string, extra?: Record<string, string>): Promise<boolean>;
  /** 发给他连着的所有设备。 */
  broadcast(message: ServerMessage): void;
  /** 给他看的字（messages/）。 */
  readonly text: TextPort;
  /** 今天还能不能花钱（每人每天的软上限、全站的硬上限、钱包）。 */
  readonly budget: BudgetPort;
  /** 回话那边：让 Sofy 主动说一句（排进回话的队里）。 */
  readonly conversation: ConversationPort;
  /** 仪表（trace.ts）：主动找了他一次，记下来算回应率。 */
  outreach(kind: string, pushed: boolean): void;
  /** 查资料（DeepSeek 的搜索、读网页，tools/web.ts）：每一处一份，按谁查的分开记账；后台的几处同样的请求几小时内走缓存。 */
  web(source: WebSource): WebAccess;
  /** 这件事做完以前别让实例睡下（ctx.waitUntil）。 */
  waitUntil(work: Promise<unknown>): void;
  /** 他所在地区的工作日和假期（days.ts）。 */
  workCalendar(now: Date): Promise<WorkCalendar>;
  /** 模型（llm.ts、memory-adapters.ts）：用量记在这个人的账上。 */
  readonly llm: LlmPort;
}

export interface LlmPort {
  /** 一次单独的模型调用记在哪一类（trace.ts）。 */
  meter(kind: Exclude<TraceKind, "reply">): Meter;
  /** 一件事要调好几次模型：每次的钱马上记，做完（finish）合成一条仪表。 */
  jobMeter(kind: Exclude<TraceKind, "reply">): { meter: Meter; finish: () => void };
  /** 记忆用的模型（提取、夜里整理、概述）。think：要不要想。 */
  memoryModel(options?: { think?: boolean }): JsonModel;
  /** 后台的向量（Workers AI），取不到时记忆照样能存，只是检索少一路。 */
  embedder(): Embedder;
}

export interface Clock {
  now(): Date;
}

/** 一个排着的定时任务。time 是秒。 */
export interface ScheduledTask {
  id: string;
  callback: string;
  payload: unknown;
  time: number;
}

/** 到点调 SofyAgent 上的哪个方法：方法名存在定时任务里，线上已经排好的按名字找，改名要兼容旧数据。 */
export type ScheduleCallback = "runSkill" | "remind" | "nightly" | "endScreenActivity" | ReplacedCallback;

/** 同一时间只排一个的（replace）：再排就换掉原来那个。 */
export type ReplacedCallback = "closeSegment" | "intentTick" | "refreshMemorySections" | "planAgenda" | "agendaTick" | "tidyHub" | "middayBeat" | "pushEdition" | "syncLedgerCards";

export interface Scheduler {
  /** 排着的、按时间点的任务（不含 cron、间隔的）。 */
  list(): Promise<ScheduledTask[]>;
  /** 排一个，返回它的 id。 */
  at(when: Date, callback: ScheduleCallback, payload: unknown): Promise<string>;
  cancel(id: string): Promise<boolean>;
  /**
   * 这一种同一时间只排一个：撤掉排着的，排到 at；at 是 null 就只撤。排在过去的挪到一分钟以后
   * （排在过去会马上响，响完又排回过去就成了死循环，agendaTick 一秒响三十次）。
   */
  replace(callback: ReplacedCallback, at: Date | null, payload?: Record<string, string>): Promise<void>;
}

export interface FeedPort {
  /** 记进对话流、推给他所有设备，交回记好的那条。 */
  post(body: FeedBody): FeedItem;
  /** 一行系统小字（同一句连着两遍只留一条）。 */
  note(symbol: string, text: string): void;
  /** 第 seq 条以后的（读）。 */
  since(seq: number): FeedItem[];
  /** 改一条已经发过的，推给他所有设备。 */
  update(item: FeedItem): void;
}

export interface ProfilePort {
  get(key: ProfileKey): string | undefined;
  set(key: ProfileKey, value: string): void;
}

export interface TextPort {
  /** Sofy 写给他看的固定文案，用他说话的语言（textLang）。 */
  msg(id: MessageId, values?: MessageValues): string;
  /** 和 App 界面放在一起的字（错误提示这些），跟着手机的语言（uiLang）。 */
  uiMsg(id: MessageId, values?: MessageValues): string;
  /** 他说话的语言。 */
  lang(): Lang;
  /** App 界面的语言（错误提示、技能模板的介绍跟着它）。 */
  uiLang(): Lang;
  /** 写日子、钟点用的 locale（时间格式跟着他说话的语言）。 */
  locale(): string;
}

export interface BudgetPort {
  /** 今天花到了软上限（或者全站到了硬上限、钱包用完了）：锦上添花的事先不做。 */
  overSoftCap(): boolean;
  /** 后台这件事今天还做不做得起（熔断开着没有、钱够不够，见 proactive-budget.ts）。 */
  mayAct(use: BudgetUse, now: Date): Promise<boolean>;
  /** 收费开没开、他是哪一档（钱包）：决定后台替他提前做多少。 */
  billing(): { enforced: boolean; tier?: string };
  /** 这一类调用现在能不能发出去（硬上限、刹车，见 billing/budget.ts 的 blocked）：不能就交回原因，放进 Meter.held。 */
  blocked(category: SpendCategory): string | undefined;
}

export interface ConversationPort {
  /** Sofy 主动开口一轮（到点的技能、提醒……）。 */
  initiate(initiative: Initiative): void;
}

/** 系统时钟。 */
export const systemClock: Clock = { now: () => new Date() };

/**
 * 实例里的事：名字是「领域.发生了什么」，值是带的东西。新加一条写清谁发、什么时候发。
 */
export interface AgentEvents {
  /** 健康：手表、手机推上来一批，至少收下了一条。sleep：这一批里有睡眠。 */
  "health.ingested": { at: Date; sleep: boolean };
  /** 健康：设备令牌变了（生成、作废）。工具页上「健康数据」连没连跟着变。 */
  "health.devices_changed": Record<string, never>;
  /** 技能改了（对话里、工具页上），已经重排好、工具页也重发了。主控台的提醒列表（里面有到点原样说的技能）跟着重发。 */
  "skills.changed": { id: string };
  /** 记忆：凌晨整理完了（在追的事跟着结一下账：过了那天没做的、周一的小结）。等听的做完才接着排意图、概述。 */
  "memory.nightly": { at: Date };
  /** 记忆：有意图到点了（变成可以顺带提的事），交给计划那一步想一次要不要找他。 */
  "memory.intents_armed": { at: Date; count: number };
  /** 对话：Sofy 要主动开口一轮（到点的技能、提醒……，经 context.conversation.initiate）。SofyAgent 排进回话队列。 */
  "conversation.initiate": { initiative: Initiative };
  /** 对话：这一轮回话递出了几张点开有报告的卡（key）。近期那边在后台提前写报告。 */
  "cards.handed": { keys: string[] };
}
