import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestDb } from "./testing.ts";
import { appliedMigrations, defineMigrations, MigrationDefinitionError, runMigrations } from "./migrations.ts";

const tables = (db: ReturnType<typeof createTestDb>) => db.sql<{ name: string }>`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`.map((row) => row.name);

const notes = defineMigrations("notes", [
  { id: 0, name: "建表", up: (sql) => sql`CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, text TEXT NOT NULL)` },
  { id: 1, name: "加一列", up: (sql) => sql`ALTER TABLE notes ADD COLUMN at TEXT` },
]);

test("空库：按顺序跑完，记进 _migrations；再跑一次什么都不做", () => {
  const db = createTestDb();
  assert.deepEqual(
    runMigrations(db, [notes]).map((entry) => `${entry.scope}#${entry.id}`),
    ["notes#0", "notes#1"],
  );
  assert.deepEqual(tables(db), ["_migrations", "notes"]);
  assert.deepEqual(db.sql<{ name: string }>`SELECT name FROM pragma_table_info('notes')`.map((row) => row.name), ["id", "text", "at"]);
  assert.deepEqual(runMigrations(db, [notes]), []);
  assert.deepEqual(
    appliedMigrations(db.sql).map((entry) => [entry.scope, entry.id, entry.name]),
    [
      ["notes", 0, "建表"],
      ["notes", 1, "加一列"],
    ],
  );
});

test("老库：表早就在（以前构造函数建的），0 号照样记上，新加的号接着跑", () => {
  const db = createTestDb();
  db.sql`CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, text TEXT NOT NULL)`;
  db.sql`INSERT INTO notes (id, text) VALUES (1, '老数据')`;
  runMigrations(db, [notes]);
  assert.deepEqual(db.sql`SELECT id, text, at FROM notes`, [{ id: 1, text: "老数据", at: null }]);
});

test("一号失败整号退回，后面的不跑；修好以后下次从这号接着来", () => {
  const db = createTestDb();
  let broken = true;
  const steps = defineMigrations("steps", [
    { id: 1, name: "第一步", up: (sql) => sql`CREATE TABLE one (id INTEGER)` },
    {
      id: 2,
      name: "第二步做到一半",
      up: (sql) => {
        sql`CREATE TABLE two (id INTEGER)`;
        if (broken) throw new Error("坏了");
      },
    },
    { id: 3, name: "第三步", up: (sql) => sql`CREATE TABLE three (id INTEGER)` },
  ]);
  assert.throws(() => runMigrations(db, [steps]), /坏了/);
  assert.deepEqual(tables(db), ["_migrations", "one"]);
  assert.deepEqual(appliedMigrations(db.sql).map((entry) => entry.id), [1]);
  broken = false;
  assert.deepEqual(runMigrations(db, [steps]).map((entry) => entry.id), [2, 3]);
  assert.deepEqual(tables(db), ["_migrations", "one", "three", "two"]);
});

test("编号要从小到大、不重复；组名不重复", () => {
  assert.throws(() => defineMigrations("x", [{ id: 1, name: "a", up: () => {} }, { id: 1, name: "b", up: () => {} }]), MigrationDefinitionError);
  assert.throws(() => defineMigrations("x", [{ id: 2, name: "a", up: () => {} }, { id: 1, name: "b", up: () => {} }]), MigrationDefinitionError);
  assert.throws(() => defineMigrations("Bad Name", []), MigrationDefinitionError);
  assert.throws(() => defineMigrations("x", [{ id: 0, name: " ", up: () => {} }]), MigrationDefinitionError);
  assert.throws(() => runMigrations(createTestDb(), [notes, notes]), MigrationDefinitionError);
});
