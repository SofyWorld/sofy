import { randomSecret, sha256Hex } from "../../platform/secrets.ts";
import { defineMigrations } from "@sofy/sql";

/**
 * 手表配对：像电视登录那样，手表上显示一串短码，他在手机 Sofy 的「健康数据」里输进去，
 * 手表就拿到自己的设备令牌，不用复制粘贴。
 *
 * 1. 手表 POST /v1/health/pair/start：拿到 6 位码和一个只有手表知道的 secret，10 分钟内有效。
 * 2. 他在 App 里输码（POST /v1/health/pair/claim，带登录 token）：后端在他的 SofyAgent 里发一个设备令牌，挂到这个码上。
 * 3. 手表拿 secret 轮询（GET /v1/health/pair/poll）：绑上了就把令牌交给手表，只交这一次，码随即作废。
 *
 * 扫码登录电脑走同一套：网页版、Windows 版显示码和二维码，他用已经登录的手机扫一下或输码
 * （/auth/pair/*），电脑拿到的是登录 token。两种码分表存（kind），手表的码登录不了电脑，反过来也一样。
 *
 * 等配对的码是全局的，存在 Accounts（"directory"）里，这里只管表和规则。secret 只存哈希；
 * 令牌明文在"已绑上、设备还没取走"的那一小会儿里存着，取走就删，最多留到码过期。
 */

/** 码用的字：去掉 0/O、1/I/L 这种容易看错的。 */
export const PAIR_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const PAIR_CODE_LENGTH = 6;
export const PAIR_TTL_MS = 10 * 60_000;
/** 同一个 IP 一小时最多开几次配对。 */
export const PAIR_STARTS_PER_IP_HOUR = 10;
/** 同一个账号一小时最多输错几次码，防止撞码。 */
export const PAIR_FAILED_CLAIMS_PER_HOUR = 10;

export function generatePairCode(random: (bound: number) => number = randomBelow): string {
  return Array.from({ length: PAIR_CODE_LENGTH }, () => PAIR_ALPHABET[random(PAIR_ALPHABET.length)]).join("");
}

/** 他输的码：去掉空格、横线，转大写。不像我们发的码返回 null。 */
export function normalizePairCode(raw: string): string | null {
  const code = raw.toUpperCase().replace(/[\s-]/g, "");
  return code.length === PAIR_CODE_LENGTH && [...code].every((char) => PAIR_ALPHABET.includes(char)) ? code : null;
}

function randomBelow(bound: number): number {
  // 拒绝采样，避免取模偏差。
  const limit = Math.floor(0x1_0000_0000 / bound) * bound;
  const buffer = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buffer);
    if (buffer[0]! < limit) return buffer[0]! % bound;
  }
}

/** health：手表拿健康数据的设备令牌；login：电脑、网页拿登录 token。 */
/** 两种码分表存：手表配对（health）、扫码登录电脑（login）。加一种要在 PAIRING_MIGRATIONS 里给它建表。 */
export const PAIR_KINDS = ["health", "login"] as const;
export type PairKind = (typeof PAIR_KINDS)[number];

export type PairStart = { ok: true; code: string; secret: string; expiresAt: string } | { ok: false; reason: "too_many" };

/** 设备轮询的结果。bound 只出现一次，之后这个码就没了。 */
export type PairPoll = { status: "pending"; expiresAt: string } | { status: "bound"; token: string } | { status: "expired" };

/** 输码的第一步：认出这个码，先占住（别人不能同时用），交回设备报的名字。 */
export type PairClaim = { ok: true; id: string; device: string } | { ok: false; reason: "not_found" | "too_many" };

type PairRow = { id: string; device: string; expires_at: number; status: string; token: string | null };

/** 配对码的表（Accounts 里）：每种码一张码表、一张限频的记录（PAIR_KINDS）。 */
export const PAIRING_MIGRATIONS = defineMigrations("pairing", [
  {
    id: 0,
    name: "老表登记（原来在构造函数里建）",
    up(sql) {
      // status：pending 等他输码；claiming 输了码、正在发令牌；bound 令牌发好了等设备取。
      sql`CREATE TABLE IF NOT EXISTS health_pairs (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        secret_hash TEXT NOT NULL UNIQUE,
        device TEXT NOT NULL,
        status TEXT NOT NULL,
        user_id TEXT,
        token TEXT,
        expires_at INTEGER NOT NULL
      )`;
      sql`CREATE TABLE IF NOT EXISTS health_pair_events (key TEXT NOT NULL, at INTEGER NOT NULL)`;
      sql`CREATE INDEX IF NOT EXISTS health_pair_events_key ON health_pair_events (key, at)`;
      sql`CREATE TABLE IF NOT EXISTS login_pairs (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        secret_hash TEXT NOT NULL UNIQUE,
        device TEXT NOT NULL,
        status TEXT NOT NULL,
        user_id TEXT,
        token TEXT,
        expires_at INTEGER NOT NULL
      )`;
      sql`CREATE TABLE IF NOT EXISTS login_pair_events (key TEXT NOT NULL, at INTEGER NOT NULL)`;
      sql`CREATE INDEX IF NOT EXISTS login_pair_events_key ON login_pair_events (key, at)`;
    },
  },
]);

export class PairingStore {
  private readonly sql: SqlStorage;
  private readonly pairs: string;
  private readonly events: string;

  constructor(sql: SqlStorage, kind: PairKind = "health") {
    this.sql = sql;
    // 表由 PAIRING_MIGRATIONS 建（Accounts 起来时跑）。
    this.pairs = `${kind}_pairs`;
    this.events = `${kind}_pair_events`;
  }

  private sweep(now: number) {
    this.sql.exec(`DELETE FROM ${this.pairs} WHERE expires_at < ?`, now);
    this.sql.exec(`DELETE FROM ${this.events} WHERE at < ?`, now - 3_600_000);
  }

  private count(key: string, now: number): number {
    return this.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM ${this.events} WHERE key = ? AND at > ?`, key, now - 3_600_000).one().n;
  }

  async start(device: string, ip: string | null, now: number): Promise<PairStart> {
    this.sweep(now);
    const ipKey = `start:${ip ?? "unknown"}`;
    if (this.count(ipKey, now) >= PAIR_STARTS_PER_IP_HOUR) return { ok: false, reason: "too_many" };
    this.sql.exec(`INSERT INTO ${this.events} (key, at) VALUES (?, ?)`, ipKey, now);

    let code = generatePairCode();
    while (this.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM ${this.pairs} WHERE code = ?`, code).one().n > 0) code = generatePairCode();
    const secret = randomSecret();
    const expiresAt = now + PAIR_TTL_MS;
    this.sql.exec(
      `INSERT INTO ${this.pairs} (id, code, secret_hash, device, status, expires_at) VALUES (?, ?, ?, ?, 'pending', ?)`,
      crypto.randomUUID(), code, await sha256Hex(secret), device, expiresAt,
    );
    return { ok: true, code, secret, expiresAt: new Date(expiresAt).toISOString() };
  }

  async poll(secret: string, now: number): Promise<PairPoll> {
    this.sweep(now);
    const row = this.sql.exec<PairRow>(`SELECT id, device, expires_at, status, token FROM ${this.pairs} WHERE secret_hash = ?`, await sha256Hex(secret)).toArray()[0];
    if (!row) return { status: "expired" };
    if (row.status === "bound" && row.token) {
      this.sql.exec(`DELETE FROM ${this.pairs} WHERE id = ?`, row.id);
      return { status: "bound", token: row.token };
    }
    return { status: "pending", expiresAt: new Date(row.expires_at).toISOString() };
  }

  claim(rawCode: string, userId: string, now: number): PairClaim {
    this.sweep(now);
    const failKey = `claim:${userId}`;
    if (this.count(failKey, now) >= PAIR_FAILED_CLAIMS_PER_HOUR) return { ok: false, reason: "too_many" };
    const code = normalizePairCode(rawCode);
    const row = code ? this.sql.exec<PairRow>(`SELECT id, device, expires_at, status, token FROM ${this.pairs} WHERE code = ? AND status = 'pending'`, code).toArray()[0] : undefined;
    if (!row) {
      this.sql.exec(`INSERT INTO ${this.events} (key, at) VALUES (?, ?)`, failKey, now);
      return { ok: false, reason: "not_found" };
    }
    this.sql.exec(`UPDATE ${this.pairs} SET status = 'claiming', user_id = ? WHERE id = ?`, userId, row.id);
    return { ok: true, id: row.id, device: row.device };
  }

  /** 令牌发好了：挂到码上等设备来取。码在这期间过期了返回 false，调用方要作废刚发的令牌。 */
  bind(id: string, userId: string, token: string, now: number): boolean {
    return this.sql.exec(`UPDATE ${this.pairs} SET status = 'bound', token = ? WHERE id = ? AND user_id = ? AND status = 'claiming' AND expires_at >= ?`, token, id, userId, now).rowsWritten > 0;
  }

  /** 发令牌没成（比如设备满了）：放回去，他断开一台以后还能用这个码。 */
  release(id: string, userId: string): void {
    this.sql.exec(`UPDATE ${this.pairs} SET status = 'pending', user_id = NULL WHERE id = ? AND user_id = ? AND status = 'claiming'`, id, userId);
  }

  /** 清空数据、删号：这个人还没被设备取走的配对（里面有令牌）一起删掉。 */
  forgetUser(userId: string): void {
    this.sql.exec(`DELETE FROM ${this.pairs} WHERE user_id = ?`, userId);
  }
}
