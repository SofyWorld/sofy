export type SqlValue = string | number | boolean | null;

/**
 * Durable Object 里 SQLite 的写法：模板字符串，插值一律作为参数绑定（Agent 的 `this.sql` 就是这个形状）。
 * 插值只能是参数，不能拼表名或 IN 列表；列表用 `json_each(?)` 传 JSON 数组。一次只写一条语句。
 * 后端（apps/api）和记忆包（packages/memory）都只认这个形状：DO 里直接传 `this.sql`，Node 的测试用 testing.ts 的 node:sqlite。
 */
export type Sql = <T = Record<string, SqlValue>>(strings: TemplateStringsArray, ...values: SqlValue[]) => T[];
