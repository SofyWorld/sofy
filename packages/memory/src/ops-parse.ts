import { CONFIDENCES, INTENT_ACTIONS, INTENT_KINDS, ITEM_KINDS, type Confidence, type IntentAction, type IntentKind, type ItemKind } from "./types.ts";

/**
 * 模型提出的记忆改动。提取（一段对话收尾）和夜间整理共用这套格式。
 * 时间一律是他所在时区的本地时间（YYYY-MM-DD 或 YYYY-MM-DDTHH:mm），由代码换算成绝对时间。
 */
export type ModelOp =
  | {
      op: "add";
      /** 同一批里给新近况起的临时名字，后面的条目用 situation: "s1" 挂上来。 */
      ref?: string;
      kind: ItemKind;
      text: string;
      detail?: string;
      topic?: string;
      /** 关于他身边某个人时写那个人的称呼。 */
      about?: string;
      /** about 第一次出现时顺便写关系。 */
      relation?: string;
      /** about 第一次出现时顺便写归在哪一类（家人、同事……）。 */
      circle?: string;
      situation?: number | string;
      when?: string;
      until?: string;
      importance?: number;
      confidence: Confidence;
      sensitive?: boolean;
      sources: number[];
    }
  | { op: "supersede"; target: number; text: string; detail?: string; when?: string; importance?: number; sources: number[] }
  | { op: "update"; target: number; text?: string; detail?: string; when?: string; importance?: number; situation?: number | string; sources: number[] }
  | { op: "close"; target: number; when?: string; sources: number[] }
  | { op: "merge"; targets: number[]; text: string; detail?: string }
  | { op: "promote"; target: number }
  | { op: "expire"; target: number }
  | { op: "person"; name: string; relation?: string; circle?: string; aliases?: string[] };

export interface ModelIntent {
  kind: IntentKind;
  action: IntentAction;
  text: string;
  /** 定时意图的触发时间（本地）。 */
  at?: string;
  from?: string;
  to?: string;
  keywords?: string[];
  situation?: number | string;
}

export interface ModelChanges {
  ops: ModelOp[];
  intents: ModelIntent[];
  cancelIntents: number[];
}

export type ValidationMode = "turn" | "segment" | "nightly";

export interface ValidationContext {
  mode: ValidationMode;
  /** 能当证据的序号：输入里他自己说的话。 */
  evidence: ReadonlySet<number>;
  now: Date;
  timezone: string;
}

export interface Rejection {
  index: number;
  reason: string;
}

export interface ValidatedChanges extends ModelChanges {
  rejected: Rejection[];
  /** 改动过多被退回成只追加。 */
  fellBackToAppendOnly: boolean;
}

// MARK: 解析

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function num(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key];
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) return Number(value);
  return undefined;
}

function nums(record: Record<string, unknown>, key: string): number[] {
  const value = record[key];
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => (typeof entry === "number" && Number.isInteger(entry) ? [entry] : typeof entry === "string" && /^\d+$/.test(entry) ? [Number(entry)] : []));
}

function strs(record: Record<string, unknown>, key: string): string[] | undefined {
  const value = record[key];
  if (!Array.isArray(value)) return undefined;
  return value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0).map((entry) => entry.trim());
}

export function ref(record: Record<string, unknown>, key: string): number | string | undefined {
  return num(record, key) ?? str(record, key);
}

function oneOf<T extends string>(value: string | undefined, allowed: readonly T[]): T | undefined {
  return value !== undefined && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
}

function optional<K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> {
  return value === undefined ? {} : ({ [key]: value } as Record<K, V>);
}

function parseOp(raw: unknown): ModelOp | string {
  if (!isRecord(raw)) return "改动必须是对象";
  const op = str(raw, "op");
  const target = num(raw, "target");
  const sources = nums(raw, "sources");
  switch (op) {
    case "add": {
      const kind = oneOf(str(raw, "kind"), ITEM_KINDS);
      const text = str(raw, "text");
      const confidence = oneOf(str(raw, "confidence"), CONFIDENCES) ?? "stated";
      if (!kind) return `kind 只能是 ${ITEM_KINDS.join(" / ")}`;
      if (!text) return "text 不能为空";
      return {
        op,
        kind,
        text,
        confidence,
        sources,
        ...optional("ref", str(raw, "ref")),
        ...optional("detail", str(raw, "detail")),
        ...optional("topic", str(raw, "topic")),
        ...optional("about", str(raw, "about")),
        ...optional("relation", str(raw, "relation")),
        ...optional("circle", str(raw, "circle")),
        ...optional("situation", ref(raw, "situation")),
        ...optional("when", str(raw, "when")),
        ...optional("until", str(raw, "until")),
        ...optional("importance", num(raw, "importance")),
        ...optional("sensitive", raw.sensitive === true ? true : undefined),
      };
    }
    case "supersede": {
      const text = str(raw, "text");
      if (target === undefined || !text) return "supersede 需要 target 和 text";
      return { op, target, text, sources, ...optional("detail", str(raw, "detail")), ...optional("when", str(raw, "when")), ...optional("importance", num(raw, "importance")) };
    }
    case "update": {
      if (target === undefined) return "update 需要 target";
      return {
        op,
        target,
        sources,
        ...optional("text", str(raw, "text")),
        ...optional("detail", str(raw, "detail")),
        ...optional("when", str(raw, "when")),
        ...optional("importance", num(raw, "importance")),
        ...optional("situation", ref(raw, "situation")),
      };
    }
    case "close":
      if (target === undefined) return "close 需要 target";
      return { op, target, sources, ...optional("when", str(raw, "when")) };
    case "merge": {
      const targets = nums(raw, "targets");
      const text = str(raw, "text");
      if (targets.length < 2 || !text) return "merge 需要至少两个 targets 和 text";
      return { op, targets, text, ...optional("detail", str(raw, "detail")) };
    }
    case "promote":
    case "expire":
      if (target === undefined) return `${op} 需要 target`;
      return { op, target };
    case "person": {
      const name = str(raw, "name");
      if (!name) return "person 需要 name";
      return { op, name, ...optional("relation", str(raw, "relation")), ...optional("circle", str(raw, "circle")), ...optional("aliases", strs(raw, "aliases")) };
    }
    default:
      return `不认识的改动 ${String(op)}`;
  }
}

function parseIntent(raw: unknown): ModelIntent | string {
  if (!isRecord(raw)) return "意图必须是对象";
  const kind = oneOf(str(raw, "kind"), INTENT_KINDS);
  const action = oneOf(str(raw, "action"), INTENT_ACTIONS) ?? "mention";
  const text = str(raw, "text");
  if (!kind) return `意图的 kind 只能是 ${INTENT_KINDS.join(" / ")}`;
  if (!text) return "意图的 text 不能为空";
  return {
    kind,
    action,
    text,
    ...optional("at", str(raw, "at")),
    ...optional("from", str(raw, "from")),
    ...optional("to", str(raw, "to")),
    ...optional("keywords", strs(raw, "keywords")),
    ...optional("situation", ref(raw, "situation")),
  };
}

/**
 * person 只登记一个人（名字、关系、别名），本身不是一条记忆。模型常把关于这个人的事也塞进 person
 * （带着 text、sources），原来这些字段被直接丢掉，
 * 人登记了、事没记下，记忆页「身边的人」一条都没有。这里把它补成一条挂在这个人名下的 add，照常过校验。
 */
function personFact(op: ModelOp, raw: unknown): ModelOp[] {
  if (op.op !== "person" || !isRecord(raw)) return [];
  const text = str(raw, "text");
  if (!text) return [];
  const kind = oneOf(str(raw, "kind"), ["fact", "event", "situation"] as const) ?? "fact";
  return [
    {
      op: "add",
      kind,
      text,
      about: op.name,
      confidence: oneOf(str(raw, "confidence"), CONFIDENCES) ?? "stated",
      sources: nums(raw, "sources"),
      ...optional("relation", op.relation),
      ...optional("circle", op.circle),
      ...optional("detail", str(raw, "detail")),
      ...optional("topic", str(raw, "topic")),
      ...optional("when", str(raw, "when")),
      ...optional("importance", num(raw, "importance")),
      ...optional("sensitive", raw.sensitive === true ? true : undefined),
    },
  ];
}

/** 模型返回的 JSON 转成改动列表。格式不对的条目记进 rejected，不影响其他条目。 */
export function parseChanges(raw: unknown): ModelChanges & { rejected: Rejection[] } {
  const rejected: Rejection[] = [];
  const record = isRecord(raw) ? raw : {};
  const ops: ModelOp[] = [];
  const rawOps = Array.isArray(record.ops) ? record.ops : [];
  rawOps.forEach((entry, index) => {
    const parsed = parseOp(entry);
    if (typeof parsed === "string") rejected.push({ index, reason: parsed });
    else ops.push(parsed, ...personFact(parsed, entry));
  });
  const intents: ModelIntent[] = [];
  const rawIntents = Array.isArray(record.intents) ? record.intents : [];
  rawIntents.forEach((entry, index) => {
    const parsed = parseIntent(entry);
    if (typeof parsed === "string") rejected.push({ index: 1000 + index, reason: parsed });
    else intents.push(parsed);
  });
  return { ops, intents, cancelIntents: nums(record, "cancel_intents"), rejected };
}
