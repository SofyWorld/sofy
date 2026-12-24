import type { Card } from "../../domains/shelf/shelf.ts";
import type { ToolHost } from "../../domains/tools/index.ts";
import { log } from "../../platform/log.ts";
import { spendLedger } from "../spend.ts";
import type { SofyWiring } from "./wiring.ts";

/**
 * 工具模块用的接口（见 tools/kit.ts，从 agent/tools-layer.ts 搬过来）：只露出它们需要的，不碰实例的内部。
 * 读的都是现算的（时区、语言跟着他变）。
 */
export function toolHost(wiring: SofyWiring): ToolHost {
  const { host, profile, stores } = wiring;
  return {
    get env() {
      return host.env;
    },
    get timezone() {
      return profile.timezone;
    },
    get region() {
      return profile.region;
    },
    get noteLocale() {
      return profile.noteLocale;
    },
    get goals() {
      return stores.goals;
    },
    knownPerson: (name) => wiring.mind.people.find(name),
    get health() {
      return wiring.health.store;
    },
    get tracked() {
      return wiring.tracked.store;
    },
    get surroundings() {
      return stores.surroundings;
    },
    trackedChanged: () => wiring.tracked.broadcast(),
    goalsChanged: () => wiring.pages.broadcastGoals(),
    get textLang() {
      return profile.textLang;
    },
    get finds() {
      return stores.finds;
    },
    get web() {
      return wiring.web("chat");
    },
    knownUrls: () => stores.knownUrls(),
    msg: (id, values) => profile.msg(id, values),
    note: (symbol, text) => wiring.pages.note(symbol, text),
    putCard: (card, fromCard) => wiring.shelf.put(card, fromCard),
    placeCard: (card, fromCard) => {
      const placed = wiring.shelf.place(card, fromCard);
      return { updated: placed.updated, itemId: placed.item.id, card: placed.item.body as Card };
    },
    shelfCards: () => wiring.shelf.cards(new Date()),
    post: (body) => void wiring.pages.post(body),
    scheduleAt: (at, callback, payload) => host.schedule(at, callback, payload),
    cancelScheduled: (id) => host.agent.cancelSchedule(id),
    upcomingReminders: () => wiring.reminders.upcoming(),
    callDevice: (tool, input) => wiring.devices.call(tool, input),
    canPush: () => wiring.devices.pushDevices().length > 0,
    calendarLater: (change) => wiring.calendar.queue.add(change, new Date()),
    calendarMove: (from, to) => wiring.calendar.queue.move(from, to),
    readFile: (id, from, limit) => stores.files.text(id, from, limit),
    saveDocument: async (name, markdown) => stores.files.save(name, new TextEncoder().encode(markdown)),
    setPace: (change, userSeq, now) => wiring.pace.set(change, userSeq, now),
    clearQuiet: (now) => wiring.pace.clearQuiet(now),
    screenResult: (result) => wiring.outbound.screenResult(result),
    recordWish: (want, missing) => {
      const wish = { user: host.name, at: new Date().toISOString(), want, missing };
      host.ctx.waitUntil(spendLedger(host.env).recordWish(wish).catch((error: unknown) => log.error("wish.record", {}, error)));
      log.info("tools.wish", { user: host.name, missing, wantChars: want.length });
    },
  };
}
