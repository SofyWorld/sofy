/** 现在几点和定时器。界面里用真的；测试里换成 FakeClock，手动往前拨。 */
export interface Clock {
  now(): number;
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const realClock: Clock = {
  now: () => Date.now(),
  setTimeout: (run, ms) => globalThis.setTimeout(run, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>),
};

/** 测试用的钟：advance 拨多少毫秒，到点的定时器按先后执行。 */
export class FakeClock implements Clock {
  private time: number;
  private timers: { id: number; at: number; run: () => void }[] = [];
  private nextId = 1;

  constructor(start = Date.parse("2026-10-28T08:00:00Z")) {
    this.time = start;
  }

  now(): number {
    return this.time;
  }

  setTimeout(run: () => void, ms: number): unknown {
    const id = this.nextId++;
    this.timers.push({ id, at: this.time + Math.max(0, ms), run });
    return id;
  }

  clearTimeout(handle: unknown): void {
    this.timers = this.timers.filter((timer) => timer.id !== handle);
  }

  /** 往前拨 ms 毫秒：途中到点的定时器（包括执行时新排的）都按时间先后执行。 */
  advance(ms: number): void {
    const end = this.time + ms;
    for (;;) {
      const due = this.timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!due) break;
      this.timers = this.timers.filter((timer) => timer !== due);
      this.time = Math.max(this.time, due.at);
      due.run();
    }
    this.time = end;
  }

  get pending(): number {
    return this.timers.length;
  }
}
