/**
 * 卡片点开的唯一一处判断（apps/apple/Sofy/Cards/CardTap.swift 的 CardDetail）。
 * 先算卡面之外还有什么，再定点了以后做什么：什么都没有就是静态卡，不能点、没有按下去的样子；
 * 有多的就把多的接着露出来，不把卡面再排一遍；只有一件明显的事，点卡就是做那件事。
 */
import { cardAnatomy } from "./anatomy.ts";
import { isEventCard, isStreakLabel } from "./event.ts";
import type { Action, Block, Card, Fact } from "./model.ts";
import { charCount } from "./model.ts";

/** 卡在屏幕上露了多少：整张折起来的卡，或者只露名字和一行灰字（主控台的行、方块）。 */
export type Face = "card" | "summary";

export type Tap = { kind: "none" } | { kind: "more" } | { kind: "perform"; action: Action };

/** 日程点开后那两条事实的标签（界面层从字表里取好交进来）。 */
export interface FoldLabels {
  location: string;
  notes: string;
}

/** 卡面上一段话放四行，大约 80 个字。 */
export const FOLDED_TEXT_LENGTH = 80;
/** 353 宽的卡里，事实的值那一栏一行大约 16 个字，放两行。 */
const FOLDED_FACT_LENGTH = 32;
/** 原话放三行，大约 60 个字。 */
const FOLDED_QUOTE_LENGTH = 60;
/** 目标的「现在」「卡在」放两行，大约 40 个字。 */
const FOLDED_GOAL_NOTE_LENGTH = 40;
/** 行和方块上的灰字只有一行，大约 20 个字。 */
const SUMMARY_DETAIL_LENGTH = 20;

/** 上面这些字数按 iPhone 上 353 宽的卡定（字离卡边 20，一行 313 宽）。 */
const PHONE_TEXT_WIDTH = 313;

/**
 * 卡比手机上宽时（网页的对话流最宽 700），同样几行能放下的字按宽度放大，不然一段三行就写完的话底下还挂着「展开」。
 * 不比手机上窄：窄屏照 iPhone 的字数。
 */
export function foldScale(cardWidth: number): number {
  return Math.max(1, (cardWidth - 40) / PHONE_TEXT_WIDTH);
}

/** 一段话在卡面上放不放得下（四行）。 */
export function textFolds(text: string, scale = 1): boolean {
  return charCount(text) > FOLDED_TEXT_LENGTH * scale;
}

const STRUCTURE: FoldLabels = { location: "", notes: "" };

/** 卡面上截掉了什么。scale 见 foldScale。 */
function isClipped(block: Block, scale: number): boolean {
  switch (block.type) {
    case "text":
      return textFolds(block.text, scale);
    case "rows":
      return block.rows.length > 4;
    case "list":
      return block.items.length > 4;
    case "steps":
      return block.items.filter((step) => !step.done).length > 3 || block.items.some((step) => step.done);
    case "facts":
      return block.rows.length > 5 || block.rows.some((fact) => charCount(fact.value) > FOLDED_FACT_LENGTH * scale);
    case "books":
      return block.items.length > 3;
    case "quote":
      return charCount(block.text) > FOLDED_QUOTE_LENGTH * scale;
    case "goal":
      return [block.goal.level, block.goal.sticking].some((note) => charCount(note ?? "") > FOLDED_GOAL_NOTE_LENGTH * scale);
    case "figure":
      return false;
  }
}

/** 「连续 6 天」那条事实：事卡上已经画成了滚动的数字，卡面之外不再算它。 */
export function isStreakBlock(block: Block): boolean {
  return block.type === "facts" && block.rows.every((fact) => isStreakLabel(fact.label));
}

/** 日程的地点和备注：卡面不画，点开才有。 */
export function eventNotes(card: Card, labels: FoldLabels): Block[] {
  const event = card.event;
  if (!event) return [];
  const facts: Fact[] = [];
  if (event.location) facts.push({ label: labels.location, value: event.location });
  // 日历备注常常就是卡的说明原话（写日程时一起抄进去的）：说明已经在，就不再写一遍。
  const said = [card.detail, ...card.blocks.map((block) => (block.type === "text" ? block.text : undefined))].filter((text): text is string => !!text).map((text) => text.trim());
  if (event.notes && !said.includes(event.notes.trim())) facts.push({ label: labels.notes, value: event.notes });
  return facts.length ? [{ type: "facts", rows: facts }] : [];
}

/** 卡面之外的块：整张卡时是被折掉、截掉、没画出来的那部分；只露名字时是整张卡的内容。scale 见 foldScale。 */
export function extraBlocks(card: Card, face: Face = "card", labels: FoldLabels = STRUCTURE, scale = 1): Block[] {
  if (face === "summary") {
    const blocks = [...card.blocks];
    if (card.detail !== undefined && charCount(card.detail) > SUMMARY_DETAIL_LENGTH) blocks.unshift({ type: "text", text: card.detail });
    return [...blocks, ...eventNotes(card, labels)];
  }
  if (isEventCard(card)) {
    // 事卡只画时间、标题、一周、连续天数和按钮，别的块、地点、备注都不在卡面上。
    return [...card.blocks.filter((block) => !isStreakBlock(block)), ...eventNotes(card, labels)];
  }
  const anatomy = cardAnatomy(card);
  const blocks: Block[] = [];
  if (anatomy.chart?.kind === "flow" && anatomy.chart.steps.length > 4) {
    const source = card.blocks.find((block) => block.type === "steps");
    if (source) blocks.push(source);
  }
  anatomy.textBlocks.forEach((block, index) => {
    if (index >= 3 || isClipped(block, scale)) blocks.push(block);
  });
  return blocks;
}

export function hasMore(card: Card, face: Face = "card", scale = 1): boolean {
  if (face === "summary" && card.actions.length > 0) return true;
  return extraBlocks(card, face, STRUCTURE, scale).length > 0;
}

export function tapOf(card: Card, face: Face = "card", scale = 1): Tap {
  // 点开有一篇详情（外面的事、替他挑、留着看的），卡面放下了也能点。
  if (card.report || hasMore(card, face, scale)) return { kind: "more" };
  // 卡上什么多的都没有，只有一个「去那儿」的按钮：整张卡就是那个入口。回话、加日历、复制照旧只在按钮上。
  const only = card.actions.length === 1 ? card.actions[0] : undefined;
  if (only && (only.verb === "open" || only.verb === "world")) return { kind: "perform", action: only };
  return { kind: "none" };
}

/** 这张卡能不能点：能点的才给按下去的样子、箭头；不能点的什么都不给。 */
export function isInteractive(card: Card, face: Face = "card"): boolean {
  return tapOf(card, face).kind !== "none";
}

/** 卡面上已经有一行「还有 N 件」「展开」告诉他还有东西；没有的话，卡底下要补一行。 */
export function showsFoldHint(card: Card, scale = 1): boolean {
  const anatomy = cardAnatomy(card);
  if (anatomy.chart?.kind === "flow" && anatomy.chart.steps.length > 4) return true;
  return anatomy.textBlocks.slice(0, 3).some((block) => {
    switch (block.type) {
      case "text":
        return textFolds(block.text, scale);
      case "rows":
        return block.rows.length > 4;
      case "list":
        return block.items.length > 4;
      case "steps":
        return block.items.filter((step) => !step.done).length > 3;
      case "books":
        return block.items.length > 3;
      default:
        return false;
    }
  });
}

/** 收着时那一行要说的几样东西（「地点」「3 件安排」「说明」），界面层按语言连成一句。 */
export type HintPart = { kind: "location" } | { kind: "rows"; count: number } | { kind: "list"; count: number } | { kind: "steps"; count: number } | { kind: "text" };

export function continuationParts(blocks: Block[], locationLabel: string): HintPart[] {
  const parts: HintPart[] = [];
  for (const block of blocks) {
    switch (block.type) {
      case "facts":
        if (block.rows.some((fact) => fact.label === locationLabel)) parts.push({ kind: "location" });
        break;
      case "rows":
        parts.push({ kind: "rows", count: block.rows.length });
        break;
      case "list":
        parts.push({ kind: "list", count: block.items.length });
        break;
      case "steps":
        parts.push({ kind: "steps", count: block.items.length });
        break;
      case "text":
        parts.push({ kind: "text" });
        break;
    }
  }
  return parts;
}
