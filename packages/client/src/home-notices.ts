import type { Clock } from "./clock.ts";

/** 首页弹的一句话（一会儿自己收掉），和连不上久了才说的「网络不好」。 */
export class Notices {
  static readonly toastMs = 1_600;
  static readonly troubleAfterMs = 12_000;

  toast: string | null = null;
  /** 连不上已经有一阵了：这时候才说网络不好，平常断了重连都是悄悄的。 */
  networkTrouble = false;

  readonly #clock: Clock;
  readonly #changed: () => void;
  #toastTimer: unknown = null;
  #troubleTimer: unknown = null;

  constructor(clock: Clock, changed: () => void) {
    this.#clock = clock;
    this.#changed = changed;
  }

  /** 弹一句，过一会儿收掉（收掉时出一帧；弹的这一帧跟着调用方走）。 */
  show(text: string): void {
    this.#clear(this.#toastTimer);
    this.toast = text;
    this.#toastTimer = this.#clock.setTimeout(() => {
      this.#toastTimer = null;
      this.toast = null;
      this.#changed();
    }, Notices.toastMs);
  }

  /**
   * 从现在起一直没连上，等够了才算网络不好：握手超时是 8 秒，第一次重连再失败才算真的连不上。
   * 不一断就弹「断开了」：国内网络常掉线，多半几秒就连回来了。
   */
  disconnected(stillOffline: () => boolean): void {
    if (this.#troubleTimer !== null) return;
    this.#troubleTimer = this.#clock.setTimeout(() => {
      this.#troubleTimer = null;
      if (!stillOffline()) return;
      this.networkTrouble = true;
      this.#changed();
    }, Notices.troubleAfterMs);
  }

  /** 连上了：撤掉等着说网络不好的那一下。 */
  connected(): void {
    this.#clear(this.#troubleTimer);
    this.#troubleTimer = null;
    this.networkTrouble = false;
  }

  dispose(): void {
    this.#clear(this.#toastTimer);
    this.#clear(this.#troubleTimer);
    this.#toastTimer = this.#troubleTimer = null;
  }

  #clear(timer: unknown): void {
    if (timer !== null) this.#clock.clearTimeout(timer);
  }
}
