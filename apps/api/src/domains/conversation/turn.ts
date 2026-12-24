import type { AnswerWaiter } from "../channels/service.ts";
import { log } from "../../platform/log.ts";

/**
 * 回话这一轮的状态
 * 现在只有这里改，状态和能走的路都写在下面：
 *
 *   idle ──begin──▶ thinking ──spoke──▶ speaking ──end──▶ idle
 *                      │                    │
 *     他又说了一句（schedule）：thinking 时作废这一句（superseded），由排着的那句按全部内容回；
 *     speaking 时说完这句再回一次新的。他点了停止（requestStop）：这一句停下，排着的照常回。
 *
 * 回话一句一句排队（enqueue），不并发调用模型；排着和正在回的都回完了调 onIdle（App 据此收起停止键）。
 * 他人不在 App 里时，这一轮的回话还有人在等（waiting：别的聊天软件、灵动岛，从 agent/base.ts 的两个标志收过来）：
 * 谁能进来、回完怎么送归 domains/channels/service.ts，这里只记着。
 * 只在内存里：实例被逐出、重启时清零；断在半路的那句起来时撤掉、按需补答。
 */
export type TurnPhase = "idle" | "thinking" | "speaking";

export class TurnController {
  #phase: TurnPhase = "idle";
  /** 他点了停止，正在生成的这句停下。 */
  #stop = false;
  /** 正在生成的这句还没出字，他又说了：作废，由排着的那句按全部内容重回。 */
  #superseded = false;
  /** 为他的新消息排了一句回话、还没开始。 */
  #scheduled = false;
  /** 排着和正在生成的回话有几句。 */
  #queued = 0;
  #queue: Promise<void> = Promise.resolve();
  /** 回完还要送去的地方（channels/service.ts）。回完一起取走；他回到 App 里说话时去掉聊天软件那几个。 */
  #waiting: AnswerWaiter[] = [];

  get phase(): TurnPhase {
    return this.#phase;
  }

  /** 正在生成一句（还没出字或已经在说）。 */
  get replying(): boolean {
    return this.#phase !== "idle";
  }

  /** 正在生成的这句已经说出字了。 */
  get spoke(): boolean {
    return this.#phase === "speaking";
  }

  /** 为他的新消息排了一句、还没开始。 */
  get scheduled(): boolean {
    return this.#scheduled;
  }

  /** 排着和正在生成的有几句。 */
  get queued(): number {
    return this.#queued;
  }

  /** 正在回，或者还有排着的。 */
  get busy(): boolean {
    return this.replying || this.#queued > 0;
  }

  get stopRequested(): boolean {
    return this.#stop;
  }

  get superseded(): boolean {
    return this.#superseded;
  }

  /** 这一句该停下了：他点了停止，或者被他的新一句顶掉。 */
  get halted(): boolean {
    return this.#stop || this.#superseded;
  }

  /** 开始生成一句：排着的那句开始了，上一句的停止、作废都清掉。 */
  begin(): void {
    this.#phase = "thinking";
    this.#scheduled = false;
    this.#superseded = false;
    this.#stop = false;
  }

  /** 这一句说出了第一个字。 */
  markSpoke(): void {
    if (this.#phase === "thinking") this.#phase = "speaking";
  }

  /** 这一句生成完了（说完、停下、顶掉、出错都算）。停止只管这一句，到这里清掉。 */
  end(): void {
    this.#phase = "idle";
    this.#stop = false;
  }

  /** 他点了停止：只停正在说的这一句；没在回就什么都不做。 */
  requestStop(): void {
    if (this.replying) this.#stop = true;
  }

  /**
   * 他又说了一句，要排一句回话（「已读」的回法：他连着发几条，Sofy 看完一起回）。已经排着一句还没开始：不再排（返回 false），
   * 那一句开始时会看到所有新消息；正在回、还没出字：这一句作废，由排着的这句按全部内容回；已经在说了：说完再回一次新的。
   */
  schedule(): boolean {
    if (this.#scheduled) return false;
    if (this.#phase === "thinking") this.#superseded = true;
    this.#scheduled = true;
    return true;
  }

  /** 排一句进队：按顺序一句句回。出错打一行日志，不连累后面的；排着的都回完了调 onIdle。 */
  enqueue(job: () => Promise<void>, onIdle: () => void): void {
    this.#queued += 1;
    this.#queue = this.#queue
      .then(job)
      .catch((error: unknown) => log.error("sofy.reply_queue", {}, error))
      .finally(() => {
        this.#queued -= 1;
        if (this.#queued === 0) onIdle();
      });
  }

  /** 这一轮回完还要送去的地方，先来的在前。 */
  get waiting(): readonly AnswerWaiter[] {
    return this.#waiting;
  }

  /** 又有一处在等这一轮的回话。 */
  wait(waiter: AnswerWaiter): void {
    this.#waiting = [...this.#waiting, waiter];
  }

  /** 只留下满足条件的（他回到 App 里了、换了一屏）。 */
  keepWaiting(keep: (waiter: AnswerWaiter) => boolean): void {
    this.#waiting = this.#waiting.filter(keep);
  }

  /** 回完了：取走所有在等的，之后就没人等了。 */
  takeWaiting(): AnswerWaiter[] {
    const waiting = this.#waiting;
    this.#waiting = [];
    return waiting;
  }

  /** 等排着的都回完（测试用）。 */
  settled(): Promise<void> {
    return this.#queue;
  }
}
