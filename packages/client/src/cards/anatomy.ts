/**
 * 读卡：从内容块读出这张卡该怎么画（apps/apple/Sofy/Design/CardKit.swift 的 CardAnatomy）。
 * 眉上写什么形状、有没有关键数字、画布上画哪张图、剩下哪些块照字排。一张卡只画一张图：
 * 取第一块能画成图的内容（步骤 → 步骤图，全是数的事实 → 柱子，在追的事 → 进度），其余的写成字。
 * 眉上的字由界面层按 Eyebrow 去字表里取；关键数字、进度图上的几句话由调用方给（labels），这里不碰字表。
 */
import type { Block, Card, Fact } from "./model.ts";

export interface ChartNode {
  name: string;
  note?: string;
  done?: boolean;
}

export interface ChartBar {
  label: string;
  value: number;
  /** 柱子上写的数，比如「6.8k」「42 分」。 */
  display: string;
}

export interface ChartBranch {
  name: string;
  leaves: ChartNode[];
}

export interface ChartPoint {
  name: string;
  /** 0…1，左到右。 */
  x: number;
  /** 0…1，下到上。 */
  y: number;
}

export type ChartModel =
  /** 步骤：一串编号圆，主角是现在要做的那一步。 */
  | { kind: "flow"; steps: ChartNode[]; focus: number | null }
  /** 柱子：主角是要比的那一根。 */
  | { kind: "bars"; bars: ChartBar[]; focus: number }
  /** 关系：主角在中间，其余的排在一圈轨道上。 */
  | { kind: "network"; lead: ChartNode; others: ChartNode[]; ties: { from: number; to: number }[] }
  /** 结构：根、枝、叶，主角是一片叶。 */
  | { kind: "tree"; root: string; branches: ChartBranch[]; focus: { branch: number; leaf: number } | null }
  /** 分布：两条细线分出四块，主角是一个点。 */
  | { kind: "quadrant"; xLow: string; xHigh: string; yLow: string; yHigh: string; points: ChartPoint[]; focus: number }
  /** 进度：一条轨道，主角是「现在」走到的地方。 */
  | { kind: "track"; progress: number; lead: string; start?: string; end?: string };

export type ChartKind = ChartModel["kind"];

/** 眉上写的形状名：一种内容块、一种图，或者「上周小结」。 */
export type Eyebrow =
  | "text"
  | "rows"
  | "list"
  | "steps"
  | "facts"
  | "figure"
  | "quote"
  | "books"
  | "countdown"
  | "plan"
  | `chart.${ChartKind}`
  | "weekly";

export interface KeyFigure {
  value: string;
  unit?: string;
  note?: string;
}

/** 读卡时要写进卡面的几句话（界面层从字表里取好了交进来）。 */
export interface AnatomyLabels {
  /** 倒计时大数字后面的单位：「天」。 */
  daysUnit: string;
  /** 大数字后面那句：「到 12月6日 周六」。 */
  until(deadline: string): string;
  /** 「就是今天」。 */
  today: string;
  /** 「时间过了 38%」。 */
  elapsed(percent: number): string;
  /** 进度条起点：「记下那天」。 */
  recorded: string;
}

/** 只关心结构（能不能点、折掉了什么）时用的：字不上屏。 */
export const STRUCTURE_LABELS: AnatomyLabels = {
  daysUnit: "",
  until: (deadline) => deadline,
  today: "",
  elapsed: (percent) => `${percent}%`,
  recorded: "",
};

export interface Anatomy {
  eyebrow: Eyebrow | null;
  key: KeyFigure | null;
  chart: ChartModel | null;
  /** 照字排的块（画成图的那块、成了关键数字的那块不在里面）。 */
  textBlocks: Block[];
}

export function shapeOf(block: Block): Eyebrow {
  if (block.type === "goal") return block.goal.daysLeft !== undefined ? "countdown" : "plan";
  return block.type;
}

/** 值以数字开头（「6.8」「6,800 元」「42 分」）就取出那个数。 */
export function leadingNumber(value: string): number | null {
  const digits = /^[\p{Nd}.,]+/u.exec(value.trim())?.[0];
  if (!digits) return null;
  const parsed = Number(digits.replace(/,/g, ""));
  return Number.isFinite(parsed) && /\d/.test(digits) ? parsed : null;
}

/** 两条以上、七条以内、每条的值都以数字开头的事实，画成柱子；最大的那根是主角（一样大取前一根）。 */
export function barsOf(facts: Fact[]): ChartModel | null {
  if (facts.length < 2 || facts.length > 7) return null;
  const values = facts.map((fact) => leadingNumber(fact.value));
  if (values.some((value) => value === null)) return null;
  const numbers = values as number[];
  let focus = 0;
  numbers.forEach((value, index) => {
    if (value > numbers[focus]!) focus = index;
  });
  return { kind: "bars", bars: facts.map((fact, index) => ({ label: fact.label, value: numbers[index]!, display: fact.value })), focus };
}

export function cardAnatomy(card: Card, labels: AnatomyLabels = STRUCTURE_LABELS): Anatomy {
  let key: KeyFigure | null = null;
  let chart: ChartModel | null = null;
  const rest: Block[] = [];
  for (const block of card.blocks) {
    if (block.type === "figure" && key === null) {
      key = { value: block.value, ...(block.unit !== undefined ? { unit: block.unit } : {}), ...(block.caption !== undefined ? { note: block.caption } : {}) };
      continue;
    }
    if (block.type === "steps" && chart === null) {
      const focus = block.items.findIndex((step) => !step.done);
      chart = {
        kind: "flow",
        steps: block.items.map((step) => ({ name: step.text, ...(step.detail !== undefined ? { note: step.detail } : {}), done: step.done })),
        focus: focus < 0 ? null : focus,
      };
      continue;
    }
    if (block.type === "facts" && chart === null) {
      const bars = barsOf(block.rows);
      if (bars) {
        chart = bars;
        continue;
      }
    }
    if (block.type === "goal") {
      const goal = block.goal;
      if (key === null && goal.daysLeft !== undefined && goal.daysLeft > 0) {
        key = { value: String(goal.daysLeft), unit: labels.daysUnit, ...(goal.deadline !== undefined ? { note: labels.until(goal.deadline) } : {}) };
      }
      // 时间走了多少只对长线的事有意思（雅思还有两个月）；两周内的事主角就是还剩几天，不再加一条「时间过了 0%」。
      if (chart === null && goal.elapsed !== undefined && (goal.daysLeft ?? Number.MAX_SAFE_INTEGER) > 14) {
        chart = {
          kind: "track",
          progress: goal.elapsed,
          lead: (goal.daysLeft ?? 1) <= 0 ? labels.today : labels.elapsed(Math.round(goal.elapsed * 100)),
          start: labels.recorded,
          ...(goal.deadline !== undefined ? { end: goal.deadline } : {}),
        };
      }
    }
    rest.push(block);
  }
  // 有关键数字时，主角就是那个数对应的那根柱子（「周三为什么睡得最少」的主角是周三，不是最高的那根）。
  if (chart?.kind === "bars" && key) {
    const value = leadingNumber(key.value);
    const match = value === null ? -1 : chart.bars.findIndex((bar) => bar.value === value);
    if (match >= 0) chart = { ...chart, focus: match };
  }
  const first = card.blocks[0];
  let eyebrow: Eyebrow | null = chart ? `chart.${chart.kind}` : first ? shapeOf(first) : card.detail !== undefined ? "text" : null;
  // 眉按信息叫：有截止日的才是倒计时，只有节奏和下一次的是计划。
  for (const block of card.blocks) if (block.type === "goal") eyebrow = shapeOf(block);
  // 在追的事的上周小结（后端写的 week- 卡）：回顾的是过去，步骤图里没有「现在这一步」。
  if (card.key?.startsWith("week-")) {
    if (chart?.kind === "flow") chart = { ...chart, focus: null };
    eyebrow = "weekly";
  }
  return { eyebrow, key, chart, textBlocks: rest };
}
