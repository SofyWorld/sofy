import type { Lang } from "@sofy/i18n/lang";
import type { GoalView } from "@sofy/protocol";
import { zonedLocalToDate } from "../../platform/time.ts";
import { dayWords } from "../conversation/search-words.ts";
import { EDITION_RULES } from "../edition/edition.ts";
import type { AgendaItem } from "./agenda-store.ts";

/**
 * Sofy 主动找他：线头（她替他挂着的事）、日程（下一次在什么时候、用什么方式出现）、
 * 他的作息、计划那一步的提示词和交回格式，以及写在代码里的克制。这里只有存储和纯逻辑，定时任务和执行在 SofyAgent。
 */

/**
 * 计划这一步的版本：提示词或规矩改得让已经摆着的卡、排着的待办可能不对了，就加一。他下次打开 App 或者理主控台时，
 * 版本不一样就深想一遍，把主控台按新规矩理好（查到的消息当新闻说、卡要一眼看懂、喜好只认他说过的）。
 */
export const PLAN_VERSION = 7;

export const PROACTIVE_RULES = {
  /** 日程里主动推送的消息，一天最多几次。 */
  pushPerDay: 2,
  /** 最近两次主动开口他都没回：一天最多一次。 */
  pushPerDayCold: 1,
  /** 等他打开 App 时说的，一天最多几次。 */
  openPerDay: 2,
  /** 他这么久以内说过话，算正在聊：到点的消息往后挪。 */
  chattingMs: 15 * 60_000,
  chatDeferMs: 30 * 60_000,
  /** 他最后一句话之后多久跳一次心跳（一段对话只跳一次；聊天常常停几分钟又接上，5 分钟时一段对话会想好几遍）。 */
  planAfterChatMs: 20 * 60_000,
  /** 一天最多认真想几次（编两期日报也算），防止查资料、再想、再查绕成圈。以前是 24 次，重度用户一天想到上限。 */
  plansPerDay: 6,
  /** 一天最多看几眼（心跳里不开思考的那一步，很便宜）。 */
  glancesPerDay: 12,
  /** 他打开 App 时，上次想过已经这么久了就再想一次。 */
  replanOnOpenMs: 3 * 3_600_000,
  /** 待执行的日程最多几条，最远排到几天以后。 */
  maxAgenda: 16,
  horizonDays: 45,
  /** 每个线头留几条最新的笔记。 */
  notesKept: 6,
  /** 没有给 until 的日程，过了 at 多久就不做了。 */
  defaultLateMs: { message: 3 * 3_600_000, card: 12 * 3_600_000, retire: 24 * 3_600_000, prep: 6 * 3_600_000 },
} as const;

export const DAY_MS = 86_400_000;

export type Sql = <T = Record<string, string | number | null>>(strings: TemplateStringsArray, ...values: (string | number | boolean | null)[]) => T[];

export const THREAD_KINDS = ["loop", "ritual", "habit", "watch", "interest"] as const;
export type ThreadKind = (typeof THREAD_KINDS)[number];

/** Sofy 替他挂着的一件事。 */
export interface Thread {
  /** 模型起的名字，小写字母数字和短横线，比如 sleep-early、badminton。 */
  id: string;
  kind: ThreadKind;
  title: string;
  /** 他说过的：他怎么说的、他想要什么（「支持 RED」「想 23 点前躺下」）。只写他说过的，推出来的写 guess。 */
  detail?: string;
  /** detail 是在第几版计划规矩下写的。6 以前的 detail 里混着推出来的喜好，没重写前当作没核对过（「看回放」被记成「别剧透」）。 */
  detailV?: number;
  /** Sofy 推出来、他没说过的（「看回放，也许不想先知道结果」）：只能拿来问一句，不能照着办；他的话对不上就删。 */
  guess?: string;
  /** 下一个自然时刻（UTC ISO）。 */
  nextAt?: string;
  /** habit 的本地钟点 HH:mm。 */
  targetTime?: string;
  /** 还没问的那个问题。 */
  question?: string;
  askedAt?: string;
  /** Sofy 查到的、看到的，最新的在前。 */
  /** v 是写下这条判断时计划的版本（查到的东西不带）：规矩改过以后，旧版本的判断不再给模型看，免得它照着以前的错规矩办。 */
  notes: { at: string; text: string; v?: number }[];
  /** 外面的事怎么查到它的新消息：搜索词（系统查的时候会带上 nextAt 那天的日子）。 */
  query?: string;
  /** 系统上一次按 query 自动去查的时间（UTC ISO）。 */
  checkedAt?: string;
  /** interest：他对这件事的兴趣有多强，1 到 5（反馈会让它变）。 */
  strength?: number;
  /** interest：他亲口说的（said），还是 Sofy 从他问过、聊过、点开过的东西里看出来的（seen）。 */
  origin?: "said" | "seen";
  /** interest：凭什么觉得他感兴趣（他哪句话、点开过哪张卡）。 */
  why?: string;
  status: "open" | "closed";
  updatedAt: string;
  /** 摆进长期页时这件事叫什么（「羽毛球世锦赛」「早睡」），title 是 Sofy 自己的说法，常常写着战况、要求。由 thing-names.ts 起。 */
  name?: string;
  /** 摆进长期页归哪个话题：study、interest、life、health、money、work、other。 */
  topic?: string;
  /** 和别的一件是同一件事：另一个线头的 id，或 metric:<id>、goal:<id>。长期页只摆那一件。 */
  sameAs?: string;
  /** 起名时的 title：title 变了就重起。 */
  namedFrom?: string;
  /** 起名时他说的语言（Spoken）：他换了语言就重起。 */
  namedIn?: string;
  /**
   * 他在长期页上给这件事自己写的格子（从线头来的事以前只能改名字，详情页没有「补一项」）：截止（YYYY-MM-DD，可带 THH:mm）、
   * 节奏、下一步。约好的下一次直接写进 nextAt，fields 里记上 nextAt，计划那一步在那个钟点过去以前不改它。
   */
  mine?: { deadline?: string; rhythm?: string; nextStep?: string; fields: string[] };
}

/** 一次最多自动查几个线头，免得一次唤醒查一大串。 */
const FETCH_PER_RUN = 3;

/**
 * 该去查了的线头：替他盯着的外面的事（有 query），下一个时刻已经过了，那之后还没查过。
 * （查是便宜又不打扰人的，交给代码按时做，
 * 说不说、怎么说才交给模型）。
 */
/** 闹钟最早排到多久以后：到点的事一分钟以内做也不晚，不会因为排在过去而连着响。 */
export const ALARM_MIN_GAP_MS = 60_000;

export function threadsToFetch(threads: Thread[], now: Date): Thread[] {
  return threads
    .filter((thread) => thread.status === "open" && thread.query && (
      // 刚开始替他盯：先看一眼最近的消息（朋友开始关注一件事，第一件事是看看现在什么情况）。
      !thread.checkedAt ||
      // 下一个时刻过了、那之后还没查过。
      (thread.nextAt && new Date(thread.nextAt) <= now && thread.checkedAt < thread.nextAt)
    ))
    .slice(0, FETCH_PER_RUN);
}

/**
 * 查到了新消息还没告诉他的线头：最新一条查到的笔记，比 Sofy 为这件事最后一次说话、写卡都新。
 * （查到了就告诉他是默认，要不要用别的方式说由模型定，但不能悄悄放着）。
 */
export function unreportedThreads(threads: Thread[], done: AgendaItem[]): Thread[] {
  return threads.filter((thread) => {
    if (thread.status !== "open" || !thread.query) return false;
    const found = thread.notes.find((note) => note.text.startsWith("查了"));
    if (!found) return false;
    // 只算卡：对话里说过一句不代替近期。
    const told = done.filter((item) => item.status === "done" && item.thread === thread.id && item.kind === "card").map((item) => item.doneAt ?? item.at);
    return !told.some((at) => at >= found.at);
  });
}

/**
 * 自动查的搜索词：线头的 query 加上那件事那天的日子（他的本地日期；刚开始盯、还没到下一个时刻的，用今天），查到的才是那一次的消息。
 * 日子按搜索词的文字写（「10月30日」「October 30」），以前英文、日文的搜索词也加中文日子。
 */
export function fetchQuery(thread: Thread, timezone: string, now: Date, lang: Lang = "zh-Hans"): string {
  const when = thread.nextAt && new Date(thread.nextAt) <= now ? new Date(thread.nextAt) : now;
  const query = thread.query ?? "";
  return `${query} ${dayWords(query, lang, when, timezone)}`.trim().slice(0, 100);
}

/**
 * 编早上那期之前要再查一次的话题：替他留意的外面的事（有 query），隔了大半天没查过的（一期要的是今天的消息，
 * 不是上次查到的那条）。只查不想：查到的放进笔记，紧接着那次编一期的计划会看到。
 */
export function threadsToRefresh(threads: Thread[], now: Date): Thread[] {
  const stale = threads.filter((thread) => thread.status === "open" && thread.query && (!thread.checkedAt || now.getTime() - Date.parse(thread.checkedAt) >= EDITION_RULES.refreshAfterMs));
  // 兴趣越强、越久没查的越先查；留一个位子给最弱的那个兴趣（往外试的方向），不然它永远轮不上，也就永远学不到他到底喜不喜欢。
  const weight = (thread: Thread) => (thread.kind === "interest" ? thread.strength ?? 2 : 4) + (now.getTime() - Date.parse(thread.checkedAt ?? "1970-01-01")) / 86_400_000;
  const ranked = [...stale].sort((a, b) => weight(b) - weight(a));
  const picked = ranked.slice(0, EDITION_RULES.refreshPerEdition - 1);
  const explore = ranked.filter((thread) => thread.kind === "interest" && !picked.includes(thread)).sort((a, b) => (a.strength ?? 2) - (b.strength ?? 2))[0];
  return [...picked, ...(explore ? [explore] : ranked.slice(EDITION_RULES.refreshPerEdition - 1, EDITION_RULES.refreshPerEdition))];
}

/** 一个线头给他的卡后来怎样了：给计划看的半句（「给过 4 张：点开 2 张、其中 1 张接着聊了，划掉 1 张，1 张没反应」）。 */
export interface CardReactions {
  opened: Map<string, string[]>;
  chattedAfter: Set<string>;
  dismissed: Set<string>;
  /** 小组件上挂了很久或者点过的。 */
  glanced: Set<string>;
}

export function threadFeedback(thread: Thread, done: AgendaItem[], reactions: CardReactions): string {
  const keys = [...new Set(done.filter((item) => item.thread === thread.id && item.kind === "card" && item.status === "done" && item.card).map((item) => item.card!.key))];
  if (keys.length === 0) return "";
  const has = (key: string, set: Set<string> | Map<string, string[]>) => set.has(key) || set.has(`s-${key}`.slice(0, 40));
  const opened = keys.filter((key) => has(key, reactions.opened));
  const chatted = opened.filter((key) => has(key, reactions.chattedAfter));
  const dismissed = keys.filter((key) => has(key, reactions.dismissed));
  const glanced = keys.filter((key) => !opened.includes(key) && !dismissed.includes(key) && has(key, reactions.glanced));
  const silent = keys.length - opened.length - dismissed.length - glanced.length;
  const parts = [
    opened.length ? `点开 ${opened.length} 张${chatted.length ? `（${chatted.length} 张点开后接着跟你聊了）` : ""}` : "",
    glanced.length ? `小组件上看过 ${glanced.length} 张没点` : "",
    dismissed.length ? `划掉 ${dismissed.length} 张` : "",
    silent > 0 ? `${silent} 张没反应` : "",
  ].filter(Boolean);
  return `，给过他 ${keys.length} 张卡：${parts.join("，")}`;
}

/** 从线头来的事在长期页上的 id 前缀：他在页面上改、结束、删的时候按它认出是线头（durable/agent/goals.ts）。 */
export const THREAD_THING_PREFIX = "thread:";

/** 线头里这几类算他自己在追的事（见 threadThings）。 */
const THING_KINDS: ReadonlySet<ThreadKind> = new Set(["watch", "habit", "ritual"]);

/**
 * 线头里哪些是他自己在追的事，长期页和 goals 一起摆出来。
 * goals 只有模型调 track_goal 才会写，他亲口说在追的事也可能只记成了线头。开着的线头里这几类算他的事：
 * - watch（替他盯着的一件外面的事）、habit（他要养的习惯）、ritual（他固定做的事）；
 * - interest 里他亲口说的（origin said）。Sofy 自己看出来的兴趣不算，那是她找东西的依据，在设置的记忆里（「你感兴趣的」）；
 * - loop（心里挂着的问题、心事）不摆：不是一件要追的事，难过、焦虑的也不该上卡。
 */
export function isThreadThing(thread: Thread): boolean {
  return thread.status === "open" && (THING_KINDS.has(thread.kind) || (thread.kind === "interest" && thread.origin === "said"));
}

/**
 * 长期页上从线头来的事。名字、话题、和谁是同一件由 thing-names.ts 起好存在线头上（还没起的先用 title、话题交给 App 猜）；
 * 和 live 里的一件是同一件事（另一个线头、在看的数 metric:<id>、目标 goal:<id>）的不摆，长期页只留那一件。
 * 只给名字、话题和下一个时刻；detail、notes 是 Sofy 写给自己看的笔记（「他亲口在追 世锦赛……」），不上卡。
 */
export function threadThings(threads: Thread[], now: Date, live: ReadonlySet<string> = new Set(), cards: ThingCardSources = NO_CARDS): GoalView[] {
  const things = threads.filter(isThreadThing);
  const ids = new Set(things.map((thread) => thread.id));
  const merged = (thread: Thread) => Boolean(thread.sameAs && thread.sameAs !== thread.id && (ids.has(thread.sameAs) || live.has(thread.sameAs)));
  const shown = things.filter((thread) => !merged(thread));
  // 并进别的线头的那条，它写过的卡算到那条名下。
  const owner = new Map(things.map((thread) => [thread.id, merged(thread) && ids.has(thread.sameAs ?? "") ? (thread.sameAs as string) : thread.id]));
  const linked = threadCards(cards, owner);
  return shown.map((thread) => {
    const upcoming = thread.nextAt && Date.parse(thread.nextAt) > now.getTime() ? thread.nextAt : undefined;
    const own = linked.get(thread.id) ?? [];
    return {
      id: `${THREAD_THING_PREFIX}${thread.id}`,
      title: thread.namedFrom === thread.title && thread.name ? thread.name : thread.title,
      // 卡面上的「现在到哪了」：这件事最近给他的那张卡的标题（世锦赛 那条是「RED 0-3 输给 BLU，止步四强」）。
      ...(own[0] ? { level: own[0].title } : {}),
      ...(own.length ? { cards: own.map((card) => card.key) } : {}),
      ...(thread.topic ? { topic: thread.topic } : {}),
      ...(thread.mine?.deadline ? { deadline: thread.mine.deadline } : {}),
      ...(thread.mine?.rhythm ? { rhythm: thread.mine.rhythm } : {}),
      ...(thread.mine?.nextStep ? { nextStep: thread.mine.nextStep } : {}),
      ...(upcoming ? { nextAt: upcoming } : {}),
      ...(thread.mine?.fields.length ? { userSet: thread.mine.fields } : {}),
      status: "active" as const,
    };
  });
}

/**
 * 认卡是哪个线头写的要的两样：做过的待办（卡记着线头和写的时候），和对话流里还在的卡（at 是放进流里的时候）。
 * 卡的 updatedAt 不能当新旧：重排卡面也会改它（一次重排把 的卡排到了最前）。
 */
export interface ThingCardSources {
  agenda: readonly Pick<AgendaItem, "kind" | "thread" | "status" | "card" | "doneAt">[];
  feed: readonly { key: string; title: string; at: string }[];
}

const NO_CARDS: ThingCardSources = { agenda: [], feed: [] };

/** 一件事详情页挂几张卡。 */
const THING_CARDS_KEPT = 6;

/**
 * 每个线头写过的、还在对话流里的卡，新的在前（以前兴趣、工作两个夹子里 世锦赛、读书会几张卡只有标题、一块空色，
 * 今天页明明有它们的卡）。归属先看待办：计划写卡时记着是哪个线头（item.thread）；待办只留最近两百条，更早的按 key 认，
 * 线头写的卡 key 是 n-<线头>-<哈希>。他划掉、收掉的卡不在流里，不算。owner 把线头换成长期页上代表它的那条。
 */
export function threadCards(sources: ThingCardSources, owner: ReadonlyMap<string, string>): Map<string, { key: string; title: string }[]> {
  const byKey = new Map<string, string>();
  // 同一个 key 线头可能写过几回（世锦赛 那张从「11/8 早 6 点开赛」改成「止步四强」），按最后一回算新旧。
  const written = new Map<string, number>();
  for (const item of sources.agenda) {
    if (item.kind !== "card" || item.status !== "done" || !item.thread || !item.card?.key) continue;
    if (!byKey.has(item.card.key)) byKey.set(item.card.key, item.thread);
    const at = item.doneAt ? Date.parse(item.doneAt) : 0;
    if (at > (written.get(item.card.key) ?? 0)) written.set(item.card.key, at);
  }
  const at = (card: { key: string; at: string }) => Math.max(Date.parse(card.at) || 0, written.get(card.key) ?? 0);
  // 长的 id 先认：book-club-x 不被 ai-talk 抢走。
  const ids = [...owner.keys()].sort((a, b) => b.length - a.length);
  const result = new Map<string, { key: string; title: string }[]>();
  const seen = new Set<string>();
  for (const card of [...sources.feed].sort((a, b) => at(b) - at(a))) {
    if (seen.has(card.key)) continue;
    seen.add(card.key);
    const thread = byKey.get(card.key) ?? ids.find((id) => card.key.startsWith(`n-${id}-`));
    const thing = thread ? owner.get(thread) : undefined;
    if (!thing) continue;
    const list = result.get(thing) ?? [];
    if (list.length < THING_CARDS_KEPT) list.push({ key: card.key, title: card.title });
    result.set(thing, list);
  }
  return result;
}

/**
 * 他在页面上给线头改的几格，合成线头上要换的部分（mine、nextAt）；空字符串是清掉。格式不对、约的钟点已经过去回 null。
 * 截止和约好的下一次照在追的事的格式（editGoalByUser）：YYYY-MM-DD（可带 THH:mm）、本地 YYYY-MM-DDTHH:mm。
 */
export function threadFields(thread: Thread, edit: { deadline?: string; rhythm?: string; nextStep?: string; nextAt?: string }, now: Date, timezone: string): Pick<Thread, "mine" | "nextAt"> | null {
  const mine = { ...(thread.mine ?? { fields: [] }), fields: [...(thread.mine?.fields ?? [])] };
  const mark = (field: string, set: boolean) => {
    mine.fields = mine.fields.filter((name) => name !== field);
    if (set) mine.fields.push(field);
  };
  if (edit.deadline !== undefined) {
    if (edit.deadline && !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(edit.deadline)) return null;
    mine.deadline = edit.deadline || undefined;
    mark("deadline", Boolean(edit.deadline));
  }
  for (const field of ["rhythm", "nextStep"] as const) {
    if (edit[field] === undefined) continue;
    const text = edit[field]?.trim().slice(0, 30) ?? "";
    mine[field] = text || undefined;
    mark(field, Boolean(text));
  }
  let nextAt = thread.nextAt;
  if (edit.nextAt !== undefined) {
    if (edit.nextAt) {
      const at = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(edit.nextAt) ? zonedLocalToDate(edit.nextAt, timezone) : null;
      if (!at || at.getTime() <= now.getTime()) return null;
      nextAt = at.toISOString();
    } else {
      nextAt = undefined;
    }
    mark("nextAt", Boolean(edit.nextAt));
  }
  return { mine, nextAt };
}
