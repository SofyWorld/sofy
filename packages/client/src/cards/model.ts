/**
 * 卡片数据读成画卡用的样子，和 iPhone 的 WireCard 解码（SofyWire 包，apps/apple/Packages/SofyWire）一个读法：
 * subtitle 当 detail，times 当 rows，步骤的 when 当 detail；不认识的贴纸、内容块、按钮跳过，不让整张卡画不出来；
 * 物件名不像物件表里的（小写英文）就当没配；时间读成 Date。
 * 这里不碰 React、不碰界面文案，单测直接跑。
 */
import type { CardAction, CardBody, CardSticker } from "@sofy/protocol";
import { composedFace, type FaceLayout } from "./face.ts";

export type Verb = CardAction["do"];

export interface Fact {
  label: string;
  value: string;
}

export interface TimeRow {
  time: string;
  title: string;
  detail?: string;
}

export interface ListItem {
  text: string;
  detail?: string;
}

export interface Step {
  text: string;
  detail?: string;
  done: boolean;
}

export interface Book {
  title: string;
  author?: string;
  /** https 链接，或相对后端地址的路径（covers/…）。 */
  cover?: string;
  rating?: number;
  ratingCount?: number;
  pages?: number;
  minutes?: number;
  year?: string;
  note?: string;
  url?: string;
}

export interface Goal {
  daysLeft?: number;
  deadline?: string;
  elapsed?: number;
  next?: { when: string; what?: string };
  level?: string;
  sticking?: string;
  who?: string;
}

export type Block =
  | { type: "text"; text: string }
  | { type: "rows"; rows: TimeRow[] }
  | { type: "list"; items: ListItem[] }
  | { type: "steps"; items: Step[] }
  | { type: "facts"; rows: Fact[] }
  | { type: "figure"; value: string; unit?: string; caption?: string }
  | { type: "quote"; who: string; text: string }
  | { type: "books"; items: Book[] }
  | { type: "goal"; goal: Goal };

export interface Action {
  id: string;
  title: string;
  primary: boolean;
  verb: Verb;
  value?: string;
  /** 原样的那个按钮，交给外面（onAction）。 */
  wire: CardAction;
}

export interface CardEvent {
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  /** 他的时区，全天的日程按它取日期。 */
  timezone: string;
  location?: string;
  notes?: string;
  added: boolean;
}

export interface Card {
  key?: string;
  size: "card" | "tile";
  title: string;
  detail?: string;
  sticker?: CardSticker;
  blocks: Block[];
  actions: Action[];
  at?: Date;
  updatedAt?: Date;
  event?: CardEvent;
  remind?: { at: Date; text: string };
  object?: { name: string; hint?: string };
  /** 卡片 skill 的版式。卡面不读它，只从这里取写卡时取到的图（layout.assets）。 */
  layout?: unknown;
  /** 后端排好、没过期的卡面（compose.layout，face.ts）。没有的老卡按 blocks 画固定样式。 */
  face?: FaceLayout;
  /** 点开有一篇详情报告（后端按卡的用途定，见 apps/api/src/domains/reports/card-report.ts 的 reportJob）。 */
  report: boolean;
  /** 原样的卡，交给外面（onAction）。 */
  body: CardBody;
}

const VERBS: ReadonlySet<string> = new Set(["reply", "open", "copy", "calendar", "world"]);

/** 服务端的时间是 ISO 8601（带不带毫秒都行），读不出来就当没有。 */
export function wireDate(value: unknown): Date | undefined {
  if (typeof value !== "string" || !value) return undefined;
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : new Date(time);
}

function text(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function number(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function integer(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) ? value : undefined;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

/** 一串里有一项读不出来，整块就不要（iPhone 上整块解码失败、被跳过）。 */
function every<T>(value: unknown, read: (item: Record<string, unknown>) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: T[] = [];
  for (const raw of value) {
    const item = record(raw);
    const read1 = item ? read(item) : undefined;
    if (read1 === undefined) return undefined;
    out.push(read1);
  }
  return out;
}

function optional<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
  return (value === undefined ? {} : { [key]: value }) as { [P in K]?: V };
}

function readBook(item: Record<string, unknown>): Book | undefined {
  const title = text(item.title);
  if (title === undefined) return undefined;
  return {
    title,
    ...optional("author", text(item.author)),
    ...optional("cover", text(item.cover)),
    ...optional("rating", number(item.rating)),
    ...optional("ratingCount", integer(item.ratingCount)),
    ...optional("pages", integer(item.pages)),
    ...optional("minutes", integer(item.minutes)),
    ...optional("year", text(item.year) ?? (typeof item.year === "number" ? String(item.year) : undefined)),
    ...optional("note", text(item.note)),
    ...optional("url", text(item.url)),
  };
}

function readGoal(item: Record<string, unknown>): Goal {
  const next = record(item.next);
  const when = next ? text(next.when) : undefined;
  return {
    ...optional("daysLeft", integer(item.daysLeft)),
    ...optional("deadline", text(item.deadline)),
    ...optional("elapsed", number(item.elapsed)),
    ...optional("next", when === undefined ? undefined : { when, ...optional("what", text(next?.what)) }),
    ...optional("level", text(item.level)),
    ...optional("sticking", text(item.sticking)),
    ...optional("who", text(item.who)),
  };
}

/** 一块内容；认不出的（新版本后端加的、缺字段的）是 undefined。 */
export function readBlock(raw: unknown): Block | undefined {
  const block = record(raw);
  if (!block) return undefined;
  switch (block.type) {
    case "text": {
      const value = text(block.text);
      return value === undefined ? undefined : { type: "text", text: value };
    }
    // times 是第一版的名字。
    case "rows":
    case "times": {
      const rows = every(block.rows, (row) => {
        const time = text(row.time);
        const title = text(row.title);
        return time === undefined || title === undefined ? undefined : { time, title, ...optional("detail", text(row.detail)) };
      });
      return rows ? { type: "rows", rows } : undefined;
    }
    case "list": {
      const items = every(block.items, (item) => {
        const value = text(item.text);
        return value === undefined ? undefined : { text: value, ...optional("detail", text(item.detail)) };
      });
      return items ? { type: "list", items } : undefined;
    }
    case "steps": {
      // when 是第一版的名字。
      const items = every(block.items, (item) => {
        const value = text(item.text);
        return value === undefined ? undefined : { text: value, ...optional("detail", text(item.detail) ?? text(item.when)), done: item.done === true };
      });
      return items ? { type: "steps", items } : undefined;
    }
    case "facts": {
      const rows = every(block.rows, (row) => {
        const label = text(row.label);
        const value = text(row.value);
        return label === undefined || value === undefined ? undefined : { label, value };
      });
      return rows ? { type: "facts", rows } : undefined;
    }
    case "figure": {
      const value = text(block.value);
      return value === undefined ? undefined : { type: "figure", value, ...optional("unit", text(block.unit)), ...optional("caption", text(block.caption)) };
    }
    case "quote": {
      const who = text(block.who);
      const value = text(block.text);
      return who === undefined || value === undefined ? undefined : { type: "quote", who, text: value };
    }
    case "books": {
      const items = every(block.items, readBook);
      return items ? { type: "books", items } : undefined;
    }
    case "goal":
      return { type: "goal", goal: readGoal(block) };
    default:
      return undefined;
  }
}

export function readAction(raw: unknown): Action | undefined {
  const action = record(raw);
  if (!action) return undefined;
  const id = text(action.id);
  const title = text(action.title);
  const verb = text(action.do);
  if (id === undefined || title === undefined || verb === undefined || !VERBS.has(verb)) return undefined;
  return { id, title, primary: action.style === "primary", verb: verb as Verb, ...optional("value", text(action.value)), wire: raw as CardAction };
}

export function readSticker(raw: unknown): CardSticker | undefined {
  const sticker = record(raw);
  if (!sticker) return undefined;
  const has = (...keys: string[]) => keys.every((key) => typeof sticker[key] === "string");
  switch (sticker.kind) {
    case "calendar":
      return has("date") ? (sticker as CardSticker) : undefined;
    case "note":
    case "stamp":
      return has("text") ? (sticker as CardSticker) : undefined;
    case "ticket":
      return has("code") ? (sticker as CardSticker) : undefined;
    case "clock":
      return has("time") ? (sticker as CardSticker) : undefined;
    case "doc":
      return has("title") ? (sticker as CardSticker) : undefined;
    case "checklist":
      return integer(sticker.done) !== undefined && integer(sticker.total) !== undefined ? (sticker as CardSticker) : undefined;
    case "photo":
      return has("symbol") ? (sticker as CardSticker) : undefined;
    case "badge":
      return has("symbol", "tone") ? (sticker as CardSticker) : undefined;
    default:
      return undefined;
  }
}

function readEvent(raw: unknown): CardEvent | undefined {
  const event = record(raw);
  if (!event) return undefined;
  const title = text(event.title);
  const start = wireDate(event.start);
  const end = wireDate(event.end);
  const timezone = text(event.timezone);
  if (title === undefined || !start || !end || typeof event.allDay !== "boolean" || timezone === undefined) return undefined;
  return {
    title,
    start,
    end,
    allDay: event.allDay,
    timezone,
    ...optional("location", text(event.location)),
    ...optional("notes", text(event.notes)),
    added: event.added === true,
  };
}

const OBJECT_NAME = /^[a-z][a-z-]{1,23}$/;

/** 按 iPhone 的读法把一张卡读出来。 */
export function readCard(body: CardBody): Card {
  const raw = body as unknown as Record<string, unknown>;
  const remind = record(raw.remind);
  const remindAt = remind ? wireDate(remind.at) : undefined;
  const remindText = remind ? text(remind.text) : undefined;
  const object = record(raw.object);
  const objectName = object ? text(object.name) : undefined;
  // 空字符串的详情（老日程卡没有时间和地点时）当没有。
  const detail = text(raw.detail) || text(raw.subtitle) || undefined;
  const blocks = Array.isArray(raw.blocks) ? raw.blocks.map(readBlock).filter((block): block is Block => block !== undefined) : [];
  const actions = Array.isArray(raw.actions) ? raw.actions.map(readAction).filter((action): action is Action => action !== undefined) : [];
  return {
    ...optional("key", text(raw.key)),
    size: raw.size === "tile" ? "tile" : "card",
    title: text(raw.title) ?? "",
    ...optional("detail", detail),
    ...optional("sticker", readSticker(raw.sticker)),
    blocks,
    actions,
    ...optional("at", wireDate(raw.at)),
    ...optional("updatedAt", wireDate(raw.updatedAt)),
    ...optional("event", readEvent(raw.event)),
    ...optional("remind", remindAt && remindText !== undefined ? { at: remindAt, text: remindText } : undefined),
    ...optional("object", objectName && OBJECT_NAME.test(objectName) ? { name: objectName, ...optional("hint", text(object?.hint)) } : undefined),
    ...optional("layout", raw.layout ?? undefined),
    ...optional("face", composedFace(raw.compose, wireDate(raw.updatedAt))),
    report: raw.report === true && typeof raw.key === "string",
    body,
  };
}

/** 字数：按用户看到的字（表情、带声调的字母都算一个）数，和 Swift 的 String.count 一样。 */
export function charCount(value: string): number {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    return Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(value)).length;
  }
  return Array.from(value).length;
}

/** 头一个字（关系图的圆里、水印用）。 */
export function firstChar(value: string): string {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    return new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(value)[Symbol.iterator]().next().value?.segment ?? "";
  }
  return Array.from(value)[0] ?? "";
}

/** 详情页的搜索：只筛列表里的条目（正文或详情里有这几个字，不分大小写），别的块不动。 */
export function searchBlocks(blocks: Block[], query: string, locale?: string): Block[] {
  const needle = query.trim().toLocaleLowerCase(locale);
  if (!needle) return blocks;
  const has = (value: string | undefined) => value !== undefined && value.toLocaleLowerCase(locale).includes(needle);
  return blocks.map((block) => (block.type === "list" ? { type: "list", items: block.items.filter((item) => has(item.text) || has(item.detail)) } : block));
}
