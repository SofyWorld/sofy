import { promptLangName, type Spoken } from "@sofy/i18n/lang";
import { streamChat, type ChatMessage, type Usage } from "../../platform/llm.ts";
import { log } from "../../platform/log.ts";

/**
 * 拍一拍。他双击顶栏的 Sofy 拍她一下，对话里出一行「你拍了拍 Sofy」。
 * 拍一拍是逗着玩、叫一声，不是一句话，所以 Sofy 不是非回不可：多数时候她不出声（App 里她的头像晃一下就算接住了），
 * 有时拍回去，偶尔回一句很短的话。和主动开口一样克制：不追问、不借机推东西。
 *
 * 不进回话链路：另起一次小请求（不开思考、只看最近几句），只回三种之一。超时、出错就当没反应。
 */

const CONTEXT_LINES = 8;
const TIMEOUT_MS = 6000;
/** 回一句时最多多宽：中文二十个字，英文、西班牙文四十个字母上下。再长就不像随手回的了。 */
const MAX_LINE_WIDTH = 40;

const PROMPT = `你是 Sofy，他身边一个长期的老朋友。他刚在微信那样的聊天里"拍了拍"你：双击你的头像，对话里出一行"他拍了拍你"。
拍一拍多半是逗你玩、打个招呼，或者看你在不在，不是一句要你认真回的话。
你只能选一种：
- 不出声：回一个 -。多数时候这样就好，你的头像会晃一下，他知道你感觉到了。
- 拍回去：回 拍。逗着玩的时候常这样，你们刚互拍过就别再拍了。
- 回一句很短的话：十来个字以内，像朋友随手回的。你上一条问了他事、他一直没回，可以顺口提一句。不要客套，不要问好几个问题，不要借机推荐东西。
三种里回话最少用：他刚拍过你、你也回过话了，这次就别再说话。不要说和你前面说过的一样的话。
只回 -、拍，或者那一句话本身，别的什么都不要说。`;

/**
 * 他说的不是简体中文时补一句：提示词和前面几行都是中文，不说的话那句话会回成中文。
 * - 和 拍 是给代码认的记号，哪种语言都照旧。
 */
export function nudgePrompt(spoken: Spoken): string {
  if (spoken === "zh-Hans") return PROMPT;
  return `${PROMPT}\n要回一句话就用${promptLangName(spoken)}写，一样要短；不出声、拍回去照旧回 - 和 拍。`;
}

export type NudgeResponse = { kind: "back" } | { kind: "line"; text: string };

/** lines：最近的对话，一行一句，已经写好"他："、"你："，最后一行是这次拍一拍。spoken：他这会儿说话用的语言。 */
export async function chooseNudgeResponse(model: string, env: Env, lines: string[], spoken: Spoken, meter: (usage: Usage) => void): Promise<NudgeResponse | undefined> {
  const messages: ChatMessage[] = [
    { role: "system", content: nudgePrompt(spoken) },
    { role: "user", content: lines.slice(-CONTEXT_LINES).join("\n") },
  ];
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let answer = "";
  try {
    for await (const event of streamChat(model, env, { messages, noThinking: true, effort: "low", signal, meter })) {
      if (event.type === "text") answer += event.text;
    }
  } catch (error) {
    log.warn("sofy.nudge_response_skipped", {}, error);
    return undefined;
  }
  return parseNudgeResponse(answer);
}

export function parseNudgeResponse(answer: string): NudgeResponse | undefined {
  const text = answer.trim().replace(/^["“「]|["”」]$/g, "").trim();
  if (!text || /^[-—–]+$/.test(text)) return undefined;
  if (text === "拍" || text === "拍回去") return { kind: "back" };
  if (lineWidth(text) > MAX_LINE_WIDTH || text.includes("\n")) return undefined;
  return { kind: "line", text };
}

/** 和卡片引擎量字的办法一样：中日韩的字和全角标点一个占两个字母宽，其余算一个。 */
function lineWidth(text: string): number {
  let width = 0;
  for (const char of text) width += /[\u2E80-\uFFFF]/u.test(char) ? 2 : 1;
  return width;
}
