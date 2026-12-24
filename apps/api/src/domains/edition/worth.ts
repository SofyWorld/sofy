import { formatLocalISO } from "../../platform/time.ts";
import type { AgendaItem, Thread } from "../proactive/proactive.ts";
import type { KeyedReactions } from "./interest-score.ts";

/**
 * 一件事今天还值不值得给他一张卡。
 * 后台的卡不管从哪来（编一期挑的、计划那一步写的），放上「今天」之前都过这一道，规则写在代码里、不交给模型：
 * - 一件事一天最多一张：同一张卡（同一个 key）更新内容不算新的一张，比如比赛预告换成结果。
 * - 他看到了却连着不点，这件事就停推：Sofy 猜的兴趣连着 2 张，他说过的、托付的连着 3 张。
 *   「看到」要他在卡出来以后打开过 App，没打开的那几天不算他不要；划掉算一张没点；点开过一张就从头数。
 * 同一件事一天出两三张的有 8 次；他说过一句的兴趣代码永远不收，没点也一直推。
 * 卡像不像样（空卡、坏图、过期）是另一道关，在排卡面和发送前；这一道只管这件事值不值得占她今天的一个位子。
 */
export const WORTH_RULES = {
  perThingPerDay: 1,
  /** 连着几张看到没点就停推（他说过的、托付的也从 3 张改成 2 张：她说不感兴趣的、过时的都要清掉）。 */
  ignoredToPause: { guessed: 2, asked: 2 },
  /** 卡出来以后给他多久：这么久以内还没点不算没点（早上的卡晚上才看很正常）。 */
  chanceMs: 12 * 3_600_000,
  /** 往回看几天的卡。 */
  lookbackDays: 14,
  /**
   * 停推以后这么多天他还没点开过它的哪张卡、也没再聊起来，就收掉。
   * 停推只是不放卡，后台照样每天去查、计划每次都带着它；收掉以后不查、不写、长期里也不摆。他亲口说过的也收：他再提起会重新记上。
   */
  pausedDaysToRetire: 3,
  /** 没有 query 的事（他提过一句的心事、计划里的待跟进）：这么多天没有新笔记、没给过卡、也没约下一次，就收掉。 */
  idleDaysToRetire: 14,
} as const;

/** 一件事给过的卡：key 和摆出来的时刻。 */
export interface ShownCard {
  key: string;
  at: string;
}

/** 后台写过的卡（做完的待办），按件事分好，新的在前；同一个 key 只认最近那次。 */
export function shownByThing(done: AgendaItem[]): Map<string, ShownCard[]> {
  const out = new Map<string, ShownCard[]>();
  const seen = new Set<string>();
  const sorted = done
    .filter((item) => item.kind === "card" && item.status === "done" && item.card?.key && item.thread)
    .map((item) => ({ thread: item.thread!, key: item.card!.key, at: item.doneAt ?? item.at }))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  for (const entry of sorted) {
    if (seen.has(entry.key)) continue;
    seen.add(entry.key);
    out.set(entry.thread, [...(out.get(entry.thread) ?? []), { key: entry.key, at: entry.at }]);
  }
  return out;
}

/** 每件事最近一张卡出来的时刻。 */
export function lastShownByThing(shown: Map<string, ShownCard[]>): Map<string, string> {
  return new Map([...shown].flatMap(([thread, cards]) => (cards[0] ? [[thread, cards[0].at] as const] : [])));
}

const variants = (key: string) => [key, `s-${key}`.slice(0, 40)];

/**
 * 从最新的卡往回数，他看到了却没点的连着几张。点开过（或者在小组件上点过）就停；划掉算一张；
 * 卡出来以后他没打开过 App、或者还在给他的那段时间里，这张跳过、不算也不打断。
 */
export function ignoredStreak(shown: ShownCard[], reactions: KeyedReactions, appOpens: Date[], now: Date): number {
  let streak = 0;
  for (const card of [...shown].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
    const keys = variants(card.key);
    if (keys.some((key) => (reactions.opened.get(key)?.length ?? 0) > 0 || reactions.glanced.has(key))) break;
    if (keys.some((key) => reactions.dismissed.has(key))) {
      streak += 1;
      continue;
    }
    const at = Date.parse(card.at);
    if (now.getTime() - at < WORTH_RULES.chanceMs) continue;
    if (!appOpens.some((open) => open.getTime() > at)) continue;
    streak += 1;
  }
  return streak;
}

/** 这件事是 Sofy 自己猜的（兴趣里看出来的），还是他说过、托付的。 */
export function guessed(thread: Pick<Thread, "kind" | "origin">): boolean {
  return thread.kind === "interest" && thread.origin !== "said";
}

/** 连着没点到停推的份上了。 */
export function paused(thread: Pick<Thread, "kind" | "origin">, streak: number): boolean {
  return streak >= (guessed(thread) ? WORTH_RULES.ignoredToPause.guessed : WORTH_RULES.ignoredToPause.asked);
}

const DAY_MS = 86_400_000;

/**
 * 这件事该不该收掉，该收交回记在线头上的一句（不该收是 undefined）。只看他的反应和这件事有没有动静，不交给模型：
 * - 停推了（连着没点）、最后一张卡出来以后过了 pausedDaysToRetire 天，他也没再点开过。
 * - 很久没动静：没有新笔记、没给过卡、没约下一次。
 * 他在长期页上自己写过格子（mine）的不收，那是他亲手维护的事。
 */
export function staleReason(thread: Pick<Thread, "kind" | "origin" | "status" | "updatedAt" | "nextAt" | "notes" | "mine">, streak: number, lastShownAt: string | undefined, now: Date): string | undefined {
  if (thread.status !== "open" || thread.mine) return undefined;
  if (paused(thread, streak) && lastShownAt && now.getTime() - Date.parse(lastShownAt) >= WORTH_RULES.pausedDaysToRetire * DAY_MS) {
    return `连着 ${streak} 张卡他都没点，停推 ${WORTH_RULES.pausedDaysToRetire} 天也没再点开，收掉了`;
  }
  const last = Math.max(Date.parse(thread.updatedAt) || 0, ...thread.notes.map((note) => Date.parse(note.at) || 0), lastShownAt ? Date.parse(lastShownAt) : 0);
  const booked = thread.nextAt ? Date.parse(thread.nextAt) > now.getTime() : false;
  if (!booked && now.getTime() - last >= WORTH_RULES.idleDaysToRetire * DAY_MS) return `${WORTH_RULES.idleDaysToRetire} 天没有动静，收掉了`;
  return undefined;
}

/** 他那边今天已经给过卡的事，和给过的那几张的 key（同一张更新不算新的一张）。 */
export function postedToday(shown: Map<string, ShownCard[]>, now: Date, timezone: string): Map<string, Set<string>> {
  const today = formatLocalISO(now, timezone).slice(0, 10);
  const out = new Map<string, Set<string>>();
  for (const [thread, cards] of shown) {
    const keys = cards.filter((card) => formatLocalISO(new Date(card.at), timezone).slice(0, 10) === today).map((card) => card.key);
    if (keys.length) out.set(thread, new Set(keys));
  }
  return out;
}

/** 一件事今天能不能再放这张卡：不属于哪件事的（到点的提醒这类）不归这里管。 */
export interface WorthVerdict {
  ok: boolean;
  reason?: string;
}

export interface ThingStanding {
  /** 停推的事（连着没点）。 */
  paused: Set<string>;
  /** 今天已经给过卡的事和那几张的 key。 */
  postedToday: Map<string, Set<string>>;
}

export function worthPosting(standing: ThingStanding, thread: string | undefined, key: string): WorthVerdict {
  if (!thread) return { ok: true };
  if (standing.paused.has(thread)) return { ok: false, reason: "这件事他连着几张都没点，先停推" };
  const today = standing.postedToday.get(thread);
  if (today && !today.has(key) && today.size >= WORTH_RULES.perThingPerDay) return { ok: false, reason: "这件事今天已经给过一张" };
  return { ok: true };
}
