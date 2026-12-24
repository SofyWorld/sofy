import { arr, bool, highlight, int, list, nums, num, obj, str, strs, text, type JsonObject } from "./json.ts";
import { moreForm, type MoreBody } from "./forms-more.ts";

/**
 * 卡片样子（照 iPhone SofyCore 的 CardForm 和 CardFormEnvelope）：
 * 后端排卡面时挑一种样子、填好数据（compose.layout 里的样子信封：form、background、title、label、corner、data），
 * 网页按样子画。字段缺了、类型不对、这种样子网页还没做，都当没有信封，卡退回兜底画法。纯函数，测试直接喂 forms.json 的例子。
 */

export type NumberFormat = "integer" | "1dp" | "money" | "percent";
export type Trend = "up" | "down" | "flat";

export interface Column {
  label: string;
  value: number;
  trend?: Trend;
  detail?: string;
}

/** 卡里交给别的 App 或系统的那一下：提醒、打开、导航。 */
export interface Handoff {
  kind: "remind" | "open" | "navigate";
  at?: Date;
  url?: string;
  place?: { lat: number; lng: number; name?: string };
  doneLabel?: string;
}

export type FormBody =
  | { kind: "spark"; series: number[]; unit: string; startMinute: number; stepMinutes: number }
  | { kind: "ring"; done: number; total: number; itemName: string }
  | { kind: "progress"; current: number; target: number; format: NumberFormat; unit?: string; remainingLead: string; remainingText: string; paceText: string }
  | { kind: "columns"; items: Column[]; format: NumberFormat; highlight?: number }
  | { kind: "bars"; items: Column[]; format: NumberFormat; signed?: { positive: string; negative: string } }
  | { kind: "ranking"; items: { icon?: string; label?: string; value: number; valueText: string; detail: string }[]; highlight: number }
  | { kind: "checkin"; streak: number; history: boolean[]; doneToday: boolean; pendingLabel: string; doneLabel: string }
  | { kind: "headline"; text: string; handoff?: Handoff }
  | { kind: "figure"; figure: "score" | "time" | "code"; subline?: string; breakdown: Column[]; handoff?: Handoff }
  | { kind: "word"; word: string; phonetic?: string; meaning: string; audio?: string }
  | { kind: "quote"; text: string; source: string; sourceNote?: string }
  | { kind: "coupon"; code: string; expiresAt: Date; codeNote?: string }
  | { kind: "points"; items: { text: string; detail?: string }[]; highlight?: number }
  | { kind: "pairs"; rows: { key: string; value: string }[]; handoff?: Handoff }
  | { kind: "todo"; items: { text: string; tag?: string; tagRed: boolean; done: boolean }[]; unit?: string }
  | { kind: "steps"; steps: string[]; current: number; handoff?: Handoff }
  | { kind: "timeline"; events: { time: string; text: string; state: "past" | "now" | "next"; detail?: string }[] }
  | { kind: "month"; year: number; month: number; marks: { day: number; note: string; red: boolean }[]; today?: number }
  | { kind: "photo"; image: string }
  | { kind: "cutout"; image?: string }
  | { kind: "clip"; url: string; poster: string; duration: number; page?: string }
  | { kind: "episode"; url: string; duration: number; position: number; waveform: number[]; preview: boolean; openUrl?: string }
  | { kind: "entry"; cover: string; name: string; score?: number; meta: string; oneLine: string; synopsis?: string }
  | MoreBody;

export interface CardForm {
  /** 样子库编号，比如 "1.1.1"。 */
  id: string;
  body: FormBody;
  /** 信封里右下角按钮上的字；没有用这种样子的默认字。 */
  buttonText?: string;
}

/** 能拿照片做底的字样子（forms.json 的 media.photoBackground）：值是没给照片时的默认底。 */
export const PHOTO_BACKGROUND: Readonly<Record<string, "ink" | "paper" | "klein" | "cadmium">> = {
  "2.1.1": "cadmium",
  "2.1.2": "ink",
  "2.1.4": "klein",
  "2.1.5": "cadmium",
  "2.1.6": "ink",
  "2.2.1": "paper",
  "2.2.2": "klein",
  "2.1.8": "paper",
  "2.2.3": "paper",
  "2.4.1": "paper",
  "4.2.3": "ink",
  "6.6.4": "paper",
};

/** 「¥1,420」「186」「64%」里的数。 */
export function parseNumber(value: string): { value: number; money: boolean } | undefined {
  const trimmed = value.trim();
  const money = trimmed.startsWith("¥") || trimmed.startsWith("￥");
  const digits = trimmed.replace(/[¥￥,，%\s]/g, "");
  if (digits === "" || !/^-?\d+(\.\d+)?$/.test(digits)) return undefined;
  return { value: Number(digits), money };
}

/** 「07:00」是一天里第几分钟。 */
export function parseMinutes(value: string): number | undefined {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return undefined;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour < 24 && minute < 60 ? hour * 60 + minute : undefined;
}

/** 「1 小时」「30 分钟」「15 分」是几分钟。 */
export function parseDuration(value: string): number | undefined {
  const match = /^(\d+(?:\.\d+)?)\s*(.*)$/.exec(value.trim());
  if (!match) return undefined;
  const amount = Number(match[1]);
  const unit = (match[2] ?? "").trim();
  if (!(amount > 0)) return undefined;
  if (unit.startsWith("小时") || unit.startsWith("h")) return Math.trunc(amount * 60);
  if (unit.startsWith("分") || unit.startsWith("m") || unit === "") return Math.trunc(amount);
  return undefined;
}

/** 「T18:00」按本机时区读。 */
export function parseLocalDate(value: string): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value.trim());
  if (!match) return undefined;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4] ?? 0), Number(match[5] ?? 0));
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** 没给提醒时刻就在前一晚 20:00 提醒。 */
function eveBefore(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1, 20, 0);
}

export function column(item: JsonObject): Column | undefined {
  const label = str(item.label);
  const value = num(item.value);
  if (label === undefined || value === undefined) return undefined;
  const trend = str(item.trend);
  return {
    label,
    value,
    ...(trend === "up" || trend === "down" || trend === "flat" ? { trend } : {}),
    ...(str(item.detail) ? { detail: str(item.detail) } : {}),
  };
}

export function numberFormat(value: unknown): NumberFormat {
  return value === "1dp" || value === "money" || value === "percent" ? value : "integer";
}

function place(value: unknown): { lat: number; lng: number; name?: string } | undefined {
  const object = obj(value);
  const lat = num(object?.lat);
  const lng = num(object?.lng);
  if (lat === undefined || lng === undefined) return undefined;
  return { lat, lng, ...(str(object?.name) ? { name: str(object?.name) } : {}) };
}

/** 一种样子一段，字段名照 forms.json；拆开反而看不出对应关系。 */
function baseForm(id: string, data: JsonObject, titleText: string, now: Date): FormBody | undefined {
  switch (id) {
    case "1.1.1": {
      const series = nums(data.series) ?? [];
      const unit = str(data.unit);
      const start = str(data.seriesStart) ? parseMinutes(str(data.seriesStart)!) : undefined;
      const step = str(data.seriesStep) ? parseDuration(str(data.seriesStep)!) : undefined;
      if (series.length < 6 || unit === undefined || start === undefined || step === undefined) return undefined;
      return { kind: "spark", series, unit, startMinute: start, stepMinutes: step };
    }
    case "1.1.2": {
      const done = int(data.done);
      const total = int(data.total);
      if (done === undefined || total === undefined || total < 2 || done > total) return undefined;
      return { kind: "ring", done, total, itemName: str(data.itemName) ?? "" };
    }
    case "1.1.3": {
      const current = num(data.current);
      const target = num(data.target);
      const lead = str(data.remainingLead);
      const remaining = str(data.remainingText);
      const pace = str(data.paceText);
      if (current === undefined || target === undefined || !(target > 0) || lead === undefined || remaining === undefined || pace === undefined) return undefined;
      return { kind: "progress", current, target, format: numberFormat(data.format), ...(str(data.unit) ? { unit: str(data.unit) } : {}), remainingLead: lead, remainingText: remaining, paceText: pace };
    }
    case "1.2.1": {
      const items = list(data.items, column);
      if (items.length < 2 || items.length > 4) return undefined;
      return { kind: "columns", items, format: numberFormat(data.format), highlight: highlight(data, items.length) };
    }
    case "1.3.3": {
      const items = list(data.items, column);
      if (items.length < 4) return undefined;
      return { kind: "bars", items: items.slice(-8), format: numberFormat(data.format) };
    }
    case "1.3.4": {
      const items = list(data.items, column);
      const positive = str(data.posWord);
      const negative = str(data.negWord);
      if (items.length < 3 || positive === undefined || negative === undefined) return undefined;
      return { kind: "bars", items: items.slice(-12), format: numberFormat(data.format), signed: { positive, negative } };
    }
    case "1.4.1": {
      const items = list(data.items, (item) => {
        const value = num(item.value);
        const detail = str(item.detail);
        if (value === undefined || detail === undefined) return undefined;
        return { ...(str(item.icon) ? { icon: str(item.icon) } : {}), ...(str(item.label) ? { label: str(item.label) } : {}), value, valueText: str(item.valueText) ?? String(Math.trunc(value)), detail };
      });
      if (items.length < 2) return undefined;
      return { kind: "ranking", items: items.slice(0, 4), highlight: Math.min(int(data.highlight) ?? 0, items.length - 1) };
    }
    case "1.7.3": {
      const streak = int(data.streak);
      const pending = str(data.pendingLabel);
      const doneLabel = str(data.doneLabel);
      if (streak === undefined || pending === undefined || doneLabel === undefined) return undefined;
      const history = (arr(data.history) ?? []).flatMap((value) => (typeof value === "boolean" ? [value] : []));
      return { kind: "checkin", streak, history, doneToday: bool(data.doneToday) ?? false, pendingLabel: pending, doneLabel };
    }
    case "2.1.1": {
      if (titleText === "") return undefined;
      const due = str(data.dueAt) ? parseLocalDate(str(data.dueAt)!) : undefined;
      const remind = (str(data.remindAt) ? parseLocalDate(str(data.remindAt)!) : undefined) ?? (due ? eveBefore(due) : undefined);
      return { kind: "headline", text: titleText, ...(due && remind ? { handoff: { kind: "remind", at: remind, ...(str(data.doneLabel) ? { doneLabel: str(data.doneLabel) } : {}) } } : {}) };
    }
    case "2.1.2": {
      const kind = str(data.kind);
      const url = str(data.openUrl);
      return {
        kind: "figure",
        figure: kind === "time" || kind === "code" ? kind : "score",
        ...(str(data.subline) ? { subline: str(data.subline) } : {}),
        breakdown: list(data.breakdown, column),
        ...(url ? { handoff: { kind: "open", url } } : {}),
      };
    }
    case "2.1.3": {
      const meaning = str(data.meaning);
      const word = str(data.word) ?? titleText;
      if (meaning === undefined || word === "") return undefined;
      const audio = str(obj(data.audio)?.url) ?? str(data.audio);
      return { kind: "word", word, ...(str(data.phonetic) ? { phonetic: str(data.phonetic) } : {}), meaning, ...(audio ? { audio } : {}) };
    }
    case "2.1.4": {
      const quote = text(data.quote) ?? (titleText || undefined);
      const source = str(data.source);
      if (quote === undefined || source === undefined) return undefined;
      return { kind: "quote", text: quote, source, ...(str(data.sourceNote) ? { sourceNote: str(data.sourceNote) } : {}) };
    }
    case "2.1.8": {
      const code = str(data.code);
      const expires = str(data.expiresAt) ? parseLocalDate(str(data.expiresAt)!) : undefined;
      if (code === undefined || expires === undefined || expires <= now) return undefined;
      return { kind: "coupon", code, expiresAt: expires, ...(str(data.codeNote) ? { codeNote: str(data.codeNote) } : {}) };
    }
    case "2.2.1": {
      const items = list(data.items, (item) => (str(item.text) ? { text: str(item.text)!, ...(str(item.detail) ? { detail: str(item.detail) } : {}) } : undefined));
      if (items.length < 2) return undefined;
      return { kind: "points", items: items.slice(0, 4), highlight: highlight(data, Math.min(items.length, 4)) };
    }
    case "2.2.3": {
      const rows = list(data.rows, (row) => (str(row.key) !== undefined && str(row.value) !== undefined ? { key: str(row.key)!, value: str(row.value)! } : undefined));
      if (rows.length === 0) return undefined;
      const at = place(data.place);
      return { kind: "pairs", rows: rows.slice(0, 4), ...(at ? { handoff: { kind: "navigate", place: at } } : {}) };
    }
    case "2.2.5": {
      const items = list(data.items, (item) =>
        str(item.text) ? { text: str(item.text)!, ...(str(item.tag) ? { tag: str(item.tag) } : {}), tagRed: bool(item.tagRed) ?? false, done: bool(item.done) ?? false } : undefined,
      );
      if (items.length === 0) return undefined;
      return { kind: "todo", items: items.slice(0, 3), ...(str(data.unit) ? { unit: str(data.unit) } : {}) };
    }
    case "2.3.1": {
      const steps = strs(data.steps) ?? [];
      if (steps.length === 0) return undefined;
      const url = str(data.openUrl);
      return { kind: "steps", steps: steps.slice(0, 3), current: int(data.current) ?? 0, ...(url ? { handoff: { kind: "open", url } } : {}) };
    }
    case "2.3.2": {
      const events = list(data.events, (item) => {
        const time = str(item.time);
        const content = str(item.text);
        if (time === undefined || content === undefined) return undefined;
        const state = str(item.state);
        return { time, text: content, state: state === "past" || state === "now" ? (state as "past" | "now") : ("next" as const), ...(str(item.detail) ? { detail: str(item.detail) } : {}) };
      });
      if (events.length < 2) return undefined;
      return { kind: "timeline", events: events.slice(0, 4) };
    }
    case "2.5.5": {
      const match = /^(\d{4})-(\d{1,2})$/.exec(str(data.month) ?? "");
      if (!match) return undefined;
      const year = Number(match[1]);
      const month = Number(match[2]);
      if (month < 1 || month > 12) return undefined;
      const marks = list(data.marks, (item) => {
        const day = int(item.day);
        const note = str(item.note);
        return day !== undefined && note !== undefined ? { day, note, red: bool(item.red) ?? false } : undefined;
      });
      const isThisMonth = now.getFullYear() === year && now.getMonth() + 1 === month;
      return { kind: "month", year, month, marks: marks.slice(0, 5), ...(isThisMonth ? { today: now.getDate() } : {}) };
    }
    case "3.1.1": {
      const image = str(data.image);
      return image ? { kind: "photo", image } : undefined;
    }
    case "3.1.3": {
      const image = text(data.image);
      return image ? { kind: "cutout", image } : undefined;
    }
    case "4.1.2": {
      const media = obj(data.media);
      const url = str(media?.url);
      const poster = str(data.poster) ?? "";
      // B 站的封面后端取不到不给，网页画不出封面，这张退回兜底。
      if (url === undefined || poster === "") return undefined;
      return { kind: "clip", url, poster, duration: num(media?.duration) ?? 0, ...(str(media?.page) ? { page: str(media?.page) } : {}) };
    }
    case "5.1.2": {
      const audio = obj(data.audio);
      const url = str(audio?.url);
      const duration = num(audio?.durationSec);
      if (url === undefined || duration === undefined) return undefined;
      return {
        kind: "episode",
        url,
        duration,
        position: num(data.positionSec) ?? 0,
        waveform: nums(data.waveform) ?? [],
        preview: bool(audio?.preview) ?? false,
        ...(str(audio?.openUrl) ? { openUrl: str(audio?.openUrl) } : {}),
      };
    }
    case "6.1.10": {
      const cover = str(data.cover);
      const name = str(data.name);
      const meta = str(data.meta);
      const oneLine = str(data.oneLine);
      if (!cover || !name || meta === undefined || oneLine === undefined) return undefined;
      return { kind: "entry", cover, name, ...(num(data.score) !== undefined ? { score: num(data.score) } : {}), meta, oneLine, ...(str(data.synopsis) ? { synopsis: str(data.synopsis) } : {}) };
    }
    default:
      return undefined;
  }
}

/** 一种样子的数据读出来；不认识这种样子、数据不够都是 undefined。 */
export function decodeForm(id: string, data: JsonObject, titleText: string, now: Date): FormBody | undefined {
  return baseForm(id, data, titleText, now) ?? moreForm(id, data, now);
}
