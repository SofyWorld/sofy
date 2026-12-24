import { ITEM_STATUSES } from "@sofy/memory";
import type { FeedItem, ServerMessage } from "@sofy/protocol";
import type { TrackedService } from "../../domains/health/tracked-service.ts";
import { recentFinds } from "../../domains/edition/edition.ts";
import type { HealthStatus } from "../../domains/health/health.ts";
import { replayReport, type ReplayReport } from "../../domains/ops/replay-metrics.ts";
import type { ReplayCall } from "../../domains/ops/replay.ts";
import { traceWithoutText, type ReplyTrace, type TraceStore } from "../../domains/ops/trace.ts";
import type { Rhythm, Thread } from "../../domains/proactive/proactive.ts";
import { THING_TOPICS } from "../../domains/proactive/thing-names.ts";
import type { ReportsService } from "../../domains/reports/service.ts";
import { placeOnShelf, shelfKeepUntil, type Card } from "../../domains/shelf/shelf.ts";
import { cardBody, parseCard } from "../../domains/tools/cards.ts";
import { ToolInputError } from "../../domains/tools/index.ts";
import { log } from "../../platform/log.ts";
import { ModelRequestError } from "../../platform/llm.ts";
import { formatLocalISO, zonedLocalToDate } from "../../platform/time.ts";
import { rhythm } from "./neighbours.ts";
import { transcriptLine, type Recap } from "./shared.ts";
import type { SofyWiring } from "./wiring.ts";

/** /admin/replay-metrics 最多算多少次调用。 */
const REPLAY_METRICS_CALLS = 5000;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/**
 * 排查线上问题用的管理口：经 /admin 带 ADMIN_TOKEN 调用，
 * 能看到他内容的只对测试包的号开（见 routes/admin.ts）。另有付费墙上的「这些天 Sofy 替你做了什么」。
 */
export class AgentAdmin {
  constructor(private readonly wiring: SofyWiring) {}

  /** 花费看板上显示的名字：他在引导页填的称呼（记忆里的 profile.name，名字在引号里，各语言的引号都认），没填就是 null。 */
  name(): string | null {
    const item = this.wiring.mind.items.list({ kinds: ["fact"] }).find((entry) => entry.topic === "profile.name" && entry.status === "active");
    return item?.text.match(/["“「]([^"”」]+)["”」]/)?.[1] ?? null;
  }

  /**
   * 花费看板里点「看对话」：最近 limit 条，只留谁说的、什么时候、说了什么，
   * 卡片和图片写成一行占位，不带图片和文件本身。
   */
  transcript(limit: number): { at: string; who: "him" | "sofy" | "system"; text: string }[] {
    return this.wiring.stores.feed.recent(clamp(limit, 1, 100)).flatMap((item) => {
      const text = transcriptLine(item.body);
      if (text === null) return [];
      const body = item.body;
      const who: "him" | "sofy" | "system" =
        body.type === "user" || (body.type === "nudge" && body.from === "user") ? "him" : body.type === "sofy" || body.type === "card" || body.type === "page" || (body.type === "nudge" && body.from === "sofy") ? "sofy" : "system";
      return [{ at: item.at, who, text }];
    });
  }

  /** 花费看板点开这个账号：最近 days 天花得最多的几次。 */
  costly(days: number, limit: number): ReturnType<TraceStore["costly"]> {
    return this.wiring.meter.traces.costly(clamp(days, 1, 120), clamp(limit, 1, 50));
  }

  /**
   * /admin/replay：回放名单上的号最近 days 天每次模型调用的输入和输出（新的在前，before 往前翻页），
   * 连着这几天的回话仪表（带 turn 的那些，和调用对得上）。不在名单上的号什么都没有。只读。
   */
  replay(options: { days?: number; limit?: number; before?: number; kind?: string }): { enabled: boolean; calls: ReplayCall[]; blobs: Record<string, string>; more: boolean; turns: ReplyTrace[] } {
    const { replay, traces } = this.wiring.meter;
    if (!replay) return { enabled: false, calls: [], blobs: {}, more: false, turns: [] };
    const days = clamp(options.days ?? 7, 1, 14);
    const page = replay.list({ days, limit: options.limit ?? 100, ...(options.before !== undefined ? { before: options.before } : {}), ...(options.kind ? { kind: options.kind } : {}) });
    const turnIds = new Set(page.calls.flatMap((call) => (call.turn ? [call.turn] : [])));
    const turns = traces.recent(500, "reply").flatMap((row) => {
      const trace = row.data as ReplyTrace;
      return trace.turn && turnIds.has(trace.turn) ? [trace] : [];
    });
    return { enabled: true, ...page, turns };
  }

  /** /admin/traces：最近的记录和按种类的汇总。withText 是 false（正式版用户）时去掉带字的字段（trace.ts 的 traceWithoutText）。 */
  traces(limit: number, days: number, withText: boolean): { summary: ReturnType<TraceStore["summary"]>; outreach: ReturnType<TraceStore["outreachSummary"]>; spentToday: number; recent: ReturnType<TraceStore["recent"]> } {
    const { traces } = this.wiring.meter;
    const recent = traces.recent(clamp(limit, 1, 500));
    return { summary: traces.summary(days), outreach: traces.outreachSummary(days), spentToday: traces.spentToday(), recent: withText ? recent : recent.map(traceWithoutText) };
  }

  /**
   * /admin/replay-metrics：这个号最近几天的提速指标（replay-metrics.ts 的 replayReport），只交数字，回放原文不出这个实例。
   * 不在回放名单上的号只有仪表算出来的那些（首字拆解、查资料、花费），没有前缀命中和卡参数。
   */
  replayMetrics(options: { days?: number; since?: string; ttlHours?: number }): ReplayReport {
    const now = Date.now();
    const days = clamp(options.days ?? 7, 1, 14);
    const sinceAsked = options.since ? Date.parse(options.since) : Number.NaN;
    const since = Number.isFinite(sinceAsked) ? Math.max(sinceAsked, now - days * 86_400_000) : now - days * 86_400_000;
    const { replay, traces } = this.wiring.meter;
    const calls: ReplayCall[] = [];
    const blobs: Record<string, string> = {};
    let truncated = false;
    if (replay) {
      // 一页一页往前翻，最多 REPLAY_METRICS_CALLS 次调用（再多就只算最近的这些）。
      let before: number | undefined;
      for (;;) {
        const page = replay.list({ days, limit: 500, ...(before !== undefined ? { before } : {}) });
        calls.push(...page.calls);
        Object.assign(blobs, page.blobs);
        if (!page.more || page.calls.length === 0) break;
        if (calls.length >= REPLAY_METRICS_CALLS) {
          truncated = true;
          break;
        }
        before = page.calls.at(-1)!.id;
      }
    }
    const ttlHours = options.ttlHours !== undefined && Number.isFinite(options.ttlHours) && options.ttlHours > 0 ? Math.min(options.ttlHours, 48) : 6;
    return replayReport({ traces: traces.recent(2000), calls, blobs, enabled: Boolean(replay), truncated, days, since, ttlMs: ttlHours * 3_600_000, now });
  }

  /**
   * 付费墙顶上「这些天 Sofy 替你做了什么」。
   * 只数他看得见的：记住的事、主动找他的次数、技能替他做成的次数，再带最近几期近期里替他找到的几样。
   */
  recap(now: Date): Recap {
    const since = this.wiring.stores.feed.firstAt();
    const days = since ? Math.max(1, Math.ceil((now.getTime() - Date.parse(since)) / 86_400_000)) : 0;
    return {
      since,
      days,
      remembered: this.wiring.mind.items.count(),
      reachedOut: this.wiring.meter.traces.outreachCount(),
      skillRuns: this.wiring.skills.store.doneRuns(),
      finds: recentFinds(this.wiring.stores.editions.recent(now, 14), 3),
    };
  }

  /**
   * 排查线上问题用：最近的对话流、在追的事，
   * 加上记忆（含已经收掉的，好看清哪些该收没收）、意图和定好的提醒（查过期信息没清掉时加的）。
   */
  async snapshot(limit: number): Promise<{ items: FeedItem[]; goals: unknown[]; timezone: string; memories: unknown[]; intents: unknown[]; reminders: unknown[]; threads: unknown[]; agenda: unknown[]; agendaDone: unknown[]; editions: unknown[]; rhythm: Rhythm; health: HealthStatus; tracked: ServerMessage; goalsMessage: ServerMessage }> {
    const { stores, mind } = this.wiring;
    return {
      items: stores.feed.recent(clamp(limit, 1, 500)),
      goals: stores.goals.active(),
      timezone: this.wiring.profile.timezone,
      memories: mind.items.list({ statuses: [...ITEM_STATUSES] }),
      intents: mind.intents.open(),
      reminders: await this.wiring.reminders.upcoming(),
      threads: stores.proactive.threads("all"),
      agenda: stores.proactive.pending(),
      agendaDone: stores.proactive.recent(30),
      editions: stores.editions.recent(new Date()),
      rhythm: rhythm(this.wiring, new Date()),
      health: this.wiring.health.status(),
      // 长期页每一块交给 App 的样子（数、平常的区间、排好的问题和证据），看「长期的图不对」时对着它查。
      tracked: this.wiring.tracked.message(),
      // 长期页实际收到的「在追的事」：goals 表加上线头里他自己在追的（threadThings，现算的），对着它验长期页。
      goalsMessage: this.wiring.pages.goalsMessage(),
    };
  }

  /** 验卡面（/admin/test-card，只给测试号）：照 Sofy 在后台写卡那样放一张进近期，没给 key 就起一个。 */
  async testCard(args: unknown): Promise<{ card: unknown } | { error: string }> {
    if (typeof args !== "object" || args === null || Array.isArray(args)) return { error: "要一张卡：show_card 的参数" };
    try {
      const now = new Date();
      const card = parseCard({ key: `test-${now.getTime()}`, ...args });
      const body = await cardBody(card, now, this.wiring.profile.timezone, this.wiring.profile.noteLocale, { patient: true });
      this.wiring.shelf.put({ ...body, shelf: body.shelf === "tools" ? "tools" : "now", hubOnly: true });
      return { card: body };
    } catch (error) {
      if (error instanceof ToolInputError) return { error: error.message };
      throw error;
    }
  }

  /** 被后台卡改掉的对话卡：一条做过的「写卡」待办，它写的标题现在出现在一张更早、不是后台写的卡上。 */
  damagedCards(): { itemId: string; at: string; key: string; title: string; writtenAt: string }[] {
    const written = this.wiring.stores.proactive.recent(200).filter((item) => item.kind === "card" && item.status === "done" && item.card);
    const damaged: { itemId: string; at: string; key: string; title: string; writtenAt: string }[] = [];
    for (const item of this.wiring.stores.feed.recent(500)) {
      const card = item.body;
      if (card.type !== "card" || card.hubOnly || !card.key) continue;
      const by = written.find((entry) => entry.card!.title === card.title && entry.createdAt > item.at);
      if (by) damaged.push({ itemId: item.id, at: item.at, key: card.key, title: card.title, writtenAt: by.createdAt });
    }
    return damaged;
  }

  /** 用备份恢复一张对话里的卡（只认原来就是卡的条目）。摆放和收起照常按 shelf.ts 的规则重算，所有设备一起换上。 */
  restoreCard(itemId: string, body: unknown): boolean {
    const item = this.wiring.stores.feed.get(itemId);
    if (item?.body.type !== "card" || typeof body !== "object" || body === null || (body as { type?: unknown }).type !== "card") return false;
    const now = new Date();
    const { timezone } = this.wiring.profile;
    const card = placeOnShelf(body as Card, now, timezone);
    const keepUntil = shelfKeepUntil({ ...card, keepUntil: undefined }, new Date(card.updatedAt ?? item.at), now, timezone);
    this.wiring.pages.update({ ...item, body: { ...card, ...(keepUntil ? { keepUntil } : {}) } });
    return true;
  }

  /**
   * /admin/plan：马上理一遍（他开着 App 就按打开时想，否则按早上或晚上理主控台想，都深想），返回想完的样子。
   * withContent 是 false（正式版用户）时只回几条：线头、待办、做过的、主控台上的卡各几个，不带内容。
   */
  /**
   * 马上照现在的流水线给他编一期今天（验收「先挑模板再按空位找」，不等到点），只写不推。
   * 返回编出来的那一期有几件；没候选就是 0。
   */
  async edition(slot: "morning" | "evening"): Promise<{ edition?: string; items: number }> {
    const { edition, stores, planner } = this.wiring;
    // 和到点编期一样：先想想兴趣、把话题查一遍，查到的新东西才是这一期的候选（不查的话只剩主控台上本来就有的卡）。
    await planner.insight(new Date(), "tidy");
    await planner.refreshTopics(new Date());
    const now = new Date();
    await edition.build(slot, now);
    await edition.publish({ quiet: true });
    const latest = stores.editions.recent(new Date(), 1)[0];
    return latest ? { edition: latest.id, items: latest.items.length } : { items: 0 };
  }

  /** 今天页上还没套模板的卡现在补套一次（EditionService.templateShelf），验收和补救用；给了 keys 只套这几张。 */
  async retemplate(force = false, keys?: string[]): Promise<{ tried: number; templated: number }> {
    return this.wiring.edition.templateShelf(new Date(), keys, force);
  }

  /** 一张找来的东西的卡照原文重写（/admin/rewrite-card）：写卡的规矩改了以后马上看效果，不等下一期。 */
  async rewriteCard(key: string): Promise<{ key: string; title: string } | { error: string }> {
    try {
      return (await this.wiring.edition.rewriteFoundCard(key, new Date())) ?? { error: "not_found_card" };
    } catch (error) {
      // 重写了两次还把账上没有的数说成他的：没换，原来那张还在，验收的人看着决定删不删。
      if (error instanceof ToolInputError) return { error: "rejected" };
      // 模型那头没答完（超时、流断了、交回的参数不是完整的 JSON）：原来那张没动，再调一次就行。以前这里直接抛成 1101。
      if (error instanceof ModelRequestError || error instanceof SyntaxError) {
        log.warn("admin.rewrite_failed", { key }, error);
        return { error: "model_failed" };
      }
      throw error;
    }
  }

    /** 查账（/admin/ledger，只读）：一笔笔原样、写卡用的那份账、长期页那份，三处对着看。 */
  ledger(): ReturnType<TrackedService["adminLedger"]> & { tracked: ServerMessage } {
    return { ...this.wiring.tracked.adminLedger(), tracked: this.wiring.tracked.message() };
  }

  /** 在测试号上造几笔账（/admin/seed-ledger）；writeCard 时再照这份账写一张讲记账的卡（key n-test-ledger），验对账用。 */
  async seedLedger(args: unknown): Promise<{ entries: unknown; card?: string } | { error: string }> {
    const body = (args ?? {}) as { entries?: unknown; writeCard?: unknown };
    const entries = Array.isArray(body.entries)
      ? body.entries.filter((entry): entry is { day: string; value: number; label?: string } => !!entry && typeof entry === "object" && typeof (entry as { day?: unknown }).day === "string" && /^\d{4}-\d{2}-\d{2}$/.test((entry as { day: string }).day) && typeof (entry as { value?: unknown }).value === "number")
      : [];
    if (!entries.length) return { error: "要 entries：[{day: \"2026-11-05\", value: 15.9, label: \"吃饭\"}]" };
    const ledger = this.wiring.tracked.seedLedger(entries);
    if (body.writeCard !== true) return { entries: ledger };
    const card = await this.wiring.edition.writeLedgerTestCard(new Date());
    return { entries: ledger, card };
  }

  /**
   * 在测试号上造一件从线头来的事（/admin/seed-thread）：验长期页上改「约好的下一次」、补一项这些只有线头才走的路（测试号上没有线头）。
   * 名字、话题直接写好，不再去起名（不花模型的钱）。同一个 id 再造一次就是重写。回长期页实际收到的那份列表。
   */
  seedThread(args: unknown, now = new Date()): { thread: Thread; goals: ServerMessage } | { error: string } {
    const body = (args ?? {}) as Record<string, unknown>;
    const text = (key: string, max: number) => (typeof body[key] === "string" ? (body[key] as string).trim().slice(0, max) : "");
    const id = text("id", 40) || "test-thing";
    if (!/^[a-z0-9-]+$/.test(id)) return { error: "id 只能用小写字母、数字和 -" };
    const kind = text("kind", 10) || "watch";
    if (!["watch", "habit", "ritual", "interest"].includes(kind)) return { error: "kind 是 watch、habit、ritual、interest 之一" };
    const title = text("title", 30) || "测试：每周录一期节目";
    const topic = text("topic", 10) || "work";
    if (!(THING_TOPICS as readonly string[]).includes(topic)) return { error: `topic 是 ${THING_TOPICS.join("、")} 之一` };
    // 约好的下一次：本地 YYYY-MM-DDTHH:mm，不给就是明天 20:00。
    const timezone = this.wiring.profile.timezone;
    const local = text("nextAt", 16) || `${formatLocalISO(new Date(now.getTime() + 86_400_000), timezone).slice(0, 10)}T20:00`;
    const at = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local) ? zonedLocalToDate(local, timezone) : null;
    if (!at || at.getTime() <= now.getTime()) return { error: "nextAt 是以后的本地时间 YYYY-MM-DDTHH:mm" };
    const { proactive } = this.wiring.stores;
    proactive.saveThread({
      id, kind: kind as Thread["kind"], title, notes: [], status: "open", updatedAt: now.toISOString(), nextAt: at.toISOString(),
      ...(kind === "interest" ? { origin: "said" as const } : {}),
      name: title, namedFrom: title, namedIn: this.wiring.profile.spoken, topic,
    });
    this.wiring.pages.broadcastGoals();
    return { thread: proactive.thread(id) as Thread, goals: this.wiring.pages.goalsMessage() };
  }

  /**
   * 把后台误收的线头重新打开。
   * 他自己收的（记过 interest-<id> 的划掉）不替他打开，除非 force。只回状态，不回线头里的字。
   */
  reopenThread(id: string, force: boolean, now = new Date()): { id: string; status: string; kind: string; origin?: string; dismissedAt?: string; reopened: boolean } | { error: string } {
    const { proactive } = this.wiring.stores;
    const thread = proactive.thread(id);
    if (!thread) return { error: "没有这个线头" };
    const key = `interest-${id}`.slice(0, 40);
    const dismissed = proactive.dismissals(3650, now, 100).find((entry) => entry.key === key);
    const state = { id, kind: thread.kind, ...(thread.origin ? { origin: thread.origin } : {}), ...(dismissed ? { dismissedAt: dismissed.at } : {}) };
    if (thread.status === "open") return { ...state, status: "open", reopened: false };
    if (dismissed && !force) return { ...state, status: thread.status, reopened: false };
    proactive.saveThread({ ...thread, status: "open", updatedAt: now.toISOString() });
    this.wiring.pages.broadcastGoals();
    return { ...state, status: "open", reopened: true };
  }

  /** 现在就对一次账（/admin/sync-ledger-cards）：不等账变了以后那十分钟。 */
  async syncLedgerCards(): Promise<{ checked: number; rewritten: string[] }> {
    return this.wiring.edition.syncLedgerCards();
  }

    /** 详情报告验收（/admin/card-report）：不给 key 列今天页上有报告的卡，给了回那一篇（fresh 重写）。 */
  async cardReport(key: string | undefined, fresh: boolean): Promise<ReturnType<ReportsService["adminList"]> | Awaited<ReturnType<ReportsService["adminReport"]>>> {
    return key ? this.wiring.reports.adminReport(key, fresh) : this.wiring.reports.adminList();
  }

  async plan(withContent: boolean): Promise<{ threads: unknown[]; agenda: unknown[]; agendaDone: unknown[]; shelf: unknown[] } | { counts: { threads: number; agenda: number; agendaDone: number; shelf: number } }> {
    const { devices, planner, stores, shelf } = this.wiring;
    const hour = Number(formatLocalISO(new Date(), this.wiring.profile.timezone).slice(11, 13));
    await planner.enqueuePlan(devices.inApp ? "open" : "tidy", devices.inApp ? undefined : hour < 15 ? "morning" : "evening", true);
    const planned = { threads: stores.proactive.threads(), agenda: stores.proactive.pending(), agendaDone: stores.proactive.recent(10), shelf: shelf.cards(new Date()) };
    if (withContent) return planned;
    return { counts: { threads: planned.threads.length, agenda: planned.agenda.length, agendaDone: planned.agendaDone.length, shelf: planned.shelf.length } };
  }
}
