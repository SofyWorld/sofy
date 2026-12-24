import type { CustomDef } from "./custom-metrics.ts";
import { PRESENTING_LAYERS } from "../conversation/knowledge/presenting.ts";
import { streamChat } from "../../platform/llm.ts";
import { log } from "../../platform/log.ts";

/**
 * 上屏前的自查：新定义的数先按信息"渲染"成一段字（previewOf），
 * 交给便宜模型按五层的前三层挑毛病，不对的地方当场改掉再放上主控台。
 */

export interface Critique {
  ok: boolean;
  /** 要改的那几项，键和 track_metric define 的参数一样。 */
  /** 名字不在里面：自查不改他怎么叫它，更不能把它改成另一件事。 */
  fix: Partial<Pick<CustomDef, "unit" | "kind" | "better" | "tone" | "object" | "split">> & { target?: CustomDef["target"] };
  why: string;
}

const CRITIC = `你在 Sofy 把一个新数放上他的主控台之前做最后一道检查。判断的依据只有下面五层，自上而下，上一层压下一层：
${PRESENTING_LAYERS}

给你：他最近说的几句话（最新的在最后）、这个数的定义、它上屏后的样子。这个数可能是前几句里说的，不一定是最新那句；你只检查它本身，
绝不把它改成另一件事。默认放行：Sofy 的判断多半是对的，只有下面三问里有一处和他说的话明明白白对不上，才改。
1 主角对吗：大数是不是他最在乎的那个（存钱看存了多少而不是过了几天，打卡看连续几天）。
2 读起来对吗：单位是不是他的说法。
3 信息对吗：种类、往哪边好、终点、能不能拆、颜色、物件，有没有和他说的话矛盾（他说了目标却没写、他没说目标却写了一个）。
拿不准就放行。放行回 {"ok":true}。要改回 {"ok":false,"why":"一句话","fix":{只写要改的项}}，fix 的键只能是 unit、kind（total/level/reading/activity）、better（up/down/none）、tone（study/sport/rest/life）、object（一个英文小写单词，比如 book、cup、wallet、guitar，或 null）、split（true/false）、target（{"value":数,"per":"day/week/month/once","by":"YYYY-MM-DD"} 或 null）。只回 JSON。`;

/** 便宜模型看一眼预览，挑出不对的地方。出错、超时都当通过：自查不能挡住记数。 */
export async function critique(env: Env, said: string, def: CustomDef, preview: string): Promise<Critique> {
  const pass: Critique = { ok: true, fix: {}, why: "" };
  let answer = "";
  try {
    for await (const event of streamChat(env.CARD_MODEL || env.SOFY_MODEL, env, {
      messages: [
        { role: "system", content: CRITIC },
        { role: "user", content: `他最近说的：「${said.slice(-400)}」\n定义：${JSON.stringify({ name: def.name, unit: def.unit, kind: def.kind, better: def.better, target: def.target, split: def.split, tone: def.tone, object: def.object })}\n上屏后：\n${preview}` },
      ],
      noThinking: true,
      effort: "low",
      signal: AbortSignal.timeout(12_000),
    })) {
      if (event.type === "text") answer += event.text;
    }
  } catch (error) {
    log.warn("present.critique_skipped", {}, error);
    return pass;
  }
  const start = answer.indexOf("{");
  const end = answer.lastIndexOf("}");
  if (start < 0 || end <= start) return pass;
  try {
    const parsed = JSON.parse(answer.slice(start, end + 1)) as { ok?: unknown; why?: unknown; fix?: unknown };
    if (parsed.ok !== false || !parsed.fix || typeof parsed.fix !== "object") return pass;
    const { name: _ignored, ...fix } = parsed.fix as Critique["fix"] & { name?: unknown };
    return { ok: false, fix, why: typeof parsed.why === "string" ? parsed.why.slice(0, 120) : "" };
  } catch {
    return pass;
  }
}
