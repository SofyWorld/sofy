import type { Block } from "./model.ts";

/**
 * 卡面（照 iPhone ComposedCard.swift 的 ComposedLayout）：后端 apps/api/src/domains/shelf/cards/arrange.ts 按信息块排好的排版描述，
 * 纸、大小、从上到下的积木、最多三张贴纸。网页只管画，不改排法；认不出的积木跳过，一块能画的都没有就当没有卡面。
 */

export type FacePaper = "field" | "white" | "ink";
export type FaceKind = "study" | "move" | "rest" | "life" | "done";

export interface FaceItem {
  label?: string;
  note?: string;
  v?: string;
  n?: number;
  /** 清单、步骤里这一条配的图（这张卡取到的图里的序号）。 */
  image?: number;
}

export interface FaceSide {
  name?: string;
  num?: string;
  note?: string;
  /** 这一方的标志或照片在这张卡取到的图里的序号。 */
  image?: number;
}

export interface FaceBlock {
  type: string;
  text?: string;
  face?: string;
  items?: FaceItem[];
  lead?: number;
  done?: number;
  total?: number;
  value?: number;
  a?: FaceSide;
  b?: FaceSide;
  mid?: string;
  pick?: number;
  image?: number;
  role?: string;
  /** title 用：标题里用马克笔划的那几个字。 */
  mark?: string;
  /** images 积木：一排几张图的序号。 */
  list?: number[];
  /** media 积木：点了去看的原文网址（只认 http、https）。 */
  url?: string;
}

export interface FaceSticker {
  type: string;
  text?: string;
  top?: string;
  bottom?: string;
  big?: string;
  small?: string;
}

export interface FaceAsset {
  src: string;
  name?: string;
}

export interface FaceLayout {
  size: "wide" | "square" | "brief";
  kind: FaceKind;
  paper: FacePaper;
  blocks: FaceBlock[];
  stickers?: FaceSticker[];
  /** 一期的主角（头一张）：只有它的大字用最大一档。 */
  lead?: boolean;
  /** 同一类的横卡叠成一摞时，这一摞叫什么，同一个值的摆在一起横着翻。 */
  stack?: string;
  /** 排的时候新取了图：这张卡面用的整份图，image 积木按它的序号取。没有就用卡上的。 */
  assets?: FaceAsset[];
}

const KINDS: readonly string[] = ["study", "move", "rest", "life", "done"];
/** 主体：卡上有它，标题就退一级。 */
const VISUAL_BLOCKS: readonly string[] = ["display", "faceoff", "figures", "media", "score", "change", "quote", "bars", "cells", "meter", "weather", "images", "map", "qr"];
/** 宽卡里窄的一块主体：后面的字可以挪到它右边。 */
const COMPACT_BLOCKS: readonly string[] = ["display", "change", "qr"];
export const CORNER_STICKERS: readonly string[] = ["ticket", "stamp", "badge"];

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

const str = (value: unknown) => (typeof value === "string" && value ? value : undefined);
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
const int = (value: unknown) => (typeof value === "number" && Number.isInteger(value) ? value : undefined);

function defined<T extends object>(fields: T): T {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as T;
}

function readItem(value: unknown): FaceItem | undefined {
  const item = record(value);
  return item ? defined({ label: str(item.label), note: str(item.note), v: str(item.v), n: num(item.n), image: int(item.image) }) : undefined;
}

function readSide(value: unknown): FaceSide | undefined {
  const side = record(value);
  return side ? defined({ name: str(side.name), num: str(side.num), note: str(side.note), image: int(side.image) }) : undefined;
}

function readBlock(value: unknown): FaceBlock | undefined {
  const block = record(value);
  const type = block ? str(block.type) : undefined;
  if (!block || !type) return undefined;
  return defined({
    type,
    text: str(block.text),
    face: str(block.face),
    items: Array.isArray(block.items) ? block.items.map(readItem).filter((item): item is FaceItem => item !== undefined) : undefined,
    lead: int(block.lead),
    done: int(block.done),
    total: int(block.total),
    value: num(block.value),
    a: readSide(block.a),
    b: readSide(block.b),
    mid: str(block.mid),
    pick: int(block.pick),
    image: int(block.image),
    role: str(block.role),
    mark: str(block.mark),
    url: typeof block.url === "string" && /^https?:\/\/\S+$/.test(block.url) ? block.url : undefined,
    list: Array.isArray(block.list) ? block.list.filter((index): index is number => Number.isInteger(index)) : undefined,
  });
}

function readSticker(value: unknown): FaceSticker | undefined {
  const sticker = record(value);
  const type = sticker ? str(sticker.type) : undefined;
  if (!sticker || !type) return undefined;
  return defined({ type, text: str(sticker.text), top: str(sticker.top), bottom: str(sticker.bottom), big: str(sticker.big), small: str(sticker.small) });
}

/** 读一份排版描述；字段坏了的那块跳过，一块积木都没有就不要。 */
export function readFace(value: unknown): FaceLayout | undefined {
  const raw = record(value);
  if (!raw || !Array.isArray(raw.blocks)) return undefined;
  const blocks = raw.blocks.map(readBlock).filter((block): block is FaceBlock => block !== undefined);
  if (blocks.length === 0) return undefined;
  const stickers = Array.isArray(raw.stickers) ? raw.stickers.map(readSticker).filter((sticker): sticker is FaceSticker => sticker !== undefined) : [];
  const assets = Array.isArray(raw.assets)
    ? raw.assets.flatMap((entry): FaceAsset[] => {
        const asset = record(entry);
        const src = asset ? str(asset.src) : undefined;
        return src ? [defined({ src, name: str(asset?.name) })] : [];
      })
    : undefined;
  const paper: FacePaper = raw.paper === "field" || raw.paper === "ink" ? raw.paper : "white";
  const size: FaceLayout["size"] = raw.size === "square" || raw.size === "brief" ? raw.size : "wide";
  return defined({
    size,
    kind: (typeof raw.kind === "string" && KINDS.includes(raw.kind) ? raw.kind : "life") as FaceKind,
    paper,
    blocks,
    stickers: stickers.length > 0 ? stickers : undefined,
    lead: raw.lead === true ? true : undefined,
    stack: str(raw.stack),
    assets,
  });
}

/** 卡上存的卡面（compose：{ layout, at }）：排完以后卡没再改过才算数，改过就是过期的，等后端重排（iPhone composedLayout）。 */
export function composedFace(compose: unknown, updatedAt: Date | undefined): FaceLayout | undefined {
  const raw = record(compose);
  if (!raw) return undefined;
  const at = typeof raw.at === "string" ? Date.parse(raw.at) : Number.NaN;
  if (Number.isNaN(at)) return undefined;
  if (updatedAt && at < updatedAt.getTime() - 1000) return undefined;
  return readFace(raw.layout);
}

/** 卡上取到的图（版式里 found 的那些），按后端给的顺序：和排版时的序号对得上。 */
export function layoutAssets(layout: unknown): FaceAsset[] {
  const assets = record(layout)?.assets;
  if (!Array.isArray(assets)) return [];
  return assets.flatMap((entry): FaceAsset[] => {
    const asset = record(entry);
    const src = asset?.found === true ? str(asset.src) : undefined;
    return src ? [defined({ src, name: str(asset?.name) })] : [];
  });
}

/** 这张卡面用的图：排的时候新取过图就用它那份，没有就用卡上版式里的。 */
export function faceAssets(face: FaceLayout, cardLayout: unknown): FaceAsset[] {
  return face.assets ?? layoutAssets(cardLayout);
}

/**
 * 对话里一张卡占满一行、单独一张（iPhone AUICardView.chatFace）：方块卡面撑成宽的；黑卡是一期里错开节奏用的，单独一张换回白纸
 * （实心色是要紧的事，留着）；对话里不划马克笔。
 */
export function chatFace(face: FaceLayout): FaceLayout {
  const thumb = face.blocks.some((block) => block.type === "image" && block.role === "thumb");
  return {
    ...face,
    size: face.size === "square" ? "wide" : face.size,
    paper: face.paper === "ink" && !thumb ? "white" : face.paper,
    blocks: face.blocks.map(({ mark: _mark, ...block }) => block),
  };
}

export const isWide = (face: FaceLayout) => face.size !== "square";
export const hasCornerSticker = (face: FaceLayout) => face.stickers?.some((sticker) => CORNER_STICKERS.includes(sticker.type)) ?? false;
export const clayOf = (face: FaceLayout) => face.stickers?.find((sticker) => sticker.type === "clay")?.text;
export const isQuoted = (face: FaceLayout) => face.blocks.some((block) => block.type === "quote");
export const isCentered = (face: FaceLayout) => face.blocks.some((block) => block.type === "faceoff" || block.type === "score");

/** 主角图（铺在最上面）或小图（文字左边）的序号。 */
export function pictureIndex(face: FaceLayout, role: "hero" | "thumb"): number | undefined {
  return face.blocks.find((block) => block.type === "image" && (block.role ?? "hero") === role)?.image;
}

/** 卡上有自己的主体：主体是唯一的重点，标题退一级。 */
export function hasVisual(face: FaceLayout, hasHero: boolean): boolean {
  return hasHero || face.blocks.some((block) => VISUAL_BLOCKS.includes(block.type));
}

const isMark = (block: FaceBlock) => block.type === "image" && (block.role === "logo" || block.role === "icon");

/**
 * 正文里排的积木（主角图、小图另画）：when 紧跟着 eyebrow 时并成一行小字（「明天早上 · 八强第一场」），
 * 标志和这行小字并排，不各占一行。when 由调用方按这件事的时间现场写好传进来，没有时间就不写。
 */
export function bodyBlocks(face: FaceLayout, when: string | undefined): FaceBlock[] {
  const out: FaceBlock[] = [];
  for (const block of face.blocks) {
    if (block.type === "image" && !isMark(block)) continue;
    const last = out[out.length - 1];
    if (block.type === "eyebrow" && last?.type === "when" && when) {
      const mark = out.length >= 2 && isMark(out[out.length - 2]!) ? out[out.length - 2] : undefined;
      out[out.length - 1] = defined({ type: "eyebrow", text: [when, block.text].filter(Boolean).join(" · "), image: mark?.image, role: mark?.role });
      if (mark) out.splice(out.length - 2, 1);
    } else if (block.type === "eyebrow" && last && isMark(last)) {
      out[out.length - 1] = defined({ type: "eyebrow", text: block.text, image: last.image, role: last.role });
    } else {
      out.push(block);
    }
  }
  return out.slice(0, 8);
}

export interface FaceAside {
  head: FaceBlock[];
  number: FaceBlock;
  beside: FaceBlock[];
  below: FaceBlock[];
}

/**
 * 宽卡的主体是窄的一块（一个大字、前后对比、条码）：主体上面的照常排，主体后面的几行短字挪到主体右边，
 * 不让一行短字各占一整行、右边空一半。长标题放回大字上面，事实行和出处放到下面占一整行。主体后面没有字、或者还有别的图表，就不拆。
 */
export function faceAside(face: FaceLayout, blocks: FaceBlock[], hasPicture: boolean): FaceAside | undefined {
  if (!isWide(face) || hasPicture) return undefined;
  const at = blocks.findIndex((block) => COMPACT_BLOCKS.includes(block.type) && block.face !== "serif");
  if (at < 0) return undefined;
  const head = blocks.slice(0, at);
  const rest = blocks.slice(at + 1);
  if (rest.length === 0) return undefined;
  if (!head.every((block) => ["eyebrow", "when", "image", "title", "body"].includes(block.type))) return undefined;
  if (!rest.every((block) => ["title", "body", "act", "facts", "source", "object"].includes(block.type))) return undefined;
  const longTitle = (block: FaceBlock) => block.type === "title" && Array.from(block.text ?? "").length > 8;
  const beside = rest.filter((block) => block.type !== "object" && block.type !== "facts" && block.type !== "source" && !longTitle(block));
  if (beside.length === 0) return undefined;
  return { head: [...head, ...rest.filter(longTitle)], number: blocks[at]!, beside, below: rest.filter((block) => block.type === "facts" || block.type === "source") };
}

/** 宽卡只有一件物件撑着：物件放在字的右边，不单占一行把卡撑高。 */
export function objectBeside(face: FaceLayout, blocks: FaceBlock[], hasPicture: boolean): string | undefined {
  if (!isWide(face) || hasPicture) return undefined;
  const object = blocks.find((block) => block.type === "object")?.text;
  if (!object) return undefined;
  const allowed = ["eyebrow", "when", "image", "title", "body", "act", "facts", "source", "object", "display"];
  return blocks.every((block) => allowed.includes(block.type)) ? object : undefined;
}

/** 卡面没放下的：卡上的说明、截短了的标题（整句接在最前面），加上全部内容块。 */
export function beyondFace(title: string, detail: string | undefined, blocks: Block[], face: FaceLayout, extra: Block[] = []): Block[] {
  const shown = new Set(face.blocks.map((block) => block.text).filter((text): text is string => !!text));
  const out: Block[] = [...blocks];
  if (detail && !shown.has(detail)) out.unshift({ type: "text", text: detail });
  if (!shown.has(title)) out.unshift({ type: "text", text: title });
  return [...out, ...extra];
}

/** 一期里的一样东西：横卡一张一行，方块卡两两并排，同一摞横着翻，简讯收在最后一张列表里。 */
export type FaceUnit<T> = { kind: "wide"; entry: T } | { kind: "pair"; left: T; right: T } | { kind: "stack"; entries: T[] } | { kind: "briefs"; entries: T[] };

/**
 * 一期摆成几样东西（后端 balanceEdition 定好的，这里照着摆，iPhone EditionCollage.units）：方块卡和前面最近一张落单的方块配对，
 * 这一对排在头一张原来的位置，配不上的撑成一行；同一摞摆在头一张的位置。
 */
export function faceUnits<T>(entries: T[], faceOf: (entry: T) => FaceLayout): FaceUnit<T>[] {
  const units: FaceUnit<T>[] = [];
  const stacked = new Set<string>();
  const briefs: T[] = [];
  let open: number | undefined;
  for (const entry of entries) {
    const face = faceOf(entry);
    if (face.size === "brief") {
      briefs.push(entry);
    } else if (face.stack) {
      if (stacked.has(face.stack)) continue;
      stacked.add(face.stack);
      const members = entries.filter((other) => faceOf(other).stack === face.stack);
      units.push(members.length > 1 ? { kind: "stack", entries: members } : { kind: "wide", entry });
    } else if (isWide(face)) {
      units.push({ kind: "wide", entry });
    } else {
      const first = open !== undefined ? units[open] : undefined;
      if (open !== undefined && first?.kind === "wide") {
        units[open] = { kind: "pair", left: first.entry, right: entry };
        open = undefined;
      } else {
        open = units.length;
        units.push({ kind: "wide", entry });
      }
    }
  }
  if (briefs.length > 0) units.push({ kind: "briefs", entries: briefs });
  return units;
}

/** 这件事落在什么时候（iPhone ComposedCard.when）：今天、明天、昨天按一天里早中晚说，一周内说星期几，再远说几月几号。 */
export type WhenPart = "morning" | "afternoon" | "evening";
export type FaceWhen =
  | { kind: "today" | "tomorrow" | "yesterday"; part: WhenPart }
  | { kind: "weekday"; date: Date }
  | { kind: "date"; date: Date };

export function faceWhen(date: Date, now: Date): FaceWhen {
  const hour = date.getHours();
  const part: WhenPart = hour < 11 ? "morning" : hour < 18 ? "afternoon" : "evening";
  const day = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((day(date) - day(now)) / 86_400_000);
  if (days === 0) return { kind: "today", part };
  if (days === 1) return { kind: "tomorrow", part };
  if (days === -1) return { kind: "yesterday", part };
  if (days > 1 && days < 7) return { kind: "weekday", date };
  return { kind: "date", date };
}

/** 一串大字拆成数字和夹在中间的中日韩单位（5小时16分）：单位排小。 */
export function numeralRuns(text: string): { text: string; unit: boolean }[] {
  const runs: { text: string; unit: boolean }[] = [];
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    const han = (code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3040 && code <= 0x30ff) || (code >= 0xac00 && code <= 0xd7af);
    const last = runs[runs.length - 1];
    if (last && last.unit === han) last.text += char;
    else runs.push({ text: char, unit: han });
  }
  return runs.map((run) => (run.unit ? { ...run, text: run.text.trim() } : run));
}

/** 天气图标按「晴、雨、雪……」认，认不出就不画。 */
export type WeatherIcon = "storm" | "snow" | "rain" | "fog" | "wind" | "partly" | "cloud" | "sun";

export function weatherIcon(note: string | undefined): WeatherIcon | undefined {
  if (!note) return undefined;
  if (note.includes("雷")) return "storm";
  if (note.includes("雪")) return "snow";
  if (note.includes("雨")) return "rain";
  if (note.includes("雾") || note.includes("霾")) return "fog";
  if (note.includes("风")) return "wind";
  if (note.includes("阴") || note.includes("云")) return note.includes("多云") ? "partly" : "cloud";
  if (note.includes("晴")) return "sun";
  return undefined;
}
