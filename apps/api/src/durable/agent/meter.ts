import { categoryOf, type SpendCategory, type SpendEntry } from "../../domains/billing/spend-book.ts";
import { ReplayStore, replayEnabled } from "../../domains/ops/replay.ts";
import { TraceStore, type TraceKind } from "../../domains/ops/trace.ts";
import type { CallRecord, Meter, Usage } from "../../platform/llm.ts";
import { log } from "../../platform/log.ts";
import { noteModelFailure, spendLedger } from "../spend.ts";
import type { AgentHost } from "./host.ts";
import type { CapState } from "../../domains/billing/budget.ts";

/** 记完一笔账以后要做的（钱包那边，domains/billing/budget.ts）。 */
export interface MeterSpend {
  /** 全局账本说了全站、免费用户今天踩没踩刹车。 */
  capped(caps: CapState): void;
  /** 同一笔从钱包里扣。 */
  charge(entries: SpendEntry[]): void;
  /** 他现在算不算没付钱的（全局账本按这个记免费用户一起花了多少）。 */
  free(): boolean;
  /** 这一类调用现在能不能发出去（budget.ts 的 blocked）。 */
  blocked(category: SpendCategory): string | undefined;
}

/**
 * 仪表（见 trace.ts、replay.ts）：每次模型调用、每轮回话各记一行，记进全局账本、扣钱包；
 * 回放名单上的号顺带记下每次调用的输入和输出。
 */
export class AgentMeter {
  private traceStore?: TraceStore;
  /** 回放名单上的号才有（见 replay.ts），不在名单上是 null。 */
  private replayStore?: ReplayStore | null;

  constructor(
    private readonly host: AgentHost,
    private readonly spend: MeterSpend,
  ) {}

  get traces(): TraceStore {
    const { env, ctx } = this.host;
    this.traceStore ??= new TraceStore(this.host.sql, {
      user: this.host.name,
      // 全局账本（见 spend.ts）：发出去不等，记账慢了、失败了都不耽误回话。
      record: (entries) => {
        ctx.waitUntil(
          spendLedger(env)
            .record(entries, this.spend.free())
            .then((caps) => this.spend.capped(caps))
            .catch((error: unknown) => log.error("spend.record", {}, error)),
        );
        this.spend.charge(entries);
      },
      latency: (sample) => ctx.waitUntil(spendLedger(env).recordLatency(sample).catch((error: unknown) => log.error("latency.record", {}, error))),
    });
    return this.traceStore;
  }

  /** 回放（见 replay.ts）：这个号在 REPLAY_ACCOUNTS 里才记每次模型调用的输入和输出，否则是 null。 */
  get replay(): ReplayStore | null {
    if (this.replayStore === undefined) this.replayStore = replayEnabled(this.host.env, this.host.name) ? new ReplayStore(this.host.sql) : null;
    return this.replayStore;
  }

  /** 给一次单独的模型调用用的用量回调。回放名单上的号顺带把这次的输入和输出记下。 */
  meter(kind: Exclude<TraceKind, "reply">): Meter {
    const meter = (usage: Usage) => {
      try {
        this.traces.call(kind, usage);
      } catch (error) {
        log.error("trace.failed", {}, error);
      }
    };
    const replay = this.replay;
    const failed = (error: Error) => this.modelFailed(kind, error);
    const held = () => this.blocked(categoryOf(kind));
    return Object.assign(meter, { failed, held }, replay ? { record: (call: CallRecord) => replay.record(kind, call) } : {});
  }

  /**
   * 一件事要调好几次模型时用（编一期：挑一次、每张卡各写一次；提前写一篇报告：查一次、写一次）：每次的钱马上记账、扣钱包，
   * 回放、出错照常报；trace 等整件事做完（finish，放在 finally 里，只记一次）合成一条，估下一次要多少钱时按整件事算。
   * 记在哪一类（kind）也就定了扣谁的钱（spend-book.ts 的 categoryOf）：后台做的事别记成 card 这种他发起的类。
   */
  jobMeter(kind: Exclude<TraceKind, "reply">): { meter: Meter; finish: () => void } {
    const calls: { usage: Usage; at: Date }[] = [];
    const single = this.meter(kind);
    const meter: Meter = Object.assign(
      (usage: Usage) => {
        calls.push({ usage, at: new Date() });
        try {
          this.traces.charge(kind, usage);
        } catch (error) {
          log.error("trace.charge_failed", { kind }, error);
        }
      },
      single.failed ? { failed: single.failed } : {},
      single.held ? { held: single.held } : {},
      single.record ? { record: single.record } : {},
    );
    let finished = false;
    return {
      meter,
      finish: () => {
        if (finished) return;
        finished = true;
        try {
          this.traces.job(kind, calls);
        } catch (error) {
          log.error("trace.job_failed", { kind }, error);
        }
      },
    };
  }

  /** 这一类调用现在能不能发出去：不能就打一行日志、交回原因。 */
  blocked(category: SpendCategory): string | undefined {
    const reason = this.spend.blocked(category);
    if (reason) log.warn("budget.call_blocked", { user: this.host.name, category, reason });
    return reason;
  }

  /** 一次模型调用重试完还是失败（llm.ts 的 Meter.failed）：打日志、记进全局的模型出错账（告警按它算错误率）。不等。 */
  modelFailed(kind: TraceKind, error: Error): void {
    this.host.ctx.waitUntil(noteModelFailure(this.host.env, kind, this.host.name, error));
  }

  /** 他说了一句话：回应率、回话仪表从这一刻算。记不上不耽误回话。 */
  replied(at: Date): void {
    try {
      this.traces.replied(at);
    } catch (error) {
      log.error("trace.failed", {}, error);
    }
  }
}
