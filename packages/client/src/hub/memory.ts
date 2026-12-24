/**
 * 主控台「记忆」一页的数据（照 iPhone MemoryViews.swift、LearnedViews.swift、HomeModel 里改记忆那几个函数）：
 * 记忆按类分好，搜索，改一条、删一条时先在本地改掉（界面马上有反应，服务端回来的那份再整份盖上）。
 * 只管数据，不管字：类名、「今天说的」这类话在网页那边按语言写。
 */
import type { EditLearnedMessage, EditMemoryMessage, LearnedMessage, MemoriesMessage, MemorySectionId, MemoryView } from "@sofy/protocol";
import { daysBetween } from "./digest.ts";

/** 后端给的顺序：你这个人、工作和学习、生活和健康、喜欢的东西、身边的人。 */
export const MEMORY_SECTIONS: readonly MemorySectionId[] = ["about", "work", "life", "interests", "people"];

/** 一类记忆：Sofy 写的那段话（还没写好时没有），和这一类的条目（新的在前）。 */
export interface MemorySection {
  id: MemorySectionId;
  summary?: string;
  items: MemoryView[];
}

/** 按类分好，空的类不要。没分过类的（旧后端）放进「你这个人」。 */
export function groupMemories(message: Pick<MemoriesMessage, "items" | "sections">): MemorySection[] {
  const sorted = [...message.items].sort((a, b) => time(b.observedAt) - time(a.observedAt));
  return MEMORY_SECTIONS.flatMap((id) => {
    const items = sorted.filter((item) => (item.section && MEMORY_SECTIONS.includes(item.section) ? item.section : "about") === id);
    if (items.length === 0) return [];
    const summary = message.sections?.find((section) => section.id === id)?.summary;
    return [summary ? { id, summary, items } : { id, items }];
  });
}

/** 搜条目：不分大小写，前后的空格不算。没有字时返回 undefined（不在搜）。 */
export function searchMemories(items: readonly MemoryView[], query: string): MemoryView[] | undefined {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return undefined;
  return items.filter((item) => item.text.toLocaleLowerCase().includes(needle));
}

/** 一条是哪天说的：今天、昨天，还是更早（更早的写日期）。 */
export function saidWhen(observedAt: string, now: Date): "today" | "yesterday" | "earlier" {
  const days = daysBetween(new Date(observedAt), now);
  return days === 0 ? "today" : days === 1 ? "yesterday" : "earlier";
}

/** 改说法、删掉：改过的说法最多 200 字，和后端一样。 */
export type MemoryEdit = { action: "rewrite"; text: string } | { action: "remove" };

/** 改一条记忆要发的话；说法没变、空的不发（返回 undefined）。 */
export function memoryEditMessage(item: MemoryView, edit: MemoryEdit): EditMemoryMessage | undefined {
  if (edit.action === "remove") return { type: "edit_memory", id: item.id, action: "remove" };
  const text = edit.text.trim().slice(0, 200);
  if (!text || text === item.text) return undefined;
  return { type: "edit_memory", id: item.id, action: "rewrite", text };
}

/** 先在本地改掉：改的换上新说法，删的拿掉。 */
export function applyMemoryEdit(message: MemoriesMessage | undefined, edit: EditMemoryMessage): MemoriesMessage | undefined {
  if (!message) return message;
  const items =
    edit.action === "remove"
      ? message.items.filter((item) => item.id !== edit.id)
      : message.items.map((item) => (item.id === edit.id && edit.text ? { ...item, text: edit.text } : item));
  return { ...message, items };
}

/** 改一条学到的东西要发的话；说法没变、空的不发。 */
export function learnedEditMessage(id: string, current: string, edit: { action: "rewrite"; text: string } | { action: "confirm" | "remove" }): EditLearnedMessage | undefined {
  if (edit.action !== "rewrite") return { type: "edit_learned", id, action: edit.action };
  const text = edit.text.trim().slice(0, 200);
  if (!text || text === current) return undefined;
  return { type: "edit_learned", id, action: "rewrite", text };
}

/** 先在本地改掉：改的换上新说法，认下的变成他说的，删的拿掉。 */
export function applyLearnedEdit(message: LearnedMessage | undefined, edit: EditLearnedMessage): LearnedMessage | undefined {
  if (!message) return message;
  if (edit.action === "remove") return { ...message, items: message.items.filter((item) => item.id !== edit.id) };
  return {
    ...message,
    items: message.items.map((item) => {
      if (item.id !== edit.id) return item;
      if (edit.action === "confirm") return { ...item, source: "said" as const };
      return edit.text ? { ...item, text: edit.text } : item;
    }),
  };
}

function time(iso: string | undefined): number {
  const value = iso ? Date.parse(iso) : Number.NaN;
  return Number.isNaN(value) ? Number.NEGATIVE_INFINITY : value;
}
