import type { Connection } from "agents";
import { intlLocale, type Lang } from "@sofy/i18n/lang";
import { localDay } from "@sofy/memory";
import type { EditGoalMessage } from "@sofy/protocol";
import { writeIntro, type Intro } from "../../domains/conversation/intro.ts";
import { addDays, hasWeek, mondayOf, settlePlan, weekBlocks, weekTitle } from "../../domains/goals/goal-practice.ts";
import { goalFromTemplate } from "../../domains/goals/goal-templates.ts";
import { goalCard, GOAL_FIELDS, type GoalField } from "../../domains/goals/goals.ts";
import { backgroundEmbedder } from "../../domains/memory/memory-adapters.ts";
import { editGoalByUser } from "../../domains/goals/tools.ts";
import { applyNaming, NAMING_TOOL, namingMessages, needsNaming, parseNaming, type ThingNaming } from "../../domains/proactive/thing-names.ts";
import { isThreadThing, THREAD_THING_PREFIX, threadFields } from "../../domains/proactive/threads.ts";
import { ModelRequestError, requestToolCall } from "../../platform/llm.ts";
import { ToolInputError } from "../../domains/tools/index.ts";
import { log } from "../../platform/log.ts";
import type { SofyWiring } from "./wiring.ts";

/**
 * 他在追的事这一头：凌晨结账、周一的小结、
 * 长期页上直接改、引导页选的那件事。规则都在 domains/goals。
 */
export class AgentGoals {
  constructor(private readonly wiring: SofyWiring) {}

  /**
   * 长期页上从线头来的事起名、分话题、去重（domains/proactive/thing-names.ts）：有新的线头、或者起名以后 title 改过才问一次模型，
   * 起好存在线头上，开着的 App 都换上新的列表。打开长期取列表时在后台跑，列表先照旧发。
   */
  async nameThings(force = false): Promise<{ ran: false; reason: string } | { ran: true; namings: ThingNaming[] }> {
    const { proactive, goals } = this.wiring.stores;
    const { profile } = this.wiring;
    const threads = proactive.threads().filter(isThreadThing);
    if (threads.length === 0) return { ran: false, reason: "没有要摆的线头" };
    if (!force && !needsNaming(threads, profile.spoken)) return { ran: false, reason: "都起过名，title 没变" };
    // 几台设备同时打开、刚起过还没写回：一分钟内只起一次（记在 profile 里，不在门面上留内存标志）。
    const started = Date.parse(profile.get("things_naming_at") ?? "");
    if (!force && Number.isFinite(started) && Date.now() - started < 60_000) return { ran: false, reason: "一分钟内刚起过" };
    profile.set("things_naming_at", new Date().toISOString());
    const tracked = this.wiring.tracked.message();
    const input = {
      threads,
      goals: goals.active().map((goal) => ({ id: goal.id, title: goal.title })),
      metrics: tracked.type === "tracked" ? tracked.metrics.map((metric) => ({ id: metric.id, title: metric.title })) : [],
      language: this.wiring.profile.spoken,
    };
    const env = this.wiring.host.env;
    try {
      const raw = await requestToolCall(env.SOFY_MODEL, env, { messages: namingMessages(input), tools: [NAMING_TOOL], noThinking: true, meter: this.wiring.meter.meter("insight") }, NAMING_TOOL.function.name);
      const namings = parseNaming(raw, input);
      for (const thread of applyNaming(threads, namings, input.language)) proactive.saveThread(thread);
      log.info("goals.things_named", { user: this.wiring.host.name, threads: threads.length, named: namings.length, merged: namings.filter((naming) => naming.sameAs).length });
      this.wiring.pages.broadcastGoals();
      return { ran: true, namings };
    } catch (error) {
      if (!(error instanceof ModelRequestError || error instanceof ToolInputError)) throw error;
      log.warn("goals.things_naming_failed", { user: this.wiring.host.name }, error);
      return { ran: false, reason: error instanceof ToolInputError ? "模型交回的格式不对" : "模型没调通" };
    }
  }

  /**
   * 凌晨整理在追的事：过了那天没做的计划记成没做成，卡跟着换；周一凌晨给上周有动静的事各写一张小结，
   * 放在近期，点「排这周」就是他让 Sofy 按上周的情况排这周。小结的数都是记下的，不调模型。
   */
  settle(now: Date): void {
    const { profile, shelf } = this.wiring;
    const goals = this.wiring.stores.goals;
    const today = localDay(now, profile.timezone);
    const monday = mondayOf(today);
    const weekly = today === monday && profile.get("goal-week") !== monday;
    for (const goal of goals.active()) {
      const plan = goal.plan ? settlePlan(goal.plan, today) : undefined;
      const settled = plan && plan !== goal.plan ? { ...goal, plan } : goal;
      if (settled !== goal) goals.put(settled);
      shelf.refresh(goalCard(settled, now, profile.timezone, profile.noteLocale, goals.practice(goal.id, today)));
      if (!weekly) continue;
      const review = goals.week(settled, addDays(monday, -7));
      if (!hasWeek(review)) continue;
      const blocks = weekBlocks(review, profile.noteLocale);
      shelf.put({
        type: "card",
        key: `week-${goal.id}`,
        title: weekTitle(goal.title, review, profile.textLang),
        ...(blocks.length ? { blocks } : {}),
        actions: [{ id: "plan", title: profile.msg("goal.week.plan"), style: "primary", do: "reply", value: profile.msg("goal.week.planSay", { goal: goal.title }) }],
        shelf: "now",
        rank: 2,
        hubOnly: true,
        at: now.toISOString(),
        keepUntil: new Date(now.getTime() + 3 * 86_400_000).toISOString(),
      });
      log.info("goals.week_review", { user: this.wiring.host.name, goal: goal.id, sessions: review.sessions.length });
    }
    if (weekly) profile.set("goal-week", monday);
  }

  /** 引导页的回答：直接记进记忆（经 POST /me/intro），用他 App 界面的语言。 */
  async saveIntro(intro: Intro, lang: Lang): Promise<void> {
    const now = new Date();
    writeIntro(this.wiring.mind, intro, now, lang);
    if (intro.goal) this.startIntroGoal(intro.goal, now, lang);
    await this.wiring.mind.refreshVectors(backgroundEmbedder(this.wiring.host.env));
  }

  /**
   * 引导页选的那件事：按模板记成在追的事，卡和今天第一步直接摆进对话，进首页就看得到。
   * 清空数据后重走引导、选了同一件的，不再记第二份。
   */
  private startIntroGoal(choice: NonNullable<Intro["goal"]>, now: Date, lang: Lang): void {
    const { profile } = this.wiring;
    const goals = this.wiring.stores.goals;
    const goal = goalFromTemplate(choice, crypto.randomUUID().slice(0, 8), now, profile.timezone, lang);
    if (goals.active().some((existing) => existing.title === goal.title)) return;
    goals.put(goal);
    // 用引导页交来的界面语言写卡，不用 profile.noteLocale：新号交引导时手机还没连上来报过 locale，那时它是英文，卡上的按钮成了「Start Now」。
    const locale = intlLocale(lang, profile.get("locale"));
    this.wiring.shelf.put(goalCard(goal, now, profile.timezone, locale, goals.practice(goal.id, localDay(now, profile.timezone))));
  }

  /**
   * 他在长期页改一件在追的事：和 Sofy 用 track_goal 走同一条路（定时、日历、卡片跟着变），不经过模型。
   * 改不了的（时间已经过去、格式不对）给发来的那台重发一次列表，页面换回原样。改好了广播新列表（goalsChanged）。
   */
  async editFromPage(connection: Connection, message: EditGoalMessage): Promise<void> {
    const now = new Date();
    const user = this.wiring.host.name;
    if (message.id.startsWith(THREAD_THING_PREFIX)) return this.editThreadThing(message, now);
    const turn = { acted: false, offeredChoices: false, invited: false, userSeq: 0 };
    const clear = GOAL_FIELDS.filter((field): field is GoalField => field !== "title" && message[field] === "");
    const given = (field: GoalField) => (message[field] ? { [field]: message[field] } : {});
    try {
      const goal = await editGoalByUser(
        { id: message.id, ...given("title"), ...given("deadline"), ...given("rhythm"), ...given("nextStep"), ...given("nextAt"), clear, ...(message.action === "update" ? {} : { done: true }) },
        { host: this.wiring.toolHost, turn, now },
      );
      if (message.action === "remove") {
        this.wiring.stores.goals.delete(goal.id);
        this.wiring.pages.broadcastGoals();
      }
      log.info("goals.edited", { user, action: message.action, fields: clear.length });
    } catch (error) {
      if (!(error instanceof ToolInputError)) throw error;
      // 原因是给模型看的话，不发给他：App 发之前自己挡住过去的时间；这里只把页面换回改之前的样子。
      log.info("goals.edit_refused", { user, action: message.action });
      this.wiring.host.send(connection, this.wiring.pages.goalsMessage());
    }
  }

  /**
   * 长期页上从线头来的事（threadThings）：改名改线头的标题；截止、节奏、下一步记在线头的 mine 上，约好的下一次写进 nextAt
   * （Sofy 照它安排，计划那一步在那个钟点过去以前不改，以前这几格线头不存，详情页就不给补）。
   * 结束、删掉都是把线头收掉（Sofy 不再替他盯、不再按它找东西）。格式不对、钟点已经过去就不存，发来的那台换回原样。
   */
  private editThreadThing(message: EditGoalMessage, now: Date): void {
    const { proactive } = this.wiring.stores;
    const thread = proactive.thread(message.id.slice(THREAD_THING_PREFIX.length));
    if (thread) {
      if (message.action === "update") {
        const mine = threadFields(thread, message, now, this.wiring.profile.timezone);
        if (mine === null) {
          log.info("goals.thread_edit_refused", { user: this.wiring.host.name });
        } else {
          proactive.saveThread({ ...thread, ...mine, updatedAt: now.toISOString() });
          if (message.title) proactive.applyThreads([{ id: thread.id, title: message.title }], now);
        }
      } else {
        proactive.applyThreads([{ id: thread.id, close: true }], now);
        // 他亲口说的兴趣收掉了：和记忆页「不感兴趣了」一样记成划掉，下次想兴趣时不再加回来。
        if (thread.kind === "interest") proactive.dismiss(`interest-${thread.id}`.slice(0, 40), `兴趣「${thread.title}」（他在长期里收掉了）`, now);
      }
      log.info("goals.thread_edited", { user: this.wiring.host.name, action: message.action, kind: thread.kind });
    }
    this.wiring.pages.broadcastGoals();
  }
}

