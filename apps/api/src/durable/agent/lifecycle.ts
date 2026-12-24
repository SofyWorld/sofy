import { runMigrations } from "@sofy/sql";
import type { AgentEvents } from "../../domains/kernel/context.ts";
import { useMediaKeys } from "../../domains/shelf/cards/resolve.ts";
import { useLog } from "../../platform/log.ts";
import { storageDb } from "../../platform/migrations.ts";
import { formatLocalISO } from "../../platform/time.ts";
import { SOFY_AGENT_MIGRATIONS } from "../schemas.ts";
import type { SofyWiring } from "./wiring.ts";

/**
 * 实例起来时按顺序做的几步，和几件要好几个领域一起接的事。
 * 谁听什么在 SofyAgent 的构造函数里登记，要做的写在这里。
 */
export class AgentLifecycle {
  constructor(private readonly wiring: SofyWiring) {}

  async start(): Promise<void> {
    const w = this.wiring;
    const { host } = w;
    // 先跑迁移：这个实例的表都由它建（schemas.ts 的 SOFY_AGENT_MIGRATIONS），后面每一步都可能用到。
    runMigrations(storageDb(host.ctx.storage), SOFY_AGENT_MIGRATIONS);
    // 卡上网页配图走 /media/ 要签名（见 resolve.ts 的 pageImage）。
    useMediaKeys(host.env);
    // 结构化日志的版本号、账号哈希的钥匙（见 log.ts）。
    useLog(host.env);
    // 运行时开关：先取一份，连上时发给 App 的、熔断看的都用它（见 flags.ts）。
    await w.flags.refresh();
    w.toolkit.start();
    // 网页版、安卓、Windows 版每 20 秒发一个 "ping" 看线还活着（浏览器发不了 WebSocket 自带的 ping）：运行时直接回 "pong"，不叫醒这个实例。
    host.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    void w.budget.refresh();
    // 第一版的记忆（memory 表，每条一句话）转进新的记忆，只跑一次。旧表留着不删。
    w.mind.migrateLegacy(new Date());
    // 主控台的几次数据补齐和卡面重排（做事的是 domains/shelf 的 ShelfService，按这个顺序跑）。
    w.shelf.migrateKeys();
    w.shelf.migrateLastDay();
    w.shelf.migrateOverview();
    w.shelf.recompose();
    await w.memory.ensureNightly();
    await this.ensureTidy();
    // 被部署、逐出切断的那句回话（见 domains/conversation/recovery.ts）。
    await w.conversation.recoverCutReply();
  }

  /** 理主控台和午间那一跳没排就排上（开机时）。 */
  private async ensureTidy(): Promise<void> {
    const w = this.wiring;
    await w.edition.ensureTidy();
    const schedules = await w.host.agent.listSchedules({ type: "scheduled" });
    if (!schedules.some((schedule) => schedule.callback === "middayBeat")) {
      const next = w.planner.nextMiddayBeat();
      await w.host.schedule(next.at, "middayBeat", next.payload);
    }
  }

  /** 收下了一批健康数据（health.ingested）：排好的下一期跟着作息挪、长期页重发、越线提醒，昨晚的睡眠进来想一想早上说什么。 */
  async healthIngested({ at, sleep }: AgentEvents["health.ingested"]): Promise<void> {
    const w = this.wiring;
    const { profile } = w;
    await w.edition.retimeTidy();
    w.tracked.broadcast();
    // 他在看的数今天越过了他定的线：推一次，点开直接是那个数（近期里那一行 App 自己从 tracked 里摆）。
    for (const alert of w.tracked.store.newAlerts(w.health.store, at, profile.timezone, profile.textLang)) {
      await w.devices.push(alert.text, { open: `metric/${alert.id}` });
    }
    // 昨晚的睡眠第一次进来：想一想今天早上要不要说一句（一天一次）。
    const today = formatLocalISO(at, profile.timezone).slice(0, 10);
    if (profile.active(at) && sleep && profile.get("health_planned") !== today) {
      profile.set("health_planned", today);
      await w.planner.schedulePlan("health", 2 * 60_000);
    }
  }

  /** 有意图到点了（memory.intents_armed）：他这阵子在用，就交给计划那一步认真想一次要不要找他。 */
  async intentsArmed({ at }: AgentEvents["memory.intents_armed"]): Promise<void> {
    if (this.wiring.profile.active(at)) await this.wiring.planner.enqueuePlan("due");
  }
}
