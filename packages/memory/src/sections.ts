import { promptLangName, spokenLang, type Lang } from "@sofy/i18n/lang";
import type { Memory } from "./memory.ts";
import type { JsonModel } from "./pipeline.ts";
import { getMeta, setMeta } from "./schema.ts";
import type { MemoryItem } from "./types.ts";

/**
 * 记忆页的几类。
 * 每类一段 Sofy 写的概述，记忆变了在后台重写、存起来，打开记忆页不调模型。点开一类才是一条条，能改能删。
 * 偏好不在这里，走 learned（记忆页底下「你的偏好」）。
 */
export const MEMORY_SECTIONS = ["about", "work", "life", "interests", "people"] as const;
export type MemorySectionId = (typeof MEMORY_SECTIONS)[number];

const SECTION_BRIEF: Record<MemorySectionId, string> = {
  about: "你这个人：身份、背景、性格、在意的东西、想变成什么样",
  work: "工作和学习：在做什么工作、在学什么、求职、考试、职业上的打算",
  life: "生活和健康：作息、身体、运动、吃、住、钱、日常习惯",
  interests: "喜欢的东西：爱好、在追的比赛和作品、玩的游戏、口味",
  people: "身边的人：家人、朋友、同事，以及他们和他的关系",
};

/** topic 前缀到类的对照：模型还没分过的新条目先按这个放，概述重写时模型再定。 */
const TOPIC_SECTIONS: [RegExp, MemorySectionId][] = [
  [/^(work|job|career|study|school|exam|edu|skill|project)\b/, "work"],
  [/^(health|sleep|habit|fitness|sport|diet|food|finance|money|home|living|routine|body)\b/, "life"],
  [/^(leisure|hobby|interest|game|music|movie|book|reading|travel|taste)\b/, "interests"],
  [/^(profile|identity|personality|value|background|self|family|relationship)\b/, "about"],
];

/** 概述最多这么长，超过的截掉，免得一类撑满一屏。 */
const SUMMARY_LIMIT = 320;
/** 一次交给模型的条目上限，按新近排，再多的按 topic 归类、不进概述。 */
const PROMPT_ITEM_LIMIT = 160;
const META_KEY = "sections";

interface StoredSections {
  key: string;
  generatedAt: string;
  summaries: Partial<Record<MemorySectionId, string>>;
  assigned: Record<string, MemorySectionId>;
}

export interface SectionedItem {
  item: MemoryItem;
  section: MemorySectionId;
}

export interface SectionsView {
  items: SectionedItem[];
  /** 有条目的几类，按 MEMORY_SECTIONS 的顺序。summary 是上次写好的，可能稍旧；还没写过时没有。 */
  sections: { id: MemorySectionId; summary?: string }[];
  /** 条目变了、概述该重写了。 */
  stale: boolean;
}

/**
 * 记忆页放的条目：Sofy 对他的了解，也就是关于他（和他身边的人）的事实，加上他生活里还在进行的事。
 * 具体的事（发生过的、约好的）不放，那是近期和长期的；结束了的近况和挂在它下面的也不放。
 * 只认他自己说的、确认过的（active），世界里和系统写的不算。
 */
export function sectionItems(memory: Memory, now: Date): MemoryItem[] {
  const ended = (item: MemoryItem) => item.validTo !== null && Date.parse(item.validTo) <= now.getTime();
  const all = memory.items.list({ kinds: ["fact", "situation"] });
  const endedSituations = new Set(all.filter((item) => item.kind === "situation" && ended(item)).map((item) => item.id));
  return all.filter(
    (item) =>
      item.origin !== "world" &&
      item.origin !== "system" &&
      !ended(item) &&
      !(item.situationId !== null && endedSituations.has(item.situationId)),
  );
}

/** 条目的指纹：哪几条、各自改到哪一版。变了就该重写概述。 */
function fingerprint(items: MemoryItem[]): string {
  let hash = 0x811c9dc5;
  for (const item of items) {
    for (const char of `${item.id}:${item.updatedAt};`) {
      hash ^= char.charCodeAt(0);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
  }
  return `${items.length}-${hash.toString(16)}`;
}

function stored(memory: Memory): StoredSections | null {
  const raw = getMeta(memory.sql, META_KEY);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as StoredSections;
    return typeof value.key === "string" && value.summaries && value.assigned ? value : null;
  } catch {
    return null;
  }
}

function isSection(value: unknown): value is MemorySectionId {
  return typeof value === "string" && (MEMORY_SECTIONS as readonly string[]).includes(value);
}

/** 模型还没分过的条目：关于别人的归身边的人，其余按 topic 前缀，对不上的归你这个人。 */
export function guessSection(item: Pick<MemoryItem, "topic" | "subjectId">): MemorySectionId {
  if (item.subjectId !== null) return "people";
  const topic = item.topic?.toLowerCase() ?? "";
  return TOPIC_SECTIONS.find(([pattern]) => pattern.test(topic))?.[1] ?? "about";
}

export function sectionsView(memory: Memory, now: Date): SectionsView {
  const items = sectionItems(memory, now);
  const cache = stored(memory);
  const sectioned = items
    .map((item) => ({ item, section: cache?.assigned[String(item.id)] ?? guessSection(item) }))
    .sort((a, b) => Date.parse(b.item.observedAt) - Date.parse(a.item.observedAt));
  const present = new Set(sectioned.map((entry) => entry.section));
  const sections = MEMORY_SECTIONS.filter((id) => present.has(id)).map((id) => {
    const summary = cache?.summaries[id];
    return summary ? { id, summary } : { id };
  });
  return { items: sectioned, sections, stale: cache?.key !== fingerprint(items) };
}

const SYSTEM = `你是 Sofy，一个长期陪着他的 personal agent。下面是你记得的关于他的事，每条带 id。你要做两件事：
1. 把每一条分进一类（每条只进一类）。
2. 给每个有条目的类写一段话，把这一类的条目合起来，讲他是个什么样的人、生活里在发生什么。

写这段话的规矩：
- 对他说话，用「你」。像一个很了解他的朋友，平静地描述他，不夸、不评价、不给建议、不加感叹。
- 只写条目里有的，不推测、不补充、不把没说过的事说成事实。条目少就写短，一句也行。
- 写成连贯的一段，不分点、不用列表，不用「XX · XX」这种点号拼接，不用破折号堆砌。
- 还在进行的事说「最近」「正在」；带日期的保留日期，不要换算成「三天前」。
- 一段不超过 120 个字（英文不超过 70 个词）。
- 每一段都用他说话的语言写。

类别：
${MEMORY_SECTIONS.map((id) => `- ${id}：${SECTION_BRIEF[id]}`).join("\n")}`;

const SCHEMA = {
  type: "object",
  properties: {
    sections: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { enum: [...MEMORY_SECTIONS] },
          itemIds: { type: "array", items: { type: "integer" } },
          summary: { type: "string" },
        },
        required: ["id", "itemIds", "summary"],
      },
    },
  },
  required: ["sections"],
};

function itemLine(memory: Memory, item: MemoryItem): string {
  const person = item.subjectId !== null ? memory.people.get(item.subjectId) : null;
  const about = person ? `（关于${person.name}${person.relation ? `，${person.relation}` : ""}）` : "";
  const kind = item.kind === "situation" ? "进行中" : "事实";
  return `- [${item.id}] ${kind}${about}：${item.text}${item.topic ? `  topic=${item.topic}` : ""}`;
}

/**
 * 条目变了就重写各类的概述和分类，没变什么都不做。由 SofyAgent 在记忆变动后排一个延后的任务来调，
 * 不在打开记忆页时调。返回 true 表示写了新的，要把记忆页推给他。
 */
export async function refreshSections(memory: Memory, model: JsonModel, now: Date, fallback: Lang = "zh-Hans"): Promise<boolean> {
  const items = sectionItems(memory, now);
  const key = fingerprint(items);
  const cache = stored(memory);
  if (cache?.key === key) return false;
  if (items.length === 0) {
    setMeta(memory.sql, META_KEY, JSON.stringify({ key, generatedAt: now.toISOString(), summaries: {}, assigned: {} } satisfies StoredSections));
    return cache !== null;
  }

  const recent = [...items].sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt)).slice(0, PROMPT_ITEM_LIMIT);
  const language = promptLangName(spokenLang([...recent].reverse().map((item) => item.text), fallback));
  const response = await model.generate({
    name: "submit_sections",
    description: "交回记忆页每一类的条目和概述",
    system: SYSTEM,
    user: `每段概述都用${language}写。\n\n${recent.map((item) => itemLine(memory, item)).join("\n")}`,
    schema: SCHEMA,
  });

  const known = new Set(recent.map((item) => item.id));
  const assigned: Record<string, MemorySectionId> = {};
  const summaries: Partial<Record<MemorySectionId, string>> = {};
  const raw = typeof response.value === "object" && response.value !== null ? (response.value as { sections?: unknown }).sections : null;
  for (const entry of Array.isArray(raw) ? raw : []) {
    if (typeof entry !== "object" || entry === null) continue;
    const { id, itemIds, summary } = entry as { id?: unknown; itemIds?: unknown; summary?: unknown };
    if (!isSection(id) || !Array.isArray(itemIds)) continue;
    const ids = itemIds.filter((itemId): itemId is number => Number.isInteger(itemId) && known.has(itemId) && assigned[String(itemId)] === undefined);
    for (const itemId of ids) assigned[String(itemId)] = id;
    const text = typeof summary === "string" ? summary.trim() : "";
    if (ids.length > 0 && text) summaries[id] = text.length > SUMMARY_LIMIT ? `${text.slice(0, SUMMARY_LIMIT - 1)}…` : text;
  }
  // 模型漏分的条目按 topic 放；这样放进来的类要是没有概述，页上就先列条目。
  for (const item of items) assigned[String(item.id)] ??= guessSection(item);
  setMeta(memory.sql, META_KEY, JSON.stringify({ key, generatedAt: now.toISOString(), summaries, assigned } satisfies StoredSections));
  return true;
}
