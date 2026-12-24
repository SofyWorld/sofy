import { MemoryInputError, type RunLog } from "./runs.ts";
import { json, parseStringArray, type Sql } from "./sql.ts";
import { charLength, mentions } from "./text.ts";
import type { Person } from "./types.ts";

export const PERSON_LIMITS = { name: 40, relation: 40, circle: 12, aliases: 8 } as const;

interface PersonRow {
  id: number;
  name: string;
  aliases: string;
  relation: string | null;
  circle: string | null;
  created_at: string;
}

function toPerson(row: PersonRow): Person {
  return { id: row.id, name: row.name, aliases: parseStringArray(row.aliases), relation: row.relation, circle: row.circle ?? null, createdAt: row.created_at };
}

function cleanName(value: string, field: string, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) throw new MemoryInputError(`${field} 不能为空`);
  if (charLength(trimmed) > max) throw new MemoryInputError(`${field} 太长了，不超过 ${max} 字`);
  return trimmed;
}

/**
 * 他身边的人。只存名字、别名和他们的关系，关于这个人的事以记忆条目存（subjectId 指过来），
 * 而且只记和他有关的部分。
 */
export class PersonStore {
  readonly #sql: Sql;
  readonly #runs: RunLog;

  constructor(sql: Sql, runs: RunLog) {
    this.#sql = sql;
    this.#runs = runs;
  }

  get(id: number): Person | null {
    const [row] = this.#sql<PersonRow>`SELECT * FROM memory_person WHERE id = ${id}`;
    return row ? toPerson(row) : null;
  }

  list(): Person[] {
    return this.#sql<PersonRow>`SELECT * FROM memory_person ORDER BY id`.map(toPerson);
  }

  /** 按名字或别名精确查找，不区分大小写。 */
  find(name: string): Person | null {
    const needle = name.trim().toLowerCase();
    if (needle.length === 0) return null;
    return this.list().find((person) => [person.name, ...person.aliases].some((alias) => alias.toLowerCase() === needle)) ?? null;
  }

  /** 这句话里提到了哪些人。 */
  mentionedIn(text: string): Person[] {
    return this.list().filter((person) => [person.name, ...person.aliases].some((alias) => mentions(text, alias)));
  }

  /** 有就补全关系、归类和别名，没有就新建。 */
  upsert(runId: number, input: { name: string; relation?: string | null; circle?: string | null; aliases?: string[] }, now: Date): Person {
    const name = cleanName(input.name, "name", PERSON_LIMITS.name);
    const relation = input.relation ? cleanName(input.relation, "relation", PERSON_LIMITS.relation) : null;
    const circle = input.circle ? cleanName(input.circle, "circle", PERSON_LIMITS.circle) : null;
    const aliases = (input.aliases ?? []).map((alias) => cleanName(alias, "alias", PERSON_LIMITS.name));
    const existing = this.find(name) ?? aliases.map((alias) => this.find(alias)).find((person) => person !== null) ?? null;

    if (existing) {
      const mergedAliases = [...new Set([...existing.aliases, ...aliases, ...(existing.name === name ? [] : [name])])]
        .filter((alias) => alias.toLowerCase() !== existing.name.toLowerCase())
        .slice(0, PERSON_LIMITS.aliases);
      const nextRelation = relation ?? existing.relation;
      const nextCircle = circle ?? existing.circle;
      if (nextRelation === existing.relation && nextCircle === existing.circle && json(mergedAliases) === json(existing.aliases)) return existing;
      this.#sql`UPDATE memory_person SET relation = ${nextRelation}, circle = ${nextCircle}, aliases = ${json(mergedAliases)} WHERE id = ${existing.id}`;
      const updated: Person = { ...existing, relation: nextRelation, circle: nextCircle, aliases: mergedAliases };
      this.#runs.record(runId, "update", "person", existing.id, existing, updated);
      return updated;
    }

    const uniqueAliases = [...new Set(aliases)].filter((alias) => alias.toLowerCase() !== name.toLowerCase()).slice(0, PERSON_LIMITS.aliases);
    const [row] = this.#sql<PersonRow>`INSERT INTO memory_person (name, aliases, relation, circle, created_at, created_run)
      VALUES (${name}, ${json(uniqueAliases)}, ${relation}, ${circle}, ${now.toISOString()}, ${runId}) RETURNING *`;
    if (!row) throw new Error("写入人物失败");
    const person = toPerson(row);
    this.#runs.record(runId, "add", "person", person.id, null, person);
    return person;
  }

  /** 只删这个人本身。关于他的条目由 Memory.forgetPerson 一起处理。 */
  remove(runId: number, id: number): void {
    this.#sql`DELETE FROM memory_person WHERE id = ${id}`;
    this.#runs.scrub("person", id);
    this.#runs.record(runId, "delete", "person", id, null, null);
  }
}
