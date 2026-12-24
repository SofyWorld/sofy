import { log } from "./log.ts";

/**
 * 限流。两样：
 *
 * - HTTP：拍照识别、点菜、传文件、念字这几个花钱或占地方的地址，用 Workers 的 Rate Limiting 绑定按号算（wrangler.jsonc 的 ratelimits）。
 *   绑定是每个机房各算各的，数不精确，挡的是刷，不是正常用。没配绑定（Node 里的测试）或者绑定自己出错时一律放行：限流坏了不能挡住他用。
 * - WebSocket：每条连接、每个号各一个令牌桶（`TokenBucket`），在他自己的 SofyAgent 里算，所以「每个号」天然就是这个实例。
 *   会让模型开口的消息（说话、重试、拍一下）另有一个更紧的桶。实例休眠醒来桶是满的，这也没关系：挡的是一秒几十条的刷法。
 *
 * 数字定得宽：正常的人怎么点都碰不到，碰到了只会是脚本或者 App 自己的循环 bug。
 */

/** HTTP 上按号限流的几个绑定（名字和 wrangler.jsonc 的 ratelimits 一样）。 */
export type HttpLimitBinding = "SCAN_LIMIT" | "FILE_LIMIT" | "TTS_LIMIT";

/** 这个号这次还能不能调。绑定没配或者出错时放行（记一行）。 */
export async function withinHttpLimit(env: Partial<Record<HttpLimitBinding, RateLimit>>, binding: HttpLimitBinding, userId: string): Promise<boolean> {
  const limiter = env[binding];
  if (!limiter) return true;
  try {
    const { success } = await limiter.limit({ key: userId });
    if (!success) log.warn("limits.http_limited", { user: userId, binding });
    return success;
  } catch (error) {
    log.warn("limits.http_check_failed", { user: userId, binding }, error);
    return true;
  }
}

/** 一个令牌桶：最多攒 capacity 个，每秒回 perSecond 个；拿一个是一条消息。时间从外面传进来，测试好拨。 */
export class TokenBucket {
  readonly capacity: number;
  readonly perSecond: number;
  private tokens: number;
  private updatedAt: number;

  constructor(capacity: number, perSecond: number, now: number) {
    this.capacity = capacity;
    this.perSecond = perSecond;
    this.tokens = capacity;
    this.updatedAt = now;
  }

  /** 拿一个。没了回 false，这条该丢掉。 */
  take(now: number): boolean {
    const elapsedSeconds = Math.max(0, now - this.updatedAt) / 1000;
    this.tokens = Math.min(this.capacity, this.tokens + elapsedSeconds * this.perSecond);
    this.updatedAt = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

/**
 * WebSocket 消息的几个桶的大小。
 * 一条连接：连上时 hello 加一串 list_*、滚动时的 card_attention、page_signal 会一下来十几条，所以攒 60 条，每秒回 10 条。
 * 一个号：几台设备一起连，攒 120 条，每秒回 20 条。
 * 让模型开口的（say、retry、nudge、开世界）：一下最多 20 句，之后每 3 秒一句；打字再快也到不了。
 */
export const SOCKET_LIMITS = {
  connection: { capacity: 60, perSecond: 10 },
  account: { capacity: 120, perSecond: 20 },
  model: { capacity: 20, perSecond: 1 / 3 },
} as const;

/** 会花模型钱的客户端消息种类。 */
export const MODEL_MESSAGES: ReadonlySet<string> = new Set(["say", "retry", "nudge", "open_world", "accept_invite"]);

/** 一个号（一个 SofyAgent 实例）里所有连接的桶。 */
export class SocketLimiter {
  private readonly perConnection = new Map<string, TokenBucket>();
  private readonly account: TokenBucket;
  private readonly model: TokenBucket;
  private reportedAt = Number.NEGATIVE_INFINITY;

  constructor(now: number) {
    this.account = new TokenBucket(SOCKET_LIMITS.account.capacity, SOCKET_LIMITS.account.perSecond, now);
    this.model = new TokenBucket(SOCKET_LIMITS.model.capacity, SOCKET_LIMITS.model.perSecond, now);
  }

  /**
   * 这条消息收不收。type 是消息种类（解不出来的传 undefined，只算普通的桶）。
   * liveConnections 是现在还连着的连接 id：表长了顺手把断了的清掉。
   */
  admit(connectionId: string, type: string | undefined, now: number, liveConnections: () => Iterable<string>): "ok" | "connection" | "account" | "model" {
    let bucket = this.perConnection.get(connectionId);
    if (!bucket) {
      if (this.perConnection.size >= 32) this.prune(new Set(liveConnections()));
      bucket = new TokenBucket(SOCKET_LIMITS.connection.capacity, SOCKET_LIMITS.connection.perSecond, now);
      this.perConnection.set(connectionId, bucket);
    }
    if (!bucket.take(now)) return "connection";
    if (!this.account.take(now)) return "account";
    if (type && MODEL_MESSAGES.has(type) && !this.model.take(now)) return "model";
    return "ok";
  }

  /** 被挡下的那一下要不要记日志：每个号十秒最多一行，刷起来不把日志也刷满。 */
  reportDue(now: number): boolean {
    if (now - this.reportedAt < 10_000) return false;
    this.reportedAt = now;
    return true;
  }

  private prune(live: Set<string>): void {
    for (const id of this.perConnection.keys()) if (!live.has(id)) this.perConnection.delete(id);
  }
}
