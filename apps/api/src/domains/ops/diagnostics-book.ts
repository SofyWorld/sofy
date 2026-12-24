import type { Sql } from "@sofy/sql";
import type { DailyMetrics, DiagnosticKind, DiagnosticRecord, ParsedDiagnostics } from "./diagnostics.ts";
import { defineMigrations } from "@sofy/sql";

/**
 * 崩溃和卡顿的账：iPhone 交上来的诊断（diagnostics.ts 认好的记录）记在这里，按签名合起来，看板 /admin/spend 上看，
 * 全局一本，和花费放在同一个实例里。
 * 账号只记 id 的哈希（log.ts 的 userHash），删号时按哈希删。这个文件不碰 Workers 的东西，Node 里能直接测。
 */

/** 留多久。 */
const KEEP_DAYS = 90;
/** 看板上最多列几组。 */
const MAX_GROUPS = 50;

export const DIAGNOSTICS_MIGRATIONS = defineMigrations("diagnostics", [
  {
    id: 1,
    name: "崩溃和卡顿、每天的指标、签名第一次出现的时间",
    up: (sql) => {
      sql`CREATE TABLE IF NOT EXISTS diagnostics (id TEXT PRIMARY KEY, user_hash TEXT NOT NULL, kind TEXT NOT NULL, at TEXT NOT NULL, received_at TEXT NOT NULL, signature TEXT NOT NULL, title TEXT NOT NULL, app TEXT NOT NULL, build TEXT NOT NULL, os TEXT NOT NULL, device TEXT NOT NULL, frames TEXT NOT NULL, detail TEXT NOT NULL)`;
      sql`CREATE INDEX IF NOT EXISTS diagnostics_signature ON diagnostics (signature, at)`;
      sql`CREATE INDEX IF NOT EXISTS diagnostics_received ON diagnostics (received_at)`;
      sql`CREATE INDEX IF NOT EXISTS diagnostics_user ON diagnostics (user_hash)`;
      sql`CREATE TABLE IF NOT EXISTS diagnostic_signatures (signature TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, first_at TEXT NOT NULL, alerted_at TEXT)`;
      sql`CREATE TABLE IF NOT EXISTS diagnostic_days (id TEXT PRIMARY KEY, user_hash TEXT NOT NULL, day TEXT NOT NULL, received_at TEXT NOT NULL, app TEXT NOT NULL, build TEXT NOT NULL, os TEXT NOT NULL, device TEXT NOT NULL, launch_ms INTEGER, resume_ms INTEGER, hangs INTEGER, hang_p90_ms INTEGER, peak_memory_mb INTEGER, exits_normal INTEGER, exits_abnormal INTEGER, exit_reasons TEXT)`;
      sql`CREATE INDEX IF NOT EXISTS diagnostic_days_day ON diagnostic_days (day)`;
      sql`CREATE INDEX IF NOT EXISTS diagnostic_days_user ON diagnostic_days (user_hash)`;
    },
  },
]);

export interface DiagnosticGroup {
  signature: string;
  kind: DiagnosticKind;
  title: string;
  count: number;
  /** 几个号遇到过。 */
  users: number;
  /** 出在哪几个版本（「0.1.0 (123)」）、哪几种机型，新的在前。 */
  versions: string[];
  devices: string[];
  /** 这个签名第一次出现、最近一次发生。 */
  firstAt: string;
  lastAt: string;
  /** 最近那一次的调用栈。 */
  frames: string[];
  detail: Record<string, number | string>;
}

export interface VersionHealth {
  version: string;
  crashes: number;
  hangs: number;
  /** 报过诊断或指标的号。 */
  users: number;
  /** 每天的指标：几份（一台设备一天一份），启动耗时和峰值内存的中位数，前台退出加起来。 */
  deviceDays: number;
  launchP50Ms: number | null;
  peakMemoryP50MB: number | null;
  hangs90Ms: number | null;
  exitsNormal: number;
  exitsAbnormal: number;
  exitReasons: Record<string, number>;
}

export interface DiagnosticsReport {
  rangeDays: number;
  totals: Record<DiagnosticKind, number>;
  groups: DiagnosticGroup[];
  versions: VersionHealth[];
}

export interface NewSignature {
  signature: string;
  title: string;
  count: number;
  versions: string[];
}

type GroupRow = { signature: string; kind: DiagnosticKind; title: string; count: number; users: number; first_at: string | null; last_at: string; versions: string; devices: string };

export class DiagnosticsBook {
  #sql: Sql;

  constructor(sql: Sql) {
    this.#sql = sql;
  }

  /** 记下一批（同一个 id 交过的不再记），返回新记了几条。顺手清掉 KEEP_DAYS 以前的。 */
  record(userHash: string, parsed: ParsedDiagnostics, now = new Date()): { reports: number; days: number } {
    const received = now.toISOString();
    let reports = 0;
    let days = 0;
    for (const report of parsed.reports) reports += this.#insertReport(userHash, report, received);
    for (const day of parsed.days) days += this.#insertDay(userHash, day, received);
    const cutoff = new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString();
    this.#sql`DELETE FROM diagnostics WHERE received_at < ${cutoff}`;
    this.#sql`DELETE FROM diagnostic_days WHERE received_at < ${cutoff}`;
    return { reports, days };
  }

  #insertReport(userHash: string, report: DiagnosticRecord, received: string): number {
    const inserted = this.#sql<{ id: string }>`INSERT INTO diagnostics (id, user_hash, kind, at, received_at, signature, title, app, build, os, device, frames, detail)
      VALUES (${report.id}, ${userHash}, ${report.kind}, ${report.at}, ${received}, ${report.signature}, ${report.title}, ${report.app}, ${report.build}, ${report.os}, ${report.device}, ${JSON.stringify(report.frames)}, ${JSON.stringify(report.detail)})
      ON CONFLICT (id) DO NOTHING RETURNING id`;
    if (!inserted.length) return 0;
    this.#sql`INSERT INTO diagnostic_signatures (signature, kind, title, first_at) VALUES (${report.signature}, ${report.kind}, ${report.title}, ${received}) ON CONFLICT (signature) DO NOTHING`;
    return 1;
  }

  #insertDay(userHash: string, day: DailyMetrics, received: string): number {
    const inserted = this.#sql<{ id: string }>`INSERT INTO diagnostic_days (id, user_hash, day, received_at, app, build, os, device, launch_ms, resume_ms, hangs, hang_p90_ms, peak_memory_mb, exits_normal, exits_abnormal, exit_reasons)
      VALUES (${day.id}, ${userHash}, ${day.day}, ${received}, ${day.app}, ${day.build}, ${day.os}, ${day.device}, ${day.launchMs ?? null}, ${day.resumeMs ?? null}, ${day.hangs ?? null}, ${day.hangP90Ms ?? null}, ${day.peakMemoryMB ?? null}, ${day.exitsNormal ?? null}, ${day.exitsAbnormal ?? null}, ${day.exitReasons ? JSON.stringify(day.exitReasons) : null})
      ON CONFLICT (id) DO NOTHING RETURNING id`;
    return inserted.length;
  }

  /** 删号、清空数据：这个号交过的诊断和指标都删掉（签名本身不带他的东西，留着）。 */
  forget(userHash: string): void {
    this.#sql`DELETE FROM diagnostics WHERE user_hash = ${userHash}`;
    this.#sql`DELETE FROM diagnostic_days WHERE user_hash = ${userHash}`;
  }

  report(rangeDays: number, now = new Date()): DiagnosticsReport {
    const days = Math.min(Math.max(Math.round(rangeDays), 1), KEEP_DAYS);
    const since = new Date(now.getTime() - days * 86_400_000).toISOString();
    const totals: Record<DiagnosticKind, number> = { crash: 0, hang: 0, cpu: 0, disk: 0, launch: 0 };
    for (const row of this.#sql<{ kind: DiagnosticKind; n: number }>`SELECT kind, COUNT(*) AS n FROM diagnostics WHERE at >= ${since} GROUP BY kind`) totals[row.kind] = row.n;

    const rows = this.#sql<GroupRow>`SELECT d.signature AS signature, d.kind AS kind, MAX(d.title) AS title, COUNT(*) AS count, COUNT(DISTINCT d.user_hash) AS users,
        s.first_at AS first_at, MAX(d.at) AS last_at, json_group_array(DISTINCT d.app || ' (' || d.build || ')') AS versions, json_group_array(DISTINCT d.device) AS devices
      FROM diagnostics d LEFT JOIN diagnostic_signatures s ON s.signature = d.signature
      WHERE d.at >= ${since} GROUP BY d.signature ORDER BY (d.kind = 'crash') DESC, count DESC, last_at DESC LIMIT ${MAX_GROUPS}`;
    const groups = rows.map((row): DiagnosticGroup => {
      const [latest] = this.#sql<{ frames: string; detail: string }>`SELECT frames, detail FROM diagnostics WHERE signature = ${row.signature} ORDER BY at DESC LIMIT 1`;
      return {
        signature: row.signature,
        kind: row.kind,
        title: row.title,
        count: row.count,
        users: row.users,
        versions: jsonList(row.versions).sort((a, b) => b.localeCompare(a, "en", { numeric: true })),
        devices: jsonList(row.devices).sort(),
        firstAt: row.first_at ?? row.last_at,
        lastAt: row.last_at,
        frames: latest ? (JSON.parse(latest.frames) as string[]) : [],
        detail: latest ? (JSON.parse(latest.detail) as Record<string, number | string>) : {},
      };
    });
    return { rangeDays: days, totals, groups, versions: this.#versions(since) };
  }

  /** 按版本：崩溃、卡顿几次，每天的指标（中位数和加起来）。新的版本在前。 */
  #versions(since: string): VersionHealth[] {
    const health = new Map<string, VersionHealth & { usersSet: Set<string>; launch: number[]; memory: number[]; hang90: number[] }>();
    const entry = (version: string) => {
      let found = health.get(version);
      if (!found) {
        found = { version, crashes: 0, hangs: 0, users: 0, deviceDays: 0, launchP50Ms: null, peakMemoryP50MB: null, hangs90Ms: null, exitsNormal: 0, exitsAbnormal: 0, exitReasons: {}, usersSet: new Set(), launch: [], memory: [], hang90: [] };
        health.set(version, found);
      }
      return found;
    };
    for (const row of this.#sql<{ version: string; kind: DiagnosticKind; user_hash: string }>`SELECT app || ' (' || build || ')' AS version, kind, user_hash FROM diagnostics WHERE at >= ${since}`) {
      const version = entry(row.version);
      if (row.kind === "crash") version.crashes += 1;
      if (row.kind === "hang") version.hangs += 1;
      version.usersSet.add(row.user_hash);
    }
    const daySince = since.slice(0, 10);
    for (const row of this.#sql<{ version: string; user_hash: string; launch_ms: number | null; peak_memory_mb: number | null; hang_p90_ms: number | null; exits_normal: number | null; exits_abnormal: number | null; exit_reasons: string | null }>`SELECT app || ' (' || build || ')' AS version, user_hash, launch_ms, peak_memory_mb, hang_p90_ms, exits_normal, exits_abnormal, exit_reasons FROM diagnostic_days WHERE day >= ${daySince}`) {
      const version = entry(row.version);
      version.deviceDays += 1;
      version.usersSet.add(row.user_hash);
      if (row.launch_ms !== null) version.launch.push(row.launch_ms);
      if (row.peak_memory_mb !== null) version.memory.push(row.peak_memory_mb);
      if (row.hang_p90_ms !== null) version.hang90.push(row.hang_p90_ms);
      version.exitsNormal += row.exits_normal ?? 0;
      version.exitsAbnormal += row.exits_abnormal ?? 0;
      for (const [reason, count] of Object.entries(row.exit_reasons ? (JSON.parse(row.exit_reasons) as Record<string, number>) : {})) version.exitReasons[reason] = (version.exitReasons[reason] ?? 0) + count;
    }
    return [...health.values()]
      .map(({ usersSet, launch, memory, hang90, ...rest }) => ({ ...rest, users: usersSet.size, launchP50Ms: median(launch), peakMemoryP50MB: median(memory), hangs90Ms: median(hang90) }))
      .sort((a, b) => b.version.localeCompare(a.version, "en", { numeric: true }))
      .slice(0, 12);
  }

  /** 还没推过的新签名（这几种）：第一次出现以后没提醒过的。推出去了再 markAlerted，没推（一小时内推过）下次接着算。 */
  newSignatures(kinds: DiagnosticKind[] = ["crash"]): NewSignature[] {
    const rows = this.#sql<{ signature: string; title: string; kind: string }>`SELECT signature, title, kind FROM diagnostic_signatures WHERE alerted_at IS NULL ORDER BY first_at`;
    return rows
      .filter((row) => (kinds as string[]).includes(row.kind))
      .map((row) => {
        const versions = this.#sql<{ version: string }>`SELECT DISTINCT app || ' (' || build || ')' AS version FROM diagnostics WHERE signature = ${row.signature}`.map((entry) => entry.version);
        const count = this.#sql<{ n: number }>`SELECT COUNT(*) AS n FROM diagnostics WHERE signature = ${row.signature}`[0]?.n ?? 0;
        return { signature: row.signature, title: row.title, count, versions };
      });
  }

  markAlerted(signatures: string[], now = new Date()): void {
    for (const signature of signatures) this.#sql`UPDATE diagnostic_signatures SET alerted_at = ${now.toISOString()} WHERE signature = ${signature}`;
  }
}

/** json_group_array 出来的字符串数组（机型代号里有逗号，不能用 group_concat）。 */
function jsonList(value: string | null): string[] {
  if (!value) return [];
  const parsed: unknown = JSON.parse(value);
  return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string" && item.length > 0) : [];
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}
