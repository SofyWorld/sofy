import { promptLangName, type Spoken } from "@sofy/i18n/lang";
import type { ChatMessage, ToolDefinition } from "../../platform/llm.ts";
import { type Thread, type ThreadPatch } from "./proactive.ts";
import { isRecord, ToolInputError } from "../tools/kit.ts";

/**
 * 看出他对什么感兴趣
 *
 * 兴趣是一种线头（kind interest）：一个领域、一个爱好、一个在学在备的方向。计划那一步什么都要想，兴趣夹在里面它总是漏掉
 * ，所以单独一步、一个专门的提示词：每天编第一期之前想一次，
 * 他说过的、看出来的都记，带依据和强弱，往相邻的方向试一两个，跟着他对卡的反应（点开、接着聊、划掉、没反应）加减。
 * 想完系统按强弱和新旧去查，查到新东西计划那一步才写成卡（近期就是他的信息流）。
 */

/** 一天想一次就够：兴趣是慢慢变的，反馈也要攒一攒。 */
export const INSIGHT_EVERY_MS = 20 * 3_600_000;
/** 最多替他留意几个兴趣：再多查不过来，也说明没分清主次。 */
export const MAX_INTERESTS = 8;

export interface InsightInput {
  nowText: string;
  memories: string;
  /** 已有的兴趣，每个后面接给过的卡后来怎样了。 */
  interests: string;
  dismissals: string;
  transcript: string;
  language?: Spoken;
}

const INSIGHT_SYSTEM = `你是 Sofy，他身边一个很懂他的朋友。现在你在后台想一件事：他对什么感兴趣、你该替他持续留意哪些东西。你会按这份兴趣去查新消息、新进展、值得一看的东西，放进他的「今天」（他的信息流），所以这份兴趣决定了他每天能从你这里看到什么。

怎么看出来：
- 他亲口说过的喜欢、在追的、在学在备的、想变好的方向（said）。
- 他没说「我喜欢」，但看得出来的（seen）：他问过你什么、反复聊什么、为什么事半夜睡不着、他的工作和生活里自然会关心什么、点开过哪类卡。说得出凭什么才算，一句闲聊不算。
- 往外试一两个相邻的方向：从已有的兴趣往旁边走一步（追羽毛球世锦赛的人可能也关心新赛季的排名和新球拍；想把作息调规律的人可能想知道一个靠得住的入睡办法；为未来焦虑的人可能想看看他那一行的机会和变化）。先给低一点的强弱，让他的反应来证明。他的世界不止你已经知道的那几件事。

一个兴趣写成什么样：
- title：一个具体的方向，他看了会点头的说法（「羽毛球国际赛」「把作息调规律」），不是空泛的大类（「娱乐」「健康」）。
- why：凭什么，一句话，写他的哪句话或哪个反应。
- strength：1 到 5。他亲口说过、反复提的高；看出来的、刚试的低。
- query：去哪找它的新东西，像在搜索框里输的，具体到能搜出新消息（「羽毛球 世界巡回赛 新闻」「睡眠 研究 入睡 方法 新发现」），不写日子。

跟着反应改：已有的兴趣后面写着给过他的卡后来怎样了。点开、点开后接着聊，加强；划掉减得多，连着几张没反应也减；看出来的（seen）减到 0 就关掉；他亲口说过的（said）是他自己在追的事，只降不关，他说不要了由他自己在长期里收掉。他划掉过、说过不感兴趣的兴趣不再加回来。没新证据的就不动。

难过、焦虑这种事本身不是兴趣，别把它当成要推给他看的东西；但它背后他在意的事（他那一行的出路、他想学的本事）可以是。最多 ${MAX_INTERESTS} 个，分得清主次。调用 submit_interests 交回有变化的（新加的、改了的、关掉的），没变化交空数组。`;

export function insightMessages(input: InsightInput): ChatMessage[] {
  // 不变的在前、变的在后（和计划那一步一样，见 proactive.ts 的 planMessages）：他的记忆一天里难得变，放最前面能按前缀命中缓存；
  // 现在几点每次都变，以前放第一行，后面整段都算不上缓存。
  const sections = [
    input.language && input.language !== "zh-Hans" ? `兴趣的名字、依据和 query 都用${promptLangName(input.language)}写（query 要搜到他那边的消息）。` : "",
    `你知道的他：\n${input.memories || "（还不多）"}`,
    `现在替他留意的兴趣：\n${input.interests || "（还没有）"}`,
    input.dismissals ? `他划掉过的卡：\n${input.dismissals}` : "",
    `最近的对话：\n${input.transcript || "（没有）"}`,
    `现在是他那边的 ${input.nowText}。`,
  ].filter(Boolean);
  return [
    { role: "system", content: INSIGHT_SYSTEM },
    { role: "user", content: `${sections.join("\n\n")}\n\n想一想，然后调用 submit_interests。` },
  ];
}

export const INSIGHT_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "submit_interests",
    description: "交回兴趣的变化：新加的、改了的、关掉的。",
    parameters: {
      type: "object",
      properties: {
        interests: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string", description: "已有的照写；新的起一个，小写字母数字和短横线，比如 badminton、sleep-habit。" },
              title: { type: "string" },
              why: { type: "string", description: "凭什么，一句话。" },
              strength: { type: "number", description: "1 到 5；0 是关掉。" },
              origin: { type: "string", enum: ["said", "seen"] },
              query: { type: "string", description: "去哪找它的新东西，搜索词，不写日子。" },
              close: { type: "boolean", description: "看出来的兴趣（seen）他不感兴趣了，关掉。他亲口说过的（said）不能关。" },
            },
            required: ["id"],
          },
        },
        summary: { type: "string", description: "一句话：这次看出了什么、改了什么。" },
      },
      required: ["interests"],
    },
  },
};

const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;

function text(value: unknown, max: number): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;
}

/** 交回的兴趣校验成线头的变化；新的兴趣没有名字或搜索词就不收（建了也查不到东西）。existing 要连收掉的一起给。 */
export function parseInsight(raw: string, existing: Thread[]): { patches: ThreadPatch[]; summary?: string; dropped: string[] } {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new ToolInputError("submit_interests 的参数不是合法的 JSON");
  }
  if (!isRecord(value)) throw new ToolInputError("submit_interests 的参数要是一个对象");
  const patches: ThreadPatch[] = [];
  const dropped: string[] = [];
  let open = existing.filter((thread) => thread.kind === "interest" && thread.status === "open").length;
  for (const entry of Array.isArray(value.interests) ? value.interests : []) {
    if (!isRecord(entry)) continue;
    const id = text(entry.id, 40)?.toLowerCase();
    if (!id || !SLUG.test(id)) {
      dropped.push(`id 不合格：${String(entry.id)}`);
      continue;
    }
    const known = existing.find((thread) => thread.id === id);
    // 收掉的兴趣（他说不感兴趣了，或者反馈一直不好、代码收的）不再加回来：applyThreads 收到同一个 id 会把它重新打开。
    if (known && known.status !== "open") {
      if (entry.close !== true && entry.strength !== 0) dropped.push(`收掉过的兴趣不再加回来：${id}`);
      continue;
    }
    const strength = typeof entry.strength === "number" && Number.isFinite(entry.strength) ? Math.min(5, Math.max(0, Math.round(entry.strength))) : undefined;
    // 他亲口说的兴趣（origin said）想兴趣这一步不收、不改成「看出来的」：那是摆在长期里他自己在追的事（threadThings），
    // 只有他自己在长期、记忆页上说不要才收。
    const said = known?.origin === "said";
    if (said && (entry.close === true || strength === 0)) {
      dropped.push(`他亲口说的兴趣不由这一步收：${id}`);
      continue;
    }
    const close = entry.close === true || strength === 0;
    const title = text(entry.title, 40);
    const query = text(entry.query, 80);
    if (!known && (!title || !query)) {
      dropped.push(`新兴趣缺名字或搜索词：${id}`);
      continue;
    }
    if (!known && !close && open >= MAX_INTERESTS) {
      dropped.push(`兴趣满了：${title}`);
      continue;
    }
    if (!known && !close) open += 1;
    const why = text(entry.why, 120);
    patches.push({
      id,
      kind: "interest",
      ...(title ? { title } : {}),
      ...(why ? { why } : {}),
      ...(strength !== undefined && strength > 0 ? { strength } : {}),
      ...((entry.origin === "said" || entry.origin === "seen") && !said ? { origin: entry.origin } : {}),
      ...(query ? { query } : {}),
      ...(close ? { close: true } : {}),
    });
  }
  const summary = text(value.summary, 200);
  return { patches, dropped, ...(summary ? { summary } : {}) };
}
