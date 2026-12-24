import { migratedSql } from "@sofy/sql/testing";
import type { JsonModel } from "./pipeline.ts";
import { MEMORY_MIGRATIONS } from "./schema.ts";
import type { Sql } from "./sql.ts";
import type { Embedder } from "./vectors.ts";

/**
 * 测试和评测用的替身：建好记忆表的内存库、按剧本回答的模型、确定性的假嵌入。
 * 只在 Node 里用，不要从 index.ts 导出（Workers 里没有 node:sqlite）。
 */

/** 内存里的库，记忆的表已经由迁移建好（和 SofyAgent 起来时一样，见 schema.ts 的 MEMORY_MIGRATIONS）：new Memory(createMemorySql())。 */
export function createMemorySql(): Sql {
  return migratedSql(MEMORY_MIGRATIONS);
}

/** 按顺序交回预先写好的 JSON，记下每次收到的提示，方便断言。 */
export class ScriptedModel implements JsonModel {
  readonly name = "scripted";
  readonly prompts: { system: string; user: string }[] = [];
  readonly #responses: unknown[];

  constructor(responses: unknown[]) {
    this.#responses = [...responses];
  }

  async generate(request: { system: string; user: string }): Promise<{ value: unknown }> {
    this.prompts.push({ system: request.system, user: request.user });
    if (this.#responses.length === 0) throw new Error("剧本里没有更多回答了");
    return { value: this.#responses.shift() };
  }
}

/**
 * 假嵌入：按字（中文）和词（英文）做哈希词袋，同义词表让"跳槽"和"换工作"落到同一个桶。
 * 只为测试检索流程，不代表真实模型的效果。
 */
export class HashEmbedder implements Embedder {
  readonly model = "hash-test";
  readonly #dims: number;
  readonly #synonyms: Map<string, string>;

  constructor(dims = 256, synonyms: [string, string][] = []) {
    this.#dims = dims;
    this.#synonyms = new Map(synonyms);
  }

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((text) => {
      let normalized = text.toLowerCase();
      for (const [from, to] of this.#synonyms) normalized = normalized.split(from).join(to);
      const vector = new Array<number>(this.#dims).fill(0);
      const tokens = normalized.match(/[\p{Script=Han}]|[\p{L}\p{N}]+/gu) ?? [];
      for (const token of tokens) {
        let hash = 2166136261;
        for (const char of token) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 16777619);
        const index = Math.abs(hash) % this.#dims;
        vector[index] = (vector[index] ?? 0) + 1;
      }
      return vector;
    });
  }
}
