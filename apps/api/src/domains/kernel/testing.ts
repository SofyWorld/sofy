import type { FeedBody, FeedItem, ServerMessage } from "@sofy/protocol";
import type { JsonModel } from "@sofy/memory";
import { HashEmbedder, ScriptedModel } from "../../../../../packages/memory/src/testing.ts";
import type { Initiative, ProfileKey } from "./types.ts";
import { FeedStore } from "../conversation/feed.ts";
import { testDatabase } from "../../platform/testing.ts";
// 测试替身不算分层：假上下文跑 SofyAgent 真正的迁移单子，单子漏了哪组，用到它的测试先炸。
import { SOFY_AGENT_MIGRATIONS } from "../../durable/schemas.ts";
import type { AgentContext, AgentEvents, ScheduledTask } from "./context.ts";
import { EventBus } from "./events.ts";

/**
 * 测试用：一份假的 AgentContext，把服务做了什么都记下来（发了哪些消息、推了什么、让 Sofy 说什么、排了哪些定时任务）。
 * 只在 Node 的测试里用。now 可以改，模拟时间往前走。
 */
export function fakeContext(options: { now?: Date; timezone?: string; overSoftCap?: boolean; memoryModel?: JsonModel } = {}) {
  let now = options.now ?? new Date("2026-10-26T06:00:00Z");
  let overSoftCap = options.overSoftCap ?? false;
  const tasks: ScheduledTask[] = [];
  /** 对话流：post 进来的都在这里，测试也可以直接往里放（像他说过的话）。 */
  const feedItems: FeedItem[] = [];
  let taskId = 0;
  let seq = 0;
  const record = {
    posts: [] as FeedItem[],
    updates: [] as FeedItem[],
    notes: [] as { symbol: string; text: string }[],
    pushes: [] as { text: string; extra?: Record<string, string> }[],
    broadcasts: [] as ServerMessage[],
    initiatives: [] as Initiative[],
    outreach: [] as { kind: string; pushed: boolean }[],
    events: [] as [keyof AgentEvents, unknown][],
    background: [] as Promise<unknown>[],
  };
  const events = new EventBus<AgentEvents>();
  // 和线上一样：Agent 的 this.sql 和 ctx.storage.sql 是同一个库，表由 SofyAgent 的迁移建好。
  const { sql, storage } = testDatabase(...SOFY_AGENT_MIGRATIONS);
  const profile = new Map<ProfileKey, string>();
  for (const name of ["health.ingested", "health.devices_changed", "skills.changed", "memory.nightly", "memory.intents_armed"] as const) events.on(name, (payload) => void record.events.push([name, payload]));
  const context: AgentContext = {
    userId: "00000001-0000-4000-8000-000000000001",
    env: {} as Env,
    storage,
    sql,
    clock: { now: () => now },
    timezone: () => options.timezone ?? "Asia/Shanghai",
    events,
    scheduler: {
      list: async () => tasks.map((task) => ({ ...task })),
      at: async (when, callback, payload) => {
        const id = `task-${++taskId}`;
        tasks.push({ id, callback, payload, time: Math.floor(when.getTime() / 1000) });
        return id;
      },
      cancel: async (id) => {
        const index = tasks.findIndex((task) => task.id === id);
        if (index >= 0) tasks.splice(index, 1);
        return index >= 0;
      },
      replace: async (callback, at, payload) => {
        for (let index = tasks.length - 1; index >= 0; index--) if (tasks[index]!.callback === callback) tasks.splice(index, 1);
        if (!at) return;
        const when = at.getTime() < now.getTime() ? now.getTime() + 60_000 : at.getTime();
        tasks.push({ id: `task-${++taskId}`, callback, payload: payload ?? {}, time: Math.floor(when / 1000) });
      },
    },
    feed: {
      post: (body: FeedBody) => {
        const item = { id: `item-${++seq}`, seq, at: now.toISOString(), body } as FeedItem;
        record.posts.push(item);
        feedItems.push(item);
        return item;
      },
      note: (symbol, text) => void record.notes.push({ symbol, text }),
      since: (after) => feedItems.filter((item) => item.seq > after),
      update: (item) => {
        const index = feedItems.findIndex((entry) => entry.id === item.id);
        if (index >= 0) feedItems[index] = item;
        record.updates.push(item);
      },
    },
    feedLog: new FeedStore(sql),
    profile: { get: (key) => profile.get(key), set: (key, value) => void profile.set(key, value) },
    push: async (text, extra) => (record.pushes.push({ text, ...(extra ? { extra } : {}) }), true),
    broadcast: (message) => void record.broadcasts.push(message),
    text: { msg: (id, values) => (values ? `${id} ${JSON.stringify(values)}` : id), uiMsg: (id) => id, lang: () => "zh-Hans", uiLang: () => "zh-Hans", locale: () => "zh-Hans-CN" },
    budget: { overSoftCap: () => overSoftCap, mayAct: async () => !overSoftCap, billing: () => ({ enforced: false }), blocked: () => undefined },
    conversation: { initiate: (initiative) => void record.initiatives.push(initiative) },
    outreach: (kind, pushed) => void record.outreach.push({ kind, pushed }),
    web: () => ({ env: {} as Env, spent: () => {} }),
    waitUntil: (work) => void record.background.push(work),
    workCalendar: async () => ({ isWorkday: (day: string) => ![0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay()) }) as never,
    llm: {
      meter: () => Object.assign(() => {}, {}),
      jobMeter: () => ({ meter: Object.assign(() => {}, {}), finish: () => {} }),
      memoryModel: () => options.memoryModel ?? new ScriptedModel([]),
      embedder: () => new HashEmbedder(),
    },
  };
  return {
    context,
    record,
    tasks,
    feedItems,
    setNow: (next: Date) => void (now = next),
    setOverSoftCap: (value: boolean) => void (overSoftCap = value),
  };
}
