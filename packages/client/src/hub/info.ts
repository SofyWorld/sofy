/**
 * 信息决定形态（照 iPhone InfoForm.swift）：主控台的每一页都从这里问"这样东西摆多大、画成什么"，不各写各的。
 * 先报信息（InfoFacets），再按下面两张表定音量（infoVolume）和形状（infoFigure）。新接进来的东西只补"它带着哪些信息"。
 * 长期里的数报出的信息在 metrics.ts（metricFacets）。
 */
import type { TrackedMetricView } from "@sofy/protocol";
import { guessTone, type Tone } from "../cards/event.ts";
import type { Card } from "../cards/model.ts";
import { goalOf } from "./digest.ts";

export interface InfoFacets {
  /** 时刻：一个要到的时间点。 */
  at?: Date;
  /** 主数：一个值得看一眼的数（还剩几天、取件码、今天的步数）。 */
  hasNumber?: boolean;
  /** 序列：一串随时间的数，带着它是哪一种数据。 */
  series?: TrackedMetricView["kind"];
  /** 序列很稀（两周里不到七天有数）。 */
  sparse?: boolean;
  /** 部分：能拆成几部分。 */
  hasParts?: boolean;
  /** 序列 · 累加的数今天还没完。 */
  runningToday?: boolean;
  /** 序列 · 平均的数有平常的区间。 */
  hasBand?: boolean;
  /** 进度：有终点，走到了几成（0 到 1）。 */
  progress?: number;
  /** 序列带着自己的终点（每天 8 杯、存到 3 万）：主角是离终点走到几成，不是比平常。 */
  hasTarget?: boolean;
  /** 节奏：做没做的记录。 */
  hasCadence?: boolean;
  /** 越过了他定的线。 */
  crossedLine?: boolean;
  /** 属于哪一类：配色按它。 */
  tone: Tone;
  /** 有截止日的，还剩几天：越近形态越大（行 → 宽块）。 */
  daysLeft?: number;
  /** 累加的数今天走到平常一天的几成：越满底色越满，到了就换成翡翠（3.7 逐渐长大的形态）。 */
  growth?: number;
}

/**
 * 一样东西在页上的音量和尺寸（3.6 第二步）。
 * loud：一页一处，近期里是色场，长期里是 2×1 宽块；tile：1×1 方块，主角是那个数或形状；row：行。
 */
export type InfoVolume = "loud" | "tile" | "row";

/** 方块、行、卡里画的形状（3.6 第三步）。 */
export type InfoFigure = "time" | "parts" | "progress" | "band" | "line" | "bars" | "track" | "week" | "number" | "text";

/** 几小时以内的算"要做了"。 */
export const SOON_MS = 6 * 3_600_000;

export function infoVolume(facets: InfoFacets, now: Date): InfoVolume {
  if (facets.crossedLine) return "loud";
  // 有截止日的计划：三天以内从一行长成一块。
  if (facets.daysLeft !== undefined && facets.daysLeft >= 0) return facets.daysLeft <= 3 ? "tile" : "row";
  if (facets.at && facets.at > now && facets.at.getTime() - now.getTime() < SOON_MS) return "loud";
  return infoFigure(facets) === "text" ? "row" : "tile";
}

export function infoFigure(facets: InfoFacets): InfoFigure {
  // 有终点的数：主角是走到了几成（3.6 第三步"进度"），能拆的分项退成配角。
  if (facets.hasTarget && facets.series !== undefined) return "progress";
  if (facets.hasParts) return "parts";
  if (facets.series !== undefined) {
    switch (facets.series) {
      case "activity":
        return "week";
      case "reading":
        return "line";
      case "total":
        // 一天越加越多的数（读了几页）记得再少也是一天一根柱子：稀只说明刚开始记，不是隔一阵量一次。
        return facets.runningToday ? "progress" : "bars";
      case "level":
        if (facets.hasBand) return "band";
        return facets.sparse ? "line" : "bars";
      default:
        return facets.sparse ? "line" : "bars";
    }
  }
  if (facets.hasCadence) return "week";
  if (facets.progress !== undefined) return "track";
  if (facets.at) return "time";
  if (facets.hasNumber) return "number";
  return "text";
}

/** 一个要到的时刻报出的信息（近期里拿它定色场）。 */
export function timeFacets(at: Date, tone: Tone = "life"): InfoFacets {
  return { at, tone };
}

/** 一张卡报出的信息：在追的事带着倒计时和时间走了多少，事卡带着时刻，别的只有字。 */
export function cardFacets(card: Card): InfoFacets {
  const facets: InfoFacets = { tone: guessTone(card.title) };
  const goal = goalOf(card);
  if (goal) {
    if (goal.elapsed !== undefined) facets.progress = Math.min(Math.max(goal.elapsed, 0), 1);
    if (goal.daysLeft !== undefined) {
      facets.hasNumber = true;
      facets.daysLeft = goal.daysLeft;
    }
  }
  const at = card.event?.start ?? card.at;
  if (at) facets.at = at;
  return facets;
}
