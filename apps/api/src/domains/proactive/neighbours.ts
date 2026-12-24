import type { Memory, TranscriptLine } from "@sofy/memory";
import type { Spoken } from "@sofy/i18n/lang";
import type { ServerMessage } from "@sofy/protocol";
import type { AttentionStore } from "./attention.ts";
import type { EditionAccess, EditionDraft, EditionSlot } from "../edition/edition.ts";
import type { KnownFlag } from "../../platform/flags.ts";
import type { GivenLog } from "../edition/given.ts";
import type { GoalReads } from "../goals/goals.ts";
import type { HealthReads } from "../health/health.ts";
import type { Posterior } from "../edition/interest-score.ts";
import type { ThingStanding } from "../edition/worth.ts";
import type { ToolDefinition } from "../../platform/llm.ts";
import type { EffectivePace } from "../pace/pace.ts";
import type { AgendaItem, PlanTrigger, ProactiveStore, Rhythm } from "./proactive.ts";
import type { BudgetUse } from "../billing/proactive-budget.ts";
import type { Card } from "../shelf/shelf.ts";
import type { SkillList } from "../skills/skills.ts";
import type { SurroundingsStore } from "./surroundings.ts";
import type { TraceReads } from "../ops/trace.ts";

/**
 * 主动这一块（计划、心跳、待办到点、后台查、安静了几天的问候，domains/proactive）要从别的领域拿的，由 SofyAgent 给。
 * 计划那一步要看他的一切，所以这张单子长；每一样都写在这里，不再是同一个类里随手 this.xxx。
 * 几个 store 还在 base 层造（主动那一层和别处一起用），整个后端分层以后各归各的领域。
 */
export interface ProactiveNeighbours {
  proactive(): ProactiveStore;
  editions(): EditionAccess;
  memory(): Memory;
  goals(): GoalReads;
  skills(): SkillList;
  health(): HealthReads;
  surroundings(): SurroundingsStore;
  attention(): AttentionStore;
  traces(): TraceReads;
  given(): GivenLog;
  shelfCards(now: Date): Card[];
  putCard(card: Card): void;
  prewriteCards(keys: string[]): void;
  buildEdition(slot: EditionSlot, now: Date): Promise<void>;
  setEditionDraft(draft: EditionDraft, slot: EditionSlot): void;
  publishEdition(): Promise<void>;
  editionsMessage(): ServerMessage;
  interestPosteriors(now: Date): Map<string, Posterior>;
  /** 每件事现在的分量（edition/worth.ts）：停推的、今天给过卡的，和每件事连着没点了几张。 */
  thingStanding(now: Date): ThingStanding & { streaks: Map<string, number>; lastShown: Map<string, string> };
  upcomingReminders(): Promise<{ at: string; text: string }[]>;
  transcriptSince(seq: number): TranscriptLine[];
  daysNoteNow(now: Date): string;
  knownUrls(): string[];
  cardBody(card: NonNullable<AgendaItem["card"]>, now: Date): Promise<Card>;
  keepCardLinks<T extends NonNullable<AgendaItem["card"]>>(card: T, urls: string[]): T;
  parseCard: Parameters<typeof import("./proactive.ts").parsePlan>[3];
  planTool: ToolDefinition;
  rhythm(now: Date): Rhythm;
  pace(now: Date): EffectivePace;
  pushedToday(now: Date): number;
  active(now: Date): boolean;
  inApp(): boolean;
  reachable(): boolean;
  lastUserAt(): { lastUserAt?: Date };
  lastSeenAt(): Date | undefined;
  /** 正在回他的话、或者排着回话。 */
  replyBusy(): boolean;
  flagOn(name: KnownFlag): boolean;
  budgetFits(use: BudgetUse, now: Date): boolean;
  spoken(): Spoken;
  noteAsked(id: number, now: Date): void;
  /** 计划和执行两边互相要的（同一条队：想一次再做到点的）。 */
  executeDue(): Promise<void>;
  backgroundSearch(query: string, now: Date): Promise<string[] | null>;
  maybeOpenWithLine(): void;
  schedulePlan(trigger: PlanTrigger, delayMs: number): Promise<void>;
  enqueuePlan(trigger: PlanTrigger, slot?: "morning" | "evening", deep?: boolean, beat?: boolean): Promise<void>;
  enqueueExecute(): Promise<void>;
}
