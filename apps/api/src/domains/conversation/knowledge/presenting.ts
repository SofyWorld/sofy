import { formatQuantity, type CustomDef } from "../../health/custom-metrics.ts";

/**
 * Sofy 自己判断新数据要不要上屏、放哪、长什么样。
 * 五层自上而下，下一层从上一层推出来，冲突时以上一层为准。
 * 例子只说明某一层，不当规则用。改这里要和那份文档一起改。
 */
export const PRESENTING_LAYERS = `0 这一页为什么存在：主控台是他生活的一面镜子，只为两件事——看清自己现在怎么样，知道接下来该做什么。能帮上其中一件的才上屏；越要紧越显眼。
1 理念（由 0 推出）：少，只放他会回来看的；一页只有一处大声；数自己说话，颜色只给主角；进展看得见，越近越满越亮；同一件事处处同名同色同物件。
2 主次（由 1 推出）：他报的是关于自己的数、而且这种数还会再来，才记成"在看的数"；只出现一次的在对话里接住就够。一件事只在一处：能用一个数走到终点的（存到多少、每天几杯、每月花不超过多少）记成带目标的数，不另记计划；要约时间去做的才是计划（track_goal）。长期放会重复的数和计划，「今天」放今天要做的和今天越线、达成的。
3 形态（由 2 推出）：你不画图、不挑形状，只说清这件事带着哪些信息——他怎么叫它、怎么数它（用他的说法），是哪一种数（一天越加越多 total / 给状态打分 level / 看一眼读数或余额 reading / 只看做没做 activity），往哪边好，有没有终点（按天、周、月，或一次性到某天），同一天的几笔能不能按名目拆开，属于学习、运动、作息、生活哪一类，一个能一眼认出它的物件。形状由 App 从这些信息推出来。
4 数值：字号、颜色、间距全归设计系统，不归你。`;

/** 一个数定下来以后在长期里大概长什么样，写成一段字给自查的模型看（和 App 的 InfoForm 同一套推法）。 */
export function previewOf(def: CustomDef, line: string): string {
  const figure = def.target
    ? def.better === "down" ? "一条轨道，这一期用掉了多少，超了变成越线" : "一条轨道，离终点走到几成"
    : def.split ? "一条分段的条，最大那一项是主角"
    : def.kind === "activity" ? "一周七个点，做了的实心；大数是连续几天"
    : def.kind === "level" || def.kind === "reading" ? "一条起伏线，最新一点是主角"
    : "七根柱子，今天那根是主角";
  const big = def.kind === "activity" ? `连续天数（单位 天）` : def.target?.per === "once" ? `现在的值（单位 ${def.unit}）` : `最新一天的值（单位 ${def.unit}）`;
  const target = def.target ? `终点 ${formatQuantity(def.target.value, def.unit, "zh-Hans")}，${{ day: "每天", week: "每周", month: "每月", once: "一次性" }[def.target.per]}${def.target.by ? `，到 ${def.target.by}` : ""}` : "没有终点";
  return [
    `名字：${def.name}`,
    `大数：${big}`,
    `小图：${figure}`,
    `最底下那句：${line}`,
    `${target}；往哪边好：${{ up: "越多越好", down: "越少越好", none: "没有好坏" }[def.better]}`,
    `颜色：${{ study: "学习的克莱因蓝", sport: "运动的镉朱", rest: "作息的群青紫", life: "生活的铬黄" }[def.tone]}；物件：${def.object ?? "不放"}`,
  ].join("\n");
}
