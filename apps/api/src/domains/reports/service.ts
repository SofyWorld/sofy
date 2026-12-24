import { log } from "../../platform/log.ts";
import type { Meter } from "../../platform/llm.ts";
import { cardMaterial, cardMedia, PREWRITE_PER_EDITION, prewritePicks, ReportStore, reportJob, reportVersion, writeCardReport, type CardReport } from "./card-report.ts";
import type { ComposedLayout } from "../shelf/cards/compose.ts";
import type { Job } from "../shelf/cards/info.ts";
import type { Edition } from "../edition/edition.ts";
import { t } from "../../platform/messages.ts";
import type { Card } from "../shelf/shelf.ts";
import { readPageText, searchSources } from "../tools/web.ts";
import { fetchPlayable } from "../shelf/playable/sources.ts";
import { webSearch } from "../shelf/playable/search.ts";
import type { AgentContext } from "../kernel/context.ts";
import { ownMetrics, ownNumbersText, ownSeriesPlate, titledMetrics, type OwnMetric } from "./own-numbers.ts";

type ReportsContext = Pick<AgentContext, "env" | "sql" | "clock" | "timezone" | "feedLog" | "broadcast" | "text" | "budget" | "llm" | "web" | "waitUntil">;

/** 报告这边要从别的领域拿的（还没搬出去的，由 SofyAgent 给）。 */
export interface ReportsNeighbours {
  /** 主控台上现在摆着的卡（domains/shelf）。 */
  shelfCards(now: Date): Card[];
  /**
   * 这张卡属于哪条线索（后台写这张卡的那条待办记着）：线索名和线索笔记里查到的原件，写成一段。没有是 undefined。
   * 不带他说过的话、不带他的画像：详情讲的是这件事，不是他。
   */
  threadText(key: string): { text?: string; notes: string };
  /** 写报告用的语言（他说话的语言，写进提示词）。 */
  language(): string;
  /** 一期里每件事他点开的可能（编期那边按反馈算的后验）。 */
  openChance(now: Date): (key: string) => number;
  /** 他在哪（profile 的 region）：在中国大陆的讲解视频只找 B 站。 */
  region(): string | undefined;
  /** 他在长期页看的那几个数（和 App 画的同一份）：讲到他自己的数时报告照它写。 */
  trackedMetrics?(): OwnMetric[];
  /** 他戴的手表、用的手机（推过健康数据的设备名）：讲设备的出处只留和它们一致的、通用的。 */
  devices?(): string[];
}

/**
 * 卡的报告：点开一张卡看到的那篇（card-report.ts）。写好的按卡的版本存着；
 * 他点开时现写（fast，边写边推），后台提前写（一次最多两篇同时写）。同一张卡只写一篇：正在写的时候又点开，接上它、先推已经写出来的。
 */
export class ReportsService {
  readonly #context: ReportsContext;
  readonly #neighbours: ReportsNeighbours;
  #store?: ReportStore;
  /** 正在写的报告（同一张卡点开两次、两台设备一起点、后台提前写着时又点开，只写一篇）。 */
  readonly #writing = new Set<string>();
  /** 有人在等这张卡的报告（他点开了）：写的时候边写边推。后台提前写、没人等的不推。 */
  readonly #watched = new Set<string>();
  /** 写着的报告到目前为止的样子：写到一半他点开，马上先看到已经写出来的。 */
  readonly #drafts = new Map<string, { markdown: string; plates: (ComposedLayout | null)[] }>();
  /** 提前写报告的那条队：一次最多同时写两篇。 */
  readonly #queue: string[] = [];
  #workers = 0;

  constructor(context: ReportsContext, neighbours: ReportsNeighbours) {
    this.#context = context;
    this.#neighbours = neighbours;
  }

  get store(): ReportStore {
    this.#store ??= new ReportStore(this.#context.sql);
    return this.#store;
  }

  /** 正在写的（编期那边看要不要再排）。 */
  isWriting(key: string): boolean {
    return this.#writing.has(key);
  }

  /** 按 key 找最新的那张卡：主控台上的，或者对话里递出来的。 */
  cardByKey(key: string): Card | undefined {
    const shelved = this.#neighbours.shelfCards(this.#context.clock.now()).find((card) => card.key === key);
    if (shelved) return shelved;
    for (const item of this.#context.feedLog.recent(500).reverse()) {
      if (item.body.type === "card" && item.body.key === key) return item.body as Card;
    }
    return undefined;
  }

  /**
   * 他点开一张卡看详情：这一版写好了（多半是后台提前写好的）就直接回；后台正在写，就接上它，先把已经写出来的推给他；
   * 都没有就现写（fast：材料够就不再补、不开思考，第一段两三秒内出来），边写边发 card_report 给开着的 App。
   * 写不了（超了今天的用量、模型出错）回一句原因，App 退回显示卡上的内容块。
   */
  read(key: string): void {
    const { broadcast, text } = this.#context;
    const card = this.cardByKey(key);
    if (!card) return;
    const job = reportJob(card, this.#context.timezone());
    // 这张卡点开不写报告（到点要做的事、他自己的数）：新版 App 看 CardBody.report 不会来要；老版本来要，回一个空的，它退回内容块。
    if (!job) {
      broadcast({ type: "card_report", key, markdown: "", sources: [], done: true, error: t(text.lang(), "report.failed") });
      return;
    }
    const version = reportVersion(card);
    const saved = this.store.get(key, version);
    if (saved) {
      broadcast({ type: "card_report", key, markdown: saved.markdown, sources: saved.sources, ...(saved.plates ? { plates: saved.plates } : {}), done: true });
      return;
    }
    this.#watched.add(key);
    if (this.#writing.has(key)) {
      const draft = this.#drafts.get(key);
      if (draft?.markdown) broadcast({ type: "card_report", key, markdown: draft.markdown, delta: draft.markdown, offset: 0, sources: [], plates: [...draft.plates], done: false });
      return;
    }
    if (this.#context.budget.overSoftCap()) {
      this.#watched.delete(key);
      broadcast({ type: "card_report", key, markdown: "", sources: [], done: true, error: t(text.lang(), "report.capped") });
      return;
    }
    this.#writing.add(key);
    void this.#write(key, card, version, job, true, this.#context.llm.meter("report"))
      .catch((error: unknown) => {
        log.error("report.failed", { card: key }, error);
        broadcast({ type: "card_report", key, markdown: "", sources: [], done: true, error: t(text.lang(), "report.failed") });
      })
      .finally(() => this.#done(key));
  }

  /**
   * 管理口验收用（/admin/card-report）：今天页上点开有报告的卡，各自这一版写没写好。
   */
  adminList(): { key: string; title: string; job: Job; saved: boolean }[] {
    const timezone = this.#context.timezone();
    return this.#neighbours.shelfCards(this.#context.clock.now()).flatMap((card) => {
      const job = reportJob(card, timezone);
      return card.key && job ? [{ key: card.key, title: card.title, job, saved: this.store.get(card.key, reportVersion(card)) !== undefined }] : [];
    });
  }

  /**
   * 管理口验收用：一张卡这一版的报告。存着的直接回；没有或者 fresh，就照他点开时那样现写一篇（fast），写完存下、回全文。
   * 不推给 App。正在写的回 writing，过一会儿再来取。
   */
  async adminReport(key: string, fresh: boolean): Promise<{ key: string; title?: string; job?: Job; report?: CardReport; writing?: true; error?: string }> {
    const card = this.cardByKey(key);
    if (!card) return { key, error: "没有这张卡" };
    const job = reportJob(card, this.#context.timezone());
    if (!job) return { key, title: card.title, error: "这张卡点开不写报告" };
    const version = reportVersion(card);
    const saved = fresh ? undefined : this.store.get(key, version);
    if (saved) return { key, title: card.title, job, report: saved };
    if (this.#writing.has(key)) return { key, title: card.title, job, writing: true };
    this.#writing.add(key);
    try {
      await this.#write(key, card, version, job, true, this.#context.llm.meter("report"));
    } catch (error) {
      log.error("report.admin_failed", { card: key }, error);
      return { key, title: card.title, job, error: error instanceof Error ? error.message : "写失败了" };
    } finally {
      this.#done(key);
    }
    const report = this.store.get(key, version);
    return report ? { key, title: card.title, job, report } : { key, title: card.title, job, error: "写完没存上" };
  }

  /**
   * 卡放上主控台、一期编好、对话里递出带 key 的 know/decide/keep 卡以后，后台把报告提前写好存着。
   * 他点开时直接是现成的。走后台的预算（proactive-budget.ts 的 report）：先给下一期留出钱，不够就不写，点开时再现写。
   */
  prewrite(keys: string[]): void {
    for (const key of keys) if (!this.#queue.includes(key) && !this.#writing.has(key)) this.#queue.push(key);
    while (this.#workers < 2 && this.#queue.length) {
      this.#workers += 1;
      this.#context.waitUntil(this.#drain().finally(() => (this.#workers -= 1)));
    }
  }

  /** 提前写几篇报告：订阅、免检、测试包（收费没开）都写；试用只写头一张；别的不写（钱留给早晚两期，点开时再现写）。 */
  allowance(): number {
    const billing = this.#context.budget.billing();
    if (!billing.enforced) return Number.POSITIVE_INFINITY;
    return billing.tier === "plus" || billing.tier === "exempt" ? Number.POSITIVE_INFINITY : billing.tier === "trial" ? 1 : 0;
  }

  /**
   * 一期里有报告的卡提前写几篇：最多两篇（PREWRITE_PER_EDITION），头一张总在里面，另一篇挑他最可能点开的
   * （这件事的后验，openChance）；试用只写头一张。写的是完整版；其余的点开时现写（fast，边写边出）。
   */
  prewriteEdition(edition: Edition, now: Date): void {
    const limit = Math.min(this.allowance(), PREWRITE_PER_EDITION);
    if (!limit) return;
    const shelf = this.#neighbours.shelfCards(now);
    const timezone = this.#context.timezone();
    const keys = edition.items.map((item) => item.key).filter((key) => {
      const card = shelf.find((candidate) => candidate.key === key);
      return card !== undefined && reportJob(card, timezone) !== undefined;
    });
    this.prewrite(prewritePicks(keys, this.#neighbours.openChance(now), limit));
  }

  /** 对话里、计划里刚放出去的、点开有报告的卡：订阅、测试包提前写；试用每次只写头一张。 */
  prewriteCards(keys: string[]): void {
    const allowance = this.allowance();
    if (allowance) this.prewrite(keys.slice(0, allowance));
  }

  async #drain(): Promise<void> {
    for (let key = this.#queue.shift(); key !== undefined; key = this.#queue.shift()) {
      try {
        await this.#prewriteOne(key);
      } catch (error) {
        log.error("report.prewrite_failed", { card: key }, error);
      }
    }
  }

  async #prewriteOne(key: string): Promise<void> {
    const card = this.cardByKey(key);
    const job = card ? reportJob(card, this.#context.timezone()) : undefined;
    if (!card || !job || this.#writing.has(key)) return;
    const version = reportVersion(card);
    if (this.store.get(key, version)) return;
    if (this.#context.budget.overSoftCap() || !(await this.#context.budget.mayAct("report", this.#context.clock.now()))) return;
    this.#writing.add(key);
    const prewrite = this.#context.llm.jobMeter("prewrite");
    try {
      await this.#write(key, card, version, job, false, prewrite.meter);
    } finally {
      this.#done(key);
      prewrite.finish();
    }
  }

  #done(key: string): void {
    this.#writing.delete(key);
    this.#watched.delete(key);
    this.#drafts.delete(key);
  }

  async #write(key: string, card: Card, version: string, job: Job, fast: boolean, meter: Meter): Promise<void> {
    const { env, broadcast, text } = this.#context;
    const web = this.#context.web("report");
    const now = this.#context.clock.now();
    const timezone = this.#context.timezone();
    // 材料：这张卡、它所属的线索（后台写这张卡的那条待办记着），线索笔记里查到的原件。
    const thread = this.#neighbours.threadText(key);
    const media = cardMedia(card);
    const material = cardMaterial(card, timezone);
    // 只有讲他自己的数的卡（track）才带：讲睡眠知识的卡提到「心率」，带上他两周的心率，正文就跑去念他的心率了。
    // 讲解、新闻卡只认标题里说到的那个数（「深睡 44 分钟不算少」→ 她的睡眠）。
    const metrics = this.#neighbours.trackedMetrics?.() ?? [];
    const mine = job === "track" ? ownMetrics(material, metrics) : titledMetrics(card.title, metrics);
    const own = ownNumbersText(mine);
    const ownPlate = ownSeriesPlate(mine, material);
    const input = {
      card: material,
      ...(own ? { own } : {}),
      ...(ownPlate ? { ownPlate } : {}),
      devices: this.#neighbours.devices?.() ?? [],
      ...(thread.text ? { thread: thread.text } : {}),
      now,
      timezone,
      language: this.#neighbours.language(),
      job,
      kind: (card.compose?.layout as { kind?: string } | undefined)?.kind ?? "life",
      ...(media ? { media } : {}),
    };
    // 写着的时候四百毫秒最多发一次（新排好一块图时不等）：到目前为止的全文，和比上一次多出来的那一截（delta、offset）。
    // 没人在等（后台提前写）就只记着，他写到一半点开时先把记着的推给他。
    let sentAt = 0;
    let platesSent = 0;
    let sentChars = 0;
    const { report, stats } = await writeCardReport(input, thread.notes, {
      env,
      model: env.SOFY_MODEL,
      meter,
      search: (query) => searchSources(web, query, now, timezone, text.lang()),
      readPage: async (url) => (await readPageText(web, url))?.content ?? null,
      findVideo: async (subject) => (await fetchPlayable(this.#neighbours.region() === "CN" ? { ...subject, cn: true } : subject, webSearch(this.#context.web("video")), now)).media.video,
      onText: (markdown, plates) => {
        this.#drafts.set(key, { markdown, plates });
        if (!this.#watched.has(key)) return;
        const ready = plates.filter(Boolean).length;
        if (Date.now() - sentAt < 400 && ready === platesSent) return;
        sentAt = Date.now();
        platesSent = ready;
        const offset = markdown.length >= sentChars ? sentChars : 0;
        sentChars = markdown.length;
        broadcast({ type: "card_report", key, markdown, delta: markdown.slice(offset), offset, sources: [], plates: [...plates], done: false });
      },
    }, { fast });
    this.store.put(key, version, report);
    if (this.#watched.has(key)) broadcast({ type: "card_report", key, markdown: report.markdown, sources: report.sources, ...(report.plates ? { plates: report.plates } : {}), done: true });
    log.info("reports.written", { key, job, fast, videoAsked: !!stats.videoAsked, video: !!stats.video, chars: report.markdown.length, plates: report.plates?.filter(Boolean).length ?? 0, sources: report.sources.length, found: stats.sources, queries: stats.queries.length, read: stats.read, ms: stats.ms });
  }
}
