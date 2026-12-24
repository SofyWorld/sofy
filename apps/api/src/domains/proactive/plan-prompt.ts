import { promptLangName, type Spoken } from "@sofy/i18n/lang";
import type { ChatMessage, ToolDefinition } from "../../platform/llm.ts";
import { formatLocalISO, zonedLocalToDate } from "../../platform/time.ts";
import { EDITION_RULES, type EditionDraft, type EditionSlot } from "../edition/edition.ts";
import { DAY_MS, PLAN_VERSION, PROACTIVE_RULES, THREAD_KINDS, type Thread, type ThreadKind } from "./threads.ts";
import { AGENDA_KINDS, type AgendaItem } from "./agenda-store.ts";
import type { Rhythm } from "./wake.ts";
import type { PlanTrigger } from "./gates.ts";

/** 计划要看的东西，都是现成的文字（SofyAgent 拼好）。 */
export interface PlanInput {
  now: Date;
  timezone: string;
  trigger: PlanTrigger;
  slot?: "morning" | "evening";
  rhythm: Rhythm;
  /** 他这会儿开着 App。 */
  inApp: boolean;
  /** 计划的规矩改过了：原来的待办都作废，这次重新写一遍。 */
  fresh?: boolean;
  /** 查到了新消息还没告诉他的线头 id（见 unreportedThreads）。 */
  unreported?: string[];
  /** 他说话用的语言（看他最近说的话，没开口就是界面语言）：卡和要说的话都用它。 */
  language?: Spoken;
  /** 每个线头给他的卡后来怎样了（threadFeedback），按线头 id。 */
  feedback?: Record<string, string>;
  /** 这次要编一期（早上或晚上那期），见 edition.ts。 */
  editionSlot?: EditionSlot;
  /** 当期：开头和挑了哪几张（describeEdition）。 */
  edition?: string;
  /** 已经定好的提醒（系统到点会提醒），一行一条。 */
  reminders: string;
  /** 记忆里的他：近况、事实、偏好、约定，一行一条。 */
  memories: string;
  /** 记忆里还没问的意图。 */
  intents: string;
  threads: Thread[];
  /** 主控台上现在的卡，一行一张。 */
  shelf: string;
  /** 他放了小组件时，小组件是怎么回事（卡后面的观看明细见 attention.ts）。 */
  widget?: string;
  pending: AgendaItem[];
  recent: AgendaItem[];
  /** 最近几次主动开口，他回没回。 */
  outreach: string;
  dismissals: { key: string; title: string; at: string }[];
  sentToday: number;
  cold: boolean;
  /** 他的节奏（pace.ts）：推送上限和后面那半句从哪来的。没有就按 cold 和默认。 */
  pace?: { pushPerDay: number; note: string };
  /** 手表最近的样子，没连就空。 */
  health: string;
  /** 他身边的情况：大致在哪、那里的天气、换过的地方和时区、手机快没电了（见 surroundings.ts）。不知道就不给。 */
  surroundings?: string;
  /** 最近的对话，带时间。 */
  transcript: string;
  /** 心跳挑出来、这次只认真想的几件事（见 focusInput）。没有就是全盘想（编一期、安静了几天回来）。 */
  focus?: string;
  /** 这次不用管的线头，一行一个，免得它另起一个重复的。 */
  otherThreads?: string;
}

/**
 * 后台想事情的说明：只讲做什么、什么时候、在哪说。卡怎么写交给 show_card 的字段说明（submit_plan 里
 * 卡的参数就是它），兴趣由 insight 那一步维护（interests.ts），这里只用。只写原则，不写个案。
 */
const PLANNER_SYSTEM = `你是 Sofy，在后台替他想事情：他现在没在跟你说话。决定接下来为他做什么、什么时候做，交回 submit_plan。

线头是你替他挂着的事：
- loop 一次会有结果的事；ritual 反复出现、每次都值得接的；habit 他想养成的；watch 替他盯着的外面的事（一支队、一只股票、一项政策、一趟行程的天气）。他是家长时，孩子的事也是他的线头。
- interest 是他的兴趣，由另一步维护：你拿它们替他找东西，不新建、不改。
- nextAt 是这件事下一次自然会有结果或新消息的时候（打完、出成绩、发布那天、他说的钟点）。watch 写上 query，到时系统去查，查到的进线头笔记。
- 他刚说起一件在意的事，第一个自然的时刻出现一下最要紧，之后看他的反应。有一个问题能让你更会照顾他，写进 question，挑个自然的时候问一次。

只说你知道的：
- detail 只写他说过的；你推出来的写 guess，最多化成一个问题，不照着办。他没说过的按常人的习惯来：消息出来了就想知道，除非他亲口说过先别告诉他。
- 外面的事实只来自线头笔记里查到的、带日期和出处的内容，以最新的为准。还没查到就排 prep：已经发生的现在查，还没发生的排在它结束以后。
- 不替他定他没说过的时间和安排。手表没数据就不说身体，进度只按看到的算。

在哪说、说几次：
- 一件事只在一个地方说一次。要留着看的放「今天」的卡；不马上知道就会错过的才推送（message push）；不急、当面说正好的等他打开 App（message open）。「他已经看到、听到的」里有的，别处不再说。
- 推送只在他醒着的时候，不超过今天的上限；同一件事一天最多开口一次。
- 克制是常态，多数时候什么都不做。他没回就更少；他划掉的那类不换个说法再来；他这会儿有更沉的事，别的都让路。
- 他身边的情况（城市、天气、电量）碰上他的事才用；身体只在明显变化、或接上他说过的事时才说。

「今天」是你替他编的信息流，一天早晚两期：
- 一期三到六件此刻最值得他知道的事，大半是你替他找来的（兴趣和在盯的事查到的新东西），不只是待办；没什么可说的那天一两件也行。难过、和人闹别扭这类不上「今天」。
- 一件事一张卡，同一件事用同一个 key 更新。上一期放过、没有新进展的不再放；到点的事前一晚或当天早上可以再放一次。钟点过了的卡收掉或改成今天的。
- 卡照 show_card 的字段写：结论写进 title，扫一眼最该看到的那样东西放进 face，配什么图你来定（finds：讲到的真东西配真图，查到的消息配原文的图写 page、网址用笔记里的，讲原理和样子配说明图写 image）。卡面要自己说得清来龙去脉。job 是 know、decide、keep 的卡，点开以后的详情他点开时系统照线索的笔记另写，这里不写 blocks；job 是 do、track 的卡点开没有另写的详情，在 blocks 里写清点开要看的（要做的那一步怎么做、赛程、地点、码、进度这类），几行就够。
- 编一期交 edition：lead 是递给他时说的一句话（40 字内），说卡上没有的那一层（为什么今天要紧、几件事连起来是什么），不复述卡的标题、不重复他已经看到的，会推送给他；keys 按分量排；picks 是你自己找来的那几张。

交回：
- 时间都写他所在时区的本地时间 YYYY-MM-DDTHH:mm，马上做就写现在。message 的 why 写给到时候的你：为什么是这一刻、要点和分寸，不写成品。
- 待办只是打算：按现在知道的重新判断每一条。agenda 只写新的或改写的，不该做了的编号写进 cancel；什么都不用变就交空的。`;

const TRIGGER_TEXT: Record<PlanTrigger, string> = {
  chat: "他刚和你聊完一段。",
  nightly: "现在是他那边的凌晨，排一下今天。",
  tidy: "",
  prep: "你刚替他查到了新消息（见线头的笔记）。消息本身就是要告诉他的：发生了什么、具体的数、接下来是什么。",
  health: "他手表刚推上来昨晚的数据（见手表）。和他平时比明显不同、或者正好接上他说过的事才值得说；普通的一晚什么都不用做。",
  open: "他刚打开 App，正在看：主控台的卡现在改他马上就看得到，想当面跟他说的话（message open）现在说正合适，at 写现在。",
  quiet: "他这几天没来，主控台他也看不到。这次只决定一件事：要不要推送轻轻找他一句、说什么。像朋友好久没见想起他：关心的是他这个人，不是他的事办得怎么样，他最后说的如果是压力或者不顺，就别再碰那件事本身（不提进度、不劝、不鼓劲）；可以是一句问候，或者一件他喜欢、不用回的小事。不提他多久没来、不要求回复；之前找过他没回，就更轻或者干脆不找。其余的什么都不排。",
  beat: "这是一次心跳：隔了一阵，下面这几件事攒下了新动静，值得认真想一下。",
  due: "有待办到时间了（标着「到时间了」）。按你现在知道的一切重新判断它们：还该照做的不用动；要改写就 cancel 它、再写一条新的；不该做了就 cancel。",
};

export function local(iso: string | undefined, timezone: string): string {
  return iso ? formatLocalISO(new Date(iso), timezone).replace("T", " ") : "";
}

function describeThread(thread: Thread, timezone: string, now?: Date, unreported = false): string {
  // 下一个时刻已经过了、之后还没查到东西：该有结果了，你还不知道（它自己看不出来）。
  const overdue = now && thread.nextAt && new Date(thread.nextAt) <= now && !thread.notes.some((note) => note.at >= thread.nextAt!);
  const parts = [
    `- [${thread.id}] ${thread.kind}：${thread.title}`,
    thread.detail ? (saidChecked(thread) ? `（他说过：${thread.detail}）` : `（以前记的、没对过他原话的说明：${thread.detail}）`) : "",
    thread.guess ? `，你猜的、他没说过：${thread.guess}（只能问一句，不能照着办）` : "",
    thread.kind === "interest" ? `，兴趣 ${thread.strength ?? 2}/5（${thread.origin === "said" ? "他说过" : "你看出来的"}${thread.why ? `：${thread.why}` : ""}）` : "",
    thread.targetTime ? `，目标钟点 ${thread.targetTime}` : "",
    thread.query ? `，怎么查：${thread.query}` : "",
    thread.nextAt ? `，下一个时刻 ${local(thread.nextAt, timezone)}${overdue ? "（已经过了，之后还没查到结果）" : ""}` : "",
    // 他在长期页上自己写的：照着办，下一次是他约的就别改。
    thread.mine?.deadline ? `，他定的截止 ${thread.mine.deadline}` : "",
    thread.mine?.rhythm ? `，他定的节奏：${thread.mine.rhythm}` : "",
    thread.mine?.nextStep ? `，他写的下一步：${thread.mine.nextStep}` : "",
    thread.mine?.fields.includes("nextAt") ? "（下一个时刻是他自己约的）" : "",
    thread.question ? (thread.askedAt ? `，问过：${thread.question}` : `，还没问：${thread.question}`) : "",
    unreported ? "，查到了新消息、「今天」还没有它的卡" : "",
  ];
  // 查到的东西一直有用；自己以前的判断只看这一版规矩下写的（旧提示词下写的「结果不提前说」一直被照着办）。
  const notes = thread.notes.filter((note) => note.text.startsWith("查了") || note.v === PLAN_VERSION).slice(0, 3).map((note) => `\n    ${local(note.at, timezone)} ${note.text}`).join("");
  return parts.join("") + notes;
}

/** 线头的说明是不是在分清「他说的」和「猜的」的规矩下写的；以前的说明里混着猜的，只当背景，不当他的意思。 */
export function saidChecked(thread: Thread): boolean {
  return (thread.detailV ?? 0) >= 6;
}

/** 给模型看、让它 cancel 用的短编号。 */
export function shortId(id: string): string {
  return id.slice(0, 6);
}

export function describeAgendaItem(item: AgendaItem, timezone: string, now?: Date): string {
  const head = `${item.status === "pending" ? `#${shortId(item.id)} ` : ""}${now && item.status === "pending" && new Date(item.at) <= now ? "（到时间了）" : ""}${local(item.at, timezone)}${item.kind === "message" ? ` message/${item.channel ?? "push"}` : ` ${item.kind}`}${item.thread ? ` [${item.thread}]` : ""}`;
  const body = item.kind === "card" && item.card ? `「${item.card.title}」key ${item.card.key}${item.card.detail ? `：${item.card.detail}` : ""}` : item.kind === "retire" ? `收掉 key ${item.key}` : item.kind === "prep" ? `查「${item.query}」` : item.why;
  return `- ${head} ${body}${item.status !== "pending" ? `（${item.status === "done" ? "做了" : "没做"}${item.outcome ? `：${item.outcome}` : ""}）` : ""}`;
}

/**
 * 第一次交的计划缺了一块（查到的消息没有卡、要编的一期没交）时，接在第一次的调用后面的那句：
 * 第一次交的原样留在对话里，这些都算数，只交缺的那几样。以前追加一句「把整个 submit_plan 再交一次」，第一次交的没带回去，
 * 模型从头再想一遍，每次 5k–20k token、46–120 秒，占编一期和计划花费的四成。
 */
export function planGapNudge(missing: Thread[], editionMissing: boolean): string {
  const parts = [
    missing.length ? `${missing.map((thread) => `「${thread.title}」`).join("、")}查到了新消息，「今天」还没有它的卡（对话里说过不算）。除非他亲口说过不想提前知道，各写一张「今天」的卡把消息本身告诉他：发生了什么、具体的数、接下来是什么；他说过不想提前知道，卡上就只写「出来了、在哪能看」。` : "",
    editionMissing ? "这次要编一期，edition 没交：交上这一期的 lead 和 keys（keys 用你刚写的卡和主控台上该留着的卡）。" : "",
  ].filter(Boolean);
  return `收到，上面交的都算数。还缺一块：\n${parts.join("\n")}\n再调用一次 submit_plan，只交缺的这几样（agenda 里只放这几张卡${editionMissing ? "，加上 edition" : ""}），别的不用重交、也不用改。`;
}

/**
 * 补交那一轮接在第一次后面的两条：第一次的 submit_plan 原样放回（带上那一轮的思考，思考模式下少了它会 400），
 * 工具结果里说清缺哪块（planGapNudge）。
 */
export function planGapMessages(first: { id: string; arguments: string; reasoning: string }, missing: Thread[], editionMissing: boolean): ChatMessage[] {
  return [
    { role: "assistant", content: null, tool_calls: [{ id: first.id, type: "function", function: { name: "submit_plan", arguments: first.arguments } }], reasoning_content: first.reasoning },
    { role: "tool", tool_call_id: first.id, content: planGapNudge(missing, editionMissing) },
  ];
}

/**
 * 补交的并进第一次交的（planGapNudge 只要卡和一期）：补交里的卡加进来，同一个 key 的以补交的为准；一期以补交的为准。
 * 补交里别的（线头、待办的话、撤掉的编号）不收：要的只是缺的那块，它要是把整份又交了一遍，收进来会重复（线头的笔记记两次、话说两遍）。
 */
export function fillPlan(first: Plan, patch: Plan): Plan {
  const cards = patch.agenda.filter((item) => item.kind === "card" && item.card?.key);
  const patchedKeys = new Set(cards.map((item) => item.card!.key));
  const kept = first.agenda.filter((item) => !(item.kind === "card" && item.card?.key && patchedKeys.has(item.card.key)));
  const ignored = patch.agenda.length - cards.length + patch.threads.length + patch.cancel.length;
  return {
    threads: first.threads,
    agenda: [...kept, ...cards].sort((a, b) => a.at.localeCompare(b.at)),
    cancel: first.cancel,
    ...(first.summary ? { summary: first.summary } : {}),
    ...(patch.edition ?? first.edition ? { edition: patch.edition ?? first.edition } : {}),
    dropped: [...first.dropped, ...patch.dropped, ...(ignored ? [`补交里多交的 ${ignored} 样没收（只要卡和一期）`] : [])],
  };
}

/** 交回的计划里，这些线头有没有一张卡或一句话。 */
export function reportsFor(plan: Plan, threadIds: string[]): string[] {
  return threadIds.filter((id) => !plan.agenda.some((item) => item.thread === id && item.kind === "card"));
}

/**
 * 他已经看到、听到的，合成一处给计划那一步看：
 * 你最近一天在对话里说的、主控台上摆着的卡、已经推过和当面说过的。
 */
function alreadySeen(input: PlanInput): string {
  const since = input.now.getTime() - DAY_MS;
  const said = input.transcript.split("\n").filter((line) => {
    if (!line.includes(" 你：")) return false;
    const at = zonedLocalToDate(line.slice(0, 16).replace(" ", "T"), input.timezone);
    return !at || at.getTime() >= since;
  }).slice(-6);
  const pushed = input.recent.filter((item) => item.kind === "message" && item.status === "done" && item.doneAt && Date.parse(item.doneAt) >= since).map((item) => `- ${local(item.doneAt, input.timezone)} ${item.channel === "open" ? "当面说过" : "推送过"}：${item.why.slice(0, 80)}`);
  const parts = [
    said.length ? `对话里你说过：\n${said.join("\n")}` : "",
    input.shelf ? `主控台上摆着：\n${input.shelf}` : "",
    pushed.length ? `已经找过他：\n${pushed.join("\n")}` : "",
  ].filter(Boolean);
  return parts.length ? `他已经看到、听到的（这些不用在别处再说一遍）：\n${parts.join("\n")}` : "";
}

/** 拼计划那一步的消息。 */
export function planMessages(input: PlanInput): ChatMessage[] {
  const { timezone } = input;
  const nowText = formatLocalISO(input.now, timezone).replace("T", " ");
  const weekday = new Intl.DateTimeFormat("zh-CN", { weekday: "long", timeZone: timezone }).format(input.now);
  const tidy = input.slot === "morning"
    ? "现在是早上编「今天」的时候：他快醒了，编今天早上那一期（替他留意的话题刚查过，见线头笔记），过时的卡收掉。"
    : "现在是晚上编「今天」的时候：编今晚那一期，今天过去了的卡收掉，留下今晚和明天用得上的。";
  const cap = input.pace?.pushPerDay ?? (input.cold ? PROACTIVE_RULES.pushPerDayCold : PROACTIVE_RULES.pushPerDay);
  const capNote = input.pace?.note ?? (input.cold ? "（最近两次他都没回，少来一点）" : "");
  // 不变的在前、变的在后：前面那段（人设、他的记忆）每次一样，DeepSeek 按前缀命中缓存，只算五十分之一的价（
  // 以前第一行就是现在几点，缓存只命中系统提示词那一截）。
  const sections = [
    `你知道的他：\n${input.memories || "（还不多）"}`,
    input.intents ? `记忆里留着的、到时候要问的事：\n${input.intents}` : "",
    input.language && input.language !== "zh-Hans" ? `卡上的字和要对他说的话都用${promptLangName(input.language)}写。` : "",
    `你替他挂着的线头：\n${input.threads.length ? input.threads.map((thread) => describeThread(thread, timezone, input.now, input.unreported?.includes(thread.id)) + (input.feedback?.[thread.id] ?? "")).join("\n") : "（还没有）"}`,
    input.otherThreads ? `别的线头（这次不用管，只是让你知道有）：\n${input.otherThreads}` : "",
    input.reminders ? `已经定好的提醒（系统到点会提醒他）：\n${input.reminders}` : "",
    `他主控台上现在的卡：\n${input.shelf || "（空的）"}`,
    input.edition ?? "",
    input.widget ? `小组件：${input.widget}` : "",
    input.fresh
      // 规矩改过了：旧待办的写法（里面是旧规矩下的判断）不给看，只按线头、记忆和对话重新排（它就照着旧写法再抄一遍）。
      ? `计划的规矩改过了，以前排的 ${input.pending.length} 条待办都已作废，按现在的规矩从线头、记忆和对话重新排。主控台上现在的卡也是旧规矩写的：还要留的，用同一个 key 按现在的规矩马上重写一遍，不要的收掉。线头标着「以前记的」说明也照现在的规矩重写：detail 只留对话里他自己说过的，推出来的挪进 guess。`
      : `接下来的待办（#编号，不写就保留，不该做了的把编号写进 cancel）：\n${input.pending.length ? input.pending.map((item) => describeAgendaItem(item, timezone, input.now)).join("\n") : "（没有）"}`,
    input.recent.length ? `最近做过的：\n${input.recent.slice(0, 8).map((item) => describeAgendaItem(item, timezone)).join("\n")}` : "",
    input.outreach ? `最近几次主动开口：\n${input.outreach}` : "",
    input.dismissals.length ? `他划掉过的卡：\n${input.dismissals.map((entry) => `- ${local(entry.at, timezone)}「${entry.title}」key ${entry.key}`).join("\n")}` : "",
    input.health ? `手表：\n${input.health}` : "手表：没有数据。",
    input.surroundings ? `他身边：\n${input.surroundings}` : "",
    `最近的对话：\n${input.transcript || "（没有）"}`,
    alreadySeen(input),
    `现在是他那边的 ${nowText}（${weekday}，${timezone}）。${input.trigger === "tidy" ? tidy : TRIGGER_TEXT[input.trigger]}`,
    `他的作息：${input.rhythm.summary}。醒着的时间大约 ${input.rhythm.wake} 到 ${input.rhythm.sleep}，推送只排在这段里。${input.inApp ? "他这会儿开着 App。" : ""}`,
    `今天已经主动推送找过他 ${input.sentToday} 次，上限 ${cap} 次${capNote}。`,
    input.editionSlot ? `这次要编${input.editionSlot === "morning" ? "早上" : "晚上"}那一期：交 edition（lead、keys，你自己挑的放进 picks）。` : "",
    input.focus ? `这次只认真想这几件事：\n${input.focus}\n别的线头和待办不用动，不写就照旧保留。` : "",
  ].filter(Boolean);
  return [
    { role: "system", content: PLANNER_SYSTEM },
    { role: "user", content: `${sections.join("\n\n")}\n\n想一想，然后调用 submit_plan。` },
  ];
}

/** 卡的参数照 show_card 的定义（传 showCardTool 的 parameters），只留放上「今天」用得到的字段，key 必填。 */
function cardSchema(showCard: Record<string, unknown>): Record<string, unknown> {
  const properties = (showCard.properties ?? {}) as Record<string, unknown>;
  // blocks 只给 do、track 的卡写：know、decide、keep 点开以后的详情由 card-report.ts 在他点开时照线索的笔记写，
  // 计划里再写一遍是白花输出 token；do、track 点开不写报告（card-report.ts 的 REPORT_JOBS），不写 blocks 点开就只剩一句话。
  const keep = ["key", "title", "detail", "job", "kind", "face", "finds", "blocks", "rank", "at", "keepUntil"];
  return {
    type: "object",
    description: "kind 是 card 时给：一张放上「今天」的卡，字段和 show_card 一样。",
    properties: Object.fromEntries(keep.filter((name) => name in properties).map((name) => [name, properties[name]])),
    required: ["key", "title", "job", "kind"],
  };
}

/** submit_plan 的定义。showCard 是 show_card 的参数定义（tools/cards.ts），卡的写法和对话里一样。 */
export function submitPlanTool(showCard: Record<string, unknown>): ToolDefinition {
  const plan = structuredClone(PLAN_TOOL);
  const agenda = (plan.function.parameters.properties as Record<string, { items: { properties: Record<string, unknown> } }>).agenda!;
  agenda.items.properties.card = cardSchema(showCard);
  return plan;
}

/** 计划那一步能建的线头：兴趣只由 insight 那一步建和改（interests.ts）。 */
export const PLAN_THREAD_KINDS = THREAD_KINDS.filter((kind) => kind !== "interest");

const PLAN_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "submit_plan",
    description: "交回这次想好的：线头的变化和接下来的整张待办。",
    parameters: {
      type: "object",
      properties: {
        threads: {
          type: "array",
          description: "线头的变化，只写有变化的。",
          items: {
            type: "object",
            properties: {
              id: { type: "string", description: "已有的照写；新的起一个，小写字母数字和短横线。" },
              kind: { type: "string", enum: PLAN_THREAD_KINDS, description: "loop 一次会有结果的事；ritual 反复出现、每次都值得接的；habit 他想养成的；watch 替他盯着的外面或身体的一件具体的事。" },
              title: { type: "string" },
              detail: { type: "string", description: "他说过的：他怎么说的、他想要什么，照他的意思写。你推出来的不写这里。" },
              guess: { type: "string", description: "你推出来、他没说过、常人默认里也没有答案的（比如他早睡想几点躺）。只能拿来问他一句，不能照着办；跟常人默认相反的猜测（看回放就不想知道结果）不记。他说的对不上了就交空字符串删掉。" },
              nextAt: { type: "string", description: "下一个自然时刻：这件事下一次会有结果或新消息的时间，本地时间。有 query 的，到了这个时间系统会自动去查。" },
              query: { type: "string", description: "替他盯着的外面的事才写：怎么查到它的新消息，搜索词，不写日子（系统查的时候会带上 nextAt 那天）。" },
              targetTime: { type: "string", description: "habit 的钟点 HH:mm，只写他说过的。" },
              question: { type: "string", description: "那一个还没问、问了能更会照顾他的问题。" },
              asked: { type: "boolean", description: "对话里已经问过这个问题了。" },
              note: { type: "string", description: "要记在这个线头上的新东西（查到的、看到的、他的回答）。你的猜测写 guess，不写这里。" },
              close: { type: "boolean", description: "这件事结束了、他不在意了。" },
            },
            required: ["id"],
          },
        },
        agenda: {
          type: "array",
          maxItems: PROACTIVE_RULES.maxAgenda,
          description: "新加的或改写后的待办，按时间先后。原来的待办不写也保留。",
          items: {
            type: "object",
            properties: {
              at: { type: "string", description: "什么时候做这一条（卡就是什么时候摆上「今天」，他该提前看到的就提前摆，通常是现在或前一晚），本地时间 YYYY-MM-DDTHH:mm。马上做就写现在。这件事本身的时间写在卡的 at 和贴纸里，不是这里。" },
              until: { type: "string", description: "最晚什么时候还有意义，本地时间。" },
              kind: { type: "string", enum: [...AGENDA_KINDS], description: "message 主动说一句；card 写或更新「今天」的一张卡；retire 收掉一张卡；prep 不打扰他、上网查一次。" },
              channel: { type: "string", enum: ["push", "open"], description: "message 用：push 到点推到手机；open 等他下次打开 App 时说。" },
              thread: { type: "string", description: "属于哪个线头（id）。" },
              why: { type: "string", description: "message 必填：为什么是这一刻、要点和分寸。" },
              key: { type: "string", description: "retire 用：要收的卡的 key。" },
              query: { type: "string", description: "prep 必填：搜索词，像在搜索框里输的那样，带上具体的名字和日子。" },
            },
            required: ["at", "kind"],
          },
        },
        cancel: { type: "array", items: { type: "string" }, description: "不该做了（或要改写）的原有待办的编号，比如 #a1b2c3。" },
        edition: {
          type: "object",
          description: "要编一期时才交：这一期的开头和按分量排好的卡。",
          properties: {
            lead: { type: "string", description: "一句话（最多两句，40 字以内），直接说这一期最值得他知道的那件事，不复述哪张卡的标题，说卡上没有的那一层；会推送给他。" },
            keys: { type: "array", items: { type: "string" }, maxItems: EDITION_RULES.maxItems, description: "这一期的卡的 key，按对他的分量排，最重的在前：这次新写的卡和主控台上还该留着的卡。" },
            picks: { type: "array", items: { type: "string" }, description: "keys 里你自己挑的（他没开口要过、从他的兴趣和近况延伸出去的）那几张。" },
          },
          required: ["lead", "keys"],
        },
        summary: { type: "string", description: "一句话：这次想了什么、改了什么。" },
      },
      required: ["agenda"],
    },
  },
};

export interface ThreadPatch {
  id: string;
  strength?: number;
  origin?: "said" | "seen";
  why?: string;
  query?: string;
  kind?: ThreadKind;
  title?: string;
  detail?: string;
  nextAt?: string;
  targetTime?: string;
  question?: string;
  asked?: boolean;
  note?: string;
  guess?: string;
  close?: boolean;
}

export interface Plan {
  threads: ThreadPatch[];
  /** 新加的或改写后的待办。 */
  agenda: AgendaItem[];
  /** 要撤掉的原有待办的短编号。 */
  cancel: string[];
  summary?: string;
  /** 要编一期时交的（还没对上主控台的卡，见 settleEdition）。 */
  edition?: EditionDraft;
  /** 交回来但不合格、被丢掉的条目，记进日志。 */
  dropped: string[];
}
