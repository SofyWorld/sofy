import type { Lang } from "@sofy/i18n/lang";
import { localDay } from "@sofy/memory";
import { t, type MessageId } from "../../platform/messages.ts";
import { addDays, PLAN_LIMITS, type PlanStep } from "./goal-practice.ts";
import type { Goal } from "./goals.ts";

/**
 * 引导页「你最想做成哪件事」的模板：他点一个、再点哪天截止和每天多少时间，
 * 进首页时对话里已经有这件事的卡和今天第一步。全是模板填空，不调模型（「门面不临时生成」）；之后聊起来 Sofy 照常用
 * track_goal、plan_goal 改它。id 和 App 引导页（IntroFlow.swift 的 GoalChoicePage）一一对应。
 */
export const GOAL_TEMPLATES = {
  exam: { title: "goalTemplate.exam.title", steps: ["goalTemplate.exam.step1", "goalTemplate.exam.step2", "goalTemplate.exam.step3", "goalTemplate.exam.step4", "goalTemplate.exam.step5"] },
  language: { title: "goalTemplate.language.title", steps: ["goalTemplate.language.step1", "goalTemplate.language.step2", "goalTemplate.language.step3", "goalTemplate.language.step4", "goalTemplate.language.step5"] },
  fitness: { title: "goalTemplate.fitness.title", steps: ["goalTemplate.fitness.step1", "goalTemplate.fitness.step2", "goalTemplate.fitness.step3", "goalTemplate.fitness.step4", "goalTemplate.fitness.step5"] },
  sleep: { title: "goalTemplate.sleep.title", steps: ["goalTemplate.sleep.step1", "goalTemplate.sleep.step2", "goalTemplate.sleep.step3", "goalTemplate.sleep.step4", "goalTemplate.sleep.step5"] },
  reading: { title: "goalTemplate.reading.title", steps: ["goalTemplate.reading.step1", "goalTemplate.reading.step2", "goalTemplate.reading.step3", "goalTemplate.reading.step4", "goalTemplate.reading.step5"] },
  habit: { title: "goalTemplate.habit.title", steps: ["goalTemplate.habit.step1", "goalTemplate.habit.step2", "goalTemplate.habit.step3", "goalTemplate.habit.step4", "goalTemplate.habit.step5"] },
} as const satisfies Record<string, { title: MessageId; steps: readonly MessageId[] }>;

export type GoalTemplateId = keyof typeof GOAL_TEMPLATES;

/** 哪天截止：一个月、三个月，或者没有截止。 */
export const GOAL_DEADLINES = { month: 30, quarter: 90, none: null } as const;
export type GoalDeadline = keyof typeof GOAL_DEADLINES;

/** 每天多少分钟，只认这几档。 */
export const GOAL_MINUTES = [10, 20, 30] as const;
export type GoalMinutes = (typeof GOAL_MINUTES)[number];

export function isGoalTemplate(value: unknown): value is GoalTemplateId {
  return typeof value === "string" && Object.hasOwn(GOAL_TEMPLATES, value);
}

export function isGoalDeadline(value: unknown): value is GoalDeadline {
  return typeof value === "string" && Object.hasOwn(GOAL_DEADLINES, value);
}

export function isGoalMinutes(value: unknown): value is GoalMinutes {
  return GOAL_MINUTES.some((minutes) => minutes === value);
}

export interface IntroGoal {
  template: GoalTemplateId;
  deadline: GoalDeadline;
  minutes: GoalMinutes;
}

/** 先排一周：每天一步，模板里的几步轮着来。 */
const PLAN_DAYS = 7;

/** 按模板记下的这件事：今天第一步排在计划最前，也是卡上的「下一步」。 */
export function goalFromTemplate(choice: IntroGoal, id: string, now: Date, timezone: string, lang: Lang): Goal {
  const template = GOAL_TEMPLATES[choice.template];
  const today = localDay(now, timezone);
  const days = GOAL_DEADLINES[choice.deadline];
  const plan: PlanStep[] = Array.from({ length: PLAN_DAYS }, (_, index) => ({
    day: addDays(today, index),
    what: t(lang, template.steps[index % template.steps.length]!).slice(0, PLAN_LIMITS.stepText),
    status: "todo",
  }));
  return {
    id,
    title: t(lang, template.title),
    deadline: days === null ? null : addDays(today, days),
    rhythm: t(lang, "goalTemplate.rhythm", { minutes: choice.minutes }),
    level: null,
    sticking: null,
    nextStep: plan[0]!.what,
    nextAt: null,
    nudge: null,
    status: "active",
    outcome: null,
    scheduleId: null,
    plan,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}
