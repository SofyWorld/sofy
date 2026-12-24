import { langFromLocale } from "@sofy/i18n/lang";
import type { CardAction, CardBlock, FeedBody, GoalView } from "@sofy/protocol";
import { localDay } from "@sofy/memory";
import { defineMigrations, type Sql } from "@sofy/sql";
import { t } from "../../platform/messages.ts";
import { capitalizeFirst, formatLocalISO, formatWhen, zonedDateToDate } from "../../platform/time.ts";
import { addDays, describePractice, grade, mondayOf, newReviewItem, practiceBlocks, settlePlan, type PlanStep, type PracticeSession, type PracticeView, type ReviewItem, type WeekReview } from "./goal-practice.ts";

/**
 * 他在追的事：Sofy 产品里唯一的主角对象。
 * 比如"12 月雅思口语 6.5""下周四面试"。计划、提醒、练习都挂在一件事下面。
 *
 * 记忆里的"近况"要等一段对话收尾才提取，第一次打开就要当场记下、当场约好下一次，所以单独一张表，
 * 由 track_goal 工具直接写。它每轮都进系统提示，Sofy 主动开口的理由也从这里来。
 */
export interface Goal {
  id: string;
  title: string;
  /** 这是谁的事：他自己的没有；他家孩子（或别的家人）的写称呼，比如"小明"（家长替孩子追学习）。 */
  who?: string | null;
  /** 截止日，他的本地日期 YYYY-MM-DD；面试、考试这种有具体时刻的写成 YYYY-MM-DDTHH:mm。 */
  deadline: string | null;
  /** 节奏，给人看的说法："每周 3 次，每次 20 分钟"。 */
  rhythm: string | null;
  /** 现在什么水平、到哪了。 */
  level: string | null;
  /** 卡在哪。 */
  sticking: string | null;
  /** 下一次要做的事。 */
  nextStep: string | null;
  /** 约好的下一次，绝对时间。 */
  nextAt: string | null;
  /** 约好的那一刻弹在他手机上的话。 */
  nudge: string | null;
  status: "active" | "done";
  outcome: string | null;
  /** 约好的下一次对应的定时任务。 */
  scheduleId: string | null;
  /** 写进他手机日历的那几条（这件事本身的时刻、约好的下一次），改时间、结束时删掉。旧数据没有。 */
  deadlineEventId?: string | null;
  sessionEventId?: string | null;
  /** 第一次记下的时间，卡片上算"时间走了多少"。之前记下的没有。 */
  createdAt?: string;
  /** 拆成哪天做哪件小事（plan_goal 排，见 goal-practice.ts）。之前记下的没有。 */
  plan?: PlanStep[];
  /** 他自己在长期页改过的格子：Sofy 之后用 track_goal 不改这几格，只能提议。 */
  userSet?: GoalField[];
  updatedAt: string;
}

/** 他能在长期页直接改的几格。 */
export const GOAL_FIELDS = ["title", "deadline", "rhythm", "nextStep", "nextAt"] as const;
export type GoalField = (typeof GOAL_FIELDS)[number];

/** 发给 App 的样子：长期页的「计划」读这份，不从对话流里的卡拼。 */
export function goalView(goal: Goal): GoalView {
  return {
    id: goal.id,
    title: goal.title,
    ...(goal.who ? { who: goal.who } : {}),
    ...(goal.deadline ? { deadline: goal.deadline } : {}),
    ...(goal.rhythm ? { rhythm: goal.rhythm } : {}),
    ...(goal.level ? { level: goal.level } : {}),
    ...(goal.nextStep ? { nextStep: goal.nextStep } : {}),
    ...(goal.nextAt ? { nextAt: goal.nextAt } : {}),
    status: goal.status,
    ...(goal.createdAt ? { createdAt: goal.createdAt } : {}),
    ...(goal.userSet?.length ? { userSet: [...goal.userSet] } : {}),
  };
}

interface GoalRow {
  id: string;
  data: string;
}

/** 在追的事，和它的练习记录、错题本。 */
export const GOAL_MIGRATIONS = defineMigrations("goals", [
  {
    id: 0,
    name: "老表登记（原来在构造函数里建）",
    up(sql) {
      sql`CREATE TABLE IF NOT EXISTS goals (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL)`;
      // 练习记录和错题本（以前用到才建）。
      sql`CREATE TABLE IF NOT EXISTS goal_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, goal_id TEXT NOT NULL, day TEXT NOT NULL, data TEXT NOT NULL)`;
      sql`CREATE INDEX IF NOT EXISTS goal_sessions_goal ON goal_sessions (goal_id, day)`;
      sql`CREATE TABLE IF NOT EXISTS goal_reviews (id TEXT PRIMARY KEY, goal_id TEXT NOT NULL, due TEXT NOT NULL, mastered INTEGER NOT NULL, data TEXT NOT NULL)`;
      sql`CREATE INDEX IF NOT EXISTS goal_reviews_goal ON goal_reviews (goal_id, mastered, due)`;
    },
  },
]);

export class GoalStore {
  readonly #sql: Sql;

  /** 表由 GOAL_MIGRATIONS 建。 */
  constructor(sql: Sql) {
    this.#sql = sql;
  }

  get(id: string): Goal | undefined {
    const [row] = this.#sql<GoalRow>`SELECT id, data FROM goals WHERE id = ${id}`;
    return row ? (JSON.parse(row.data) as Goal) : undefined;
  }

  active(): Goal[] {
    return this.#sql<GoalRow>`SELECT id, data FROM goals ORDER BY updated_at DESC`
      .map((row) => JSON.parse(row.data) as Goal)
      .filter((goal) => goal.status === "active");
  }

  /** 他在长期页删掉的那件事：练习记录和错题本留着，只删这一行。 */
  delete(id: string): void {
    this.#sql`DELETE FROM goals WHERE id = ${id}`;
  }

  put(goal: Goal): void {
    this.#sql`INSERT INTO goals (id, data, updated_at) VALUES (${goal.id}, ${JSON.stringify(goal)}, ${goal.updatedAt})
      ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`;
  }

  // MARK: 练习记录和错题本

  addSession(session: PracticeSession): void {
    this.#sql`INSERT INTO goal_sessions (goal_id, day, data) VALUES (${session.goalId}, ${session.day}, ${JSON.stringify(session)})`;
  }

  sessions(goalId: string, fromDay: string, toDay = "9999-12-31"): PracticeSession[] {
    return this.#sql<{ data: string }>`SELECT data FROM goal_sessions WHERE goal_id = ${goalId} AND day >= ${fromDay} AND day <= ${toDay} ORDER BY id`
      .map((row) => JSON.parse(row.data) as PracticeSession);
  }

  #lastSession(goalId: string): PracticeSession | undefined {
    const [row] = this.#sql<{ data: string }>`SELECT data FROM goal_sessions WHERE goal_id = ${goalId} ORDER BY id DESC LIMIT 1`;
    return row ? (JSON.parse(row.data) as PracticeSession) : undefined;
  }

  review(id: string): ReviewItem | undefined {
    const [row] = this.#sql<{ data: string }>`SELECT data FROM goal_reviews WHERE id = ${id}`;
    return row ? (JSON.parse(row.data) as ReviewItem) : undefined;
  }

  #putReview(item: ReviewItem): void {
    this.#sql`INSERT INTO goal_reviews (id, goal_id, due, mastered, data) VALUES (${item.id}, ${item.goalId}, ${item.due}, ${item.mastered ? 1 : 0}, ${JSON.stringify(item)})
      ON CONFLICT(id) DO UPDATE SET due = excluded.due, mastered = excluded.mastered, data = excluded.data`;
  }

  /** 记下练习时错的题，明天开始考。同一件事里一字不差的题不重复记，算又错了一回。 */
  addMistakes(goalId: string, mistakes: { question: string; answer: string; why?: string }[], today: string, now: Date): ReviewItem[] {
    const open = this.#reviews(goalId).filter((item) => !item.mastered);
    return mistakes.map((mistake) => {
      const same = open.find((item) => item.question === mistake.question);
      const item = same
        ? { ...grade(same, false, today, now), answer: mistake.answer, ...(mistake.why ? { why: mistake.why } : {}) }
        : newReviewItem(goalId, mistake, today, now, crypto.randomUUID().slice(0, 6));
      this.#putReview(item);
      return item;
    });
  }

  /** 考了一道：对错记下，排下次。不是这件事的题返回 undefined。 */
  gradeReview(goalId: string, id: string, right: boolean, today: string, now: Date): ReviewItem | undefined {
    const item = this.review(id);
    if (!item || item.goalId !== goalId) return undefined;
    const next = grade(item, right, today, now);
    this.#putReview(next);
    return next;
  }

  #reviews(goalId: string): ReviewItem[] {
    return this.#sql<{ data: string }>`SELECT data FROM goal_reviews WHERE goal_id = ${goalId} ORDER BY due, id`.map((row) => JSON.parse(row.data) as ReviewItem);
  }

  /** 一件事现在的练习情况：这周练了几次、今天该考哪几道。 */
  practice(goalId: string, today: string): PracticeView {
    const reviews = this.#reviews(goalId);
    const open = reviews.filter((item) => !item.mastered);
    const last = this.#lastSession(goalId);
    return {
      week: this.sessions(goalId, mondayOf(today)),
      ...(last ? { last } : {}),
      due: open.filter((item) => item.due <= today),
      open: open.length,
      mastered: reviews.length - open.length,
    };
  }

  /** 那周（monday 起七天）的小结要用的数。 */
  week(goal: Goal, monday: string): WeekReview {
    const sunday = addDays(monday, 6);
    const inWeek = (at: string | null) => at !== null && at.slice(0, 10) >= monday && at.slice(0, 10) <= sunday;
    const reviews = this.#reviews(goal.id);
    return {
      monday,
      sessions: this.sessions(goal.id, monday, sunday),
      steps: settlePlan(goal.plan ?? [], addDays(sunday, 1)).filter((step) => step.day >= monday && step.day <= sunday),
      // createdAt、lastAt 是 UTC 时刻，按日子粗算够用：差的只是周日深夜、周一凌晨那几个小时。
      added: reviews.filter((item) => inWeek(item.createdAt)).length,
      mastered: reviews.filter((item) => item.mastered && inWeek(item.lastAt)).length,
    };
  }
}

/** 别的领域只读在追的事：在追的那几件、某一件、某天练了什么（加日程时对时间，主动那一块排问候）。 */
export type GoalReads = Pick<GoalStore, "active" | "get" | "practice">;

/** 系统提示里的一段：他在追的事，Sofy 每轮都看得到。 */
export function describeGoals(goals: Goal[], now: Date, timezone: string, store?: GoalReads): string {
  if (goals.length === 0) {
    return "对方还没说过在追什么事。";
  }
  const today = localDay(now, timezone);
  const lines = goals.map((goal) => {
    const parts = [`[goal ${goal.id}] ${goal.title}${goal.who ? `（${goal.who}的事，他是在替${goal.who}追）` : ""}`];
    if (goal.deadline) parts.push(`截止 ${goal.deadline.replace("T", " ")}${daysLeft(goal.deadline.slice(0, 10), now, timezone)}`);
    if (goal.rhythm) parts.push(`节奏：${goal.rhythm}`);
    if (goal.level) parts.push(`现在：${goal.level}`);
    if (goal.sticking) parts.push(`卡在：${goal.sticking}`);
    if (goal.nextStep) parts.push(`下一步：${goal.nextStep}`);
    parts.push(goal.nextAt ? `约好的下一次：${formatLocalISO(new Date(goal.nextAt), timezone)}` : "还没约下一次");
    if (goal.userSet?.length) parts.push(`他自己在长期页定的：${goal.userSet.join("、")}（别改，他这句明确要改才填 userAsked）`);
    const practice = store ? describePractice(goal.plan ?? [], store.practice(goal.id, today), today) : [];
    if (!goal.plan?.length && store) practice.unshift("还没排每天做什么：聊到它时用 plan_goal 排接下来一两周");
    return [`- ${parts.join("；")}`, ...practice.map((line) => `  ${line}`)].join("\n");
  });
  return `对方在追的事（背景资料。约好的时间到了系统会叫你开口，没到就别提）：\n${lines.join("\n")}`;
}

/**
 * 在追的事在对话和主控台里的样子：一张卡，同一个 key 一直更新它。倒计时、约好的下一次这些画在 goal 块里。
 * 卡上固定的字按他说话的语言（locale 是系统小字那套），事情本身的名字、下一步是 Sofy 用他的话写的。
 */
export function goalCard(goal: Goal, now: Date, timezone: string, locale: string, practice?: PracticeView): Extract<FeedBody, { type: "card" }> {
  const lang = langFromLocale(locale);
  const deadlineDay = goal.deadline?.slice(0, 10);
  const days = deadlineDay ? daysUntil(deadlineDay, now, timezone) : undefined;
  const block: Extract<CardBlock, { type: "goal" }> = { type: "goal" };
  if (deadlineDay && days !== undefined) {
    block.daysLeft = days;
    block.deadline = deadlineText(goal.deadline!, locale);
    const start = goal.createdAt ? new Date(goal.createdAt).getTime() : NaN;
    const end = zonedDateToDate(deadlineDay, timezone)?.getTime();
    if (end && Number.isFinite(start) && end > start) block.elapsed = Math.min(1, Math.max(0, (now.getTime() - start) / (end - start)));
  }
  // 约好的时间已经过了（他没回、也没改约）：不再写那个过期的钟点，只留要做的那一步。
  if (goal.nextAt && new Date(goal.nextAt) > now) block.next = { when: capitalizeFirst(formatWhen(new Date(goal.nextAt), now, timezone, locale), locale), ...(goal.nextStep ? { what: goal.nextStep } : {}) };
  // 没约时间：App 认得「下一步」「Next」这两个词，照原样显示、不拼成"下一次在…"，所以这里不翻（别的语言 App 那边再换成自己的说法）。
  else if (goal.nextStep) block.next = { when: lang === "zh-Hans" || lang === "zh-Hant" ? "下一步" : "Next", what: goal.nextStep };
  if (goal.level) block.level = goal.level;
  if (goal.sticking) block.sticking = goal.sticking;
  if (goal.who) block.who = goal.who;
  const hasBlock = Object.keys(block).length > 1;
  // 计划和练习画在 goal 块下面：这几天做什么（打勾），这周练了多少、错题本。
  const extra = practice && goal.status === "active" ? practiceBlocks(goal.plan ?? [], practice, localDay(now, timezone), locale) : [];
  const blocks = [...(hasBlock ? [block] : []), ...extra];
  const actions: CardAction[] = [];
  // 现在就能开始下一步：点了等于他说了这句，Sofy 接着陪他做。
  if (goal.status === "active" && goal.nextStep) actions.push({ id: "start", title: t(lang, "goal.startNow"), style: "primary", do: "reply", value: t(lang, "goal.startNowSay", { step: goal.nextStep }) });
  // 错题本里今天有到期的：一键开考，题和答案 Sofy 在系统提示里看得到（describePractice）。替别人追的，题是出给那个人的。
  const due = goal.status === "active" ? (practice?.due.length ?? 0) : 0;
  if (due) {
    actions.push({
      id: "review",
      title: goal.who ? t(lang, "goal.quizFor", { who: goal.who, count: due }) : t(lang, "goal.review", { count: due }),
      style: actions.length ? "secondary" : "primary",
      do: "reply",
      value: goal.who ? t(lang, "goal.quizForSay", { who: goal.who }) : t(lang, "goal.reviewSay"),
    });
  }
  return {
    type: "card",
    key: `goal-${goal.id}`,
    title: goal.title,
    ...(goal.rhythm ? { detail: goal.rhythm } : {}),
    ...(blocks.length ? { blocks } : {}),
    ...(actions.length ? { actions } : {}),
    shelf: "now",
    rank: 1,
    ...(goal.nextAt ? { at: goal.nextAt } : deadlineDay ? { at: (zonedDateToDate(deadlineDay, timezone) ?? now).toISOString() } : {}),
    // 约好的下一次：手机上到点弹通知，也写进他的日历。模型没写那句话时用下一步兜底，不能因为少一句话就不提醒。
    ...(goal.nextAt && new Date(goal.nextAt) > now ? { remind: { at: goal.nextAt, text: goal.nudge ?? goal.nextStep ?? goal.title } } : {}),
  };
}

/**
 * 截止那天给人看的样子：简体中文照旧写「12月6日 周日」「12月6日 周日 09:00」，
 * 别的语言按当地习惯（Sun, Dec 6、12月6日(日) 9:00、12월 6일 (일) 오전 9:00）。
 */
function deadlineText(deadline: string, locale: string): string {
  const [year, month, date] = deadline.slice(0, 10).split("-").map(Number);
  const time = deadline.length > 10 ? deadline.slice(11, 16) : undefined;
  if (langFromLocale(locale) === "zh-Hans") {
    const weekday = `周${"日一二三四五六"[new Date(Date.UTC(year!, month! - 1, date!)).getUTCDay()]}`;
    return `${month}月${date}日 ${weekday}${time ? ` ${time}` : ""}`;
  }
  const [hour, minute] = (time ?? "00:00").split(":").map(Number);
  const at = new Date(Date.UTC(year!, month! - 1, date!, hour ?? 0, minute ?? 0));
  return capitalizeFirst(new Intl.DateTimeFormat(locale, { timeZone: "UTC", month: "short", day: "numeric", weekday: "short", ...(time ? { hour: "numeric", minute: "2-digit" } : {}) }).format(at), locale);
}

/** 离那天还有几天，按他的本地日期算；0 是今天，负数是已经过了。 */
function daysUntil(day: string, now: Date, timezone: string): number | undefined {
  const target = zonedDateToDate(day, timezone);
  if (!target) return undefined;
  const today = zonedDateToDate(localDay(now, timezone), timezone) ?? now;
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}

function daysLeft(day: string, now: Date, timezone: string): string {
  const days = daysUntil(day, now, timezone);
  if (days === undefined) return "";
  if (days < 0) return "，已经过了";
  if (days === 0) return "，就是今天";
  return `，还有 ${days} 天`;
}
