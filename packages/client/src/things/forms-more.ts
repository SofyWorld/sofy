import { highlight, int, list, num, nums, obj, str, strs, arr, type JsonObject } from "./json.ts";
import { parseLocalDate } from "./forms.ts";

/** 第二批样子（照 iPhone CardFormEnvelope+More）：一行一项的量、标签、天气、表格、走势。 */

export interface Meter {
  label: string;
  value: number;
  reference: number;
  unit?: string;
  detail?: string;
}

export type SkyIcon = "sun" | "cloud" | "rain" | "snow" | "wind" | "fog" | "moon";
export interface Sky {
  value: string;
  icon: SkyIcon;
  text: string;
}

export type MoreBody =
  | { kind: "line"; series: number[]; unit: string; labels: string[]; target?: number; plan?: number[] }
  | { kind: "rings"; items: Meter[] }
  | { kind: "meters"; variant: "bullet" | "dumbbell" | "funnel"; items: Meter[]; highlight?: number; beforeLabel?: string; afterLabel?: string }
  | { kind: "donut"; totalText: string; slices: { label: string; share: number; valueText: string; detail?: string }[] }
  | { kind: "tags"; ranked: boolean; items: { text: string; score?: string; detail: string }[]; highlight?: number }
  | { kind: "tracker"; stages: { name: string; state: "done" | "now" | "todo"; detail?: string }[] }
  | { kind: "groups"; groups: { name: string; items: { text: string; done: boolean }[] }[] }
  | { kind: "choice"; options: string[]; answer: number; rightText?: string; wrongText?: string }
  | { kind: "countdown"; target: Date; backTitle: string; dateText?: string }
  | { kind: "weather"; today: Sky; tomorrow?: Sky }
  | { kind: "table"; columns: string[]; rows: { name?: string; cells: string[] }[]; highlightColumn?: number }
  | { kind: "minis"; variant: "spark" | "quote"; items: { label: string; series?: number[]; value?: string; change: string }[]; highlight?: number };

const SKY_ICONS: readonly SkyIcon[] = ["sun", "cloud", "rain", "snow", "wind", "fog", "moon"];

/** 天气的一天：信封里可能是一个对象，也可能是只有一个对象的数组。 */
function sky(value: unknown): Sky | undefined {
  const item = obj(arr(value)?.[0]) ?? obj(value);
  const text = str(item?.value);
  const icon = str(item?.icon) as SkyIcon | undefined;
  if (text === undefined || icon === undefined || !SKY_ICONS.includes(icon)) return undefined;
  return { value: text, icon, text: str(item?.lines) ?? str(item?.text) ?? "" };
}

function shortDay(date: Date): string {
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

export function moreForm(id: string, data: JsonObject, now: Date): MoreBody | undefined {
  switch (id) {
    case "1.3.1": {
      const series = nums(data.series) ?? [];
      const unit = str(data.unit);
      if (series.length < 3 || unit === undefined) return undefined;
      const end = (str(data.seriesEnd) ? parseLocalDate(str(data.seriesEnd)!) : undefined) ?? now;
      const labels = series.map((_, index) => shortDay(new Date(end.getFullYear(), end.getMonth(), end.getDate() + index - (series.length - 1))));
      const target = num(data.target);
      return { kind: "line", series, unit, labels, ...(target !== undefined ? { target } : {}) };
    }
    case "1.3.2": {
      const series = nums(data.series) ?? [];
      const plan = nums(data.plan);
      const names = strs(data.periodNames) ?? [];
      if (series.length < 3 || !plan || names.length !== series.length) return undefined;
      return { kind: "line", series, unit: str(data.unit) ?? "", labels: names, plan };
    }
    case "1.2.2": {
      const items = list(data.items, (item) => {
        const value = num(item.value);
        const target = num(item.target);
        if (value === undefined || target === undefined || !(target > 0)) return undefined;
        return { label: str(item.unit) ?? "", value, reference: target, ...(str(item.unit) ? { unit: str(item.unit) } : {}), ...(str(item.detail) ? { detail: str(item.detail) } : {}) };
      });
      return items.length >= 2 && items.length <= 3 ? { kind: "rings", items } : undefined;
    }
    case "1.2.5": {
      const items = list(data.items, (item) => {
        const label = str(item.label);
        const value = num(item.value);
        const limit = num(item.limit);
        if (label === undefined || value === undefined || limit === undefined || !(limit > 0)) return undefined;
        return { label, value, reference: limit, ...(str(item.detail) ? { detail: str(item.detail) } : {}) };
      });
      return items.length >= 2 ? { kind: "meters", variant: "bullet", items: items.slice(0, 4) } : undefined;
    }
    case "1.4.5": {
      const items = list(data.items, (item) => {
        const label = str(item.label);
        const before = num(item.before);
        const after = num(item.after);
        if (label === undefined || before === undefined || after === undefined) return undefined;
        return { label, value: after, reference: before, ...(str(item.detail) ? { detail: str(item.detail) } : {}) };
      });
      const beforeLabel = str(data.beforeLabel);
      const afterLabel = str(data.afterLabel);
      if (items.length < 2 || beforeLabel === undefined || afterLabel === undefined) return undefined;
      return { kind: "meters", variant: "dumbbell", items: items.slice(0, 4), highlight: highlight(data, Math.min(items.length, 4)), beforeLabel, afterLabel };
    }
    case "1.4.7": {
      const items = list(data.stages, (item) => {
        const label = str(item.label);
        const value = num(item.value);
        return label !== undefined && value !== undefined ? { label, value, reference: value, ...(str(item.detail) ? { detail: str(item.detail) } : {}) } : undefined;
      });
      return items.length >= 3 ? { kind: "meters", variant: "funnel", items: items.slice(0, 5), highlight: highlight(data, Math.min(items.length, 5)) } : undefined;
    }
    case "1.5.1": {
      const total = str(data.totalText);
      const slices = list(data.segments, (item) => {
        const label = str(item.label);
        const share = num(item.share);
        const valueText = str(item.valueText);
        return label !== undefined && share !== undefined && valueText !== undefined ? { label, share, valueText, ...(str(item.detail) ? { detail: str(item.detail) } : {}) } : undefined;
      });
      return total !== undefined && slices.length >= 2 && slices.length <= 4 ? { kind: "donut", totalText: total, slices } : undefined;
    }
    case "2.2.2":
    case "2.3.3": {
      const ranked = id === "2.3.3";
      const items = list(data.items, (item) => {
        const text = str(item.word) ?? str(item.name);
        if (text === undefined) return undefined;
        return { text, ...(str(item.score) ? { score: str(item.score) } : {}), detail: str(item.explain) ?? str(item.detail) ?? text };
      });
      const limit = ranked ? 3 : 4;
      return items.length >= 2 ? { kind: "tags", ranked, items: items.slice(0, limit), highlight: highlight(data, Math.min(items.length, limit)) } : undefined;
    }
    case "2.3.5": {
      const stages = list(data.stages, (item) => {
        const name = str(item.name);
        const state = str(item.state);
        if (name === undefined || (state !== "done" && state !== "now" && state !== "todo")) return undefined;
        return { name, state: state as "done" | "now" | "todo", ...(str(item.detail) ? { detail: str(item.detail) } : {}) };
      });
      return stages.length >= 2 && stages.length <= 5 ? { kind: "tracker", stages } : undefined;
    }
    case "2.4.2": {
      const groups = list(data.groups, (group) => {
        const name = str(group.name);
        const items = list(group.items, (item) => (str(item.text) ? { text: str(item.text)!, done: item.done === true } : undefined));
        return name !== undefined && items.length > 0 ? { name, items: items.slice(0, 3) } : undefined;
      });
      return groups.length > 0 ? { kind: "groups", groups: groups.slice(0, 2) } : undefined;
    }
    case "2.5.4": {
      const options = strs(data.options) ?? [];
      const answer = int(data.answer);
      if (options.length < 2 || options.length > 4 || answer === undefined || answer < 0 || answer >= options.length) return undefined;
      return { kind: "choice", options, answer, ...(str(data.rightText) ? { rightText: str(data.rightText) } : {}), ...(str(data.wrongText) ? { wrongText: str(data.wrongText) } : {}) };
    }
    case "2.1.6": {
      const target = str(data.targetAt) ? parseLocalDate(str(data.targetAt)!) : undefined;
      const back = str(data.backTitle);
      if (target === undefined || target <= now || back === undefined) return undefined;
      return { kind: "countdown", target, backTitle: back, ...(str(data.dateText) ? { dateText: str(data.dateText) } : {}) };
    }
    case "6.2.7": {
      const today = sky(data.today);
      if (!today) return undefined;
      const tomorrow = sky(data.tomorrow);
      return { kind: "weather", today, ...(tomorrow ? { tomorrow } : {}) };
    }
    case "1.7.1": {
      const columns = strs(data.columns) ?? [];
      if (columns.length === 0) return undefined;
      const rows = list(data.rows, (row) => {
        const cells = (arr(row.cells) ?? []).map((cell) => str(obj(cell)?.glyph) ?? str(cell) ?? "");
        return cells.length === columns.length ? { ...(str(row.name) ? { name: str(row.name) } : {}), cells } : undefined;
      });
      if (rows.length === 0) return undefined;
      const column_ = int(data.highlightColumn);
      return { kind: "table", columns, rows: rows.slice(0, 3), ...(column_ !== undefined ? { highlightColumn: column_ } : {}) };
    }
    case "1.2.4": {
      const items = list(data.items, (item) => {
        const label = str(item.label);
        const series = nums(item.series) ?? [];
        const change = str(item.change);
        return label !== undefined && series.length >= 3 && change !== undefined ? { label, series, change } : undefined;
      });
      return items.length >= 2 ? { kind: "minis", variant: "spark", items: items.slice(0, 3), highlight: highlight(data, Math.min(items.length, 3)) } : undefined;
    }
    case "1.2.7": {
      const items = list(data.items, (item) => {
        const label = str(item.label);
        const value = str(item.price);
        const change = str(item.changePct);
        return label !== undefined && value !== undefined && change !== undefined ? { label, value, change } : undefined;
      });
      return items.length >= 2 ? { kind: "minis", variant: "quote", items: items.slice(0, 4), highlight: highlight(data, Math.min(items.length, 4)) } : undefined;
    }
    default:
      return undefined;
  }
}

