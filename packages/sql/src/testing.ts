import { DatabaseSync } from "node:sqlite";
import { runMigrations, type MigrationDb, type MigrationSet } from "./migrations.ts";
import type { Sql, SqlValue } from "./sql.ts";

/**
 * 测试和评测用：node:sqlite 包成 Sql 的形状（DO 里 Agent 的 this.sql）。只在 Node 里用，index.ts 不导出它（Workers 里没有 node:sqlite）。
 */

/** 内存里的一个空库。 */
export function createTestSql(): Sql {
  return sqlOver(new DatabaseSync(":memory:"));
}

/** 和 createTestSql 一样，再加上一个同步事务（DO 里的 ctx.storage.transactionSync）：跑迁移用。fn 抛错时整个退回再把错抛出来。 */
export function createTestDb(): MigrationDb {
  return dbOver(new DatabaseSync(":memory:"));
}

/** 内存里的库，先把这几组迁移跑完（DO 起来时也是先跑迁移），再交给 store。 */
export function migratedSql(...sets: MigrationSet[]): Sql {
  const db = createTestDb();
  runMigrations(db, sets);
  return db.sql;
}

/** 把一个 node:sqlite 的库包成 MigrationDb（同一个库还要给别的写法用时，比如后端测试里的 SqlStorage）。 */
export function dbOver(db: DatabaseSync): MigrationDb {
  return {
    sql: sqlOver(db),
    transaction<T>(fn: () => T): T {
      db.exec("BEGIN");
      try {
        const result = fn();
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

function sqlOver(db: DatabaseSync): Sql {
  return <T = Record<string, SqlValue>>(strings: TemplateStringsArray, ...values: SqlValue[]): T[] => {
    const query = strings.join("?");
    const params = values.map((value) => (typeof value === "boolean" ? (value ? 1 : 0) : value));
    const statement = db.prepare(query);
    if (/^\s*(SELECT|WITH|PRAGMA)\b/i.test(query) || /\bRETURNING\b/i.test(query)) {
      return statement.all(...params).map((row) => ({ ...row }) as T);
    }
    statement.run(...params);
    return [];
  };
}
