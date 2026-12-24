import { log } from "../../platform/log.ts";
import { localDay } from "@sofy/memory";
import { checkinHint } from "../goals/goal-practice.ts";
import { askedPreferenceId } from "../memory/learned.ts";
import { givenOf } from "../edition/given.ts";
import { worthPosting } from "../edition/worth.ts";
import { BACKGROUND_SEARCHES_PER_DAY } from "./rules.ts";
import { gateMessage, hasNewFindings, initiativeReason, quietCheckDue, quietDays, searchNote, threadsToFetch, fetchQuery, type AgendaItem } from "./proactive.ts";
import { isGoalCard } from "../shelf/shelf.ts";
import { formatLocalISO } from "../../platform/time.ts";
import { searchSummaries } from "../tools/web.ts";
import type { AgentContext } from "../kernel/context.ts";
import type { ProactiveNeighbours } from "./neighbours.ts";

type AgendaContext = Pick<AgentContext, "clock" | "env" | "timezone" | "text" | "profile" | "scheduler" | "feedLog" | "broadcast" | "budget" | "conversation" | "web">;

/**
 * 待办到点：计划写下的待办到时间就做（写卡、收卡、不打扰地查、主动说一句），
 * 替他盯着的事到点查一次，他打开 App 时当面说等着的那句，安静了几天要不要轻轻找他，他划掉卡、约好的练习到点。
 * 和计划排在同一条队里（planner.ts 的 enqueueExecute）。
 */
export class AgendaService {
  readonly #context: AgendaContext;
  readonly #neighbours: ProactiveNeighbours;

  constructor(context: AgendaContext, neighbours: ProactiveNeighbours) {
    this.#context = context;
    this.#neighbours = neighbours;
  }

  /** 定时任务到点时由 Agents SDK 调用：有待办到时间了，上次想过以后有变化就先（浅浅地）重想一遍再做，没变化就按想好的做。 */
  async agendaTick() {
    const c = this.#context;
    const n = this.#neighbours;
    const now = this.#context.clock.now();
    const due = n.proactive().pending().some((item) => new Date(item.at) <= now && (item.kind !== "message" || item.channel !== "open" || n.inApp()));
    // 替他盯着的事到了该有新消息的时候：先不打扰地查（executeDue 里做），查到了再想怎么告诉他。
    if (n.active(now) && threadsToFetch(n.proactive().threads(), now).length > 0) await n.enqueueExecute();
    // 到点就照想好的做，不再为它重想（心跳：他说过话、查到了东西，心跳那一步已经看过）。
    else if (due) await n.enqueueExecute();
    else await c.scheduler.replace("agendaTick", n.proactive().nextAlarm(this.#context.clock.now(), { watch: n.active(this.#context.clock.now()) }));
  }

  /** 做到点的待办（刚想过，按想好的做），再把闹钟拨到下一条。 */
  async executeDue() {
    const c = this.#context;
    const n = this.#neighbours;
    const now = this.#context.clock.now();
    await this.fetchWatchedThreads(now);
    for (const item of n.proactive().pending()) {
      if (new Date(item.at) > now) break;
      // 当面说的：他开着 App 才说，一次只说一件；过了时候就收掉。
      if (item.kind === "message" && item.channel === "open") {
        if (new Date(item.until) <= now) n.proactive().finish(item, "skipped", "他一直没打开", now);
        else if (n.inApp()) this.deliverOnOpen(item, now);
        continue;
      }
      try {
        await this.runAgendaItem(item, now);
      } catch (error) {
        log.error("agenda.item_failed", { kind: item.kind }, error);
        n.proactive().finish(item, "skipped", "出错了", now);
      }
    }
    await c.scheduler.replace("agendaTick", n.proactive().nextAlarm(this.#context.clock.now(), { watch: n.active(this.#context.clock.now()) }));
  }

  async runAgendaItem(item: AgendaItem, now: Date) {
    const c = this.#context;
    const n = this.#neighbours;
    if (new Date(item.until) <= now) {
      n.proactive().finish(item, "skipped", "过了时候", now);
      return;
    }
    switch (item.kind) {
      case "card": {
        // 熔断（运行时开关 cards，见 flags.ts）：后台写好的卡先不往主控台上放。
        if (!n.flagOn("cards")) {
          n.proactive().finish(item, "skipped", "后台排卡关着", now);
          return;
        }
        const planned = item.card!;
        // 出处的原文网址、打开的按钮只认查到过的（线头笔记、finds）：模型手边没有就会编一个。
        const card = n.keepCardLinks(planned, n.knownUrls());
        if (n.proactive().dismissedToday(card.key, now, c.timezone())) {
          n.proactive().finish(item, "skipped", "他今天划掉过这张", now);
          return;
        }
        // 这件事值不值得再占他今天的一个位子（edition/worth.ts）：一件事一天一张，连着没点的停推。
        const worth = worthPosting(n.thingStanding(now), item.thread, card.key);
        if (!worth.ok) {
          n.proactive().finish(item, "skipped", worth.reason ?? "不值得", now);
          log.info("proactive.card_held", { ...(item.thread ? { thread: item.thread } : {}), reason: worth.reason ?? "" });
          return;
        }
        const body = await n.cardBody(card, now);
        n.putCard({ ...body, shelf: body.shelf === "tools" ? "tools" : "now", hubOnly: true });
        n.proactive().finish(item, "done", `写了「${card.title}」`, now);
        // 计划写的卡讲过的文章、东西也记进给过他的账（given.ts），编下一期不再端上来。
        n.given().record(givenOf({ key: card.key, face: body.face }), now);
        n.prewriteCards([card.key]);
        return;
      }
      case "retire": {
        const card = n.shelfCards(now).find((candidate) => candidate.key === item.key);
        if (!card || isGoalCard(card)) {
          n.proactive().finish(item, "skipped", "主控台上没有这张", now);
          return;
        }
        n.putCard({ ...card, keepUntil: now.toISOString() });
        n.proactive().finish(item, "done", `收了「${card.title}」`, now);
        return;
      }
      case "prep": {
        // 他这几天没来，或者这件事他已经不在意了（线头收了）：不替他查。
        const thread = item.thread ? n.proactive().thread(item.thread) : undefined;
        if (!n.active(now) || thread?.status === "closed") {
          n.proactive().finish(item, "skipped", !n.active(now) ? "他这几天没来" : "这件事收了", now);
          return;
        }
        const lines = await this.backgroundSearch(item.query!, now);
        if (lines === null) {
          n.proactive().finish(item, "skipped", "查不了", now);
          return;
        }
        const note = searchNote(item.query!, lines);
        const news = hasNewFindings(thread, note.kept);
        if (item.thread) n.proactive().addNote(item.thread, note.kept.length ? note.text : `查了「${item.query}」，没查到`, now);
        n.proactive().finish(item, "done", lines.length ? `查到 ${lines.length} 条${news ? "" : "，都是查过的"}` : "没查到", now);
        // 他托付的事查到了新东西：过一分钟跳一次心跳（几条一起查完的并成一次），看要不要说、写卡还是不动。
        // Sofy 自己猜的兴趣查到的不跳，等下一跳或下一期。
        if (news && thread?.kind !== "interest") void n.schedulePlan("prep", 60_000);
        return;
      }
      case "message": {
        // 没开推送（也没有开着的电脑版）：推了他也看不到，这一句不说，也不为它调模型。
        if (!n.reachable()) {
          n.proactive().finish(item, "skipped", "他没开推送", now);
          return;
        }
        const gate = gateMessage(item, { now, timezone: c.timezone(), rhythm: n.rhythm(now), ...n.lastUserAt(), sentToday: n.pushedToday(now), pushPerDay: n.pace(now).pushPerDay });
        if (!gate.go) {
          if (gate.later) n.proactive().save({ ...item, at: gate.later.toISOString() });
          else n.proactive().finish(item, "skipped", gate.reason, now);
          log.info("proactive.message_held", { later: Boolean(gate.later), reasonChars: gate.reason.length });
          return;
        }
        // 今天 Sofy 主动的钱用完了：宁可少说一句。
        if (!(await c.budget.mayAct("speak", now))) {
          n.proactive().finish(item, "skipped", "今天主动的额度用完了", now);
          return;
        }
        this.speak(item, true, now);
        return;
      }
    }
  }

  /**
   * 替他盯着的事到了该有新消息的时候，按线头的 query 不打扰地查一次，放进笔记；他托付的事查到了新东西就排一跳心跳（prep），
   * 由模型决定说不说、怎么说；Sofy 自己猜的兴趣查到的等下一跳或下一期。他这几天没来就不查（见 QUIET_RULES）。
   */
  async fetchWatchedThreads(now: Date) {
    const c = this.#context;
    const n = this.#neighbours;
    if (!n.active(now)) return;
    let found = false;
    // 停推的事不查（worth.ts）：查到了也不会给他卡。
    const { paused } = n.thingStanding(now);
    for (const thread of threadsToFetch(n.proactive().threads().filter((thread) => !paused.has(thread.id)), now)) {
      const query = fetchQuery(thread, c.timezone(), now, c.text.lang());
      const lines = await this.backgroundSearch(query, now);
      // 查失败也记成查过了：不然闹钟马上又响、又查，绕成圈。下一次会有新消息时计划会把 nextAt 往后挪。
      if (lines === null) {
        n.proactive().markChecked(thread.id, undefined, now);
        continue;
      }
      const note = searchNote(query, lines);
      const news = hasNewFindings(thread, note.kept);
      n.proactive().markChecked(thread.id, note.kept.length ? note.text : undefined, now);
      if (news && thread.kind !== "interest") found = true;
      log.info("proactive.thread_fetched", { thread: thread.id, lines: lines.length, news: Boolean(news) });
    }
    if (found) void n.schedulePlan("prep", 60_000);
  }

  /**
   * 后台查一次资料：今天花到软上限、或者后台已经查够了次数就不查（返回 null，和查失败一样处理：记成查过了，不马上再查）。
   * 查了就记一笔，算进今天的花费。
   */
  async backgroundSearch(query: string, now: Date): Promise<string[] | null> {
    const c = this.#context;
    const n = this.#neighbours;
    if (c.budget.overSoftCap() || n.traces().countSearches("agenda") >= BACKGROUND_SEARCHES_PER_DAY) {
      log.warn("agenda.search_skipped", { reason: c.budget.overSoftCap() ? "over_soft_cap" : "daily_limit", limit: BACKGROUND_SEARCHES_PER_DAY, queryChars: query.length });
      return null;
    }
    if (!(await c.budget.mayAct("search", now))) return null;
    return searchSummaries(c.web("agenda"), query, now, c.timezone(), c.text.lang()).catch((error: unknown) => {
      log.error("proactive.search", {}, error);
      return null;
    });
  }

  /** 交给回话那一轮去说：话在完整的上下文里写，说出口算一次主动开口。 */
  speak(item: AgendaItem, push: boolean, now: Date) {
    const c = this.#context;
    const n = this.#neighbours;
    const thread = item.thread ? n.proactive().thread(item.thread) : undefined;
    n.proactive().finish(item, "done", "说了", now);
    const asked = askedPreferenceId(item.why);
    if (asked !== undefined) n.noteAsked(asked, now);
    c.conversation.initiate({ kind: "agenda", push, reason: initiativeReason(item, thread, c.timezone()) });
  }

  /** 他开着 App：当面说一句。正在回他的话就等下一次；今天当面说得够多了就不说。 */
  deliverOnOpen(item: AgendaItem, now: Date) {
    const c = this.#context;
    const n = this.#neighbours;
    if (n.replyBusy()) return;
    const gate = gateMessage(item, { now, timezone: c.timezone(), rhythm: n.rhythm(now), sentToday: n.proactive().sentToday("open", now, c.timezone()), pushPerDay: 0 });
    if (!gate.go) {
      n.proactive().finish(item, "skipped", gate.reason, now);
      return;
    }
    if (!n.budgetFits("speak", now)) {
      n.proactive().finish(item, "skipped", "今天主动的额度用完了", now);
      return;
    }
    this.speak(item, false, now);
  }

  /** 他出现了（打开 App 或说话）：记下时间，安静期里找过他几次清零。返回他是不是刚从安静里回来。 */
  markSeen(): boolean {
    const c = this.#context;
    const n = this.#neighbours;
    const now = this.#context.clock.now();
    const wasQuiet = c.feedLog.recent(60).some((item) => item.body.type === "user") && !n.active(now);
    c.profile.set("seen_at", now.toISOString());
    c.profile.set("quiet_checks", "0");
    return wasQuiet;
  }

  /** 他安静了几天，这天早上要不要想一次轻轻找他一句（按 QUIET_RULES 越来越稀，三周后停）。找不到他（没开推送）就不想。 */
  async maybeQuietCheck(now: Date) {
    const c = this.#context;
    const n = this.#neighbours;
    if (!n.reachable()) return;
    const done = Number(c.profile.get("quiet_checks") ?? 0) || 0;
    if (!quietCheckDue(quietDays(n.lastSeenAt(), now), n.rhythm(now).usualGapDays, done)) return;
    c.profile.set("quiet_checks", String(done + 1));
    await n.enqueuePlan("quiet");
  }

  /** 他左滑划掉一张卡：收起来，记一笔，计划那一步看得到。 */
  dismissCard(key: string) {
    const c = this.#context;
    const n = this.#neighbours;
    const now = this.#context.clock.now();
    // 他收起了一期的封面（开头那句）：记一笔，计划看得到他划掉过这句，下一期换个写法；
    // 这一期在他每台设备上都收起来。
    if (key.startsWith("edition-")) {
      const edition = n.editions().recent(now).find((entry) => `edition-${entry.id}` === key);
      if (!edition || edition.hidden) return;
      n.proactive().dismiss(key.slice(0, 40), `开头「${edition.lead}」`, now);
      n.editions().hide(edition.id);
      c.broadcast(n.editionsMessage());
      return;
    }
    const card = n.shelfCards(now).find((candidate) => candidate.key === key);
    if (!card || isGoalCard(card)) return;
    n.putCard({ ...card, keepUntil: now.toISOString() });
    n.proactive().dismiss(key, card.title, now);
    log.info("proactive.dismissed", { key });
  }

  /**
   * 他打开 App 时，Sofy 先说一句和今天有关的话，不让他对着空输入框。
   * 一天最多一次；隔了四个小时以上才说；手里得有话可说：在追的事，或者到点的意图。半夜不说。
   */
  maybeOpenWithLine() {
    const c = this.#context;
    const n = this.#neighbours;
    const now = this.#context.clock.now();
    const last = c.feedLog.recent(1)[0];
    if (!last || !c.feedLog.recent(40).some((item) => item.body.type === "user")) return;
    if (now.getTime() - new Date(last.at).getTime() < 4 * 3_600_000) return;
    const hour = Number(formatLocalISO(now, c.timezone()).slice(11, 13));
    if (hour < 7 || hour >= 23) return;
    const today = formatLocalISO(now, c.timezone()).slice(0, 10);
    if (c.profile.get("opened") === today) return;
    const goals = n.goals().active();
    const armed = n.memory().intents.open().filter((intent) => intent.status === "armed");
    if (goals.length === 0 && armed.length === 0) return;
    c.profile.set("opened", today);
    c.conversation.initiate({ kind: "open", push: false, reason: `他刚打开 App，隔了一阵没聊。你先开口，说一句和他今天有关的话：在追的事今天该做什么、离截止还有几天，或者到点该问的事。一两句，像朋友看到他上线顺口说的，说具体的事。需要他动手的，用 offer_choices 给「现在开始」这样的按钮。不寒暄，不说"好久不见"。` });
  }

  /**
   * 约好的下一次到了（track_goal 的 nextAt）。他手机上已经弹了一条本机通知，这里在对话里接上：
   * Sofy 主动说第一句，带他开始。方法名存在定时任务里，改名要兼容旧数据。
   */
  async checkin(payload: { goalId: string; at: string }) {
    const c = this.#context;
    const n = this.#neighbours;
    const goal = n.goals().get(payload.goalId);
    if (!goal || goal.status !== "active" || goal.nextAt !== payload.at) return;
    log.info("goals.check_in", { goal: goal.id });
    n.memory().intents.recordOutreach(this.#context.clock.now(), c.timezone());
    const today = localDay(this.#context.clock.now(), c.timezone());
    const hint = `${goal.who ? `这是${goal.who}的事，你找的是他（陪着${goal.who}的人）：说${goal.who}今天该做什么、他怎么陪；题出给${goal.who}做，他转达或者把手机递过去。` : ""}${checkinHint(goal.plan ?? [], n.goals().practice(goal.id, today), today)}`;
    // 他手机上已经弹了本机通知，不再发推送。
    c.conversation.initiate({ kind: "checkin", choices: [c.text.msg("choice.startNow"), c.text.msg("choice.later")], push: false, reason: `约好的时间到了：${goal.title}${goal.nextStep ? `，这次要做的是"${goal.nextStep}"` : ""}。${goal.nudge ? `他手机上刚弹了你的一句话："${goal.nudge}"。` : ""}你主动开口，一两句直接带他开始：给第一道题、第一个问题，或者说清这次五分钟做什么。${hint}再用 offer_choices 给「现在开始」「晚点」两个按钮。他说晚点，就用 track_goal 把下一次改到他说的时间，不催。练完用 log_practice 记一笔。` });
  }
}
