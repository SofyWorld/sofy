import type { CardAction, CardBody, GoalView, ReminderView, TrackedMetricView } from "@sofy/protocol";
import { groundForTopic, pickGround, purposeOf, type ThingGround } from "./ground.ts";
import { guessTopic, isThingTopic, type ThingTopic } from "./topic.ts";
import type { ThingFace } from "./face.ts";

/**
 * 只有一种对象：事。今天、长期、回顾是事的三种状态，卡是事在任何一处的样子。
 * 这里是三处共用的卡的数据；卡面五层（底、标题、内容、左下角、右下角）由 face.ts 算。
 */

export type ThingSource =
  | { kind: "card"; itemId: string; card: CardBody }
  | { kind: "reminder"; reminder: ReminderView }
  | { kind: "goal"; goal: GoalView }
  | { kind: "tracked"; metrics: readonly TrackedMetricView[] }
  | { kind: "achievement"; achievement: Achievement };

/** 回顾里的一枚成就：现在只有「做完」一种，由他结束的在追的事生成。 */
export interface Achievement {
  id: string;
  kind: "finished" | "saved" | "streak" | "first";
  goal: GoalView;
  at: Date;
}

/** 右下角：要他动手时放行动按钮，否则放黏土物件，两样不同时出现。 */
export type ThingCorner = { kind: "action"; action: CardAction } | { kind: "object"; name?: string };

export type ThingMiddle = { kind: "lines"; lines: string[] } | { kind: "time"; at: Date } | { kind: "metrics"; metrics: readonly TrackedMetricView[] } | { kind: "none" };

export interface ThingCard {
  id: string;
  title: string;
  topic: ThingTopic;
  /** 左下角写的：挂了人就写人，没有就是 undefined，界面写话题名。 */
  person?: string;
  middle: ThingMiddle;
  ground: ThingGround;
  corner: ThingCorner;
  /** 详情的引语：Sofy 的一句话结论。 */
  quote?: string;
  pinned: boolean;
  source: ThingSource;
  /** 摆好底色后算好的五层；null 是算过、套不进五层（不出这张卡）。 */
  face?: ThingFace | null;
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/** 对话流（或主控台摆着的）里的一张卡。 */
export function thingFromCard(card: CardBody, itemId: string, pinned: boolean, now: Date): ThingCard {
  const topic = guessTopic(card.title, card.detail);
  const start = card.event?.start ?? card.remind?.at;
  const detail = nonEmpty(card.detail);
  const middle: ThingMiddle = start ? { kind: "time", at: new Date(start) } : detail ? { kind: "lines", lines: [detail] } : { kind: "none" };
  const actions = card.actions ?? [];
  const action = actions.find((candidate) => candidate.style === "primary") ?? actions[0];
  const person = (card.blocks ?? []).flatMap((block) => (block.type === "goal" && "who" in block && typeof block.who === "string" && block.who.trim() ? [block.who.trim()] : []))[0];
  return {
    id: `card-${itemId}`,
    title: card.title,
    topic,
    ...(person ? { person } : {}),
    middle,
    ground: pickGround(purposeOf(card, now)),
    corner: action ? { kind: "action", action } : { kind: "object", ...(card.object?.name ? { name: card.object.name } : {}) },
    ...(card.detail ? { quote: card.detail } : {}),
    pinned,
    source: { kind: "card", itemId, card },
  };
}

/** 一次性的提醒：中间是钟点，右下一只铃铛。 */
export function thingFromReminder(reminder: ReminderView, pinned: boolean, now: Date): ThingCard {
  const at = new Date(reminder.at);
  const timedToday = at > now && at.toDateString() === now.toDateString();
  return {
    id: `reminder-${reminder.id}`,
    title: reminder.text,
    topic: guessTopic(reminder.text),
    middle: { kind: "time", at },
    ground: pickGround({ timedToday }),
    corner: { kind: "object", name: "bell" },
    pinned,
    source: { kind: "reminder", reminder },
  };
}

/** 一件事归哪个文件夹：后端起好了话题就照它，没有才按标题里的词猜。 */
export function goalTopic(goal: GoalView): ThingTopic {
  return isThingTopic(goal.topic) ? goal.topic : guessTopic(goal.title, goal.nextStep, goal.rhythm);
}

/** 在追的事的卡：中间写现在到哪、下一步；左下角写替谁追的。 */
export function thingFromGoal(goal: GoalView): ThingCard {
  const topic = goalTopic(goal);
  const lines = [goal.level, goal.nextStep ?? goal.rhythm].flatMap((line) => (nonEmpty(line) ? [line!.trim()] : []));
  const quote = goal.level ?? goal.nextStep;
  return {
    id: `goal-${goal.id}`,
    title: goal.title,
    topic,
    ...(goal.who ? { person: goal.who } : {}),
    middle: lines.length ? { kind: "lines", lines } : { kind: "none" },
    ground: groundForTopic(topic),
    corner: { kind: "object" },
    ...(quote ? { quote } : {}),
    pinned: false,
    source: { kind: "goal", goal },
  };
}

/** 一枚成就的卡：底一律是墨色。 */
export function thingFromAchievement(achievement: Achievement): ThingCard {
  const goal = achievement.goal;
  return {
    id: achievement.id,
    title: goal.title,
    topic: goalTopic(goal),
    ...(goal.who ? { person: goal.who } : {}),
    middle: goal.level ? { kind: "lines", lines: [goal.level] } : { kind: "none" },
    ground: "ink",
    corner: { kind: "object" },
    ...(goal.level ? { quote: goal.level } : {}),
    pinned: false,
    source: { kind: "achievement", achievement },
  };
}

/** 身体状况：几个在看的数并成一张。 */
export function thingFromTracked(id: string, title: string, metrics: readonly TrackedMetricView[]): ThingCard {
  return {
    id,
    title,
    topic: "health",
    middle: { kind: "metrics", metrics },
    ground: "ink",
    corner: { kind: "object" },
    pinned: false,
    source: { kind: "tracked", metrics },
  };
}

/** 能说「不想看这类」的卡：对话、后台来的卡（有 key）。 */
export function dismissKey(card: ThingCard): string | undefined {
  return card.source.kind === "card" ? card.source.card.key : undefined;
}
