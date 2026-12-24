import { type DeviceTokenView, type HealthIngestResult, type HealthStatus, HealthStore, type IngestBatch, type RejectedSample } from "./health.ts";
import { healthSignals } from "../proactive/rhythm.ts";
import type { AgentContext } from "../kernel/context.ts";

/** 作息的原料多久重算一次：一次计划要问好几回作息，步数按小时汇总要扫几千行。 */
const RHYTHM_TTL_MS = 3_600_000;

/**
 * 健康：手表、手机推上来的数据和设备令牌。数据和令牌存在 HealthStore（health.ts）里，
 * 这里管令牌的发放和作废、收一批数据、作息的原料（一小时算一次）。
 *
 * 做完一件事发一条事（kernel/context.ts 的 AgentEvents），别的领域自己听：令牌变了发 health.devices_changed（工具页重发），
 * 收下了数据发 health.ingested（长期页重发、越线提醒、作息重排、昨晚的睡眠进来想一想早上说什么，都在 SofyAgent 里接）。
 */
export class HealthService {
  readonly #context: Pick<AgentContext, "storage" | "clock" | "timezone" | "events">;
  #store?: HealthStore;
  #rhythm?: { at: number; value: ReturnType<typeof healthSignals> };

  constructor(context: Pick<AgentContext, "storage" | "clock" | "timezone" | "events">) {
    this.#context = context;
  }

  /** 数据本身：别的领域只读（写卡、计划、回话里看他的身体）。 */
  get store(): HealthStore {
    this.#store ??= new HealthStore(this.#context.storage);
    return this.#store;
  }

  status(): HealthStatus {
    return this.store.status();
  }

  /** 工具页上点「生成令牌」：发一个设备令牌给手表。满了返回 null。 */
  async createToken(userId: string, label: string): Promise<{ token: string; view: DeviceTokenView } | null> {
    const created = await this.store.createToken(userId, label, this.#context.clock.now());
    if (created) this.#context.events.notify("health.devices_changed", {});
    return created;
  }

  /** 断开健康数据：作废所有设备令牌，返回作废了几个。收到的数据留着（清空数据时一起清）。 */
  revokeAll(): number {
    const revoked = this.store.revokeAllTokens();
    if (revoked > 0) this.#context.events.notify("health.devices_changed", {});
    return revoked;
  }

  revokeToken(id: string): boolean {
    const revoked = this.store.revokeToken(id);
    if (revoked) this.#context.events.notify("health.devices_changed", {});
    return revoked;
  }

  /** 手表自己断开（换账号重新配对前）：拿令牌本身作废，不用登录。 */
  async revokeByToken(token: string): Promise<boolean> {
    const revoked = await this.store.revokeByToken(token);
    if (revoked) this.#context.events.notify("health.devices_changed", {});
    return revoked;
  }

  /**
   * 手表推上来的一批（已经在 routes/health.ts 里校验过）。令牌不对返回 null。收下了至少一条就发 health.ingested，
   * 等听的领域都做完再返回（和原来在 ingestHealth 里依次做一样）。
   */
  async ingest(token: string, batch: IngestBatch, rejected: RejectedSample[]): Promise<HealthIngestResult | null> {
    const now = this.#context.clock.now();
    if (!(await this.store.verifyToken(token, now))) return null;
    const result = this.store.ingest(batch, rejected, this.#context.timezone(), now);
    if (result.accepted > 0) {
      // 作息跟着新的睡眠、步数重算（第一次同步带两周的数据，按地区估的作息换成他自己的）。
      this.#rhythm = undefined;
      await this.#context.events.emit("health.ingested", { at: now, sleep: batch.samples.some((sample) => sample.type === "sleep_stage" || sample.type === "sleep_session") });
    }
    return result;
  }

  /** 作息的原料（睡了几晚、哪几个钟点在动），一小时算一次。 */
  rhythm(now: Date): ReturnType<typeof healthSignals> {
    if (this.#rhythm && now.getTime() - this.#rhythm.at < RHYTHM_TTL_MS) return this.#rhythm.value;
    const value = healthSignals(this.store, now);
    this.#rhythm = { at: now.getTime(), value };
    return value;
  }
}
