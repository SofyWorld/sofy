import { realClock, type Clock } from "./clock.ts";

const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;

/** 按人看到的字拆开：表情、带声调的字母不会被劈成两半吐出去。 */
export function graphemes(text: string): string[] {
  return segmenter ? Array.from(segmenter.segment(text), (part) => part.segment) : Array.from(text);
}

/**
 * 流式回话的节奏（照 iPhone 的 StreamPacer）。服务端的字一块一块来，块有大有小、间隔忽快忽慢，直接贴进气泡就是一顿一顿地跳。
 * 这里先收进缓冲，再按稳定的节奏一点点吐出去：平时一秒三十来个字，积压多了就吐得快一些，保证不会落后服务端太多。
 * 一条说完（done）之后等缓冲吐干净再收尾，最后几个字不会一下子蹦出来。
 */
export class StreamPacer {
  /** 每一拍的间隔。 */
  static readonly tickMs = 33;
  /** 积压的字大约分这么多拍吐完。 */
  static readonly catchUpTicks = 10;

  private readonly emit: (itemId: string, text: string) => void;
  private readonly clock: Clock;
  private backlog = new Map<string, string[]>();
  /** 按开始的先后吐，一次只吐一条。 */
  private order: string[] = [];
  private finishers = new Map<string, () => void>();
  private timer: unknown = null;

  constructor(emit: (itemId: string, text: string) => void, clock: Clock = realClock) {
    this.emit = emit;
    this.clock = clock;
  }

  /** 还有没吐完的字。 */
  get isStreaming(): boolean {
    return this.order.length > 0;
  }

  push(text: string, itemId: string): void {
    const pending = this.backlog.get(itemId);
    if (pending) pending.push(...graphemes(text));
    else {
      this.order.push(itemId);
      this.backlog.set(itemId, graphemes(text));
    }
    this.start();
  }

  /** 服务端说完了这一条：缓冲吐干净以后再执行收尾。没在吐的直接执行。 */
  finish(itemId: string, action: () => void): void {
    if (!this.backlog.has(itemId)) {
      action();
      return;
    }
    this.finishers.set(itemId, action);
  }

  /** 他点了停止：没吐的字一次贴出来，不再慢慢吐。服务端随后的 done 照常收尾。 */
  flush(itemId: string): void {
    const pending = this.backlog.get(itemId);
    if (!pending || pending.length === 0) return;
    this.backlog.set(itemId, []);
    this.emit(itemId, pending.join(""));
  }

  flushAll(): void {
    for (const itemId of [...this.order]) this.flush(itemId);
  }

  /** 这一条不要了（生成失败、被撤回），没吐的字丢掉，也不收尾。 */
  cancel(itemId: string): void {
    this.backlog.delete(itemId);
    this.finishers.delete(itemId);
    this.order = this.order.filter((id) => id !== itemId);
  }

  /** 换号、退出时停下，什么都不留。 */
  reset(): void {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    this.backlog.clear();
    this.finishers.clear();
    this.order = [];
  }

  private start(): void {
    if (this.timer !== null) return;
    this.timer = this.clock.setTimeout(this.run, 0);
  }

  private readonly run = (): void => {
    // 吐的时候（收尾里）又来了字，start 看到定时器还在，不会另起一路。
    const more = this.step();
    this.timer = more ? this.clock.setTimeout(this.run, StreamPacer.tickMs) : null;
  };

  /** 吐一拍。没有要吐的了返回 false。 */
  private step(): boolean {
    const itemId = this.order[0];
    if (itemId === undefined) return false;
    const pending = this.backlog.get(itemId);
    if (!pending) return false;
    if (pending.length === 0) {
      // 字吐完了但服务端还没说完：等下一块。说完了就收尾，换下一条。
      const finisher = this.finishers.get(itemId);
      if (!finisher) return true;
      this.finishers.delete(itemId);
      this.backlog.delete(itemId);
      this.order.shift();
      finisher();
      return this.order.length > 0;
    }
    const count = Math.max(1, Math.ceil(pending.length / StreamPacer.catchUpTicks));
    const chunk = pending.splice(0, count).join("");
    this.emit(itemId, chunk);
    return true;
  }
}
