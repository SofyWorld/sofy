import type { Memory } from "@sofy/memory";
import type { ServerMessage } from "@sofy/protocol";
import { ASKED_PREFERENCE_MS, askedPreferenceNote } from "../memory/learned.ts";
import { type EffectivePace, effectivePace, learnedPushCap, type Pace, PACE_TOPICS, pushText, quietText, saidPace } from "./pace.ts";
import type { AgentContext } from "../kernel/context.ts";

type PaceContext = Pick<AgentContext, "timezone" | "text" | "profile" | "broadcast">;

/** 节奏这边要从别的领域拿的。 */
export interface PaceNeighbours {
  /** 他的记忆：说过的节奏是偏好，存在记忆里。 */
  memory(): Memory;
  /** 最近几次主动找他和他回没回（trace.ts）：按回应率学推送次数。 */
  recentOutreach(limit: number): { at: string; kind: string; repliedAt: string | null }[];
  /** 今天各处推过他几次：计划排的推送、一期的开头。约好的练习时间在记忆的意图里另算。 */
  pushesToday(now: Date): number;
  /** 偏好页（domains/memory）：节奏改了要重发。 */
  learnedMessage(): Extract<ServerMessage, { type: "learned" }>;
}

/**
 * 找他的节奏：一天最多推几次、哪段时间不推。
 * 他说过的压过看出来的（按回应率学），看出来的压过默认；他说的写成记忆里的偏好，偏好页里能看到、能删。
 */
export class PaceService {
  readonly #context: PaceContext;
  readonly #neighbours: PaceNeighbours;

  constructor(context: PaceContext, neighbours: PaceNeighbours) {
    this.#context = context;
    this.#neighbours = neighbours;
  }

  /** 现在按什么节奏找他。暂停学习时不按反应调。 */
  current(now: Date): EffectivePace {
    const memory = this.#neighbours.memory();
    const said = saidPace(memory.items.list({ kinds: ["preference"], statuses: ["active"] }));
    const learned = memory.learningPaused ? undefined : learnedPushCap(this.#neighbours.recentOutreach(20), now);
    return effectivePace(said, learned);
  }

  /** 他说了想怎么被找（set_pace）：写成记忆里的偏好，同主题的旧说法被取代。偏好页重发。 */
  set(change: Pace, userSeq: number | null, now: Date): EffectivePace {
    const memory = this.#neighbours.memory();
    const lang = this.#context.text.lang();
    const runId = memory.runs.begin(userSeq === null ? "user_edit" : "turn", now);
    const entries = [
      change.pushPerDay !== undefined ? { topic: PACE_TOPICS.push, text: pushText(change.pushPerDay, lang) } : undefined,
      change.quiet ? { topic: PACE_TOPICS.quiet, text: quietText(change.quiet, lang) } : undefined,
    ].filter((entry) => entry !== undefined);
    for (const entry of entries) {
      const input = { kind: "preference" as const, ...entry, importance: 7, confidence: "stated" as const, origin: "user" as const, sources: userSeq === null ? [] : [userSeq] };
      const previous = memory.items.byTopic(entry.topic).find((item) => item.status === "active" || item.status === "candidate");
      if (previous) memory.items.supersede(runId, previous.id, input, now);
      else memory.items.add(runId, input, now);
    }
    memory.runs.finish(runId, { status: "applied", summary: `找他的节奏：${entries.map((entry) => entry.text).join("；")}` }, now);
    memory.markSnapshotStale();
    this.#context.broadcast(this.#neighbours.learnedMessage());
    return this.current(now);
  }

  /** 他说「哪段时间不推」不算了：那条偏好忘掉，回到按作息估。 */
  clearQuiet(now: Date): EffectivePace {
    const memory = this.#neighbours.memory();
    const current = memory.items.byTopic(PACE_TOPICS.quiet).find((item) => item.status === "active");
    if (current) memory.forgetItem(current.id, now);
    this.#context.broadcast(this.#neighbours.learnedMessage());
    return this.current(now);
  }

  /** 今天主动推送找过他几次，只有这一本账：计划排的推送、一期的开头、约好的练习时间都算。 */
  pushedToday(now: Date): number {
    return this.#neighbours.pushesToday(now) + this.#neighbours.memory().intents.outreachCount(now, this.#context.timezone());
  }

  /** 问过他一条猜的偏好（计划那一步排的那句）：记下是哪条、什么时候问的。 */
  noteAsked(id: number, now: Date): void {
    this.#context.profile.set("asked_preference", JSON.stringify({ id, at: now.toISOString() }));
  }

  /** 一天内问过他一条猜的偏好、还没定：回话那一轮知道他认了怎么记、不认怎么删。 */
  askedNote(now: Date): string {
    const saved = this.#context.profile.get("asked_preference");
    if (!saved) return "";
    const asked = JSON.parse(saved) as { id: number; at: string };
    const item = this.#neighbours.memory().items.get(asked.id);
    if (!item || item.status !== "candidate" || now.getTime() - Date.parse(asked.at) > ASKED_PREFERENCE_MS) return "";
    return askedPreferenceNote(item);
  }
}
