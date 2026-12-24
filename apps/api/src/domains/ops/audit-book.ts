import type { Sql } from "@sofy/sql";
import { defineMigrations } from "@sofy/sql";

/**
 * 管理口的审计：/admin/ 下带对了口令的请求都记一笔——谁、什么时候、从哪个 IP、调了哪个地址、对着哪个号、回了什么。
 * 管理口能读他的对话流、对话原文、花费和钱包（routes/admin.ts），读了谁的要查得到。全局一本，和花费放在同一个实例里，看板 /admin/spend 上看。
 *
 * 谁：请求头 x-admin-actor（看板带 dashboard），没带就记 User-Agent 的头一段（ua:curl、ua:node）。
 * 口令只有一个，这一栏是自报的：用来分清是哪个工具、哪个人调的，防不了拿着口令故意填别的名字。
 * 同一个人十分钟内反复调同一个地址、对着同一个号、回的一样（看板五分钟刷一次）并成一行，记次数和最后一次。
 * 删号时对着他的那几行改成 id 的哈希（log.ts 的 userHash）：谁什么时候看过还查得到，但不再指向一个 id。留一年。
 * 这个文件不碰 Workers 的东西，Node 里能直接测。
 */

/** 留多久。 */
const KEEP_DAYS = 365;
/** 多久以内的同一种请求并成一行。 */
const MERGE_MS = 10 * 60_000;
/** 看板上最多列几行。 */
const MAX_ROWS = 200;

export const AUDIT_MIGRATIONS = defineMigrations("admin_audit", [
  {
    id: 1,
    name: "管理口的审计（谁、什么时候、从哪、调了什么、对着哪个号）",
    up: (sql) => {
      sql`CREATE TABLE IF NOT EXISTS admin_audit (id INTEGER PRIMARY KEY AUTOINCREMENT, first_at TEXT NOT NULL, last_at TEXT NOT NULL, count INTEGER NOT NULL, actor TEXT NOT NULL, ip TEXT NOT NULL, method TEXT NOT NULL, path TEXT NOT NULL, target TEXT, status INTEGER NOT NULL)`;
      sql`CREATE INDEX IF NOT EXISTS admin_audit_last ON admin_audit (last_at)`;
      sql`CREATE INDEX IF NOT EXISTS admin_audit_target ON admin_audit (target)`;
    },
  },
]);

/** 一次管理口请求。 */
export interface AdminAccess {
  actor: string;
  ip: string;
  method: string;
  path: string;
  /** 对着哪个号（?user= 或请求体里的 user）；删号以后是 hash:……。没对着某个号是 null。 */
  target: string | null;
  /** 回的状态码；没有这个地址是 404，抛错是 500。 */
  status: number;
}

export interface AuditRow extends AdminAccess {
  firstAt: string;
  lastAt: string;
  count: number;
}

export interface AuditReport {
  rangeDays: number;
  /** 近 rangeDays 天，最近的在前，最多 MAX_ROWS 行。 */
  rows: AuditRow[];
  /** 近 rangeDays 天被看过的号有几个（不算 null）。 */
  targets: number;
}

export class AuditBook {
  readonly #sql: Sql;

  constructor(sql: Sql) {
    this.#sql = sql;
  }

  /** 记一笔：十分钟内一样的那行加一次，不然新起一行。顺手清掉一年以前的。 */
  record(access: AdminAccess, now = new Date()): void {
    const at = now.toISOString();
    const since = new Date(now.getTime() - MERGE_MS).toISOString();
    const [same] = this.#sql<{ id: number }>`SELECT id FROM admin_audit WHERE last_at >= ${since} AND actor = ${access.actor} AND ip = ${access.ip} AND method = ${access.method} AND path = ${access.path} AND target IS ${access.target} AND status = ${access.status} ORDER BY id DESC LIMIT 1`;
    if (same) this.#sql`UPDATE admin_audit SET last_at = ${at}, count = count + 1 WHERE id = ${same.id}`;
    else this.#sql`INSERT INTO admin_audit (first_at, last_at, count, actor, ip, method, path, target, status) VALUES (${at}, ${at}, 1, ${access.actor}, ${access.ip}, ${access.method}, ${access.path}, ${access.target}, ${access.status})`;
    this.#sql`DELETE FROM admin_audit WHERE last_at < ${new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString()}`;
  }

  /** 近 days 天的记录；给了 target 只看对着这个号的。 */
  report(days: number, target?: string, now = new Date()): AuditReport {
    const rangeDays = Math.min(Math.max(Math.round(days), 1), KEEP_DAYS);
    const since = new Date(now.getTime() - rangeDays * 86_400_000).toISOString();
    const rows = (
      target === undefined
        ? this.#sql<AuditRecord>`SELECT * FROM admin_audit WHERE last_at >= ${since} ORDER BY last_at DESC, id DESC LIMIT ${MAX_ROWS}`
        : this.#sql<AuditRecord>`SELECT * FROM admin_audit WHERE last_at >= ${since} AND target = ${target} ORDER BY last_at DESC, id DESC LIMIT ${MAX_ROWS}`
    ).map(rowOf);
    const [counted] = this.#sql<{ targets: number }>`SELECT COUNT(DISTINCT target) AS targets FROM admin_audit WHERE last_at >= ${since} AND target IS NOT NULL`;
    return { rangeDays, rows, targets: counted?.targets ?? 0 };
  }

  /** 删号：对着他的那几行改成 pseudonym（id 的哈希），记录本身留着。 */
  forget(user: string, pseudonym: string): void {
    this.#sql`UPDATE admin_audit SET target = ${pseudonym} WHERE target = ${user}`;
  }
}

interface AuditRecord {
  first_at: string;
  last_at: string;
  count: number;
  actor: string;
  ip: string;
  method: string;
  path: string;
  target: string | null;
  status: number;
}

function rowOf(record: AuditRecord): AuditRow {
  return { firstAt: record.first_at, lastAt: record.last_at, count: record.count, actor: record.actor, ip: record.ip, method: record.method, path: record.path, target: record.target, status: record.status };
}

/** 谁：x-admin-actor 头（字母、数字和 . _ @ -，最多 40 个），没带或不合格就记 User-Agent 的头一段，都没有是「?」。 */
export function adminActor(headers: Headers): string {
  const declared = headers.get("x-admin-actor")?.trim() ?? "";
  if (/^[\w.@-]{1,40}$/.test(declared)) return declared;
  const agent = /^[\w.-]{1,30}/.exec(headers.get("user-agent")?.trim() ?? "")?.[0];
  return agent ? `ua:${agent}` : "?";
}

/** 对着哪个号：?user= 给了就是它（花费明细里的 user 也可能是评测的名字，一样记），最多 100 个字。 */
export function auditTarget(url: URL): string | null {
  const user = url.searchParams.get("user")?.trim() ?? "";
  return user ? user.slice(0, 100) : null;
}
