import type { Clock } from "./clock.ts";

export interface ReplyHooks {
  /** 节奏器还在吐字。 */
  streaming(): boolean;
  /** 一分钟都没动静：当它断了。 */
  giveUp(): void;
  /** 这一轮都回完了（说完、撤回、出错、停下）：压着的卡片、小字可以放出来了。 */
  settled(): void;
  /** 正在输入的样子变了，出一帧。 */
  changed(): void;
}

/**
 * 盯着 Sofy 的回话：发了几句还没回完、后端说没在回了、停住多久、在不在先想一想。
 * 连着发两句时，第一句回完不能把正在输入收掉，所以按句数记。
 */
export class ReplyWatch {
  static readonly quietMs = 1_200;
  static readonly giveUpMs = 60_000;
  static readonly watchEveryMs = 400;

  /** 发了几句还没回完。 */
  pending = 0;
  /** 停住超过一秒多：末尾显示正在输入。 */
  quiet = false;
  /** Sofy 这一轮在先想一想再回。 */
  thinking = false;

  readonly #clock: Clock;
  readonly #hooks: ReplyHooks;
  /** 后端说排着的回话都回完了。他再发一句就不算了。 */
  #serverIdle = false;
  #lastActivity = 0;
  #timer: unknown = null;

  constructor(clock: Clock, hooks: ReplyHooks) {
    this.#clock = clock;
    this.#hooks = hooks;
  }

  get replying(): boolean {
    return this.pending > 0;
  }

  /** 他说了一句（或者点了选项、要重试）：等它回。 */
  begin(): void {
    this.#serverIdle = false;
    this.pending++;
    if (this.pending === 1) this.#watch();
  }

  /** 回话有了动静：出字、来卡片、说完。 */
  activity(): void {
    this.#lastActivity = this.#clock.now();
    this.quiet = false;
    this.thinking = false;
  }

  /** 后端说这一轮在先想一想。 */
  think(): void {
    if (this.pending > 0) this.thinking = true;
  }

  /** 后端说都回完了：字吐完以后不管自己数到几，都收起停止键和正在输入。 */
  serverIdle(): void {
    this.#serverIdle = true;
    this.#settleIfIdle();
  }

  /** 一句回完了（说完、撤回或者出错）。都回完了才收起正在输入。 */
  finish(): void {
    this.pending = Math.max(0, this.pending - 1);
    this.#settleIfIdle();
    if (this.pending > 0) return;
    this.#reset();
  }

  /** 断线、停下、超时：没回的都不会再回了。 */
  abandon(): void {
    this.pending = 0;
    this.#reset();
  }

  dispose(): void {
    this.#clearTimer();
  }

  #reset(): void {
    this.thinking = false;
    this.quiet = false;
    this.#clearTimer();
    this.#hooks.settled();
  }

  #settleIfIdle(): void {
    if (this.#serverIdle && this.pending > 0 && !this.#hooks.streaming()) this.abandon();
  }

  /** 停住超过一秒多显示正在输入；一分钟都没动静，当它断了，给重试。 */
  #watch(): void {
    this.#clearTimer();
    this.#lastActivity = this.#clock.now();
    const tick = () => {
      this.#timer = null;
      if (this.pending === 0) return;
      const quiet = this.#clock.now() - this.#lastActivity;
      if (quiet > ReplyWatch.giveUpMs) {
        this.#hooks.giveUp();
        return;
      }
      if (quiet > ReplyWatch.quietMs && !this.quiet) {
        this.quiet = true;
        this.#hooks.changed();
      }
      this.#timer = this.#clock.setTimeout(tick, ReplyWatch.watchEveryMs);
    };
    this.#timer = this.#clock.setTimeout(tick, ReplyWatch.watchEveryMs);
  }

  #clearTimer(): void {
    if (this.#timer === null) return;
    this.#clock.clearTimeout(this.#timer);
    this.#timer = null;
  }
}
