import { promptLangName } from "@sofy/i18n/lang";
import { researchNotes } from "../../domains/reports/research-notes.ts";
import { dayParts } from "../../domains/reports/own-numbers.ts";
import { isCustomId } from "../../domains/health/custom-metrics.ts";
import type { ReplyNeighbours } from "../../domains/conversation/reply.ts";
import { withSourcePicture, writeCardTool } from "../../domains/edition/edition-pipeline.ts";
import type { EditionNeighbours } from "../../domains/edition/service.ts";
import { withQuiet } from "../../domains/pace/pace.ts";
import type { ProactiveNeighbours } from "../../domains/proactive/neighbours.ts";
import { rhythmOf, type Rhythm } from "../../domains/proactive/proactive.ts";
import { calendarSignals } from "../../domains/proactive/rhythm.ts";
import type { ReportsNeighbours } from "../../domains/reports/service.ts";
import { skillTools } from "../../domains/skills/skills.ts";
import { cardBody, keepCardLinks, parseCard, parseCardLeniently, showCardTool } from "../../domains/tools/cards.ts";
import { log } from "../../platform/log.ts";
import { PLAN_TOOL } from "./shared.ts";
import type { SofyWiring } from "./wiring.ts";

/**
 * 几个大的领域服务要从别的领域拿的东西（各自的 Neighbours 接口），在这里一样一样接上。
 * 只是接线：每一项转给管它的那个服务、store 或部件。
 */

/** 编一期时写找来的东西那张卡用的工具：字段照 show_card（只交卡面的要点；know 的卡点开时另写报告）。 */
const WRITE_CARD_TOOL = writeCardTool(showCardTool.definition().function.parameters);

/**
 * 他的作息（见 rhythmOf）：手机健康里的睡眠和走动、他说话和打开 App 的时间、他所在地区常见的作息，
 * 再加上手机日历里接下来几天一早的安排。他说过不推的时段压过这些。
 */
export function rhythm(wiring: SofyWiring, now: Date): Rhythm {
  const { profile, stores } = wiring;
  const since = new Date(now.getTime() - 45 * 86_400_000).toISOString();
  const times = wiring.host.sql<{ at: string }>`SELECT at FROM feed WHERE json_extract(body, '$.type') = 'user' AND at >= ${since}`.map((row) => new Date(row.at));
  const signals = { region: profile.region, ...wiring.health.rhythm(now), calendar: calendarSignals(stores.surroundings.calendar(now)) };
  return withQuiet(rhythmOf(times, now, profile.timezone, stores.surroundings.opens(new Date(since)), signals), wiring.pace.current(now).quiet);
}

/** 这一轮做了事（设了、取消了提醒，撤了卡，改了在追的事）：「接下来」当场推给所有设备。 */
export function refreshHub(wiring: SofyWiring): void {
  void wiring.reminders.refresh().catch((error: unknown) => log.error("upcoming.refresh", {}, error));
}

export function replyNeighbours(w: SofyWiring): ReplyNeighbours {
  return {
    turns: w.turns,
    buildContext: (homecoming, initiative) => w.turnContext.buildContext(homecoming, initiative),
    replyChannel: () => w.outbound.replyChannel(),
    screenTurn: () => w.outbound.screenTurn(),
    answerChannels: (text) => w.outbound.answer(text),
    connectorOverrides: () => w.toolkit.connectorOverrides,
    flagOn: (name) => w.flags.on(name),
    worldList: () => w.worlds.list(),
    invite: (input, turn) => w.worlds.invite(input, turn),
    hasActiveGoals: () => w.stores.goals.active().length > 0,
    healthConnected: () => w.health.store.connected(),
    skillTools: () => skillTools(w.skills.store, { changed: (id, options) => w.skills.changed(id, options) }, w.context.text.lang()),
    accountTools: () => w.toolkit.accountTools(),
    replay: () => w.meter.replay,
    publish: (item) => w.pages.publish(item),
    traces: () => w.meter.traces,
    toolHost: () => w.toolHost,
    memory: () => w.mind,
    scheduleIntents: () => w.memory.scheduleIntents(),
    scheduleSectionsRefresh: (delayMs) => w.memory.scheduleSectionsRefresh(delayMs),
    refreshHub: () => refreshHub(w),
    finishSkillRun: (skill, outcome, summary) => w.skills.finishRun(skill, outcome, summary),
    prewriteCards: (keys) => w.events.notify("cards.handed", { keys }),
    modelFailed: (kind, error) => w.meter.modelFailed(kind, error),
    spoken: () => w.profile.spoken,
    findsById: (ids) => w.stores.finds.get(ids),
  };
}

export function proactiveNeighbours(w: SofyWiring): ProactiveNeighbours {
  const { stores, profile } = w;
  return {
    proactive: () => stores.proactive,
    editions: () => stores.editions,
    memory: () => w.mind,
    goals: () => stores.goals,
    skills: () => w.skills.store,
    health: () => w.health.store,
    surroundings: () => stores.surroundings,
    attention: () => stores.attention,
    traces: () => w.meter.traces,
    given: () => w.edition.given,
    shelfCards: (now) => w.shelf.cards(now),
    putCard: (card) => void w.shelf.put(card),
    prewriteCards: (keys) => w.reports.prewriteCards(keys),
    buildEdition: (slot, now) => w.edition.build(slot, now),
    setEditionDraft: (draft, slot) => w.edition.setDraft(draft, slot),
    publishEdition: () => w.edition.publish(),
    editionsMessage: () => w.pages.editionsMessage(),
    interestPosteriors: (now) => w.edition.interestPosteriors(now),
    thingStanding: (now) => w.edition.standing(now),
    upcomingReminders: () => w.reminders.upcoming(),
    transcriptSince: (seq) => w.memory.transcriptSince(seq),
    daysNoteNow: (now) => w.toolkit.daysNoteNow(now),
    knownUrls: () => stores.knownUrls(),
    cardBody: (card, now) => cardBody(card, now, profile.timezone, profile.noteLocale, { patient: true }),
    keepCardLinks: (card, urls) => keepCardLinks(card, urls),
    parseCard,
    planTool: PLAN_TOOL,
    rhythm: (now) => rhythm(w, now),
    pace: (now) => w.pace.current(now),
    pushedToday: (now) => w.pace.pushedToday(now),
    active: (now) => profile.active(now),
    inApp: () => w.devices.inApp,
    reachable: () => w.devices.reachable,
    lastUserAt: () => profile.lastUserAt(),
    lastSeenAt: () => profile.lastSeenAt(),
    replyBusy: () => w.turns.busy,
    flagOn: (name) => w.flags.on(name),
    budgetFits: (use, now) => w.budget.fits(use, now),
    spoken: () => profile.spoken,
    noteAsked: (id, now) => w.pace.noteAsked(id, now),
    executeDue: () => w.agenda.executeDue(),
    backgroundSearch: (query, now) => w.agenda.backgroundSearch(query, now),
    maybeOpenWithLine: () => w.agenda.maybeOpenWithLine(),
    schedulePlan: (trigger, delayMs) => w.planner.schedulePlan(trigger, delayMs),
    enqueuePlan: (trigger, slot, deep, beat) => w.planner.enqueuePlan(trigger, slot, deep, beat),
    enqueueExecute: () => w.planner.enqueueExecute(),
  };
}

export function reportsNeighbours(w: SofyWiring): ReportsNeighbours {
  const { stores, profile } = w;
  return {
    shelfCards: (now) => w.shelf.cards(now),
    threadText: (key) => {
      const threadId = stores.proactive.recent(200).find((item) => item.kind === "card" && item.card?.key === key)?.thread;
      const thread = threadId ? stores.proactive.thread(threadId) : undefined;
      const notes = thread ? researchNotes(thread.notes.map((note) => note.text)).join("\n\n") : "";
      const text = thread ? [`线索：${thread.title}`, notes].filter(Boolean).join("\n") : undefined;
      return { ...(text ? { text } : {}), notes };
    },
    language: () => promptLangName(profile.spoken),
    openChance: (now) => w.edition.openChance(now),
    region: () => profile.region,
    devices: () => w.health.store.devices(),
    trackedMetrics: () => {
      const message = w.tracked.message();
      if (message.type !== "tracked") return [];
      // 他自己报的数（c_ 开头）带上每天按名目的分项：长期页只给最近一天的，报告讲的常是前几天那一笔笔。
      return message.metrics.map((metric) => {
        const days = metric.days;
        if (!isCustomId(metric.id) || !days.length) return metric;
        return { ...metric, dayParts: dayParts(w.tracked.store.custom.entries(metric.id, days[0]!.day, days.at(-1)!.day)) };
      });
    },
  };
}

export function editionNeighbours(w: SofyWiring): EditionNeighbours {
  const { stores, profile } = w;
  return {
    store: () => stores.editions,
    editionsMessage: () => w.pages.editionsMessage(),
    shelfCards: (now) => w.shelf.cards(now),
    putCard: (card) => void w.shelf.put(card),
    cardByKey: (key) => w.shelf.byKey(key),
    rewriteCard: (card) => w.shelf.rewrite(card),
    threads: () => stores.proactive.threads(),
    thread: (id) => stores.proactive.thread(id),
    ledgerEntries: () => w.tracked.ledgerEntries(),
    recentAgenda: (limit) => stores.proactive.recent(limit),
    opens: (days, now) => stores.proactive.opens(days, now),
    dismissals: (days, now, limit) => stores.proactive.dismissals(days, now, limit),
    told: (item, note, now) => stores.proactive.finish(item, "done", note, now),
    attention: (now) => stores.attention.latest(now),
    opensSince: (since) => stores.surroundings.opens(since),
    rhythm: (now) => rhythm(w, now),
    pace: (now) => w.pace.current(now),
    pushedToday: (now) => w.pace.pushedToday(now),
    lastUserAt: () => profile.lastUserAt().lastUserAt,
    inApp: () => w.devices.inApp,
    reachable: () => w.devices.reachable,
    active: (now) => profile.active(now),
    memory: () => w.mind,
    recentTranscript: () => {
      const recent = stores.feed.recent(30);
      return (recent.length ? w.memory.transcriptSince(recent[0]!.seq - 1) : [])
        .slice(-12)
        .map((line) => `${line.role === "user" ? "他" : line.role === "sofy" ? "你" : "·"}：${line.text.replace(/\s+/g, " ").slice(0, 160)}`)
        .join("\n");
    },
    knownUrls: () => stores.knownUrls(),
    spoken: () => profile.spoken,
    writeCardTool: WRITE_CARD_TOOL,
    materialize: async (raw, key, candidate, now) => {
      const source = candidate.line.match(/^（([^，）]+)/)?.[1];
      const input = withSourcePicture({ ...parseCardLeniently(raw), key }, candidate.url, source);
      const card = keepCardLinks(input, [...stores.knownUrls(), ...(candidate.url ? [candidate.url] : [])]);
      return { card, body: await cardBody(card, now, profile.timezone, profile.noteLocale, { patient: true }) };
    },
    template: (card, now, options) => w.templater.template(card, now, options),
    refillCards: (cards, force) => w.templater.refillAll(cards, force),
    plan: (trigger, slot, deep, beat) => w.planner.enqueuePlan(trigger, slot, deep, beat),
    quietCheck: (now) => w.agenda.maybeQuietCheck(now),
    prewrite: (edition, now) => w.reports.prewriteEdition(edition, now),
  };
}
