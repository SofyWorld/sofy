/**
 * 他这句可能只是在收尾（「好」「收到」「ok」「哈哈」「谢谢」），话已经说完了 Sofy 还要回，
 * 甚至把上一条再说一遍。真人在微信里这时多半不回，或者点个表情。
 *
 * 根因是回话链路每条都回：他说一句就排一次回话，模型没有"不说"这个选项，又被人设管着不许拿「好的」开头，
 * 只好硬凑或者复读。所以这类短句先不排回话，另问一次小请求（和点表情一样：不开思考、只看最近几句）：
 * 不回、只点一个表情、还是正常回。看起来不像收尾的句子照旧直接回，一点不多等。
 */

/** 超过这么多个字就不当收尾句看。 */
const CLOSER_MAX_LENGTH = 12;

export const CLOSER_PROMPT = `你是 Sofy，他身边一个长期的老朋友。下面是你们最近在微信里聊的，最后一行是他刚发的，很短。
像真人朋友那样判断这句要不要回：
- 话已经说完了，他只是表示知道了、答应了、笑一下、道个谢（好、嗯、收到、ok、哈哈、谢谢、晚安），你再说就是没话找话：不回。
- 他这句里还有要你接的：在答你刚问的问题、答应了你提议要你去做的事（帮他设、帮他找、开始练）、带出新的事或情绪、在问你：要回。
拿不准就按朋友的分寸：你上一条在问他、在等他拿主意，就回；你上一条已经把话说圆了，就不回。
不回的时候在他那条上点一个表情，让他知道你看到了，贴着他这会儿的心情：晚安🌙，道谢😊，笑了😄，事情定了👌，平淡的「嗯」「收到」👍。
只回 回，或者 不回 加一个表情（比如：不回🌙）。别的什么都不要说。`;

export type CloserDecision = { kind: "reply" } | { kind: "quiet"; emoji: string };

/** 判断成不回、却没给出表情时点这个：不回话至少要让他知道她看到了。 */
const FALLBACK_EMOJI = "👌";

/** 长得像收尾的一句：很短、不是在问、没带图片文件、不是点卡片按钮或语音说的。真正要不要回交给 chooseCloser。 */
export function mayBeCloser(text: string, extras: { attachments: boolean; card: boolean; voice: boolean }): boolean {
  const trimmed = text.trim();
  if (!trimmed || extras.attachments || extras.card || extras.voice) return false;
  if (/[?？]|吗|呢|么|啥|什么|怎么|为什么|几|哪|谁/.test(trimmed)) return false;
  return [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(trimmed)].length <= CLOSER_MAX_LENGTH;
}

/** 她上一条在问他（以问号或「吗」「呢」收尾）：他这句短的多半是在答，直接回，不用另问。 */
export function asksBack(sofyText: string): boolean {
  return /[?？吗呢][\s」"”）)]*$/.test(sofyText.trim());
}

export function parseCloser(answer: string): CloserDecision {
  const text = answer.trim();
  const quiet = text.match(/^不回\s*(.*)$/su);
  if (quiet) return { kind: "quiet", emoji: firstEmoji(quiet[1] ?? "") ?? FALLBACK_EMOJI };
  const emoji = firstEmoji(text);
  if (emoji) return { kind: "quiet", emoji };
  if (/^[-—–]+$/.test(text)) return { kind: "quiet", emoji: FALLBACK_EMOJI };
  return { kind: "reply" };
}

/** 两句话去掉标点、空白以后一样：这一轮是在复读上一条。 */
export function sameLine(a: string, b: string): boolean {
  const normalize = (text: string) => text.replace(/[\s\p{P}\p{S}]/gu, "");
  const left = normalize(a);
  return left.length > 0 && left === normalize(b);
}

/** 回答里的第一个字是表情就要它（带肤色、组合的也算一个），否则当没点。 */
export function firstEmoji(answer: string): string | undefined {
  const first = new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(answer.trim())[Symbol.iterator]().next().value?.segment;
  return first && /\p{Extended_Pictographic}/u.test(first) ? first : undefined;
}
