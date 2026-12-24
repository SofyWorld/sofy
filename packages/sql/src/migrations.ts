import type { Sql } from "./sql.ts";

/**
 * SQLite 的迁移（后端和记忆包共用）。
 *
 * - 一组迁移（一个 store、一本账、一个 DO 自己的几张表）用 defineMigrations 定义，和用它的代码放在一起：
 *   编号从 0 或 1 起、只增，跑过的永远不改内容，要改就再加一号。
 * - 每个库一张 _migrations 表，记着哪一组的哪一号跑过、什么时候跑的。
 * - runMigrations 把没跑过的按顺序跑一遍，每一号在一个同步事务里（DO 里是 transactionSync）：中途出错整号退回，下次再跑，
 *   不会只建了一半。每个 DO 起来时先跑完自己那张单子（apps/api/src/durable/schemas.ts），store 的构造函数里不建表。
 *
 * 以前各个 store 在构造函数里 CREATE TABLE IF NOT EXISTS、按 PRAGMA 补列：那些语句原样登记成了各组的第 0 号
 * （老实例上表早就在，0 号只记一笔）。所以 0 号必须能在「表已经在」的库上再跑一遍：建表带 IF NOT EXISTS，补列先看列在不在。
 * 1 号起只在没跑过的库上跑，照常写。
 *
 * 护栏 ts-ddl-outside-migrations 只认写在 defineMigrations(…) 里的建表、改表。
 * 这个文件不碰 Workers 的东西，Node 里能直接测（testing.ts 的 createTestDb）。
 */

export interface Migration {
  /** 这一组里的编号：从 0 或 1 起，只增。跑过的不改内容、不挪编号，要改就再加一号。 */
  id: number;
  /** 一句话：日期加做了什么，比如「崩溃和卡顿的账」。只给人看，记在 _migrations 里。 */
  name: string;
  up(sql: Sql): void;
}

export interface MigrationSet {
  /** 这一组的名字，一个 DO 里不重复：一般就是 store 或账本的名字。起了别改，改名等于从头再跑一遍。 */
  scope: string;
  migrations: readonly Migration[];
}

/** 迁移的定义写错了（编号重复、倒着排）：写代码时的错，测试里就会炸出来。 */
export class MigrationDefinitionError extends Error {}

export function defineMigrations(scope: string, migrations: Migration[]): MigrationSet {
  if (!/^[a-z][a-z0-9_-]*$/.test(scope)) throw new MigrationDefinitionError(`迁移组的名字只用小写字母、数字、_ 和 -：${scope}`);
  let previous = -1;
  for (const migration of migrations) {
    if (!Number.isInteger(migration.id) || migration.id < 0) throw new MigrationDefinitionError(`${scope} 的迁移编号要是非负整数：${migration.id}`);
    if (migration.id <= previous) throw new MigrationDefinitionError(`${scope} 的迁移编号要从小到大、不重复：${previous} 后面是 ${migration.id}`);
    if (!migration.name.trim()) throw new MigrationDefinitionError(`${scope} 的第 ${migration.id} 号没写说明`);
    previous = migration.id;
  }
  return { scope, migrations: Object.freeze([...migrations]) };
}

/** 跑迁移要的两样：执行 SQL，和一个同步事务。 */
export interface MigrationDb {
  sql: Sql;
  /** fn 抛错时整个退回再把错抛出来。DO 里是 ctx.storage.transactionSync。 */
  transaction<T>(fn: () => T): T;
}

export interface AppliedMigration {
  scope: string;
  id: number;
  name: string;
}

/**
 * 把这些组里还没跑过的迁移按顺序跑完，返回这次跑了哪几号。一号失败就停下抛错：后面的（同组的更大编号、后面的组）这次都不跑，
 * 下次起来从失败的那号接着来。
 */
export function runMigrations(db: MigrationDb, sets: readonly MigrationSet[], now = new Date()): AppliedMigration[] {
  const scopes = new Set<string>();
  for (const set of sets) {
    if (scopes.has(set.scope)) throw new MigrationDefinitionError(`同一个 DO 里有两组迁移都叫 ${set.scope}`);
    scopes.add(set.scope);
  }
  db.sql`CREATE TABLE IF NOT EXISTS _migrations (scope TEXT NOT NULL, id INTEGER NOT NULL, name TEXT NOT NULL, applied_at TEXT NOT NULL, PRIMARY KEY (scope, id))`;
  const done = new Set(db.sql<{ scope: string; id: number }>`SELECT scope, id FROM _migrations`.map((row) => `${row.scope}#${row.id}`));
  const applied: AppliedMigration[] = [];
  for (const set of sets) {
    for (const migration of set.migrations) {
      if (done.has(`${set.scope}#${migration.id}`)) continue;
      db.transaction(() => {
        migration.up(db.sql);
        db.sql`INSERT INTO _migrations (scope, id, name, applied_at) VALUES (${set.scope}, ${migration.id}, ${migration.name}, ${now.toISOString()})`;
      });
      applied.push({ scope: set.scope, id: migration.id, name: migration.name });
    }
  }
  return applied;
}

/** 这个库跑过的迁移（排查用）。 */
export function appliedMigrations(sql: Sql): (AppliedMigration & { appliedAt: string })[] {
  return sql<{ scope: string; id: number; name: string; applied_at: string }>`SELECT scope, id, name, applied_at FROM _migrations ORDER BY applied_at, scope, id`.map((row) => ({
    scope: row.scope,
    id: row.id,
    name: row.name,
    appliedAt: row.applied_at,
  }));
}
