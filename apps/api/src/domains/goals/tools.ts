import { localDay } from "@sofy/memory";
import { addDays, checkOff, nextTodo, PLAN_LIMITS, replan, sayDay } from "./goal-practice.ts";
import { GOAL_FIELDS, goalCard, type Goal, type GoalField, type GoalStore } from "./goals.ts";
import { log } from "../../platform/log.ts";
import { formatLocalISO, zonedLocalToDate } from "../../platform/time.ts";
import { describeCalendarFailure, describeRemoval, removeFromPhoneCalendar, writeToPhoneCalendar } from "../tools/calendar.ts";
import { defineTool, functionTool, LIMITS, list, optionalText, text, ToolInputError, type ToolContext, type ToolHost } from "../tools/kit.ts";

/** 在追的事的工具要的：通用的那些，加上在追的事这本账。SofyAgent 实现它。 */
export interface GoalToolHost extends ToolHost {
  readonly goals: GoalStore;
  /** 在追的事改了，开着的 App 的长期页换上新的列表。 */
  goalsChanged(): void;
}

/**
 * 在追的事：记下、更新他在追的一件事（存在后端），约好的下一次排一个定时任务让 Sofy 到点主动开口，
 * 同时写进他手机的日历（手机执行，结果如实交还）。
 */

interface TrackGoalInput {
  id?: string;
  title: string;
  who?: string;
  deadline?: string;
  rhythm?: string;
  level?: string;
  sticking?: string;
  nextStep?: string;
  nextAt?: string;
  nudge?: string;
  done?: boolean;
  outcome?: string;
  /** 他这一句明确要改他自己在长期页定过的格子。 */
  userAsked?: boolean;
}

/** 他在长期页改的：给了的格子换上，clear 里的清掉。 */
export interface UserGoalEdit {
  id: string;
  title?: string;
  deadline?: string;
  rhythm?: string;
  nextStep?: string;
  nextAt?: string;
  clear: GoalField[];
  done?: boolean;
}

/** 约好的一次在日历里占多久。 */
const SESSION_MINUTES = 30;

export const trackGoalTool = defineTool<TrackGoalInput, GoalToolHost>({
  name: "track_goal",
  runsOn: "server",
  definition: () =>
    functionTool(
      "track_goal",
      "记下或更新他在追的一件事：考试、面试、想学会的、想养成的。他第一次说起就记，知道多少记多少；有了进展、卡住、改了时间，用同一个 id 更新；结束了 done 加结果。约好的下一次（nextAt）到点你会去找他，也会进他手机日历，不用另设提醒。帮忙就直接给东西：要点、第一步、第一道题；没跟上就排松，不催。",
      {
        type: "object",
        properties: {
          id: { type: "string", description: "更新已有的事时填它的 id（见系统提示里的 [goal …]）；新的一件事不填。" },
          title: { type: "string", description: `用他的话，看得出终点（12 月雅思口语 6.5）；替别人追的带上那个人。${LIMITS.goalTitle} 字内。` },
          who: { type: "string", description: "这件事是谁的：他自己的不填；他替别人追的（孩子、爸妈、伴侣、他带的学生）写那个人的名字，记忆里记过这个人就用记忆里的名字，比如「小明」。计划、提醒、小结都是给他看的，他是陪着那个人的。" },
          deadline: { type: "string", description: "截止，本地时间 YYYY-MM-DD，有钟点写到分钟（会进日历）。" },
          rhythm: { type: "string", description: `节奏（每周 3 次，每次 20 分钟），${LIMITS.goalShort} 字内。` },
          level: { type: "string", description: `他现在的水平，用他的话，${LIMITS.goalShort} 字内。` },
          sticking: { type: "string", description: `卡在哪，${LIMITS.goalShort} 字内。` },
          nextStep: { type: "string", description: `下一次做的一件具体的事，${LIMITS.goalShort} 字内。` },
          nextAt: { type: "string", description: "约好的下一次，本地时间 YYYY-MM-DDTHH:mm；他没说就按他的空闲定，并告诉他。" },
          nudge: { type: "string", description: `到点时弹在他手机上的那句话，你的口吻，说具体的事，比如"Part 2 那道描述地方的题，五分钟再来一遍？"。不说"记得学习哦"。不超过 ${LIMITS.goalNudge} 字。` },
          done: { type: "boolean", description: "结束了：考完、做到了、不追了。" },
          userAsked: { type: "boolean", description: "他这一句明确要改他自己在长期页定过的那几格（系统提示里写着「他自己在长期页定的」）时填 true；不填时那几格不会改。" },
          outcome: { type: "string", description: `done 时的结果，${LIMITS.goalShort} 字内。` },
        },
        required: ["title"],
        additionalProperties: false,
      },
    ),
  parse(args) {
    const deadline = optionalText(args, "deadline", 16);
    if (deadline && !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(deadline)) throw new ToolInputError("deadline 的格式应为 YYYY-MM-DD 或 YYYY-MM-DDTHH:mm");
    const nextAt = optionalText(args, "nextAt", 16);
    if (nextAt && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(nextAt)) throw new ToolInputError("nextAt 的格式应为 YYYY-MM-DDTHH:mm");
    const optional = (key: keyof TrackGoalInput, max: number) => {
      const value = optionalText(args, key, max);
      return value ? { [key]: value } : {};
    };
    return {
      title: text(args, "title", LIMITS.goalTitle),
      ...optional("id", 40),
      ...optional("who", 12),
      ...(deadline ? { deadline } : {}),
      ...optional("rhythm", LIMITS.goalShort),
      ...optional("level", LIMITS.goalShort),
      ...optional("sticking", LIMITS.goalShort),
      ...optional("nextStep", LIMITS.goalShort),
      ...(nextAt ? { nextAt } : {}),
      ...optional("nudge", LIMITS.goalNudge),
      ...(args.done === true ? { done: true } : {}),
      ...optional("outcome", LIMITS.goalShort),
      ...(args.userAsked === true ? { userAsked: true } : {}),
    };
  },
  async run(input, context) {
    const { host } = context;
    const { goal, calendar, kept } = await saveGoal(input, [], context);
    const keptNote = kept.length ? `${kept.join("、")}是他自己在长期页定的，没改；他明确要改时再带 userAsked: true。` : "";
    if (goal.status === "done") return `记下了，这件事结束了，卡片从主控台撤掉了。${calendar}问问他下一件想追什么。`;
    const plan = goal.plan?.length ? "" : "还没排每天做什么：知道他每周能花多少时间了，就用 plan_goal 排接下来一两周。";
    if (!goal.nextAt) return `记下了，id ${goal.id}。${keptNote}${calendar}还没约下一次：替他定一个下一次的时间，再用 track_goal 更新 nextAt。${plan}卡片已经在他面前了，别把卡上的内容再念一遍。`;
    return `记下了，id ${goal.id}。${keptNote}下一次 ${formatLocalISO(new Date(goal.nextAt), host.timezone)}，到点他手机上会弹${goal.nudge ? "你写的那句话" : "一条通知"}，你也会在对话里主动开口。${calendar}${plan}卡片已经在他面前了，别把卡上的内容再念一遍。`;
  },
});

/**
 * 他在长期页直接改一件事：和 Sofy 用 track_goal 改走同一条路（定时、日历、卡片都跟着变），
 * 改过的格子记成他定的。格式不对、时间已经过去抛 ToolInputError。
 */
export async function editGoalByUser(edit: UserGoalEdit, context: Omit<ToolContext<GoalToolHost>, "by">): Promise<Goal> {
  const existing = context.host.goals.get(edit.id);
  if (!existing) throw new ToolInputError(`没有 id 为 ${edit.id} 的事`);
  if (edit.deadline && !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(edit.deadline)) throw new ToolInputError("deadline 的格式应为 YYYY-MM-DD 或 YYYY-MM-DDTHH:mm");
  if (edit.nextAt && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(edit.nextAt)) throw new ToolInputError("nextAt 的格式应为 YYYY-MM-DDTHH:mm");
  const input: TrackGoalInput = {
    id: edit.id,
    title: edit.title ?? existing.title,
    ...(edit.deadline ? { deadline: edit.deadline } : {}),
    ...(edit.rhythm ? { rhythm: edit.rhythm } : {}),
    ...(edit.nextStep ? { nextStep: edit.nextStep } : {}),
    ...(edit.nextAt ? { nextAt: edit.nextAt } : {}),
    ...(edit.done ? { done: true } : {}),
  };
  return (await saveGoal(input, edit.clear, { ...context, by: "user" })).goal;
}

/** 这次改了的格子：新值和原来的不一样。 */
function changedFields(before: Goal | undefined, after: Goal): GoalField[] {
  return GOAL_FIELDS.filter((field) => (before?.[field] ?? null) !== (after[field] ?? null));
}

/**
 * 记下、改一件事，定时任务、手机日历、卡片跟着变。clear 是他在页面上清掉的格子。
 * 模型来改的（by 没有）：他自己定过的格子不动，除非 userAsked；kept 是没动的那几格。
 */
async function saveGoal(input: TrackGoalInput, clear: readonly GoalField[], { host, turn, now, by }: ToolContext<GoalToolHost>): Promise<{ goal: Goal; calendar: string; kept: GoalField[] }> {
  const existing = input.id ? host.goals.get(input.id) : undefined;
  if (input.id && !existing) throw new ToolInputError(`没有 id 为 ${input.id} 的事`);
  // 他自己定过的格子：模型没被他明说要改，就当没给。
  const kept: GoalField[] = [];
  if (by !== "user" && !input.userAsked && existing?.userSet?.length) {
    for (const field of existing.userSet) {
      const given = input[field];
      if (given !== undefined && given !== existing[field]) {
        kept.push(field);
        if (field === "title") input.title = existing.title;
        else delete input[field];
      }
    }
  }
  const cleared = new Set(clear);
  let nextAt = cleared.has("nextAt") ? null : existing?.nextAt ?? null;
  if (input.nextAt) {
    const at = zonedLocalToDate(input.nextAt, host.timezone);
    if (!at) throw new ToolInputError("nextAt 的格式应为 YYYY-MM-DDTHH:mm");
    if (at.getTime() <= now.getTime()) throw new ToolInputError(`${input.nextAt} 已经过去了，现在是 ${formatLocalISO(now, host.timezone)}`);
    nextAt = at.toISOString();
  }
  // 记忆里记得这个人就用记忆里的名字，长期页按人分组、点开那个人的页面都靠它对上。
  const named = input.who ?? existing?.who;
  const who = named ? (host.knownPerson(named)?.name ?? named) : undefined;
  const goal: Goal = {
    id: existing?.id ?? crypto.randomUUID().slice(0, 8),
    title: input.title,
    ...(who ? { who } : {}),
    deadline: input.deadline ?? (cleared.has("deadline") ? null : existing?.deadline ?? null),
    rhythm: input.rhythm ?? (cleared.has("rhythm") ? null : existing?.rhythm ?? null),
    level: input.level ?? existing?.level ?? null,
    sticking: input.sticking ?? existing?.sticking ?? null,
    nextStep: input.nextStep ?? (cleared.has("nextStep") ? null : existing?.nextStep ?? null),
    nextAt: input.done ? null : nextAt,
    nudge: input.nudge ?? (input.nextAt || cleared.has("nextAt") ? null : existing?.nudge ?? null),
    status: input.done ? "done" : "active",
    outcome: input.outcome ?? existing?.outcome ?? null,
    scheduleId: existing?.scheduleId ?? null,
    ...(existing?.plan ? { plan: existing.plan } : {}),
    ...(existing?.userSet?.length ? { userSet: existing.userSet } : {}),
    ...(existing ? (existing.createdAt ? { createdAt: existing.createdAt } : {}) : { createdAt: now.toISOString() }),
    updatedAt: now.toISOString(),
  };
  const rescheduled = goal.nextAt !== (existing?.nextAt ?? null);
  // 约好的下一次换了时间（或者结束了）：旧的定时任务撤掉，按新的排。
  if (goal.scheduleId && (rescheduled || goal.status === "done")) {
    await host.cancelScheduled(goal.scheduleId);
    goal.scheduleId = null;
  }
  if (goal.nextAt && goal.status === "active" && !goal.scheduleId) {
    goal.scheduleId = await host.scheduleAt(new Date(goal.nextAt), "checkin", { goalId: goal.id, at: goal.nextAt });
  }
  // 他手机日历里的那几条跟着变：改了时间或者结束了，旧的删掉；新的时间写进去。删没删成、写没写成都如实交代。
  const calendarNotes: string[] = [];
  const deadlineChanged = goal.deadline !== (existing?.deadline ?? null);
  goal.deadlineEventId = existing?.deadlineEventId ?? null;
  goal.sessionEventId = existing?.sessionEventId ?? null;
  if (goal.deadlineEventId && (deadlineChanged || goal.status === "done")) {
    calendarNotes.push(describeRemoval(await removeFromPhoneCalendar(host, goal.deadlineEventId), "日历里原来那条（这件事本身）"));
    goal.deadlineEventId = null;
  }
  if (goal.sessionEventId && (rescheduled || goal.status === "done")) {
    calendarNotes.push(describeRemoval(await removeFromPhoneCalendar(host, goal.sessionEventId), "日历里原来约的那次"));
    goal.sessionEventId = null;
  }
  // 同一件事这一轮已经用 add_event 记成日程了（"明天三点字节二面"）：日历里那条就是它，不再写第二条；
  // 对话和近期里那张日程卡撤掉，只留在追的事这一张（一句话出了两张卡，近期里也是两份）。
  const deadlineAt = goal.deadline && goal.deadline.length > 10 ? zonedLocalToDate(goal.deadline, host.timezone) : null;
  const sameEvent = deadlineAt ? host.shelfCards().find((card) => card.event && !card.event.allDay && Math.abs(new Date(card.event.start).getTime() - deadlineAt.getTime()) < 60_000) : undefined;
  if (sameEvent && goal.status === "active" && deadlineChanged) {
    goal.deadlineEventId = sameEvent.event?.eventId ?? null;
    // 那张卡还在等他手机连上补写进日历（他在电脑上说的）：改挂到这件事上，卡撤了也照样补。
    if (sameEvent.key && !sameEvent.event?.added) host.calendarMove({ kind: "card", key: sameEvent.key }, { kind: "goal", id: goal.id, field: "deadlineEventId" });
    host.putCard({ ...sameEvent, keepUntil: now.toISOString() });
  } else if (goal.status === "active" && goal.deadline && goal.deadline.length > 10 && deadlineChanged) {
    // 面试、考试本身有具体时刻：那一刻也写进日历。
    const start = zonedLocalToDate(goal.deadline, host.timezone);
    if (start && start > now) {
      const result = await writeToPhoneCalendar(host, {
        title: goal.title,
        start: start.toISOString(),
        end: new Date(start.getTime() + 60 * 60_000).toISOString(),
        allDay: false,
        timezone: host.timezone,
        added: false,
      }, { later: { kind: "goal", id: goal.id, field: "deadlineEventId" } });
      if (result.ok) goal.deadlineEventId = result.detail ?? null;
      calendarNotes.push(result.ok ? "这件事本身的时间写进了他手机的日历。" : result.error === "queued" ? "这件事本身的时间等他打开手机上的 Sofy 时会自动写进日历，现在还没写。" : `这件事本身的时间没写进日历（${describeCalendarFailure(result.error)}），照实说。`);
    }
  }
  if (goal.status === "active" && goal.nextAt && rescheduled) {
    const start = new Date(goal.nextAt);
    const notes = goal.nudge ?? goal.nextStep;
    const result = await writeToPhoneCalendar(host, {
      title: goal.title,
      start: start.toISOString(),
      end: new Date(start.getTime() + SESSION_MINUTES * 60_000).toISOString(),
      allDay: false,
      timezone: host.timezone,
      added: false,
      ...(notes ? { notes } : {}),
    }, { later: { kind: "goal", id: goal.id, field: "sessionEventId" } });
    if (result.ok) goal.sessionEventId = result.detail ?? null;
    calendarNotes.push(result.ok ? "约好的下一次也写进了他手机的日历。" : result.error === "queued" ? "约好的下一次等他打开手机上的 Sofy 时会自动写进日历，现在还没写；到点你照样主动开口。" : `约好的下一次没写进日历（${describeCalendarFailure(result.error)}），别说放进日历了；到点的通知和你主动开口不受影响。`);
  }
  if (by === "user") {
    const userSet = [...new Set([...(existing?.userSet ?? []), ...changedFields(existing, goal)])];
    if (userSet.length) goal.userSet = userSet;
  }
  host.goals.put(goal);
  host.goalsChanged();
  log.info("goals.saved", { goal: goal.id, status: goal.status, by: by ?? "model", hasNext: goal.nextAt !== null });

  const card = goalCard(goal, now, host.timezone, host.noteLocale, host.goals.practice(goal.id, localDay(now, host.timezone)));
  // 在追的事的卡不占"一轮一张卡"的名额：同一轮里还可以再给日程。
  if (goal.status === "done") {
    host.putCard({ ...card, detail: goal.outcome ?? host.msg("goal.ended"), keepUntil: now.toISOString() });
  } else {
    host.putCard(card);
  }
  turn.acted = true;
  return { goal, calendar: calendarNotes.join(""), kept };
}

/** 计划、练习改了以后，那张卡原地换成最新的。 */
function showGoal(host: GoalToolHost, goal: Goal, now: Date): void {
  host.putCard(goalCard(goal, now, host.timezone, host.noteLocale, host.goals.practice(goal.id, localDay(now, host.timezone))));
}

function activeGoal(host: GoalToolHost, id: string): Goal {
  const goal = host.goals.get(id);
  if (!goal) throw new ToolInputError(`没有 id 为 ${id} 的事`);
  if (goal.status !== "active") throw new ToolInputError(`「${goal.title}」已经结束了`);
  return goal;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

interface PlanGoalInput {
  id: string;
  steps: { day: string; what: string }[];
}

/**
 * 排计划：一件事拆成哪天做哪件小事。从今天起重排，做过的、过去的留着。
 * 卡上画这几天的几步，没做成的标出来；Sofy 到点开口、他打开 App 时都看得到。
 */
export const planGoalTool = defineTool<PlanGoalInput, GoalToolHost>({
  name: "plan_goal",
  runsOn: "server",
  definition: () =>
    functionTool(
      "plan_goal",
      "给在追的一件事排接下来一两周每天做什么，每步十五到三十分钟、写清做什么做多少。知道他每周能花多少时间就排；没做成、他说太紧太松、时间变了，从今天起重排，做过的留着。",
      {
        type: "object",
        properties: {
          id: { type: "string", description: "那件事的 id（见系统提示里的 [goal …]）。" },
          steps: {
            type: "array",
            minItems: 1,
            maxItems: PLAN_LIMITS.future,
            description: "从今天起排的每一步，按日子排好。一天一般一步，他说一天能练两回才排两步；他说的休息日不排。",
            items: {
              type: "object",
              properties: {
                day: { type: "string", description: "哪天，他所在时区的 YYYY-MM-DD，不早于今天。" },
                what: { type: "string", description: `这天做的一件小事，不超过 ${PLAN_LIMITS.stepText} 字。` },
              },
              required: ["day", "what"],
              additionalProperties: false,
            },
          },
        },
        required: ["id", "steps"],
        additionalProperties: false,
      },
    ),
  parse(args) {
    const steps = list(args, "steps", 1, PLAN_LIMITS.future).map((step) => {
      const day = text(step, "day", 10);
      if (!DAY.test(day)) throw new ToolInputError("steps 里的 day 格式应为 YYYY-MM-DD");
      return { day, what: text(step, "what", PLAN_LIMITS.stepText) };
    });
    return { id: text(args, "id", 40), steps };
  },
  async run(input, { host, turn, now }) {
    const goal = activeGoal(host, input.id);
    const today = localDay(now, host.timezone);
    const past = input.steps.filter((step) => step.day < today);
    if (past.length === input.steps.length) throw new ToolInputError(`排的日子都过去了，今天是 ${today}`);
    const tooFar = addDays(today, 366);
    if (input.steps.some((step) => step.day > tooFar)) throw new ToolInputError("最远排到一年以内");
    const plan = replan(goal.plan ?? [], input.steps, today);
    const next = nextTodo(plan, today);
    const updated: Goal = { ...goal, plan, ...(next ? { nextStep: next.what } : {}), updatedAt: now.toISOString() };
    host.goals.put(updated);
    host.goalsChanged();
    showGoal(host, updated, now);
    turn.acted = true;
    const ahead = plan.filter((step) => step.day >= today && step.status === "todo");
    log.info("goals.planned", { goal: goal.id, steps: ahead.length });
    return `排好了，从${sayDay(ahead[0]!.day, today)}到${sayDay(ahead[ahead.length - 1]!.day, today)}一共 ${ahead.length} 步${past.length ? `（早于今天的 ${past.length} 步没排进去）` : ""}，卡上已经画出来了，别再念一遍。${goal.nextAt ? "" : "还没约下一次的钟点：用 track_goal 的 nextAt 定一个。"}`;
  },
});

interface LogPracticeInput {
  id: string;
  did: string;
  minutes?: number;
  how?: string;
  mistakes: { question: string; answer: string; why?: string }[];
  reviewed: { id: string; right: boolean }[];
}

/** 一次最多记几道错题、考几道旧题。 */
const PRACTICE_LIMITS = { mistakes: 10, reviewed: 20, question: 200, answer: 200, why: 60 } as const;

/**
 * 练完一次记一笔：练了什么、多久、感觉怎样；错的题进错题本，隔几天再考；考旧题的对错排下次。
 * 那天计划里的那一步自动打勾。
 */
export const logPracticeTool = defineTool<LogPracticeInput, GoalToolHost>({
  name: "log_practice",
  runsOn: "server",
  definition: () =>
    functionTool(
      "log_practice",
      "他为在追的事练完一次时记一笔（跟你练的、他说做完了、家长说孩子做完了）。答错的题题目和答案写全放进 mistakes，以后照着考；考了错题本里的旧题，对错放进 reviewed。记完说一处好的、一处要改的。只是聊起、没练，不记。",
      {
        type: "object",
        properties: {
          id: { type: "string", description: "那件事的 id（见系统提示里的 [goal …]）。" },
          did: { type: "string", description: `练了什么，一句话，${LIMITS.goalShort} 字内。` },
          minutes: { type: "integer", minimum: 1, maximum: 600, description: "练了几分钟，知道才填。" },
          how: { type: "string", description: `练得怎样，一句话，${LIMITS.goalShort} 字内。` },
          mistakes: {
            type: "array",
            maxItems: PRACTICE_LIMITS.mistakes,
            description: "这次他答错的题，进错题本。没有就不填。",
            items: {
              type: "object",
              properties: {
                question: { type: "string", description: "题目，能单拿出来再考他一遍：选择题连选项一起写。" },
                answer: { type: "string", description: "正确答案。" },
                why: { type: "string", description: `可选，他错在哪，下次考的时候提醒用。不超过 ${PRACTICE_LIMITS.why} 字。` },
              },
              required: ["question", "answer"],
              additionalProperties: false,
            },
          },
          reviewed: {
            type: "array",
            maxItems: PRACTICE_LIMITS.reviewed,
            description: "这次考了错题本里的哪几道旧题、答对没有。",
            items: {
              type: "object",
              properties: {
                id: { type: "string", description: "旧题的 id（系统提示里的 [r …]）。" },
                right: { type: "boolean", description: "这回答对了没有。" },
              },
              required: ["id", "right"],
              additionalProperties: false,
            },
          },
        },
        required: ["id", "did"],
        additionalProperties: false,
      },
    ),
  parse(args) {
    const minutes = args.minutes;
    if (minutes !== undefined && (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 1 || minutes > 600)) throw new ToolInputError("minutes 是 1 到 600 的整数");
    const how = optionalText(args, "how", LIMITS.goalShort);
    const mistakes = args.mistakes === undefined ? [] : list(args, "mistakes", 0, PRACTICE_LIMITS.mistakes).map((item) => {
      const why = optionalText(item, "why", PRACTICE_LIMITS.why);
      return { question: text(item, "question", PRACTICE_LIMITS.question), answer: text(item, "answer", PRACTICE_LIMITS.answer), ...(why ? { why } : {}) };
    });
    const reviewed = args.reviewed === undefined ? [] : list(args, "reviewed", 0, PRACTICE_LIMITS.reviewed).map((item) => {
      if (typeof item.right !== "boolean") throw new ToolInputError("reviewed 里的 right 要是 true 或 false");
      return { id: text(item, "id", 20), right: item.right };
    });
    return { id: text(args, "id", 40), did: text(args, "did", LIMITS.goalShort), ...(minutes !== undefined ? { minutes } : {}), ...(how ? { how } : {}), mistakes, reviewed };
  },
  async run(input, { host, turn, now }) {
    const goal = activeGoal(host, input.id);
    const today = localDay(now, host.timezone);
    host.goals.addSession({ goalId: goal.id, day: today, at: now.toISOString(), did: input.did, minutes: input.minutes ?? null, how: input.how ?? null });
    const added = input.mistakes.length ? host.goals.addMistakes(goal.id, input.mistakes, today, now) : [];
    const graded = input.reviewed.map((item) => host.goals.gradeReview(goal.id, item.id, item.right, today, now));
    const unknown = input.reviewed.filter((_, index) => !graded[index]).map((item) => item.id);
    const plan = checkOff(goal.plan ?? [], today, input.did);
    const next = nextTodo(plan, addDays(today, 1));
    const updated: Goal = { ...goal, plan, ...(next ? { nextStep: next.what } : {}), updatedAt: now.toISOString() };
    host.goals.put(updated);
    host.goalsChanged();
    showGoal(host, updated, now);
    host.note("checkmark.circle", (added.length ? host.msg("note.practiceMistakes", { count: added.length }) : host.msg("note.practiceLogged")));
    turn.acted = true;
    log.info("goals.practice", { goal: goal.id, mistakes: added.length, reviewed: graded.filter(Boolean).length });
    const view = host.goals.practice(goal.id, today);
    const mastered = graded.filter((item) => item?.mastered).length;
    const notes = [
      "记下了，今天计划里那一步打了勾，卡上也更新了。",
      added.length ? `${added.length} 道错题进了错题本，明天开始考。` : "",
      graded.some(Boolean) ? `旧题考了 ${graded.filter(Boolean).length} 道${mastered ? `，${mastered} 道已经掌握，不再考` : ""}。` : "",
      unknown.length ? `这几个 id 不在这件事的错题本里，没记：${unknown.join("、")}。` : "",
      view.due.length ? `今天还有 ${view.due.length} 道到期的没考，他有劲的话可以接着考。` : "",
      next ? `下一步是${sayDay(next.day, today)}「${next.what}」。` : "后面没排了：用 plan_goal 排接下来几天。",
      goal.nextAt && new Date(goal.nextAt) > now ? "" : "下一次的钟点还没约：用 track_goal 的 nextAt 定好。",
    ];
    return notes.filter(Boolean).join("");
  },
});
