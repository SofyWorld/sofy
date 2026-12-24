import { getAgentByName, type Connection } from "agents";
import type { ClientInfo } from "@sofy/protocol";
import { log } from "../../platform/log.ts";
import { ERASE_DELAY_SECONDS } from "../erase.ts";
import { spendLedger } from "../spend.ts";
import { walletOf } from "../wallet.ts";
import { ERASING_KEY } from "./shared.ts";
import type { SofyWiring } from "./wiring.ts";

/** 退出所有设备以后过几秒断开旧连接：发起的那台先拿到新 token、用它重连。 */
const TOKEN_SWEEP_SECONDS = 10;

/**
 * 这个号本身：token 的版本号（见 token-epoch.ts）、是不是正式版用户、清空数据和删号。
 */
export class AgentAccount {
  constructor(private readonly wiring: SofyWiring) {}

  /** 他现在的 token 版本号，没退出过所有设备是 0。 */
  tokenEpoch(): number {
    const saved = Number(this.wiring.profile.get("token_epoch") ?? 0);
    return Number.isInteger(saved) && saved > 0 ? saved : 0;
  }

  /**
   * 退出所有设备、删号：版本号加一，之前发出的 token 全部作废。连着的设备过几秒断开（发起的那台先拿到新 token，
   * 用新 token 重连的不断），重连时 token 不认，回 401、回登录页。
   * 手表、手机推健康数据的设备令牌也一起作废（「所有设备」包括手表）：手表推的时候回 401，
   * 扔掉令牌回到出码，等他重新配对，不会反复重试；iPhone 下次用新的登录 token 重新换一个。
   */
  async bumpTokenEpoch(): Promise<number> {
    const next = this.tokenEpoch() + 1;
    this.wiring.profile.set("token_epoch", String(next));
    this.wiring.health.revokeAll();
    await this.wiring.host.schedule(TOKEN_SWEEP_SECONDS, "closeRevokedConnections");
    return next;
  }

  /** 清空数据以后的新实例：接着用原来的版本号，只往上不往下。 */
  restoreTokenEpoch(epoch: number): void {
    if (Number.isInteger(epoch) && epoch > this.tokenEpoch()) this.wiring.profile.set("token_epoch", String(epoch));
  }

  /** 连上时记下这条连接是用哪个版本号的 token 连的（能连上就说明不比现在的小，记现在的）。 */
  connected(connection: Connection): void {
    this.wiring.devices.patch(connection, { tokenEpoch: this.tokenEpoch() });
  }

  /** 断开用作废的 token 连上的那些。 */
  closeRevokedConnections(): void {
    const epoch = this.tokenEpoch();
    for (const connection of this.wiring.host.connections()) {
      if ((this.wiring.devices.state(connection).tokenEpoch ?? 0) < epoch) connection.close(4001, "signed out");
    }
  }

  /** 第一次从 App Store 正式版连上的时间；只在 TestFlight、调试包上连过（或者老包没报）是 null。 */
  appStoreSince(): string | null {
    return this.wiring.profile.get("appstore_since") ?? null;
  }

  /** 清空数据以后的新实例：接着记成正式版用户（只会从测试变正式，不会反过来）。 */
  restoreAppStoreSince(since: string): void {
    const { profile } = this.wiring;
    if (!profile.get("appstore_since") && Number.isFinite(Date.parse(since))) profile.set("appstore_since", since);
  }

  /**
   * hello 报了这个包从哪来：从 App Store 正式版连上过一次，就永久记成正式版用户，再告诉全局账本（看板上「想要」的原话按它藏）。
   * 账本没记上，下次从正式版连上再记。
   */
  noteBuildChannel(channel: ClientInfo["channel"], now: Date): void {
    if (channel !== "appstore") return;
    const { profile, host } = this.wiring;
    let since = profile.get("appstore_since");
    if (!since) {
      since = now.toISOString();
      profile.set("appstore_since", since);
      log.info("account.appstore", { user: host.name });
    }
    // 正式版用户一律按钱包收费（钱包里记着，清空数据也不丢）；记上了以后不再记。
    if (!profile.get("appstore_billed")) {
      void walletOf(host.env, host.name)
        .markBilled()
        .then(() => {
          profile.set("appstore_billed", "1");
          return this.wiring.budget.refresh();
        })
        .catch((error: unknown) => log.warn("account.appstore_billed_failed", { user: host.name }, error));
    }
    if (profile.get("appstore_synced")) return;
    const marked = since;
    void spendLedger(host.env)
      .markAppStoreUser(host.name, marked)
      .then(() => profile.set("appstore_synced", marked))
      .catch((error: unknown) => log.warn("account.appstore_sync_failed", { user: host.name }, error));
  }

  /**
   * 清空数据（POST /me/wipe）和删号（POST /auth/delete）共用：先拆掉他的世界，再清空这个实例的全部数据
   * （对话、记忆、卡片、健康数据和设备令牌、主动找他的计划和定时任务、观察记录、推送 token……都在这个实例的存储里）。
   * destroy 会结束实例本身，在 RPC 里直接调会把调用方一起断掉，所以排进定时任务里做。线上 0 秒的定时任务会抢在这次 RPC 回完之前跑，
   * 调用方收到 "destroyed"（两次删号都报 500），所以留几秒，等这次调用回去了再清。
   * 清完之前先留一个标记，调用方看标记没了（新实例里没有）就知道清完了（见 erase.ts）。
   */
  async erase(): Promise<void> {
    const { host } = this.wiring;
    for (const worldId of this.wiring.worlds.visitedIds()) {
      const world = await getAgentByName(host.env.WorldAgent, worldId);
      await world.eraseFor(host.name);
    }
    await host.ctx.storage.put(ERASING_KEY, true);
    await host.schedule(ERASE_DELAY_SECONDS, "destroySelf");
  }

  /** 还没清完：旧实例里有标记，清完后新起的实例里没有。 */
  async erasing(): Promise<boolean> {
    return (await this.wiring.host.ctx.storage.get<boolean>(ERASING_KEY)) === true;
  }
}
