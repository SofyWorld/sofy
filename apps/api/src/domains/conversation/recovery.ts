import type { FeedItem } from "@sofy/protocol";
import { blockText } from "./feed-text.ts";

/**
 * 被部署切断的回话。
 *
 * 一句回话开始时先在对话流里记一个空的 Sofy 气泡（reply.ts 的 pending），说的字只推给 App、说完才写进去。
 * 部署、实例被逐出时正在回的这一句就断在半路：库里留着一个空气泡，App 上是说了一半、一直转着的那条。
 * 实例重新起来时回话队列一定是空的，所以这时库里的空 Sofy 气泡都是断掉的那句，可以放心撤掉。
 * 断掉的是在回他的话（撤掉空气泡以后最后一条是他说的），而且是刚才的事，就按现在的对话重新回一遍；
 * Sofy 自己开口、技能到点的那种断了就算了，不补。
 */

/** 多久以内断掉的才补答：再久他早走了，突然回一句反而奇怪。 */
export const RECOVER_WITHIN_MS = 10 * 60_000;

export type CutReply = {
  /** 要撤掉的空气泡。 */
  orphans: string[];
  /** 要补答的他那句话的序号；不用补是 undefined。 */
  answerSeq?: number;
};

function isEmptySofy(item: FeedItem): boolean {
  return item.body.type === "sofy" && item.body.blocks.every((block) => !blockText(block).trim());
}

/** 看最近几条（旧的在前）：哪些是断掉的空气泡，要不要补答。 */
export function findCutReply(recent: readonly FeedItem[], now: number): CutReply {
  const orphans = recent.filter(isEmptySofy).map((item) => item.id);
  if (orphans.length === 0) return { orphans };
  const kept = recent.filter((item) => !isEmptySofy(item));
  const last = kept.at(-1);
  // 断掉的得是在回他：撤掉空气泡以后最后一条是他说的话，还没人回（他在空气泡后面又说了一句，排着的那句也一起断了，一样补）。
  const fresh = last !== undefined && now - Date.parse(last.at) <= RECOVER_WITHIN_MS;
  return last?.body.type === "user" && fresh ? { orphans, answerSeq: last.seq } : { orphans };
}
