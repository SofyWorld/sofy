import {
  extractSegment,
  INCREMENTAL_EXTRACTION_TURNS,
  Memory,
  MemoryInputError,
  nightlyAt,
  pendingUtteranceCount,
  refreshSections,
  runNightly,
  sectionsView,
  segmentCloseAt,
  SEGMENT_IDLE_MS,
  type TranscriptLine,
} from "@sofy/memory";
import type { FeedBody, FeedItem, ServerMessage } from "@sofy/protocol";
import { learnedViews } from "./learned.ts";
import { NIGHTLY_OFFPEAK, offPeakStart } from "../../platform/offpeak.ts";
import { type EffectivePace, LEARNED_PUSH_ID, learnedPushView, type Pace } from "../pace/pace.ts";
import { PROACTIVE_RULES } from "../proactive/proactive.ts";
import type { TasteAccess } from "../shelf/cards/taste.ts";
import type { AgentContext } from "../kernel/context.ts";
import { EXTRACTION_RETRY_MS, SECTIONS_EDIT_MS, SECTIONS_RETRY_MS, SECTIONS_SETTLE_MS, transcriptLines } from "./rules.ts";
import { log } from "../../platform/log.ts";

type MemoryContext = Pick<AgentContext, "env" | "sql" | "clock" | "timezone" | "events" | "scheduler" | "feed" | "broadcast" | "text" | "budget" | "llm">;

/** 记忆这边要从别的领域拿的（还没搬出去的，由 SofyAgent 给）。 */
export interface MemoryNeighbours {
  /** 日程卡写成一句（他的本地时间）。 */
  describeEvent(event: Extract<FeedBody, { type: "event" }>): string;
  /** 找他的节奏（pace.ts）：现在按什么节奏找他；他在偏好页上点「对」、删掉学到的节奏时改。 */
  pace: { current(now: Date): EffectivePace; set(change: Pace, userSeq: number | null, now: Date): EffectivePace };
  /** 卡片的口味（taste.ts）：偏好页上一起列、一起删。 */
  taste(): TasteAccess;
}

/**
 * 记忆：他说的每句话记一份副本，一段对话收尾时整理进记忆，
 * 凌晨整理一次，意图到点，记忆页的概述和「你的偏好」。记忆本身在 @sofy/memory 里（Memory），这里管什么时候做、按什么顺序做。
 *
 * 提取、整理、概述都排进一条队（enqueue），一件件做，不并发调用模型，也不和自己抢同一段对话。
 * 凌晨整理完发 memory.nightly（在追的事结账），意图到点发 memory.intents_armed（计划那一步想一次）。
 */
export class MemoryService {
  readonly #context: MemoryContext;
  readonly #neighbours: MemoryNeighbours;
  #memory?: Memory;
  #queue: Promise<void> = Promise.resolve();
  /** 记忆页概述正在重写。这时再来的请求不另排，写完再看一次还旧不旧。 */
  #sectionsRefreshing = false;
  #sectionsAgain = false;
  /** 上次失败或撞了软上限之后，这个时间以前不再重写（毫秒时间戳）。 */
  #sectionsRetryAfter = 0;

  constructor(context: MemoryContext, neighbours: MemoryNeighbours) {
    this.#context = context;
    this.#neighbours = neighbours;
  }

  get memory(): Memory {
    this.#memory ??= new Memory(this.#context.sql);
    return this.#memory;
  }

  /**
   * 他说了一句话：记一份副本供以后翻找，把这段对话的收尾往后推，话太多时先做一次增量提取。
   * fromChoice：这句是点选项产生的，措辞来自 Sofy，提取时不能从里面推出更多东西。
   */
  heard(item: FeedItem, text: string, fromChoice: boolean): void {
    this.memory.segments.indexUtterance(item.seq, item.at, text, fromChoice);
    void this.scheduleSegmentClose(new Date(item.at)).catch((error: unknown) => log.error("memory.schedule_close", {}, error));
    if (pendingUtteranceCount(this.memory) >= INCREMENTAL_EXTRACTION_TURNS) this.enqueue(() => this.extract(false));
  }

  /** 排进记忆的队，一件件做。出错打一行日志，不连累后面的。 */
  enqueue(work: () => Promise<void>): void {
    this.#queue = this.#queue.then(work).catch((error: unknown) => log.error("memory.failed", {}, error));
  }

  /** 空闲多久算一段对话结束。本地开发可以用 MEMORY_IDLE_SECONDS 调短，线上不设。 */
  get segmentIdleMs(): number {
    const seconds = Number(this.#context.env.MEMORY_IDLE_SECONDS ?? NaN);
    return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : SEGMENT_IDLE_MS;
  }

  async scheduleSegmentClose(lastUserAt: Date): Promise<void> {
    await this.#context.scheduler.replace("closeSegment", segmentCloseAt(lastUserAt, this.#context.timezone(), this.segmentIdleMs));
  }

  /** 定时任务到点（closeSegment）：这段对话结束了，整理进记忆。没成过一会儿再试。 */
  closeSegment(): void {
    this.enqueue(async () => {
      try {
        await this.extract(true);
      } catch (error) {
        log.error("memory.segment_close_failed_retrying_later", {}, error);
        await this.#context.scheduler.replace("closeSegment", new Date(this.#context.clock.now().getTime() + EXTRACTION_RETRY_MS));
      }
    });
  }

  /** 把上一段结束之后的对话交给记忆提取。final 时落成一段，否则只是长对话中途的增量提取。 */
  async extract(final: boolean): Promise<void> {
    const transcript = this.transcriptSince(this.memory.segments.lastSeqTo());
    if (!transcript.some((line) => line.role === "user")) return;
    await extractSegment(this.memory, this.#context.llm.memoryModel(), {
      transcript,
      now: this.#context.clock.now(),
      timezone: this.#context.timezone(),
      final,
      embedder: this.#context.llm.embedder(),
      lang: this.#context.text.uiLang(),
    });
    await this.scheduleIntents();
    await this.scheduleSectionsRefresh(SECTIONS_SETTLE_MS);
  }

  /** 第 seq 条以后的对话流，转成记忆要的对话原文（rules.ts）。 */
  transcriptSince(seq: number): TranscriptLine[] {
    return transcriptLines(this.#context.feed.since(seq), this.memory, (event) => this.#neighbours.describeEvent(event));
  }

  /** 凌晨整理没排就排上（开机时、他连上时都会看一次）。 */
  async ensureNightly(): Promise<void> {
    const scheduled = (await this.#context.scheduler.list()).some((task) => task.callback === "nightly");
    if (!scheduled) await this.#context.scheduler.at(this.nightlyStart(), "nightly", undefined);
  }

  /** 下一次夜里整理记忆：落在 DeepSeek 的高峰里（欧洲、美东的凌晨正好是北京的上午、下午）就等高峰过了再整理。 */
  nightlyStart(): Date {
    const now = this.#context.clock.now();
    return offPeakStart(nightlyAt(now, this.#context.timezone()), { ...NIGHTLY_OFFPEAK, notBefore: now });
  }

  /** 定时任务到点（nightly）：本地凌晨的记忆整理。改了东西就在对话里留一行小字，他醒来能看到。做完排下一次。 */
  nightly(): void {
    this.enqueue(async () => {
      try {
        // 他聊到很晚还没满 30 分钟的那段，先收尾再整理。
        if (this.transcriptSince(this.memory.segments.lastSeqTo()).some((line) => line.role === "user")) await this.extract(true);
        const outcome = await runNightly(this.memory, this.#context.llm.memoryModel(), { now: this.#context.clock.now(), timezone: this.#context.timezone(), embedder: this.#context.llm.embedder(), lang: this.#context.text.uiLang() });
        if (outcome?.note) this.#context.feed.note("moon.stars", outcome.note);
        await this.#context.events.emit("memory.nightly", { at: this.#context.clock.now() });
        await this.scheduleIntents();
        await this.scheduleSectionsRefresh(SECTIONS_SETTLE_MS);
      } catch (error) {
        log.error("memory.nightly_failed", {}, error);
      } finally {
        await this.#context.scheduler.at(this.nightlyStart(), "nightly", undefined);
      }
    });
  }

  /** 按最近一个要到点的意图排定时任务。 */
  async scheduleIntents(): Promise<void> {
    const next = this.memory.intents.nextFireAt();
    await this.#context.scheduler.replace("intentTick", next ? new Date(next) : null);
  }

  /**
   * 定时任务到点（intentTick）：到点的意图改成 armed，出现在「这一轮可以顺带提的事」里；有到点的就发 memory.intents_armed，
   * 交给计划那一步认真想一次：要不要找他、什么时候、在哪说。
   */
  async intentTick(): Promise<void> {
    const now = this.#context.clock.now();
    const armed = this.memory.intents.tick(now);
    await this.scheduleIntents();
    if (armed.length) await this.#context.events.emit("memory.intents_armed", { at: now, count: armed.length });
  }

  // MARK: 记忆页

  /**
   * 记忆页：Sofy 对他的了解，按类分好，每类一段 Sofy 写好存着的概述（见 packages/memory 的 sections.ts）。
   * 打开时不调模型：概述旧了就排一次后台重写，写好了再推一遍。结束了的近况、具体的事不放（hub v2）。
   */
  memoriesMessage(): Extract<ServerMessage, { type: "memories" }> {
    const view = sectionsView(this.memory, this.#context.clock.now());
    if (view.stale) void this.scheduleSectionsRefresh(SECTIONS_EDIT_MS);
    return {
      type: "memories",
      items: view.items.map(({ item, section }) => ({ id: item.id, kind: item.kind as "situation" | "fact", text: item.text, observedAt: item.observedAt, section, ...(item.subjectId !== null ? { personId: item.subjectId } : {}) })),
      sections: view.sections,
      // 长期页按人分组、点开一个人的那一页：记得的人都给，App 按名字和别名对上在追的事（goal 块的 who）。
      people: this.memory.people.list().map((person) => ({ id: person.id, name: person.name, ...(person.aliases.length ? { aliases: person.aliases } : {}), ...(person.relation ? { relation: person.relation } : {}), ...(person.circle ? { circle: person.circle } : {}) })),
    };
  }

  /** 记忆页上改一条、删一条。对不上的不管，回去的列表会把他手机上的刷对。 */
  async editMemory(id: number, action: "rewrite" | "remove", text: string | undefined): Promise<void> {
    const now = this.#context.clock.now();
    try {
      if (action === "rewrite" && text) this.memory.rewriteItem(id, text, now);
      else if (action === "remove") this.memory.forgetItem(id, now);
    } catch (error) {
      if (!(error instanceof MemoryInputError)) throw error;
      log.warn("memory.edit_rejected", { action, memory: id }, error);
    }
    this.#context.broadcast(this.memoriesMessage());
    if (action === "rewrite") await this.memory.refreshVectors(this.#context.llm.embedder());
  }

  /** 排一次概述重写；已经排着就往后挪，连着改几条只写一次。正在写就等它写完再看；刚失败过就排到退避结束以后。 */
  async scheduleSectionsRefresh(delayMs: number): Promise<void> {
    if (this.#sectionsRefreshing) {
      this.#sectionsAgain = true;
      return;
    }
    await this.#context.scheduler.replace("refreshMemorySections", new Date(Math.max(this.#context.clock.now().getTime() + delayMs, this.#sectionsRetryAfter)));
  }

  /** 定时任务到点（refreshMemorySections）：重写记忆页各类的概述，写了新的就推给他开着的主控台。 */
  refreshSections(): void {
    this.enqueue(async () => {
      // 概述是锦上添花：今天花到软上限就先不写，退避以后再看。
      if (this.#context.budget.overSoftCap()) {
        log.warn("memory.sections_skipped", { reason: "over_soft_cap" });
        this.#sectionsRetryAfter = this.#context.clock.now().getTime() + SECTIONS_RETRY_MS;
        return;
      }
      this.#sectionsRefreshing = true;
      this.#sectionsAgain = false;
      let wrote = false;
      try {
        // 概述是照记忆里现成的条目写几段话，不用想。
        wrote = await refreshSections(this.memory, this.#context.llm.memoryModel({ think: false }), this.#context.clock.now(), this.#context.text.uiLang());
        this.#sectionsRetryAfter = 0;
      } catch (error) {
        log.error("memory.sections_refresh_failed_retrying_later", {}, error);
        this.#sectionsRetryAfter = this.#context.clock.now().getTime() + SECTIONS_RETRY_MS;
      } finally {
        this.#sectionsRefreshing = false;
      }
      // 推记忆页时还旧（写的时候又变了）会自己再排一次；没推的话，写的时候来过的请求在这里补排。
      if (wrote) this.#context.broadcast(this.memoriesMessage());
      else if (this.#sectionsAgain) await this.scheduleSectionsRefresh(SECTIONS_SETTLE_MS);
    });
  }

  /** 记忆页「你的偏好」：他说的、猜的偏好，加卡片口味（见 learned.ts），加看出来的找他的节奏。 */
  learnedMessage(): Extract<ServerMessage, { type: "learned" }> {
    const preferences = this.memory.items.list({ kinds: ["preference"], statuses: ["active", "candidate"] });
    const now = this.#context.clock.now();
    const learned = this.#neighbours.pace.current(now).learned;
    const lang = this.#context.text.lang();
    return { type: "learned", items: [...learnedViews(preferences, this.#neighbours.taste().shelf(), lang), ...(learned ? [learnedPushView(learned, now, lang)] : [])], paused: this.memory.learningPaused };
  }

  /** 改一条学到的东西。id 是 p 加记忆 id，或 t 加模板架 id；对不上的不管，回去的列表会把他手机上的刷对。 */
  editLearned(id: string, action: "rewrite" | "confirm" | "remove", text: string | undefined): void {
    const now = this.#context.clock.now();
    try {
      if (id.startsWith("p")) {
        const itemId = Number.parseInt(id.slice(1), 10);
        if (action === "rewrite" && text) this.memory.rewritePreference(itemId, text, now);
        else if (action === "confirm") this.memory.confirmPreference(itemId, now);
        else if (action === "remove") this.memory.forgetItem(itemId, now);
      } else if (id.startsWith("t") && action === "remove") {
        this.#neighbours.taste().remove(id.slice(1), now);
      } else if (id === LEARNED_PUSH_ID) {
        // 看出来的节奏：点「对」就记成他说的；删掉就是不要按反应少找他，记成默认的次数。
        const learned = this.#neighbours.pace.current(now).learned;
        if (action === "confirm" && learned) this.#neighbours.pace.set({ pushPerDay: learned.pushPerDay }, null, now);
        else if (action === "remove") this.#neighbours.pace.set({ pushPerDay: PROACTIVE_RULES.pushPerDay }, null, now);
      }
    } catch (error) {
      if (!(error instanceof MemoryInputError)) throw error;
      log.warn("learned.edit_rejected", { action, learned: id }, error);
    }
  }
}
