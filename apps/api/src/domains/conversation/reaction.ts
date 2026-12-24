import type { FeedItem } from "@sofy/protocol";
import { CLOSER_PROMPT, firstEmoji, parseCloser, type CloserDecision } from "./closer.ts";
import { streamChat, type ChatMessage, type Usage } from "../../platform/llm.ts";
import { log } from "../../platform/log.ts";

/**
 * Sofy 偶尔在他的消息上点一个表情，像朋友在微信里那样。两种时候点：这句带着明显的情绪，
 * 先接住他；或者这句得想一会儿、回话会长，点一下让他知道看到了、在弄。多数时候不点。
 *
 * 不进回话链路：他发消息时另起一次小请求（不开思考、只看最近几句、只要一个表情），和回话同时跑，
 * 回话一个字都不等它；结果回来贴到他那条上，没回来或出错就当没点。最近几条里点过就不再问，省掉这次调用。
 */

/** 最近这么多条他的消息里点过一次，就先不点了。 */
const RECENT_USER_WINDOW = 3;
const CONTEXT_ITEMS = 6;
const TIMEOUT_MS = 8000;

const PROMPT = `你是 Sofy，他身边一个长期的老朋友。下面是你们最近在聊的。像朋友在微信里那样，你可以在他刚发的那条上点一个表情，不用说话。
多数时候朋友不会点，直接回话就好。会点的时候，通常是他这句带着明显的情绪（高兴、激动、难过、委屈、累坏了、紧张），点一下先接住他；或者他要的东西你得想一会儿、回他会比较长，点一下让他知道你看到了、在弄。
表情要贴着他这会儿的心情，比如他累了、难过了，点的是心疼不是夸奖。
只回一个表情；不点就回一个 -。别的什么都不要说。`;

/** 这条要不要问一下：最近几条他的消息里点过就不问。 */
export function mayReact(recent: FeedItem[], current: FeedItem): boolean {
  const earlier = recent.filter((item) => item.body.type === "user" && item.id !== current.id).slice(-(RECENT_USER_WINDOW - 1));
  return !earlier.some((item) => item.body.type === "user" && item.body.reaction);
}

/** 问一次要不要点、点哪个。不点、超时、出错都返回 undefined，调用方不用管失败。 */
export async function chooseReaction(model: string, env: Env, recent: FeedItem[], current: FeedItem, meter: (usage: Usage) => void, describe: (item: FeedItem) => string | undefined): Promise<string | undefined> {
  const lines = recent
    .slice(-CONTEXT_ITEMS)
    .flatMap((item) => {
      const text = describe(item)?.trim();
      if (!text) return [];
      const who = item.id === current.id ? "他刚发的" : item.body.type === "user" ? "他" : "你";
      return [`${who}：${text.slice(0, 300)}`];
    });
  if (!lines.some((line) => line.startsWith("他刚发的"))) return undefined;
  const messages: ChatMessage[] = [
    { role: "system", content: PROMPT },
    { role: "user", content: lines.join("\n") },
  ];
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let answer = "";
  try {
    for await (const event of streamChat(model, env, { messages, noThinking: true, effort: "low", signal, meter })) {
      if (event.type === "text") answer += event.text;
    }
  } catch (error) {
    log.warn("sofy.reaction_skipped", {}, error);
    return undefined;
  }
  return firstEmoji(answer);
}

/** 他这句像收尾时问一次：不回、只点表情、还是回（见 closer.ts）。 */
const CLOSER_TIMEOUT_MS = 5000;

/** lines：最近的对话，一行一句，已经写好"他："、"你："，最后一行是他刚发的。出错、超时都当要回，和以前一样。 */
export async function chooseCloser(model: string, env: Env, lines: string[], meter: (usage: Usage) => void): Promise<CloserDecision> {
  const messages: ChatMessage[] = [
    { role: "system", content: CLOSER_PROMPT },
    { role: "user", content: lines.slice(-CONTEXT_ITEMS).join("\n") },
  ];
  const signal = AbortSignal.timeout(CLOSER_TIMEOUT_MS);
  let answer = "";
  try {
    for await (const event of streamChat(model, env, { messages, noThinking: true, effort: "low", signal, meter })) {
      if (event.type === "text") answer += event.text;
    }
  } catch (error) {
    log.warn("sofy.closer_check_failed_replying", {}, error);
    return { kind: "reply" };
  }
  return parseCloser(answer);
}
