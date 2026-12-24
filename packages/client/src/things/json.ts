/** 读后端给的松散 JSON（样子信封、排版描述）：类型不对就当没有。 */
export type Json = unknown;
export type JsonObject = { [key: string]: Json };

export function obj(value: Json): JsonObject | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as JsonObject) : undefined;
}

export function arr(value: Json): Json[] | undefined {
  return Array.isArray(value) ? value : undefined;
}

export function str(value: Json): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** 去掉空白后有字才算。 */
export function text(value: Json): string | undefined {
  const trimmed = typeof value === "string" ? value.trim() : "";
  return trimmed === "" ? undefined : trimmed;
}

export function num(value: Json): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function int(value: Json): number | undefined {
  const n = num(value);
  return n === undefined ? undefined : Math.trunc(n);
}

export function bool(value: Json): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

export function nums(value: Json): number[] | undefined {
  return arr(value)?.flatMap((item) => (typeof item === "number" && Number.isFinite(item) ? [item] : []));
}

export function strs(value: Json): string[] | undefined {
  return arr(value)?.flatMap((item) => (typeof item === "string" ? [item] : []));
}

/** 列表里每一项按 read 读，读不出的丢掉。 */
export function list<T>(value: Json, read: (item: JsonObject) => T | undefined): T[] {
  return (arr(value) ?? []).flatMap((item) => {
    const object = obj(item);
    const read_ = object ? read(object) : undefined;
    return read_ === undefined ? [] : [read_];
  });
}

/** 清单里的序号（从 0 数）；超出清单的当没给。 */
export function highlight(data: JsonObject, count: number): number | undefined {
  const index = int(data.highlight);
  return index !== undefined && index >= 0 && index < count ? index : undefined;
}

/** 一行字大约占几个字宽：中文一个，英文数字半个多。 */
export function textWidth(value: string): number {
  let sum = 0;
  for (const char of value) sum += (char.codePointAt(0) ?? 0) < 0x2e80 ? 0.55 : 1;
  return sum;
}
