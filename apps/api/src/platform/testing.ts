import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { runMigrations, type MigrationSet, type Sql } from "@sofy/sql";
import { dbOver } from "@sofy/sql/testing";

/**
 * 测试用：内存里的一个 SQLite，同时给出 DO 里的两种用法：ctx.storage.sql（SqlStorage，exec 那种）和 Agent 的 this.sql
 * （模板字符串）。两样指着同一个库，和线上一样。先把这几组迁移跑完（DO 起来时也是先跑迁移），再交给 store。
 * 只要模板字符串那一种时用 @sofy/sql/testing 的 migratedSql。只在 Node 的测试里用，线上代码别引。
 */
export function testDatabase(...sets: MigrationSet[]): { storage: SqlStorage; sql: Sql } {
  const db = new DatabaseSync(":memory:");
  const migrationDb = dbOver(db);
  runMigrations(migrationDb, sets);
  return { storage: storageOver(db), sql: migrationDb.sql };
}

/** 只要 SqlStorage 那一种用法时（HealthStore、FileStore、PairingStore 这些直接用 ctx.storage.sql 的）。 */
export function memoryStorage(...sets: MigrationSet[]): SqlStorage {
  return testDatabase(...sets).storage;
}

/**
 * 测试里直接造一个 Durable Object（new Accounts(…)）时的 ctx.storage：sql 和 transactionSync，空库。
 * DO 的构造函数自己跑迁移（和线上一样），这里不替它跑。
 */
export function durableStorage(): Pick<DurableObjectStorage, "sql" | "transactionSync"> {
  const db = new DatabaseSync(":memory:");
  const { transaction } = dbOver(db);
  return { sql: storageOver(db), transactionSync: transaction } as unknown as Pick<DurableObjectStorage, "sql" | "transactionSync">;
}

/** node:sqlite 包成 SqlStorage 的样子，只做 store 们用到的几样：exec 返回 toArray、one、rowsWritten。 */
function storageOver(db: DatabaseSync): SqlStorage {
  const exec = (query: string, ...bindings: unknown[]) => {
    const statement = db.prepare(query);
    const values = bindings as SQLInputValue[];
    const reader = /^\s*(SELECT|WITH|PRAGMA)\b/i.test(query) || /\bRETURNING\b/i.test(query);
    const rows = reader ? (statement.all(...values) as Record<string, unknown>[]) : [];
    const rowsWritten = reader ? 0 : Number(statement.run(...values).changes);
    return {
      toArray: () => rows,
      one: () => {
        if (rows.length !== 1) throw new Error(`期望一行，拿到 ${rows.length} 行`);
        return rows[0];
      },
      rowsWritten,
    };
  };
  return { exec } as unknown as SqlStorage;
}
