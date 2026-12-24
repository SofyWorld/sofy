import { describeCardAttention, describeWidget, type AttentionStore } from "./attention.ts";
import { describeEdition, editionDue, editionId, slotAt } from "../edition/edition.ts";
import { describeGoals } from "../goals/goals.ts";
import { describeHealth, healthSnapshot } from "../health/health.ts";
import { INSIGHT_EVERY_MS, INSIGHT_TOOL, insightMessages, parseInsight } from "./interests.ts";
import { type Posterior, shouldRetire, strengthOf } from "../edition/interest-score.ts";
import { staleReason } from "../edition/worth.ts";
import { guessedPreferenceLines } from "../memory/learned.ts";
import { ModelRequestError, requestToolCall, requestToolCallTurn } from "../../platform/llm.ts";
import { log } from "../../platform/log.ts";
import { BEAT_OFFPEAK, offPeakStart } from "../../platform/offpeak.ts";
import { paceNote } from "../pace/pace.ts";
import {
  fetchQuery,
  fillPlan,
  focusInput,
  GLANCE_TOOL,
  glanceMessages,
  mergeAgenda,
  mergePlanRequests,
  mustThink,
  needsRethink,
  nextMidday,
  parseGlance,
  parsePlan,
  sparingInterests,
  planDepth,
  planGapMessages,
  planMessages,
  PLAN_VERSION,
  PROACTIVE_RULES,
  reportsFor,
  searchNote,
  threadFeedback,
  threadsToRefresh,
  unreportedThreads,
  type BeatChange,
  type Focus,
  type PlanInput,
  type PlanTrigger,
} from "./proactive.ts";
import { isGoalCard } from "../shelf/shelf.ts";
import { skillLine } from "../skills/skills.ts";
import { describeSurroundings } from "./surroundings.ts";
import { formatLocalISO } from "../../platform/time.ts";
import { ToolInputError } from "../tools/kit.ts";
import type { AgentContext } from "../kernel/context.ts";
import type { ProactiveNeighbours } from "./neighbours.ts";

type PlannerContext = Pick<AgentContext, "clock" | "userId" | "env" | "timezone" | "text" | "profile" | "scheduler" | "feedLog" | "budget" | "llm">;

/** 排着还没开始的那一次想：它开始时才读现在的一切，后来的请求并进它（mergePlanRequests）。 */
type PlanRequest = { trigger: PlanTrigger; slot?: "morning" | "evening"; deep: boolean; beat?: boolean };

/**
 * 计划和心跳：
 * 什么时候想、想什么、怎么想（心跳先看一眼、有动静才认真想；编一期的时候先想兴趣、再查一遍话题），想完写回线头和待办。
 * 想和做到点的排在同一条队里（enqueuePlan、enqueueExecute），一次只想一件；做到点的那一边是 agenda.ts。
 */
export class PlannerService {
  readonly #context: PlannerContext;
  readonly #neighbours: ProactiveNeighbours;
  /** 计划一次只想一件：查资料、到点、他聊完排的计划按顺序来。 */
  #queue: Promise<void> = Promise.resolve();
  /**
   * 排着还没开始的那一次想。它开始时才读现在的一切，所以后来的请求并进它，不再多排一次（App 重连时同一分钟排上
   * 两三次打开、查到两条消息排两次，每次都是一整次深想）。
   */
  #waiting?: PlanRequest;

  constructor(context: PlannerContext, neighbours: ProactiveNeighbours) {
    this.#context = context;
    this.#neighbours = neighbours;
  }

  /** 过一会儿跳一次心跳。已经排着就换成这次的（防抖：他连着说话，只在最后一句之后跳一次）。 */
  async schedulePlan(trigger: PlanTrigger, delayMs: number) {
    const c = this.#context;
    await c.scheduler.replace("planAgenda", new Date(Date.now() + delayMs), { trigger });
  }

  /** 定时任务到点时由 Agents SDK 调用：跳一次心跳（方法名存在定时任务里，沿用以前的名字）。 */
  async planAgenda(payload: { trigger: PlanTrigger }) {
    await this.enqueuePlan(payload.trigger, undefined, false, true);
  }

  /** 定时任务到点时由 Agents SDK 调用：午间那一跳，再排明天的。 */
  async middayBeat(payload?: { due?: string }) {
    const c = this.#context;
    const n = this.#neighbours;
    try {
      if (n.active(this.#context.clock.now())) await this.enqueuePlan("beat", undefined, false, true);
    } finally {
      const next = this.nextMiddayBeat(payload?.due);
      await c.scheduler.replace("middayBeat", next.at, next.payload);
    }
  }

  /**
   * 下一次午间心跳。落在 DeepSeek 的高峰里就挪到前后两个钟头内的空闲时段（北京的午休正好是空闲的），
   * 记下原来该跳的钟点：提前跳完以后，要从那个钟点往后找下一次，不然同一天会再跳一次。
   */
  nextMiddayBeat(due?: string): { at: Date; payload: { due: string } } {
    const c = this.#context;
    const n = this.#neighbours;
    const now = this.#context.clock.now();
    const after = new Date(Math.max(now.getTime(), Date.parse(due ?? "") || 0));
    const next = nextMidday(after, n.rhythm(now), c.timezone());
    return { at: offPeakStart(next, { ...BEAT_OFFPEAK, notBefore: new Date(now.getTime() + 60_000) }), payload: { due: next.toISOString() } };
  }

  /**
   * 想一次，然后做到点的。待办只是打算：每次要动手之前（到点、他打开 App、新数据进来、他聊完）都先按现在知道的一切
   * 把整张待办重新想一遍，撤掉、合并、改时间、改写都在这一步。没想成（今天想得够多、
   * 花到软上限、模型出错）就按原来的打算做，代码里的克制照样拦着。
   */
  enqueuePlan(trigger: PlanTrigger, slot?: "morning" | "evening", deep = false, beat = false): Promise<void> {
    const n = this.#neighbours;
    if (this.#waiting) {
      this.#waiting = mergePlanRequests(this.#waiting, { trigger, ...(slot ? { slot } : {}), deep, beat });
      return this.#queue;
    }
    this.#waiting = { trigger, ...(slot ? { slot } : {}), deep, beat };
    this.#queue = this.#queue
      .then(async () => {
        const request = this.#waiting!;
        this.#waiting = undefined;
        try {
          if (request.beat) await this.heartbeat(request.trigger);
          else await this.plan(request.trigger, request.slot, request.deep);
        } catch (error) {
          log.error("plan.failed", { user: this.#context.userId, trigger: request.trigger }, error);
        }
        await n.executeDue();
        await n.publishEdition();
      })
      .catch((error: unknown) => log.error("plan.execute_failed", { user: this.#context.userId }, error));
    return this.#queue;
  }

  async plan(trigger: PlanTrigger, slot?: "morning" | "evening", deep = false, focus?: Focus[]) {
    const c = this.#context;
    const n = this.#neighbours;
    const now = this.#context.clock.now();
    // 一句话都没说过的新号不想；今天花到软上限、或者想得够多了也不想。
    if (!c.feedLog.recent(60).some((item) => item.body.type === "user")) return;
    // 他这几天没来：只有决定要不要找他一句（quiet）和他打开 App 时才想，别的都等他回来（见 QUIET_RULES）。
    if (!n.active(now) && trigger !== "quiet" && trigger !== "open") return;
    if (c.budget.overSoftCap()) {
      log.warn("plan.skipped", { user: c.userId, trigger, reason: "soft_cap" });
      return;
    }
    const editionSlot = n.active(now) && !focus ? editionDue(trigger, slot, n.editions().latest(), now, c.timezone()) : undefined;
    // 今天 Sofy 主动的钱不够：编一期只要还有余量就编，别的想要先给晚上那期留出钱（见 proactive-budget.ts）。到顶了宁可不想。
    if (!(await c.budget.mayAct(editionSlot ? "edition" : "plan", now))) return;
    const fresh = c.profile.get("plan_version") !== String(PLAN_VERSION);
    // 编一期走流水线：代码出候选 → 模型挑 → 每张卡并行写 → 代码排。编完，计划那一步按心跳来：
    // 有动静才想、只想有动静的那几件，不再为编一期整份重想。规矩改过（fresh）、安静了几天回来（deep）照旧整份想、一起编。
    if (editionSlot && !fresh && !deep) {
      await this.insight(now, trigger);
      await this.refreshTopics(this.#context.clock.now());
      try {
        await n.buildEdition(editionSlot, this.#context.clock.now());
      } catch (error) {
        if (!(error instanceof ModelRequestError || error instanceof ToolInputError)) throw error;
        log.error("edition.failed", { user: c.userId, slot: editionSlot }, error);
      }
      await this.heartbeat(trigger);
      return;
    }
    if (!n.proactive().claimPlan(now, c.timezone())) {
      log.warn("plan.skipped", { user: c.userId, trigger, reason: "enough_today" });
      return;
    }
    const focused = focus && !focus.some((entry) => entry.about === "chat") ? new Set(focus.map((entry) => entry.about)) : undefined;
    const unreported = (n.active(now) ? unreportedThreads(n.proactive().threads(), n.proactive().recent(60)) : []).filter((thread) => !focused || focused.has(thread.id));
    await n.surroundings().refreshWeather(now, c.timezone());
    if (editionSlot) {
      // 编一期之前：先想想他对什么感兴趣（一天一次），再把兴趣和话题按强弱、新旧挑着查一遍，查到的进笔记，紧接着编的时候看得到。
      await this.insight(now, trigger);
      await this.refreshTopics(this.#context.clock.now());
    }
    const whole = { ...this.planInput(now, trigger, await n.upcomingReminders(), slot), ...(fresh ? { fresh } : {}), ...(unreported.length ? { unreported: unreported.map((thread) => thread.id) } : {}), ...(editionSlot ? { editionSlot } : {}) };
    const input = focus ? focusInput(whole, focus) : whole;
    const messages = planMessages(input);
    const meter = c.llm.meter(editionSlot ? "edition" : "plan");
    const depth = deep || fresh ? { effort: "medium" as const } : planDepth(trigger);
    let plan: ReturnType<typeof parsePlan> | undefined;
    let submitted: Awaited<ReturnType<typeof requestToolCallTurn>> | undefined;
    for (let attempt = 0; attempt < 2 && !plan; attempt++) {
      try {
        submitted = await requestToolCallTurn(c.env.SOFY_MODEL, c.env, { messages, tools: [n.planTool], ...depth, meter }, n.planTool.function.name);
        plan = parsePlan(submitted.call.function.arguments, this.#context.clock.now(), c.timezone(), n.parseCard);
      } catch (error) {
        if (!(error instanceof ModelRequestError || error instanceof ToolInputError) || attempt === 1) throw error;
        messages.push({ role: "user", content: `上一次没交好（${error.message}），请调用 submit_plan 交回。` });
      }
    }
    if (!plan || !submitted) return;
    // 查到了的消息不能悄悄放着（近期要有它的卡），要编的一期没交：缺了哪块只补那一块。第一次交的原样放回对话里，
    // 都算数，只要它交缺的那几样，并进来（fillPlan）；不再整份重交、从头再想。只补一次，想得浅一点（交过的它都看得到）。
    // 一期太薄、编的时候新建了话题，不再回头重编（心跳：新话题由代码去查，查到的下一跳或下一期再用，一期只编一次）。
    const missing = unreported.filter((thread) => reportsFor(plan!, [thread.id]).length > 0);
    const editionMissing = editionSlot !== undefined && !plan.edition;
    if (missing.length || editionMissing) {
      messages.push(...planGapMessages({ id: submitted.call.id, arguments: submitted.call.function.arguments, reasoning: submitted.reasoning }, missing, editionMissing));
      try {
        const patch = await requestToolCallTurn(c.env.SOFY_MODEL, c.env, { messages, tools: [n.planTool], effort: "low", meter }, n.planTool.function.name);
        plan = fillPlan(plan, parsePlan(patch.call.function.arguments, this.#context.clock.now(), c.timezone(), n.parseCard));
      } catch (error) {
        if (!(error instanceof ModelRequestError || error instanceof ToolInputError)) throw error;
        log.warn("plan.gap_failed", { user: c.userId, trigger }, error);
      }
    }
    n.proactive().applyThreads(sparingInterests(plan.threads, n.proactive().threads("all")), this.#context.clock.now());
    n.proactive().replacePending(mergeAgenda(n.proactive().pending(), plan, trigger, fresh));
    c.profile.set("planned_at", this.#context.clock.now().toISOString());
    c.profile.set("plan_version", String(PLAN_VERSION));
    // 卡还没写（写卡是到点的待办，紧接着 executeDue 做），一期等卡写完再定下来。
    if (editionSlot && plan.edition) n.setEditionDraft(plan.edition, editionSlot);
    log.info("plan.done", { user: c.userId, trigger, ...(slot ? { slot } : {}), ...(focus ? { focus: focus.length } : {}), added: plan.agenda.length, cancelled: plan.cancel.length, threads: plan.threads.length, dropped: plan.dropped.length });
  }

  /**
   * 心跳：看看上次心跳以后攒下的动静，先不开思考看一眼，挑出值得认真想的一两件，只为它们认真想。
   * 他聊完 20 分钟、午间、他托付的事查到了新东西、手表推上来昨晚的睡眠、他隔了一阵打开 App 时跳。没有动静不调模型。
   */
  async heartbeat(trigger: PlanTrigger) {
    const c = this.#context;
    const n = this.#neighbours;
    const now = this.#context.clock.now();
    if (!c.feedLog.recent(60).some((item) => item.body.type === "user") || !n.active(now)) return;
    const last = Date.parse(c.profile.get("beat_at") ?? c.profile.get("planned_at") ?? "");
    const changes = this.beatChanges(new Date(Number.isFinite(last) ? last : now.getTime() - 86_400_000), now);
    if (changes.length === 0) {
      c.profile.set("beat_at", now.toISOString());
      return;
    }
    const threads = n.proactive().threads();
    // 他说了话、他托付的事查到了新东西：直接认真想，不用先看一眼。
    const must = mustThink(changes, threads);
    if (must.length) {
      c.profile.set("beat_at", now.toISOString());
      log.info("beat.done", { user: c.userId, trigger, changes: changes.length, focus: must.length, glanced: false });
      await this.plan(trigger, undefined, false, must);
      return;
    }
    if (c.budget.overSoftCap() || n.traces().countToday("glance", now) >= PROACTIVE_RULES.glancesPerDay) {
      log.warn("beat.skipped", { user: c.userId, trigger, reason: c.budget.overSoftCap() ? "soft_cap" : "enough_today" });
      return;
    }
    // 看了也想不起（钱只够留给晚上那期）就不看。动静留着，下一跳还在。
    if (!(await c.budget.mayAct("glance", now))) return;
    const shelf = n.shelfCards(now).filter((card) => !isGoalCard(card) && card.shelf !== "tools").slice(0, 12).map((card) => `- [key ${card.key ?? "-"}] ${card.title}`).join("\n");
    let focus: Focus[];
    try {
      const raw = await requestToolCall(c.env.SOFY_MODEL, c.env, { messages: glanceMessages({ now, timezone: c.timezone(), rhythm: n.rhythm(now), inApp: n.inApp(), changes, threads, pending: n.proactive().pending(), shelf }), tools: [GLANCE_TOOL], noThinking: true, meter: c.llm.meter("glance") }, GLANCE_TOOL.function.name);
      focus = parseGlance(raw, threads);
    } catch (error) {
      if (!(error instanceof ModelRequestError || error instanceof ToolInputError)) throw error;
      log.warn("beat.glance_failed", { user: c.userId, trigger }, error);
      return;
    }
    c.profile.set("beat_at", now.toISOString());
    log.info("beat.done", { user: c.userId, trigger, changes: changes.length, focus: focus.length, glanced: true });
    if (focus.length) await this.plan(trigger, undefined, false, focus);
  }

  /** 上次心跳以后攒下的动静：他说的话、查到的新东西、划掉和点开的卡、手表的新数据。都是代码看得出来的事实。 */
  beatChanges(since: Date, now: Date): BeatChange[] {
    const c = this.#context;
    const n = this.#neighbours;
    const after = (at: string) => Date.parse(at) > since.getTime();
    const local = (iso: string) => formatLocalISO(new Date(iso), c.timezone()).slice(11, 16);
    const changes: BeatChange[] = [];
    const said = c.feedLog.recent(60).filter((item) => item.body.type === "user" && after(item.at));
    const lastSaid = said.at(-1);
    if (lastSaid && lastSaid.body.type === "user") changes.push({ kind: "said", text: `他和你聊了 ${said.length} 句，最后一句（${local(lastSaid.at)}）：「${lastSaid.body.text.replace(/\s+/g, " ").slice(0, 80)}」` });
    for (const thread of n.proactive().threads()) {
      const found = thread.notes.find((note) => note.text.startsWith("查了") && after(note.at));
      if (found) changes.push({ kind: "found", thread: thread.id, text: `查到了新东西：${found.text.split("\n")[1]?.trim().slice(0, 100) ?? found.text.slice(0, 100)}` });
    }
    for (const entry of n.proactive().dismissals(2, now)) if (after(entry.at)) changes.push({ kind: "other", text: `他划掉了卡「${entry.title}」` });
    for (const entry of n.proactive().opens(2, now)) if (after(entry.at)) changes.push({ kind: "other", text: `他点开了卡（key ${entry.key}）` });
    const synced = n.health().status().lastSyncAt;
    if (synced && after(synced) && n.health().hasData()) changes.push({ kind: "other", text: `手表推上来新数据：${healthSnapshot(n.health(), now, c.timezone()).replace(/\s+/g, " ").slice(0, 120)}` });
    return changes;
  }

  /** 计划要看的东西：都是现成的事实，没有一长串规则。 */
  planInput(now: Date, trigger: PlanTrigger, reminders: { at: string; text: string }[], slot?: "morning" | "evening"): PlanInput {
    const c = this.#context;
    const n = this.#neighbours;
    const timezone = c.timezone();
    const local = (iso: string) => formatLocalISO(new Date(iso), timezone).replace("T", " ");
    const memories = n.memory().items.list({ statuses: ["active"] })
      .filter((item) => !item.validTo || new Date(item.validTo) > now)
      .sort((a, b) => b.importance - a.importance || b.observedAt.localeCompare(a.observedAt))
      .slice(0, 40)
      .map((item) => `- ${item.kind}：${item.text}${item.validFrom ? `（从 ${local(item.validFrom).slice(0, 10)}）` : ""}`)
      .join("\n");
    const intents = n.memory().intents.open()
      .map((intent) => `- ${intent.text}${intent.status === "armed" ? "（到时间了）" : intent.fireAt ? `（${local(intent.fireAt)}）` : intent.keywords.length ? `（他提起 ${intent.keywords.join("、")} 时）` : ""}`)
      .join("\n");
    const outreach = n.traces().recentOutreach(6);
    const pace = n.pace(now);
    const attention = n.attention().latest(now);
    const shelfCards = n.shelfCards(now).filter((card) => !isGoalCard(card)).slice(0, 12);
    const shelf = shelfCards.map((card) => {
      const when = card.event?.start ?? card.at;
      return `- [key ${card.key ?? "-"}] ${card.title}${card.detail ? `：${card.detail}` : ""}${when ? `，${local(when)}` : ""}${card.rank ? `，rank ${card.rank}` : ""}${card.layout ? `，卡面 ${card.layout.t}` : ""}${card.shelf === "tools" ? "（理好的资料）" : ""}${card.hubOnly ? "（你在后台写的）" : ""}${card.updatedAt ? `，${local(card.updatedAt)} 更新` : ""}${describeCardAttention(attention, card.key)}`;
    }).join("\n");
    const widget = describeWidget(attention, shelfCards.filter((card) => card.shelf !== "tools").flatMap((card) => (card.key ? [card.key] : [])));
    const goals = describeGoals(n.goals().active(), now, timezone, n.goals());
    const today = formatLocalISO(now, timezone).slice(0, 10);
    const health = n.health().isLinked() && n.health().hasData()
      ? [healthSnapshot(n.health(), now, timezone), describeHealth(n.health(), "overview", today, 7, now, timezone)].filter(Boolean).join("\n")
      : "";
    // 节假日和节气也算他身边的事：近期和后台计划排「放假前」「节后」的事时用得上。
    const surroundings = [describeSurroundings(n.surroundings(), now, timezone), n.daysNoteNow(now)].filter(Boolean).join("\n\n");
    const edition = describeEdition(n.editions().latest(), timezone);
    const feedback = this.threadFeedbacks(now, attention);
    const recent = c.feedLog.recent(40);
    const transcript = (recent.length ? n.transcriptSince(recent[0]!.seq - 1) : [])
      .map((line) => `${local(line.at)} ${line.role === "user" ? "他" : line.role === "sofy" ? "你" : "·"}：${line.text.replace(/\s+/g, " ").slice(0, 240)}`)
      .join("\n");
    return {
      now,
      timezone,
      trigger,
      ...(slot ? { slot } : {}),
      language: n.spoken(),
      rhythm: n.rhythm(now),
      inApp: n.inApp(),
      // 他让到点自己跑的技能也列上：计划不再另排一条一样的。
      reminders: [...reminders.map((reminder) => `- ${reminder.at.replace("T", " ")} ${reminder.text}`), ...n.skills().list().filter((skill) => skill.enabled && skill.schedule).map((skill) => `${skillLine(skill)}（他让你建的技能，到点会自己办，不用另排）`)].join("\n"),
      memories: [memories, guessedPreferenceLines(n.memory().items.list({ kinds: ["preference"], statuses: ["candidate"] })), goals].filter(Boolean).join("\n"),
      intents,
      threads: n.proactive().threads(),
      shelf,
      ...(widget ? { widget } : {}),
      ...(edition ? { edition } : {}),
      feedback,
      pending: n.proactive().pending(),
      recent: n.proactive().recent(8),
      outreach: outreach.map((entry) => `- ${local(entry.at)} ${entry.kind}${entry.repliedAt ? `，他 ${Math.round((Date.parse(entry.repliedAt) - Date.parse(entry.at)) / 60_000)} 分钟后回了` : now.getTime() - Date.parse(entry.at) > 6 * 3_600_000 ? "，他没回" : "，还没回"}`).join("\n"),
      dismissals: n.proactive().dismissals(14, now),
      sentToday: n.proactive().sentToday("push", now, timezone) + n.editions().pushedToday(now, timezone),
      cold: pace.learned !== undefined,
      pace: { pushPerDay: pace.pushPerDay, note: paceNote(pace) },
      health,
      ...(surroundings ? { surroundings } : {}),
      transcript,
    };
  }

  /** 每个线头给过他的卡后来怎样了：点开（点开后十分钟内说了话算接着聊）、划掉、小组件上看了很久或点过。 */
  threadFeedbacks(now: Date, attention: ReturnType<AttentionStore["latest"]>): Record<string, string> {
    const c = this.#context;
    const n = this.#neighbours;
    const opened = new Map<string, string[]>();
    for (const entry of n.proactive().opens(21, now)) opened.set(entry.key, [...(opened.get(entry.key) ?? []), entry.at]);
    const spoken = c.feedLog.recent(200).filter((item) => item.body.type === "user").map((item) => Date.parse(item.at));
    const chattedAfter = new Set([...opened].filter(([, ats]) => ats.some((at) => spoken.some((said) => said > Date.parse(at) && said - Date.parse(at) < 10 * 60_000))).map(([key]) => key));
    const dismissed = new Set(n.proactive().dismissals(21, now, 100).map((entry) => entry.key));
    const glanced = new Set((attention?.cards ?? []).filter((card) => card.taps > 0 || card.shownMinutes >= 60).map((card) => card.key));
    const done = n.proactive().recent(200);
    const reactions = { opened, chattedAfter, dismissed, glanced };
    return Object.fromEntries(n.proactive().threads().map((thread) => [thread.id, threadFeedback(thread, done, reactions)]).filter(([, text]) => text));
  }

  /** 上次想过以后，他说过话、手表来了新数据，或者已经很久没想了。 */
  changedSincePlan(now: Date): boolean {
    const c = this.#context;
    const n = this.#neighbours;
    const plannedAt = Date.parse(c.profile.get("planned_at") ?? "");
    const synced = n.health().status().lastSyncAt;
    return needsRethink(Number.isFinite(plannedAt) ? new Date(plannedAt) : undefined, now, { ...n.lastUserAt(), ...(synced ? { lastHealthAt: new Date(synced) } : {}) });
  }

  /** 不用重想，排在计划队列里直接做到点的（不和正在想的那一次抢）。 */
  enqueueExecute(): Promise<void> {
    const n = this.#neighbours;
    this.#queue = this.#queue.then(() => n.executeDue()).catch((error: unknown) => log.error("plan.execute_failed", { user: this.#context.userId }, error));
    return this.#queue;
  }

  /**
   * 他打开了 App：有等着当面说的话、或者上次想过已经好一阵了，上次想过以后又有变化，就按他此刻的样子（浅浅地）再想一遍
   * （想完主控台的卡当场更新，该说的话当场说）；没变化就直接说等着的那句；都没有的话照旧看看要不要先开口一句（maybeOpenWithLine）。
   */
  onOpen(wasQuiet: boolean) {
    const c = this.#context;
    const n = this.#neighbours;
    const now = this.#context.clock.now();
    // 安静了几天回来：按他此刻的样子好好想一遍（深想），主控台当场理好。
    if (wasQuiet) {
      void this.enqueuePlan("open", undefined, true);
      return;
    }
    const waiting = n.proactive().pending().some((item) => item.kind === "message" && item.channel === "open" && new Date(item.at) <= now);
    const plannedAt = Date.parse(c.profile.get("planned_at") ?? "");
    const stale = !Number.isFinite(plannedAt) || now.getTime() - plannedAt > PROACTIVE_RULES.replanOnOpenMs;
    const changed = this.changedSincePlan(now);
    // 从没想过（老用户第一次用上这一版），或者计划的规矩改过了：按记忆里的他好好想一遍（深想），近期按新规矩理好。
    if (!Number.isFinite(plannedAt) || c.profile.get("plan_version") !== String(PLAN_VERSION)) void this.enqueuePlan("open", undefined, true);
    // 他开着 App 时想，主控台要当场理好，所以全盘（浅浅地）想，不走只想一件事的心跳。
    // 这个时段的一期因为前两期他都没看，到点没编（tidyHub）：他来了，当场编（plan 里 editionDue 会编）。
    else if (((waiting || stale) && changed) || this.editionOwed(now)) void this.enqueuePlan("open");
    else if (waiting) void this.enqueueExecute();
    else n.maybeOpenWithLine();
  }

  /** 这个时段到点没编的一期还没补上。 */
  editionOwed(now: Date): boolean {
    const c = this.#context;
    const n = this.#neighbours;
    const current = editionId(formatLocalISO(now, c.timezone()).slice(0, 10), slotAt(now, c.timezone()));
    return c.profile.get("edition_skipped") === current && n.editions().latest()?.id !== current;
  }

  /**
   * 看出他对什么感兴趣（interests.ts）：一天一次，或者还一个兴趣都没有的时候。单独一步、专门的提示词，
   * 夹在计划里它总是漏掉。想完的兴趣是 interest 线头，系统按强弱和新旧去查。
   */
  async insight(now: Date, trigger: PlanTrigger) {
    const c = this.#context;
    const n = this.#neighbours;
    const threads = n.proactive().threads();
    const last = Date.parse(c.profile.get("insight_at") ?? "");
    const none = !threads.some((thread) => thread.kind === "interest");
    if (!none && Number.isFinite(last) && now.getTime() - last < INSIGHT_EVERY_MS) return;
    // 想兴趣也是 Sofy 主动花的钱：想完还要剩得下这一期才想（见 proactive-budget.ts）。一个兴趣都没有时它是这一期的底子，跟着这一期走。
    if (none ? !n.flagOn("proactive") : !(await c.budget.mayAct("insight", now))) return;
    const input = this.planInput(now, trigger, []);
    // 强弱由代码按反馈算：写给它看的是后验，它改的强弱只当下一次的先验。
    const posteriors = n.interestPosteriors(now);
    const interests = threads.filter((thread) => thread.kind === "interest")
      .map((thread) => {
        const posterior = posteriors.get(thread.id);
        return `- [${thread.id}] ${thread.title}，${posterior ? strengthOf(posterior) : thread.strength ?? 2}/5（${thread.origin === "said" ? "他说过" : "你看出来的"}${thread.why ? `：${thread.why}` : ""}），查：${thread.query ?? "-"}${input.feedback?.[thread.id] ?? "，还没给过他卡"}`;
      })
      .join("\n");
    const local = (iso: string) => formatLocalISO(new Date(iso), c.timezone()).replace("T", " ");
    const messages = insightMessages({
      nowText: formatLocalISO(now, c.timezone()).replace("T", " "),
      memories: input.memories,
      interests,
      dismissals: input.dismissals.map((entry) => `- ${local(entry.at)}「${entry.title}」`).join("\n"),
      transcript: input.transcript,
      ...(input.language ? { language: input.language } : {}),
    });
    try {
      // 想兴趣只提方向、写搜索词、看相关不相关，强弱交给代码：中等思考就够。
      const raw = await requestToolCall(c.env.SOFY_MODEL, c.env, { messages, tools: [INSIGHT_TOOL], effort: "medium", meter: c.llm.meter("insight") }, INSIGHT_TOOL.function.name);
      const result = parseInsight(raw, n.proactive().threads("all"));
      n.proactive().applyThreads(result.patches, this.#context.clock.now());
      c.profile.set("insight_at", this.#context.clock.now().toISOString());
      log.info("interest.insight", { user: c.userId, changed: result.patches.length, closed: result.patches.filter((patch) => patch.close).length, dropped: result.dropped.length });
    } catch (error) {
      if (!(error instanceof ModelRequestError || error instanceof ToolInputError)) throw error;
      log.warn("interest.insight_failed", { user: c.userId }, error);
    }
  }

  /**
   * 他不再感兴趣、或者早没动静的事由代码收掉，不再去查、不再写卡、计划不再带着它
   * - 看出来的兴趣反馈一直不好；
   * - 任何一件停推了一周他还没点开过、或者两周没动静（worth.ts 的 staleReason），他亲口说过的也算。
   * 兴趣记成划掉，想兴趣那一步看得到，同一个 id 也不会再加回来（parseInsight）；他再提起，会按新说的重新记上。
   */
  retireStale(posteriors: Map<string, Posterior>, now: Date) {
    const proactive = this.#neighbours.proactive();
    const { streaks, lastShown } = this.#neighbours.thingStanding(now);
    for (const thread of proactive.threads()) {
      const ignored = streaks.get(thread.id) ?? 0;
      const posterior = posteriors.get(thread.id);
      const note = thread.kind === "interest" && posterior && shouldRetire(posterior, thread.origin, ignored) ? "他对这类卡一直没兴趣，收掉了" : staleReason(thread, ignored, lastShown.get(thread.id), now);
      if (!note) continue;
      proactive.applyThreads([{ id: thread.id, close: true, note }], now);
      if (thread.kind === "interest") proactive.dismiss(`interest-${thread.id}`.slice(0, 40), `兴趣「${thread.title}」（${note}）`, now);
      log.info("thread.retired", { user: this.#context.userId, thread: thread.id, kind: thread.kind, ignored, ...(posterior ? { mean: Math.round(posterior.mean * 100) / 100, evidence: Math.round(posterior.evidence * 10) / 10 } : {}) });
    }
  }

  /** 编一期之前，替他留意的兴趣和话题隔了大半天没查的再查一次（见 threadsToRefresh）。 */
  async refreshTopics(now: Date) {
    const c = this.#context;
    const n = this.#neighbours;
    // 兴趣按后验的强弱排，不再按想兴趣那一步写的数。
    const posteriors = n.interestPosteriors(now);
    this.retireStale(posteriors, now);
    // 停推的事不再去查：查到了也不会给他卡。
    const { paused } = n.thingStanding(now);
    const threads = n.proactive().threads().filter((thread) => !paused.has(thread.id)).map((thread) => {
      const posterior = posteriors.get(thread.id);
      return posterior ? { ...thread, strength: strengthOf(posterior) } : thread;
    });
    for (const thread of threadsToRefresh(threads, now)) {
      const query = fetchQuery(thread, c.timezone(), now, c.text.lang());
      const lines = await n.backgroundSearch(query, now);
      const note = lines ? searchNote(query, lines) : undefined;
      n.proactive().markChecked(thread.id, note?.kept.length ? note.text : undefined, now);
    }
  }
}
