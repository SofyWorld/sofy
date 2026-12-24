import { langFromLocale, type Lang } from "@sofy/i18n/lang";
import type { CardBlock } from "@sofy/protocol";
import { joinItems, joinPhrases, t } from "../../platform/messages.ts";
import { capitalizeFirst, formatMonthDay, formatWeekday } from "../../platform/time.ts";

/**
 * 在追的事下面挂的三样东西：
 * - 计划：拆成哪天做哪件小事，做没做。plan_goal 排，log_practice 打勾，过了那天还没做就算没做成。
 * - 练习记录：每次练了什么、多久、感觉怎样。
 * - 错题本：练的时候错的记下来，隔 1、3、7、14、30 天再考，五回连着答对算掌握；答错从头来。
 * 这里只有纯函数，存取在 GoalStore（goals.ts）。
 */

export interface PlanStep {
  /** 他的本地日期 YYYY-MM-DD。 */
  day: string;
  /** 这天做的一件小事，十几二十分钟能做完。 */
  what: string;
  status: "todo" | "done" | "missed";
}

export interface PracticeSession {
  goalId: string;
  /** 他的本地日期。 */
  day: string;
  at: string;
  did: string;
  minutes: number | null;
  /** 他说的感觉、Sofy 看到的情况，一句话。 */
  how: string | null;
}

export interface ReviewItem {
  id: string;
  goalId: string;
  question: string;
  answer: string;
  /** 为什么错，下次考的时候提示用。 */
  why: string | null;
  /** 第几格：0 是刚错，答对一次往后挪一格。 */
  box: number;
  /** 下次该考的日子，本地日期。 */
  due: string;
  mastered: boolean;
  /** 考了几回错了几回（不算第一次记下的那回）。 */
  misses: number;
  createdAt: string;
  lastAt: string | null;
}

/** 每一格隔几天再考。最后一格再答对就算掌握。 */
export const REVIEW_DAYS = [1, 3, 7, 14, 30] as const;

/** 计划最多留多少步：过去的留最近这些，往后的排这么远。 */
export const PLAN_LIMITS = { history: 21, future: 28, stepText: 40 } as const;

const DAY_MS = 86_400_000;

export function addDays(day: string, days: number): string {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year!, month! - 1, date!) + days * DAY_MS).toISOString().slice(0, 10);
}

/** 那天所在那周的周一。 */
export function mondayOf(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  const weekday = new Date(Date.UTC(year!, month! - 1, date!)).getUTCDay();
  return addDays(day, -((weekday + 6) % 7));
}

export function shortDay(day: string): string {
  const [, month, date] = day.split("-").map(Number);
  return `${month}月${date}日`;
}

export function weekdayName(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  return `周${"日一二三四五六"[new Date(Date.UTC(year!, month! - 1, date!)).getUTCDay()]}`;
}

/** 给模型看的那天：今天、明天、昨天，一周以内说周几，再远说几月几日。 */
export function sayDay(day: string, today: string): string {
  if (day === today) return "今天";
  if (day === addDays(today, 1)) return "明天";
  if (day === addDays(today, -1)) return "昨天";
  const gap = Math.round((Date.parse(day) - Date.parse(today)) / DAY_MS);
  if (gap > 0 && gap < 7) return weekdayName(day);
  return shortDay(day);
}

/** 卡上给人看的那天，和 sayDay 一个说法，按他的语言（today、明日、sábado）。英文、西语小写开头，单独放时用 capitalizeFirst。 */
export function dayLabel(day: string, today: string, locale: string): string {
  const lang = langFromLocale(locale);
  if (day === today) return t(lang, "day.today");
  if (day === addDays(today, 1)) return t(lang, "day.tomorrow");
  if (day === addDays(today, -1)) return t(lang, "day.yesterday");
  const date = new Date(`${day}T00:00:00Z`);
  const gap = Math.round((Date.parse(day) - Date.parse(today)) / DAY_MS);
  if (gap > 0 && gap < 7) return formatWeekday(date, "UTC", locale);
  return formatMonthDay(date, "UTC", locale);
}

// MARK: 计划

/** 过了那天还没做的算没做成。没变就原样返回同一个数组。 */
export function settlePlan(plan: PlanStep[], today: string): PlanStep[] {
  if (!plan.some((step) => step.status === "todo" && step.day < today)) return plan;
  return plan.map((step): PlanStep => (step.status === "todo" && step.day < today ? { ...step, status: "missed" } : step));
}

/**
 * 从今天起重排：做过的、过去的留着，今天和以后还没做的换成新排的。
 * 新排的早于今天的不要（排计划不改过去）。
 */
export function replan(plan: PlanStep[], steps: { day: string; what: string }[], today: string): PlanStep[] {
  const kept = settlePlan(plan, today).filter((step) => step.status !== "todo");
  const fresh = steps
    .filter((step) => step.day >= today)
    .map((step): PlanStep => ({ day: step.day, what: step.what, status: "todo" }));
  return trimPlan([...kept, ...fresh], today);
}

/**
 * 他练了一次：那天计划里的那一步打勾。那天没排、或者排的已经勾过了，就补一步做过的，
 * 计划之外多练的也算数。
 */
export function checkOff(plan: PlanStep[], day: string, did: string): PlanStep[] {
  const index = plan.findIndex((step) => step.day === day && step.status !== "done");
  if (index >= 0) return plan.map((step, at): PlanStep => (at === index ? { ...step, status: "done" } : step));
  const extra: PlanStep = { day, what: did.slice(0, PLAN_LIMITS.stepText), status: "done" };
  return [...plan, extra].sort(byDay);
}

function byDay(a: PlanStep, b: PlanStep): number {
  return a.day.localeCompare(b.day);
}

function trimPlan(plan: PlanStep[], today: string): PlanStep[] {
  const sorted = [...plan].sort(byDay);
  const past = sorted.filter((step) => step.day < today).slice(-PLAN_LIMITS.history);
  const ahead = sorted.filter((step) => step.day >= today).slice(0, PLAN_LIMITS.future);
  return [...past, ...ahead];
}

/** 今天和以后第一步还没做的。 */
export function nextTodo(plan: PlanStep[], today: string): PlanStep | undefined {
  return plan.find((step) => step.status === "todo" && step.day >= today);
}

/** 最近一次没做成的，而且之后还没练过：说明他是在那儿掉下去的。 */
export function lastMissed(plan: PlanStep[], today: string): PlanStep | undefined {
  const past = settlePlan(plan, today).filter((step) => step.day < today);
  const last = past[past.length - 1];
  if (!last || last.status !== "missed") return undefined;
  return plan.some((step) => step.status === "done" && step.day > last.day) ? undefined : last;
}

/** 这几天的计划：往前三步、往后五步，卡上和给模型看都用这一段。 */
export function planWindow(plan: PlanStep[], today: string): PlanStep[] {
  const settled = settlePlan(plan, today);
  return [...settled.filter((step) => step.day < today).slice(-3), ...settled.filter((step) => step.day >= today).slice(0, 5)];
}

// MARK: 错题本

/** 考了一回：对了往后挪一格，最后一格再对就算掌握；错了回到第一格，明天再考。 */
export function grade(item: ReviewItem, right: boolean, today: string, now: Date): ReviewItem {
  if (!right) return { ...item, box: 0, due: addDays(today, REVIEW_DAYS[0]), misses: item.misses + 1, mastered: false, lastAt: now.toISOString() };
  const box = item.box + 1;
  if (box >= REVIEW_DAYS.length) return { ...item, box, mastered: true, lastAt: now.toISOString() };
  return { ...item, box, due: addDays(today, REVIEW_DAYS[box]!), lastAt: now.toISOString() };
}

export function newReviewItem(goalId: string, mistake: { question: string; answer: string; why?: string }, today: string, now: Date, id: string): ReviewItem {
  return {
    id,
    goalId,
    question: mistake.question,
    answer: mistake.answer,
    why: mistake.why ?? null,
    box: 0,
    due: addDays(today, REVIEW_DAYS[0]),
    mastered: false,
    misses: 0,
    createdAt: now.toISOString(),
    lastAt: null,
  };
}

// MARK: 一件事的练习情况

export interface PracticeView {
  /** 这周（从周一起）练的几次。 */
  week: PracticeSession[];
  /** 最近一次。 */
  last?: PracticeSession;
  /** 今天该考的错题，最早该考的在前。 */
  due: ReviewItem[];
  /** 还没掌握的一共几道。 */
  open: number;
  mastered: number;
}

function minutesOf(sessions: PracticeSession[]): number {
  return sessions.reduce((sum, session) => sum + (session.minutes ?? 0), 0);
}

function countText(sessions: PracticeSession[], lang: Lang): string {
  const minutes = minutesOf(sessions);
  const count = t(lang, "goal.sessions", { count: sessions.length });
  return minutes ? joinPhrases(lang, [count, t(lang, "goal.minutes", { minutes })]) : count;
}

/** 给模型看的几行：计划做得怎样、今天该考哪几道、上次练了什么。没有就是空的。 */
export function describePractice(plan: PlanStep[], view: PracticeView, today: string): string[] {
  const lines: string[] = [];
  const settled = settlePlan(plan, today);
  const recent = settled.filter((step) => step.day < today && step.day >= addDays(today, -7));
  if (recent.length) {
    const done = recent.filter((step) => step.status === "done").length;
    const missed = recent.filter((step) => step.status === "missed").map((step) => `${sayDay(step.day, today)}「${step.what}」`);
    lines.push(`最近一周排了 ${recent.length} 次，做了 ${done} 次${missed.length ? `，没做成：${missed.slice(-3).join("、")}` : ""}`);
  }
  const ahead = settled.filter((step) => step.day >= today && step.status === "todo").slice(0, 4);
  if (ahead.length) lines.push(`接下来：${ahead.map((step) => `${sayDay(step.day, today)}「${step.what}」`).join("、")}`);
  else if (plan.length) lines.push("后面还没排：练完或聊到它时用 plan_goal 排接下来几天");
  if (view.last) lines.push(`上次练：${sayDay(view.last.day, today)}，${view.last.did}${view.last.minutes ? `，${view.last.minutes} 分钟` : ""}${view.last.how ? `，${view.last.how}` : ""}`);
  if (view.due.length) {
    const items = view.due.slice(0, 5).map((item) => `[r ${item.id}] ${item.question}（答案：${item.answer}${item.why ? `；上次错在：${item.why}` : ""}）`);
    lines.push(`错题本里今天该考 ${view.due.length} 道：${items.join("；")}`);
  } else if (view.open) {
    lines.push(`错题本里还有 ${view.open} 道没掌握，今天没有到期的`);
  }
  return lines;
}

/** 到点开口时多交代的话：先考到期的错题；上次没做成就先问一句，再改计划。 */
export function checkinHint(plan: PlanStep[], view: PracticeView, today: string): string {
  const parts: string[] = [];
  const missed = lastMissed(plan, today);
  if (missed) parts.push(`上次排的「${missed.what}」（${sayDay(missed.day, today)}）没做成：先轻轻问一句是怎么回事，不责怪、不说教；他说忙、太难或者没兴趣了，就用 plan_goal 把后面排松一点、换个更小的第一步。`);
  if (view.due.length) parts.push(`错题本里有 ${view.due.length} 道今天该考，开头先考一两道，对错用 log_practice 的 reviewed 记下。`);
  return parts.join("");
}

/**
 * 卡上那两块：这几天的计划（打勾），这周练了多少、错题本的情况。字按他的语言（locale 是系统小字那套）。
 * 没做成的不进步骤图：App 把第一步没打勾的画成"现在这一步"，过去没做的排在前面会被当成现在该做的。
 * 它写进下面的事实里。
 */
export function practiceBlocks(plan: PlanStep[], view: PracticeView, today: string, locale: string): CardBlock[] {
  const lang = langFromLocale(locale);
  const blocks: CardBlock[] = [];
  const window = planWindow(plan, today);
  const shown = window.filter((step) => step.status !== "missed");
  if (shown.length) {
    blocks.push({
      type: "steps",
      items: shown.map((step) => ({
        text: step.what,
        detail: capitalizeFirst(dayLabel(step.day, today, locale), locale),
        ...(step.status === "done" ? { done: true } : {}),
      })),
    });
  }
  const rows: { label: string; value: string }[] = [];
  if (view.week.length) rows.push({ label: t(lang, "goal.fact.week"), value: countText(view.week, lang) });
  const missed = window.filter((step) => step.status === "missed");
  if (missed.length) {
    const value = joinItems(lang, missed.map((step) => t(lang, "goal.missedStep", { when: dayLabel(step.day, today, locale), step: step.what })));
    rows.push({ label: t(lang, "goal.fact.missed"), value: capitalizeFirst(value, locale) });
  }
  if (view.due.length) rows.push({ label: t(lang, "goal.fact.mistakes"), value: t(lang, "goal.dueToday", { count: view.due.length }) });
  else if (view.open || view.mastered) {
    const parts = [t(lang, "goal.notMastered", { count: view.open }), ...(view.mastered ? [t(lang, "goal.mastered", { count: view.mastered })] : [])];
    rows.push({ label: t(lang, "goal.fact.mistakes"), value: joinPhrases(lang, parts) });
  }
  if (rows.length) blocks.push({ type: "facts", rows });
  return blocks;
}

// MARK: 每周小结

export interface WeekReview {
  /** 那周的周一。 */
  monday: string;
  sessions: PracticeSession[];
  steps: PlanStep[];
  /** 那周新记下的错题、那周考到掌握的。 */
  added: number;
  mastered: number;
}

/** 那周什么都没发生（没排、没练、没错题）就不写小结。 */
export function hasWeek(review: WeekReview): boolean {
  return review.sessions.length > 0 || review.steps.length > 0 || review.added > 0 || review.mastered > 0;
}

/** 小结的标题：一句单拿出来也看得懂的话，按他的语言。 */
export function weekTitle(goalTitle: string, review: WeekReview, lang: Lang): string {
  const planned = review.steps.length;
  const done = review.steps.filter((step) => step.status === "done").length;
  if (review.sessions.length === 0) return t(lang, "goal.week.none", { goal: goalTitle });
  if (planned && done >= planned) return t(lang, "goal.week.allDone", { goal: goalTitle });
  return t(lang, "goal.week.sessions", { goal: goalTitle, count: review.sessions.length });
}

export function weekBlocks(review: WeekReview, locale: string): CardBlock[] {
  const lang = langFromLocale(locale);
  const blocks: CardBlock[] = [];
  if (review.steps.length) {
    blocks.push({
      type: "steps",
      items: review.steps.slice(0, 7).map((step) => {
        const day = capitalizeFirst(formatWeekday(new Date(`${step.day}T00:00:00Z`), "UTC", locale), locale);
        return {
          text: step.what,
          detail: step.status === "done" ? day : t(lang, "goal.week.missedDay", { when: day }),
          ...(step.status === "done" ? { done: true } : {}),
        };
      }),
    });
  }
  const rows: { label: string; value: string }[] = [];
  const planned = review.steps.length;
  if (planned) rows.push({ label: t(lang, "goal.fact.plan"), value: t(lang, "goal.week.planned", { planned, done: review.steps.filter((step) => step.status === "done").length }) });
  if (review.sessions.length) rows.push({ label: t(lang, "goal.fact.practice"), value: countText(review.sessions, lang) });
  if (review.added || review.mastered) {
    const parts = [...(review.added ? [t(lang, "goal.week.added", { count: review.added })] : []), ...(review.mastered ? [t(lang, "goal.mastered", { count: review.mastered })] : [])];
    rows.push({ label: t(lang, "goal.fact.mistakes"), value: joinPhrases(lang, parts) });
  }
  if (rows.length) blocks.push({ type: "facts", rows });
  return blocks;
}
