/** 余额是人民币，评测预算按这个汇率折算。 */
export const USD_TO_CNY = 7.2;

/**
 * 模型价格，线上仪表（apps/api 的 trace.ts）和本地评测的预算共用这一份。
 * 每百万 token 的美元价，都是高峰价；空闲时段减半（见 deepseekPriceFactor）。没登记的模型按 flash 估。
 * DeepSeek 官网按人民币标价（查 api-docs.deepseek.com/zh-cn/quick_start/pricing：flash 高峰 命中 0.04、未命中 2、输出 8 元），
 * 这里按 USD_TO_CNY 折成美元，记账时再乘回去，和余额对得上。
 */
export const MODEL_PRICES: Record<string, { hit: number; miss: number; out: number }> = {
  "deepseek:deepseek-flash": { hit: 0.04 / USD_TO_CNY, miss: 2 / USD_TO_CNY, out: 8 / USD_TO_CNY },
  "deepseek:deepseek-v4-pro": { hit: 0.3 / USD_TO_CNY, miss: 9 / USD_TO_CNY, out: 27 / USD_TO_CNY },
  // Claude 只用来当评委、翻字表，不上线。
  "anthropic:claude-opus-5-5": { hit: 0.5, miss: 5, out: 25 },
};

/**
 * DeepSeek 的高峰时段（2026-08-17 起）：北京时间周一到周五 9:00–12:00、14:00–18:00，其余时间（夜里、午休、傍晚以后、周末）都是空闲时段，价格减半。
 * 法定节假日全天也是空闲，这里不认节假日，按高峰算（只会多记、排得保守）。
 */
export const DEEPSEEK_PEAK = { timezone: "Asia/Shanghai", windows: [[9 * 60, 12 * 60], [14 * 60, 18 * 60]] as [number, number][] } as const;

const BEIJING_OFFSET_MS = 8 * 3_600_000;

/** 北京时间这一刻是星期几（0 是周日）和几点几分（分钟）。北京没有夏令时，直接加 8 小时。 */
function beijingClock(at: Date): { weekday: number; minute: number } {
  const local = new Date(at.getTime() + BEIJING_OFFSET_MS);
  return { weekday: local.getUTCDay(), minute: local.getUTCHours() * 60 + local.getUTCMinutes() };
}

/** 这一刻发出去的 DeepSeek 请求按高峰价算。 */
export function isDeepSeekPeak(at: Date): boolean {
  const { weekday, minute } = beijingClock(at);
  if (weekday === 0 || weekday === 6) return false;
  return DEEPSEEK_PEAK.windows.some(([from, to]) => minute >= from && minute < to);
}

/** 按发请求的时刻乘的价格系数：高峰 1，空闲 0.5。 */
export function deepseekPriceFactor(at: Date): number {
  return isDeepSeekPeak(at) ? 1 : 0.5;
}

export interface TokenUsage {
  model: string;
  /** 输入 token，含命中缓存的。 */
  prompt: number;
  cached: number;
  /** 输出 token，含思考。 */
  completion: number;
}

/** 一次调用花了多少美元。startedAt 是发请求的时刻：DeepSeek 在空闲时段减半；不给就按高峰价算（评测预算往高估）。 */
export function usageCostUsd(usage: TokenUsage, startedAt?: Date): number {
  const price = MODEL_PRICES[usage.model] ?? MODEL_PRICES["deepseek:deepseek-flash"]!;
  const factor = startedAt && usage.model.startsWith("deepseek:") ? deepseekPriceFactor(startedAt) : 1;
  return (((usage.prompt - usage.cached) * price.miss + usage.cached * price.hit + usage.completion * price.out) / 1_000_000) * factor;
}
