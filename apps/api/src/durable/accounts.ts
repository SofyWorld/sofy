import { DurableObject } from "cloudflare:workers";
import {
  CODE_TTL_MS,
  DAILY_SENDS_PER_ADDRESS,
  FIXED_SECRET_FAILURES_PER_DAY,
  FIXED_SECRET_FAILURES_PER_IP_HOUR,
  generateCode,
  hashCode,
  HOURLY_SENDS_PER_IP,
  MAX_ATTEMPTS,
  RESEND_INTERVAL_MS,
} from "../domains/accounts/one-time-code.ts";
import { ChannelLinkStore, type ChannelCodeState } from "../domains/channels/store.ts";
import { PairingStore, type PairClaim, type PairKind, type PairPoll, type PairStart } from "../domains/accounts/pairing.ts";
import { runMigrations } from "@sofy/sql";
import { storageDb } from "../platform/migrations.ts";
import { PushOwnerStore } from "../platform/push-devices.ts";
import { ACCOUNTS_MIGRATIONS } from "./schemas.ts";
import { secretMatches } from "../platform/secrets.ts";

/** 发验证码前的检查结果：可以发就带上新码，不能发就说为什么。 */
export type CodeIssue = { ok: true; code: string } | { ok: false; reason: "too_soon"; retryAfterSeconds: number } | { ok: false; reason: "too_many" };

export type CodeCheck = "ok" | "wrong" | "expired";

/** 固定口令：审核号的验证码、测试号暗号，各算各的错误次数。 */
export type FixedSecret = "review" | "test";

/** 同一个 IP 领临时账号的上限：一小时、一天。 */
const ANON_PER_IP_HOUR = 10;
const ANON_PER_IP_DAY = 30;

/**
 * 账号目录：外部身份（苹果账号、邮箱、手机号、测试号）对应到哪个用户 id。全局只有一个实例（名字 "directory"）。
 * 用户的数据都在以用户 id 命名的 SofyAgent 里，这里只记"谁是谁"，以及邮箱、手机登录还没用掉的验证码，
 * 和手表配对、扫码登录电脑时还没输的配对码（见 pairing.ts）。
 */
export class Accounts extends DurableObject<Env> {
  private pairingStores: Partial<Record<PairKind, PairingStore>> = {};
  private channelStore?: ChannelLinkStore;
  private readonly pushOwners: PushOwnerStore;

  /** Telegram、Discord、Slack 的账号对应谁（channels/store.ts）。 */
  private get channels(): ChannelLinkStore {
    return (this.channelStore ??= new ChannelLinkStore(this.ctx.storage.sql));
  }

  private pairing(kind: PairKind): PairingStore {
    return (this.pairingStores[kind] ??= new PairingStore(this.ctx.storage.sql, kind));
  }

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // 表都由迁移建（schemas.ts 的 ACCOUNTS_MIGRATIONS），先跑完再造 store。
    runMigrations(storageDb(ctx.storage), ACCOUNTS_MIGRATIONS);
    this.pushOwners = new PushOwnerStore(ctx.storage.sql);
  }

  /** 这台设备在 userId 上报了推送 token：记成它的，返回原来记着的另一个号（要让那个号忘掉这台），没有就是 null。 */
  claimPushToken(token: string, userId: string): string | null {
    return this.pushOwners.claim(token, userId, new Date());
  }

  /** 他同意过的那一版说明，没同意过是 null。 */
  consentVersion(userId: string): string | null {
    return this.ctx.storage.sql.exec<{ version: string }>("SELECT version FROM consents WHERE user_id = ?", userId).toArray()[0]?.version ?? null;
  }

  /** 记下他同意了哪一版、什么时候。 */
  recordConsent(userId: string, version: string): void {
    this.ctx.storage.sql.exec(
      "INSERT INTO consents (user_id, version, at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET version = excluded.version, at = excluded.at",
      userId,
      version,
      new Date().toISOString(),
    );
  }

  /** 这个身份已经对应的用户 id。 */
  lookup(identity: string): string | null {
    const rows = this.ctx.storage.sql.exec<{ user_id: string }>("SELECT user_id FROM identities WHERE identity = ?", identity).toArray();
    return rows[0]?.user_id ?? null;
  }

  /** 这个身份还没对应谁，就对应到 userId；已经有了就用原来的。返回最终的用户 id。 */
  claim(identity: string, userId: string): string {
    const existing = this.lookup(identity);
    if (existing) return existing;
    this.ctx.storage.sql.exec("INSERT INTO identities (identity, user_id, created_at) VALUES (?, ?, ?)", identity, userId, new Date().toISOString());
    return userId;
  }

  /** 删号：这个用户接过的所有身份都解绑，之后用同一个邮箱、手机、苹果账号来是一个新号。 */
  release(userId: string): number {
    this.ctx.storage.sql.exec("DELETE FROM consents WHERE user_id = ?", userId);
    this.pushOwners.forgetUser(userId);
    return this.ctx.storage.sql.exec("DELETE FROM identities WHERE user_id = ?", userId).rowsWritten;
  }

  /** 要给这个身份发一个新码：先过频率限制，过了就生成、存哈希，把明文交回去发送。 */
  async issueCode(identity: string, ip: string | null): Promise<CodeIssue> {
    const now = Date.now();
    const sql = this.ctx.storage.sql;
    sql.exec("DELETE FROM code_sends WHERE sent_at < ?", now - 86_400_000);
    sql.exec("DELETE FROM codes WHERE expires_at < ?", now);

    const last = sql.exec<{ sent_at: number }>("SELECT MAX(sent_at) AS sent_at FROM code_sends WHERE key = ?", identity).toArray()[0]?.sent_at;
    if (last && now - last < RESEND_INTERVAL_MS) {
      return { ok: false, reason: "too_soon", retryAfterSeconds: Math.ceil((RESEND_INTERVAL_MS - (now - last)) / 1000) };
    }
    const sentToday = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM code_sends WHERE key = ?", identity).one().n;
    const ipKey = ip ? `ip:${ip}` : null;
    const sentFromIp = ipKey ? sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM code_sends WHERE key = ? AND sent_at > ?", ipKey, now - 3_600_000).one().n : 0;
    if (sentToday >= DAILY_SENDS_PER_ADDRESS || sentFromIp >= HOURLY_SENDS_PER_IP) return { ok: false, reason: "too_many" };

    const code = generateCode();
    sql.exec(
      "INSERT INTO codes (identity, code_hash, expires_at, attempts) VALUES (?, ?, ?, 0) ON CONFLICT (identity) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0",
      identity,
      await hashCode(identity, code),
      now + CODE_TTL_MS,
    );
    sql.exec("INSERT INTO code_sends (key, sent_at) VALUES (?, ?)", identity, now);
    if (ipKey) sql.exec("INSERT INTO code_sends (key, sent_at) VALUES (?, ?)", ipKey, now);
    return { ok: true, code };
  }

  /**
   * 领临时账号前的限频（防批量注册刷试用）：同一个 IP 一小时最多 ANON_PER_IP_HOUR 个、一天最多 ANON_PER_IP_DAY 个。
   * 正常人一台手机装一次领一个，宿舍、公司共用出口时一天几十个也够。没有 IP（本机调试）不限。
   */
  allowAnonymous(ip: string | null): boolean {
    if (!ip) return true;
    const now = Date.now();
    const sql = this.ctx.storage.sql;
    sql.exec("DELETE FROM code_sends WHERE sent_at < ?", now - 86_400_000);
    const key = `anon:${ip}`;
    const lastHour = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM code_sends WHERE key = ? AND sent_at > ?", key, now - 3_600_000).one().n;
    const lastDay = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM code_sends WHERE key = ?", key).one().n;
    if (lastHour >= ANON_PER_IP_HOUR || lastDay >= ANON_PER_IP_DAY) return false;
    sql.exec("INSERT INTO code_sends (key, sent_at) VALUES (?, ?)", key, now);
    return true;
  }

  /** 码没发出去（邮件、短信服务报错）：作废这个码，也不算一次发送，他可以马上重试。 */
  withdrawCode(identity: string): void {
    this.ctx.storage.sql.exec("DELETE FROM codes WHERE identity = ?", identity);
    this.ctx.storage.sql.exec("DELETE FROM code_sends WHERE rowid IN (SELECT rowid FROM code_sends WHERE key = ? ORDER BY sent_at DESC LIMIT 1)", identity);
  }

  // MARK: 配对：手表（health）和扫码登录电脑（login），见 pairing.ts

  startPair(device: string, ip: string | null, kind: PairKind = "health"): Promise<PairStart> {
    return this.pairing(kind).start(device, ip, Date.now());
  }

  pollPair(secret: string, kind: PairKind = "health"): Promise<PairPoll> {
    return this.pairing(kind).poll(secret, Date.now());
  }

  claimPair(code: string, userId: string, kind: PairKind = "health"): PairClaim {
    return this.pairing(kind).claim(code, userId, Date.now());
  }

  bindPair(id: string, userId: string, token: string, kind: PairKind = "health"): boolean {
    return this.pairing(kind).bind(id, userId, token, Date.now());
  }

  releasePair(id: string, userId: string, kind: PairKind = "health"): void {
    this.pairing(kind).release(id, userId);
  }

  forgetPairs(userId: string): void {
    this.pairing("health").forgetUser(userId);
    this.pairing("login").forgetUser(userId);
    this.channels.forgetUser(userId);
  }

  /** 排查用（经 /admin/users）：登记过的账号 id。匿名账号没有身份，不在这里。 */
  async userIds(): Promise<string[]> {
    return this.ctx.storage.sql.exec<{ user_id: string }>("SELECT DISTINCT user_id FROM identities").toArray().map((row) => row.user_id);
  }

  /**
   * 花费看板按账号列时显示的名字：邮箱照写，手机号中间打码，苹果、谷歌只写是哪种，测试号标出来。
   * 一个账号可能接了好几种身份，都列上。匿名账号没登记，不在结果里。
   */
  async labels(userIds: string[]): Promise<Record<string, { label: string; test: boolean }>> {
    const wanted = new Set(userIds);
    const rows = this.ctx.storage.sql.exec<{ identity: string; user_id: string }>("SELECT identity, user_id FROM identities ORDER BY created_at").toArray();
    const grouped = new Map<string, string[]>();
    for (const row of rows) if (wanted.has(row.user_id)) grouped.set(row.user_id, [...(grouped.get(row.user_id) ?? []), row.identity]);
    const out: Record<string, { label: string; test: boolean }> = {};
    for (const [userId, identities] of grouped) {
      out[userId] = { label: identities.map(describeIdentity).join("，"), test: identities.some((identity) => identity.startsWith("test:")) };
    }
    return out;
  }

  /**
   * 核对固定口令（见 one-time-code.ts 里的次数上限）。错得太多就不核对，直接回 too_many。
   * 先记下一次错、核对对了再划掉：同时进来的请求在核对前都已经算进次数，没法趁空当多试。
   */
  async checkFixedSecret(secret: FixedSecret, given: string, expected: string | undefined, ip: string | null): Promise<"ok" | "wrong" | "too_many"> {
    const now = Date.now();
    const sql = this.ctx.storage.sql;
    sql.exec("DELETE FROM secret_failures WHERE at < ?", now - 86_400_000);
    const ipKey = ip ? `${secret}:ip:${ip}` : null;
    const failedToday = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM secret_failures WHERE key = ?", secret).one().n;
    const failedFromIp = ipKey ? sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM secret_failures WHERE key = ? AND at > ?", ipKey, now - 3_600_000).one().n : 0;
    if (failedToday >= FIXED_SECRET_FAILURES_PER_DAY || failedFromIp >= FIXED_SECRET_FAILURES_PER_IP_HOUR) return "too_many";
    const keys = ipKey ? [secret, ipKey] : [secret];
    for (const key of keys) sql.exec("INSERT INTO secret_failures (key, at) VALUES (?, ?)", key, now);
    if (!(await secretMatches(given, expected))) return "wrong";
    for (const key of keys) sql.exec("DELETE FROM secret_failures WHERE rowid IN (SELECT rowid FROM secret_failures WHERE key = ? AND at = ? LIMIT 1)", key, now);
    return "ok";
  }

  /** 核对验证码。对了就用掉；错满 MAX_ATTEMPTS 次作废。 */
  async checkCode(identity: string, code: string): Promise<CodeCheck> {
    const sql = this.ctx.storage.sql;
    const row = sql.exec<{ code_hash: string; expires_at: number; attempts: number }>("SELECT code_hash, expires_at, attempts FROM codes WHERE identity = ?", identity).toArray()[0];
    if (!row || row.expires_at < Date.now() || row.attempts >= MAX_ATTEMPTS) return "expired";
    if ((await hashCode(identity, code)) === row.code_hash) {
      sql.exec("DELETE FROM codes WHERE identity = ?", identity);
      return "ok";
    }
    sql.exec("UPDATE codes SET attempts = attempts + 1 WHERE identity = ?", identity);
    return row.attempts + 1 >= MAX_ATTEMPTS ? "expired" : "wrong";
  }

  // MARK: 别的聊天软件（channels/）

  issueChannelCode(channel: string, userId: string): string | null {
    return this.channels.issue(channel, userId, Date.now());
  }

  claimChannelCode(channel: string, code: string, externalId: string): string | null {
    return this.channels.claim(channel, code, externalId, Date.now());
  }

  channelCodeState(code: string): ChannelCodeState {
    return this.channels.state(code, Date.now());
  }

  channelUser(channel: string, externalId: string): string | null {
    return this.channels.user(channel, externalId);
  }

  unlinkChannel(channel: string, userId: string): void {
    this.channels.unlink(channel, userId);
  }
}

/** 身份写成人看得懂的一小段，见 Accounts.labels。 */
function describeIdentity(identity: string): string {
  const [kind, ...rest] = identity.split(":");
  const value = rest.join(":");
  switch (kind) {
    case "email":
      return value;
    case "phone":
      return value.replace(/^(\+86)?(\d{3})\d{4}(\d{4})$/, "$2****$3");
    case "apple":
      return "苹果账号";
    case "google":
      return "谷歌账号";
    case "test":
      return "测试号";
    default:
      return kind ?? identity;
  }
}
