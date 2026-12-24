import { categoryOf } from "../billing/spend-book.ts";
import type { Memory } from "@sofy/memory";
import type { AgentContext } from "../kernel/context.ts";
import type { TurnController } from "./turn.ts";
import type { ReplayTurn } from "../ops/replay.ts";
import type { SkillRunOutcome } from "../skills/skills.ts";
import type { Find } from "../edition/finds.ts";
import type { ConnectorOverrides } from "../tools/connectors.ts";
import type { InviteInput, ToolHost } from "../tools/index.ts";
import type { KnownFlag } from "../../platform/flags.ts";
import type { Spoken } from "@sofy/i18n/lang";
import type { ChatMessage } from "../../platform/llm.ts";
import type { TurnContext } from "@sofy/memory";
import type { TraceKind } from "../ops/trace.ts";
import type { WorldSummary } from "@sofy/protocol";
import { REALITY_TOOLS } from "../tools/index.ts";
import { noteLine } from "../tools/kit.ts";
import {
  MEMORY_TOOL_NAMES,
  MEMORY_TOOLS,
  MemoryInputError,
  recordReplyContext,
  runMemoryTool,
} from "@sofy/memory";
import type { CardBlock, FeedItem } from "@sofy/protocol";
import { GENRES } from "@sofy/world";
import {
  ModelRequestError,
  ModelUnavailableError,
  requestToolCall,
  streamChat,
  type CallRecord,
  type Meter,
  type StreamEvent,
  type ToolCall,
  type Usage,
} from "../../platform/llm.ts";
import { log } from "../../platform/log.ts";
import { memoryEmbedder } from "../memory/memory-adapters.ts";
import type { SofyContext } from "./persona.ts";
import { tidyEmphasis } from "./emphasis.ts";
import { stayQuietTool } from "../skills/skills.ts";
import { disabledToolNames } from "../tools/connectors.ts";
import { claimNudge, claimsDone, conditionalTool, LAST_ROUND_NOTE, lookupNudge, promisesLookup, replyTools } from "./reply-tools.ts";
import { shouldThink, type ThinkInput } from "./think-router.ts";
import { CARD_BODY_TOOL_NAME, cardBodyMessages, cardBodyTool, faceForBody, needsBody } from "../shelf/card-body.ts";
import { CARD_BLOCKS_SCHEMA, parseBlocks } from "../tools/cards.ts";
import { enrichBookBlocks } from "../tools/books.ts";
import { formatLocalISO } from "../../platform/time.ts";
import { promptLangName } from "@sofy/i18n/lang";
import type { ReplyTrace } from "../ops/trace.ts";
import {
  findTool,
  inviteTool,
  invokeTool,
  TOOL_FAILED,
  ToolInputError,
  type Tool,
  type Turn,
} from "../tools/index.ts";
import { sameLine } from "./closer.ts";
import { ALWAYS_FOLLOW_UP, CONTINUITY_ITEMS, FOLLOW_UP_TOOLS, MAX_TOOL_ROUNDS } from "./rules.ts";
import { SECTIONS_SETTLE_MS } from "../memory/rules.ts";
import type { Initiative } from "../kernel/types.ts";
import { GOAL_ONLY_TOOLS } from "./reply-tools.ts";
import { blockText } from "./feed-text.ts";
import type { ChannelId } from "../channels/index.ts";


/** 别的聊天软件的名字（写进给模型的那句说明）。 */
const CHANNEL_NAMES: Record<ChannelId, string> = { telegram: "Telegram", discord: "Discord", slack: "Slack" };
/** 写卡的正文用的工具（card-body.ts），blocks 的写法照 show_card。 */
const CARD_BODY_TOOL = cardBodyTool(CARD_BLOCKS_SCHEMA);

/** 只在屏幕上有意义的工具：回别的聊天软件时不给。 */
const SCREEN_ONLY_TOOLS = new Set(["show_card", "remove_card", "offer_choices"]);

/**
 * 主动开口的轻路径：到点提醒、打开 App 先说一句、约好的时间到了、想起一件事、计划排的那句话。
 * 前缀和他说话时一模一样（同一个工具数组、同一种思考模式，缓存才接得上：工具一少、思考一开，一万多 token 全不命中），
 * 只是代码只放行这几样、最多两次调用。技能到点照做法办的不走这条，它要查、要记。
 */
const LIGHT_PATH_TOOLS: Record<Initiative["kind"], ReadonlySet<string>> = {
  open: new Set(["offer_choices"]),
  reminder: new Set(["offer_choices"]),
  checkin: new Set(["offer_choices", "track_goal", "log_practice"]),
  intent: new Set(["offer_choices", "handled_intent"]),
  agenda: new Set(["offer_choices", "handled_intent"]),
};
/**
 * 只读、彼此不相干的工具：同一轮里一起跑。别的（设提醒、出卡、记东西、改在追的事……）有副作用、可能有先后，照顺序一个一个来。
 * exam_words 会记下考到哪，不算只读。
 */
const PARALLEL_TOOLS = new Set(["search_web", "read_page", "read_file", "read_guide", "read_health", "look_up_days", "look_up_title", "look_up_word", "look_up_poem", "get_location", "recall", "use_skill"]);

/** 轻路径最多几次调用里还能用工具：第一次能用，第二次只说话。 */
const LIGHT_PATH_TOOL_ROUNDS = 1;


type ReplyContext = Pick<AgentContext, "userId" | "env" | "timezone" | "text" | "feed" | "feedLog" | "broadcast" | "push" | "budget" | "llm" | "waitUntil">;

/** 回放名单上的号：这一轮每次调用原样记下（ops/replay.ts 的 ReplayStore 就是这个样子）。 */
export interface ReplyRecorder {
  record(kind: "reply", call: CallRecord, turn: Omit<ReplayTurn, "kind">): void;
}

/** 回话往仪表里记的两样（ops/trace.ts 的 TraceStore 就是这个样子）。 */
export interface ReplyTraces {
  reply(trace: ReplyTrace): void;
  outreach(kind: string, pushed: boolean): void;
}

/** 回话这边要从别的领域、从实例拿的。 */
export interface ReplyNeighbours {
  /** 这一轮的状态和排队（turn.ts），实例上一份，停止、顶掉都改它。 */
  turns: TurnController;
  /** 拼这一轮的上下文（人设、记忆、主控台、他身边的事……）。 */
  buildContext(homecoming: SofyContext["homecoming"] | undefined, initiative: string | undefined): Promise<{ messages: ChatMessage[]; used: TurnContext["used"]; fromCard?: string; scenarios: string[]; embed?: { ms: number; used: boolean } }>;
  /** 这一轮从哪个聊天软件来（domains/channels/service.ts），回话的写法跟着那边走；不是就是 null。 */
  replyChannel(): ChannelId | null;
  /** 回完了：送到在等的那几处（别的聊天软件、灵动岛）。 */
  answerChannels(text: string): void;
  connectorOverrides(): ConnectorOverrides;
  flagOn(name: KnownFlag): boolean;
  worldList(): WorldSummary[];
  invite(input: InviteInput, turn: Turn): string;
  /** 有没有在追的事（有才给记练习、改目标那几样工具）。 */
  hasActiveGoals(): boolean;
  /** 连没连健康（连了才给 read_health）。 */
  healthConnected(): boolean;
  /** 这一轮在回他用操作按钮交过来的一屏（才给 screen_result）。 */
  screenTurn(): boolean;
  /** 存技能、用技能、改技能那几样工具（skills.ts 的 skillTools，改了以后由实例重排时间）。 */
  skillTools(): Tool[];
  accountTools(): Tool[];
  replay(): ReplyRecorder | null;
  publish(item: FeedItem): void;
  traces(): ReplyTraces;
  toolHost(): ToolHost;
  memory(): Memory;
  scheduleIntents(): Promise<void>;
  scheduleSectionsRefresh(delayMs: number): Promise<void>;
  refreshHub(): void;
  finishSkillRun(skill: { id: string; name: string }, outcome: SkillRunOutcome, summary: string): void;
  prewriteCards(keys: string[]): void;
  modelFailed(kind: TraceKind, error: Error): void;
  spoken(): Spoken;
  /** 这一轮查到的原件（写卡的正文时给模型）。 */
  findsById(ids: string[]): Find[];
}

/**
 * 回话：Sofy 回他的一轮。拼上下文、按需给工具、要不要想由代码判断，
 * 流式说、多轮调工具（只读的一拨一起跑）、记忆工具、写卡的正文在后台接着补、仪表和回放。这一轮的状态在 TurnController 里（turn.ts）。
 */
export class ReplyService {
  readonly #context: ReplyContext;
  readonly #neighbours: ReplyNeighbours;
  /** 正在后台补正文的卡（同一张只补一次）。 */
  readonly #cardBodiesWriting = new Set<string>();

  constructor(context: ReplyContext, neighbours: ReplyNeighbours) {
    this.#context = context;
    this.#neighbours = neighbours;
  }

  async reply(homecoming?: SofyContext["homecoming"], initiative?: Initiative) {
    const c = this.#context;
    const n = this.#neighbours;
    n.turns.begin();
    try {
      await this.generateReply(homecoming, initiative);
    } catch (error) {
      // 还没开始说就出错了（比如拼上下文时）：也告诉 App 这句没回上来，不让它一直等。
      log.error("reply.failed", { user: c.userId, stage: "context" }, error);
      c.broadcast({ type: "error", code: "internal", message: c.text.uiMsg("error.replyFailed") });
    } finally {
      n.turns.end();
    }
  }

  async generateReply(homecoming?: SofyContext["homecoming"], initiative?: Initiative) {
    const c = this.#context;
    const n = this.#neighbours;
    // 回的是他在别的聊天软件里说的：那边只看得到字，卡片、按钮不给（channels/）。
    const viaChannel = !initiative && !homecoming ? n.replyChannel() : null;
    const started = Date.now();
    const { messages, used, fromCard, scenarios, embed } = await n.buildContext(homecoming, initiative?.reason);
    if (viaChannel) messages.push({ role: "system", content: `他这句是在 ${CHANNEL_NAMES[viaChannel]} 里发给你的，你的回话会原样送回 ${CHANNEL_NAMES[viaChannel]}：那边只看得到文字，看不到卡片和按钮，也没法点。用几句话说清楚，别说「看下面的卡片」。` });
    // 仪表（见 trace.ts）：这一轮慢在哪、花了多少。
    const trace: ReplyTrace = {
      contextMs: Date.now() - started,
      totalMs: 0,
      rounds: [],
      tools: [],
      scenarios,
      ...(embed ? { embed } : {}),
      toolCount: 0,
      trigger: homecoming ? "homecoming" : initiative ? "initiative" : "user",
      outcome: "failed",
      ...(initiative ? { initiative: initiative.reason.slice(0, 80) } : {}),
      ...(c.env.CF_VERSION_METADATA ? { version: c.env.CF_VERSION_METADATA.id, versionAt: c.env.CF_VERSION_METADATA.timestamp } : {}),
    };
    const metered: { usage?: Usage } = {};
    // 回放名单上的号（见 replay.ts）：这一轮每次调用原样记下，turn 把它们和这一行仪表连起来。
    const replay = n.replay();
    if (replay) trace.turn = crypto.randomUUID().slice(0, 8);
    // 要不要想由代码按他这一轮说的话判断：多数轮不想，一秒多出字；要想的开着 adaptive、effort low，想多少模型定。
    // 主动开口和接他回来的那一轮不想。一定要在下面放空气泡之前看：thisTurnSaid 往回数到 Sofy 的话就停，
    // 先放了空气泡就一句都数不到，每一轮都成了「没说话」、从来不想。
    // 一轮里几次调用思考模式不变（想和不想是两套缓存，换了就全不命中）。
    const thought = homecoming || initiative ? { think: false, why: initiative ? "主动开口" : "接他回来" } : shouldThink(this.thisTurnSaid());
    const pending = c.feedLog.append({ type: "sofy", blocks: [{ type: "paragraph", text: "" }] });
    // 技能到点照做法办的一轮多半不出声：等真说出字了再让 App 看到这个气泡，不然开着 App 会白闪一下「正在输入」。
    let published = !initiative?.skill;
    if (published) n.publish(pending);
    let sentChars = 0;

    const recentUser = c.feedLog.recent(CONTINUITY_ITEMS * 2).filter((item) => item.body.type === "user");
    const lastUser = recentUser.at(-1);
    // 他最近说的三句：这一轮定下的数可能是前几句说的（喝水在上一句，这一句在说打卡）。
    const said = recentUser.slice(-3).map((item) => (item.body.type === "user" ? item.body.text : "")).filter(Boolean).join(" / ") || undefined;
    const turn: Turn = { acted: false, offeredChoices: false, invited: false, userSeq: lastUser?.seq ?? 0, ...(said ? { said } : {}), ...(fromCard ? { fromCard } : {}) };
    // 接他回来的这一轮只说话：不设提醒、不记东西、不再发邀请，要做什么等他开口。
    // 他在工具页里移除了的能力，工具不给，模型硬调也找不到。
    const removed = disabledToolNames(n.connectorOverrides());
    const invite = n.flagOn("stories")
      ? [inviteTool(
          GENRES.map((genre) => ({ id: genre.id, name: genre.name, presets: genre.presetScenarios.map((preset) => preset.title) })),
          n.worldList().map((world) => ({ id: world.id, title: world.title })),
          (input, inviteTurn) => n.invite(input, inviteTurn),
        )]
      : [];
    // 按需给工具：只在有在追的事时才用得上的、只在连了健康数据时才用得上的，平时不带（每轮少几千字的说明）。
    // 谁都有的排前面，只有他有的排最后（见 replyTools）：前面那一截是所有人共用的前缀缓存。
    const goalsActive = n.hasActiveGoals();
    const healthConnected = n.healthConnected();
    const offered = REALITY_TOOLS.filter((tool) => !removed.has(tool.name) && !(viaChannel && SCREEN_ONLY_TOOLS.has(tool.name)));
    const shared = offered.filter((tool) => !conditionalTool(tool.name));
    const personal = [
      ...offered.filter((tool) => (GOAL_ONLY_TOOLS.has(tool.name) && goalsActive) || (tool.name === "read_health" && healthConnected) || (tool.name === "screen_result" && !initiative && n.screenTurn())),
      ...n.skillTools(),
      ...n.accountTools(),
      ...invite,
      ...(initiative?.skill ? [stayQuietTool] : []),
    ];
    const realityTools = [...shared, ...personal];
    const tools = homecoming ? undefined : replyTools(shared, MEMORY_TOOLS, personal);
    trace.toolCount = tools?.length ?? 0;
    // 主动开口（技能到点照做法办的除外）走轻路径：前缀照旧，只放行几样工具。
    const light = initiative && !initiative.skill ? LIGHT_PATH_TOOLS[initiative.kind] : undefined;
    const toolRounds = light ? LIGHT_PATH_TOOL_ROUNDS : MAX_TOOL_ROUNDS;
    trace.think = { on: thought.think, why: thought.why };
    const mayThink = thought.think;
    let text = "";
    let nudgedToAct = false;
    try {
      for (let round = 0; ; round++) {
        let roundText = "";
        let end: Extract<StreamEvent, { type: "end" }> | undefined;
        // 工具用够了：数组照样带着（一去掉，前缀从人设后面就断了，线上那轮只命中 1920/11365），说一句只说话，这一次调的工具不做。
        const lastRound = tools !== undefined && round >= toolRounds;
        if (lastRound) messages.push({ role: "system", content: LAST_ROUND_NOTE });
        const thinking = { adaptiveThinking: mayThink, noThinking: !mayThink, effort: "low" as const, reportThinking: true };
        delete metered.usage;
        const turnId = trace.turn;
        const meter: Meter = Object.assign((usage: Usage) => (metered.usage = usage), { failed: (error: Error) => this.replyModelFailed(error), held: () => c.budget.blocked(categoryOf("reply", trace.trigger)) }, replay && turnId ? { record: (call: CallRecord) => replay.record("reply", call, { turn: turnId, round, trigger: trace.trigger }) } : {});
        for await (const event of streamChat(c.env.SOFY_MODEL, c.env, { messages, tools, ...thinking, meter })) {
          // 他点了停止：不再往下读，已经说出来的字留着，这一轮的工具也不做了。
          if (n.turns.halted) break;
          if (event.type === "text") {
            if (event.text.trim()) {
              n.turns.markSpoke();
              trace.firstTextMs ??= Date.now() - started;
              if (!published) {
                published = true;
                n.publish(pending);
              }
            }
            roundText += event.text;
            if (published) {
              // 气泡晚出来时，之前只有空白的那几段一起补上。
              const unsent = (text + roundText).slice(sentChars);
              sentChars += unsent.length;
              c.broadcast({ type: "delta", itemId: pending.id, text: unsent });
            }
          } else if (event.type === "thinking") {
            // 模型自己决定要想一想：告诉 App 显示"在想"，不让他对着三个点干等。
            c.broadcast({ type: "state", state: { mode: "reality", thinking: true } });
          } else {
            end = event;
          }
        }
        text += roundText;
        const roundUsage = metered.usage as Usage | undefined;
        if (roundUsage) trace.rounds.push({ ...roundUsage, tools: end?.toolCalls.map((call) => call.function.name) ?? [] });
        if (n.turns.superseded) break;
        if (n.turns.stopRequested || !end) break;
        if (end.toolCalls.length === 0 || lastRound) {
          // 嘴上说"放进日历了""记上了"，这一轮却一个工具都没调：手机上什么都没有。让它补上真的去做，
          // 只补一次（DeepSeek 照着前几轮的说法只说不做）。
          // 说了「我先查一下」却没查就停了：同样补一次，查完把结果说了。
          const promised = !claimsDone(roundText) && promisesLookup(roundText);
          if (!lastRound && !turn.acted && !nudgedToAct && tools && (claimsDone(roundText) || promised)) {
            nudgedToAct = true;
            // 思考模式下这条也要带回 reasoning_content，不然下一轮 400。
            messages.push({ role: "assistant", content: roundText, ...(mayThink ? { reasoning_content: end.reasoning } : {}) });
            messages.push({ role: "system", content: promised ? lookupNudge(roundText) : claimNudge(roundText) });
            continue;
          }
          break;
        }

        messages.push({
          role: "assistant",
          content: roundText || null,
          tool_calls: end.toolCalls,
          // 思考模式下带工具调用的那条一定要把 reasoning_content 交回去，这一轮没想（空字符串）也要带上这个字段，
          // 不然下一轮 DeepSeek 报 400。
          ...(end.reasoning || mayThink ? { reasoning_content: end.reasoning } : {}),
          ...(end.native ? { native: end.native } : {}),
        });
        let needsFollowUp = roundText.trim().length === 0;
        // 只读的几个一起跑，有副作用的照原来的顺序一个一个来（见 runToolCalls）；结果照调用的顺序交回去。
        const outcomes = await this.runToolCalls(end.toolCalls, turn, realityTools, light);
        // 这一轮刚递出去的卡：点开以后的内容在后台另写，和接下来的话一起进行（card-body.ts）。
        this.startCardBodies(turn);
        for (const [index, call] of end.toolCalls.entries()) {
          const outcome = outcomes[index]!;
          if (outcome.skipped) {
            // 轻路径不放行的工具不做，告诉它这一轮只说话（不算出错，不为它多走一轮）。
            messages.push({ role: "tool", tool_call_id: call.id, content: `这一轮是你主动开口，只说话${light?.size ? `（用得上的只有 ${[...light].join("、")}）` : ""}；${call.function.name} 等他回了再做。` });
            trace.tools.push({ name: call.function.name, ms: 0, ok: false, round });
            continue;
          }
          const result = outcome.result;
          trace.tools.push({ name: call.function.name, ms: outcome.ms, ok: !result.startsWith(TOOL_FAILED), round, ...(outcome.parallel ? { parallel: true } : {}) });
          // 这一轮已经开口说过了还要再走一轮：提醒它别把说过的话再说一遍（出过"改好了。改好了。"）。
          const spoken = text.trim() ? `\n（这轮你已经对他说过：「${text.trim()}」。别重复，没有新的要说就什么都不说。）` : "";
          messages.push({ role: "tool", tool_call_id: call.id, content: result + spoken });
          // 记下在追的事、翻旧对话之后再说一轮，但这一轮已经说了一段完整的话就不用了，不然它会把约好的时间再说一遍。
          if (result.startsWith(TOOL_FAILED) || (FOLLOW_UP_TOOLS.has(call.function.name) && text.trim().length < 20) || ALWAYS_FOLLOW_UP.has(call.function.name)) needsFollowUp = true;
        }
        // 先说话再动手：这一轮已经说过话、工具都做成了，就不再为一句"好了"多等一轮模型。
        // 技能自己跑、决定这次不打扰他（stay_quiet）：也不用再问一轮。
        if (!needsFollowUp || turn.quiet !== undefined) break;
      }

      trace.outcome = n.turns.superseded && !text.trim() ? "superseded" : n.turns.stopRequested ? "stopped" : text.trim() ? "spoke" : "acted";
      if (n.turns.superseded && text.trim().length === 0) {
        // 被他的新消息顶掉了：撤掉空气泡，排着的那句会接着回。
        c.feedLog.remove(pending.id);
        if (published) c.broadcast({ type: "remove", itemId: pending.id });
        if (initiative?.skill) n.finishSkillRun(initiative.skill, "skipped", c.text.msg("skill.run.yielded"));
        return;
      }
      if (initiative?.skill && (turn.quiet !== undefined || text.trim().length === 0)) {
        // 技能照做法办完，这次不用打扰他：不算出错。调了 stay_quiet 又顺嘴说了的，也不说。
        c.feedLog.remove(pending.id);
        if (published) c.broadcast({ type: "remove", itemId: pending.id });
        if (turn.acted) n.refreshHub();
        n.finishSkillRun(initiative.skill, "quiet", turn.quiet ?? c.text.msg(trace.tools.some((tool) => tool.name === "skill_note") ? "skill.run.logged" : "skill.run.nothingNew"));
        return;
      }
      if (text.trim().length === 0) {
        if (!turn.acted && !n.turns.stopRequested) throw new ModelRequestError(200, "模型返回了空内容");
        // 只做了事没说话：小字已经说明了做了什么，撤掉空气泡就好。
        c.feedLog.remove(pending.id);
        c.broadcast({ type: "remove", itemId: pending.id });
        n.refreshHub();
        if (!initiative) n.answerChannels(c.text.msg("channel.done"));
        return;
      }
      // 把她上一条原样又说了一遍：撤掉，不说第二遍。
      const previous = c.feedLog.recent(12).filter((entry) => entry.body.type === "sofy" && entry.id !== pending.id).at(-1);
      if (!initiative && previous?.body.type === "sofy" && sameLine(text, previous.body.blocks.map(blockText).join("\n"))) {
        log.info("reply.repeat_dropped", { user: c.userId });
        trace.outcome = "repeated";
        c.feedLog.remove(pending.id);
        c.broadcast({ type: "remove", itemId: pending.id });
        if (turn.acted) n.refreshHub();
        n.answerChannels(text.trim());
        return;
      }
      const finished: FeedItem = { ...pending, body: { type: "sofy", blocks: [{ type: "paragraph", text: tidyEmphasis(text.trim()) }] } };
      c.feedLog.update(finished);
      c.broadcast({ type: "done", item: finished });
      if (!initiative) n.answerChannels(text.trim());
      recordReplyContext(n.memory(), finished.seq, used);
      if (turn.acted) n.refreshHub();
      if (initiative) this.afterInitiative(initiative, turn);
      if (initiative?.skill) n.finishSkillRun(initiative.skill, "said", text.trim().replace(/\s+/g, " "));
      if (initiative?.push) await c.push(text.trim());
    } catch (error) {
      // 他点了停止、被新的一句顶掉以后才出的错：这一轮照停下、顶掉算，不进回话失败率（见 ops-book.ts）。
      if (n.turns.halted) trace.outcome = n.turns.stopRequested ? "stopped" : "superseded";
      // 生成失败的那条不留在记录里，免得半句话混进以后的上下文。已经做了的事（提醒、记忆）保留。
      c.feedLog.remove(pending.id);
      // 技能自己跑没成：他没在等这句话，不弹出错，记下来、留一行小字。
      if (initiative?.skill) {
        log.error("skill.run_failed", {}, error);
        if (published) c.broadcast({ type: "remove", itemId: pending.id });
        n.finishSkillRun(initiative.skill, "failed", c.text.msg("skill.run.failed"));
        return;
      }
      const unavailable = error instanceof ModelUnavailableError;
      log.error("reply.failed", { user: c.userId, stage: "reply", trigger: trace.trigger, reason: unavailable ? "unavailable" : "internal" }, error);
      c.broadcast({
        type: "error",
        code: unavailable ? "model_unavailable" : "internal",
        message: c.text.uiMsg(unavailable ? "error.sofyUnavailable" : "error.replyFailed"),
        itemId: pending.id,
      });
      if (!initiative) n.answerChannels(c.text.msg(unavailable ? "error.sofyUnavailable" : "error.replyFailed"));
    } finally {
      trace.totalMs = Date.now() - started;
      try {
        n.traces().reply(trace);
      } catch (error) {
        log.error("trace.failed", {}, error);
      }
    }
  }

  /** 回话的模型调用失败了：他已经点了停止、或者被新的一句顶掉时不记成模型出错（告警按它算错误率）。 */
  replyModelFailed(error: Error) {
    const n = this.#neighbours;
    if (!n.turns.halted) n.modelFailed("reply", error);
  }

  /** 他这一轮说的话：上一句 Sofy 的话以后他连着说的几句（最后一句在后），带没带照片、文件，是不是点卡上的按钮。 */
  thisTurnSaid(): ThinkInput {
    const c = this.#context;
    const recent = c.feedLog.recent(CONTINUITY_ITEMS);
    const texts: string[] = [];
    let images = 0;
    let files = 0;
    let fromCard = false;
    for (const item of [...recent].reverse()) {
      // 还没出字的空气泡（这一轮自己的，或者断在半路的）不算她说过话。
      if (item.body.type === "sofy" && item.body.blocks.some((block) => blockText(block).trim())) break;
      if (item.body.type !== "user") continue;
      texts.unshift(item.body.text);
      images += item.body.images?.length ?? 0;
      files += item.body.files?.length ?? 0;
      if (item.body.card) fromCard = true;
    }
    return { texts, images, files, fromCard };
  }

  /** 这一轮递出去、还没开始写正文的卡：在后台开写（不挡回话），写好补到卡上；点开有报告的卡，报告也在后台提前写。 */
  startCardBodies(turn: Turn) {
    const c = this.#context;
    const n = this.#neighbours;
    if (turn.reportCards?.length) {
      n.prewriteCards(turn.reportCards);
      turn.reportCards = [];
    }
    for (const itemId of turn.cardBodies ?? []) {
      if (this.#cardBodiesWriting.has(itemId)) continue;
      this.#cardBodiesWriting.add(itemId);
      c.waitUntil(
        this.writeCardBody(itemId, turn)
          .catch((error: unknown) => log.error("card_body.failed", { item: itemId }, error))
          .finally(() => this.#cardBodiesWriting.delete(itemId)),
      );
    }
    turn.cardBodies = [];
  }

  /**
   * 给一张刚递出去的卡写点开以后看的内容：只给这张卡的要点、他那几句话和这一轮查到的原件，低思考的一次小调用；
   * 写好的时候这张卡还没内容才补上（他已经更新过、或者卡没了就不管）。今天花到了软上限就不写，卡照样在。
   */
  async writeCardBody(itemId: string, turn: Turn) {
    const c = this.#context;
    const n = this.#neighbours;
    const item = c.feedLog.get(itemId);
    if (item?.body.type !== "card" || !needsBody(item.body) || c.budget.overSoftCap()) return;
    const card = item.body;
    const messages = cardBodyMessages({
      card: { title: card.title, ...(card.detail ? { detail: card.detail } : {}), ...(faceForBody(card.face as Record<string, unknown> | undefined) ? { face: faceForBody(card.face as Record<string, unknown> | undefined)! } : {}) },
      ...(turn.said ? { said: turn.said } : {}),
      finds: turn.finds?.length ? n.findsById(turn.finds) : [],
      language: promptLangName(n.spoken()),
      nowText: formatLocalISO(new Date(), c.timezone()).replace("T", " "),
    });
    const raw = await requestToolCall(c.env.SOFY_MODEL, c.env, { messages, tools: [CARD_BODY_TOOL], effort: "low", meter: c.llm.meter("card") }, CARD_BODY_TOOL_NAME);
    let blocks: CardBlock[] | undefined;
    try {
      blocks = parseBlocks(JSON.parse(raw) as Record<string, unknown>);
    } catch (error) {
      if (!(error instanceof ToolInputError || error instanceof SyntaxError)) throw error;
      log.warn("card_body.rejected", { item: itemId }, error);
      return;
    }
    if (!blocks?.length) return;
    const enriched = (await enrichBookBlocks(blocks)) ?? blocks;
    const latest = c.feedLog.get(itemId);
    if (latest?.body.type !== "card" || latest.body.blocks?.length) return;
    const updated: FeedItem = { ...latest, body: { ...latest.body, blocks: enriched } };
    c.feedLog.update(updated);
    c.broadcast({ type: "item", item: updated });
  }

  /** 主动开口说出话以后：补上该有的按钮，意图记成问过了，记一笔等他回（回应率）。 */
  afterInitiative(initiative: Initiative, turn: Turn) {
    const c = this.#context;
    const n = this.#neighbours;
    if (initiative.choices && !turn.offeredChoices) {
      n.publish(c.feedLog.append({ type: "choices", choices: initiative.choices.map((title, index) => ({ id: crypto.randomUUID(), title, emphasis: index === 0 ? "primary" : "secondary" })) }));
      turn.offeredChoices = true;
    }
    if (initiative.intentId !== undefined && ["armed", "fired"].includes(n.memory().intents.get(initiative.intentId)?.status ?? "")) {
      void runMemoryTool(n.memory(), "handled_intent", JSON.stringify({ id: initiative.intentId }), { now: new Date(), timezone: c.timezone(), userSeq: turn.userSeq, embedder: null }).catch((error: unknown) => log.error("memory.mark_intent_handled", {}, error));
    }
    try {
      n.traces().outreach(initiative.kind, initiative.push);
    } catch (error) {
      log.error("trace.failed", {}, error);
    }
  }

  /**
   * 跑这一轮要调的工具：只读的（PARALLEL_TOOLS：查资料、读页面、翻字典、读健康……）一起跑，
   * 有副作用的（设提醒、出卡、记东西……）照模型给的顺序一个一个来，两拨同时进行。同一轮的调用是模型一次给出的，
   * 彼此看不到结果，没有先后依赖；以前挨个等，三次查资料要两秒。轻路径不放行的不跑（skipped）。
   * 都跑完才返回；有一个抛了非业务的错，等别的跑完再把它抛出去（和以前挨个跑时一样算这一轮出错）。
   */
  async runToolCalls(calls: ToolCall[], turn: Turn, tools: Tool[], allowed?: ReadonlySet<string>): Promise<({ skipped: true } | { skipped: false; result: string; ms: number; parallel: boolean })[]> {
    const outcomes: ({ skipped: true } | { skipped: false; result: string; ms: number; parallel: boolean })[] = calls.map(() => ({ skipped: true }));
    const run = async (index: number, parallel: boolean) => {
      const started = Date.now();
      const result = await this.runTool(calls[index]!, turn, tools);
      outcomes[index] = { skipped: false, result, ms: Date.now() - started, parallel };
    };
    const runnable = calls.flatMap((call, index) => (allowed && !allowed.has(call.function.name) ? [] : [index]));
    const parallel = runnable.filter((index) => PARALLEL_TOOLS.has(calls[index]!.function.name));
    const sequential = runnable.filter((index) => !PARALLEL_TOOLS.has(calls[index]!.function.name));
    const settled = await Promise.allSettled([
      ...parallel.map((index) => run(index, true)),
      (async () => {
        for (const index of sequential) await run(index, false);
      })(),
    ]);
    const failed = settled.find((entry): entry is PromiseRejectedResult => entry.status === "rejected");
    if (failed) throw failed.reason;
    return outcomes;
  }

  /** 执行一次工具调用，返回交还给模型的结果。参数或业务上的问题写进结果，让模型自己处理。 */
  async runTool(call: ToolCall, turn: Turn, tools: Tool[]): Promise<string> {
    const n = this.#neighbours;
    try {
      if (MEMORY_TOOL_NAMES.has(call.function.name)) return await this.executeMemory(call, turn);
      const tool = findTool(tools, call.function.name);
      if (!tool) throw new ToolInputError(`没有叫 ${call.function.name} 的工具`);
      return await invokeTool(tool, call.function.arguments, { host: n.toolHost(), turn, now: new Date() });
    } catch (error) {
      if (error instanceof ToolInputError || error instanceof MemoryInputError) return `${TOOL_FAILED}${error.message}`;
      throw error;
    }
  }

  /** 记忆工具交给记忆包执行，这里只负责出那行小字。 */
  async executeMemory(call: ToolCall, turn: Turn): Promise<string> {
    const c = this.#context;
    const n = this.#neighbours;
    const result = await runMemoryTool(n.memory(), call.function.name, call.function.arguments, {
      now: new Date(),
      timezone: c.timezone(),
      userSeq: turn.userSeq,
      embedder: memoryEmbedder(c.env),
    });
    if (result.note) {
      // 小字只说记住、忘掉了什么，一行；整句 Sofy 的话里有。
      const text = noteLine(result.note.text);
      const line =
        call.function.name === "remember"
          ? c.text.msg("note.remembered", { text })
          : call.function.name === "forget"
            ? c.text.msg("note.forgot", { text })
            : c.text.msg("note.offRecord");
      c.feed.note(result.note.symbol, line);
      turn.acted = true;
    }
    if (call.function.name === "forget") await n.scheduleIntents();
    if (call.function.name === "remember" || call.function.name === "forget") await n.scheduleSectionsRefresh(SECTIONS_SETTLE_MS);
    return result.content;
  }
}
