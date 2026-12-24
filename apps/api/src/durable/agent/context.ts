import { backgroundEmbedder, memoryModel } from "../../domains/memory/memory-adapters.ts";
import { systemClock, type AgentContext } from "../../domains/kernel/context.ts";
import { ALARM_MIN_GAP_MS } from "../../domains/proactive/proactive.ts";
import { log } from "../../platform/log.ts";
import type { SofyWiring } from "./wiring.ts";

/**
 * 交给领域服务的端口（domains/kernel/context.ts），由实例接上（从 agent/base.ts 的 context 搬过来）。
 * 都是现算的：时区、语言、钱包跟着他变。
 */
export function agentContext(wiring: SofyWiring): AgentContext {
  const { host } = wiring;
  const scheduled = async () => host.agent.listSchedules({ type: "scheduled" });
  return {
    userId: host.name,
    env: host.env,
    storage: host.ctx.storage.sql,
    sql: host.sql,
    clock: systemClock,
    timezone: () => wiring.profile.timezone,
    events: wiring.events,
    scheduler: {
      list: async () => (await scheduled()).map((schedule) => ({ id: schedule.id, callback: String(schedule.callback), payload: schedule.payload, time: schedule.time })),
      at: (when, callback, payload) => host.schedule(when, callback, payload),
      cancel: (id) => host.agent.cancelSchedule(id),
      replace: async (callback, at, payload) => {
        for (const schedule of await scheduled()) {
          if (schedule.callback === callback) await host.agent.cancelSchedule(schedule.id);
        }
        if (!at) return;
        if (at.getTime() < Date.now()) {
          log.warn("schedule.in_past", { callback, at: at.toISOString() });
          at = new Date(Date.now() + ALARM_MIN_GAP_MS);
        }
        await host.schedule(at, callback, payload);
      },
    },
    feed: {
      post: (body) => wiring.pages.post(body),
      note: (symbol, text) => wiring.pages.note(symbol, text),
      since: (seq) => wiring.stores.feed.since(seq),
      update: (item) => wiring.pages.update(item),
    },
    feedLog: wiring.stores.feed,
    profile: { get: (key) => wiring.profile.get(key), set: (key, value) => wiring.profile.set(key, value) },
    push: (text, extra) => wiring.devices.push(text, extra),
    broadcast: (message) => host.broadcast(message),
    text: {
      msg: (id, values) => wiring.profile.msg(id, values),
      uiMsg: (id, values) => wiring.profile.uiMsg(id, values),
      lang: () => wiring.profile.textLang,
      uiLang: () => wiring.profile.uiLang,
      locale: () => wiring.profile.noteLocale,
    },
    budget: {
      overSoftCap: () => wiring.budget.overSoftCap,
      mayAct: (use, now) => wiring.budget.mayAct(use, now),
      billing: () => wiring.budget.billing(),
      blocked: (category) => wiring.meter.blocked(category),
    },
    conversation: { initiate: (initiative) => wiring.events.notify("conversation.initiate", { initiative }) },
    outreach: (kind, pushed) => wiring.meter.traces.outreach(kind, pushed),
    web: (source) => wiring.web(source),
    waitUntil: (work) => host.ctx.waitUntil(work),
    workCalendar: (now) => wiring.toolkit.workCalendar(now),
    llm: {
      meter: (kind) => wiring.meter.meter(kind),
      jobMeter: (kind) => wiring.meter.jobMeter(kind),
      memoryModel: (options) => memoryModel(host.env, wiring.meter.meter("memory"), options),
      embedder: () => backgroundEmbedder(host.env),
    },
  };
}
