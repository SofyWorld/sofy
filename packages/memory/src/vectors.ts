import type { Sql } from "./sql.ts";

/**
 * 把文本变成向量。线上由 SofyAgent 用 Workers AI 的多语言嵌入模型实现，测试里用假的。
 * 同一个用户的向量必须来自同一个模型，换模型时 VectorStore 会把旧的当成缺失重算。
 */
export interface Embedder {
  readonly model: string;
  embed(texts: string[]): Promise<number[][]>;
}

export type VectorKey = `item:${number}` | `segment:${number}`;

function encode(vector: number[]): string {
  const bytes = new Uint8Array(new Float32Array(vector).buffer);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function decode(data: string): Float32Array {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return new Float32Array(bytes.buffer);
}

export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let index = 0; index < a.length; index++) {
    const x = a[index] ?? 0;
    const y = b[index] ?? 0;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  return normA === 0 || normB === 0 ? 0 : dot / Math.sqrt(normA * normB);
}

/**
 * 每个用户最多几千条，直接在 Durable Object 里暴力算余弦，不需要向量数据库。
 */
export class VectorStore {
  readonly #sql: Sql;

  constructor(sql: Sql) {
    this.#sql = sql;
  }

  set(key: VectorKey, vector: number[], model: string): void {
    this.#sql`INSERT INTO memory_vector (key, model, data) VALUES (${key}, ${model}, ${encode(vector)})
      ON CONFLICT(key) DO UPDATE SET model = excluded.model, data = excluded.data`;
  }

  remove(key: VectorKey): void {
    this.#sql`DELETE FROM memory_vector WHERE key = ${key}`;
  }

  /** 给定的 key 里，哪些还没有这个模型算出的向量。 */
  missing(keys: VectorKey[], model: string): VectorKey[] {
    const present = new Set(
      this.#sql<{ key: string }>`SELECT key FROM memory_vector WHERE model = ${model}`.map((row) => row.key),
    );
    return keys.filter((key) => !present.has(key));
  }

  /** 和 query 最像的若干条，只在给定前缀里找。 */
  nearest(query: number[], prefix: "item:" | "segment:", model: string, limit: number, allow?: Set<number>): { id: number; score: number }[] {
    const rows = this.#sql<{ key: string; data: string }>`SELECT key, data FROM memory_vector
      WHERE model = ${model} AND key LIKE ${`${prefix}%`}`;
    const scored: { id: number; score: number }[] = [];
    for (const row of rows) {
      const id = Number(row.key.slice(prefix.length));
      if (allow && !allow.has(id)) continue;
      scored.push({ id, score: cosine(query, decode(row.data)) });
    }
    return scored.sort((a, b) => b.score - a.score).slice(0, limit);
  }
}
