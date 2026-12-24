import type { ClientMessage, HelloMessage, ServerMessage } from "@sofy/protocol";
import { realClock, type Clock } from "./clock.ts";
import type { Channel, Dialer } from "./transport.ts";

export type ConnectionStatus = "connecting" | "online" | "offline";

export interface ConnectionHandlers {
  /** 接通后发的第一条：手里最后一条的序号、时区、语言、这是什么设备、他在不在看。每次接通现取。 */
  hello(): HelloMessage;
  message(message: ServerMessage): void;
  status(status: ConnectionStatus): void;
  /** 登录失效了：不再重连，回登录页。 */
  signedOut(): void;
}

/**
 * 和他的 Sofy 之间的一条长连接（照 iPhone 的 SofyConnection）。断了按 1、2、4…最多 15 秒的间隔重连，
 * 重连时 hello 报上手里最后一条的序号，服务端补发后面缺的。
 * 国内网络连 Cloudflare 常丢包、长连接会被悄悄掐断：握手超过 8 秒就放弃重来；接通后每 20 秒 ping 一次，
 * 6 秒没回音当它死了；回到这个标签页先确认还活着（wake），断了马上重连，不等退避。
 */
export class SofyConnection {
  static readonly handshakeMs = 8_000;
  static readonly pingEveryMs = 20_000;
  static readonly pongWithinMs = 6_000;
  /** 回到前台时那一下 ping 等得短一些：死连接早点发现，早点重连。 */
  static readonly wakePongWithinMs = 3_000;
  static readonly firstRetryMs = 1_000;
  static readonly maxRetryMs = 15_000;

  private readonly dialer: Dialer;
  private readonly handlers: ConnectionHandlers;
  private readonly clock: Clock;
  /** 这一次拨号。挂断后旧线上迟到的回调靠它认出来扔掉。 */
  private attempt: object | null = null;
  private channel: Channel | null = null;
  private running = false;
  private online = false;
  private retryMs = SofyConnection.firstRetryMs;
  private handshakeTimer: unknown = null;
  private pingTimer: unknown = null;
  private pongTimer: unknown = null;
  private retryTimer: unknown = null;
  private current: ConnectionStatus = "offline";

  constructor(dialer: Dialer, handlers: ConnectionHandlers, clock: Clock = realClock) {
    this.dialer = dialer;
    this.handlers = handlers;
    this.clock = clock;
  }

  get status(): ConnectionStatus {
    return this.current;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.retryMs = SofyConnection.firstRetryMs;
    this.connect();
  }

  /** 挂断，不再重连（退出登录、换号前）。 */
  stop(): void {
    this.running = false;
    this.clearRetry();
    this.hangUp();
    this.setStatus("offline");
  }

  /** 他回到这个页面、网络恢复了：在等重连就马上连；还连着就 ping 一下，3 秒没回音断开重连。 */
  wake(): void {
    if (!this.running) return;
    this.retryMs = SofyConnection.firstRetryMs;
    if (this.online) this.ping(SofyConnection.wakePongWithinMs);
    else if (this.retryTimer !== null) {
      this.clearRetry();
      this.connect();
    }
  }

  /** 发一条。没连上发不出去返回 false，调用的一方自己收回乐观插入的那条、告诉他。 */
  send(message: ClientMessage): boolean {
    if (!this.online || !this.channel) return false;
    try {
      this.channel.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }

  private connect(): void {
    this.setStatus("connecting");
    const attempt = {};
    this.attempt = attempt;
    const channel = this.dialer.dial({
      open: () => {
        if (this.attempt === attempt) this.opened();
      },
      message: (text) => {
        if (this.attempt === attempt) this.received(text);
      },
      closed: (reason) => {
        if (this.attempt === attempt) this.dropped(reason);
      },
    });
    // 拨号当场就失败了（回调里已经收过尾）：这条线作废。
    if (this.attempt !== attempt) {
      channel.close();
      return;
    }
    this.channel = channel;
    // 握手卡住（国内丢包时常见）就别干等浏览器的一分多钟，8 秒没接通就挂断重来。
    this.handshakeTimer = this.clock.setTimeout(() => {
      this.handshakeTimer = null;
      this.dropped("network");
    }, SofyConnection.handshakeMs);
  }

  private opened(): void {
    this.clearTimer("handshakeTimer");
    this.online = true;
    if (!this.send(this.handlers.hello())) {
      this.dropped("network");
      return;
    }
    this.retryMs = SofyConnection.firstRetryMs;
    this.setStatus("online");
    this.schedulePing();
  }

  private received(text: string): void {
    // 有来有往就说明线还活着，不用再等那个 pong。
    this.clearTimer("pongTimer");
    if (text === "pong") return;
    let message: unknown;
    try {
      message = JSON.parse(text);
    } catch {
      console.warn("[sofy] 跳过看不懂的消息", text.slice(0, 80));
      return;
    }
    // 新版服务端多了还不认识的消息：交给对话那边按类型挑，认不得的跳过，别断开。
    if (typeof message === "object" && message !== null && typeof (message as { type?: unknown }).type === "string") {
      this.handlers.message(message as ServerMessage);
    }
  }

  /** 每 20 秒 ping 一次：一来让中间的网络设备别把空闲连接掐了，二来连接其实已经死了能早点发现。 */
  private schedulePing(): void {
    this.pingTimer = this.clock.setTimeout(() => {
      this.pingTimer = null;
      this.ping(SofyConnection.pongWithinMs);
      if (this.online) this.schedulePing();
    }, SofyConnection.pingEveryMs);
  }

  private ping(within: number): void {
    if (!this.online || !this.channel || this.pongTimer !== null) return;
    try {
      this.channel.send("ping");
    } catch {
      this.dropped("network");
      return;
    }
    this.pongTimer = this.clock.setTimeout(() => {
      this.pongTimer = null;
      this.dropped("network");
    }, within);
  }

  private dropped(reason: "auth" | "network"): void {
    this.hangUp();
    this.setStatus("offline");
    if (reason === "auth") {
      this.running = false;
      this.handlers.signedOut();
      return;
    }
    if (!this.running) return;
    const wait = this.retryMs;
    this.retryMs = Math.min(this.retryMs * 2, SofyConnection.maxRetryMs);
    this.retryTimer = this.clock.setTimeout(() => {
      this.retryTimer = null;
      if (this.running) this.connect();
    }, wait);
  }

  private hangUp(): void {
    this.attempt = null;
    this.online = false;
    this.clearTimer("handshakeTimer");
    this.clearTimer("pingTimer");
    this.clearTimer("pongTimer");
    const channel = this.channel;
    this.channel = null;
    channel?.close();
  }

  private clearRetry(): void {
    this.clearTimer("retryTimer");
  }

  private clearTimer(name: "handshakeTimer" | "pingTimer" | "pongTimer" | "retryTimer"): void {
    const handle = this[name];
    if (handle === null) return;
    this.clock.clearTimeout(handle);
    this[name] = null;
  }

  private setStatus(status: ConnectionStatus): void {
    if (this.current === status) return;
    this.current = status;
    this.handlers.status(status);
  }
}
