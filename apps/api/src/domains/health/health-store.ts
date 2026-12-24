import type { DeviceTokenView, HealthIngestResult, HealthSourceView, HealthStatus } from "@sofy/protocol";
import { defineMigrations } from "@sofy/sql";
import { randomSecret, sha256Hex } from "../../platform/secrets.ts";
import { formatLocalISO } from "../../platform/time.ts";
import { AVERAGED, type DailyRow, type DailyType, type HealthSample, type HealthType, type IngestBatch, MAX_AGE_DAYS, MAX_DEVICE_TOKENS, RETENTION_DAYS, type RejectedSample, SUMMED, dailyTypeOf, healthDay, summarizeSleep } from "./samples.ts";

/** 健康数据的存储：原始数据去重、按本地日期汇总、设备令牌（从 health.ts 拆出来，说明在 samples.ts 开头）。 */

// MARK: 存储

export type { DeviceTokenView, HealthIngestResult, HealthSourceView, HealthStatus };

const TOKEN_PATTERN = /^sfh_([0-9a-f-]{36})_([A-Za-z0-9_-]{43})$/;

/** 设备令牌里的用户 id。格式不对返回 null。 */
export function deviceTokenUser(token: string): string | null {
  return TOKEN_PATTERN.exec(token)?.[1] ?? null;
}

type SampleRow = {
  type: string;
  start: string;
  end: string;
  value: number | null;
  stage: string | null;
  activity: string | null;
  source: string;
};

/** 健康：设备令牌、原始样本、每天的汇总、每个来源最后一次同步。 */
export const HEALTH_MIGRATIONS = defineMigrations("health", [
  {
    id: 0,
    name: "老表登记（原来在构造函数里建）",
    up(sql) {
      sql`CREATE TABLE IF NOT EXISTS health_tokens (id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, label TEXT NOT NULL, created_at TEXT NOT NULL, last_used_at TEXT)`;
      // 去重的键是来源、类型、起止时间：同一段数据推几次只存一份，后推的覆盖先推的。
      sql`CREATE TABLE IF NOT EXISTS health_samples (
        source TEXT NOT NULL,
        type TEXT NOT NULL,
        start TEXT NOT NULL,
        end TEXT NOT NULL,
        value REAL,
        vals TEXT,
        stage TEXT,
        activity TEXT,
        device TEXT,
        day TEXT NOT NULL,
        received_at TEXT NOT NULL,
        PRIMARY KEY (source, type, start, end)
      )`;
      sql`CREATE INDEX IF NOT EXISTS health_samples_day ON health_samples (type, day)`;
      sql`CREATE INDEX IF NOT EXISTS health_samples_start ON health_samples (type, start)`;
      sql`CREATE TABLE IF NOT EXISTS health_daily (
        day TEXT NOT NULL,
        type TEXT NOT NULL,
        source TEXT NOT NULL,
        value REAL NOT NULL,
        min REAL,
        max REAL,
        n INTEGER NOT NULL,
        detail TEXT,
        PRIMARY KEY (day, type, source)
      )`;
      sql`CREATE TABLE IF NOT EXISTS health_sources (source TEXT PRIMARY KEY, device TEXT, last_sync_at TEXT NOT NULL, last_sample_at TEXT, samples INTEGER NOT NULL DEFAULT 0)`;
    },
  },
]);

/** 直接用 Durable Object 的 SqlStorage（和 FileStore 一样），表都以 health_ 开头。 */
export class HealthStore {
  private readonly sql: SqlStorage;

  /** 表由 HEALTH_MIGRATIONS 建。 */
  constructor(sql: SqlStorage) {
    this.sql = sql;
  }

  // MARK: 设备令牌

  /** 发一个新令牌。明文只在这时交出去一次，存的是哈希。 */
  async createToken(userId: string, label: string, now: Date): Promise<{ token: string; view: DeviceTokenView } | null> {
    if (this.listTokens().length >= MAX_DEVICE_TOKENS) return null;
    const token = `sfh_${userId}_${randomSecret()}`;
    const view: DeviceTokenView = { id: crypto.randomUUID(), label, createdAt: now.toISOString(), lastUsedAt: null };
    this.sql.exec("INSERT INTO health_tokens (id, hash, label, created_at) VALUES (?, ?, ?, ?)", view.id, await sha256Hex(token), label, view.createdAt);
    return { token, view };
  }

  /** 核对令牌，对了顺手记下用的时间，返回令牌 id。 */
  async verifyToken(token: string, now: Date): Promise<string | null> {
    const hash = await sha256Hex(token);
    const row = this.sql.exec<{ id: string }>("SELECT id FROM health_tokens WHERE hash = ?", hash).toArray()[0];
    if (!row) return null;
    this.sql.exec("UPDATE health_tokens SET last_used_at = ? WHERE id = ?", now.toISOString(), row.id);
    return row.id;
  }

  listTokens(): DeviceTokenView[] {
    return this.sql
      .exec<{ id: string; label: string; created_at: string; last_used_at: string | null }>("SELECT id, label, created_at, last_used_at FROM health_tokens ORDER BY created_at")
      .toArray()
      .map((row) => ({ id: row.id, label: row.label, createdAt: row.created_at, lastUsedAt: row.last_used_at }));
  }

  revokeToken(id: string): boolean {
    return this.sql.exec("DELETE FROM health_tokens WHERE id = ?", id).rowsWritten > 0;
  }

  /** 设备拿着自己的令牌说"别再用我了"（手表换账号重新配对时）。对不上返回 false。 */
  async revokeByToken(token: string): Promise<boolean> {
    return this.sql.exec("DELETE FROM health_tokens WHERE hash = ?", await sha256Hex(token)).rowsWritten > 0;
  }

  revokeAllTokens(): number {
    return this.sql.exec("DELETE FROM health_tokens").rowsWritten;
  }

  /** 有设备连着：工具页显示已连接，Sofy 拿到 read_health。 */
  isLinked(): boolean {
    return this.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM health_tokens").one().n > 0;
  }

  // MARK: 收数据

  ingest(batch: IngestBatch, rejected: RejectedSample[], timezone: string, now: Date): HealthIngestResult {
    const receivedAt = now.toISOString();
    const touched = new Map<string, { day: string; type: DailyType; source: string }>();
    const days = new Set<string>();
    let latest: string | null = null;
    // 睡眠分期跟着盖住它的那段睡眠算同一天，一夜不会被拆到两天里。
    const sessions = batch.samples.filter((sample) => sample.type === "sleep_session").map((sample) => ({ ...sample, day: healthDay(sample, timezone, batch.timezone) }));
    for (const sample of batch.samples) {
      const day = sample.type === "sleep_stage" ? this.sleepNight(sample, sessions, batch.source) ?? healthDay(sample, timezone, batch.timezone) : healthDay(sample, timezone, batch.timezone);
      this.sql.exec(
        `INSERT INTO health_samples (source, type, start, end, value, vals, stage, activity, device, day, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (source, type, start, end) DO UPDATE SET value = excluded.value, vals = excluded.vals, stage = excluded.stage, activity = excluded.activity, device = excluded.device, received_at = excluded.received_at`,
        batch.source, sample.type, sample.start, sample.end, sample.value, sample.values ? JSON.stringify(sample.values) : null, sample.stage ?? null, sample.activity ?? null, batch.device ?? null, day, receivedAt,
      );
      const type = dailyTypeOf(sample.type);
      if (type) touched.set(`${day}|${type}`, { day, type, source: batch.source });
      days.add(day);
      if (!latest || sample.end > latest) latest = sample.end;
    }
    for (const { day, type, source } of touched.values()) this.rollup(day, type, source);

    const stored = this.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM health_samples WHERE source = ?", batch.source).one().n;
    this.sql.exec(
      `INSERT INTO health_sources (source, device, last_sync_at, last_sample_at, samples) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (source) DO UPDATE SET device = COALESCE(excluded.device, device), last_sync_at = excluded.last_sync_at,
         last_sample_at = MAX(COALESCE(last_sample_at, ''), COALESCE(excluded.last_sample_at, '')), samples = excluded.samples`,
      batch.source, batch.device ?? null, receivedAt, latest, stored,
    );
    this.prune(now);
    return { accepted: batch.samples.length, rejected, days: [...days].sort() };
  }

  /** 盖住这段分期的那段睡眠是哪一天：先找这一批里的，再找以前推过的。 */
  private sleepNight(stage: HealthSample, batchSessions: (HealthSample & { day: string })[], source: string): string | undefined {
    const covering = batchSessions.find((session) => session.start <= stage.start && session.end >= stage.end);
    if (covering) return covering.day;
    return this.sql
      .exec<{ day: string }>("SELECT day FROM health_samples WHERE source = ? AND type = 'sleep_session' AND start <= ? AND end >= ? LIMIT 1", source, stage.start, stage.end)
      .toArray()[0]?.day;
  }

  /** 重算某一天某个类型的汇总。 */
  private rollup(day: string, type: DailyType, source: string) {
    const write = (value: number, min: number | null, max: number | null, n: number, detail: Record<string, number | string> | null) =>
      this.sql.exec(
        `INSERT INTO health_daily (day, type, source, value, min, max, n, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (day, type, source) DO UPDATE SET value = excluded.value, min = excluded.min, max = excluded.max, n = excluded.n, detail = excluded.detail`,
        day, type, source, value, min, max, n, detail ? JSON.stringify(detail) : null,
      );

    if (type === "sleep") {
      const rows = this.sql
        .exec<{ type: string; start: string; end: string; stage: string | null }>(
          "SELECT type, start, end, stage FROM health_samples WHERE source = ? AND day = ? AND type IN ('sleep_stage', 'sleep_session')", source, day)
        .toArray();
      const sleep = summarizeSleep(rows);
      if (sleep) write(sleep.asleep, null, null, rows.length, sleep);
      return;
    }
    if (type === "workout") {
      const rows = this.sql.exec<{ start: string; end: string; value: number | null }>("SELECT start, end, value FROM health_samples WHERE source = ? AND day = ? AND type = 'workout'", source, day).toArray();
      const minutes = rows.reduce((sum, row) => sum + (Date.parse(row.end) - Date.parse(row.start)) / 60_000, 0);
      const kcal = rows.reduce((sum, row) => sum + (row.value ?? 0), 0);
      write(Math.round(minutes), null, null, rows.length, kcal ? { kcal: Math.round(kcal) } : null);
      return;
    }
    if (type === "weight") {
      const last = this.sql.exec<{ value: number }>("SELECT value FROM health_samples WHERE source = ? AND day = ? AND type = 'weight' AND value IS NOT NULL ORDER BY start DESC LIMIT 1", source, day).toArray()[0];
      const n = this.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM health_samples WHERE source = ? AND day = ? AND type = 'weight'", source, day).one().n;
      if (last) write(last.value, null, null, n, null);
      return;
    }
    const aggregate = this.sql
      .exec<{ total: number | null; average: number | null; low: number | null; high: number | null; n: number }>(
        "SELECT SUM(value) AS total, AVG(value) AS average, MIN(value) AS low, MAX(value) AS high, COUNT(*) AS n FROM health_samples WHERE source = ? AND day = ? AND type = ? AND value IS NOT NULL",
        source, day, type)
      .one();
    if (!aggregate.n) return;
    if (SUMMED.includes(type)) write(aggregate.total ?? 0, null, null, aggregate.n, null);
    else if (AVERAGED.includes(type)) write(Math.round((aggregate.average ?? 0) * 10) / 10, aggregate.low, aggregate.high, aggregate.n, null);
  }

  private prune(now: Date) {
    for (const [type, days] of Object.entries(RETENTION_DAYS)) {
      this.sql.exec("DELETE FROM health_samples WHERE type = ? AND start < ?", type, new Date(now.getTime() - days * 86_400_000).toISOString());
    }
    this.sql.exec("DELETE FROM health_samples WHERE start < ?", new Date(now.getTime() - MAX_AGE_DAYS * 86_400_000).toISOString());
  }

  // MARK: 读

  /** 连了手表或手机健康没有（只看令牌，不数样本，每轮回话都要问）。 */
  connected(): boolean {
    return this.listTokens().length > 0;
  }

  /** 推过数据的设备名（「Galaxy Watch7」「iPhone」）。 */
  devices(): string[] {
    return this.sql
      .exec<{ device: string }>("SELECT DISTINCT device FROM health_sources WHERE device IS NOT NULL AND device != ''")
      .toArray()
      .map((row) => row.device);
  }

  status(): HealthStatus {
    const sources = this.sql
      .exec<{ source: string; device: string | null; last_sync_at: string; last_sample_at: string | null; samples: number }>(
        "SELECT source, device, last_sync_at, last_sample_at, samples FROM health_sources ORDER BY last_sync_at DESC")
      .toArray()
      .map((row): HealthSourceView => ({ source: row.source, device: row.device, lastSyncAt: row.last_sync_at, lastSampleAt: row.last_sample_at || null, samples: row.samples }));
    const counts: HealthStatus["counts"] = {};
    for (const row of this.sql.exec<{ type: string; n: number }>("SELECT type, COUNT(*) AS n FROM health_samples GROUP BY type").toArray()) counts[row.type] = row.n;
    const tokens = this.listTokens();
    return { connected: tokens.length > 0, tokens, sources, lastSyncAt: sources[0]?.lastSyncAt ?? null, counts };
  }

  hasData(): boolean {
    return this.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM health_daily").one().n > 0;
  }

  /**
   * from 到 to（含）每天的汇总。同一天同一类型有几个来源时只留一个：累加的取大的（两块表各记了一半时取全的那块），
   * 其余取数据多的那个。
   */
  daily(types: DailyType[], from: string, to: string): DailyRow[] {
    if (!types.length) return [];
    const rows = this.sql
      .exec<{ day: string; type: string; source: string; value: number; min: number | null; max: number | null; n: number; detail: string | null }>(
        `SELECT day, type, source, value, min, max, n, detail FROM health_daily WHERE day >= ? AND day <= ? AND type IN (${types.map(() => "?").join(", ")}) ORDER BY day`,
        from, to, ...types)
      .toArray();
    const best = new Map<string, DailyRow>();
    for (const row of rows) {
      const parsed: DailyRow = { ...row, type: row.type as DailyType, detail: row.detail ? (JSON.parse(row.detail) as Record<string, number | string>) : null };
      const key = `${row.day}|${row.type}`;
      const current = best.get(key);
      const better = !current || (SUMMED.includes(parsed.type) ? parsed.value > current.value : parsed.n > current.n);
      if (better) best.set(key, parsed);
    }
    return [...best.values()];
  }

  /** 某类型最新的一条原始数据。 */
  latest(type: HealthType): SampleRow | undefined {
    return this.sql
      .exec<SampleRow>("SELECT type, start, end, value, stage, activity, source FROM health_samples WHERE type = ? ORDER BY end DESC LIMIT 1", type)
      .toArray()[0];
  }

  /** since 以来哪些小时某个来源加起来过了 atLeast（步数这类累加的）：每小时一个时刻，取整点。看他每天几点开始走动用。 */
  activeHours(type: HealthType, since: Date, atLeast: number): Date[] {
    return this.sql
      .exec<{ hour: string }>(
        "SELECT DISTINCT hour FROM (SELECT source, substr(start, 1, 13) AS hour FROM health_samples WHERE type = ? AND start >= ? GROUP BY source, hour HAVING SUM(value) >= ?) ORDER BY hour",
        type, since.toISOString(), atLeast)
      .toArray()
      .map((row) => new Date(`${row.hour}:00:00Z`));
  }

  /**
   * 某一天（他的本地日期）累加的数按本地钟点分到 24 个小时：长期里排「几点走得多」用。同一小时几个来源取大的（和 daily 一样）。
   * 没有数据的小时不给。
   */
  hourly(type: HealthType, day: string, timezone: string): { hour: number; value: number }[] {
    const rows = this.sql
      .exec<{ source: string; start: string; value: number | null }>("SELECT source, start, value FROM health_samples WHERE type = ? AND day = ?", type, day)
      .toArray();
    const bySource = new Map<string, number[]>();
    for (const row of rows) {
      if (row.value === null) continue;
      const hour = Number(formatLocalISO(new Date(row.start), timezone).slice(11, 13));
      const hours = bySource.get(row.source) ?? Array.from({ length: 24 }, () => 0);
      hours[hour]! += row.value;
      bySource.set(row.source, hours);
    }
    const merged = Array.from({ length: 24 }, (_, hour) => Math.max(0, ...[...bySource.values()].map((hours) => hours[hour]!)));
    return merged.flatMap((value, hour) => (value > 0 ? [{ hour, value: Math.round(value) }] : []));
  }

  workouts(from: string, to: string, limit: number): SampleRow[] {
    return this.sql
      .exec<SampleRow>("SELECT type, start, end, value, stage, activity, source FROM health_samples WHERE type = 'workout' AND day >= ? AND day <= ? ORDER BY start DESC LIMIT ?", from, to, limit)
      .toArray();
  }
}

/** 别的领域（主动、作息）只读健康数据：连没连上、有没有数、按天按小时的数。 */
export type HealthReads = Pick<HealthStore, "status" | "hasData" | "isLinked" | "daily" | "activeHours" | "latest" | "workouts">;
