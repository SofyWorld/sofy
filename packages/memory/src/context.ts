import type { Memory } from "./memory.ts";
import { currentSnapshot, renderRecentSegments, takeSnapshot, type Snapshot } from "./portrait.ts";
import { retrieveItems, type ItemHit } from "./retrieve.ts";
import { json, parseNumberArray } from "./sql.ts";
import { formatLocal, localDay } from "./time.ts";
import type { IntentMatch } from "./intents.ts";
import type { Embedder } from "./vectors.ts";

export interface TurnContextInput {
  /** 他这一轮说的话。 */
  userText: string;
  now: Date;
  timezone: string;
  embedder?: Embedder | null;
  /**
   * 调用方已经算好（或者等不及、放弃了）的这句话的向量：给了就不再调 embedder 现算（null 是没有向量，只走全文和人名）。
   * 回话那一轮收到消息就开始算，拼上下文时只等一小会儿（见 apps/api 的 buildContext）。embedderModel 是算它的模型。
   */
  queryVector?: number[] | null;
  embedderModel?: string | null;
  /**
   * 强制换一份画像快照。不传时自动判断：他亲手改了、删了（遗忘、改说法、撤回）之后的第一轮换；给了 dayStart，
   * 快照早于它也换（一天一次）。一段对话收尾、夜间整理新记下的不马上进快照，走动态段，保住前缀缓存。
   */
  newSession?: boolean;
  /** 他这一天从什么时候算起（SofyAgent 按他那里的凌晨 4 点给）：快照比它早就换一份，画像一天冻结一次。 */
  dayStart?: Date;
  /** 原文从哪条序号开始：前几段的摘要只要在它之前开始的段，原文里有的不重复，开头一天不变。不给就是最近三段。 */
  segmentsBefore?: number;
  /** 动态段里带不带"现在是几点"。SofyAgent 有自己的时间描述时传 false。 */
  includeTime?: boolean;
  /** 这一轮不顺带提别的事（不给到点的意图）：比如他从别的 App 交过来一屏，回话只放得下两句，只能办他交过来的这件。 */
  noIntents?: boolean;
}

export interface TurnContext {
  /** 放在人设后面，会话内不变，可以吃前缀缓存。 */
  portrait: string;
  /** 最近几段对话的摘要，接在当前这段原文前面。 */
  recentSegments: string;
  /** 放在最后、紧挨他这句话：命中的意图和检索到的记忆。没有就是空字符串。旧对话不自动翻，模型要用 recall 工具自己找。 */
  dynamic: string;
  /** 这一轮用到了什么，回复写进 feed 后用 recordReplyContext 存下来。 */
  used: { itemIds: number[]; segmentIds: number[]; intentIds: number[] };
  snapshotId: number;
}

function snapshotFor(memory: Memory, input: TurnContextInput): Snapshot {
  const current = currentSnapshot(memory);
  const stale = memory.consumeSnapshotStale();
  const yesterday = current !== null && input.dayStart !== undefined && Date.parse(current.createdAt) < input.dayStart.getTime();
  if (!current || input.newSession || stale || yesterday) return takeSnapshot(memory, input.now, input.timezone);
  return current;
}

function renderIntents(matches: IntentMatch[]): string {
  if (matches.length === 0) return "";
  const lines = matches.map(({ intent, reason }) => {
    const why = reason === "armed" ? "时间到了" : "他刚提到相关的事";
    const action =
      intent.action === "invite_world" ? "（可以邀请他去某个世界）" : intent.action === "check_in" ? "（问一声）" : intent.action === "remind" ? "（提醒他）" : "";
    return `- [${intent.id}] ${intent.text}${action}——${why}`;
  });
  return `这一轮可以顺带提的事（自然地提，不合适就不提；提了就调 handled_intent 告诉系统，不提不用管）：\n${lines.join("\n")}`;
}

function renderHits(hits: ItemHit[], inPortrait: Set<number>, timezone: string): string {
  const fresh = hits.filter((hit) => !inPortrait.has(hit.item.id) || hit.item.kind === "preference");
  if (fresh.length === 0) return "";
  const lines = fresh.map(({ item }) => {
    const date = item.validFrom ? formatLocal(new Date(item.validFrom), timezone).replace("T00:00", "").replace("T", " ") : localDay(new Date(item.observedAt), timezone);
    const label = item.kind === "preference" ? "（他的偏好，照做）" : "";
    return `- [${item.id}] ${item.text}${item.detail ? `：${item.detail}` : ""}（${date}）${label}`;
  });
  return `和他这句话相关的记忆：\n${lines.join("\n")}`;
}

/**
 * 每轮回话前拼记忆相关的上下文。不调生成模型；有嵌入模型时算一次这句话的向量（几十毫秒）。
 * 顺序（按变化快慢重排，见 apps/api 的 persona.ts contextHead）：全站一样的人设 → 工具说明 → 一天冻结一次的画像
 * → 原文之前几段的摘要 → 只往后加的原文 → 动态段 → 他这句话。
 */
export async function buildTurnContext(memory: Memory, input: TurnContextInput): Promise<TurnContext> {
  const snapshot = snapshotFor(memory, input);
  const queryVector = input.queryVector !== undefined ? input.queryVector : input.embedder ? ((await input.embedder.embed([input.userText]))[0] ?? null) : null;
  const vectorOptions = { queryVector, embedderModel: input.embedderModel ?? input.embedder?.model ?? null };

  const mentioned = memory.people.mentionedIn(input.userText).flatMap((person) => [person.name, ...person.aliases]);
  const intents = input.noIntents ? [] : memory.intents.match(input.userText, input.now, mentioned);
  const hits = retrieveItems(memory, input.userText, { now: input.now, limit: 5, ...vectorOptions });

  const inPortrait = new Set(snapshot.itemIds);
  const blocks = [
    input.includeTime === false ? "" : `现在是 ${formatLocal(input.now, input.timezone).replace("T", " ")}（${input.timezone}）。`,
    renderIntents(intents),
    renderHits(hits, inPortrait, input.timezone),
  ].filter((block) => block.length > 0);

  return {
    portrait: snapshot.text,
    recentSegments: renderRecentSegments(memory, 3, input.timezone, input.segmentsBefore),
    dynamic: blocks.join("\n\n"),
    used: {
      itemIds: [...new Set([...hits.map((hit) => hit.item.id)])],
      segmentIds: [],
      intentIds: intents.map((match) => match.intent.id),
    },
    snapshotId: snapshot.id,
  };
}

/** Sofy 的回复写进 feed 之后调用，客户端长按能看到"这句用到了你说过的这些事"。 */
export function recordReplyContext(memory: Memory, feedSeq: number, used: TurnContext["used"]): void {
  memory.sql`INSERT INTO memory_reply_context (feed_seq, item_ids, segment_ids, intent_ids)
    VALUES (${feedSeq}, ${json(used.itemIds)}, ${json(used.segmentIds)}, ${json(used.intentIds)})
    ON CONFLICT(feed_seq) DO UPDATE SET item_ids = excluded.item_ids, segment_ids = excluded.segment_ids, intent_ids = excluded.intent_ids`;
}

export function replyContext(memory: Memory, feedSeq: number): TurnContext["used"] | null {
  const [row] = memory.sql<{ item_ids: string; segment_ids: string; intent_ids: string }>`SELECT * FROM memory_reply_context
    WHERE feed_seq = ${feedSeq}`;
  return row ? { itemIds: parseNumberArray(row.item_ids), segmentIds: parseNumberArray(row.segment_ids), intentIds: parseNumberArray(row.intent_ids) } : null;
}
