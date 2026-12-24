import { currentSnapshot, renderPortrait } from "@sofy/memory";
import type { FeedItem, ServerMessage } from "@sofy/protocol";
import type { AttentionReport } from "../proactive/attention.ts";
import { balanceEdition } from "../shelf/cards/arrange.ts";
import { composeCard, composeStats, type ComposedLayout } from "../shelf/cards/compose.ts";
import { balanceEnvelopes } from "../shelf/cards/envelope.ts";
import { clippedFields, parseFace } from "../shelf/cards/info.ts";
import { type Edition, type EditionDraft, editionId, editionSkip, type EditionSlot, type EditionStore, type EditionThread, settleEdition } from "./edition.ts";
import { type Candidate, editionCandidates, editionDraft, foundCandidate, foundKey, foundSince, parsePick, PICK_TOOL, PICK_TOOL_NAME, pickMessages, WRITE_CARD_TOOL_NAME, writeCardMessages } from "./edition-pipeline.ts";
import { urlsIn } from "./finds.ts";
import { bareDays, citedRefs, type LedgerRef, refsChanged, scopeProblems, ownNumberProblems, unledgered, wrongCategories } from "./ledger-refs.ts";
import type { LedgerEntry } from "../health/tracked.ts";
import { cardUrls, GivenStore, givenOf, givenValue } from "./given.ts";
import { interestEvents, interestPosterior, type KeyedReactions, type Posterior, sampleInterest } from "./interest-score.ts";
import { ignoredStreak, lastShownByThing, paused, postedToday, shownByThing, type ThingStanding, WORTH_RULES } from "./worth.ts";
import { ModelRequestError, requestToolCall, type Meter, type ToolDefinition } from "../../platform/llm.ts";
import { log } from "../../platform/log.ts";
import { EDITION_OFFPEAK, offPeakStart } from "../../platform/offpeak.ts";
import type { EffectivePace } from "../pace/pace.ts";
import { type AgendaItem, inQuietHours, nextTidy, type PlanTrigger, PROACTIVE_RULES, type Rhythm, slotTime, type Thread } from "../proactive/proactive.ts";
import { type Card, isGoalCard } from "../shelf/shelf.ts";
import type { TemplateOptions } from "../shelf/templater.ts";
import { formatLocalISO, zonedLocalToDate } from "../../platform/time.ts";
import { ToolInputError } from "../tools/kit.ts";
import type { AgentContext } from "../kernel/context.ts";

type EditionContext = Pick<AgentContext, "userId" | "env" | "sql" | "clock" | "timezone" | "feedLog" | "broadcast" | "push" | "scheduler" | "profile" | "llm">;

/** 讲过的东西几天内再出现算「这几天讲过」（given.ts 的 entity 留 30 天，这里只看一周）。 */
const TOLD_DAYS = 7;

/** 找一期里每件的线头时往回看多少条做过的待办（做过的只留两百条，见 ProactiveStore.replacePending）。 */
const CARD_THREAD_LOOKBACK = 200;

/** 编期这边要从别的领域拿的（计划、主控台、作息、他在不在，还没搬出去的由 SofyAgent 给）。 */
/** 账变了以后等多久再对账：一阵子记好几笔、手表连着推，合成一次。 */
const LEDGER_SYNC_DELAY_MS = 10 * 60_000;
/** 一次对账最多重写几张（每张一次写卡加套模板）。 */
const MAX_LEDGER_REWRITES = 3;

/** 卡面上写给他看的那部分（不算找图的单子、取到的图、套好的模板和经过）。 */
function citableFace(face: unknown): Record<string, unknown> {
  if (!face || typeof face !== "object") return {};
  const { finds: _finds, assets: _assets, playable: _playable, template: _template, templateTrail: _trail, ledgerRefs: _refs, ...content } = face as Record<string, unknown>;
  return content;
}

function ledgerRefsOf(card: Card): LedgerRef[] {
  const refs = (card.face as { ledgerRefs?: unknown } | undefined)?.ledgerRefs;
  return Array.isArray(refs) ? (refs as LedgerRef[]) : [];
}

export interface EditionNeighbours {
  /** 一期一期的账（edition.ts）：还在 base 层造，主动那一层整个搬完以后归这里。 */
  store(): EditionStore;
  /** 发给 App 的近期（一期加上他的兴趣）。 */
  editionsMessage(): ServerMessage;
  shelfCards(now: Date): Card[];
  putCard(card: Card): void;
  /** 按 key 找卡，过期的、不在主控台的都算（ShelfService.byKey）。 */
  cardByKey(key: string): Card | undefined;
  /** 原地换一张发过的卡的内容，摆放和收起时间不变（ShelfService.rewrite）。 */
  rewriteCard(card: Card): boolean;
  /** 计划那边的线头、做过的待办、他点开过和划掉过的卡。 */
  threads(): Thread[];
  thread(id: string): Thread | undefined;
  recentAgenda(limit: number): AgendaItem[];
  opens(days: number, now: Date): { key: string; at: string }[];
  dismissals(days: number, now: Date, limit?: number): { key: string; at: string; title: string }[];
  /** 编一期写的卡：算告诉过他了（计划那一步不再为这件事要一张卡）。 */
  told(item: AgendaItem, note: string, now: Date): void;
  /** 小组件、卡片的关注（attention.ts）。 */
  attention(now: Date): AttentionReport | undefined;
  /** 这个时刻以后他每次打开 App 的时刻。 */
  opensSince(since: Date): Date[];
  rhythm(now: Date): Rhythm;
  pace(now: Date): EffectivePace;
  pushedToday(now: Date): number;
  lastUserAt(): Date | undefined;
  inApp(): boolean;
  reachable(): boolean;
  active(now: Date): boolean;
  /** 他是谁：回话今天冻结的那份画像。 */
  memory(): Parameters<typeof currentSnapshot>[0];
  /** 最近十来句对话，给挑的那一步看。 */
  recentTranscript(): string;
  /** 他自己的数账上每一块（TrackedService.ledgerEntries）：写卡时给模型看那几行，卡引用了哪几块按它记、按它比。 */
  ledgerEntries(): LedgerEntry[];
  /** 他和 Sofy 都知道的网址（卡上的链接只认这些）。 */
  knownUrls(): string[];
  /** 他说话的语言。 */
  spoken(): Parameters<typeof pickMessages>[0]["language"];
  /** 写一张找来的东西的卡要的工具（字段照 show_card），和把模型交的卡变成能放上主控台的样子。 */
  writeCardTool: ToolDefinition;
  materialize(raw: Record<string, unknown>, key: string, candidate: Candidate, now: Date): Promise<{ card: NonNullable<AgendaItem["card"]>; body: Card }>;
  /** 照模板填一张卡（shelf/templater.ts）：编一期写的卡交上 write_card 挑的模板。 */
  template(card: Card, now: Date, options: TemplateOptions): Promise<Card>;
  /** 主控台上这几张卡补套模板。 */
  refillCards(cards: Card[], force: boolean): Promise<{ tried: number; templated: number }>;
  /** 计划那一步：理主控台（tidy）、只跳一次心跳（beat）。 */
  plan(trigger: PlanTrigger, slot: EditionSlot, deep: boolean, beat: boolean): Promise<void>;
  /** 他安静了几天：早上那一次换成想想要不要轻轻找他一句。 */
  quietCheck(now: Date): Promise<void>;
  /** 一期定下来以后，提前写几篇报告（domains/reports）。 */
  prewrite(edition: Edition, now: Date): void;
}

/**
 * 近期一期：早晚各编一期（edition-pipeline.ts：代码出候选、模型挑一次、
 * 每张卡并行写、代码排），等这一轮的卡写完再定下来、整期排卡面、到他平时的钟点推开头；什么时候理主控台（躲开 DeepSeek 的高峰）；
 * 他对每件事的兴趣后验（interest-score.ts），和给过他的账（given.ts）。
 */

export class EditionService {
  readonly #context: EditionContext;
  readonly #neighbours: EditionNeighbours;
  #given?: GivenStore;
  /** 这一次想好、等卡写完再定下来的一期（见 publish）。 */
  #draft?: { draft: EditionDraft; slot: EditionSlot };

  constructor(context: EditionContext, neighbours: EditionNeighbours) {
    this.#context = context;
    this.#neighbours = neighbours;
  }

  get store(): EditionStore {
    return this.#neighbours.store();
  }

  /** 已经给过他的账（given.ts）。 */
  get given(): GivenStore {
    this.#given ??= new GivenStore(this.#context.sql);
    return this.#given;
  }

  /**
   * 一期里每件来自哪条线头（App 按兴趣分组用）：写这张卡的那条待办记着线头，计划写的卡、编一期写的卡都是。
   * 同一张卡写过几次的认最近那次；线头已经没了、对话里给的卡就没有。
   */
  #cardThreads(): (key: string) => EditionThread | undefined {
    const threadOfCard = new Map<string, string>();
    for (const item of this.#neighbours.recentAgenda(CARD_THREAD_LOOKBACK)) {
      const key = item.card?.key;
      if (key && item.thread && !threadOfCard.has(key)) threadOfCard.set(key, item.thread);
    }
    return (key) => {
      const id = threadOfCard.get(key);
      const thread = id ? this.#neighbours.thread(id) : undefined;
      return thread ? { id: thread.id, name: thread.title } : undefined;
    };
  }

  /** 计划那一步交了一期：等卡写完再定下来。 */
  setDraft(draft: EditionDraft, slot: EditionSlot): void {
    this.#draft = { draft, slot };
  }

  /**
   * 计划交了一期、卡也写好了：按顺序对上主控台的卡定下来，发给开着的 App；早晚那一期再把开头推给他
   * （没开推送、睡着、正在聊、今天找够了就不推，App 里照样有）。
   */
  async publish(options: { quiet?: boolean } = {}): Promise<void> {
    const pending = this.#draft;
    this.#draft = undefined;
    if (!pending) return;
    const now = this.#context.clock.now();
    const timezone = this.#context.timezone();
    const edition = settleEdition(pending.draft, this.#neighbours.shelfCards(now).filter((card) => card.shelf === "now" && !isGoalCard(card)), { now, timezone, slot: pending.slot, threadOf: this.#cardThreads() });
    if (!edition) return;
    const previous = this.store.recent(now, 1).find((entry) => entry.id === edition.id);
    this.store.publish({ ...edition, ...(previous?.pushed ? { pushed: true } : {}), ...(previous?.hidden ? { hidden: true } : {}) });
    this.#context.broadcast(this.#neighbours.editionsMessage());
    log.info("edition.published", { user: this.#context.userId, edition: edition.id, items: edition.items.length, hasLead: Boolean(edition.lead) });
    // 这一期里没走模板的卡（到点的事、计划写的）先补套模板再排（templateShelf）。
    await this.templateShelf(now, edition.items.map((item) => item.key)).catch((error: unknown) => log.error("edition.retemplate_failed", { user: this.#context.userId }, error));
    this.compose(edition, this.#context.clock.now());
    // 一期定下来就把卡的报告提前写好（他看的时候点开就是现成的），编期本来就躲开了高峰。
    this.#neighbours.prewrite(edition, now);
    // 同一期重编（他先打开、到点又编一次）不再推；他开着 App 就在看，也不推。
    // quiet：管理口手动重编的一期（验收新流程用），只写不推。
    if (options.quiet || previous?.pushed || this.#neighbours.inApp() || !edition.lead || !this.#neighbours.reachable()) return;
    // 为了躲 DeepSeek 的高峰提前编好的：推送等到他平时的钟点（理主控台本来的时间）再发。
    const due = zonedLocalToDate(`${edition.day}T${slotTime(this.#neighbours.rhythm(now), edition.day, edition.slot)}`, timezone);
    if (due && due.getTime() - now.getTime() > 2 * 60_000) {
      await this.#context.scheduler.replace("pushEdition", due, { id: edition.id });
      return;
    }
    await this.pushLead(edition, now);
  }

  /**
   * 一期定下来以后整期一起排卡面：每张卡按写卡时交的内容排（cards/compose.ts），
   * 再按整页平衡一遍（头一张最响、实心色不挨着、小方卡成对），记在卡上。只有代码，不调模型。
   */
  compose(edition: Edition, now: Date): void {
    const shelf = this.#neighbours.shelfCards(now);
    const cards = edition.items.flatMap((item) => shelf.find((card) => card.key === item.key) ?? []);
    if (cards.length === 0) return;
    const layouts = balanceEnvelopes(balanceEdition(cards.map((card) => composeCard(card, this.#context.timezone()))));
    const kept = layouts.filter((layout, index) => layout && this.attachLayout(cards[index]!, layout, now)).length;
    // 每种样子用了几次、有素材却只出了字的有几张：上线后看是规则太松还是素材没取到（Workers Logs 按字段统计）。
    const stats = cards.map((card, index) => composeStats(card, layouts[index]));
    const textForms = new Set(["2.1.1", "2.1.2", "2.1.4", "2.2.1", "2.3.1", "blocks"]);
    log.info("edition.composed", {
      user: this.#context.userId,
      edition: edition.id,
      kept,
      cards: cards.length,
      forms: stats.map((stat) => stat.form),
      withMedia: stats.filter((stat) => stat.image || stat.cover).length,
      withPlace: stats.filter((stat) => stat.place).length,
      withPlayable: stats.filter((stat) => stat.playable).length,
      textDespiteMedia: stats.filter((stat, index) => (stat.image || stat.cover || stat.playable) && textForms.has(stat.form) && layouts[index]?.background !== "photo").length,
    });
  }

  /**
   * 今天页上还没套模板的卡（新流程以前写的、套的时候出错的）补套一次（shelf/templater.ts）。force 连套过的也重套（验收用）。
   * 新写的卡放上去时已经在后台套了（ShelfService.place → CardTemplater.schedule），这里只是补救。
   */
  async templateShelf(now: Date, keys?: string[], force = false): Promise<{ tried: number; templated: number }> {
    // 一次最多套八张：先套这一期里的（今天页上排着的），再按新近排。
    const shown = new Set(this.store.latest()?.items.map((item) => item.key) ?? []);
    const cards = this.#neighbours
      .shelfCards(now)
      .filter((card) => card.shelf === "now" && (!keys || (card.key && keys.includes(card.key))))
      .sort((a, b) => Number(shown.has(b.key ?? "")) - Number(shown.has(a.key ?? "")) || (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
    const result = await this.#neighbours.refillCards(cards, force);
    // 一张张套完整期再排一遍（头一张最响、同色不挨着、一屏一处红）：不然重套出来的两张蓝卡会上下挨着。
    // 发一期时（publish）后面自己会排，这里只管单独补套。
    const latest = this.store.latest();
    if (!keys && latest) this.compose(latest, this.#context.clock.now());
    return result;
  }

  /** 排好的记在卡上：原地改，不动 updatedAt（App 拿 compose.at 和它比，卡后来又改过就是过期的）。 */
  attachLayout(card: Card, layout: ComposedLayout, now: Date): boolean {
    const feed = this.#context.feedLog;
    const item = feed.recent(500).reverse().find((entry) => entry.body.type === "card" && entry.body.key === card.key);
    if (!item || item.body.type !== "card") return false;
    const updated: FeedItem = { ...item, body: { ...item.body, compose: { layout, at: now.toISOString() } } };
    feed.update(updated);
    this.#context.broadcast({ type: "item", item: updated });
    return true;
  }

  /** 定时任务到点（pushEdition）：提前编好的一期，到他平时的钟点推开头。这中间他打开过 App、看过、收起了就不推。 */
  async pushDue(payload: { id: string }): Promise<void> {
    const now = this.#context.clock.now();
    const edition = this.store.recent(now, 1).find((entry) => entry.id === payload.id);
    if (!edition || edition.pushed || edition.hidden || edition.seen || this.#neighbours.inApp() || !this.#neighbours.reachable()) return;
    if (this.#neighbours.opensSince(new Date(edition.publishedAt)).length > 0) return;
    await this.pushLead(edition, now);
  }

  /** 把一期的开头推给他：睡着、今天找够了、正在聊就不推。 */
  async pushLead(edition: Edition, now: Date): Promise<void> {
    const rhythm = this.#neighbours.rhythm(now);
    const sent = this.#neighbours.pushedToday(now);
    if (inQuietHours(now, rhythm, this.#context.timezone()) || sent >= this.#neighbours.pace(now).pushPerDay) return;
    const last = this.#neighbours.lastUserAt();
    if (last && now.getTime() - last.getTime() < PROACTIVE_RULES.chattingMs) return;
    try {
      // 苹果退回了（设备令牌过期、换了包）就不算推过：今天的推送次数不占，下一期还会再推。
      const delivered = await this.#context.push(edition.lead, { open: "now" });
      log.info("edition.pushed", { user: this.#context.userId, edition: edition.id, delivered });
      // 不记成一次主动开口：日报不用回，没回不说明他嫌烦，不拿它学推送次数（pace.ts）。
      if (delivered) this.store.markPushed(edition.id);
    } catch (error) {
      log.warn("edition.push_failed", { user: this.#context.userId, edition: edition.id }, error);
    }
  }

  /** 每张后台写过的卡后来的反应，带时刻（interest-score.ts 用）：点开、点开后接着聊、划掉、小组件上看过。 */
  keyedReactions(now: Date): KeyedReactions {
    const opened = new Map<string, string[]>();
    for (const entry of this.#neighbours.opens(28, now)) opened.set(entry.key, [...(opened.get(entry.key) ?? []), entry.at]);
    const spoken = this.#context.feedLog.recent(200).filter((item) => item.body.type === "user").map((item) => Date.parse(item.at));
    const chattedAfter = new Set([...opened].filter(([, ats]) => ats.some((at) => spoken.some((said) => said > Date.parse(at) && said - Date.parse(at) < 10 * 60_000))).map(([key]) => key));
    const dismissed = new Map(this.#neighbours.dismissals(28, now, 200).map((entry) => [entry.key, entry.at] as const));
    // 小组件上只算点过的：挂在桌面上不等于喜欢（以前挂满一小时就算，没人看的方向反而被加强了）。
    const glanced = new Set((this.#neighbours.attention(now)?.cards ?? []).filter((card) => card.taps > 0).map((card) => card.key));
    return { opened, chattedAfter, dismissed, glanced };
  }

  /** 每个兴趣现在的后验：想兴趣那一步给的强弱当先验，加上它的卡后来的反应。 */
  interestPosteriors(now: Date): Map<string, Posterior> {
    return this.threadPosteriors(now, this.#neighbours.threads().filter((thread) => thread.kind === "interest"), (thread) => ({ strength: thread.strength ?? 2, ...(thread.origin ? { origin: thread.origin } : {}) }));
  }

  /** 这几件事各自的后验：先验由 prior 给，加上它们后台写过的卡后来的反应（interest-score.ts）。 */
  threadPosteriors(now: Date, threads: Thread[], prior: (thread: Thread) => { strength: number; origin?: "said" | "seen" }): Map<string, Posterior> {
    const reactions = this.keyedReactions(now);
    const done = this.#neighbours.recentAgenda(200).filter((item) => item.kind === "card" && item.status === "done" && item.card && item.thread);
    const appOpens = this.#neighbours.opensSince(new Date(now.getTime() - 28 * 86_400_000));
    const out = new Map<string, Posterior>();
    for (const thread of threads) {
      const shown = done.filter((item) => item.thread === thread.id).map((item) => ({ key: item.card!.key, at: item.doneAt ?? item.at }));
      const { strength, origin } = prior(thread);
      out.set(thread.id, interestPosterior(interestEvents(shown, reactions, appOpens), now, strength, origin));
    }
    return out;
  }

  /**
   * 每件事现在的分量（worth.ts）：哪些连着没点、停推了，哪些今天已经给过卡。编一期出候选、计划写的卡放上去之前都看它。
   */
  standing(now: Date): ThingStanding & { streaks: Map<string, number>; lastShown: Map<string, string> } {
    const shown = shownByThing(this.#neighbours.recentAgenda(200));
    const reactions = this.keyedReactions(now);
    const appOpens = this.#neighbours.opensSince(new Date(now.getTime() - WORTH_RULES.lookbackDays * 86_400_000));
    const streaks = new Map<string, number>();
    const stopped = new Set<string>();
    for (const thread of this.#neighbours.threads()) {
      const streak = ignoredStreak(shown.get(thread.id) ?? [], reactions, appOpens, now);
      streaks.set(thread.id, streak);
      if (paused(thread, streak)) stopped.add(thread.id);
    }
    return { paused: stopped, postedToday: postedToday(shown, now, this.#context.timezone()), streaks, lastShown: lastShownByThing(shown) };
  }

  /**
   * 一张后台写的卡他会点开的估计：它那件事的后验均值。兴趣按想兴趣那一步给的强弱当先验；他托付的事（盯着的、等结果的……）
   * 是他自己要的，先验按他说过的、至少 4/5；不属于哪件事的卡按一半。
   */
  openChance(now: Date): (key: string) => number {
    const threads = this.#neighbours.threads();
    const posteriors = this.threadPosteriors(now, threads, (thread) =>
      thread.kind === "interest" ? { strength: thread.strength ?? 2, ...(thread.origin ? { origin: thread.origin } : {}) } : { strength: Math.max(thread.strength ?? 4, 4), origin: "said" },
    );
    const threadOf = new Map(this.#neighbours.recentAgenda(200).flatMap((item) => (item.kind === "card" && item.card?.key && item.thread ? [[item.card.key, item.thread] as const] : [])));
    return (key) => {
      const thread = threadOf.get(key);
      return (thread ? posteriors.get(thread)?.mean : undefined) ?? 0.5;
    };
  }

  /**
   * 编一期：
   * 1. 代码出候选：主控台上今明两天的事、替他留意的事一天半里查到的每一条（给过的、主控台上已经有的不要，按分量和新旧排，留一个探索位）；
   * 2. 模型挑（中等思考，一次）：放哪几件、什么顺序、开头那句、每件的角度；
   * 3. 挑中的找来的东西每张卡并行单独写（低思考），卡上一定带原文的图；
   * 4. 代码排：最上面是在追的事今天那一步，然后按挑的顺序。一期等这一轮的待办做完再定（publish）。
   */
  async build(slot: EditionSlot, now: Date): Promise<void> {
    const { env, userId } = this.#context;
    const started = Date.now();
    const timezone = this.#context.timezone();
    const posteriors = this.interestPosteriors(now);
    const shelf = this.#neighbours.shelfCards(now);
    const goals = shelf.filter((card) => isGoalCard(card) && card.key);
    const soon = now.getTime() + 36 * 3_600_000;
    const due = shelf.filter((card) => !isGoalCard(card) && card.key && card.shelf === "now" && !card.hubOnly && (card.event ? Date.parse(card.event.start) <= soon : card.at ? Date.parse(card.at) <= soon && Date.parse(card.at) >= now.getTime() - 3_600_000 : false));
    const threads = this.#neighbours.threads();
    const urls = threads.flatMap((thread) => thread.notes.flatMap((note) => urlsIn(note.text)));
    const standing = this.standing(now);
    const candidates = editionCandidates({
      threads,
      standing,
      since: new Date(now.getTime() - 36 * 3_600_000),
      now,
      interest: (thread) => posteriors.get(thread.id)?.mean ?? 0.35,
      sample: (thread) => sampleInterest(posteriors.get(thread.id) ?? interestPosterior({ silent: [], opened: [], chattedAfter: [], dismissed: [], glanced: [] }, now, thread.strength ?? 2, thread.origin)),
      // 给过的：账上的，加上主控台上摆着的卡讲过的（有账以前写的卡也算）。
      givenUrls: new Set([...this.given.given("url", urls, now), ...shelf.flatMap(cardUrls)]),
      givenEntities: this.given.recent("entity", TOLD_DAYS, now),
      shelfTitles: shelf.map((card) => card.title),
      due: due.map((card) => ({ key: card.key!, title: card.title, ...(card.detail ? { detail: card.detail } : {}), ...(card.at ? { at: card.at } : {}) })),
      normalizeUrl: (url) => givenValue("url", url),
    });
    if (candidates.length === 0 && goals.length === 0) {
      log.info("edition.empty", { user: userId, slot });
      return;
    }
    // 他是谁：回话今天冻结的那份画像（没有就现拼一份，不存快照）。
    const memory = this.#neighbours.memory();
    const aboutHim = (currentSnapshot(memory) ?? renderPortrait(memory, now, timezone)).text;
    const local = (iso: string) => formatLocalISO(new Date(iso), timezone).replace("T", " ");
    const transcript = this.#neighbours.recentTranscript();
    const latest = this.store.latest();
    const dismissed = this.#neighbours.dismissals(7, now).map((entry) => `- 划掉过「${entry.title}」`).join("\n");
    const previous = [latest ? `上一期（${local(latest.publishedAt).slice(5)}）：${latest.items.map((item) => item.title).join("、")}` : "", dismissed].filter(Boolean).join("\n");
    const nowText = local(now.toISOString());
    // 挑一次、每张卡各写一次，都算编这一期（edition，Sofy 主动的钱），记成一件事：估下一期要多少钱时按整期算。
    const edition = this.#context.llm.jobMeter("edition");
    try {
      const raw = await requestToolCall(env.SOFY_MODEL, env, { messages: pickMessages({ aboutHim, transcript, goals: goals.map((card) => card.title), previous, candidates, nowText, slot, language: this.#neighbours.spoken() }), tools: [PICK_TOOL], effort: "low", meter: edition.meter }, PICK_TOOL_NAME);
      const pick = parsePick(raw, candidates);
      const picked = Date.now();
      // 同一期的几张卡不用同一张图（template/slots.ts）。
      const used = new Set<string>();
      // 挑中的找来的东西：每张卡并行单独写。写坏一张只丢那一张。
      const written = await Promise.all(pick.picks.map(async ({ candidate, angle }) => {
        if (candidate.kind === "due") return { key: candidate.key!, found: false };
        try {
          return { key: await this.writeFoundCard(candidate, angle, nowText, now, edition.meter, used), found: true };
        } catch (error) {
          if (!(error instanceof ModelRequestError || error instanceof ToolInputError || error instanceof SyntaxError)) throw error;
          log.warn("edition.card_failed", { user: userId, candidate: candidate.id, ...(candidate.thread ? { thread: candidate.thread } : {}) }, error);
          return undefined;
        }
      }));
      const entries = written.filter((entry): entry is { key: string; found: boolean } => entry !== undefined);
      this.#draft = { draft: editionDraft(pick.lead, entries), slot };
      log.info("edition.built", { user: userId, slot, paused: standing.paused.size, postedToday: standing.postedToday.size, candidates: candidates.length, explore: candidates.filter((candidate) => candidate.explore).length, told: candidates.filter((candidate) => candidate.told).length, picked: pick.picks.length, written: entries.filter((entry) => entry.found).length, pickMs: picked - started, writeMs: Date.now() - picked });
    } finally {
      edition.finish();
    }
  }

  /**
   * 照原文把一张找来的东西的卡重写一次（管理口验收用：写卡的规矩改了，不等下一期）。按 key 在各个线头查到过的条目里找回那一条原文，
   * 和编一期时一样写、套模板、原地换掉。找不到这一条（不是找来的卡、线头里的记录已经清掉）是 undefined。
   */
  async rewriteFoundCard(key: string, now: Date): Promise<{ key: string; title: string } | undefined> {
    const previous = this.#neighbours.cardByKey(key);
    const candidate = this.#neighbours.threads().flatMap((thread) => foundSince(thread, new Date(0)).map(({ line }) => foundCandidate(thread, line))).find((entry) => foundKey(entry) === key) ?? (previous ? this.#fromCard(previous) : undefined);
    if (!candidate) return undefined;
    const nowText = formatLocalISO(now, this.#context.timezone()).replace("T", " ");
    const job = this.#context.llm.jobMeter("edition");
    try {
      await this.writeFoundCard(candidate, undefined, nowText, now, job.meter, new Set(), { key, inPlace: !!previous });
    } finally {
      job.finish();
    }
    return { key, title: this.#neighbours.cardByKey(key)?.title ?? candidate.title };
  }

  /** 线头里那一条挤掉了、或者卡不是编一期写的（key 是模型起的）、过期了：拿卡自己当原料，n- 的线头按 key 里那段认（睡眠四个阶段那张回 not_found_card）。 */
  #fromCard(card: Card): Candidate {
    const key = card.key ?? "";
    const prefix = key.startsWith("n-") ? key.slice(2, -11) : undefined;
    const thread = prefix ? this.#neighbours.threads().find((entry) => entry.id.slice(0, 16) === prefix) : undefined;
    const finds = (card.face as { finds?: { find?: string; q?: string }[] } | undefined)?.finds ?? [];
    const url = finds.find((find) => find.find === "page" && typeof find.q === "string")?.q;
    return { id: "", kind: "found", title: card.title, line: card.detail ?? "", score: 0, ...(thread ? { thread: thread.id, threadTitle: thread.title } : {}), ...(url ? { url } : {}) };
  }

    /** 写一张找来的东西的卡：只给这一条原文、它所属那件事、挑的时候定的角度；卡上带原文的图，放上近期，记成告诉过他了、记进给过他的账。 */
  async writeFoundCard(candidate: Candidate, angle: string | undefined, nowText: string, now: Date, meter: Meter, used = new Set<string>(), target?: { key: string; inPlace?: boolean }): Promise<string> {
    const { env } = this.#context;
    const thread = candidate.thread ? this.#neighbours.thread(candidate.thread) : undefined;
    const others = thread ? foundSince(thread, new Date(now.getTime() - 36 * 3_600_000)).filter((entry) => entry.line.title !== candidate.title).slice(0, 3).map((entry) => `- ${entry.line.raw.slice(0, 200)}`) : [];
    const context = [thread?.detail ? `他说过的：${thread.detail}` : "", thread?.why ? `为什么替他留意：${thread.why}` : "", others.length ? `同一次查到的别的：\n${others.join("\n")}` : ""].filter(Boolean).join("\n");
    const entries = this.#neighbours.ledgerEntries();
    const ledger = entries.map((entry) => entry.line).join("\n");
    const write = async (fix?: string[]) => JSON.parse(await requestToolCall(env.SOFY_MODEL, env, { messages: writeCardMessages({ candidate, ...(angle ? { angle } : {}), context, ledger, ...(fix ? { fix } : {}), nowText, language: this.#neighbours.spoken() }), tools: [this.#neighbours.writeCardTool], noThinking: true, meter }, WRITE_CARD_TOOL_NAME)) as Record<string, unknown>;
    let draft = await write();
    // 讲他自己的数的卡：数和分类要对得上账（对话里说过的、原文举的例子、旧卡上的都不算）；卡面上的字放得下。不对重写一次。
    // 没引用账的卡也查：讲成他的数（睡眠、步数、花销……）账上找不到，就是把原文的数安到了他头上。
    // 标题和卡上别处讲同一个范围（只讲一天的标题配两天的卡，详情页大标题就和卡面对不上）。
    const problems = (card: Record<string, unknown>) => {
      const text = JSON.stringify(card);
      const refs = citedRefs(text, entries);
      const numbers = unledgered(text, entries);
      const title = typeof card.title === "string" ? card.title : "";
      const rest = JSON.stringify({ ...card, title: undefined });
      // 卡面上放不下、会被截短的字（截了常是半截：「11/5 + 11/」），让它换个短说法。
      const clipped = clippedFields(card.face, parseFace(card));
      return [...(numbers.length ? [`账上没有的数：${numbers.join("、")}`] : []), ...ownNumberProblems(card, entries), ...wrongCategories(text, refs), ...bareDays(text, refs), ...scopeProblems(title, rest, refs), ...clipped];
    };
    const wrong = problems(draft);
    if (wrong.length) {
      log.info("edition.card_rewrite", { user: this.#context.userId, problems: wrong.length });
      draft = await write(wrong);
      // 重写了还把账上没有的数说成他的（原文举的例子写成「你深睡 44 分钟」）：这张不要，宁可这一期少一张。
      if (ownNumberProblems(draft, entries).length) {
        log.warn("edition.card_rejected", { user: this.#context.userId, reason: "unowned_numbers" });
        throw new ToolInputError("card presents numbers that are not on his ledger");
      }
    }
    const key = target?.key ?? foundKey(candidate);
    const materialized = await this.#neighbours.materialize(draft, key, candidate, now);
    const { card } = materialized;
    // 卡上引用了账上哪几块数、当时是多少：账改了、引用的值真变了就重写这张（syncLedgerCards）。套模板时也按它判这是讲他自己数据的卡（不铺照片）。
    const refs = citedRefs(`${materialized.body.title}\n${materialized.body.detail ?? ""}\n${JSON.stringify(citableFace(materialized.body.face))}`, entries);
    const writtenFace = { ...((materialized.body.face ?? {}) as Record<string, unknown>) };
    if (refs.length) writtenFace.ledgerRefs = refs;
    else delete writtenFace.ledgerRefs;
    const written = { ...materialized.body, face: writtenFace } as Card;
    // 挑模板、按格子找视频图数、照模板填（shelf/templater.ts，和别处的卡同一条路）。
    const body = await this.#neighbours.template(written, now, { source: { title: candidate.title, line: candidate.line, ...(candidate.url ? { url: candidate.url } : {}) }, used, meter });
    // 重写已有的卡（管理口、账改了）：原地换内容，摆放和收起时间不变，不再算一次新告诉他的。
    if (target?.inPlace && this.#neighbours.rewriteCard({ ...body, key })) return key;
    this.#neighbours.putCard({ ...body, key, shelf: "now", hubOnly: true });
    // 这件事查到的新消息算告诉他了（计划那一步不再为它要一张卡），也记进给过他的账，下一期不再端上来。
    const item: AgendaItem = { id: crypto.randomUUID(), at: now.toISOString(), until: new Date(now.getTime() + 86_400_000).toISOString(), kind: "card", why: "编一期", ...(candidate.thread ? { thread: candidate.thread } : {}), card: { ...card, key }, status: "pending", createdAt: now.toISOString() };
    this.#neighbours.told(item, `写了「${card.title}」`, now);
    this.given.record(givenOf({ key, face: body.face }, candidate.url ? [candidate.url] : []), now);
    return key;
  }

  /** 测试号验对账（/admin/seed-ledger writeCard）：照现在的账写一张讲记账的卡，和编一期写卡同一条路，key 固定是 n-test-ledger。 */
  async writeLedgerTestCard(now: Date): Promise<string> {
    const job = this.#context.llm.jobMeter("edition");
    try {
      const nowText = formatLocalISO(now, this.#context.timezone()).replace("T", " ");
      return await this.writeFoundCard({ id: "", kind: "found", title: "这几天记的账", line: "他这几天记的花销，按账写", score: 0 }, undefined, nowText, now, job.meter, new Set(), { key: "n-test-ledger" });
    } finally {
      job.finish();
    }
  }

  /** 账变了（TrackedService.broadcast）：主控台上有引用账上数的卡，就在十分钟后对一次账；已经排着就不再排（一阵子记好几笔只对一次）。 */
  async ledgerChanged(): Promise<void> {
    const now = this.#context.clock.now();
    if (!this.#neighbours.shelfCards(now).some((card) => ledgerRefsOf(card).length)) return;
    if ((await this.#context.scheduler.list()).some((task) => task.callback === "syncLedgerCards")) return;
    await this.#context.scheduler.replace("syncLedgerCards", new Date(now.getTime() + LEDGER_SYNC_DELAY_MS));
  }

  /** 到点对账（syncLedgerCards）：引用的值真变了的卡按原文重写，一次最多几张。 */
  async syncLedgerCards(): Promise<{ checked: number; rewritten: string[] }> {
    const now = this.#context.clock.now();
    const entries = this.#neighbours.ledgerEntries();
    const cited = this.#neighbours.shelfCards(now).filter((card) => card.key && ledgerRefsOf(card).length);
    const stale = cited.filter((card) => refsChanged(ledgerRefsOf(card), entries)).slice(0, MAX_LEDGER_REWRITES);
    const rewritten: string[] = [];
    for (const card of stale) {
      try {
        if (await this.rewriteFoundCard(card.key!, now)) rewritten.push(card.key!);
      } catch (error) {
        if (!(error instanceof ModelRequestError || error instanceof ToolInputError || error instanceof SyntaxError)) throw error;
        log.warn("edition.ledger_rewrite_failed", { user: this.#context.userId, card: card.key! }, error);
      }
    }
    log.info("edition.ledger_synced", { user: this.#context.userId, checked: cited.length, stale: stale.length, rewritten: rewritten.length });
    return { checked: cited.length, rewritten };
  }

  /** 理主控台没排就排上（开机时）。 */
  async ensureTidy(): Promise<void> {
    const tasks = await this.#context.scheduler.list();
    if (tasks.some((task) => task.callback === "tidyHub")) return;
    const next = this.nextTidy();
    await this.#context.scheduler.at(next.at, "tidyHub", next.payload);
  }

  /**
   * 作息变了（健康数据、日历刚交上来）：已经排好的下一期还是同一天的同一个时段，钟点照新的作息挪。
   * 不从现在重新找下一个时段：早编好的一期在等着推的时候，重新找会把同一个时段再编一遍。
   */
  async retimeTidy(): Promise<void> {
    const now = this.#context.clock.now();
    const timezone = this.#context.timezone();
    const pending = (await this.#context.scheduler.list()).find((task) => task.callback === "tidyHub");
    const payload = pending?.payload as { slot?: EditionSlot; due?: string } | undefined;
    if (!payload?.slot || !payload.due) return;
    const day = formatLocalISO(new Date(payload.due), timezone).slice(0, 10);
    const due = zonedLocalToDate(`${day}T${slotTime(this.#neighbours.rhythm(now), day, payload.slot)}`, timezone);
    if (!due || due.toISOString() === payload.due || due.getTime() < now.getTime() + 5 * 60_000) return;
    const at = offPeakStart(due, { ...EDITION_OFFPEAK[payload.slot], runMs: EDITION_OFFPEAK.runMs, notBefore: new Date(now.getTime() + 60_000) });
    log.info("edition.retimed", { user: this.#context.userId, day, slot: payload.slot, at: formatLocalISO(due, timezone).slice(11, 16) });
    await this.#context.scheduler.replace("tidyHub", at, { slot: payload.slot, due: due.toISOString() });
  }

  /**
   * 下一次理主控台：他那边的钟点（due）照他的作息不变，真正动手编的时候躲开 DeepSeek 的高峰（见 offpeak.ts），
   * 提前编好的一期推送还是等到 due 才发（publish）。提前编完以后要从 due 往后找下一次，不然同一个时段会编两遍。
   */
  nextTidy(due?: string): { at: Date; payload: { slot: EditionSlot; due: string } } {
    const now = this.#context.clock.now();
    const after = new Date(Math.max(now.getTime(), Date.parse(due ?? "") || 0));
    const next = nextTidy(after, this.#neighbours.rhythm(now), this.#context.timezone());
    const at = offPeakStart(next.at, { ...EDITION_OFFPEAK[next.slot], runMs: EDITION_OFFPEAK.runMs, notBefore: new Date(now.getTime() + 60_000) });
    return { at, payload: { slot: next.slot, due: next.at.toISOString() } };
  }

  /** 定时任务到点（tidyHub）：他常用手机的早上和晚上，理一遍主控台，再排下一次。 */
  async tidy(payload: { slot: "morning" | "evening"; due?: string }): Promise<void> {
    const now = this.#context.clock.now();
    try {
      // 理主控台只在他还在用的时候做（没人看就不理）；他安静了，早上那一次换成想想要不要轻轻找他一句。
      if (this.#neighbours.active(now)) {
        // 这个时段刚编过、或者前两期他都没看：这一期先不编，只跳一次心跳（有动静才想）。没看的那种，等他打开 App 再当场编（onOpen）。
        const skip = editionSkip(payload.slot, this.store.recent(now, 3), now, this.#context.timezone(), (edition) => this.read(edition, now));
        if (skip) {
          log.info("edition.skipped", { user: this.#context.userId, slot: payload.slot, reason: skip });
          if (skip === "unread") this.#context.profile.set("edition_skipped", editionId(formatLocalISO(now, this.#context.timezone()).slice(0, 10), payload.slot));
          await this.#neighbours.plan("tidy", payload.slot, false, true);
        } else await this.#neighbours.plan("tidy", payload.slot, false, false);
      } else if (payload.slot === "morning") await this.#neighbours.quietCheck(now);
    } finally {
      const next = this.nextTidy(payload.due);
      await this.#context.scheduler.replace("tidyHub", next.at, next.payload);
    }
  }

  /**
   * 他看没看过这一期：App 报上来看过（edition_seen）、收起过、点开过里面的卡，或者桌面上放着小组件（近期的卡一直在他眼前）。
   * 还没报过看过的老版本 App：这一期发出来以后他打开过 App 就算看过（宁可多编，不错过）。
   */
  read(edition: Edition, now: Date): boolean {
    if (edition.seen || edition.hidden) return true;
    const keys = new Set(edition.items.map((item) => item.key));
    if (this.#neighbours.opens(8, now).some((entry) => entry.at >= edition.publishedAt && keys.has(entry.key))) return true;
    if (this.#neighbours.attention(now)?.widget) return true;
    return this.#context.profile.get("edition_seen") !== "1" && this.#neighbours.opensSince(new Date(edition.publishedAt)).length > 0;
  }
}
