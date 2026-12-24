import type { GoalView, TrackedMessage, TrackedMetricView } from "@sofy/protocol";
import { thingFromAchievement, thingFromGoal, type Achievement, type ThingCard } from "./card.ts";
import { computeFace, readEnvelope, whyWithPerson, type FaceCorner, type FaceTitle, type ThingFace } from "./face.ts";
import { groundForTopic } from "./ground.ts";
import { obj } from "./json.ts";
import { guessTopic, THING_TOPICS, type ThingTopic } from "./topic.ts";

/**
 * 长期：他在追的事（照 iPhone SofyCore 的 LongTermStore）。按话题分文件夹，每个文件夹点开是一件件事的方卡；
 * 在看的数一个一张，排在它那个话题的最前面。回顾按他结束（做成）的事出「做完」的成就。
 */

export interface LongFolder {
  topic: ThingTopic;
  things: ThingCard[];
}

/** 在看的数归哪个文件夹：手表、手机的健康数据归健康；他自己报的数按名字认，记钱的归理财，认不出按它的类型色。 */
export function metricTopic(metric: TrackedMetricView): ThingTopic {
  if (metric.unit !== "custom") return "health";
  const unit = metric.unitLabel ?? "";
  if (unit.includes("元") || unit.includes("¥") || unit.includes("$")) return "money";
  const guessed = guessTopic(metric.title, metric.unitLabel);
  if (guessed !== "other") return guessed;
  switch (metric.tone) {
    case "study":
      return "study";
    case "sport":
    case "rest":
      return "health";
    case "life":
      return "life";
    default:
      return "other";
  }
}

function formatLatest(value: number): string {
  return String(Math.round(value * 10) / 10);
}

/** 一个在看的数的卡面：后端排好了样子就照样子画，读不出就是一个数加这块数的名字。 */
export function metricFace(metric: TrackedMetricView, now: Date): ThingFace {
  const topic = metricTopic(metric);
  const { why } = whyWithPerson(metric.line, undefined, metric.title, false);
  const envelope = readEnvelope(obj(metric.compose?.layout), now);
  if (envelope) {
    const corner: FaceCorner = envelope.corner === "none" ? { kind: "none" } : { kind: "sticker", ...((envelope.corner?.sticker ?? metric.object) ? { name: envelope.corner?.sticker ?? metric.object } : {}) };
    let title: FaceTitle = envelope.title ?? { kind: "words", text: metric.title };
    // 后端的标题只写数，单位在 data 里：大数后面带上单位。
    if (title.kind === "figure" && !title.unit) {
      const body = envelope.form.body;
      const unit = body.kind === "progress" ? "%" : body.kind === "spark" || body.kind === "line" ? body.unit.trim() : undefined;
      if (unit) title = { ...title, unit };
    }
    const label = envelope.label ? { kind: "said" as const, text: envelope.label } : why;
    return { ground: envelope.ground, title, content: [], ...(label ? { why: label } : {}), corner, form: envelope.form };
  }
  const title: FaceTitle =
    metric.latest !== null
      ? { kind: "figure", eyebrow: metric.title, value: formatLatest(metric.latest), ...(metric.unitLabel?.trim() ? { unit: metric.unitLabel.trim() } : {}) }
      : { kind: "words", text: metric.title };
  return { ground: { kind: "color", ground: groundForTopic(topic) }, title, content: [{ kind: "object", ...(metric.object ? { name: metric.object } : {}) }], ...(why ? { why } : {}), corner: { kind: "none" } };
}

export function thingFromMetric(metric: TrackedMetricView, now: Date): ThingCard {
  const topic = metricTopic(metric);
  return {
    id: `metric-${metric.id}`,
    title: metric.title,
    topic,
    middle: { kind: "metrics", metrics: [metric] },
    ground: groundForTopic(topic),
    corner: { kind: "object", ...(metric.object ? { name: metric.object } : {}) },
    ...(metric.line ? { quote: metric.line } : {}),
    pinned: false,
    source: { kind: "tracked", metrics: [metric] },
    face: metricFace(metric, now),
  };
}

export function isAchieved(goal: GoalView): boolean {
  return (goal.status as string) === "done" || (goal.status as string) === "achieved";
}

/** 按话题分好的文件夹，顺序是学习、兴趣、生活、健康、理财、工作、其他；空的不摆。在看的数放在各自话题的最前面。 */
export function longFolders(goals: readonly GoalView[], tracked: TrackedMessage | undefined, now: Date): LongFolder[] {
  const byTopic = new Map<ThingTopic, ThingCard[]>();
  const add = (card: ThingCard) => byTopic.set(card.topic, [...(byTopic.get(card.topic) ?? []), card]);
  for (const metric of tracked?.metrics ?? []) add(thingFromMetric(metric, now));
  for (const goal of goals) {
    if (isAchieved(goal)) continue;
    const card = thingFromGoal(goal);
    const face = computeFace(card, now);
    if (face) add({ ...card, face });
  }
  return THING_TOPICS.flatMap((topic) => (byTopic.has(topic) ? [{ topic, things: byTopic.get(topic)! }] : []));
}

/** 同一个话题里别的事：长期、回顾的详情尾部「相关卡片」用。 */
export function relatedThings(folders: readonly LongFolder[], card: ThingCard): ThingCard[] {
  return folders.find((folder) => folder.topic === card.topic)?.things.filter((thing) => thing.id !== card.id) ?? [];
}

/** 他结束（做成）的一件事，记在这台设备上。 */
export interface FinishedGoal {
  goal: GoalView;
  at: string;
}

/** 回顾的成就，新的在前。 */
export function achievements(finished: readonly FinishedGoal[]): Achievement[] {
  return finished
    .map((entry) => ({ id: `finished-${entry.goal.id}`, kind: "finished" as const, goal: entry.goal, at: new Date(entry.at) }))
    .sort((a, b) => b.at.getTime() - a.at.getTime());
}

export function reviewCards(finished: readonly FinishedGoal[], now: Date): ThingCard[] {
  return achievements(finished).flatMap((achievement) => {
    const card = thingFromAchievement(achievement);
    const face = computeFace(card, now);
    return face ? [{ ...card, face }] : [];
  });
}
