import { LANGS, type Lang } from "@sofy/i18n/lang";
import type { MemoryItem } from "@sofy/memory";
import type { LearnedView } from "@sofy/protocol";
import { t } from "../../platform/messages.ts";
import { PROACTIVE_RULES, type Rhythm } from "../proactive/proactive.ts";

/**
 * 找他的节奏。
 *
 * 只管代码里拦推送的两样东西：一天最多主动推送几次、哪段时间不推。别的（说话长短、语气、卡片样子、找他说什么）
 * 都是模型照偏好和事实自己判断，不在这里。
 *
 * 来源有先后：他说的 > 从他的反应里看出来的 > 常人默认（PROACTIVE_RULES）。
 * - 他说的存成记忆里的偏好（topic contact.push / contact.quiet），话由代码按固定说法（messages 里的 pace.*）用他说话的语言写，
 *   判断时从这句话认回数，六种语言的说法都认：记忆是唯一的来源，他在工具页删掉、改掉、全部重来，节奏跟着变；
 *   改成认不出来的说法，就只是一条普通偏好，交给模型。所以 pace.* 的原文和译文别随便改，改了以后已经记下的就认不出来了。
 * - 看出来的：主动找他他回得少，就少找（learnedPushCap）。暂停学习时不算。
 */

export const PACE_TOPICS = { push: "contact.push", quiet: "contact.quiet" } as const;

/** 他自己能定的上限。再多就成打扰了。 */
export const MAX_PUSH_PER_DAY = 3;

export interface QuietWindow {
  /** 本地钟点 HH:mm，从这时起不推。 */
  from: string;
  /** 到这时恢复。 */
  to: string;
}

export interface Pace {
  pushPerDay?: number;
  quiet?: QuietWindow;
}

export function pushText(count: number, lang: Lang): string {
  return count === 0 ? t(lang, "pace.noPush") : t(lang, "pace.pushPerDay", { count });
}

export function quietText(window: QuietWindow, lang: Lang): string {
  return t(lang, "pace.quiet", { from: window.from, to: window.to });
}

const CLOCK = /^([01]?\d|2[0-3])[:：]([0-5]\d)$/;

/** 把 "8:00"、"23：30" 规整成 HH:mm；不是钟点返回 undefined。 */
export function normalizeClock(value: string): string | undefined {
  const match = CLOCK.exec(value.trim());
  return match ? `${match[1]!.padStart(2, "0")}:${match[2]}` : undefined;
}

export function parsePushText(text: string): number | undefined {
  for (let count = 0; count <= MAX_PUSH_PER_DAY; count++) if (LANGS.some((lang) => pushText(count, lang) === text)) return count;
  // 只有中文那时写下的说法，空格、全角冒号有出入也认。
  if (text.startsWith("不主动推送")) return 0;
  const match = /^一天最多主动推送\s*(\d+)\s*次/.exec(text);
  if (!match) return undefined;
  const count = Number(match[1]);
  return count <= MAX_PUSH_PER_DAY ? count : undefined;
}

export function parseQuietText(text: string): QuietWindow | undefined {
  const [first, second, ...more] = (text.match(/\d{1,2}[:：]\d{2}/g) ?? []).map(normalizeClock);
  if (first && second && more.length === 0 && first !== second) {
    // 有的语言译文里「到几点」写在「从几点」前面：两种顺序都试。
    for (const window of [{ from: first, to: second }, { from: second, to: first }]) if (LANGS.some((lang) => quietText(window, lang) === text)) return window;
  }
  const match = /^(\d{1,2}[:：]\d{2})\s*到\s*(\d{1,2}[:：]\d{2})\s*不推送/.exec(text);
  if (!match) return undefined;
  const from = normalizeClock(match[1]!);
  const to = normalizeClock(match[2]!);
  return from && to && from !== to ? { from, to } : undefined;
}

/** 他说过的节奏：记忆里还有效的那两条偏好，解析得出来才算。 */
export function saidPace(preferences: MemoryItem[]): Pace {
  const active = (topic: string) => preferences.find((item) => item.kind === "preference" && item.status === "active" && item.topic === topic);
  const push = active(PACE_TOPICS.push);
  const quiet = active(PACE_TOPICS.quiet);
  const pushPerDay = push ? parsePushText(push.text) : undefined;
  const window = quiet ? parseQuietText(quiet.text) : undefined;
  return { ...(pushPerDay !== undefined ? { pushPerDay } : {}), ...(window ? { quiet: window } : {}) };
}

// MARK: 看出来的

/** 看回应率的窗口，和开口以后多久没回算没回。 */
const LEARN_WINDOW_MS = 14 * 86_400_000;
const SETTLE_MS = 6 * 3_600_000;
/** 至少这么多次主动开口才看回应率；回得少于这个比例就少找。 */
const MIN_SAMPLES = 4;
const LOW_REPLY_RATE = 1 / 3;

export interface LearnedPush {
  pushPerDay: number;
  /** 最近两次都没回。 */
  streak: boolean;
  /** 窗口里主动找了他几次、他回了几次。 */
  asked: number;
  replied: number;
}

/** 从哪看出来的，对计划说（给他看的在 learnedPushView）。 */
function learnedBecause(learned: LearnedPush): string {
  return learned.streak ? "最近两次他都没回" : `最近两周主动找他 ${learned.asked} 次，他回了 ${learned.replied} 次`;
}

/**
 * 从他对主动开口的反应里看出来的上限。没什么可说的（样本少、回得正常）返回 undefined，用默认。
 * outreach 是最近的主动开口，新的在前；他让设的提醒不算（那是他要的，不是 Sofy 找他）。
 */
export function learnedPushCap(outreach: { at: string; kind: string; repliedAt: string | null }[], now: Date): LearnedPush | undefined {
  const settled = outreach.filter((entry) => {
    const at = Date.parse(entry.at);
    return entry.kind !== "reminder" && now.getTime() - at < LEARN_WINDOW_MS && (entry.repliedAt || now.getTime() - at > SETTLE_MS);
  });
  const replied = settled.filter((entry) => entry.repliedAt).length;
  const streak = settled.length >= 2 && settled.slice(0, 2).every((entry) => !entry.repliedAt);
  if (!streak && (settled.length < MIN_SAMPLES || replied / settled.length >= LOW_REPLY_RATE)) return undefined;
  return { pushPerDay: PROACTIVE_RULES.pushPerDayCold, streak, asked: settled.length, replied };
}

// MARK: 合起来

export interface EffectivePace {
  pushPerDay: number;
  quiet?: QuietWindow;
  said: Pace;
  learned?: LearnedPush;
}

/** 他说的压过看出来的，看出来的压过默认。 */
export function effectivePace(said: Pace, learned: LearnedPush | undefined): EffectivePace {
  const pushPerDay = said.pushPerDay ?? learned?.pushPerDay ?? PROACTIVE_RULES.pushPerDay;
  return { pushPerDay, ...(said.quiet ? { quiet: said.quiet } : {}), said, ...(learned && said.pushPerDay === undefined ? { learned } : {}) };
}

/** 他说了哪段时间不推，就用它代替从聊天时间估出来的睡觉时间（只影响推送，理主控台的钟点照旧）。 */
export function withQuiet(rhythm: Rhythm, quiet: QuietWindow | undefined): Rhythm {
  if (!quiet) return rhythm;
  return { ...rhythm, sleep: quiet.from, wake: quiet.to, summary: `${rhythm.summary}；他说过 ${quiet.from} 到 ${quiet.to} 不要推送` };
}

/** 给计划看的：上限后面那半句，说这个数是从哪来的。默认的不说。 */
export function paceNote(pace: EffectivePace): string {
  if (pace.said.pushPerDay === 0) return "（他说过不要主动推送：要说的放「今天」的卡，或者等他打开 App 当面说，用 open）";
  if (pace.said.pushPerDay !== undefined) return "（他自己定的）";
  return pace.learned ? `（${learnedBecause(pace.learned)}，少来一点）` : "";
}

/** 工具页「偏好」里那一行看出来的节奏。点「对」就记成他说的，删掉就按默认来（也记成他说的，不再按反应调）。 */
export const LEARNED_PUSH_ID = "c-push";

export function learnedPushView(learned: LearnedPush, now: Date, lang: Lang): LearnedView {
  return {
    id: LEARNED_PUSH_ID,
    source: "guessed",
    scope: "chat",
    text: pushText(learned.pushPerDay, lang),
    detail: learned.streak ? t(lang, "pace.learnedStreak") : t(lang, "pace.learnedRate", { asked: learned.asked, replied: learned.replied }),
    at: now.toISOString(),
  };
}
