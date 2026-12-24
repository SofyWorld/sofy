import type { MigrationDb, Sql, SqlValue } from "@sofy/sql";

/**
 * Durable Object 里跑迁移（迁移本身怎么写见 packages/sql/src/migrations.ts）：每个 DO 起来时先
 * runMigrations(storageDb(this.ctx.storage), <它的单子>)，单子在 durable/schemas.ts。
 */

/** DO 的存储包成 MigrationDb：SQL 走 ctx.storage.sql，事务走 transactionSync。 */
export function storageDb(storage: DurableObjectStorage): MigrationDb {
  const sql = (<T>(strings: TemplateStringsArray, ...values: SqlValue[]): T[] =>
    storage.sql.exec(strings.join("?"), ...values.map((value) => (typeof value === "boolean" ? Number(value) : value))).toArray() as T[]) as Sql;
  return { sql, transaction: (fn) => storage.transactionSync(fn) };
}
