/**
 * 全站的刹车（上架前的成本护栏）。
 * 每个号自己的硬上限在钱包里（wallet-book.ts 的 GUARD_RULES），这里管所有人加起来：
 * - 全站一天的预算：记上的和 DeepSeek 余额实际掉的取大的（记漏的也算进去）。
 *   到了以后 Sofy 对谁都不再主动，没付钱的号停到明天，付过钱的照常聊。
 * - 免费用户一天的预算：没付钱的号（试用中、用完了）一起花到了顶，没付钱的号停到明天。挡批量注册刷试用和上架头几天的涌入。
 * - 余额见底：低于第一条线先停没付钱的号，低于第二条线 Sofy 主动的全停，剩下的钱留给付过钱的人聊天，不让余额扣成负数整站停掉。
 * 这个文件不碰 Workers 的东西，Node 里能直接测。钱按人民币元。
 */

export interface SiteCapLimits {
  /** 全站一天最多花多少。 */
  dailyCny: number;
  /** 没付钱的号一天一共最多花多少。 */
  freeDailyCny: number;
  /** DeepSeek 余额低于这个，没付钱的号先停。 */
  freeBalanceFloorCny: number;
  /** DeepSeek 余额低于这个，Sofy 主动的全停，只留付过钱的人聊天。 */
  stopBalanceFloorCny: number;
  /** 一个号一天花到这么多就提醒一声（不拦，拦的是钱包的硬上限）。 */
  userAlertCny: number;
}

export const DEFAULT_SITE_CAPS: SiteCapLimits = {
  dailyCny: 60,
  freeDailyCny: 10,
  freeBalanceFloorCny: 10,
  stopBalanceFloorCny: 4,
  userAlertCny: 6,
};

type CapEnv = Partial<Pick<Env, "GLOBAL_DAILY_CAP_CNY" | "FREE_DAILY_CAP_CNY" | "BALANCE_FREE_FLOOR_CNY" | "BALANCE_STOP_FLOOR_CNY">>;

/** 线上能用环境变量改（不发版）；没设、设错了用默认。 */
export function siteCapsFrom(env: CapEnv): SiteCapLimits {
  const read = (raw: string | undefined, fallback: number) => {
    const value = Number(raw);
    return raw && Number.isFinite(value) && value >= 0 ? value : fallback;
  };
  return {
    ...DEFAULT_SITE_CAPS,
    dailyCny: read(env.GLOBAL_DAILY_CAP_CNY, DEFAULT_SITE_CAPS.dailyCny),
    freeDailyCny: read(env.FREE_DAILY_CAP_CNY, DEFAULT_SITE_CAPS.freeDailyCny),
    freeBalanceFloorCny: read(env.BALANCE_FREE_FLOOR_CNY, DEFAULT_SITE_CAPS.freeBalanceFloorCny),
    stopBalanceFloorCny: read(env.BALANCE_STOP_FLOOR_CNY, DEFAULT_SITE_CAPS.stopBalanceFloorCny),
  };
}

/** 账本上今天的几个数。 */
export interface SiteSpend {
  /** 今天记上的（不算评测）。 */
  recorded: number;
  /** 今天余额实际掉了多少。 */
  balanceDrop: number;
  /** 今天没付钱的号一共花了多少。 */
  free: number;
  /** 最近一次查到的余额，没查过是 null。 */
  balance: { cny: number; available: boolean } | null;
}

export type CapReason = "daily" | "free_daily" | "balance_free" | "balance_stop";

export interface SiteCaps {
  /** 全站踩了刹车：Sofy 主动的全停，没付钱的号停。 */
  capped: boolean;
  /** 没付钱的号停（全站踩了刹车也算）。 */
  freeCapped: boolean;
  /** 为什么（看板和提醒里说）。 */
  reasons: CapReason[];
}

export function siteCaps(spend: SiteSpend, limits: SiteCapLimits): SiteCaps {
  const reasons: CapReason[] = [];
  const spent = Math.max(spend.recorded, spend.balanceDrop);
  if (spent >= limits.dailyCny) reasons.push("daily");
  // 余额用不了（欠费）和低于第二条线一样处理；没查到过余额不拦，有每天的预算兜着。
  if (spend.balance && (!spend.balance.available || spend.balance.cny < limits.stopBalanceFloorCny)) reasons.push("balance_stop");
  const capped = reasons.length > 0;
  if (spend.free >= limits.freeDailyCny) reasons.push("free_daily");
  if (spend.balance && spend.balance.cny < limits.freeBalanceFloorCny && !reasons.includes("balance_stop")) reasons.push("balance_free");
  return { capped, freeCapped: capped || reasons.length > 0, reasons };
}

const yuan = (value: number) => `¥${value.toFixed(2)}`;

/**
 * 踩了哪个刹车、免费用户的预算快用完了、哪个号今天花得特别多。
 */
export function siteCapAlerts(spend: SiteSpend, limits: SiteCapLimits, topUser: { user: string; cny: number } | null): { key: string; message: string }[] {
  const caps = siteCaps(spend, limits);
  const alerts: { key: string; message: string }[] = [];
  const spent = Math.max(spend.recorded, spend.balanceDrop);
  if (caps.reasons.includes("daily")) alerts.push({ key: "cap:daily", message: `全站今天花了 ${yuan(spent)}，到了 ${yuan(limits.dailyCny)} 的上限：Sofy 主动的全停，没付钱的号停到明天，付过钱的照常聊` });
  if (caps.reasons.includes("balance_stop")) alerts.push({ key: "cap:balance-stop", message: `DeepSeek 余额 ${yuan(spend.balance?.cny ?? 0)}，低于 ${yuan(limits.stopBalanceFloorCny)}：Sofy 主动的全停，只留付过钱的人聊天，去充值` });
  if (caps.reasons.includes("balance_free")) alerts.push({ key: "cap:balance-free", message: `DeepSeek 余额 ${yuan(spend.balance?.cny ?? 0)}，低于 ${yuan(limits.freeBalanceFloorCny)}：没付钱的号先停，充值后自动恢复` });
  if (caps.reasons.includes("free_daily")) alerts.push({ key: "cap:free-daily", message: `没付钱的号今天一共花了 ${yuan(spend.free)}，到了 ${yuan(limits.freeDailyCny)} 的上限，停到明天` });
  else if (spend.free >= limits.freeDailyCny * 0.8) alerts.push({ key: "cap:free-near", message: `没付钱的号今天一共花了 ${yuan(spend.free)}，快到 ${yuan(limits.freeDailyCny)} 的上限了` });
  if (topUser && topUser.cny >= limits.userAlertCny) alerts.push({ key: "cap:user", message: `有个号今天花了 ${yuan(topUser.cny)}（${topUser.user.slice(0, 8)}），看看是不是哪里在打转` });
  return alerts;
}
