import type { SeedTables } from "./genres/index.ts";

/** 一次开世界时抽出来的组合，交给模型去展开。 */
export interface SeedDraw {
  place: string;
  conflict: string;
  twist: string;
  occupations: string[];
  secret: string;
  atmosphere: string;
}

/** 返回 [0, 1) 的随机数。测试时传固定种子的实现。 */
export type Random = () => number;

/** 32 位的 mulberry32，给测试用的可复现随机数。 */
export function seededRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 从表里抽 count 个，优先抽这个用户没见过的；都见过了才允许重复。 */
function pick(pool: string[], count: number, seen: ReadonlySet<string>, random: Random): string[] {
  const fresh = pool.filter((entry) => !seen.has(entry));
  const source = fresh.length >= count ? fresh : pool;
  const remaining = [...source];
  const picked: string[] = [];
  while (picked.length < count && remaining.length > 0) {
    const index = Math.floor(random() * remaining.length);
    const [entry] = remaining.splice(index, 1);
    if (entry !== undefined) picked.push(entry);
  }
  return picked;
}

function one(pool: string[], seen: ReadonlySet<string>, random: Random): string {
  return pick(pool, 1, seen, random)[0] ?? "";
}

export function drawSeeds(tables: SeedTables, seen: ReadonlySet<string>, random: Random = Math.random): SeedDraw {
  return {
    place: one(tables.places, seen, random),
    conflict: one(tables.conflicts, seen, random),
    twist: one(tables.twists, seen, random),
    occupations: pick(tables.occupations, 3, seen, random),
    secret: one(tables.secrets, seen, random),
    atmosphere: one(tables.atmospheres, seen, random),
  };
}

/** 这一次用掉的种子，记进用户"见过的"里。 */
export function seedsUsed(draw: SeedDraw): string[] {
  return [draw.place, draw.conflict, draw.twist, ...draw.occupations, draw.secret, draw.atmosphere].filter(Boolean);
}
