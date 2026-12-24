import { USD_TO_CNY, usageCostUsd } from "../../memory/src/pricing.ts";

/** translate 调模型要花钱：先估价，边翻边记，超过这一次的上限就停。 */
const DEFAULT_BUDGET_CNY = 3;

export interface CallCost {
  model: string;
  prompt: number;
  cached?: number;
  completion: number;
}

const costCny = (call: CallCost) => usageCostUsd({ model: call.model, prompt: call.prompt, cached: call.cached ?? 0, completion: call.completion }) * USD_TO_CNY;

export function parseBudget(raw: string | undefined): number {
  if (raw === undefined) return DEFAULT_BUDGET_CNY;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`--budget 要写一个大于 0 的数，收到的是 ${raw}`);
  return value;
}

export const formatCny = (value: number) => `¥${value.toFixed(value < 0.1 ? 3 : 2)}`;

export const estimateCny = (calls: (CallCost & { count: number })[]) => calls.reduce((sum, call) => sum + call.count * costCny(call), 0);

export class RunBudget {
  readonly #label: string;
  readonly #capCny: number;
  #spentCny = 0;

  constructor(label: string, capCny: number) {
    this.#label = label;
    this.#capCny = capCny;
  }

  announce(estimate: number, summary: string) {
    console.log(`[${this.#label}] ${summary}，估计 ${formatCny(estimate)}，上限 ${formatCny(this.#capCny)}`);
  }

  /** 记一次调用；超过上限抛错，翻好的已经存盘。 */
  record(call: CallCost) {
    this.#spentCny += costCny(call);
    if (this.#spentCny > this.#capCny) throw new Error(`[${this.#label}] 花到 ${formatCny(this.#spentCny)}，超过上限 ${formatCny(this.#capCny)}，停了`);
  }

  finish() {
    console.log(`[${this.#label}] 花了 ${formatCny(this.#spentCny)}`);
  }
}
