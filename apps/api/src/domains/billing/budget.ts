import { USD_TO_CNY } from "@sofy/memory";
import type { KnownFlag } from "../../platform/flags.ts";
import { log } from "../../platform/log.ts";
import type { AgentContext } from "../kernel/context.ts";
import type { TraceKind } from "../ops/trace.ts";
import { budgetAllows, BUDGET_RULES, estimateCny, type BudgetUse } from "./proactive-budget.ts";
import type { SpendCategory, SpendEntry } from "./spend-book.ts";
import type { WalletStatus } from "./wallet-book.ts";

/**
 * 今天还能花多少：每人每天的软上限、全站的硬上限、钱包、Sofy 主动的那份够不够。
 * 上架前补的成本护栏：每个号的硬上限（钱包的 held）、免费用户一起的日预算和总闸（freeStopped）、
 * 所有模型和搜索调用发出去之前都问一声 blocked。
 * 钱包最近一次的样子和全站踩没踩刹车以前是 SofyAgent 上的两个字段，现在只在这里。
 */

/** 一个人一天花到这么多美元以后，表情和排卡这类锦上添花的调用先停，回话照常（线上可用 DAILY_SOFT_CAP_USD 改）。 */
export const DAILY_SOFT_CAP_USD = 1;

/**
 * 哪种主动的事归哪个熔断管（见 flags.ts）：后台想事情（计划、心跳、兴趣、后台搜索）和到点说的话归 proactive，
 * 编期归 edition，长期方块的排版归 cards。Sofy 自己开口的那几种另外在回话排队时拦，后台写好的卡在 runAgendaItem 拦。
 */
const BREAKERS: Partial<Record<BudgetUse, KnownFlag>> = { plan: "proactive", insight: "proactive", glance: "proactive", search: "proactive", speak: "proactive", edition: "edition", layout: "cards", report: "cards" };

/** 全站的刹车（spend.ts 的 SpendLedger.caps）：capped 是全站到了顶，free 是没付钱的那些人一起到了顶。 */
export interface CapState {
  capped: boolean;
  freeCapped: boolean;
}

export interface BudgetNeighbours {
  /** 全站和免费用户今天踩没踩刹车（spend.ts 的 SpendLedger）。 */
  caps(): Promise<CapState>;
  /** 钱包现在的样子（wallet.ts 的 Wallet）。 */
  walletStatus(): Promise<WalletStatus>;
  /** 把钱包设成免检（EXEMPT_ACCOUNTS 里的号，见 refresh），交回设完的样子。 */
  setExempt(): Promise<WalletStatus>;
  /** 从钱包的一本里扣一笔，交回扣完的样子。 */
  charge(book: "user" | "sofy", cny: number): Promise<WalletStatus>;
  /** 运行时开关（熔断、按钱包收费）对他开不开。 */
  flagOn(name: KnownFlag): boolean;
  /** 今天花了多少美元（trace.ts）。 */
  spentToday(): number;
  /** 某一类最近几次各花了多少美元（估下一次要多少）。 */
  recentCosts(kind: TraceKind): number[];
  /** 今天晚上那期还要编（他这几天在用、这一期还没编）：想别的之前给它留出钱。 */
  eveningEditionAhead(now: Date): boolean;
}

type BudgetContext = Pick<AgentContext, "userId" | "env" | "waitUntil">;

export class BudgetService {
  readonly #context: BudgetContext;
  readonly #neighbours: BudgetNeighbours;
  /** 钱包最近一次的样子（见 wallet-book.ts）：开机时取一次，之后每扣一笔换成扣完的。 */
  #wallet: WalletStatus | null = null;
  /**
   * 全站今天花到了硬上限（见 spend.ts 的 record）：每记一笔账顺手更新，打开 App 时也取一次。
   * 到了以后 Sofy 对所有人都不再主动，没付钱的号也不能再聊；这一条不看 BILLING_ENFORCED，是兜底的刹车。
   */
  #globalCapped = false;
  /** 没付钱的那些人今天一起花到了顶，或者 DeepSeek 余额快见底了（见 spend.ts 的 caps）：没付钱的号先停。 */
  #freeCapped = false;

  constructor(context: BudgetContext, neighbours: BudgetNeighbours) {
    this.#context = context;
    this.#neighbours = neighbours;
  }

  get wallet(): WalletStatus | null {
    return this.#wallet;
  }

  get globalCapped(): boolean {
    return this.#globalCapped;
  }

  /** 记完一笔账，全局账本说了全站踩没踩刹车。 */
  noteCaps(caps: CapState): void {
    this.#globalCapped = caps.capped;
    this.#freeCapped = caps.freeCapped;
  }

  /**
   * 按钱包收费：运行时开关 billing（默认照旧看 BILLING_ENFORCED，见 flags.ts），或者这个号从 App Store 正式版连上过（钱包的 billed）。
   * 正式版用户不看开关，免得上架那天忘了开、或者开关被误关，免费用户就没了额度。
   */
  get billingEnforced(): boolean {
    return this.#wallet?.billed === true || this.#neighbours.flagOn("billing");
  }

  /** 碰到了每个号的硬上限（wallet-book.ts 的 GUARD_RULES）：今天的还是这个月的。不看收费开没开。 */
  get held(): "day" | "month" | null {
    return this.#wallet?.held ?? null;
  }

  /** 用量用完了：不调模型，Sofy 用一句固定的话说明。开了按钱包收费时额度用完算；碰到硬上限一直算。 */
  get usedUp(): boolean {
    if (this.held) return true;
    return this.billingEnforced && this.#wallet?.canChat === false;
  }

  /** 没付钱的号今天先停：免费用户一起到了顶、余额快见底，或者手动拉了免费用户的总闸（运行时开关 free_tier）。 */
  get freeStopped(): boolean {
    if (!this.unpaid) return false;
    return this.#globalCapped || this.#freeCapped || !this.#neighbours.flagOn("free_tier");
  }

  /**
   * 这一类调用现在能不能调模型（llm.ts 的 Meter.held、web.ts 的 WebAccess.held 在发出去之前问）：不能就交回原因。
   * 所有花钱的路都从这两处出去，拍照、交给 Sofy、技能这些不经过回话排队的也拦得住。
   * 碰到硬上限的、没付钱又踩了刹车的，什么都不调；全站踩了刹车，付过钱的只留他自己发起的（回他的话、拍照这些）。
   */
  blocked(category: SpendCategory): string | undefined {
    if (this.held) return `held:${this.held}`;
    if (this.freeStopped) return "free_stopped";
    if (this.#globalCapped && category !== "live") return "global_capped";
    return undefined;
  }

  /**
   * 今天花到上限了：锦上添花的调用先停。开了按钱包收费后，他的额度用完了也算。Sofy 主动的钱够不够另外看（mayAct），
   * 不在这里：Sofy 主动的到顶了，他自己要的卡、技能照做。
   */
  get overSoftCap(): boolean {
    if (this.#globalCapped || this.freeStopped) return true;
    if (this.usedUp) return true;
    const cap = Number(this.#context.env.DAILY_SOFT_CAP_USD ?? NaN);
    return this.#neighbours.spentToday() >= (Number.isFinite(cap) && cap > 0 ? cap : DAILY_SOFT_CAP_USD);
  }

  /** 没付钱的号：试用中、什么都没了，或者还没取到钱包。订阅、加量包、免检的号照常。 */
  get unpaid(): boolean {
    return !this.#wallet || this.#wallet.tier === "trial" || this.#wallet.tier === "empty";
  }

  /** 收费开没开、他是哪一档（钱包）：决定后台替他提前做多少。 */
  billing(): { enforced: boolean; tier?: string } {
    return { enforced: this.billingEnforced, ...(this.#wallet?.tier ? { tier: this.#wallet.tier } : {}) };
  }

  async refresh(): Promise<WalletStatus | null> {
    try {
      this.noteCaps(await this.#neighbours.caps());
    } catch (error) {
      log.error("spend.global_cap", {}, error);
    }
    try {
      this.#wallet = await this.#neighbours.walletStatus();
      // 配置里写着免检的号：钱包还不是免检就设上。写在配置里，不靠谁去管理口点一下。
      if (this.#wallet.tier !== "exempt" && exemptByConfig(this.#context.env, this.#context.userId)) {
        this.#wallet = await this.#neighbours.setExempt();
        log.info("wallet.exempt_by_config", { user: this.#context.userId });
      }
    } catch (error) {
      log.error("wallet.status", {}, error);
    }
    return this.#wallet;
  }

  /** 记一笔花费的同时扣钱包：他发起的（回话、拍照、表情……）扣他的用量，其余是 Sofy 主动做的。发出去不等。 */
  charge(entries: SpendEntry[]): void {
    const user = entries.filter((entry) => entry.category === "live").reduce((sum, entry) => sum + entry.cny, 0);
    const sofy = entries.filter((entry) => entry.category !== "live").reduce((sum, entry) => sum + entry.cny, 0);
    for (const [book, cny] of [["user", user], ["sofy", sofy]] as const) {
      if (cny <= 0) continue;
      this.#context.waitUntil(
        this.#neighbours
          .charge(book, cny)
          .then((status) => {
            this.#wallet = status;
          })
          .catch((error: unknown) => log.error("wallet.charge", {}, error)),
      );
    }
  }

  /**
   * Sofy 主动做这一件，今天的钱够不够（见 proactive-budget.ts）。收费开着照钱包的规矩（池子里给他留的那份不碰），没开只看每日封顶；
   * 两样都不看 BILLING_ENFORCED 开没开，一直拦。钱包没取过，或者按手上的样子不够（可能已经换了天），先重取一次再看。
   */
  async mayAct(use: BudgetUse, now: Date): Promise<boolean> {
    // 熔断（运行时开关，见 flags.ts）：后台想事情、编期、排卡关着就不做。
    const breaker = BREAKERS[use];
    if (breaker && !this.#neighbours.flagOn(breaker)) {
      log.warn("breaker.held", { user: this.#context.userId, breaker, use });
      return false;
    }
    if (!this.#wallet || !this.fits(use, now)) await this.refresh();
    // 全站、免费用户踩了刹车，碰到了硬上限：Sofy 主动的一律不做。
    const blocked = this.blocked("proactive");
    if (blocked) {
      log.warn("budget.proactive_blocked", { user: this.#context.userId, use, reason: blocked });
      return false;
    }
    if (this.fits(use, now)) return true;
    log.warn("budget.proactive_short", { user: this.#context.userId, use, leftCny: this.sofyLeft ?? null });
    return false;
  }

  /** 不取钱包，按手上的样子看够不够（他打开 App 当面说一句时用，不等）。钱包取不到时不拦，还有每人每天的软上限和全站上限兜着。 */
  fits(use: BudgetUse, now: Date): boolean {
    const left = this.sofyLeft;
    if (left === undefined) return true;
    const cny = (kind: TraceKind) => this.#neighbours.recentCosts(kind).map((cost) => cost * USD_TO_CNY);
    return budgetAllows(use, {
      left,
      planCny: estimateCny(cny("plan"), BUDGET_RULES.defaultPlanCny),
      editionCny: estimateCny(cny("edition"), BUDGET_RULES.defaultEditionCny),
      insightCny: estimateCny(cny("insight"), BUDGET_RULES.defaultInsightCny),
      reportCny: estimateCny(cny("prewrite"), BUDGET_RULES.defaultReportCny),
      editionAhead: this.#neighbours.eveningEditionAhead(now),
    });
  }

  /**
   * Sofy 主动做事还能花多少。收费没开（测试包）时不按钱包拦：试用的每日封顶只有一点点，编一期早报就用完，
   * 长期排版、计划就跑不起来。这时只剩每人每天的软上限和全站上限兜着。
   */
  get sofyLeft(): number | undefined {
    if (!this.#wallet) return undefined;
    // 收费没开时只剩硬上限兜着。
    // 免检号的硬上限很宽，等于不拦：后台另按免检号的每日封顶（WALLET_RULES.exemptSofyDailyCny）兜底，
    // 正常用碰不到。
    if (!this.billingEnforced) return this.#wallet.tier === "exempt" ? Math.min(this.#wallet.guardLeft, this.#wallet.sofyTodayLeft) : this.#wallet.guardLeft;
    return this.#wallet.sofyLeft;
  }
}

/** EXEMPT_ACCOUNTS（wrangler.jsonc 的 vars，逗号分开的账号 id）里有没有这个号。 */
export function exemptByConfig(env: Pick<Env, "EXEMPT_ACCOUNTS">, userId: string): boolean {
  return listed(env.EXEMPT_ACCOUNTS, userId);
}

/** COMPED_ACCOUNTS（wrangler.jsonc 的 vars，逗号分开的账号 id）里有没有这个号：送他 Sofy Plus，不用订阅（见 wallet-book.ts 的 comped）。 */
export function compedByConfig(env: Pick<Env, "COMPED_ACCOUNTS">, userId: string): boolean {
  return listed(env.COMPED_ACCOUNTS, userId);
}

function listed(list: string | undefined, userId: string): boolean {
  return (list ?? "")
    .split(",")
    .map((id) => id.trim().toLowerCase())
    .includes(userId.toLowerCase());
}
