/**
 * Sofy 主动的那本账今天还剩多少，够不够这一次
 * 钱包按天给一个封顶（wallet-book.ts 的 sofyLeft），这里决定先花在哪：
 * - 近期的一期（早晚各一次）是正经产品，余量还够半期就编，编完略超一点不要紧（以前只要还剩一点就编，
 *   体验号一天的封顶很小，一期加上想兴趣就花掉两三倍）。
 * - 编一期前想兴趣（insight）是锦上添花：想完还要剩得下半期才想；还一个兴趣都没有时它是这一期的底子，跟着这一期走，不另外看。
 * - 别的认真想（聊完、查到新东西、打开 App 时的重想）和想之前看的那一眼，要先给今天下一期留出钱，留不出就不想。
 *   只留下一期、不留两期：留两期的话聊完就再也想不了，跟进他托付的事比晚上那期更要紧。
 * - 后台查资料、说一句已经排好的话很便宜，还有余量就做。
 * 到顶以后什么模型都不调，到点的待办里不调模型的（写好的卡、收卡）照做。整理记忆不归这里管：那是他说过的话，不记会忘。
 * 这个文件不碰 Workers 的东西，Node 里能直接测。钱按人民币元。
 */

export type BudgetUse = "edition" | "insight" | "plan" | "glance" | "search" | "speak" | "layout" | "report";

export const BUDGET_RULES = {
  /** 余量低于这个就当到顶了（和钱包的 emptyBelowCny 一样）。 */
  emptyBelowCny: 0.005,
  /** 还没有花费记录时，一次认真想、一期各按多少估（一期要多想一步兴趣）。 */
  defaultPlanCny: 0.08,
  defaultEditionCny: 0.1,
  defaultInsightCny: 0.04,
  /** 提前写一篇卡的报告。 */
  defaultReportCny: 0.045,
  /** 一期要剩得下多少才编：估值的这么多（超也只超这么多）。 */
  editionShare: 0.5,
  /** 看一眼不开思考。 */
  glanceCny: 0.003,
  /** 估出来的单次花费夹在这个范围里，免得一两次异常把估值带偏。 */
  minEstimateCny: 0.02,
  maxEstimateCny: 0.25,
} as const;

export interface BudgetContext {
  /** 今天还剩多少，null 是不限（免检号）。 */
  left: number | null;
  /** 一次认真想、一期、想一次兴趣大约花多少。 */
  planCny: number;
  editionCny: number;
  insightCny: number;
  /** 提前写一篇报告大约花多少（没给按默认）。 */
  reportCny?: number;
  /** 今天还有一期没编（他这几天没来就没有）。 */
  editionAhead: boolean;
}

/** 这一次要多少钱才做：认真想和看一眼要先给下一期留出钱。 */
export function budgetNeed(use: BudgetUse, context: Omit<BudgetContext, "left">): number {
  const reserve = context.editionAhead ? context.editionCny : 0;
  switch (use) {
    case "edition":
      return Math.max(BUDGET_RULES.emptyBelowCny, context.editionCny * BUDGET_RULES.editionShare);
    case "insight":
      return context.insightCny + context.editionCny * BUDGET_RULES.editionShare;
    case "search":
    case "speak":
      return BUDGET_RULES.emptyBelowCny;
    case "plan":
      return context.planCny + reserve;
    case "layout":
      // 排长期的方块不开思考，和看一眼差不多；先给下一期留出钱。
      return BUDGET_RULES.glanceCny + reserve;
    case "report":
      // 提前写卡的报告（他点开就是现成的）：先给下一期留出钱，钱不够先保早晚两期。
      return (context.reportCny ?? BUDGET_RULES.defaultReportCny) + reserve;
    case "glance":
      // 看一眼只是为了决定要不要认真想，后面想不起就白看。
      return BUDGET_RULES.glanceCny + context.planCny + reserve;
  }
}

export function budgetAllows(use: BudgetUse, context: BudgetContext): boolean {
  if (context.left === null) return true;
  if (context.left < BUDGET_RULES.emptyBelowCny) return false;
  return context.left >= budgetNeed(use, context);
}

/** 按最近几次的实际花费估下一次：取中位数，夹在合理范围里；没有记录用默认值。 */
export function estimateCny(recent: number[], fallback: number): number {
  const costs = recent.filter((cny) => Number.isFinite(cny) && cny > 0).sort((a, b) => a - b);
  if (!costs.length) return fallback;
  const middle = costs.length % 2 ? costs[(costs.length - 1) / 2]! : (costs[costs.length / 2 - 1]! + costs[costs.length / 2]!) / 2;
  return Math.min(BUDGET_RULES.maxEstimateCny, Math.max(BUDGET_RULES.minEstimateCny, middle));
}
