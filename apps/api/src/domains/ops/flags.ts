import { clientFlags, evaluate, FLAG_SNAPSHOT_TTL_MS, noteGlobalFlags, type FlagSnapshot, type KnownFlag } from "../../platform/flags.ts";
import { log } from "../../platform/log.ts";
import type { AgentContext } from "../kernel/context.ts";

/**
 * 这个号看到的运行时开关（见 platform/flags.ts）：一分钟内用手上的快照，
 * 过期了在后台再取，取到之前照旧用手上的。快照和正在取的那一次以前是 SofyAgent 上的两个字段。
 */

type FlagContext = Pick<AgentContext, "userId" | "env" | "clock" | "waitUntil">;

export class FlagService {
  readonly #context: FlagContext;
  /** 从花费账本那个实例取一份这个号的快照（spend.ts 的 SpendLedger.flagSnapshot）。 */
  readonly #fetch: () => Promise<FlagSnapshot>;
  #snapshot: { value: FlagSnapshot; at: number } | undefined;
  #refreshing: Promise<void> | undefined;

  constructor(context: FlagContext, fetch: () => Promise<FlagSnapshot>) {
    this.#context = context;
    this.#fetch = fetch;
  }

  refresh(): Promise<void> {
    this.#refreshing ??= (async () => {
      try {
        const value = await this.#fetch();
        this.#snapshot = { value, at: this.#context.clock.now().getTime() };
        // 不分号的那部分也给这个 isolate 里的 models 熔断用（llm.ts）。
        noteGlobalFlags(value);
      } catch (error) {
        log.error("flags.refresh", {}, error);
      } finally {
        this.#refreshing = undefined;
      }
    })();
    return this.#refreshing;
  }

  /** 这个开关对他开不开。app 是这台设备的版本（后台自己跑的不给，不看最低版本）。 */
  on(name: KnownFlag, app?: string): boolean {
    if (!this.#snapshot || this.#context.clock.now().getTime() - this.#snapshot.at > FLAG_SNAPSHOT_TTL_MS) this.#context.waitUntil(this.refresh());
    return evaluate(name, this.#snapshot?.value, { user: this.#context.userId, ...(app ? { app } : {}) }, this.#context.env);
  }

  /** hello 时发给这台设备的开关（App 用得上的那几个，按它的版本算）。 */
  forClient(app?: string): Record<string, boolean> {
    return clientFlags(this.#snapshot?.value, { user: this.#context.userId, ...(app ? { app } : {}) }, this.#context.env);
  }
}
