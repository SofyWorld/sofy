import { promptLangName, type Spoken } from "@sofy/i18n/lang";
import type { ChatMessage, ToolDefinition } from "../../platform/llm.ts";
import { isRecord, ToolInputError } from "../tools/kit.ts";
import { isThreadThing, type Thread } from "./threads.ts";

/**
 * 根子：线头的 title 是 Sofy 写给自己看的，App 只能拿它按关键词猜话题，同一件事
 * 在不同时候挂了两个线头也没人认。现在这一步由模型一次看完他要摆的全部线头，加上已有的目标和在看的数：每件起一个事情的名字、
 * 归一个话题，是同一件事的指给那一件。结果存在线头上（name、topic、sameAs、namedFrom），title 变了或者有新线头才再起一次。
 */

export const THING_TOPICS = ["study", "interest", "life", "health", "money", "work", "other"] as const;
export type ThingTopicId = (typeof THING_TOPICS)[number];

/**
 * 要不要再起一次名：要摆的线头里有还没起过、起名以后 title 改过的，或者名字不是用他现在说的语言起的
 */
export function needsNaming(threads: Thread[], language: Spoken): boolean {
  return threads.some((thread) => isThreadThing(thread) && (thread.namedFrom !== thread.title || thread.namedIn !== language));
}

export interface NamingInput {
  threads: Thread[];
  goals: { id: string; title: string }[];
  metrics: { id: string; title: string }[];
  language?: Spoken;
}

const NAMING_SYSTEM = `你在替 Sofy 整理他「长期」页上的事。下面是 Sofy 替他挂着的几件事（线头），title 是 Sofy 写给自己看的，常常带着战况、要求和细节。长期页上一件事一张卡，按话题放进文件夹，所以每件要：

- name：这件事的名字，2 到 8 个字，像文件夹里一件东西的名字，他一眼认得出（「羽毛球世锦赛」「早睡」「记账」「读书会」「学吉他」）。不写战况、比分、进展、要求、细节和标点。
- topic：归哪个话题，只能选一个：
  study 学习（考试、课程、学一门本事、读书）；
  interest 兴趣（比赛和球队、游戏、爱好、娱乐、追的作品、感兴趣的领域和新消息）；
  life 生活（家人朋友、家务、出行、日常琐事）；
  health 健康（睡眠、作息、运动、饮食、身体）；
  money 理财（记账、存钱、预算、投资）；
  work 工作（本职、副业、做产品、做节目和个人品牌、职业发展）；
  other 实在哪个都不像才用。
- same：和另一件其实是同一件事时填（「早睡」和「把作息调规律」、两个都在盯同一场比赛的线头）：写那一件的 id，只在被并掉的那件上填，留下更概括、他更会认的那件不填。和他已有的目标或在看的数是同一件事（线头「记账记细」和在看的数「记账」），填 goal:<id> 或 metric:<id>。不是同一件事不填。

每个线头都要交回一条。调用 submit_things。`;

export function namingMessages(input: NamingInput): ChatMessage[] {
  const threads = input.threads.map((thread) => `- [${thread.id}] ${thread.title}`).join("\n");
  const goals = input.goals.map((goal) => `- [goal:${goal.id}] ${goal.title}`).join("\n");
  const metrics = input.metrics.map((metric) => `- [metric:${metric.id}] ${metric.title}`).join("\n");
  const sections = [
    input.language && input.language !== "zh-Hans" ? `name 用${promptLangName(input.language)}写。` : "",
    `要摆的线头：\n${threads}`,
    goals ? `他已有的目标：\n${goals}` : "",
    metrics ? `他在看的数：\n${metrics}` : "",
  ].filter(Boolean);
  return [
    { role: "system", content: NAMING_SYSTEM },
    { role: "user", content: `${sections.join("\n\n")}\n\n调用 submit_things。` },
  ];
}

export const NAMING_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "submit_things",
    description: "交回每个线头在长期页上的名字、话题，以及和谁是同一件事。",
    parameters: {
      type: "object",
      properties: {
        things: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string", description: "线头的 id，照写。" },
              name: { type: "string", description: "事情的名字，2 到 8 个字。" },
              topic: { type: "string", enum: [...THING_TOPICS] },
              same: { type: "string", description: "同一件事的那一件：线头 id、goal:<id> 或 metric:<id>；不是就不填。" },
            },
            required: ["id", "name", "topic"],
          },
        },
      },
      required: ["things"],
    },
  },
};

export interface ThingNaming {
  id: string;
  name: string;
  topic: ThingTopicId;
  sameAs?: string;
}

/** 校验交回的结果：只收这次给过的线头；名字太长截到 12 个字；same 只认给过的线头、目标和数，指向自己的不算。 */
export function parseNaming(raw: string, input: NamingInput): ThingNaming[] {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new ToolInputError("submit_things 的参数不是合法的 JSON");
  }
  if (!isRecord(value) || !Array.isArray(value.things)) throw new ToolInputError("submit_things 要有 things 数组");
  const threads = new Set(input.threads.map((thread) => thread.id));
  const targets = new Set([...threads, ...input.goals.map((goal) => `goal:${goal.id}`), ...input.metrics.map((metric) => `metric:${metric.id}`)]);
  const out: ThingNaming[] = [];
  for (const entry of value.things) {
    if (!isRecord(entry) || typeof entry.id !== "string" || !threads.has(entry.id)) continue;
    const name = typeof entry.name === "string" ? entry.name.trim().slice(0, 12) : "";
    const topic = THING_TOPICS.find((candidate) => candidate === entry.topic);
    if (!name || !topic) continue;
    const same = typeof entry.same === "string" && targets.has(entry.same.trim()) && entry.same.trim() !== entry.id ? entry.same.trim() : undefined;
    out.push({ id: entry.id, name, topic, ...(same ? { sameAs: same } : {}) });
  }
  return out;
}

/** 起好的名字写回线头；这次没交回的线头记下 namedFrom，免得每次打开都再问一遍（下次 title 变了再起）。 */
export function applyNaming(threads: Thread[], namings: ThingNaming[], language: Spoken): Thread[] {
  const byId = new Map(namings.map((naming) => [naming.id, naming]));
  return threads.map((thread) => {
    const naming = byId.get(thread.id);
    if (!naming) return { ...thread, namedFrom: thread.title, namedIn: language };
    const named: Thread = { ...thread, name: naming.name, topic: naming.topic, namedFrom: thread.title, namedIn: language };
    if (naming.sameAs) named.sameAs = naming.sameAs;
    else delete named.sameAs;
    return named;
  });
}
