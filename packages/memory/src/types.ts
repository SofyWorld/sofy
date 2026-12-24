/**
 * Sofy 本体记忆的数据结构。设计。
 *
 * 命名注意：世界包里的 Episode 是故事的一集；这里一段对话叫 Segment，两者不要混用。
 */

// MARK: 记忆条目

export const ITEM_KINDS = [
  /** 怎么对待他，写成指令："回答先给结论"。同主题原地取代。 */
  "preference",
  /** 关于他（或他身边某个人，见 subjectId）的稳定事实。 */
  "fact",
  /** 他生活里正在进行的故事线，有开始、进展、结束。记忆的核心概念。 */
  "situation",
  /** 某个时间点发生或将要发生的事，通常挂在某条近况下。 */
  "event",
  /** 谁答应了谁什么，Sofy 的承诺也在这里。 */
  "commitment",
  /** Sofy 自己的经历，以及它和他共同的经历。 */
  "sofy_self",
  /** 帮他做某类事的有效做法。 */
  "playbook",
] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/** 这条记忆的来路，由写入代码按输入来源决定，模型输出里写什么都不算。 */
export const ORIGINS = ["user", "import", "world", "connector", "system"] as const;
export type Origin = (typeof ORIGINS)[number];

/** stated：他亲口说的；inferred：从他的话推出来的。 */
export const CONFIDENCES = ["stated", "inferred"] as const;
export type Confidence = (typeof CONFIDENCES)[number];

/** candidate 是待转正的推断，不进画像、不自动注入。 */
export const ITEM_STATUSES = ["active", "candidate", "superseded", "expired"] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export type Sensitivity = "normal" | "sensitive";

export interface MemoryItem {
  id: number;
  kind: ItemKind;
  /** 取代用的主题键，比如 "work.employer"。同主题的新条目取代旧的。 */
  topic: string | null;
  /** 关于他身边某个人时指向 Person.id。 */
  subjectId: number | null;
  /** 属于某条近况时指向那条 situation。 */
  situationId: number | null;
  text: string;
  detail: string | null;
  lang: string;
  /** 这件事从什么时候成立，ISO 时间（UTC）。 */
  validFrom: string | null;
  /** 到什么时候不再成立。近况结束、事件过去后设置。 */
  validTo: string | null;
  observedAt: string;
  /** 1–10，写入时打分，查询时不调模型。 */
  importance: number;
  confidence: Confidence;
  origin: Origin;
  sensitivity: Sensitivity;
  status: ItemStatus;
  supersededBy: number | null;
  pinned: boolean;
  createdRun: number;
  updatedAt: string;
}

/** 管卡片长什么样的偏好，topic 以 card. 开头，交给排卡那一步；其余偏好管说话和做事。 */
export const CARD_PREFERENCE_TOPIC = "card.";

export function isCardPreference(item: Pick<MemoryItem, "kind" | "topic">): boolean {
  return item.kind === "preference" && (item.topic?.startsWith(CARD_PREFERENCE_TOPIC) ?? false);
}

// MARK: 人

/** 他身边的人。只记和他有关的部分，不给别人建档案。 */
export interface Person {
  id: number;
  /** 他怎么叫这个人："妈妈"、"老王"、"Sarah"。 */
  name: string;
  aliases: string[];
  relation: string | null;
  /** 归在哪一类："家人""同事""学生"……模型记人时写，主控台给人分组用；没写过为 null。 */
  circle: string | null;
  createdAt: string;
}

// MARK: 一段对话

export interface Segment {
  id: number;
  seqFrom: number;
  seqTo: number;
  startedAt: string;
  endedAt: string;
  title: string;
  summary: string;
  /** 他说过"这段别记"。 */
  noMemory: boolean;
  origin: Origin;
  /** 预留：摘要需要重写。现在遗忘只抹名字，不会设置它。 */
  needsRewrite: boolean;
}

// MARK: 意图

export const INTENT_KINDS = ["reminder", "follow_up", "prepare", "watch", "promise"] as const;
export type IntentKind = (typeof INTENT_KINDS)[number];

export const INTENT_ACTIONS = ["mention", "check_in", "invite_world", "remind"] as const;
export type IntentAction = (typeof INTENT_ACTIONS)[number];

/**
 * pending：等时间或条件；armed：到点了，等下次说话时提；fired：提过但还能再提；
 * done / cancelled / expired：结束。
 */
export const INTENT_STATUSES = ["pending", "armed", "fired", "done", "cancelled", "expired"] as const;
export type IntentStatus = (typeof INTENT_STATUSES)[number];

export interface Intent {
  id: number;
  kind: IntentKind;
  /** 给模型看的一句话："问问他 A 公司二面怎么样"。 */
  text: string;
  action: IntentAction;
  fireAt: string | null;
  windowFrom: string | null;
  windowTo: string | null;
  /** 条件意图的触发词，含人名、近况关键词。 */
  keywords: string[];
  situationId: number | null;
  status: IntentStatus;
  fires: number;
  maxFires: number;
  cooldownUntil: string | null;
  expiresAt: string;
  createdRun: number;
}

// MARK: 写入记录

export const RUN_TRIGGERS = ["turn", "segment", "nightly", "user_edit", "import", "forget", "migration", "revert"] as const;
export type RunTrigger = (typeof RUN_TRIGGERS)[number];

export type RunStatus = "running" | "applied" | "partial" | "rejected" | "failed";

export interface MemoryRun {
  id: number;
  trigger: RunTrigger;
  model: string | null;
  startedAt: string;
  finishedAt: string | null;
  status: RunStatus;
  tokensIn: number | null;
  tokensOut: number | null;
  /** 给人看的一句话："新记了 3 件，更新了 1 件"。 */
  summary: string | null;
}

// MARK: 对话原文

/** 交给提取的对话原文，由 SofyAgent 从 feed 里读出来。 */
export interface TranscriptLine {
  seq: number;
  at: string;
  /** 只有 user 的话能当证据，其余只作上下文。 */
  role: "user" | "sofy" | "note";
  text: string;
  /** 这句是点选项产生的，措辞来自 Sofy，只能证明"他选了这个"。 */
  fromChoice?: boolean;
}
