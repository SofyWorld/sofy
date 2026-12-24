import type { EditMetricMessage, ServerMessage } from "@sofy/protocol";
import { localDay } from "@sofy/memory";
import { requestToolCall } from "../../platform/llm.ts";
import { log } from "../../platform/log.ts";
import type { AgentContext } from "../kernel/context.ts";
import { composeNow } from "../shelf/cards/compose.ts";
import { judgeLong, LONG_TOOL, longMessages } from "../shelf/cards/compose-long.ts";
import { editMetric } from "./edit-metric.ts";
import type { HealthStore } from "./health.ts";
import { TrackedStore, type LedgerEntry } from "./tracked.ts";
import { addDays, type CustomDef, type CustomEntry } from "./custom-metrics.ts";

/**
 * 他在长期里看的数（见 tracked.ts）：发给 App 的那一页、
 * 他在页面上改一块、要重排的方块交给模型排。「正在排」以前是 SofyAgent 上的 layingOutLong，现在只在这里。
 */

type TrackedContext = Pick<AgentContext, "userId" | "env" | "storage" | "clock" | "timezone" | "text" | "broadcast" | "budget" | "llm" | "waitUntil">;

export class TrackedService {
  readonly #context: TrackedContext;
  readonly #health: () => HealthStore;
  #store: TrackedStore | undefined;
  #layingOut = false;
  /** 账变了（记了一笔、改了、手表推了新数）：引用了账上数的卡要不要重写由编一期那边判（EditionService.ledgerChanged）。 */
  readonly #changed: (() => void) | undefined;

  constructor(context: TrackedContext, health: () => HealthStore, changed?: () => void) {
    this.#context = context;
    this.#health = health;
    this.#changed = changed;
  }

  get store(): TrackedStore {
    this.#store ??= new TrackedStore(this.#context.storage);
    return this.#store;
  }

  /** 他自己的数账上现在是多少（tracked.ts 的 ledger），写卡时给模型看。 */
  ledger(): string {
    return this.store.ledger(this.#health(), localDay(this.#context.clock.now(), this.#context.timezone()));
  }

  /** 账上每一块的明细（卡引用了哪几块数、账变没变按它比）。 */
  ledgerEntries(): LedgerEntry[] {
    return this.store.ledgerEntries(this.#health(), localDay(this.#context.clock.now(), this.#context.timezone()));
  }

  /** 管理口查账（只读）：他自己报的每一块的定义、近 30 天一笔笔原样（日子、数、名目），和写卡用的那份账。 */
  adminLedger(): { defs: CustomDef[]; log: Record<string, CustomEntry[]>; entries: LedgerEntry[]; ledger: string } {
    const today = localDay(this.#context.clock.now(), this.#context.timezone());
    const from = addDays(today, -29);
    const defs = this.store.custom.all();
    return { defs, log: Object.fromEntries(defs.map((def) => [def.id, this.store.custom.entries(def.id, from, today)])), entries: this.ledgerEntries(), ledger: this.ledger() };
  }

  /**
   * 管理口在测试号上造账（/admin/seed-ledger）：一块按名目分的「记账」（c_test_spend），给的几天先清掉再照给的记，
   * 再和账变了一样通知（会排一次对账）。只给测试号用，验「改一笔账，卡跟着变」。
   */
  seedLedger(entries: { day: string; value: number; label?: string }[]): LedgerEntry[] {
    const now = this.#context.clock.now();
    const today = localDay(now, this.#context.timezone());
    const id = "c_test_spend";
    if (!this.store.custom.get(id)) this.store.custom.put({ id, name: "记账", unit: "元", kind: "total", better: "down", target: null, split: true, tone: "life", object: "coins", createdAt: now.toISOString() });
    this.store.add(this.#health(), today, id);
    for (const day of new Set(entries.map((entry) => entry.day))) this.store.custom.clearDay(id, day);
    for (const entry of entries) this.store.custom.log(id, entry.day, entry.value, entry.label ?? null, now);
    this.broadcast();
    return this.ledgerEntries();
  }

  message(): ServerMessage {
    // 名字跟着对话的语言走，和系统小字一样（很多中文用户的手机设成英文）。
    return this.store.message(this.#health(), this.#context.clock.now(), this.#context.timezone(), this.#context.text.lang());
  }

  /** 要看的数改了、手表推了新数据：开着的 App 都换上新的，要重排的方块在后台排（排好再发一次）。 */
  broadcast(): void {
    this.#context.broadcast(this.message());
    this.#changed?.();
    this.#context.waitUntil(this.layout(this.#context.clock.now()));
  }

  /** 他在长期页改一块数：改名、提醒线、换个看法、不看了。和 track_metric 改的是同一份。改不了返回原因，页面由调用的一方换回去。 */
  edit(message: EditMetricMessage): string | null {
    const refused = editMetric(this.store, this.#health(), localDay(this.#context.clock.now(), this.#context.timezone()), message);
    if (refused) {
      log.info("tracked.edit_refused", { user: this.#context.userId, action: message.action, reason: refused });
      return refused;
    }
    this.broadcast();
    return null;
  }

  /**
   * 长期里要重排的几块一次排完（见 cards/compose-long.ts、TrackedStore.layoutJobs）：一次调用，不开思考。
   * 过了检查的存下、发给 App；没过的记下这份信息，同样的不再排，App 照旧画规则方块。排不出来不影响别的。
   */
  async layout(now: Date): Promise<void> {
    const { budget, env, timezone } = this.#context;
    if (this.#layingOut || budget.overSoftCap()) return;
    const jobs = this.store.layoutJobs(this.#health(), now, timezone(), this.#context.text.lang());
    if (!jobs.length || !(await budget.mayAct("layout", now))) return;
    this.#layingOut = true;
    try {
      const raw = await requestToolCall(env.SOFY_MODEL, env, { messages: longMessages(jobs.map((job) => job.input), composeNow(now, timezone())), tools: [LONG_TOOL], noThinking: true, meter: this.#context.llm.meter("layout") }, LONG_TOOL.function.name);
      const parsed = JSON.parse(raw) as { cards?: unknown[] };
      let kept = 0;
      for (const job of jobs) {
        const entry = (parsed.cards ?? []).find((card) => card && typeof card === "object" && (card as { key?: unknown }).key === job.view.id);
        const judged = judgeLong(entry, job.view, job.facts, job.input);
        const choice = "choice" in judged ? judged.choice : null;
        if (choice) kept += 1;
        else log.warn("layout.rejected", { view: job.view.id, reason: "reason" in judged ? judged.reason.split("（")[0] : "" });
        this.store.saveLayout(job.view.id, choice, job.basis, now);
      }
      log.info("layout.long_composed", { user: this.#context.userId, kept, total: jobs.length });
      if (kept) this.#context.broadcast(this.message());
    } catch (error) {
      log.error("layout.long", {}, error);
    } finally {
      this.#layingOut = false;
    }
  }
}
