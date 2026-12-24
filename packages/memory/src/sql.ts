import type { SqlValue } from "@sofy/sql";

/** 记忆包里的 SQL 写法就是 @sofy/sql 的 Sql（DO 里 Agent 的 this.sql），这里只是给包里的文件一个近的地方引。 */
export type { Sql, SqlValue } from "@sofy/sql";

/** SQLite 里的布尔值是 0/1。 */
export function bool(value: SqlValue): boolean {
  return value === 1 || value === true;
}

export function json<T>(value: T): string {
  return JSON.stringify(value);
}

export function parseJsonArray(value: SqlValue): unknown[] {
  if (typeof value !== "string") return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function parseStringArray(value: SqlValue): string[] {
  return parseJsonArray(value).filter((entry): entry is string => typeof entry === "string");
}

export function parseNumberArray(value: SqlValue): number[] {
  return parseJsonArray(value).filter((entry): entry is number => typeof entry === "number" && Number.isFinite(entry));
}
