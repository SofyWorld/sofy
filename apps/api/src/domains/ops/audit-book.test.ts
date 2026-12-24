import assert from "node:assert/strict";
import { test } from "node:test";
import { type AdminAccess, adminActor, AuditBook, auditTarget, AUDIT_MIGRATIONS } from "./audit-book.ts";
import { migratedSql } from "@sofy/sql/testing";

const USER = "00000003-0000-4000-8000-000000000003";
const access = (over: Partial<AdminAccess> = {}): AdminAccess => ({ actor: "dashboard", ip: "203.0.113.7", method: "GET", path: "/admin/spend/chat", target: USER, status: 200, ...over });
const at = (minutes: number) => new Date(Date.parse("2026-11-05T03:00:00Z") + minutes * 60_000);

test("十分钟内一样的请求并成一行（次数、第一次、最后一次）；隔久了、换了号、回的不一样另起一行", () => {
  const book = new AuditBook(migratedSql(AUDIT_MIGRATIONS));
  book.record(access(), at(0));
  book.record(access(), at(6));
  book.record(access(), at(20));
  book.record(access({ target: null, path: "/admin/spend/data" }), at(21));
  book.record(access({ target: null, path: "/admin/spend/data" }), at(22));
  book.record(access({ status: 404 }), at(23));
  const report = book.report(30, undefined, at(25));
  assert.deepEqual(
    report.rows.map((row) => [row.path, row.target, row.status, row.count, row.firstAt, row.lastAt]),
    [
      ["/admin/spend/chat", USER, 404, 1, at(23).toISOString(), at(23).toISOString()],
      ["/admin/spend/data", null, 200, 2, at(21).toISOString(), at(22).toISOString()],
      ["/admin/spend/chat", USER, 200, 1, at(20).toISOString(), at(20).toISOString()],
      ["/admin/spend/chat", USER, 200, 2, at(0).toISOString(), at(6).toISOString()],
    ],
  );
  assert.equal(report.targets, 1);
  assert.deepEqual(book.report(30, USER, at(25)).rows.map((row) => row.status), [404, 200, 200]);
});

test("删号以后对着他的几行改成哈希，记录本身留着；留一年，更早的清掉", () => {
  const book = new AuditBook(migratedSql(AUDIT_MIGRATIONS));
  book.record(access(), at(0));
  book.record(access({ target: "someone-else" }), at(1));
  book.forget(USER, "hash:0123456789abcdef");
  assert.deepEqual(book.report(30, undefined, at(2)).rows.map((row) => row.target), ["someone-else", "hash:0123456789abcdef"]);
  assert.equal(book.report(30, USER, at(2)).rows.length, 0);

  book.record(access({ target: null }), new Date(at(0).getTime() + 366 * 86_400_000));
  assert.deepEqual(book.report(365, undefined, new Date(at(0).getTime() + 366 * 86_400_000)).rows.map((row) => row.target), [null]);
});

test("谁：自报的 x-admin-actor 合格就用，不然记 User-Agent 的头一段；对着哪个号看 ?user=", () => {
  assert.equal(adminActor(new Headers({ "x-admin-actor": "deploy-script", "user-agent": "curl/8.7.1" })), "deploy-script");
  assert.equal(adminActor(new Headers({ "x-admin-actor": "<script>", "user-agent": "curl/8.7.1" })), "ua:curl");
  assert.equal(adminActor(new Headers({ "user-agent": "node" })), "ua:node");
  assert.equal(adminActor(new Headers()), "?");
  assert.equal(auditTarget(new URL(`https://api.example.com/admin/snapshot?user=${USER}`)), USER);
  assert.equal(auditTarget(new URL("https://api.example.com/admin/users")), null);
  assert.equal(auditTarget(new URL(`https://api.example.com/admin/spend/user?user=${"x".repeat(300)}`))?.length, 100);
});
