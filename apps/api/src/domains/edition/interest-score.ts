import { paused } from "./worth.ts";

/**
 * 兴趣有多强，由代码按他对卡的反应算。以前是模型读「给过 4 张，点开 2 张」这样一句话自己改 1 到 5，
 * 数据少、结果复现不了；现在每个兴趣一个 Beta 后验：先验来自想兴趣那一步给的强弱（他亲口说的高一点），之后每张卡的反应往上加：
 * 点开、点开后接着聊、小组件上看了很久是喜欢，摆出来没反应是一点点不喜欢，划掉是明确不喜欢。越久以前的反应越不算数，半衰期 14 天。
 * 一期里留一个探索位：按后验抽样（Thompson），没怎么给过、拿不准的方向也有机会被看到。
 */

export const INTEREST_HALF_LIFE_DAYS = 14;

/** 一个兴趣给过他的卡后来怎样了：每件事发生的时刻（UTC ISO）。 */
export interface InterestEvents {
  /** 摆出来了、他之后打开过 App，却既没点开、没划掉、也没在小组件上点过（摆出来的时刻）。没打开过 App 的不算：他没看到。 */
  silent: string[];
  opened: string[];
  /** 点开后十分钟内接着跟 Sofy 聊了。 */
  chattedAfter: string[];
  dismissed: string[];
  /** 小组件上看了很久或者点过（没点开详情）。 */
  glanced: string[];
}

export interface Posterior {
  alpha: number;
  beta: number;
  /** 后验均值，0 到 1。 */
  mean: number;
  /** 一共有多少分量的证据（衰减过的），拿不准的少。 */
  evidence: number;
}

/** 各种反应各算多少：喜欢加 alpha，不喜欢加 beta。 */
const WEIGHTS = { opened: 1, chattedAfter: 1.5, glanced: 0.5, silent: 0.3, dismissed: 2 } as const;

const decay = (at: string, now: Date) => {
  const age = Math.max(0, now.getTime() - Date.parse(at)) / 86_400_000;
  return Number.isFinite(age) ? Math.pow(0.5, age / INTEREST_HALF_LIFE_DAYS) : 0;
};

/**
 * 后验。prior 是想兴趣那一步给的 1 到 5（没给按 2），它定先验的均值，分量只有 2（两三张卡的反应就能改过来）；
 * 他亲口说过的（said）先验再高一点。
 */
export function interestPosterior(events: InterestEvents, now: Date, prior = 2, origin?: "said" | "seen"): Posterior {
  const strength = Math.min(5, Math.max(1, prior)) + (origin === "said" ? 0.5 : 0);
  const priorMean = strength / 6;
  let alpha = 2 * priorMean;
  let beta = 2 * (1 - priorMean);
  const sum = (times: string[]) => times.reduce((total, at) => total + decay(at, now), 0);
  const liked = WEIGHTS.opened * sum(events.opened) + WEIGHTS.chattedAfter * sum(events.chattedAfter) + WEIGHTS.glanced * sum(events.glanced);
  const disliked = WEIGHTS.dismissed * sum(events.dismissed);
  const silent = WEIGHTS.silent * sum(events.silent);
  alpha += liked;
  beta += disliked + silent;
  return { alpha, beta, mean: alpha / (alpha + beta), evidence: liked + disliked + silent };
}

/** 看出来的兴趣反馈差到这个份上由代码收掉：后验均值低于它…… */
export const RETIRE_BELOW = 0.15;
/** ……而且证据够多（衰减过的分量）：两张刚划掉的卡，或者十来张一直没反应的。 */
export const RETIRE_EVIDENCE = 3;

/**
 * 这个兴趣该不该收掉。
 * 他亲口说过的不收：那是他要的，没点开多半是这几天忙，让他自己在记忆页说不感兴趣。
 */
export function shouldRetire(posterior: Posterior, origin?: "said" | "seen", ignored = 0): boolean {
  // 看到了连着没点（worth.ts 的 ignoredStreak）：Sofy 猜的兴趣连着两张就收。他说过的不收，只是停推（worth.ts 的 paused），
  // 他点开一张以前的卡或者再聊起来就接着推。
  if (origin !== "said" && paused({ kind: "interest", origin }, ignored)) return true;
  return origin !== "said" && posterior.evidence >= RETIRE_EVIDENCE && posterior.mean < RETIRE_BELOW;
}

/** 后验换成给人、给模型看的 1 到 5。 */
export function strengthOf(posterior: Posterior): number {
  return Math.min(5, Math.max(1, Math.round(1 + posterior.mean * 4)));
}

/** 标准正态（Box–Muller）。random 返回 [0, 1)。 */
function normal(random: () => number): number {
  const u = Math.max(random(), 1e-12);
  const v = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Gamma(shape, 1) 抽样（Marsaglia–Tsang；shape < 1 时用 shape+1 再乘 U^(1/shape)）。 */
function gamma(shape: number, random: () => number): number {
  if (shape < 1) return gamma(shape + 1, random) * Math.pow(Math.max(random(), 1e-12), 1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    const x = normal(random);
    const v = Math.pow(1 + c * x, 3);
    if (v <= 0) continue;
    const u = random();
    if (Math.log(Math.max(u, 1e-12)) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v;
  }
}

/** 从后验里抽一个「他有多喜欢」（Thompson 抽样）：拿不准的方向抽出来的数散得开，偶尔排得上。 */
export function sampleInterest(posterior: Posterior, random: () => number = Math.random): number {
  const a = gamma(posterior.alpha, random);
  const b = gamma(posterior.beta, random);
  return a / (a + b);
}

/** 一个兴趣的卡后来的反应（和 proactive.ts 的 threadFeedback 同一份数据，带上时刻）。 */
export interface KeyedReactions {
  /** 每张卡点开的时刻。 */
  opened: Map<string, string[]>;
  chattedAfter: Set<string>;
  /** 每张卡划掉的时刻。 */
  dismissed: Map<string, string>;
  glanced: Set<string>;
}

/**
 * 这个兴趣给过他的每张卡（key 和摆出来的时刻）按后来的反应分好。后台写的卡和对话里的卡撞了 key 时会加 s- 前缀，两种都认。
 * appOpens 给了时，没反应的卡只有在它摆出来以后他打开过 App 才算「没反应」：没打开就是没看到，不当成不喜欢。
 */
export function interestEvents(shown: { key: string; at: string }[], reactions: KeyedReactions, appOpens?: Date[]): InterestEvents {
  const events: InterestEvents = { silent: [], opened: [], chattedAfter: [], dismissed: [], glanced: [] };
  const variants = (key: string) => [key, `s-${key}`.slice(0, 40)];
  const seen = new Set<string>();
  for (const { key, at } of shown) {
    if (seen.has(key)) continue;
    seen.add(key);
    const opened = variants(key).flatMap((candidate) => reactions.opened.get(candidate) ?? []);
    const dismissed = variants(key).map((candidate) => reactions.dismissed.get(candidate)).find(Boolean);
    const glanced = variants(key).some((candidate) => reactions.glanced.has(candidate));
    events.opened.push(...opened);
    if (opened.length && variants(key).some((candidate) => reactions.chattedAfter.has(candidate))) events.chattedAfter.push(opened[0]!);
    if (dismissed) events.dismissed.push(dismissed);
    if (glanced && !opened.length && !dismissed) events.glanced.push(at);
    const looked = !appOpens || appOpens.some((open) => open.getTime() > Date.parse(at));
    if (!opened.length && !dismissed && !glanced && looked) events.silent.push(at);
  }
  return events;
}
