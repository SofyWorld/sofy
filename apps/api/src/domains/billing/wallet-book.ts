/**
 * 每个号一个钱包。他自己用的（回话、拍照、技能这些他发起的）和 Sofy 主动做的（规划、日报、心跳、后台查资料、整理记忆）
 * 从同一份额度里扣，界面上只有一个数。为了不让后台吃掉他聊天的那份：Sofy 主动的每天另有小封顶；
 * 池子里给他聊天留着的那份和最后一成，Sofy 主动的不碰，快用完时先停主动、最后才停回话。
 * - 新号：试用一个池子，用完只能看不能聊，不限天数。
 * - 订阅：每个月一个池子（到月重置、不累积）；他自己的用完池子扣加量包，Sofy 主动的不碰加量包。
 *   池子用完以后 Sofy 每天还做一点（早上那期近期），不扣他的。
 *   年付的计费周期是一年，按订阅那天每月切一段，每段一池。
 * - Sofy 主动的每日封顶不看 BILLING_ENFORCED，一直算；池子的部分跟着开关走。
 * - 加量包：买了永不过期（App Store 3.1.1），订阅停了也能用完；删号作废。
 * - 免检：审核号、测试号聊天不限量，Sofy 主动的有兜底的每日封顶。
 * 下面的数都是示例，按你自己的模型成本和定价改。
 * 这个文件不碰 Workers 的东西，Node 里能直接测；存在哪见 wallet.ts。钱一律按人民币元记。
 */

export const WALLET_RULES = {
  trialCny: 1,
  /** 试用里 Sofy 主动的每天最多花多少；试用最后这么多留给他自己聊。 */
  trialSofyDailyCny: 0.2,
  trialChatReserveCny: 0.4,
  /** 订阅每个月一个池子；里面至少这么多留给他自己聊。 */
  plusPeriodCny: 30,
  plusChatShareCny: 16,
  /** 订阅里 Sofy 主动的每天最多花多少；池子见底以后每天还做多少（不扣他的）。 */
  plusSofyDailyCny: 0.6,
  plusSofyAfterPoolCny: 0.2,
  /** 池子最后这一成 Sofy 主动的不碰，留给他自己。 */
  poolTailShare: 0.1,
  /** 余量低于这个就当用完：留一点余地免得扣成负数太多。 */
  emptyBelowCny: 0.005,
  /**
   * 苹果的 7 天免费试用（年付挂的）：还没扣过钱，整个试用期一个 ¥3 的池子，
   * 其中 ¥2 留给他聊；Sofy 主动的每天最多 ¥0.2，池子见底以后不再另做。
   */
  freeTrialPoolCny: 3,
  freeTrialChatShareCny: 2,
  freeTrialSofyDailyCny: 0.2,
  /** 免检号 Sofy 主动的每天最多花多少：只是兜底，正常用碰不到。 */
  exemptSofyDailyCny: 4,
} as const;

/**
 * 每个号的硬上限（上架前的成本护栏）：
 * 他聊的、Sofy 主动的、查资料的，一个号花的所有钱合在一起算，按北京时间的天、自然月累计。
 * 和上面的池子是两回事：池子是卖给他的量，这是兜底，不看收费开没开（BILLING_ENFORCED、TestFlight 都拦）、钱包的账算错了也拦得住。
 * 碰到了：当天（或当月）不再调模型，回话说一句固定的话，第二天（下个月）自己恢复。
 */
export const GUARD_RULES = {
  /** 没付过钱的（试用中、用完了）。TestFlight 上没付钱的号不按试用池拦，也是这个数兜着。 */
  free: { dayCny: 0.4, monthCny: 1.5 },
  /** 苹果免费试用期：池子 ¥3，一天最多花掉三分之一。 */
  freeTrial: { dayCny: 1, monthCny: 4 },
  /** 付过钱的（订阅、加量包）：挡死循环不挡正常用；买了加量包按剩下的往上加。 */
  paid: { dayCny: 6, monthCny: 50 },
  /** 免检（审核号、测试号）。 */
  exempt: { dayCny: 20, monthCny: 300 },
} as const;

export type GuardClass = keyof typeof GUARD_RULES;

/** 订阅的状态，按苹果的说法：正常、宽限期（扣款失败但还能用）、扣款重试（不能用）、过期、退款或撤销。 */
export type SubscriptionStatus = "active" | "grace" | "billing_retry" | "expired" | "revoked";

export interface Subscription {
  productId: string;
  originalTransactionId: string;
  status: SubscriptionStatus;
  /** 这个计费周期从什么时候开始、到什么时候（ISO）。续订时换成新的一段，用量跟着重置。 */
  periodStart: string;
  periodEnd: string;
  autoRenew: boolean;
  environment: "Production" | "Sandbox";
  /** 这一段是苹果的免费试用（还没扣过钱）：池子按 freeTrialPoolCny 算。老钱包没有这一项，当 false。 */
  freeTrial?: boolean;
}

/** 硬上限的账（见 GUARD_RULES）：这一天、这个月一共花了多少，换天、换月清零。 */
export interface GuardSpend {
  day: string;
  daySpent: number;
  month: string;
  monthSpent: number;
}

export interface WalletState {
  trialLeft: number;
  /** 这个月（用量的一段，见 usageWindow）池子里用掉的，他自己的和 Sofy 主动的合在一起（只在有订阅时累计）。名字是以前只记他自己的时候起的。 */
  periodUserSpent: number;
  /** 其中 Sofy 主动的那部分（老钱包没有，当 0）。 */
  periodSofySpent?: number;
  /** 记的是哪一段：换了一段就清零。 */
  periodStart: string | null;
  packLeft: number;
  /** Sofy 主动做的，按北京时间的天累计（池子里扣的和池子见底后我们出的都算）。 */
  sofyDay: string;
  sofySpent: number;
  subscription: Subscription | null;
  exempt: boolean;
  /**
   * 试用是不是这台手机头一回领（防批量注册刷试用，见 device-check.ts）：pending 是新号还没查设备，
   * granted 查过、给了，denied 这台手机以前领过。老钱包没有这一项，当作 granted。
   */
  trialDevice?: "pending" | "granted" | "denied";
  /** 从 App Store 正式版连上过：这个号一律按钱包收费，不看 billing 开关。老钱包没有这一项，当 false。 */
  billed?: boolean;
  /** 硬上限的账，老钱包没有，当没花过。 */
  guard?: GuardSpend;
  /**
   * 送的 Sofy Plus（COMPED_ACCOUNTS 里的号，见 durable/wallet.ts 的 walletStatusFor）：没在订阅也按订阅的量和硬上限算，
   * 用量按北京时间的自然月重置。不是免检，量和付了钱的一样。老钱包没有这一项，当 false。
   */
  comped?: boolean;
}

/** exempt 不限量；plus 订阅中；trial 试用中；pack 没订阅但还有加量包；empty 什么都没了，只能看不能聊。 */
export type Tier = "exempt" | "plus" | "trial" | "pack" | "empty";

/** 钱包现在的样子，App 和 SofyAgent 都看这个。 */
export interface WalletStatus {
  tier: Tier;
  /** 他还能不能和 Sofy 说话（他自己用的那本还有余量）。 */
  canChat: boolean;
  /** Sofy 今天还能不能主动做事（sofyLeft 还有）。 */
  canAct: boolean;
  /** Sofy 主动的今天还能花多少（元），按收费的规矩：每日封顶、池子里给他留的那份、试用用完、订阅停了都算上。BILLING_ENFORCED 开着时照这个拦。 */
  sofyLeft: number;
  /** 只按每日封顶算还能花多少：收费没开时照这个拦（大家都没付钱，池子的规矩不算数，花钱的刹车照样要有）。 */
  sofyTodayLeft: number;
  /** 这个月的订阅用量用了几成（0 到 1），没订阅是 null。 */
  periodUsed: number | null;
  /** 这个月的用量哪天重置（年付也是按月，不是计费周期的结束）。 */
  periodEnd: string | null;
  /** 加量包还剩多少，折成"几个月的用量"给人看。 */
  packMonths: number;
  /** 试用还剩几成（0 到 1），不在试用是 null。 */
  trialLeft: number | null;
  /** 订过 Sofy Plus、现在停了（过期、退款、扣款没成功）：App 用它分清「试用额度用完了」和「Sofy Plus 到期了」。 */
  lapsed: boolean;
  /** 试用还等着查设备：App 看到就生成 DeviceCheck 令牌交给 /me/device。 */
  needsDevice: boolean;
  /** 这个号要按钱包收费（从 App Store 正式版连上过）：billing 开关没开也收。 */
  billed: boolean;
  /** 碰到硬上限了（见 GUARD_RULES）：day 是今天的，month 是这个月的；没碰到是 null。碰到了谁都不调模型。 */
  held: "day" | "month" | null;
  /** 离硬上限还有多少（今天和这个月取小的）：收费没开时 Sofy 主动的照这个拦。 */
  guardLeft: number;
}

export function newWallet(exempt = false): WalletState {
  return { trialLeft: WALLET_RULES.trialCny, periodUserSpent: 0, periodStart: null, packLeft: 0, sofyDay: "", sofySpent: 0, subscription: null, exempt, trialDevice: "pending" };
}

/**
 * 试用现在能不能用。deviceRequired：后端配了 DeviceCheck，新号要查过设备才给；没配时只拦查出来领过的。
 */
export function trialOpen(state: WalletState, deviceRequired: boolean): boolean {
  if (state.trialDevice === "denied") return false;
  return !deviceRequired || state.trialDevice !== "pending";
}

/** 北京时间的日子：Sofy 主动的每日封顶按这个换天。 */
export function chinaDay(at: Date): string {
  return new Date(at.getTime() + 8 * 3600_000).toISOString().slice(0, 10);
}

/** 北京时间的月份（2026-11）：硬上限按这个换月。 */
export function chinaMonth(at: Date): string {
  return chinaDay(at).slice(0, 7);
}

/** 订阅现在算不算有效：正常和宽限期能用，且没过期。 */
export function subscribed(state: WalletState, now: Date): boolean {
  const sub = state.subscription;
  if (!sub || (sub.status !== "active" && sub.status !== "grace")) return false;
  return Date.parse(sub.periodEnd) > now.getTime() || sub.status === "grace";
}

const DAY_MS = 86_400_000;

/** 送的 Sofy Plus 当成哪一段订阅：北京时间这个自然月，按月付的量算。 */
function compedSubscription(now: Date): Subscription {
  const [year, month] = chinaMonth(now).split("-").map(Number) as [number, number];
  const start = new Date(Date.UTC(year, month - 1, 1) - 8 * 3_600_000);
  const end = new Date(Date.UTC(year, month, 1) - 8 * 3_600_000);
  return { productId: "comped", originalTransactionId: "comped", status: "active", periodStart: start.toISOString(), periodEnd: end.toISOString(), autoRenew: true, environment: "Production" };
}

/** 送的号没在订阅时，算账前垫上这个月的那一段（只在算的时候垫，不存）。真订阅着的照真的算。 */
function withComp(state: WalletState, now: Date): WalletState {
  if (!state.comped || subscribed(state, now)) return state;
  return { ...state, subscription: compedSubscription(now) };
}

/** 往后数几个月，日子对不上就落在那个月的最后一天（1 月 31 日加一个月是 2 月 28 日）。按 UTC 算。 */
function addMonths(from: Date, months: number): Date {
  const day = from.getUTCDate();
  const target = new Date(from.getTime());
  target.setUTCDate(1);
  target.setUTCMonth(target.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target;
}

/**
 * 用量按月算：从计费周期开始那天起每月切一段，现在落在哪一段。月付的计费周期本来就是一个月，只有一段；
 * 年付切成十二段。最后一段一直到计费周期结束：苹果的月付周期和按日历加一个月可能差几个小时，
 * 离结束不到一周就不再另起一段，免得月底白送一次重置。
 */
export function usageWindow(sub: Subscription, now: Date): { start: string; end: string } {
  const billingStart = new Date(sub.periodStart);
  const billingEnd = new Date(sub.periodEnd);
  if (Number.isNaN(billingStart.getTime()) || Number.isNaN(billingEnd.getTime())) return { start: sub.periodStart, end: sub.periodEnd };
  let start = billingStart;
  // 年付最多十二段；上限放宽到十年，只是不让坏数据转不出来。
  for (let months = 1; months <= 120; months++) {
    const next = addMonths(billingStart, months);
    if (next.getTime() >= billingEnd.getTime() - 7 * DAY_MS) break;
    if (next.getTime() > now.getTime()) return { start: start.toISOString(), end: next.toISOString() };
    start = next;
  }
  return { start: start.toISOString(), end: billingEnd.toISOString() };
}

function rollOver(state: WalletState, now: Date): WalletState {
  // 试用改小以前开的号（¥2）剩的多于现在的试用，按现在的算。
  let next = state.trialLeft > WALLET_RULES.trialCny ? { ...state, trialLeft: WALLET_RULES.trialCny } : state;
  const day = chinaDay(now);
  if (next.sofyDay !== day) next = { ...next, sofyDay: day, sofySpent: 0 };
  const period = next.subscription ? usageWindow(next.subscription, now).start : null;
  if (period && next.periodStart !== period) next = { ...next, periodStart: period, periodUserSpent: 0, periodSofySpent: 0 };
  const month = chinaMonth(now);
  const guard = next.guard;
  if (!guard || guard.month !== month) next = { ...next, guard: { day, daySpent: 0, month, monthSpent: 0 } };
  else if (guard.day !== day) next = { ...next, guard: { ...guard, day, daySpent: 0 } };
  return next;
}

/** 订阅这一段的池子：苹果免费试用期小得多。 */
function plan(state: WalletState): { pool: number; chatShare: number; sofyDaily: number; afterPool: number } {
  if (state.subscription?.freeTrial) return { pool: WALLET_RULES.freeTrialPoolCny, chatShare: WALLET_RULES.freeTrialChatShareCny, sofyDaily: WALLET_RULES.freeTrialSofyDailyCny, afterPool: 0 };
  return { pool: WALLET_RULES.plusPeriodCny, chatShare: WALLET_RULES.plusChatShareCny, sofyDaily: WALLET_RULES.plusSofyDailyCny, afterPool: WALLET_RULES.plusSofyAfterPoolCny };
}

/** 他算哪一类硬上限。 */
export function guardClass(state: WalletState, now: Date): GuardClass {
  if (state.exempt) return "exempt";
  if (subscribed(state, now)) return state.subscription?.freeTrial ? "freeTrial" : "paid";
  return state.packLeft > WALLET_RULES.emptyBelowCny ? "paid" : "free";
}

/** 硬上限还剩多少、碰到没有（state 要先 rollOver）。付过钱的一个月的上限按加量包剩的往上加。 */
function guardOf(state: WalletState, now: Date): { held: WalletStatus["held"]; left: number } {
  const kind = guardClass(state, now);
  const rules = GUARD_RULES[kind];
  const monthCap = rules.monthCny + (kind === "paid" ? state.packLeft : 0);
  const spent = state.guard ?? { daySpent: 0, monthSpent: 0 };
  const dayLeft = rules.dayCny - spent.daySpent;
  const monthLeft = monthCap - spent.monthSpent;
  const empty = WALLET_RULES.emptyBelowCny;
  const held = monthLeft < empty ? "month" : dayLeft < empty ? "day" : null;
  return { held, left: Math.max(0, Math.min(dayLeft, monthLeft)) };
}

/** 订阅的池子里 Sofy 主动的还能用多少：给他聊天留的那份（他自己还没用到 ¥16 的部分）和最后一成都不碰。 */
function poolRoomForSofy(state: WalletState): number {
  const { pool, chatShare } = plan(state);
  const poolLeft = pool - state.periodUserSpent;
  const chatSpent = state.periodUserSpent - (state.periodSofySpent ?? 0);
  const keep = Math.max(chatShare - chatSpent, pool * WALLET_RULES.poolTailShare);
  return Math.max(0, poolLeft - keep);
}

export function statusOf(input: WalletState, now = new Date(), deviceRequired = false): WalletStatus {
  const state = rollOver(withComp(input, now), now);
  const guard = guardOf(state, now);
  const base = statusByPool(state, now, deviceRequired);
  // 碰到硬上限：谁都不再调模型（收费没开也拦）。
  const held = guard.held !== null;
  return {
    ...base,
    canChat: base.canChat && !held,
    canAct: base.canAct && !held && guard.left > WALLET_RULES.emptyBelowCny,
    sofyLeft: Math.min(base.sofyLeft, guard.left),
    sofyTodayLeft: Math.min(base.sofyTodayLeft, guard.left),
    billed: state.billed === true,
    held: guard.held,
    guardLeft: guard.left,
  };
}

type PoolStatus = Omit<WalletStatus, "billed" | "held" | "guardLeft">;

/** 只按卖给他的量（池子、试用、加量包）算的样子，不看硬上限。 */
function statusByPool(state: WalletState, now: Date, deviceRequired: boolean): PoolStatus {
  const trial = trialOpen(state, deviceRequired) ? state.trialLeft : 0;
  const needsDevice = deviceRequired && state.trialDevice === "pending" && !state.exempt;
  const empty = WALLET_RULES.emptyBelowCny;
  // 加量包只给他自己聊，折成「几个月的聊天」。
  const packMonths = Math.round((state.packLeft / WALLET_RULES.plusChatShareCny) * 10) / 10;
  const exemptToday = Math.max(0, WALLET_RULES.exemptSofyDailyCny - state.sofySpent);
  if (state.exempt) return { tier: "exempt", canChat: true, canAct: exemptToday > empty, sofyLeft: exemptToday, sofyTodayLeft: exemptToday, periodUsed: null, periodEnd: null, packMonths, trialLeft: null, lapsed: false, needsDevice: false };
  if (subscribed(state, now)) {
    const terms = plan(state);
    const poolLeft = terms.pool - state.periodUserSpent;
    const room = poolRoomForSofy(state);
    const today = Math.max(0, terms.sofyDaily - state.sofySpent);
    // 池子里还有给 Sofy 的就照每日封顶；没有了（他聊得多，剩下的都是他的）每天还做一点，算我们的（免费试用期不做）。
    const sofyLeft = room > empty ? Math.min(today, room) : Math.max(0, terms.afterPool - state.sofySpent);
    return {
      tier: "plus",
      canChat: poolLeft + state.packLeft > empty,
      canAct: sofyLeft > empty,
      sofyLeft,
      sofyTodayLeft: today,
      periodUsed: Math.min(1, Math.max(0, state.periodUserSpent / terms.pool)),
      periodEnd: state.subscription ? usageWindow(state.subscription, now).end : null,
      packMonths,
      trialLeft: null,
      lapsed: false,
      needsDevice: false,
    };
  }
  // 订阅停了：先用试用剩的，再用加量包（买了不过期）。Sofy 主动的只从试用里出，最后那点留给他聊。
  const userLeft = trial + state.packLeft;
  const tier: Tier = trial > empty ? "trial" : userLeft > empty ? "pack" : "empty";
  const trialToday = Math.max(0, WALLET_RULES.trialSofyDailyCny - state.sofySpent);
  const sofyLeft = Math.max(0, Math.min(trialToday, trial - WALLET_RULES.trialChatReserveCny));
  return {
    tier,
    canChat: userLeft > empty,
    canAct: sofyLeft > empty,
    sofyLeft,
    sofyTodayLeft: trialToday,
    periodUsed: null,
    periodEnd: null,
    packMonths,
    trialLeft: trial > empty ? Math.min(1, trial / WALLET_RULES.trialCny) : null,
    lapsed: state.subscription !== null,
    needsDevice,
  };
}

/** 扣一笔。user：他自己用的；sofy：Sofy 主动做的。返回扣完的钱包。 */
export function charge(input: WalletState, book: "user" | "sofy", cny: number, now = new Date(), deviceRequired = false): WalletState {
  if (!(cny > 0)) return input;
  const comp = withComp(input, now);
  const next = chargeIn(comp, book, cny, now, deviceRequired);
  // 垫上的那一段不存：存回原来的订阅（没有就是 null）。
  return comp === input ? next : { ...next, subscription: input.subscription };
}

function chargeIn(input: WalletState, book: "user" | "sofy", cny: number, now: Date, deviceRequired: boolean): WalletState {
  const rolled = rollOver(input, now);
  // 硬上限的账：谁的钱、哪一本都记（免检号也记）。
  const guard = rolled.guard!;
  const state: WalletState = { ...rolled, guard: { ...guard, daySpent: guard.daySpent + cny, monthSpent: guard.monthSpent + cny } };
  // 免检号聊天不扣，Sofy 主动的记着（每日封顶照样算）。
  if (state.exempt) return book === "sofy" ? { ...state, sofySpent: state.sofySpent + cny } : state;
  const open = trialOpen(state, deviceRequired);
  if (book === "sofy") {
    const next = { ...state, sofySpent: state.sofySpent + cny };
    if (subscribed(state, now)) {
      // 从池子里给 Sofy 的那部分扣，扣不下的算我们的；不碰加量包。
      const fromPool = Math.min(poolRoomForSofy(state), cny);
      return fromPool > 0 ? { ...next, periodUserSpent: state.periodUserSpent + fromPool, periodSofySpent: (state.periodSofySpent ?? 0) + fromPool } : next;
    }
    return open ? { ...next, trialLeft: Math.max(0, next.trialLeft - cny) } : next;
  }
  if (subscribed(state, now)) {
    const periodLeft = Math.max(0, plan(state).pool - state.periodUserSpent);
    const fromPeriod = Math.min(periodLeft, cny);
    return { ...state, periodUserSpent: state.periodUserSpent + fromPeriod, packLeft: Math.max(0, state.packLeft - (cny - fromPeriod)) };
  }
  const fromTrial = open ? Math.min(state.trialLeft, cny) : 0;
  return { ...state, trialLeft: state.trialLeft - fromTrial, packLeft: Math.max(0, state.packLeft - (cny - fromTrial)) };
}

/** 加量包能加多少用量（只给他自己聊）：小包 ¥16（约一个月的聊天），大包 ¥48（约三个月）。 */
export const PACKS: Record<string, number> = {
  "com.example.sofy.pack.small": 16,
  "com.example.sofy.pack.large": 48,
};

/** 苹果交易是不是免费试用（还没扣过钱，见 billing.ts）：offerDiscountType 是 FREE_TRIAL，或者首次优惠（offerType 1）价钱是 0。 */
export function isFreeTrial(info: { offerType?: number; offerDiscountType?: string; price?: number }): boolean {
  if (info.offerDiscountType === "FREE_TRIAL") return true;
  return info.offerType === 1 && info.price === 0;
}

export const SUBSCRIPTION_PRODUCTS = ["com.example.sofy.plus.monthly", "com.example.sofy.plus.yearly"] as const;
