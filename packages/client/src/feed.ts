import type { CardBody, FeedBody, FeedItem } from "@sofy/protocol";

/** 他刚发出去的一张照片在本机的样子。 */
export interface LocalPhoto {
  /** 预览地址（blob: 或 data:）。 */
  url: string;
  width: number;
  height: number;
}

/** 对话流里的一条：服务端的条目原样，加上本机才有的东西。 */
export interface Entry extends FeedItem {
  /** 他刚发出去的照片：服务端回显以前就这样显示，回显以后照样用它，不再下一遍。 */
  localPhotos?: LocalPhoto[];
}

/** 一行查资料的小字。 */
export interface Step {
  symbol: string;
  text: string;
}

/** 界面上排的一行：一条条目，或者 Sofy 这一轮查资料的几行小字并成的一条。 */
export type Row =
  | { kind: "entry"; key: string; entry: Entry }
  | { kind: "steps"; key: string; steps: Step[] }
  /** 同一轮连着出的几张卡（CardBody.group 一样、挨着），排成能左右滑的一组（照 iPhone CardGroupRow）。 */
  | { kind: "cards"; key: string; entries: Entry[] };

export type Speaker = "sofy" | "host" | "user";

/** 只算过程、不算结果的小字：查了什么、看了哪页。设了提醒、记住了这类是办成的事，照样一行露出来。 */
export const PROCESS_SYMBOLS: ReadonlySet<string> = new Set(["magnifyingglass", "doc.text"]);

export function isProcessNote(body: FeedBody): boolean {
  return body.type === "note" && PROCESS_SYMBOLS.has(body.symbol);
}

/** 谁说的：同一个人连着说靠得近，换人说话空开。时间、场景、旅程、拍一拍不属于谁。 */
export function speakerOf(row: Row): Speaker | null {
  if (row.kind === "steps" || row.kind === "cards") return "sofy";
  switch (row.entry.body.type) {
    case "user":
      return "user";
    case "host":
      return "host";
    case "timestamp":
    case "scene":
    case "journey":
    case "nudge":
      return null;
    default:
      return "sofy";
  }
}

/** Sofy 这条还没出字（正在生成、只有空段落）。 */
export function isBlankSofy(body: FeedBody): boolean {
  return body.type === "sofy" && body.blocks.every((block) => block.type === "paragraph" && block.text === "");
}

/**
 * 第一版的日程、计划、整理（以后不再产生，老对话里还有）当成卡显示，和 iPhone 一样。
 */
export function legacyCard(body: FeedBody, labels: { addToCalendar: string; whenAt: (when: string, location: string) => string; labeled: (label: string, text: string) => string }): CardBody | null {
  switch (body.type) {
    case "event": {
      const detail = body.when && body.location ? labels.whenAt(body.when, body.location) : (body.when || body.location || "");
      const end = Date.parse(body.end);
      return {
        type: "card",
        title: body.title,
        detail,
        sticker: { kind: "calendar", date: isoDay(body.start, body.timezone) },
        blocks: body.notes ? [{ type: "text", text: body.notes }] : [],
        actions: [{ id: "a1", title: labels.addToCalendar, style: "primary", do: "calendar" }],
        shelf: "now",
        at: body.start,
        keepUntil: new Date(body.allDay ? end + 86_400_000 : end).toISOString(),
        event: { title: body.title, start: body.start, end: body.end, allDay: body.allDay, timezone: body.timezone, added: body.added, ...(body.location ? { location: body.location } : {}), ...(body.notes ? { notes: body.notes } : {}) },
      };
    }
    case "plan":
      return {
        type: "card",
        title: body.title,
        ...(body.goal ? { detail: body.goal } : {}),
        sticker: body.sticker ?? { kind: "checklist", done: 0, total: body.steps.length },
        blocks: [{ type: "steps", items: body.steps.map((step) => ({ text: step.text, ...(step.when ? { detail: step.when } : {}) })) }],
        shelf: "now",
        rank: 2,
      };
    case "notes": {
      const labeled = body.points.length <= 5 && body.points.every((point) => [...(point.label ?? "123456789")].length <= 4);
      return {
        type: "card",
        title: body.title,
        ...(body.summary ? { detail: body.summary } : {}),
        ...(body.sticker ? { sticker: body.sticker } : {}),
        blocks: [
          labeled
            ? { type: "facts", rows: body.points.map((point) => ({ label: point.label ?? "", value: point.text })) }
            : { type: "list", items: body.points.map((point) => ({ text: point.label ? labels.labeled(point.label, point.text) : point.text })) },
        ],
        shelf: "tools",
      };
    }
    default:
      return null;
  }
}

/** 日程那天（他所在的时区），YYYY-MM-DD。 */
function isoDay(instant: string, timezone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(instant));
  } catch {
    return instant.slice(0, 10);
  }
}

/**
 * 首页对话显示哪些（照 iPhone 的 visible）：回答过的选项（点过，或者之后他另外说了话）收起，只留他说的那句；
 * 正在生成、还没出字的气泡先不显示，末尾的正在输入就够了；Sofy 在后台自己写的卡只在主控台。
 * 连着的几行查资料小字并成一条，挪到这一轮 Sofy 那句话的上面：先查，后答。
 */
export function visibleRows(entries: readonly Entry[], answered: ReadonlySet<string>): Row[] {
  let lastUser = -1;
  entries.forEach((entry, index) => {
    if (entry.body.type === "user") lastUser = index;
  });
  const rows: Row[] = [];
  entries.forEach((entry, index) => {
    const body = entry.body;
    if (body.type === "choices" && (index < lastUser || answered.has(entry.id))) return;
    if (body.type === "host" && body.text === "") return;
    if (isBlankSofy(body)) return;
    if (body.type === "card" && body.hubOnly) return;
    if (body.type === "note" && PROCESS_SYMBOLS.has(body.symbol)) {
      const step = { symbol: body.symbol, text: body.text };
      // 接到这一轮已有的那一组上：紧挨着，或者中间只隔着她这一句话。
      for (const offset of [1, 2]) {
        const group = rows[rows.length - offset];
        if (group?.kind !== "steps") continue;
        const between = rows[rows.length - offset + 1];
        if (offset === 1 || (between?.kind === "entry" && between.entry.body.type === "sofy")) {
          rows[rows.length - offset] = { ...group, steps: [...group.steps, step] };
          return;
        }
      }
      const group: Row = { kind: "steps", key: entry.id, steps: [step] };
      const last = rows[rows.length - 1];
      if (last?.kind === "entry" && last.entry.body.type === "sofy") rows.splice(rows.length - 1, 0, group);
      else rows.push(group);
      return;
    }
    if (body.type === "card" && body.group) {
      const last = rows[rows.length - 1];
      if (last?.kind === "entry" && last.entry.body.type === "card" && last.entry.body.group === body.group) {
        rows[rows.length - 1] = { kind: "cards", key: last.key, entries: [last.entry, entry] };
        return;
      }
      if (last?.kind === "cards" && last.entries[0]?.body.type === "card" && last.entries[0].body.group === body.group) {
        rows[rows.length - 1] = { ...last, entries: [...last.entries, entry] };
        return;
      }
    }
    rows.push({ kind: "entry", key: entry.id, entry });
  });
  return rows;
}

/** 对话流的间距分三档（照 iPhone）：同一个人连着说 3；气泡和它带出来的卡片、选项 8；换人说话 24。返回的是在 3 之外再加的。 */
export function rowGap(rows: readonly Row[], index: number): number {
  if (index <= 0) return 0;
  const row = rows[index]!;
  const speaker = speakerOf(row);
  if (speaker) {
    for (let before = index - 1; before >= 0; before--) {
      const previous = speakerOf(rows[before]!);
      if (!previous) continue;
      if (previous !== speaker) return 21;
      break;
    }
  }
  if (row.kind === "cards") return 5;
  if (row.kind === "entry") {
    switch (row.entry.body.type) {
      case "choices":
      case "card":
      case "draft":
      case "document":
      case "invite":
        return 5;
    }
  }
  return 0;
}

/** 举报时带上的上下文：那条和它前面几句（他说的和 Sofy 说的），最多六句。 */
export function reportContext(entries: readonly Entry[], itemId: string, plain: (entry: Entry) => string): { from: "user" | "sofy"; text: string }[] {
  const end = entries.findIndex((entry) => entry.id === itemId);
  const before = entries.slice(0, end < 0 ? entries.length : end + 1);
  return before
    .filter((entry) => entry.body.type === "user" || entry.body.type === "sofy")
    .slice(-6)
    .map((entry) => ({ from: entry.body.type === "user" ? "user" : "sofy", text: plain(entry) }));
}
