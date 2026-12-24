import { defineMigrations } from "@sofy/sql";
import { defineTool, functionTool, text } from "../tools/kit.ts";

/**
 * 「想要」：Sofy 先用手上的东西拼，拼不出来、
 * 或者只能做一部分时，记一笔他想要什么、卡在缺哪样本事（读不到某个网站、碰不到某个 App、不能付钱、不能打电话）。
 * 全局一本，存在花费账本那个 Durable Object 里（spend.ts），看板在 /admin/spend 底下，按缺的本事排，下一个该补什么一目了然。
 * 这个文件不碰 Workers 的东西，Node 里能直接测。
 */

export const WISH_LIMITS = { want: 80, missing: 20 } as const;

export interface Wish {
  user: string;
  at: string;
  want: string;
  missing: string;
}

/** 看板上的一条：正式版用户的不带原话（want 没有），只算进个数。 */
export type WishView = Omit<Wish, "want"> & { want?: string };

export interface WishReport {
  /** 按缺的本事合起来，次数多的在前。hidden：其中几次是正式版用户的（原话不列）。 */
  byMissing: { missing: string; count: number; users: number; latest: string; wants: string[]; hidden: number }[];
  recent: WishView[];
}

type Sql = <T = Record<string, unknown>>(strings: TemplateStringsArray, ...values: (string | number | null)[]) => T[];

/** 「想要」的表（见 migrations.ts）。0 号是 以前写在构造函数里的那句。 */
export const WISH_MIGRATIONS = defineMigrations("wishes", [
  {
    id: 0,
    name: "想要（原来在 WishBook 的构造函数里）",
    up: (sql) => {
      sql`CREATE TABLE IF NOT EXISTS wishes (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, at TEXT NOT NULL, want TEXT NOT NULL, missing TEXT NOT NULL)`;
    },
  },
]);

/** 表由 WISH_MIGRATIONS 建（SpendLedger 起来时跑），这里只读写。 */
export class WishBook {
  #sql: Sql;

  constructor(sql: Sql) {
    this.#sql = sql;
  }

  /** 同一个人一天里缺同一样本事只记一次：模型每轮措辞都略有不同（「800 块」「800 元」），按缺的本事认。 */
  record(wish: Wish): void {
    const day = wish.at.slice(0, 10);
    const [same] = this.#sql<{ id: number }>`SELECT id FROM wishes WHERE user = ${wish.user} AND missing = ${wish.missing} AND substr(at, 1, 10) = ${day}`;
    if (same) return;
    this.#sql`INSERT INTO wishes (user, at, want, missing) VALUES (${wish.user}, ${wish.at}, ${wish.want}, ${wish.missing})`;
  }

  /**
   * 近 days 天的，按缺的本事合起来。hideWordsOf 给了就问它这些号里哪些的原话不能显示（正式版用户）：
   * 他们的只算进次数和人数，不列原话。
   */
  report(days: number, now = new Date(), hideWordsOf?: (users: readonly string[]) => ReadonlySet<string>): WishReport {
    const since = new Date(now.getTime() - days * 86_400_000).toISOString();
    const rows = this.#sql<Wish>`SELECT user, at, want, missing FROM wishes WHERE at >= ${since} ORDER BY id DESC`;
    const hidden = hideWordsOf?.(rows.map((row) => row.user)) ?? new Set<string>();
    const groups = new Map<string, { count: number; users: Set<string>; latest: string; wants: string[]; hidden: number }>();
    for (const row of rows) {
      const group = groups.get(row.missing) ?? { count: 0, users: new Set<string>(), latest: row.at, wants: [], hidden: 0 };
      group.count += 1;
      group.users.add(row.user);
      if (hidden.has(row.user)) group.hidden += 1;
      else if (group.wants.length < 5 && !group.wants.includes(row.want)) group.wants.push(row.want);
      groups.set(row.missing, group);
    }
    const byMissing = [...groups.entries()]
      .map(([missing, group]) => ({ missing, count: group.count, users: group.users.size, latest: group.latest, wants: group.wants, hidden: group.hidden }))
      .sort((a, b) => b.users - a.users || b.count - a.count || b.latest.localeCompare(a.latest));
    return { byMissing, recent: rows.slice(0, 50).map((row) => ({ user: row.user, at: row.at, missing: row.missing, ...(hidden.has(row.user) ? {} : { want: row.want }) })) };
  }

  /** 删号、清空数据时把他的「想要」也删掉：存的是他的原话。 */
  forget(user: string): void {
    this.#sql`DELETE FROM wishes WHERE user = ${user}`;
  }
}

/** note_wish：拼不出来的记一笔，由 SofyAgent 交给全局那本（host.recordWish）。 */
export const noteWishTool = defineTool<{ want: string; missing: string }>({
  name: "note_wish",
  runsOn: "server",
  definition: () =>
    functionTool(
      "note_wish",
      "他要的事你用手上的工具（包括建一个技能）拼不出来，或者只能做一部分时，记一笔给做 Sofy 的人看，他们会照着补本事。记完照常回他：先把能做的那部分做了，照实说差在哪，不承诺什么时候会有，也不用说你记了一笔。同一件事一段对话里记一次。",
      {
        type: "object",
        properties: {
          want: { type: "string", description: `他想要的，用他的话，不超过 ${WISH_LIMITS.want} 字，比如「闲鱼上有低于 800 的富士 X100 就告诉我」` },
          missing: { type: "string", description: `卡在缺哪样本事，几个字，同一种缺的前后写法一样，不超过 ${WISH_LIMITS.missing} 字，比如「读闲鱼」「打电话」「付钱」「操作别的 App」` },
        },
        required: ["want", "missing"],
        additionalProperties: false,
      },
    ),
  parse: (args) => ({ want: text(args, "want", WISH_LIMITS.want), missing: text(args, "missing", WISH_LIMITS.missing) }),
  async run(input, { host }) {
    host.recordWish(input.want, input.missing);
    return "记下了。照常回他，先做能做的部分。";
  },
});
