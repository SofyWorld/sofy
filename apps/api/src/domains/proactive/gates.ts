import type { ChatMessage, ToolDefinition } from "../../platform/llm.ts";
import { formatLocalISO } from "../../platform/time.ts";
import { isRecord, ToolInputError } from "../tools/kit.ts";
import { PROACTIVE_RULES, type Thread } from "./threads.ts";
import type { AgendaItem } from "./agenda-store.ts";
import { type Rhythm, inQuietHours, nextWake } from "./wake.ts";
import { type PlanInput, describeAgendaItem, local } from "./plan-prompt.ts";
import { str } from "./plan-parse.ts";

// MARK: 到点了能不能说

export type Gate = { go: true } | { go: false; later?: Date; reason: string };

/**
 * 一条主动消息到点了，现在能不能说（克制写在代码里，不靠提示词）：他睡着就挪到醒来，正在聊就往后挪，
 * 今天找得够多了就不说。挪过了 until 的不做。
 */
export function gateMessage(item: AgendaItem, context: { now: Date; timezone: string; rhythm: Rhythm; lastUserAt?: Date; sentToday: number; pushPerDay: number }): Gate {
  const { now, timezone, rhythm } = context;
  const until = new Date(item.until);
  if (until <= now) return { go: false, reason: "过了时候" };
  // 推送的上限是他的节奏（pace.ts：他说的、看出来的、默认），等他打开 App 当面说的照默认。
  const cap = item.channel === "open" ? PROACTIVE_RULES.openPerDay : context.pushPerDay;
  if (context.sentToday >= cap) return { go: false, reason: `今天已经找过他 ${context.sentToday} 次` };
  if (item.channel !== "open" && inQuietHours(now, rhythm, timezone)) {
    const wake = nextWake(now, rhythm, timezone);
    return wake < until ? { go: false, later: wake, reason: "他在睡觉，挪到醒来以后" } : { go: false, reason: "他在睡觉，醒来时已经过了时候" };
  }
  if (item.channel !== "open" && context.lastUserAt && now.getTime() - context.lastUserAt.getTime() < PROACTIVE_RULES.chattingMs) {
    const later = new Date(now.getTime() + PROACTIVE_RULES.chatDeferMs);
    return later < until ? { go: false, later, reason: "他正在聊，晚点再说" } : { go: false, reason: "他正在聊，等不到了" };
  }
  return { go: true };
}

// MARK: 计划那一步

export type PlanTrigger = "chat" | "nightly" | "tidy" | "prep" | "health" | "open" | "due" | "quiet" | "beat";

/**
 * 想多深。
 * - 他刚聊完、早晚理主控台、查到了外面的结果，要消化新东西、拿捏分寸，深想。查到结果那一步浅想时分寸拿不准，不能省。
 * - 到点前、他打开 App 时只是确认「还该不该做、要不要改」，手表来了昨晚的睡眠是看一个数值不值得说，浅想（开着思考、想得少）就够，
 *   分数和深想一样，每次便宜两三成。完全不想更便宜，但他开着 App 时会忘了当场把卡换上，分数掉一档，不用。
 * 上次想过以后什么都没变，到点和打开 App 时连浅想都不用（见 needsRethink）。
 */
export function planDepth(trigger: PlanTrigger): { effort: "medium" | "low" } {
  // 深想（high）降到中等
  return trigger === "due" || trigger === "open" || trigger === "health" ? { effort: "low" } : { effort: "medium" };
}

/** 并在一起想时用哪个说法：编一期最要紧，其次是查到的消息、他刚聊完，最后才是确认一下。 */
const TRIGGER_PRIORITY: PlanTrigger[] = ["tidy", "prep", "chat", "quiet", "beat", "open", "due", "health", "nightly"];

/** 排着还没开始想的时候又来一个请求：并成一次，说法取更要紧的那个，有一个要深想就深想，编一期的时段留着。 */
export function mergePlanRequests(
  waiting: { trigger: PlanTrigger; slot?: "morning" | "evening"; deep: boolean; beat?: boolean },
  incoming: { trigger: PlanTrigger; slot?: "morning" | "evening"; deep: boolean; beat?: boolean },
): { trigger: PlanTrigger; slot?: "morning" | "evening"; deep: boolean; beat?: boolean } {
  const winner = TRIGGER_PRIORITY.indexOf(incoming.trigger) < TRIGGER_PRIORITY.indexOf(waiting.trigger) ? incoming : waiting;
  // 有一个要全盘想（编一期、安静了回来），就全盘想：它看得到心跳要看的一切。
  const beat = Boolean(waiting.beat && incoming.beat);
  return { trigger: winner.trigger, ...(winner.slot ? { slot: winner.slot } : {}), deep: waiting.deep || incoming.deep, ...(beat ? { beat } : {}) };
}

/** 查到的几条连成的一条线头笔记最多多少字。 */
const SEARCH_NOTE_CHARS = 1600;

/**
 * 查到的几条写成一条线头笔记：一条一条整着放，放不下的那条不要，不从中间截（截了一半的网址，写卡时会照抄成打不开的链接）。
 * 交回笔记和放进去的那几条：有没有新消息只比放进去的，不然放不下的那条下次还算新的，又要为它想一遍。
 */
export function searchNote(query: string, lines: string[]): { text: string; kept: string[] } {
  let text = `查了「${query}」：`;
  const kept: string[] = [];
  for (const line of lines) {
    const next = `${text}\n  ${line}`;
    if (next.length > SEARCH_NOTE_CHARS) continue;
    text = next;
    kept.push(line);
  }
  return { text, kept };
}

/**
 * 这次查到的里有没有线头笔记里还没有的。按原文网址比，没有网址才按标题比：同一篇文章后面跟着「几天前」，每天都变；
 * 不同的文章标题开头也可能一样（同一个赛事的每日战报）。全是见过的就没有新消息，
 * 不用为它再想一遍（同一个比赛一天查五六次，每次都回 6 条，每次都深想一遍）。
 */
export function hasNewFindings(thread: Pick<Thread, "notes"> | undefined, lines: string[]): boolean {
  const seen = (thread?.notes ?? []).filter((note) => note.text.startsWith("查了")).map((note) => note.text);
  return lines.some((line) => {
    const url = line.match(/ 原文 (\S+)$/)?.[1];
    if (url) return !seen.some((text) => text.includes(url));
    const title = line.split("（")[0]!.trim();
    return !title || !seen.some((text) => text.includes(title));
  });
}

/** 上次想过已经这么久，到点或打开 App 时即使没有新消息也再确认一次（时间本身会让打算过时）。 */
export const RETHINK_AFTER_MS = 12 * 3_600_000;

/**
 * 到点、打开 App 时要不要重想：上次想过以后他说过话、手表来了新数据、或者已经很久没想了。都没有的话，
 * 上次的判断还成立，按想好的做。
 */
export function needsRethink(plannedAt: Date | undefined, now: Date, changes: { lastUserAt?: Date; lastHealthAt?: Date }): boolean {
  if (!plannedAt) return true;
  if (now.getTime() - plannedAt.getTime() > RETHINK_AFTER_MS) return true;
  return [changes.lastUserAt, changes.lastHealthAt].some((at) => at !== undefined && at > plannedAt);
}

// MARK: 心跳

/**
 * 心跳攒下的一条动静：上次心跳以后发生的、代码看得出来的事。动静只记下来，不叫醒模型；心跳时先看一眼（不开思考），
 * 挑出值得认真想的一两件，再只为它们认真想。以前每个动静都叫醒一次全盘重想，
 * 每次都在全部材料里重判所有事，他说过的那一句常被淹掉。
 */
export interface BeatChange {
  /** said 他说了话；found 线头查到了新东西；other 别的（划掉、点开卡、手表、打开 App）。 */
  kind: "said" | "found" | "other";
  /** 碰到的线头 id；说不准碰到哪个就不写。 */
  thread?: string;
  text: string;
}

/**
 * 不用看一眼就该认真想的：他说了话（想刚才那段对话），他托付的事查到了新东西（想那件事）。它常把这两种
 * 放过去（查到财报、比分都没想，分数掉到 1），所以由代码定。别的动静（Sofy 自己猜的兴趣查到的、划掉的卡、手表、
 * 打开 App）才交给看一眼。
 */
export function mustThink(changes: BeatChange[], threads: Thread[]): Focus[] {
  const focus: Focus[] = [];
  const said = changes.find((change) => change.kind === "said");
  if (said) focus.push({ about: "chat", why: said.text.slice(0, 60) });
  for (const change of changes) {
    if (change.kind !== "found" || !change.thread || focus.some((entry) => entry.about === change.thread)) continue;
    const thread = threads.find((entry) => entry.id === change.thread);
    // 理由只说查到了，不抄查到的内容：内容在线头笔记里，旁边那句「他说过别直接告诉他」要和它一起看。
    if (thread && thread.status === "open" && thread.kind !== "interest") focus.push({ about: thread.id, why: "替他盯着的这件事查到了新东西（见线头笔记）" });
  }
  return focus.slice(0, 3);
}

/** 心跳看一眼时给的东西：攒下的动静，每个线头一行，接下来的待办一行一条。 */
export interface GlanceInput {
  now: Date;
  timezone: string;
  rhythm: Rhythm;
  inApp: boolean;
  changes: BeatChange[];
  threads: Thread[];
  pending: AgendaItem[];
  /** 主控台上现在的卡，一行一张。 */
  shelf: string;
}

/** 看一眼挑出来要认真想的：一个线头 id，或者 chat（刚才那段对话本身，里面可能有还没有线头的新事）。 */
export interface Focus {
  about: string;
  why: string;
}

const GLANCE_SYSTEM = `你是 Sofy，替他挂着一些事。这是一次心跳：隔一阵看一眼他这边攒下的新动静，挑出值得停下来认真想的事。认真想的那一步会看他的全部情况，再决定写卡、推送、改待办；你这一步只挑。

大多数心跳什么都不用想，交空的就好。值得想的，是会让你接下来为他做的事不一样的动静：他刚聊过，话里有新的事、新的安排或者改了主意；查到了他在等的消息；他划掉了卡；有待办快到点了，但情况变了；身体数据和平时明显不一样。查到的是旧闻或者和他关系不大、待办照原样做就好的，都不用想。最多挑两件。`;

/** 拼心跳看一眼的消息：都是一行一条的事实，几千 token。 */
export function glanceMessages(input: GlanceInput): ChatMessage[] {
  const { timezone } = input;
  const nowText = formatLocalISO(input.now, timezone).replace("T", " ");
  const weekday = new Intl.DateTimeFormat("zh-CN", { weekday: "long", timeZone: timezone }).format(input.now);
  const threads = input.threads.filter((thread) => thread.status === "open").map((thread) => `- [${thread.id}] ${thread.kind}：${thread.title}${thread.nextAt ? `，下一个时刻 ${local(thread.nextAt, timezone)}` : ""}`);
  const sections = [
    `现在是他那边的 ${nowText}（${weekday}）。他的作息：${input.rhythm.summary}。${input.inApp ? "他这会儿开着 App。" : ""}`,
    `上次心跳以后的动静：\n${input.changes.map((change) => `- ${change.thread ? `[${change.thread}] ` : ""}${change.text}`).join("\n")}`,
    `你替他挂着的线头：\n${threads.join("\n") || "（还没有）"}`,
    `接下来的待办：\n${input.pending.slice(0, 10).map((item) => describeAgendaItem(item, timezone, input.now)).join("\n") || "（没有）"}`,
    input.shelf ? `主控台上的卡：\n${input.shelf}` : "",
  ].filter(Boolean);
  return [
    { role: "system", content: GLANCE_SYSTEM },
    { role: "user", content: `${sections.join("\n\n")}\n\n看完调用 pick_focus。` },
  ];
}

export const GLANCE_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "pick_focus",
    description: "交回这次要认真想的事，没有就交空数组。",
    parameters: {
      type: "object",
      properties: {
        focus: {
          type: "array",
          maxItems: 2,
          items: {
            type: "object",
            properties: {
              about: { type: "string", description: "线头 id；刚才那段对话里有新的事、还没有线头的写 chat。" },
              why: { type: "string", description: "一句话：哪条动静让它值得想。" },
            },
            required: ["about", "why"],
          },
        },
      },
      required: ["focus"],
    },
  },
};

/** 看一眼交回来的：只认已有的线头和 chat，重复的、多出来的丢掉。 */
export function parseGlance(raw: string, threads: Thread[]): Focus[] {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new ToolInputError("pick_focus 的参数不是合法的 JSON");
  }
  if (!isRecord(value)) throw new ToolInputError("pick_focus 的参数要是一个对象");
  const known = new Set(threads.filter((thread) => thread.status === "open").map((thread) => thread.id));
  const picked: Focus[] = [];
  for (const entry of Array.isArray(value.focus) ? value.focus : []) {
    if (!isRecord(entry)) continue;
    const about = str(entry.about, 40)?.toLowerCase().replace(/^\[|\]$/g, "");
    if (!about || !(about === "chat" || known.has(about)) || picked.some((focus) => focus.about === about)) continue;
    picked.push({ about, why: str(entry.why, 120) ?? "" });
  }
  return picked.slice(0, 2);
}

/**
 * 认真想一件事时给的材料：要想的线头全写，别的线头只写一行标题；待办只给这几件事的（不写的照旧保留，见 mergeAgenda）。
 * 想的是刚才那段对话（chat）时，线头和待办都给全：话里可能碰到任何一件事。记忆、主控台、对话和手表照旧都给。
 */
export function focusInput(input: PlanInput, focus: Focus[]): PlanInput {
  const ids = new Set(focus.map((entry) => entry.about));
  const focusText = focus.map((entry) => `- ${entry.about === "chat" ? "刚才那段对话" : `[${entry.about}]`}${entry.why ? `：${entry.why}` : ""}`).join("\n");
  if (ids.has("chat")) return { ...input, focus: focusText };
  const others = input.threads.filter((thread) => !ids.has(thread.id) && thread.status === "open").map((thread) => `- [${thread.id}] ${thread.title}`).join("\n");
  return {
    ...input,
    focus: focusText,
    threads: input.threads.filter((thread) => ids.has(thread.id)),
    ...(others ? { otherThreads: others } : {}),
    pending: input.pending.filter((item) => item.thread !== undefined && ids.has(item.thread)),
    ...(input.unreported ? { unreported: input.unreported.filter((id) => ids.has(id)) } : {}),
  };
}
