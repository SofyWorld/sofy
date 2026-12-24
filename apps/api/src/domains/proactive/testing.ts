import { Memory } from "@sofy/memory";
import { AttentionStore } from "./attention.ts";
import { EditionStore } from "../edition/edition.ts";
import { GivenStore } from "../edition/given.ts";
import { GoalStore } from "../goals/goals.ts";
import { HealthStore } from "../health/health.ts";
import { effectivePace } from "../pace/pace.ts";
import { ProactiveStore, rhythmOf } from "./proactive.ts";
import type { Card } from "../shelf/shelf.ts";
import { SkillStore } from "../skills/skills.ts";
import { SurroundingsStore } from "./surroundings.ts";
import { TraceStore } from "../ops/trace.ts";
import type { fakeContext } from "../kernel/testing.ts";
import type { ProactiveNeighbours } from "./neighbours.ts";

/**
 * 测试用：主动这一块的邻居，store 都是真的（node:sqlite），别的领域换成记账的替身。只在 Node 的测试里用。
 * calls 记下叫了别的领域做什么（排计划、做到点的、编期……）。
 */
export function fakeNeighbours(fake: ReturnType<typeof fakeContext>, over: Partial<ProactiveNeighbours> = {}) {
  const sql = fake.context.sql;
  const calls: string[] = [];
  const shelf: Card[] = [];
  const stores = {
    proactive: new ProactiveStore(sql),
    editions: new EditionStore(sql),
    memory: new Memory(sql),
    goals: new GoalStore(sql),
    skills: new SkillStore(sql),
    health: new HealthStore(fake.context.storage),
    surroundings: new SurroundingsStore(sql),
    attention: new AttentionStore(sql),
    traces: new TraceStore(sql),
    given: new GivenStore(sql),
  };
  const neighbours: ProactiveNeighbours = {
    proactive: () => stores.proactive,
    editions: () => stores.editions,
    memory: () => stores.memory,
    goals: () => stores.goals,
    skills: () => stores.skills,
    health: () => stores.health,
    surroundings: () => stores.surroundings,
    attention: () => stores.attention,
    traces: () => stores.traces,
    given: () => stores.given,
    shelfCards: () => shelf,
    putCard: (card) => void (calls.push(`put ${card.key}`), shelf.push(card)),
    prewriteCards: (keys) => void calls.push(`prewrite ${keys.join(",")}`),
    buildEdition: async (slot) => void calls.push(`build ${slot}`),
    setEditionDraft: () => void calls.push("draft"),
    publishEdition: async () => void calls.push("publish"),
    editionsMessage: () => ({ type: "editions", editions: [], watching: [], interests: [] }),
    interestPosteriors: () => new Map(),
    thingStanding: () => ({ paused: new Set(), postedToday: new Map(), streaks: new Map(), lastShown: new Map() }),
    upcomingReminders: async () => [],
    transcriptSince: () => [],
    daysNoteNow: () => "",
    knownUrls: () => [],
    cardBody: async (card) => card as unknown as Card,
    keepCardLinks: (card) => card,
    parseCard: (raw) => raw as never,
    planTool: { type: "function", function: { name: "submit_plan", description: "", parameters: { type: "object" } } },
    rhythm: (now) => rhythmOf([], now, "Asia/Shanghai"),
    pace: () => effectivePace({}, undefined),
    pushedToday: () => 0,
    active: () => true,
    inApp: () => false,
    reachable: () => true,
    lastUserAt: () => ({}),
    lastSeenAt: () => undefined,
    replyBusy: () => false,
    flagOn: () => true,
    budgetFits: () => true,
    spoken: () => "zh-Hans",
    noteAsked: () => void calls.push("asked"),
    executeDue: async () => void calls.push("execute"),
    backgroundSearch: async (query) => (calls.push(`search ${query}`), []),
    maybeOpenWithLine: () => void calls.push("open line"),
    schedulePlan: async (trigger, delay) => void calls.push(`schedule ${trigger} ${delay}`),
    enqueuePlan: async (trigger, slot, deep, beat) => void calls.push(`plan ${trigger}${slot ? ` ${slot}` : ""}${deep ? " deep" : ""}${beat ? " beat" : ""}`),
    enqueueExecute: async () => void calls.push("enqueue execute"),
    ...over,
  };
  return { neighbours, calls, shelf, stores };
}
