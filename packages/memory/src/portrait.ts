import type { Memory } from "./memory.ts";
import { json, parseNumberArray } from "./sql.ts";
import { estimateTokens } from "./text.ts";
import { formatLocal, localDay } from "./time.ts";
import type { MemoryItem, Person } from "./types.ts";

/**
 * 画像每段的 token 预算。超出的按钉住、重要度、新近度截断，截掉的仍能被检索到。
 * 总共约 1,800 token，在一个会话内冻结，吃前缀缓存。
 */
export const PORTRAIT_BUDGET = {
  about: 600,
  situations: 500,
  people: 400,
  sofy: 300,
} as const;

export interface Portrait {
  text: string;
  itemIds: number[];
}

export interface Snapshot extends Portrait {
  id: number;
  createdAt: string;
}

function rank(item: MemoryItem, now: Date): number {
  const ageDays = (now.getTime() - (Date.parse(item.updatedAt) || 0)) / 86_400_000;
  return (item.pinned ? 100 : 0) + item.importance * 2 - Math.min(ageDays / 30, 6);
}

/** 按预算挑行，保持原有顺序。 */
function fit(lines: { line: string; ids: number[]; score: number }[], budget: number): { lines: string[]; ids: number[] } {
  const chosen = new Set<number>();
  let used = 0;
  [...lines.keys()]
    .sort((a, b) => (lines[b]?.score ?? 0) - (lines[a]?.score ?? 0))
    .forEach((index) => {
      const entry = lines[index];
      if (!entry) return;
      const cost = estimateTokens(entry.line) + 1;
      if (used + cost > budget) return;
      used += cost;
      chosen.add(index);
    });
  const picked = lines.filter((_, index) => chosen.has(index));
  return { lines: picked.map((entry) => entry.line), ids: picked.flatMap((entry) => entry.ids) };
}

function day(iso: string | null, timezone: string): string {
  return iso ? localDay(new Date(iso), timezone) : "";
}

function when(item: MemoryItem, timezone: string): string {
  if (!item.validFrom) return "";
  const local = formatLocal(new Date(item.validFrom), timezone);
  return local.endsWith("T00:00") ? local.slice(0, 10) : local.replace("T", " ");
}

function itemLine(item: MemoryItem, timezone: string): string {
  const stamp = when(item, timezone);
  const flags = [item.pinned ? "钉住" : "", item.sensitivity === "sensitive" ? "敏感" : ""].filter(Boolean).join("，");
  return `- [${item.id}] ${item.text}${stamp ? `（${stamp}）` : ""}${flags ? `〔${flags}〕` : ""}`;
}

/**
 * 把活跃条目渲染成画像，四段：关于他、近况、身边的人、Sofy 和他。
 * 方括号里是 id，模型 forget 时用。给模型看，不直接给用户看（用户看的是客户端按结构渲染的页面）。
 */
export function renderPortrait(memory: Memory, now: Date, timezone: string): Portrait {
  const active = memory.items.list({ statuses: ["active"] }).filter((item) => item.origin !== "world" && item.origin !== "system");
  const own = active.filter((item) => item.subjectId === null);

  // 关于他：偏好在前（写成指令），然后是事实。
  const about = fit(
    own
      .filter((item) => item.kind === "preference" || item.kind === "fact")
      .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "preference" ? -1 : 1))
      .map((item) => ({ line: itemLine(item, timezone), ids: [item.id], score: rank(item, now) + (item.kind === "preference" ? 3 : 0) })),
    PORTRAIT_BUDGET.about,
  );

  // 近况：没结束的故事线，每条带最近两条进展。
  const situations = fit(
    own
      .filter((item) => item.kind === "situation" && (!item.validTo || Date.parse(item.validTo) > now.getTime()))
      .map((situation) => {
        const events = memory.items.bySituation(situation.id).filter((event) => event.origin !== "world").slice(-2);
        const progress = events.map((event) => `  · [${event.id}] ${event.text}${when(event, timezone) ? `（${when(event, timezone)}）` : ""}`);
        return {
          line: [itemLine(situation, timezone), ...progress].join("\n"),
          ids: [situation.id, ...events.map((event) => event.id)],
          score: rank(situation, now) + 2,
        };
      }),
    PORTRAIT_BUDGET.situations,
  );

  // 身边的人：名字、关系、一句相关的现况。
  const people = fit(
    memory.people.list().map((person: Person) => {
      const about = active.filter((item) => item.subjectId === person.id).sort((a, b) => rank(b, now) - rank(a, now));
      const head = `- ${person.name}${person.relation ? `（${person.relation}）` : ""}`;
      const facts = about.slice(0, 2).map((item) => `[${item.id}] ${item.text}`);
      return {
        line: facts.length > 0 ? `${head}：${facts.join("；")}` : head,
        ids: about.slice(0, 2).map((item) => item.id),
        score: about.reduce((sum, item) => sum + item.importance, 0),
      };
    }),
    PORTRAIT_BUDGET.people,
  );

  // Sofy 和他：没兑现的承诺、共同的经历。
  const sofy = fit(
    own
      .filter((item) => (item.kind === "commitment" && !item.validTo) || item.kind === "sofy_self")
      .map((item) => ({ line: itemLine(item, timezone), ids: [item.id], score: rank(item, now) + (item.kind === "commitment" ? 3 : 0) })),
    PORTRAIT_BUDGET.sofy,
  );

  const sections: string[] = [];
  if (about.lines.length > 0) sections.push(`关于他（偏好是指令，要照做）：\n${about.lines.join("\n")}`);
  if (situations.lines.length > 0) sections.push(`他的近况（正在进行的事）：\n${situations.lines.join("\n")}`);
  if (people.lines.length > 0) sections.push(`他身边的人：\n${people.lines.join("\n")}`);
  if (sofy.lines.length > 0) sections.push(`你和他（你答应过的事、一起经历过的事）：\n${sofy.lines.join("\n")}`);
  const text = sections.length > 0 ? `你记得的关于他的事（方括号里是 id）：\n\n${sections.join("\n\n")}` : "你还不太了解他。";
  return { text, itemIds: [...about.ids, ...situations.ids, ...people.ids, ...sofy.ids] };
}

/**
 * 冻结一份画像，保住前缀缓存（Hermes 的做法）。什么时候换见 context.ts 的 snapshotFor：一天一次，他亲手改了、删了马上换。
 * 中途新记的走工具结果和动态段，第二天再进快照。
 */
export function takeSnapshot(memory: Memory, now: Date, timezone: string): Snapshot {
  const portrait = renderPortrait(memory, now, timezone);
  const [row] = memory.sql<{ id: number }>`INSERT INTO memory_snapshot (created_at, text, item_ids)
    VALUES (${now.toISOString()}, ${portrait.text}, ${json(portrait.itemIds)}) RETURNING id`;
  if (!row) throw new Error("写入画像快照失败");
  memory.sql`DELETE FROM memory_snapshot WHERE id < ${row.id - 20}`;
  return { ...portrait, id: row.id, createdAt: now.toISOString() };
}

export function currentSnapshot(memory: Memory): Snapshot | null {
  const [row] = memory.sql<{ id: number; created_at: string; text: string; item_ids: string }>`SELECT * FROM memory_snapshot
    ORDER BY id DESC LIMIT 1`;
  return row ? { id: row.id, createdAt: row.created_at, text: row.text, itemIds: parseNumberArray(row.item_ids) } : null;
}

/** 最近几段对话的标题和摘要，接在原文前面。startedBefore：只要在这条序号之前开始的段（原文从它开始）。 */
export function renderRecentSegments(memory: Memory, count: number, timezone: string, startedBefore?: number): string {
  const segments = memory.segments.recent(count, startedBefore);
  if (segments.length === 0) return "";
  const lines = segments.map((segment) => {
    const date = day(segment.startedAt, timezone);
    if (segment.noMemory) return `- ${date} （他让你别记这段）`;
    return `- ${date} ${segment.title}${segment.summary ? `：${segment.summary}` : ""}`;
  });
  return `之前几段对话：\n${lines.join("\n")}`;
}
